import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Bot,
  ChevronDown,
  Download,
  Eye,
  FileJson,
  Loader2,
  LogOut,
  ScrollText,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import {
  hasPermission,
  type AuditLogEntry,
  type PurchaseInvoice,
  type SaleInvoice,
} from '@pharma/shared-domain';
import { localDb } from '../../infrastructure/db/DexieDatabase';
import { OfflinePharmacyService } from '../../application/OfflinePharmacyService';
import { ApiClient, type CloudSnapshot } from '../../infrastructure/api/ApiClient';
import { useApp, useSectionJumpTarget } from '../context/AppContext';
import { t } from '../i18n/teamTranslations';
import { MySecurityCard } from '../components/team/MySecurityCard';
import { TeamManagementSection } from '../components/team/TeamManagementSection';
import { EmployeeAccountabilitySection } from '../components/team/EmployeeAccountabilitySection';
import {
  PurchaseInvoiceDetailsModal,
  SaleInvoiceDetailsModal,
} from '../components/InvoiceDetailsModal';

type AuditCategory = 'ALL' | 'SALES' | 'INVENTORY' | 'TEAM';

const AUDIT_PAGE_SIZE = 40;

function getAuditDotColor(entry: AuditLogEntry): string {
  if (entry.result === 'DENIED') return 'bg-red-600';
  switch (entry.action) {
    case 'SALE_CREATED':
    case 'SUPPLIER_PAYMENT':
    case 'USER_REACTIVATED':
      return 'bg-emerald-500';
    case 'SALE_VOIDED':
    case 'PRODUCT_DELETED':
    case 'USER_REMOVED':
    case 'USER_DELETED':
    case 'USER_LOCKED_OUT':
      return 'bg-red-500';
    case 'SALE_RETURNED':
    case 'PURCHASE_RETURNED':
    case 'STOCK_ADJUSTED':
    case 'PRICE_CHANGED':
    case 'USER_SUSPENDED':
      return 'bg-amber-500';
    default:
      return 'bg-brand-600';
  }
}

function matchesCategory(action: AuditLogEntry['action'], category: AuditCategory): boolean {
  if (category === 'ALL') return true;
  if (category === 'SALES') {
    return action === 'SALE_CREATED' || action === 'SALE_RETURNED' || action === 'SALE_VOIDED';
  }
  if (category === 'INVENTORY') {
    return (
      action === 'PRODUCT_UPSERTED' ||
      action === 'PRODUCT_DELETED' ||
      action === 'PRICE_CHANGED' ||
      action === 'STOCK_ADJUSTED' ||
      action === 'PURCHASE_RECEIVED' ||
      action === 'PURCHASE_RETURNED' ||
      action === 'SUPPLIER_UPSERTED' ||
      action === 'SUPPLIER_PAYMENT'
    );
  }
  return (
    action.startsWith('USER_') ||
    action === 'ROLES_MIGRATED' ||
    action === 'OPERATION_REJECTED' ||
    action === 'BACKUP_RESTORED'
  );
}

function formatDiffSummary(entry: AuditLogEntry): string | null {
  if (!entry.before && !entry.after) return null;
  if (entry.action === 'PRICE_CHANGED') {
    const b = entry.before?.defaultBoxSalePrice;
    const a = entry.after?.defaultBoxSalePrice;
    if (b !== undefined && a !== undefined) return `${b} → ${a} ج.م`;
  }
  if (entry.action === 'STOCK_ADJUSTED') {
    const b = entry.before?.quantityBaseUnits;
    const a = entry.after?.quantityBaseUnits;
    if (b !== undefined && a !== undefined) return `${b} → ${a}`;
  }
  if (entry.action === 'USER_ROLE_CHANGED') {
    const b = entry.before?.role;
    const a = entry.after?.role;
    if (b !== undefined && a !== undefined) return `${String(b)} → ${String(a)}`;
  }
  if (entry.action === 'USER_SUSPENDED' || entry.action === 'USER_REACTIVATED' || entry.action === 'USER_REMOVED') {
    const b = entry.before?.status;
    const a = entry.after?.status;
    if (b !== undefined && a !== undefined) return `${String(b)} → ${String(a)}`;
  }
  if (entry.action === 'USER_PERMISSIONS_CHANGED') {
    const a = entry.after?.permissionOverrides as { granted?: string[]; revoked?: string[] } | undefined;
    if (a) {
      return `+${a.granted?.length ?? 0} / -${a.revoked?.length ?? 0}`;
    }
  }
  return null;
}

