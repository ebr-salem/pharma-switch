import React, { useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import {
  Download,
  FileJson,
  LogOut,
  ScrollText,
  Shield,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { getRoleLabelArabic, hasPermission, type UserRole } from '@pharma/shared-domain';
import { localDb } from '../../infrastructure/db/DexieDatabase';
import { OfflinePharmacyService } from '../../application/OfflinePharmacyService';
import type { CloudSnapshot } from '../../infrastructure/api/ApiClient';
import { useApp } from '../context/AppContext';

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

  const auditLogs = useLiveQuery(async () => {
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
      {/* PWA Install + Manual Backup & Restore Card (PRD Page 7) */}
      <div className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div>
            <h2 className="font-extrabold text-base text-slate-900 flex items-center gap-2">
              <FileJson className="w-5 h-5 text-teal-700" />
              <span>النسخ الاحتياطي وتثبيت التطبيق على الهاتف</span>
            </h2>
            <p className="text-xs text-slate-500">
              يتم النسخ السحابي تلقائياً عند توفر الإنترنت، ويمكنك أيضاً حفظ نسخة يدوية لنقلها لأي هاتف جديد بضغطة زر.
            </p>
          </div>
          {canInstallPwa && (
            <button
              type="button"
              onClick={() => void installPwa()}
              className="px-4 py-2.5 rounded-2xl bg-teal-700 text-white text-xs font-extrabold flex items-center gap-1.5"
            >
              <Download className="w-4 h-4" />
              <span>تثبيت التطبيق على الشاشة الرئيسية</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => void handleExportBackup()}
            className="px-4 py-2.5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center gap-1.5"
          >
            <Download className="w-4 h-4" />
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
                className="px-4 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 text-xs font-bold flex items-center gap-1.5"
              >
                <Upload className="w-4 h-4" />
                <span>استعادة نسخة احتياطية</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => void logoutPharmacy()}
            className="px-4 py-2.5 rounded-2xl bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-bold flex items-center gap-1.5 mr-auto"
          >
            <LogOut className="w-4 h-4" />
            <span>تسجيل خروج / تبديل حساب الصيدلية</span>
          </button>
        </div>
      </div>

      {/* Users & Granular Permissions */}
      <div className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-extrabold text-base text-slate-900 flex items-center gap-2">
              <Shield className="w-5 h-5 text-teal-700" />
              <span>المستخدمون وصلاحيات الورديات</span>
            </h3>
            <p className="text-xs text-slate-500">
              المالك فقط يرى صافي الأرباح ويملك إلغاء الفواتير، بينما المساعد يبيع ويسجل المرتجعات بأمان.
            </p>
          </div>
          {canManageUsers && (
            <button
              type="button"
              onClick={() => setShowAddStaff(true)}
              className="px-3.5 py-2 rounded-2xl bg-teal-700 text-white text-xs font-bold flex items-center gap-1.5"
            >
              <UserPlus className="w-4 h-4" />
              <span>+ موظف</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          {pharmacyUsers.map((u) => (
            <div
              key={u.id}
              className={`p-3.5 rounded-2xl border ${
                activeUser?.id === u.id
                  ? 'border-teal-600 bg-teal-50/50'
                  : 'border-slate-200 bg-slate-50/50'
              }`}
            >
              <div className="font-extrabold text-sm text-slate-900">{u.name}</div>
              <div className="text-xs text-teal-800 font-bold mt-0.5">
                {getRoleLabelArabic(u.role)}
              </div>
              {canManageUsers && (
                <div className="text-[11px] font-mono text-slate-500 mt-1">
                  رمز الدخول السريع PIN: {u.pinCode}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Immutable Audit Log (سجل العمليات والمراجعة - PRD Page 6) */}
      <div className="bg-white rounded-3xl border border-slate-200 p-4 sm:p-5 shadow-sm space-y-3">
        <h3 className="font-extrabold text-base text-slate-900 flex items-center gap-2">
          <ScrollText className="w-5 h-5 text-teal-700" />
          <span>سجل المراجعة والعمليات الدقيق (Audit Log)</span>
        </h3>

        <div className="divide-y divide-slate-100 max-h-96 overflow-y-auto">
          {auditLogs.map((log) => (
            <div key={log.id} className="py-2.5 flex items-start justify-between gap-2 text-xs">
              <div>
                <div className="font-bold text-slate-800">{log.summary}</div>
                <div className="text-[11px] text-slate-500">بواسطة: {log.userName}</div>
              </div>
              <span className="text-[11px] text-slate-400 whitespace-nowrap font-mono">
                {new Date(log.createdAt).toLocaleString('ar-EG', {
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Add Staff Modal */}
      {showAddStaff && (
        <div className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <form
            onSubmit={handleAddStaff}
            className="bg-white w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-3"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-extrabold text-base">إضافة صيدلي أو مساعد</h3>
              <button
                type="button"
                onClick={() => setShowAddStaff(false)}
                className="p-1.5 rounded-full bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <input
              type="text"
              required
              value={staffName}
              onChange={(e) => setStaffName(e.target.value)}
              placeholder="الاسم (مثال: د. محمود سمير)"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-bold"
            />
            <select
              value={staffRole}
              onChange={(e) => setStaffRole(e.target.value as UserRole)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-bold bg-white"
            >
              <option value="PHARMACIST">صيدلي وردية (بيع + مشتريات + جرد بدون كشف الأرباح)</option>
              <option value="ASSISTANT">مساعد صيدلي / كاشير (بيع ومرتجع فقط)</option>
              <option value="OWNER">شريك / مالك كامل الصلاحيات</option>
            </select>
            <input
              type="text"
              inputMode="numeric"
              required
              minLength={4}
              maxLength={6}
              value={staffPin}
              onChange={(e) => setStaffPin(e.target.value)}
              placeholder="رمز PIN سريع من 4 أرقام (مثال: 4444)"
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-bold text-center"
            />
            <button
              type="submit"
              className="w-full py-3 rounded-2xl bg-teal-700 text-white font-black text-sm"
            >
              حفظ المستخدم
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
