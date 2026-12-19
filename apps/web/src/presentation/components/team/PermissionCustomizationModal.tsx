import React, { useMemo, useState } from 'react';
import { Lock, RotateCcw, Shield, X } from 'lucide-react';
import {
  OWNER_ONLY_PERMISSIONS,
  PERMISSION_GROUPS,
  ROLE_DEFAULT_PERMISSIONS,
  ROLE_PERMISSION_CEILING,
  getRoleLabelArabic,
  getRoleLabelEnglish,
  hasPermission,
  sanitizePermissionOverrides,
  type AppUser,
  type Permission,
  type PermissionOverrides,
} from '@pharma/shared-domain';
import { useApp } from '../../context/AppContext';
import { t } from '../../i18n/teamTranslations';

interface PermissionCustomizationModalProps {
  member: AppUser;
  actor: AppUser;
  onClose: () => void;
  onSave: (overrides: PermissionOverrides, resetToDefaults: boolean) => Promise<void>;
}

export const PermissionCustomizationModal: React.FC<PermissionCustomizationModalProps> = ({
  member,
  actor,
  onClose,
  onSave,
}) => {
  const { locale } = useApp();
  const [saving, setSaving] = useState(false);

  const defaultSet = useMemo(
    () => new Set<Permission>(ROLE_DEFAULT_PERMISSIONS[member.role] ?? []),
    [member.role]
  );
  const ceilingSet = useMemo(
    () => new Set<Permission>(ROLE_PERMISSION_CEILING[member.role] ?? []),
    [member.role]
  );

  const initialEffective = useMemo(() => {
    const clean = sanitizePermissionOverrides(member.role, member.permissionOverrides);
    const eff = new Set<Permission>(defaultSet);
    for (const p of clean.granted) eff.add(p);
    for (const p of clean.revoked) eff.delete(p);
    return eff;
  }, [member.role, member.permissionOverrides, defaultSet]);

  const [enabled, setEnabled] = useState<Set<Permission>>(() => new Set(initialEffective));

  const togglePerm = (perm: Permission, locked: boolean) => {
    if (locked) return;
    setEnabled((prev) => {
      const next = new Set(prev);
      if (next.has(perm)) next.delete(perm);
      else next.add(perm);
      return next;
    });
  };

  const restoreDefaults = () => {
    setEnabled(new Set(defaultSet));
  };

  const computeOverrides = (): PermissionOverrides => {
    const granted: Permission[] = [];
    const revoked: Permission[] = [];
    for (const p of enabled) {
      if (!defaultSet.has(p) && ceilingSet.has(p) && !OWNER_ONLY_PERMISSIONS.includes(p)) {
        granted.push(p);
      }
    }
    for (const p of defaultSet) {
      if (!enabled.has(p)) {
        revoked.push(p);
      }
    }
    return sanitizePermissionOverrides(member.role, { granted, revoked });
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const overrides = computeOverrides();
      const isCleanDefault = overrides.granted.length === 0 && overrides.revoked.length === 0;
      await onSave(overrides, isCleanDefault);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const roleLabel =
    locale === 'en' ? getRoleLabelEnglish(member.role) : getRoleLabelArabic(member.role);

  const visibleOverrides = computeOverrides();

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="ps-modal-backdrop fixed inset-0 z-50 bg-ps-dark/75 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="ps-modal-panel bg-white w-full sm:max-w-2xl rounded-t-2xl sm:rounded-2xl shadow-ps-modal border border-ps-border max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-ps-border flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-brand-50 border border-brand-100 text-brand-700 flex items-center justify-center shrink-0">
              <Shield className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="font-extrabold text-sm sm:text-base text-ps-navy truncate">
                {t(locale, 'تخصيص صلاحيات', 'Customize Permissions')}: {member.name}
              </h3>
              <p className="text-[11px] text-ps-muted font-semibold">
                {roleLabel} •{' '}
                {t(
                  locale,
                  `${enabled.size} صلاحية مفعلة حالياً`,
                  `${enabled.size} effective permission(s)`
                )}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t(locale, 'إغلاق', 'Close')}
            className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Summary & Reset Defaults Bar */}
        <div className="px-4 sm:px-5 py-2.5 bg-ps-recessed border-b border-ps-border flex items-center justify-between gap-2 flex-wrap shrink-0 text-xs">
          <div className="flex items-center gap-2 flex-wrap font-bold">
            <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-900 border border-emerald-200 text-[10px]">
              {t(locale, `مضاف: +${visibleOverrides.granted.length}`, `Added: +${visibleOverrides.granted.length}`)}
            </span>
            <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-200 text-[10px]">
              {t(locale, `معطل عن الافتراضي: -${visibleOverrides.revoked.length}`, `Disabled: -${visibleOverrides.revoked.length}`)}
            </span>
          </div>

          <button
            type="button"
            onClick={restoreDefaults}
            className="min-h-[34px] px-3 py-1 rounded-lg bg-white hover:bg-slate-100 text-ps-navy border border-ps-border font-extrabold text-[11px] inline-flex items-center gap-1.5 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{t(locale, 'استعادة الصلاحيات الافتراضية', 'Restore Defaults')}</span>
          </button>
        </div>

        {/* Grouped Permissions */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4">
          {PERMISSION_GROUPS.map((group) => (
            <div key={group.id} className="space-y-2">
              <div className="text-xs font-extrabold text-ps-navy pb-1 border-b border-slate-100 flex items-center justify-between">
                <span>{locale === 'en' ? group.labelEn : group.labelAr}</span>
                {group.id === 'owner' && (
                  <span className="inline-flex items-center gap-1 text-[10px] text-slate-500 font-bold">
                    <Lock className="w-3 h-3" />
                    <span>{t(locale, 'مقيدة للمالك فقط', 'Owner Only')}</span>
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {group.permissions.map((perm) => {
                  const isOwnerOnly = OWNER_ONLY_PERMISSIONS.includes(perm.key);
                  const outsideCeiling = !ceilingSet.has(perm.key);
                  const actorMissingForDelegation =
                    actor.role !== 'OWNER' && !hasPermission(actor, perm.key);
                  const locked = isOwnerOnly || outsideCeiling || actorMissingForDelegation;

                  const isDefault = defaultSet.has(perm.key);
                  const isOn = !isOwnerOnly && enabled.has(perm.key);
                  const isCustomAdded = isOn && !isDefault;
                  const isCustomRevoked = !isOn && isDefault;

                  return (
                    <label
                      key={perm.key}
                      className={`p-3 rounded-xl border flex items-start gap-2.5 transition-colors ${
                        locked
                          ? 'bg-slate-50 border-slate-200 opacity-70 cursor-not-allowed'
                          : isOn
                            ? 'bg-brand-50/60 border-brand-200 hover:border-brand-300 cursor-pointer'
                            : 'bg-white border-ps-border hover:bg-ps-recessed cursor-pointer'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isOn}
                        disabled={locked}
                        onChange={() => togglePerm(perm.key, locked)}
                        className="mt-0.5 w-4 h-4 accent-brand-600 shrink-0"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-1.5 flex-wrap">
                          <span className="text-xs font-extrabold text-ps-navy">
                            {locale === 'en' ? perm.labelEn : perm.labelAr}
                          </span>
                          {isOwnerOnly ? (
                            <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-700 text-[9px] font-extrabold inline-flex items-center gap-0.5">
                              <Lock className="w-2.5 h-2.5" />
                              {t(locale, 'مالك فقط', 'Owner')}
                            </span>
                          ) : outsideCeiling ? (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[9px] font-bold">
                              {t(locale, 'لدور المدير فقط', 'Admin only')}
                            </span>
                          ) : isCustomAdded ? (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-900 text-[9px] font-extrabold">
                              {t(locale, 'مخصصة ✓', 'Custom +')}
                            </span>
                          ) : isCustomRevoked ? (
                            <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[9px] font-extrabold">
                              {t(locale, 'معطلة', 'Disabled')}
                            </span>
                          ) : isDefault ? (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[9px] font-bold">
                              {t(locale, 'افتراضي', 'Default')}
                            </span>
                          ) : null}
                        </div>
                        <p className="text-[10px] text-ps-muted font-semibold leading-snug">
                          {locale === 'en' ? perm.hintEn : perm.hintAr}
                        </p>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 border-t border-ps-border bg-white flex items-center justify-end gap-2 safe-sheet-bottom sm:pb-3 shrink-0">
          <button type="button" onClick={onClose} className="ps-btn-secondary text-xs px-4">
            {t(locale, 'إلغاء', 'Cancel')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="ps-btn-primary text-xs px-5"
          >
            {saving
              ? t(locale, 'جاري الحفظ...', 'Saving...')
              : t(locale, 'حفظ الصلاحيات', 'Save Permissions')}
          </button>
        </div>
      </div>
    </div>
  );
};
