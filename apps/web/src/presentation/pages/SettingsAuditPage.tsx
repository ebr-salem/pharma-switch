import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Bot,
  ChevronDown,
  Download,
  Eye,
  LogOut,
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
import {
  Badge,
  Button,
  DateField,
  EmptyState,
  SectionHeader,
  SegmentedTabs,
  SelectField,
} from '../components/ui';

type AuditCategory = 'ALL' | 'SALES' | 'INVENTORY' | 'TEAM';

const AUDIT_PAGE_SIZE = 40;

function getAuditDotColor(entry: AuditLogEntry): string {
  if (entry.result === 'DENIED') return 'bg-danger';
  switch (entry.action) {
    case 'SALE_CREATED':
    case 'SUPPLIER_PAYMENT':
    case 'USER_REACTIVATED':
      return 'bg-success';
    case 'SALE_VOIDED':
    case 'PRODUCT_DELETED':
    case 'USER_REMOVED':
    case 'USER_DELETED':
    case 'USER_LOCKED_OUT':
      return 'bg-danger';
    case 'SALE_RETURNED':
    case 'PURCHASE_RETURNED':
    case 'STOCK_ADJUSTED':
    case 'PRICE_CHANGED':
    case 'USER_SUSPENDED':
      return 'bg-warning';
    default:
      return 'bg-primary';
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

  useEffect(() => {
    setOfflineVisibleCount(AUDIT_PAGE_SIZE);
  }, [activePharmacy?.id, selectedMemberFilter, auditCategory, auditFromIso, auditToIso]);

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
        t(locale, 'تم تصدير النسخة الاحتياطية على جهازك.', 'Backup exported successfully.'),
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
        t(locale, 'تمت استعادة النسخة الاحتياطية ومزامنتها.', 'Backup restored and synced.'),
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
    <div className="px-3 py-4 sm:px-5 sm:py-6 max-w-5xl mx-auto space-y-8">
      <SectionHeader
        as="h2"
        size="page"
        title={t(locale, 'الإدارة والأمان', 'Team & Security')}
        subtitle={t(
          locale,
          'إدارة حسابك، الفريق والصلاحيات، سجل النشاط، والنسخ الاحتياطي',
          'Manage your account, team permissions, activity log, and backups'
        )}
      />

      {/* Personal Account & Credentials */}
      <MySecurityCard />

      {/* Team & Roles */}
      <TeamManagementSection onViewMemberActivity={handleViewMemberActivity} />

      {/* Employee Accountability */}
      <div ref={accountabilitySectionRef} data-testid="settings-accountability-card">
        <EmployeeAccountabilitySection
          selectedMemberId={selectedMemberFilter}
          onSelectMemberId={setSelectedMemberFilter}
          focusSignal={memberFocusSignal}
        />
      </div>

      {/* Immutable Audit Log */}
      {canViewAudit && (
        <section className="space-y-3">
          <SectionHeader
            as="h3"
            title={t(locale, 'سجل المراجعة والنشاط', 'Activity & Audit Log')}
            subtitle={t(
              locale,
              'سجل للقراءة فقط للمبيعات والأسعار والجرد وتغييرات الصلاحيات',
              'Read-only record of sales, prices, stock, and permission changes'
            )}
            badge={
              <span className="ps-stamp">
                {displayedAuditLogs.length} / {totalAuditLogs}
              </span>
            }
          />

          <div className="bg-surface border border-border rounded-[10px] overflow-hidden">
            {/* Filters */}
            <div className="p-4 bg-subtle/45 border-b border-border space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <SegmentedTabs<AuditCategory>
                  variant="segmented"
                  ariaLabel={t(locale, 'تصفية سجل المراجعة', 'Audit log filter')}
                  value={auditCategory}
                  onChange={setAuditCategory}
                  options={[
                    { id: 'ALL', label: t(locale, 'الكل', 'All') },
                    { id: 'SALES', label: t(locale, 'مبيعات', 'Sales') },
                    { id: 'INVENTORY', label: t(locale, 'مخزون', 'Stock') },
                    { id: 'TEAM', label: t(locale, 'فريق', 'Team') },
                  ]}
                />

                <SelectField
                  size="sm"
                  aria-label={t(locale, 'تصفية حسب المستخدم', 'Filter by user')}
                  containerClassName="sm:w-52"
                  value={selectedMemberFilter}
                  onChange={(e) => setSelectedMemberFilter(e.target.value)}
                >
                  <option value="">{t(locale, 'كل المستخدمين', 'All actors')}</option>
                  <option value="system">{t(locale, 'النظام (System)', 'System')}</option>
                  {pharmacyUsers.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </SelectField>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-[1fr_1fr_auto] gap-2.5 items-end">
                <DateField
                  size="sm"
                  includeTime
                  label={t(locale, 'من', 'From')}
                  value={auditFromDateTime}
                  onChange={(e) => setAuditFromDateTime(e.target.value)}
                />
                <DateField
                  size="sm"
                  includeTime
                  label={t(locale, 'إلى', 'To')}
                  value={auditToDateTime}
                  onChange={(e) => setAuditToDateTime(e.target.value)}
                />
                {(auditFromDateTime || auditToDateTime) && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setAuditFromDateTime('');
                      setAuditToDateTime('');
                    }}
                  >
                    {t(locale, 'مسح التاريخ', 'Clear')}
                  </Button>
                )}
              </div>

              {!usingServerLogs && (
                <div className="text-xs text-warning bg-warning-soft border border-warning-border rounded-md px-3 py-2">
                  {t(
                    locale,
                    'عرض السجلات المحفوظة محلياً حالياً — السجلات الأقدم تُحمّل عند الاتصال.',
                    'Showing locally cached entries — older records load when online.'
                  )}
                </div>
              )}
            </div>

            {/* Log Rows */}
            <div className="divide-y divide-border max-h-[32rem] overflow-y-auto">
              {loadingLogs && displayedAuditLogs.length === 0 ? (
                <EmptyState
                  title={t(locale, 'جاري تحميل السجلات...', 'Loading logs...')}
                  className="py-8"
                />
              ) : displayedAuditLogs.length === 0 ? (
                <EmptyState
                  title={t(locale, 'لا توجد عمليات مطابقة للفلتر الحالي', 'No matching audit entries')}
                  className="py-8"
                />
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
                      className="px-4 sm:px-5 py-3 flex items-start justify-between gap-3 text-xs"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        <span
                          aria-hidden="true"
                          className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${getAuditDotColor(log)}`}
                        />
                        <div className="min-w-0 space-y-1">
                          <div className="text-sm font-medium text-ink-primary leading-snug">
                            {log.summary}
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                            <span>
                              {t(locale, 'بواسطة', 'By')}:{' '}
                              <span className="text-ink-secondary font-medium">{log.userName}</span>
                            </span>
                            {log.actorType === 'SYSTEM' && (
                              <Badge tone="neutral" icon={<Bot className="w-3 h-3" />}>
                                SYSTEM
                              </Badge>
                            )}
                            {log.result === 'DENIED' && (
                              <Badge tone="danger" icon={<ShieldAlert className="w-3 h-3" />}>
                                {t(locale, 'مرفوض', 'DENIED')}
                              </Badge>
                            )}
                            {diff && (
                              <span dir="ltr" className="ps-stamp">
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
                                className="ps-link text-xs"
                              >
                                <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                                <span>{t(locale, 'عرض الفاتورة', 'View')}</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>

                      <span className="text-xs text-ink-muted whitespace-nowrap ps-num shrink-0">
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
              <div className="p-3.5 bg-subtle/45 border-t border-border flex justify-center">
                <Button
                  variant="secondary"
                  size="sm"
                  loading={loadingMoreLogs}
                  icon={<ChevronDown className="w-4 h-4" />}
                  onClick={() => void handleLoadMoreLogs()}
                >
                  {t(
                    locale,
                    `تحميل المزيد (${nextBatchCount})`,
                    `Load More (${nextBatchCount})`
                  )}
                </Button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Backup, Install & Sign Out */}
      <section className="space-y-3">
        <SectionHeader
          as="h3"
          title={t(locale, 'النسخ الاحتياطي والجلسة', 'Backup & Session')}
          subtitle={t(
            locale,
            'المزامنة السحابية تعمل تلقائياً عند توفر الإنترنت. استعادة النسخ متاحة للمالك فقط.',
            'Cloud sync runs automatically online. Backup restore is restricted to the pharmacy Owner.'
          )}
        />

        <div className="bg-surface border border-border rounded-[10px] p-4 sm:p-5 flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5">
          {canExportBackup && (
            <Button
              variant="secondary"
              size="md"
              icon={<Download className="w-4 h-4 text-ink-secondary" />}
              onClick={() => void handleExportBackup()}
            >
              {t(locale, 'تصدير نسخة احتياطية (JSON)', 'Export Backup (JSON)')}
            </Button>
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
              <Button
                variant="secondary"
                size="md"
                icon={<Upload className="w-4 h-4 text-ink-secondary" />}
                onClick={() => fileInputRef.current?.click()}
              >
                {t(locale, 'استعادة نسخة احتياطية', 'Restore Backup')}
              </Button>
            </>
          )}

          {canInstallPwa && (
            <Button
              variant="secondary"
              size="md"
              icon={<Download className="w-4 h-4 text-primary" />}
              onClick={() => void installPwa()}
            >
              {t(locale, 'تثبيت التطبيق', 'Install App')}
            </Button>
          )}

          <Button
            variant="destructive-outline"
            size="md"
            icon={<LogOut className="w-4 h-4" />}
            onClick={() => void logoutPharmacy()}
            className="sm:ms-auto"
          >
            {t(locale, 'تسجيل خروج', 'Sign Out')}
          </Button>
        </div>
      </section>

      <SaleInvoiceDetailsModal sale={selectedSale} onClose={() => setSelectedSale(null)} />
      <PurchaseInvoiceDetailsModal
        purchase={selectedPurchase}
        onClose={() => setSelectedPurchase(null)}
      />
    </div>
  );
};
