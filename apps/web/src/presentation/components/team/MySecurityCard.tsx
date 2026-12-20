import React, { useState } from 'react';
import { Eye, EyeOff, KeyRound, Lock, ShieldCheck } from 'lucide-react';
import {
  getRoleLabelArabic,
  getRoleLabelEnglish,
  validatePinFormat,
} from '@pharma/shared-domain';
import { ApiClient } from '../../../infrastructure/api/ApiClient';
import { localDb } from '../../../infrastructure/db/DexieDatabase';
import { useApp } from '../../context/AppContext';
import { t } from '../../i18n/teamTranslations';

export const MySecurityCard: React.FC = () => {
  const { activeUser, isOnline, locale, showToast } = useApp();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [showNewPin, setShowNewPin] = useState(false);
  const [saving, setSaving] = useState(false);

  if (!activeUser) return null;

  const isOwner = activeUser.role === 'OWNER';
  const roleLabel =
    locale === 'en' ? getRoleLabelEnglish(activeUser.role) : getRoleLabelArabic(activeUser.role);
  const pinValidation = newPin.length > 0 ? validatePinFormat(newPin) : null;

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPassword.trim()) {
      showToast(t(locale, 'أدخل كلمة المرور الجديدة.', 'Enter a new password.'), 'error');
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

  const handlePinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const check = validatePinFormat(newPin);
    if (!check.valid) {
      showToast(
        (locale === 'en' ? check.reasonEn : check.reasonAr) ??
          t(locale, 'رمز الـ PIN غير صالح.', 'Invalid PIN.'),
        'error'
      );
      return;
    }
    if (!currentPin.trim()) {
      showToast(
        t(locale, 'أدخل رمز الـ PIN الحالي للتأكيد.', 'Enter your current PIN to confirm.'),
        'error'
      );
      return;
    }
    if (!isOnline || !ApiClient.hasToken()) {
      showToast(
        t(
          locale,
          'تغيير رمز الـ PIN يتطلب اتصالاً بالإنترنت.',
          'Changing your PIN requires an internet connection.'
        ),
        'info'
      );
      return;
    }

    setSaving(true);
    try {
      const res = await ApiClient.updateMyCredentials({
        currentPinOrPassword: currentPin.trim(),
        newPinCode: newPin.trim(),
      });
      ApiClient.setToken(res.token);
      await localDb.users.put(res.user);
      setCurrentPin('');
      setNewPin('');
      showToast(
        t(locale, 'تم تحديث رمز الـ PIN بنجاح.', 'Your PIN was updated.'),
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : t(locale, 'تعذر تحديث رمز الـ PIN', 'Failed to update PIN'),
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
            {isOwner
              ? t(locale, 'حسابي وكلمة المرور', 'My Account & Password')
              : t(locale, 'حسابي ورمز الدخول (PIN)', 'My Account & Login PIN')}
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
          {activeUser.phone && (
            <span dir="ltr" className="ps-stamp">
              {activeUser.phone}
            </span>
          )}
          <span className="ps-stamp">@{activeUser.username}</span>
          <span className="text-brand-800 font-bold">{roleLabel}</span>
        </p>

        {isOwner ? (
          <form
            onSubmit={handlePasswordSubmit}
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
              className="ps-btn-primary text-xs px-4 py-2.5 disabled:opacity-50 shrink-0"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>
                {saving
                  ? t(locale, 'جاري الحفظ...', 'Saving...')
                  : t(locale, 'تغيير كلمة المرور', 'Update Password')}
              </span>
            </button>
          </form>
        ) : (
          <form
            onSubmit={handlePinSubmit}
            className="space-y-2.5 pt-3 border-t border-ps-border"
          >
            <div className="flex flex-col sm:flex-row sm:items-end gap-3">
              <div className="flex-1">
                <label className="block text-[11px] font-extrabold text-slate-700 mb-1">
                  {t(locale, 'رمز PIN جديد (4-6 أرقام)', 'New PIN (4-6 digits)')}
                </label>
                <div className="relative">
                  <input
                    type={showNewPin ? 'text' : 'password'}
                    inputMode="numeric"
                    dir="ltr"
                    maxLength={6}
                    value={newPin}
                    onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="7391"
                    className="ps-input ps-num text-xs text-center tracking-widest font-bold px-9"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPin((v) => !v)}
                    aria-label={
                      showNewPin
                        ? t(locale, 'إخفاء الرمز', 'Hide PIN')
                        : t(locale, 'إظهار الرمز', 'Show PIN')
                    }
                    className="absolute inset-y-0 end-2 flex items-center text-slate-500 hover:text-ps-navy"
                  >
                    {showNewPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {newPin.length > 0 && (
                <div className="flex-1">
                  <label className="block text-[11px] font-extrabold text-slate-700 mb-1">
                    {t(locale, 'تأكيد رمز الـ PIN الحالي', 'Current PIN')}
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    dir="ltr"
                    maxLength={6}
                    required
                    value={currentPin}
                    onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="••••"
                    className="ps-input ps-num text-xs text-center tracking-widest font-bold"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={saving || !isOnline || newPin.length === 0}
                className="ps-btn-primary text-xs px-4 py-2.5 disabled:opacity-50 shrink-0"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>
                  {saving
                    ? t(locale, 'جاري الحفظ...', 'Saving...')
                    : t(locale, 'تغيير الـ PIN', 'Update PIN')}
                </span>
              </button>
            </div>
            {pinValidation && !pinValidation.valid && (
              <p className="text-[11px] font-bold text-red-700">
                {locale === 'en' ? pinValidation.reasonEn : pinValidation.reasonAr}
              </p>
            )}
          </form>
        )}
      </div>
    </div>
  );
};
