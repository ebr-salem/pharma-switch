import React, { useState } from 'react';
import { KeyRound, Lock, ShieldCheck } from 'lucide-react';
import { getRoleLabelArabic, getRoleLabelEnglish } from '@pharma/shared-domain';
import { ApiClient } from '../../../infrastructure/api/ApiClient';
import { localDb } from '../../../infrastructure/db/DexieDatabase';
import { useApp } from '../../context/AppContext';
import { t } from '../../i18n/teamTranslations';

export const MySecurityCard: React.FC = () => {
  const { activeUser, isOnline, locale, showToast } = useApp();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);

  if (!activeUser) return null;

  const roleLabel =
    locale === 'en' ? getRoleLabelEnglish(activeUser.role) : getRoleLabelArabic(activeUser.role);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPassword.trim()) {
      showToast(
        t(locale, 'أدخل كلمة المرور الجديدة.', 'Enter a new password.'),
        'error'
      );
      return;
    }
    if (!currentPassword.trim()) {
      showToast(
        t(locale, 'أدخل كلمة المرور الحالية للتأكيد.', 'Enter your current password to confirm.'),
        'error'
      );
      return;
    }
    if (!isOnline || !ApiClient.hasToken()) {
      showToast(
        t(
          locale,
          'تغيير كلمة المرور يتطلب اتصالاً بالإنترنت.',
          'Changing your password requires an internet connection.'
        ),
        'info'
      );
      return;
    }

    setSaving(true);
    try {
      const res = await ApiClient.updateMyCredentials({
        currentPinOrPassword: currentPassword.trim(),
        newPassword: newPassword.trim(),
      });
      ApiClient.setToken(res.token);
      await localDb.users.put(res.user);
      setCurrentPassword('');
      setNewPassword('');
      showToast(
        t(locale, 'تم تحديث كلمة المرور بنجاح.', 'Your password was updated.'),
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : t(locale, 'تعذر تحديث كلمة المرور', 'Failed to update password'),
        'error'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="ps-card overflow-hidden">
      <div className="px-4 sm:px-5 py-3 bg-ps-dark text-white flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 min-w-0">
          <KeyRound className="w-4 h-4 text-brand-400 shrink-0" />
          <h3 className="font-extrabold text-sm truncate">
            {t(locale, 'حسابي وكلمة المرور', 'My Account & Password')}
          </h3>
        </div>
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-950/70 border border-emerald-500/50 text-emerald-200 text-[11px] font-extrabold shrink-0">
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
          <span>{t(locale, 'نشط', 'Active')}</span>
        </span>
      </div>
      <div className="h-1 bg-brand-600 w-full" aria-hidden="true" />

      <div className="p-4 sm:p-5 space-y-4">
        <p className="text-xs text-ps-muted font-semibold flex flex-wrap items-center gap-1.5">
          <span className="text-ps-navy font-extrabold">{activeUser.name}</span>
          <span className="ps-stamp">@{activeUser.username}</span>
          <span className="text-brand-800 font-bold">{roleLabel}</span>
        </p>

        <form
          onSubmit={handleSubmit}
          className="flex flex-col sm:flex-row sm:items-end gap-3 pt-3 border-t border-ps-border"
        >
        <div className="flex-1">
          <label className="block text-[11px] font-extrabold text-slate-700 mb-1">
            {t(locale, 'كلمة مرور جديدة', 'New Password')}
          </label>
          <input
            type="password"
            minLength={6}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder={t(locale, '6 أحرف أو أرقام على الأقل', 'At least 6 characters')}
            className="ps-input text-xs"
          />
        </div>

        {newPassword.length > 0 && (
          <div className="flex-1">
            <label className="block text-[11px] font-extrabold text-slate-700 mb-1">
              {t(locale, 'تأكيد كلمة المرور الحالية', 'Current Password')}
            </label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="••••••••"
              className="ps-input text-xs"
            />
          </div>
        )}

        <button
          type="submit"
          disabled={saving || !isOnline || newPassword.length === 0}
          className="ps-btn-navy text-xs px-4 py-2.5 disabled:opacity-50 shrink-0"
        >
          <Lock className="w-3.5 h-3.5" />
          <span>
            {saving
              ? t(locale, 'جاري الحفظ...', 'Saving...')
              : t(locale, 'تغيير كلمة المرور', 'Update Password')}
          </span>
        </button>
      </form>
      </div>
    </div>
  );
};