export const SettingsAuditPage: React.FC = () => {
  const {
    activePharmacy,
    activeUser,
    pharmacyUsers,
    isOnline,
    logoutPharmacy,
    canInstallPwa,
    installPwa,
    locale,
    showToast,
  } = useApp();

  const [selectedMemberFilter, setSelectedMemberFilter] = useState<string>('');
  const [auditCategory, setAuditCategory] = useState<AuditCategory>('ALL');
  const [auditFromDateTime, setAuditFromDateTime] = useState<string>('');
  const [auditToDateTime, setAuditToDateTime] = useState<string>('');
  const [selectedSale, setSelectedSale] = useState<SaleInvoice | null>(null);
  const [selectedPurchase, setSelectedPurchase] = useState<PurchaseInvoice | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const accountabilitySectionRef = useRef<HTMLDivElement | null>(null);
  const [memberFocusSignal, setMemberFocusSignal] = useState<{
    memberId: string;
    nonce: number;
  } | null>(null);

  useSectionJumpTarget('settings-accountability', accountabilitySectionRef);

  // Server-backed pagination state for Audit Logs
  const [serverLogs, setServerLogs] = useState<AuditLogEntry[]>([]);
  const [serverTotal, setServerTotal] = useState<number>(0);
  const [serverHasMore, setServerHasMore] = useState<boolean>(false);
  const [usingServerLogs, setUsingServerLogs] = useState<boolean>(false);
  const [loadingLogs, setLoadingLogs] = useState<boolean>(false);
  const [loadingMoreLogs, setLoadingMoreLogs] = useState<boolean>(false);
  const [offlineVisibleCount, setOfflineVisibleCount] = useState<number>(AUDIT_PAGE_SIZE);

  const canViewAudit = activeUser ? hasPermission(activeUser, 'AUDIT_VIEW_ALL') : false;
  const canExportBackup = activeUser ? hasPermission(activeUser, 'BACKUP_EXPORT') : false;
  const canRestoreBackup = activeUser
    ? activeUser.role === 'OWNER' && hasPermission(activeUser, 'BACKUP_RESTORE')
    : false;

  const localAuditLogs =
    useLiveQuery(async () => {
      if (!activePharmacy || !canViewAudit) return [];
      const list = await localDb.auditLogs.where('pharmacyId').equals(activePharmacy.id).toArray();
      return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    }, [activePharmacy?.id, canViewAudit]) ?? [];

  const localSales =
    useLiveQuery(async () => {
      if (!activePharmacy || !canViewAudit) return [];
      return localDb.sales.where('pharmacyId').equals(activePharmacy.id).toArray();
    }, [activePharmacy?.id, canViewAudit]) ?? [];

  const localPurchases =
    useLiveQuery(async () => {
      if (!activePharmacy || !canViewAudit) return [];
      return localDb.purchases.where('pharmacyId').equals(activePharmacy.id).toArray();
    }, [activePharmacy?.id, canViewAudit]) ?? [];

  const salesById = useMemo(() => {
    const map = new Map<string, SaleInvoice>();
    for (const s of localSales) map.set(s.id, s);
    return map;
  }, [localSales]);

  const purchasesById = useMemo(() => {
    const map = new Map<string, PurchaseInvoice>();
    for (const p of localPurchases) map.set(p.id, p);
    return map;
  }, [localPurchases]);

  const localAuditCount = localAuditLogs.length;

  const auditFromIso = useMemo(() => {
    if (!auditFromDateTime) return undefined;
    const d = new Date(auditFromDateTime);
    return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
  }, [auditFromDateTime]);

  const auditToIso = useMemo(() => {
    if (!auditToDateTime) return undefined;
    const d = new Date(auditToDateTime);
    if (Number.isNaN(d.getTime())) return undefined;
    d.setSeconds(59, 999);
    return d.toISOString();
  }, [auditToDateTime]);

  // Reset offline visible slice whenever filters change
  useEffect(() => {
    setOfflineVisibleCount(AUDIT_PAGE_SIZE);
  }, [activePharmacy?.id, selectedMemberFilter, auditCategory, auditFromIso, auditToIso]);

  // Fetch initial page (40 rows) directly from PostgreSQL when online
  useEffect(() => {
    let cancelled = false;

    const loadFirstPage = async () => {
      if (!activePharmacy || !canViewAudit || !isOnline || !ApiClient.hasToken()) {
        setUsingServerLogs(false);
        setLoadingLogs(false);
        return;
      }

      setLoadingLogs(true);
      try {
        const res = await ApiClient.fetchAuditLogs({
          userId: selectedMemberFilter || undefined,
          category: auditCategory,
          from: auditFromIso,
          to: auditToIso,
          limit: AUDIT_PAGE_SIZE,
          offset: 0,
        });
        if (cancelled) return;
        setServerLogs(res.logs);
        setServerTotal(res.total);
        setServerHasMore(res.hasMore);
        setUsingServerLogs(true);
      } catch {
        if (cancelled) return;
        setUsingServerLogs(false);
      } finally {
        if (!cancelled) setLoadingLogs(false);
      }
    };

    void loadFirstPage();
    return () => {
      cancelled = true;
    };
  }, [
    activePharmacy?.id,
    canViewAudit,
    isOnline,
    selectedMemberFilter,
    auditCategory,
    auditFromIso,
    auditToIso,
    localAuditCount,
  ]);

  const handleLoadMoreLogs = useCallback(async () => {
    if (loadingMoreLogs) return;

    if (usingServerLogs && isOnline && ApiClient.hasToken()) {
      setLoadingMoreLogs(true);
      try {
        const res = await ApiClient.fetchAuditLogs({
          userId: selectedMemberFilter || undefined,
          category: auditCategory,
          from: auditFromIso,
          to: auditToIso,
          limit: AUDIT_PAGE_SIZE,
          offset: serverLogs.length,
        });
        setServerLogs((prev) => {
          const seen = new Set(prev.map((item) => item.id));
          const merged = [...prev];
          for (const item of res.logs) {
            if (!seen.has(item.id)) {
              seen.add(item.id);
              merged.push(item);
            }
          }
          return merged;
        });
        setServerTotal(res.total);
        setServerHasMore(res.hasMore);
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : t(locale, 'تعذر تحميل المزيد من السجلات', 'Failed to load more logs'),
          'error'
        );
      } finally {
        setLoadingMoreLogs(false);
      }
      return;
    }

    setOfflineVisibleCount((prev) => prev + AUDIT_PAGE_SIZE);
  }, [
    loadingMoreLogs,
    usingServerLogs,
    isOnline,
    selectedMemberFilter,
    auditCategory,
    auditFromIso,
    auditToIso,
    serverLogs.length,
    locale,
    showToast,
  ]);

  const filteredLocalLogs = useMemo(() => {
    const fromMs = auditFromIso ? new Date(auditFromIso).getTime() : null;
    const toMs = auditToIso ? new Date(auditToIso).getTime() : null;
    return localAuditLogs.filter((entry) => {
      if (selectedMemberFilter && entry.userId !== selectedMemberFilter) return false;
      if (!matchesCategory(entry.action, auditCategory)) return false;
      if (fromMs !== null || toMs !== null) {
        const ts = new Date(entry.createdAt).getTime();
        if (fromMs !== null && ts < fromMs) return false;
        if (toMs !== null && ts > toMs) return false;
      }
      return true;
    });
  }, [localAuditLogs, selectedMemberFilter, auditCategory, auditFromIso, auditToIso]);

  const displayedAuditLogs = usingServerLogs
    ? serverLogs
    : filteredLocalLogs.slice(0, offlineVisibleCount);
  const totalAuditLogs = usingServerLogs ? serverTotal : filteredLocalLogs.length;
  const hasMoreAuditLogs = usingServerLogs
    ? serverHasMore
    : offlineVisibleCount < filteredLocalLogs.length;
  const remainingAuditCount = Math.max(0, totalAuditLogs - displayedAuditLogs.length);
  const nextBatchCount = Math.min(AUDIT_PAGE_SIZE, remainingAuditCount);

  const handleViewMemberActivity = (memberId: string) => {
    setSelectedMemberFilter(memberId);
    setMemberFocusSignal({ memberId, nonce: Date.now() });
  };

  const handleExportBackup = async () => {
    if (!activePharmacy || !activeUser) return;
    try {
      const backup = await OfflinePharmacyService.exportLocalBackup(activePharmacy.id, activeUser);
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `pharma-backup-${activePharmacy.id}-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast(
        t(locale, 'تم تصدير النسخة الاحتياطية بنجاح على جهازك', 'Backup exported successfully.'),
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : t(locale, 'تعذر التصدير', 'Export failed'),
        'error'
      );
    }
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activePharmacy || !activeUser) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as CloudSnapshot;
      await OfflinePharmacyService.importLocalBackup(activePharmacy.id, parsed, activeUser);
      showToast(
        t(locale, 'تمت استعادة النسخة الاحتياطية ومزامنتها بنجاح!', 'Backup restored and synced!'),
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : t(locale, 'ملف النسخة الاحتياطية غير صالح.', 'Invalid backup file.'),
        'error'
      );
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="p-3 sm:p-5 max-w-5xl mx-auto space-y-5">
      {/* Personal Account & Credentials Card (Available to every active member) */}
      <MySecurityCard />

      {/* Team, Roles & Permissions Management (Owner / authorized Admin) */}
      <TeamManagementSection onViewMemberActivity={handleViewMemberActivity} />

      {/* Employee Sales & Payment Method Accountability */}
      <div
        ref={accountabilitySectionRef}
        data-testid="settings-accountability-card"
        className="rounded-xl"
      >
        <EmployeeAccountabilitySection
          selectedMemberId={selectedMemberFilter}
          onSelectMemberId={setSelectedMemberFilter}
          focusSignal={memberFocusSignal}
        />
      </div>

      {/* Immutable Audit Log (AUDIT_VIEW_ALL permission required) */}
      {canViewAudit && (
        <div className="ps-card overflow-hidden">
          <div className="px-4 sm:px-5 py-3 bg-ps-dark text-white flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 min-w-0">
              <ScrollText className="w-4 h-4 text-brand-400 shrink-0" />
              <h3 className="font-extrabold text-sm truncate">
                {t(locale, 'سجل المراجعة والنشاط غير القابل للتعديل', 'Immutable Activity & Audit Log')}
              </h3>
            </div>
            <span className="ps-stamp-dark shrink-0">
              {t(
                locale,
                `عرض ${displayedAuditLogs.length} / ${totalAuditLogs}`,
                `${displayedAuditLogs.length} / ${totalAuditLogs}`
              )}
            </span>
          </div>
          <div className="h-1 bg-brand-600 w-full" aria-hidden="true" />

          <div className="p-4 sm:p-5 space-y-3.5">
            <div className="flex items-start sm:items-center justify-between gap-3 flex-wrap">
              <p className="text-[11px] text-ps-muted font-semibold">
                {t(
                  locale,
                  'توثيق كامل للمبيعات والأسعار والجرد وتغييرات الصلاحيات مع القيم قبل وبعد التعديل',
                  'Read-only record of sales, prices, stock, and role/permission changes with before/after values'
                )}
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={selectedMemberFilter}
                  onChange={(e) => setSelectedMemberFilter(e.target.value)}
                  className="ps-select text-xs min-h-[36px] py-1 sm:w-44"
                >
                  <option value="">{t(locale, 'كل المستخدمين', 'All actors')}</option>
                  <option value="system">{t(locale, 'عمليات النظام (System)', 'System')}</option>
                  {pharmacyUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>

                <div
                  role="tablist"
                  aria-label={t(locale, 'تصفية سجل المراجعة', 'Audit log filter')}
                  className="inline-flex bg-ps-recessed border border-ps-border p-1 rounded-lg text-[11px] font-extrabold"
                >
                  {(
                    [
                      { id: 'ALL', ar: 'الكل', en: 'All' },
                      { id: 'SALES', ar: 'مبيعات', en: 'Sales' },
                      { id: 'INVENTORY', ar: 'مخزون', en: 'Stock' },
                      { id: 'TEAM', ar: 'فريق', en: 'Team' },
                    ] as { id: AuditCategory; ar: string; en: string }[]
                  ).map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      role="tab"
                      aria-selected={auditCategory === cat.id}
                      onClick={() => setAuditCategory(cat.id)}
                      className={`px-2.5 py-1 rounded-md transition-colors ${
                        auditCategory === cat.id
                          ? 'bg-ps-dark text-white shadow-sm'
                          : 'text-ps-muted hover:text-ps-navy hover:bg-white/70'
                      }`}
                    >
                      {locale === 'en' ? cat.en : cat.ar}
                    </button>
                  ))}
                </div>
              </div>
            </div>

          <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2.5 items-end bg-ps-recessed border border-ps-border rounded-xl p-2.5">
            <div>
              <label className="block text-[10px] font-extrabold text-slate-600 mb-1">
                {t(locale, 'من (تاريخ وساعة)', 'From (Date & Time)')}
              </label>
              <input
                type="datetime-local"
                dir="ltr"
                value={auditFromDateTime}
                onChange={(e) => setAuditFromDateTime(e.target.value)}
                className="ps-input text-xs min-h-[36px] py-1.5 ps-num bg-white"
              />
            </div>
            <div>
              <label className="block text-[10px] font-extrabold text-slate-600 mb-1">
                {t(locale, 'إلى (تاريخ وساعة)', 'To (Date & Time)')}
              </label>
              <input
                type="datetime-local"
                dir="ltr"
                value={auditToDateTime}
                onChange={(e) => setAuditToDateTime(e.target.value)}
                className="ps-input text-xs min-h-[36px] py-1.5 ps-num bg-white"
              />
            </div>
            {(auditFromDateTime || auditToDateTime) && (
              <button
                type="button"
                onClick={() => {
                  setAuditFromDateTime('');
                  setAuditToDateTime('');
                }}
                className="min-h-[36px] px-2.5 py-1.5 text-xs ps-link justify-center"
              >
                {t(locale, 'مسح التاريخ', 'Clear')}
              </button>
            )}
          </div>

          {!usingServerLogs && (
            <div className="px-3 py-2 rounded-xl bg-amber-50/70 border border-amber-200 text-[11px] font-semibold text-amber-950">
              {t(
                locale,
                'عرض النسخة المحفوظة محلياً حالياً — السجلات الأقدم تُحمَّل مباشرة من قاعدة البيانات عند الاتصال بالإنترنت.',
                'Showing locally cached entries — older records load directly from the database when online.'
              )}
            </div>
          )}

          <div className="divide-y divide-slate-100 max-h-[32rem] overflow-y-auto">
            {loadingLogs && displayedAuditLogs.length === 0 ? (
              <div className="py-10 flex items-center justify-center gap-2 text-xs font-bold text-ps-muted">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{t(locale, 'جاري تحميل السجلات...', 'Loading logs...')}</span>
              </div>
            ) : displayedAuditLogs.length === 0 ? (
              <p className="py-8 text-center text-xs font-bold text-ps-muted">
                {t(locale, 'لا توجد عمليات مطابقة للفلتر الحالي.', 'No audit entries match the selected filter.')}
              </p>
            ) : (
              displayedAuditLogs.map((log) => {
                const diff = formatDiffSummary(log);
                const linkedSale =
                  log.entityType === 'SaleInvoice' || log.action.startsWith('SALE_')
                    ? salesById.get(log.entityId) ?? null
                    : null;
                const linkedPurchase =
                  log.entityType === 'PurchaseInvoice' || log.action.startsWith('PURCHASE_')
                    ? purchasesById.get(log.entityId) ?? null
                    : null;
                return (
                  <div
                    key={log.id}
                    className="py-3 first:pt-1 last:pb-1 flex items-start justify-between gap-3 text-xs"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span
                        className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${getAuditDotColor(log)}`}
                      />
                      <div className="min-w-0 space-y-1">
                        <div className="font-bold text-ps-navy leading-snug">{log.summary}</div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-ps-muted font-semibold">
                          <span>
                            {t(locale, 'بواسطة', 'By')}:{' '}
                            <span className="text-slate-700 font-bold">{log.userName}</span>
                          </span>
                          {log.actorType === 'SYSTEM' && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 border border-slate-200 text-slate-700 text-[9px] font-extrabold inline-flex items-center gap-0.5">
                              <Bot className="w-2.5 h-2.5" />
                              SYSTEM
                            </span>
                          )}
                          {log.result === 'DENIED' && (
                            <span className="px-1.5 py-0.5 rounded bg-red-100 border border-red-200 text-red-900 text-[9px] font-extrabold inline-flex items-center gap-0.5">
                              <ShieldAlert className="w-2.5 h-2.5" />
                              {t(locale, 'مرفوض', 'DENIED')}
                            </span>
                          )}
                          {diff && (
                            <span
                              dir="ltr"
                              className="ps-stamp bg-brand-50 border-brand-200 text-brand-900"
                            >
                              {diff}
                            </span>
                          )}
                          {(linkedSale || linkedPurchase) && (
                            <button
                              type="button"
                              onClick={() => {
                                if (linkedSale) setSelectedSale(linkedSale);
                                else if (linkedPurchase) setSelectedPurchase(linkedPurchase);
                              }}
                              className="ps-link text-[11px] inline-flex items-center gap-1"
                            >
                              <Eye className="w-3 h-3 shrink-0" />
                              <span>{t(locale, 'عرض الفاتورة', 'View Invoice')}</span>
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    <span className="text-[11px] text-slate-500 font-semibold whitespace-nowrap ps-num shrink-0">
                      {new Date(log.createdAt).toLocaleString(
                        locale === 'en' ? 'en-US' : 'ar-EG',
                        {
                          month: 'short',
                          day: 'numeric',
                          hour: '2-digit',
                          minute: '2-digit',
                        }
                      )}
                    </span>
                  </div>
                );
              })
            )}
          </div>

          {hasMoreAuditLogs && (
            <div className="pt-2 border-t border-slate-100 flex justify-center">
              <button
                type="button"
                disabled={loadingMoreLogs}
                onClick={() => void handleLoadMoreLogs()}
                className="ps-btn-secondary w-full sm:w-auto px-5 py-2.5 text-xs font-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-60 ps-num"
              >
                {loadingMoreLogs ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>{t(locale, 'جاري تحميل المزيد...', 'Loading more...')}</span>
                  </>
                ) : (
                  <>
                    <ChevronDown className="w-4 h-4" />
                    <span>
                      {t(
                        locale,
                        `تحميل المزيد (${nextBatchCount} عملية إضافية)`,
                        `Load More (${nextBatchCount} more)`
                      )}
                    </span>
                  </>
                )}
              </button>
            </div>
          )}
          </div>
        </div>
      )}

      {/* PWA Install, Manual Backup & Logout Card */}
      <div className="ps-card overflow-hidden">
        <div className="px-4 sm:px-5 py-3 bg-ps-dark text-white flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <FileJson className="w-4 h-4 text-brand-400 shrink-0" />
            <h2 className="font-extrabold text-sm">
              {t(locale, 'النسخ الاحتياطي وتثبيت التطبيق وتسجيل الخروج', 'Backup, App Install & Sign Out')}
            </h2>
          </div>
          {canInstallPwa && (
            <button
              type="button"
              onClick={() => void installPwa()}
              className="px-3 py-1.5 rounded-md bg-brand-600 hover:bg-brand-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5 shrink-0" />
              <span>{t(locale, 'تثبيت التطبيق', 'Install App')}</span>
            </button>
          )}
        </div>
        <div className="h-1 bg-brand-600 w-full" aria-hidden="true" />

        <div className="p-4 sm:p-5 space-y-4">
          <p className="text-xs text-ps-muted font-medium leading-relaxed">
            {t(
              locale,
              'يتم النسخ السحابي تلقائياً عند توفر الإنترنت، ويمكن للمخولين تصدير نسخة يدوية. استعادة النسخ متاحة لمالك الصيدلية فقط.',
              'Cloud sync runs automatically when online. Backup restore is restricted to the pharmacy Owner.'
            )}
          </p>

          <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5 pt-2 border-t border-ps-border">
            {canExportBackup && (
              <button
                type="button"
                onClick={() => void handleExportBackup()}
                className="ps-btn-primary text-xs"
              >
                <Download className="w-4 h-4 shrink-0" />
                <span>{t(locale, 'تحميل نسخة احتياطية يدوية (JSON)', 'Export Backup (JSON)')}</span>
              </button>
            )}

            {canRestoreBackup && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json"
                  onChange={handleImportBackup}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="ps-btn-secondary text-xs"
                >
                  <Upload className="w-4 h-4 shrink-0" />
                  <span>{t(locale, 'استعادة نسخة احتياطية', 'Restore Backup')}</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => void logoutPharmacy()}
              className="min-h-[44px] px-4 py-2.5 rounded-lg bg-red-50 hover:bg-red-100 text-red-800 border border-red-300 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors sm:ms-auto"
            >
              <LogOut className="w-4 h-4 shrink-0" />
              <span>{t(locale, 'تسجيل خروج / تبديل حساب الصيدلية', 'Sign Out')}</span>
            </button>
          </div>
        </div>
      </div>

      <SaleInvoiceDetailsModal sale={selectedSale} onClose={() => setSelectedSale(null)} />
      <PurchaseInvoiceDetailsModal
        purchase={selectedPurchase}
        onClose={() => setSelectedPurchase(null)}
      />
    </div>
  );
};
