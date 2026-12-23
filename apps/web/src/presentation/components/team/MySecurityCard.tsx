import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import {
  getRoleLabelArabic,
  getRoleLabelEnglish,
  validatePinFormat,
} from '@pharma/shared-domain';
import { ApiClient } from '../../../infrastructure/api/ApiClient';
import { localDb } from '../../../infrastructure/db/DexieDatabase';
import { useApp } from '../../context/AppContext';
import { t } from '../../i18n/teamTranslations';
import { CopyPhoneChip } from '../CopyPhoneChip';
import { Badge, Button, SectionHeader, TextField } from '../ui';

export const MySecurityCard: React.FC = () => {
  const { activePharmacy, activeUser, isOnline, locale, showToast } = useApp();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [showNewPin, setShowNewPin] = useState(false);
  const [saving, setSaving] = useState(false);

  if (!activeUser) return null;

  const isOwner = activeUser.role === 'OWNER';
  const displayPhone = activeUser.phone || (isOwner ? activePharmacy?.phone : undefined);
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
    <section className="space-y-3">
      <SectionHeader
        as="h3"
        title={
          isOwner
            ? t(locale, 'حسابي وكلمة المرور', 'My Account & Password')
            : t(locale, 'حسابي ورمز الدخول (PIN)', 'My Account & Login PIN')
        }
        badge={<Badge tone="success">{t(locale, 'نشط', 'Active')}</Badge>}
      />

      <div className="bg-surface border border-border rounded-[10px] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-secondary">
          <span className="text-sm font-semibold text-ink-primary">{activeUser.name}</span>
          <span>•</span>
          <span className="text-primary font-medium">{roleLabel}</span>
          {displayPhone && <CopyPhoneChip phone={displayPhone} />}
          <span className="ps-stamp">@{activeUser.username}</span>
        </div>

        {isOwner ? (
          <form
            onSubmit={handlePasswordSubmit}
            className="flex flex-col sm:flex-row sm:items-end gap-3 pt-4 border-t border-border"
          >
            <TextField
              label={t(locale, 'كلمة مرور جديدة', 'New Password')}
              type="password"
              minLength={6}
              containerClassName="flex-1"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder={t(locale, '6 أحرف على الأقل', 'At least 6 characters')}
            />

            {newPassword.length > 0 && (
              <TextField
                label={t(locale, 'كلمة المرور الحالية', 'Current Password')}
                type="password"
                required
                containerClassName="flex-1"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="••••••••"
              />
            )}

            <Button
              type="submit"
              variant="primary"
              loading={saving}
              disabled={!isOnline || newPassword.length === 0}
              className="shrink-0"
            >
              {t(locale, 'تحديث كلمة المرور', 'Update Password')}
            </Button>
          </form>
        ) : (
          <form
            onSubmit={handlePinSubmit}
            className="flex flex-col sm:flex-row sm:items-end gap-3 pt-4 border-t border-border"
          >
            <TextField
              label={t(locale, 'رمز PIN جديد (4-6 أرقام)', 'New PIN (4–6 digits)')}
              type={showNewPin ? 'text' : 'password'}
              inputMode="numeric"
              dir="ltr"
              maxLength={6}
              containerClassName="flex-1"
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="7391"
              error={
                pinValidation && !pinValidation.valid
                  ? locale === 'en'
                    ? pinValidation.reasonEn
                    : pinValidation.reasonAr
                  : undefined
              }
              className="text-center tracking-[0.25em] font-semibold ps-num"
              trailingAdornment={
                <button
                  type="button"
                  onClick={() => setShowNewPin((v) => !v)}
                  aria-label={
                    showNewPin
                      ? t(locale, 'إخفاء الرمز', 'Hide PIN')
                      : t(locale, 'إظهار الرمز', 'Show PIN')
                  }
                  className="p-1 text-ink-muted hover:text-ink-primary"
                >
                  {showNewPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              }
            />

            {newPin.length > 0 && (
              <TextField
                label={t(locale, 'رمز PIN الحالي', 'Current PIN')}
                type="password"
                inputMode="numeric"
                dir="ltr"
                maxLength={6}
                required
                containerClassName="flex-1"
                value={currentPin}
                onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="••••"
                className="text-center tracking-[0.25em] font-semibold ps-num"
              />
            )}

            <Button
              type="submit"
              variant="primary"
              loading={saving}
              disabled={!isOnline || newPin.length === 0}
              className="shrink-0"
            >
              {t(locale, 'تحديث الـ PIN', 'Update PIN')}
            </Button>
          </form>
        )}
      </div>
    </section>
  );
};
