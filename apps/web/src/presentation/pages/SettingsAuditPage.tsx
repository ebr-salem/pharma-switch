import React, { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  CheckCircle2,
  Download,
  FileJson,
  LogOut,
  ScrollText,
  Shield,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import {
  getRoleLabelArabic,
  hasPermission,
  type AuditLogEntry,
  type UserRole,
} from '@pharma/shared-domain';
import { localDb } from '../../infrastructure/db/DexieDatabase';
import { OfflinePharmacyService } from '../../application/OfflinePharmacyService';
import type { CloudSnapshot } from '../../infrastructure/api/ApiClient';
import { useApp } from '../context/AppContext';

function getAuditDotColor(action: AuditLogEntry['action']): string {
  switch (action) {
    case 'SALE_CREATED':
    case 'SUPPLIER_PAYMENT':
      return 'bg-emerald-500';
    case 'SALE_VOIDED':
    case 'PRODUCT_DELETED':
      return 'bg-red-500';
    case 'SALE_RETURNED':
    case 'PURCHASE_RETURNED':
    case 'STOCK_ADJUSTED':
      return 'bg-amber-500';
    default:
      return 'bg-brand-600';
  }
}

export const SettingsAuditPage: React.FC = () => {
  const {
    activePharmacy,
    activeUser,
    pharmacyUsers,
    logoutPharmacy,
    canInstallPwa,
    installPwa,
    showToast,
  } = useApp();

  const [showAddStaff, setShowAddStaff] = useState(false);
  const [staffName, setStaffName] = useState('');
  const [staffRole, setStaffRole] = useState<UserRole>('PHARMACIST');
  const [staffPin, setStaffPin] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const auditLogs =
    useLiveQuery(async () => {
      if (!activePharmacy) return [];
      const list = await localDb.auditLogs.where('pharmacyId').equals(activePharmacy.id).toArray();
      return list.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 40);
    }, [activePharmacy?.id]) ?? [];

  const canManageUsers = activeUser ? hasPermission(activeUser.role, 'MANAGE_USERS') : false;

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePharmacy || !activeUser) return;
    try {
      await OfflinePharmacyService.upsertStaffUser({
        pharmacyId: activePharmacy.id,
        actor: activeUser,
        staff: {
          name: staffName,
          username: staffName.toLowerCase().replace(/\s+/g, '_'),
          role: staffRole,
          pinCode: staffPin,
          active: true,
        },
      });
      setShowAddStaff(false);
      setStaffName('');
      setStaffPin('');
      showToast('تمت إضافة المستخدم وتفعيل صلاحياته بنجاح', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر إضافة المستخدم', 'error');
    }
  };

  const handleExportBackup = async () => {
    if (!activePharmacy) return;
    try {
      const backup = await OfflinePharmacyService.exportLocalBackup(activePharmacy.id);
      const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `pharma-backup-${activePharmacy.id}-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('تم تصدير النسخة الاحتياطية بنجاح على جهازك', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر التصدير', 'error');
    }
  };

  const handleImportBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !activePharmacy) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as CloudSnapshot;
      await OfflinePharmacyService.importLocalBackup(activePharmacy.id, parsed);
      showToast('تمت استعادة النسخة الاحتياطية ومزامنتها بنجاح!', 'success');
    } catch {
      showToast('ملف النسخة الاحتياطية غير صالح.', 'error');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="p-3 sm:p-5 max-w-5xl mx-auto space-y-5">
      {/* PWA Install + Manual Backup & Restore Card */}
      <div className="ps-card p-4 sm:p-5 space-y-4">
        <div className="flex items-start sm:items-center justify-between flex-wrap gap-3">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-brand-50 border border-brand-100 text-brand-700 flex items-center justify-center shrink-0 mt-0.5 sm:mt-0">
              <FileJson className="w-4 h-4" />
            </div>
            <div className="space-y-0.5">
              <h2 className="font-extrabold text-base text-ps-navy">
                النسخ الاحتياطي وتثبيت التطبيق على الهاتف
              </h2>
              <p className="text-xs text-ps-muted font-medium leading-relaxed">
                يتم النسخ السحابي تلقائياً عند توفر الإنترنت، ويمكنك أيضاً حفظ نسخة يدوية لنقلها لأي جهاز جديد بضغطة زر.
              </p>
            </div>
          </div>

          {canInstallPwa && (
            <button
              type="button"
              onClick={() => void installPwa()}
              className="ps-btn-primary text-xs w-full sm:w-auto"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>تثبيت التطبيق على الشاشة الرئيسية</span>
            </button>
          )}
        </div>

        <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2.5 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={() => void handleExportBackup()}
            className="ps-btn-navy text-xs"
          >
            <Download className="w-4 h-4 shrink-0" />
            <span>تحميل نسخة احتياطية يدوية (JSON)</span>
          </button>

          {activeUser && hasPermission(activeUser.role, 'BACKUP_RESTORE') && (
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
                <span>استعادة نسخة احتياطية</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => void logoutPharmacy()}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-800 border border-red-200 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 sm:mr-auto transition-colors"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            <span>تسجيل خروج / تبديل حساب الصيدلية</span>
          </button>
        </div>
      </div>

      {/* Users & Granular Shift Permissions */}
      <div className="ps-card p-4 sm:p-5 space-y-4">
        <div className="flex items-start sm:items-center justify-between gap-3 flex-wrap">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-brand-50 border border-brand-100 text-brand-700 flex items-center justify-center shrink-0 mt-0.5 sm:mt-0">
              <Shield className="w-4 h-4" />
            </div>
            <div className="space-y-0.5">
              <h3 className="font-extrabold text-base text-ps-navy">
                المستخدمون وصلاحيات الورديات
              </h3>
              <p className="text-xs text-ps-muted font-medium leading-relaxed">
                المالك فقط يرى صافي الأرباح ويملك إلغاء الفواتير، بينما المساعد يبيع ويسجل المرتجعات بأمان.
              </p>
            </div>
          </div>

          {canManageUsers && (
            <button
              type="button"
              onClick={() => setShowAddStaff(true)}
              className="ps-btn-primary text-xs px-3.5"
            >
              <UserPlus className="w-4 h-4 shrink-0" />
              <span>إضافة موظف</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {pharmacyUsers.map((u) => {
            const isActive = activeUser?.id === u.id;
            return (
              <div
                key={u.id}
                className={`p-3.5 rounded-xl border flex flex-col justify-between gap-2 ${
                  isActive
                    ? 'border-brand-600 bg-brand-50/70'
                    : 'border-ps-border bg-ps-recessed'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-extrabold text-sm text-ps-navy truncate">{u.name}</div>
                    <div className="text-xs text-brand-800 font-bold mt-0.5">
                      {getRoleLabelArabic(u.role)}
                    </div>
                  </div>
                  {isActive && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-brand-600 text-white text-[10px] font-extrabold shrink-0">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>نشط</span>
                    </span>
                  )}
                </div>

                {canManageUsers && (
                  <div className="pt-2 border-t border-slate-200/70 flex items-center justify-between text-[11px] text-slate-600 font-semibold">
                    <span>رمز الدخول السريع:</span>
                    <span className="ps-code px-2 py-0.5 rounded bg-white border border-ps-border text-ps-navy font-bold">
                      PIN: {u.pinCode}
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Immutable Audit Log */}
      <div className="ps-card p-4 sm:p-5 space-y-3.5">
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-100">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-slate-100 border border-ps-border text-ps-navy flex items-center justify-center shrink-0">
              <ScrollText className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-extrabold text-base text-ps-navy">
                سجل المراجعة والعمليات الدقيق
              </h3>
              <p className="text-[11px] text-ps-muted font-semibold">
                توثيق زمني غير قابل للتعديل لكل حركة بيع أو شراء أو جرد
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-ps-recessed border border-ps-border text-xs font-extrabold text-slate-600 ps-num shrink-0">
            آخر {auditLogs.length} عملية
          </span>
        </div>

        <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
          {auditLogs.length === 0 ? (
            <p className="py-8 text-center text-xs font-bold text-ps-muted">
              لا توجد عمليات مسجلة في السجل بعد.
            </p>
          ) : (
            auditLogs.map((log) => (
              <div
                key={log.id}
                className="py-3 first:pt-1 last:pb-1 flex items-start justify-between gap-3 text-xs"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <span
                    className={`w-2 h-2 rounded-full mt-1.5 shrink-0 ${getAuditDotColor(log.action)}`}
                  />
                  <div className="min-w-0">
                    <div className="font-bold text-ps-navy leading-snug">{log.summary}</div>
                    <div className="text-[11px] text-ps-muted font-semibold mt-0.5">
                      بواسطة: <span className="text-slate-700">{log.userName}</span>
                    </div>
                  </div>
                </div>

                <span className="text-[11px] text-slate-500 font-semibold whitespace-nowrap ps-num shrink-0">
                  {new Date(log.createdAt).toLocaleString('ar-EG', {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Add Staff Modal */}
      {showAddStaff && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="add-staff-title"
          className="ps-modal-backdrop fixed inset-0 z-50 bg-ps-dark/75 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onSubmit={handleAddStaff}
            className="ps-modal-panel bg-white w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl p-5 safe-sheet-bottom sm:pb-5 shadow-ps-modal border border-ps-border space-y-3.5"
          >
            <div className="flex items-center justify-between pb-3 border-b border-ps-border">
              <h3 id="add-staff-title" className="font-extrabold text-base text-ps-navy">
                إضافة صيدلي أو مساعد
              </h3>
              <button
                type="button"
                onClick={() => setShowAddStaff(false)}
                aria-label="إغلاق"
                className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-extrabold text-slate-700 mb-1">
                اسم الموظف
              </label>
              <input
                type="text"
                required
                value={staffName}
                onChange={(e) => setStaffName(e.target.value)}
                placeholder="مثال: د. محمود سمير"
                className="ps-input font-bold"
              />
            </div>

            <div>
              <label className="block text-xs font-extrabold text-slate-700 mb-1">
                الدور والصلاحيات
              </label>
              <select
                value={staffRole}
                onChange={(e) => setStaffRole(e.target.value as UserRole)}
                className="ps-select text-xs"
              >
                <option value="PHARMACIST">
                  صيدلي وردية (بيع + مشتريات + جرد بدون كشف الأرباح)
                </option>
                <option value="ASSISTANT">مساعد صيدلي / كاشير (بيع ومرتجع فقط)</option>
                <option value="OWNER">شريك / مالك كامل الصلاحيات</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-extrabold text-slate-700 mb-1">
                رمز الدخول السريع (PIN من 4 إلى 6 أرقام)
              </label>
              <input
                type="text"
                inputMode="numeric"
                dir="ltr"
                required
                minLength={4}
                maxLength={6}
                value={staffPin}
                onChange={(e) => setStaffPin(e.target.value)}
                placeholder="4444"
                className="ps-input ps-code font-extrabold text-center tracking-widest"
              />
            </div>

            <button type="submit" className="ps-btn-primary w-full py-3 font-extrabold">
              حفظ المستخدم
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
