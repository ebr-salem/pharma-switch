import React, { useMemo, useState } from 'react';
import { Lock, RotateCcw } from 'lucide-react';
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
import { Badge, Button, Modal, Switch } from '../ui';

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
    <Modal
      isOpen
      onClose={onClose}
      title={`${t(locale, 'تخصيص صلاحيات', 'Customize Permissions')}: ${member.name}`}
      subtitle={`${roleLabel} • ${t(locale, `${enabled.size} صلاحية مفعلة`, `${enabled.size} effective`)}`}
      closeLabel={t(locale, 'إغلاق', 'Close')}
      size="xl"
      bodyClassName="p-0"
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t(locale, 'إلغاء', 'Cancel')}
          </Button>
          <Button variant="primary" loading={saving} onClick={() => void handleSave()}>
            {t(locale, 'حفظ الصلاحيات', 'Save Permissions')}
          </Button>
        </div>
      }
    >
      {/* Summary & Reset Strip */}
      <div className="px-5 py-3 bg-subtle/60 border-b border-border flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <Badge tone="success">
            {t(locale, `مضاف: +${visibleOverrides.granted.length}`, `Added: +${visibleOverrides.granted.length}`)}
          </Badge>
          <Badge tone="warning">
            {t(locale, `معطل: -${visibleOverrides.revoked.length}`, `Disabled: -${visibleOverrides.revoked.length}`)}
          </Badge>
        </div>

        <button type="button" onClick={restoreDefaults} className="text-xs ps-link">
          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
          <span>{t(locale, 'استعادة الافتراضي', 'Restore Defaults')}</span>
        </button>
      </div>

      {/* Grouped Hairline Permission Rows */}
      <div className="divide-y divide-border">
        {PERMISSION_GROUPS.map((group) => (
          <div key={group.id} className="px-5 py-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-ink-primary">
                {locale === 'en' ? group.labelEn : group.labelAr}
              </h4>
              {group.id === 'owner' && (
                <span className="inline-flex items-center gap-1 text-xs text-ink-muted">
                  <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{t(locale, 'للمالك فقط', 'Owner only')}</span>
                </span>
              )}
            </div>

            <div className="divide-y divide-border border border-border rounded-lg bg-surface">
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
                  <div
                    key={perm.key}
                    className={`px-4 py-3 ${locked ? 'bg-subtle/40' : ''}`}
                  >
                    <div className="flex items-start gap-3">
                      <Switch
                        checked={isOn}
                        disabled={locked}
                        onCheckedChange={() => togglePerm(perm.key, locked)}
                        label={locale === 'en' ? perm.labelEn : perm.labelAr}
                        description={locale === 'en' ? perm.hintEn : perm.hintAr}
                        className="flex-1"
                      />
                    </div>
                    {(isOwnerOnly || outsideCeiling || isCustomAdded || isCustomRevoked) && (
                      <div className="mt-1.5">
                        {isOwnerOnly ? (
                          <Badge tone="neutral" icon={<Lock className="w-3 h-3" />}>
                            {t(locale, 'مالك فقط', 'Owner')}
                          </Badge>
                        ) : outsideCeiling ? (
                          <Badge tone="neutral">
                            {t(locale, 'لدور المدير فقط', 'Admin only')}
                          </Badge>
                        ) : isCustomAdded ? (
                          <Badge tone="success">{t(locale, 'مخصصة', 'Custom +')}</Badge>
                        ) : isCustomRevoked ? (
                          <Badge tone="warning">{t(locale, 'معطلة', 'Disabled')}</Badge>
                        ) : null}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </Modal>
  );
};
