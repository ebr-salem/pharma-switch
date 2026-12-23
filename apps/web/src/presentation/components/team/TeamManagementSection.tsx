import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Ban,
  CheckCircle2,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  RefreshCw,
  Shield,
  Sliders,
  Trash2,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  canChangeMemberStatus,
  canCreateMember,
  canDeleteMember,
  canEditMemberProfile,
  canViewTeamManagement,
  getMemberStatus,
  getRoleLabelArabic,
  getRoleLabelEnglish,
  resolvePrimaryOwnerId,
  validateEgyptianMobile,
  validatePinFormat,
  type AppUser,
  type PermissionOverrides,
  type UserStatus,
} from '@pharma/shared-domain';
import { ApiClient, type TeamMemberSummary } from '../../../infrastructure/api/ApiClient';
import { OfflinePharmacyService } from '../../../application/OfflinePharmacyService';
import { useApp } from '../../context/AppContext';
import { t } from '../../i18n/teamTranslations';
import { EgyptianPhoneInput } from '../EgyptianPhoneInput';
import { CopyPhoneChip } from '../CopyPhoneChip';
import { WhatsAppIcon } from '../WhatsAppIcon';
import { IconActionButton, RowOverflowMenu, type OverflowMenuItem } from '../ActionControls';
import { PermissionCustomizationModal } from './PermissionCustomizationModal';
import { focusAndHighlightElement } from '../../utils/sectionJump';
import { Badge, Button, Checkbox, Modal, SectionHeader, TextField } from '../ui';

function generateStrongLocalPin(): string {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const arr = new Uint32Array(1);
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      crypto.getRandomValues(arr);
    } else {
      arr[0] = Math.floor(Math.random() * 10000);
    }
    const candidate = String(1000 + (arr[0] % 9000));
    if (validatePinFormat(candidate).valid) return candidate;
  }
  return '7391';
}

function formatWhatsAppPhone(raw: string): string {
  const eg = validateEgyptianMobile(raw);
  if (eg.valid) return eg.whatsapp;
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  if (/^01\d{9}$/.test(digits)) return `2${digits}`;
  if (digits.startsWith('00')) return digits.slice(2);
  return digits;
}

function buildInviteLink(pharmacyPhone: string, code: string): string {
  return `${window.location.origin}/#activate&phone=${encodeURIComponent(pharmacyPhone)}&code=${encodeURIComponent(code)}`;
}

function buildInviteMessage(params: {
  locale: 'ar' | 'en';
  pharmacyName: string;
  pharmacyPhone: string;
  memberName: string;
  memberPhone?: string;
  roleLabel: string;
  username: string;
  code: string;
  inviteUrl: string;
}): string {
  const loginIdentifierEn = params.memberPhone
    ? `- Your mobile number (for login): ${params.memberPhone}`
    : `- Username (for login): ${params.username}`;
  const loginIdentifierAr = params.memberPhone
    ? `- رقم موبايلك (للدخول): ${params.memberPhone}`
    : `- اسم المستخدم (للدخول): ${params.username}`;

  if (params.locale === 'en') {
    return [
      `Hello ${params.memberName},`,
      `You have been invited to join "${params.pharmacyName}" as ${params.roleLabel}.`,
      ``,
      `Direct activation link (auto-fills your pharmacy number and invite code so you can confirm or change your PIN):`,
      params.inviteUrl,
      ``,
      `Or activate manually:`,
      `- Pharmacy phone: ${params.pharmacyPhone}`,
      `- Invite code: ${params.code}`,
      loginIdentifierEn,
      `After activation, sign in using your pharmacy phone, your mobile number, and your PIN.`,
    ].join('\n');
  }
  return [
    `أهلاً ${params.memberName}،`,
    `تمت دعوتك للانضمام إلى "${params.pharmacyName}" بدور (${params.roleLabel}).`,
    ``,
    `اضغط على رابط التفعيل المباشر (هيملأ رقم الصيدلية ورمز الدعوة تلقائياً لتأكيد أو تغيير رمز الـ PIN):`,
    params.inviteUrl,
    ``,
    `أو بيانات التفعيل اليدوي:`,
    `- رقم الصيدلية: ${params.pharmacyPhone}`,
    `- رمز الدعوة: ${params.code}`,
    loginIdentifierAr,
    `بعد التفعيل، ادخل برقم الصيدلية ورقم موبايلك ورمز الـ PIN.`,
  ].join('\n');
}

interface TeamManagementSectionProps {
  onViewMemberActivity: (memberId: string) => void;
}

export const TeamManagementSection: React.FC<TeamManagementSectionProps> = ({
  onViewMemberActivity,
}) => {
  const { activePharmacy, activeUser, pharmacyUsers, isOnline, locale, showToast } = useApp();
  const [members, setMembers] = useState<TeamMemberSummary[]>([]);
  const [primaryOwnerId, setPrimaryOwnerId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Add Member modal
  const [addRole, setAddRole] = useState<'ADMIN' | 'STAFF' | null>(null);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newPin, setNewPin] = useState('');
  const [showNewPin, setShowNewPin] = useState(true);
  const [generateInvite, setGenerateInvite] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // One-time invite code display banner
  const [issuedInvite, setIssuedInvite] = useState<{
    memberName: string;
    memberPhone?: string;
    username: string;
    role: 'ADMIN' | 'STAFF';
    code: string;
    expiresAt: string | null;
  } | null>(null);
  const [inviteWhatsAppPhone, setInviteWhatsAppPhone] = useState('');
  const [sendingInviteForId, setSendingInviteForId] = useState<string | null>(null);
  const inviteBannerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!issuedInvite?.code) return;
    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(() => {
        focusAndHighlightElement(inviteBannerRef.current);
      });
    });
    return () => {
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
    };
  }, [issuedInvite?.code]);

  // Edit member modal
  const [editingMember, setEditingMember] = useState<TeamMemberSummary | null>(null);
  const [editName, setEditName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editTempPin, setEditTempPin] = useState('');
  const [showEditTempPin, setShowEditTempPin] = useState(true);
  const [editRegenInvite, setEditRegenInvite] = useState(false);

  // Permission editor modal
  const [permTarget, setPermTarget] = useState<TeamMemberSummary | null>(null);

  // Status confirmation modal
  const [statusTarget, setStatusTarget] = useState<{
    member: TeamMemberSummary;
    nextStatus: UserStatus;
  } | null>(null);

  // Permanent delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<TeamMemberSummary | null>(null);

  const loadMembers = useCallback(async () => {
    if (!activePharmacy || !activeUser || !isOnline || !ApiClient.hasToken()) return;
    setLoading(true);
    try {
      const res = await ApiClient.listTeamMembers();
      setMembers(res.members);
      setPrimaryOwnerId(res.primaryOwnerId ?? null);
    } catch {
      // Fallback to local snapshot below
    } finally {
      setLoading(false);
    }
  }, [activePharmacy, activeUser, isOnline]);

  useEffect(() => {
    void loadMembers();
  }, [loadMembers]);

  if (!activePharmacy || !activeUser || !canViewTeamManagement(activeUser)) {
    return null;
  }

  const displayedMembers: TeamMemberSummary[] =
    members.length > 0
      ? members
      : pharmacyUsers.map((u) => ({
          ...u,
          hasPassword: false,
          hasPin: Boolean(u.pinVerifier || u.pinCode),
          hasPendingInvite: false,
          inviteExpiresAt: null,
          effectivePermissions: [],
        }));

  const effectivePrimaryOwnerId =
    primaryOwnerId ?? activePharmacy.ownerUserId ?? resolvePrimaryOwnerId(displayedMembers);
  const ownerCount = displayedMembers.filter((m) => m.role === 'OWNER').length;

  const canAddStaff = canCreateMember(activeUser, 'STAFF').allowed;
  const canAddAdmin = canCreateMember(activeUser, 'ADMIN').allowed;

  const roleBadgeTone = (role: string): 'primary' | 'info' | 'neutral' => {
    if (role === 'OWNER') return 'primary';
    if (role === 'ADMIN') return 'info';
    return 'neutral';
  };

  const statusBadge = (status: UserStatus) => {
    if (status === 'ACTIVE')
      return (
        <Badge tone="success" icon={<CheckCircle2 className="w-3 h-3" />}>
          {t(locale, 'نشط', 'Active')}
        </Badge>
      );
    if (status === 'SUSPENDED')
      return (
        <Badge tone="warning" icon={<Ban className="w-3 h-3" />}>
          {t(locale, 'موقوف', 'Suspended')}
        </Badge>
      );
    return (
      <Badge tone="danger">
        {t(locale, 'مُزال (محفوظ للسجل)', 'Removed (archived)')}
      </Badge>
    );
  };

  const handleCreateMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addRole) return;
    if (!isOnline) {
      showToast(
        t(locale, 'إضافة الأعضاء تتطلب اتصالاً بالإنترنت.', 'Adding members requires internet.'),
        'info'
      );
      return;
    }
    const phoneCheck = validateEgyptianMobile(newPhone);
    if (!phoneCheck.valid) {
      showToast(
        (locale === 'en' ? phoneCheck.errorEn : phoneCheck.errorAr) ??
          t(locale, 'رقم موبايل الموظف غير صحيح.', 'Invalid member mobile number.'),
        'error'
      );
      return;
    }
    const pinCheck = validatePinFormat(newPin);
    if (!pinCheck.valid) {
      showToast(
        (locale === 'en' ? pinCheck.reasonEn : pinCheck.reasonAr) ??
          t(locale, 'رمز الـ PIN غير صالح.', 'Invalid PIN.'),
        'error'
      );
      return;
    }
    setSubmitting(true);
    try {
      const res = await ApiClient.createTeamMember({
        name: newName,
        phone: phoneCheck.e164,
        role: addRole,
        initialPinCode: newPin.trim(),
        generateInvite,
      });
      if (res.inviteCode) {
        setIssuedInvite({
          memberName: res.member.name,
          memberPhone: res.member.phone ?? phoneCheck.e164,
          username: res.member.username,
          role: addRole,
          code: res.inviteCode,
          expiresAt: res.inviteExpiresAt,
        });
        setInviteWhatsAppPhone(res.member.phone ?? phoneCheck.e164);
      }
      setAddRole(null);
      setNewName('');
      setNewPhone('');
      setNewPin('');
      setShowNewPin(true);
      setGenerateInvite(false);
      await loadMembers();
      void OfflinePharmacyService.synchronizePharmacy(activePharmacy.id, { forcePull: true });
      showToast(
        generateInvite
          ? t(locale, 'تم إنشاء حساب العضو وتجهيز رابط التفعيل.', 'Member created with activation link.')
          : t(
              locale,
              'تم إنشاء حساب العضو بنجاح — يمكنه الدخول الآن برقم موبايله والـ PIN.',
              'Member created — ready to sign in with their mobile number and PIN.'
            ),
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : t(locale, 'تعذر إضافة العضو', 'Failed to create member'),
        'error'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember || !isOnline) return;
    if (editPhone.trim().length > 0) {
      const check = validateEgyptianMobile(editPhone);
      if (!check.valid) {
        showToast((locale === 'en' ? check.errorEn : check.errorAr) ?? 'Invalid phone', 'error');
        return;
      }
    }
    setSubmitting(true);
    try {
      const res = await ApiClient.updateTeamMember(editingMember.id, {
        name: editName,
        username: editUsername,
        phone: editPhone.trim() ? validateEgyptianMobile(editPhone).e164 : '',
        ...(editTempPin.trim() ? { temporaryPinCode: editTempPin.trim() } : {}),
        ...(editRegenInvite ? { regenerateInvite: true } : {}),
      });
      if (res.inviteCode) {
        setIssuedInvite({
          memberName: res.member.name,
          memberPhone: res.member.phone ?? editPhone.trim(),
          username: res.member.username,
          role: editingMember.role === 'ADMIN' ? 'ADMIN' : 'STAFF',
          code: res.inviteCode,
          expiresAt: res.inviteExpiresAt,
        });
        setInviteWhatsAppPhone(res.member.phone ?? editPhone.trim());
      }
      setEditingMember(null);
      setEditPhone('');
      setEditTempPin('');
      setEditRegenInvite(false);
      await loadMembers();
      void OfflinePharmacyService.synchronizePharmacy(activePharmacy.id, { forcePull: true });
      showToast(t(locale, 'تم تحديث بيانات العضو.', 'Member updated.'), 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : t(locale, 'تعذر التحديث', 'Update failed'),
        'error'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSavePermissions = async (
    member: AppUser,
    overrides: PermissionOverrides,
    resetToDefaults: boolean
  ) => {
    try {
      await ApiClient.updateTeamMember(member.id, {
        permissionOverrides: overrides,
        resetToRoleDefaults: resetToDefaults,
      });
      await loadMembers();
      void OfflinePharmacyService.synchronizePharmacy(activePharmacy.id, { forcePull: true });
      showToast(
        resetToDefaults
          ? t(locale, 'تمت استعادة الصلاحيات الافتراضية.', 'Restored default permissions.')
          : t(locale, 'تم حفظ صلاحيات العضو وتطبيقها فوراً.', 'Permissions updated and applied.'),
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : t(locale, 'تعذر حفظ الصلاحيات', 'Failed to save permissions'),
        'error'
      );
      throw err;
    }
  };

  const handleConfirmStatus = async () => {
    if (!statusTarget || !isOnline) return;
    setSubmitting(true);
    try {
      await ApiClient.changeTeamMemberStatus(statusTarget.member.id, statusTarget.nextStatus);
      setStatusTarget(null);
      await loadMembers();
      void OfflinePharmacyService.synchronizePharmacy(activePharmacy.id, { forcePull: true });
      showToast(
        t(locale, 'تم تحديث حالة الحساب وإبطال أي جلسة قديمة.', 'Account status updated.'),
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : t(locale, 'تعذر تغيير الحالة', 'Status update failed'),
        'error'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !isOnline) return;
    const targetId = deleteTarget.id;
    const targetName = deleteTarget.name;
    setSubmitting(true);
    try {
      await ApiClient.deleteTeamMember(targetId);
      await OfflinePharmacyService.removeCachedUser(targetId);
      setMembers((prev) => prev.filter((m) => m.id !== targetId));
      setDeleteTarget(null);
      await loadMembers();
      void OfflinePharmacyService.synchronizePharmacy(activePharmacy.id, { forcePull: true });
      showToast(
        t(
          locale,
          `تم حذف حساب "${targetName}" نهائياً مع الحفاظ على السجل التاريخي.`,
          `Account "${targetName}" was permanently deleted while preserving history.`
        ),
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : t(locale, 'تعذر حذف العضو', 'Failed to delete member'),
        'error'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendWhatsAppActivation = async (member: TeamMemberSummary) => {
    if (!activePharmacy) return;
    if (!isOnline) {
      showToast(
        t(locale, 'إرسال دعوة التفعيل يتطلب اتصالاً بالإنترنت.', 'Sending activation invites requires internet.'),
        'info'
      );
      return;
    }
    if (sendingInviteForId) return;

    const waWin = window.open('about:blank', '_blank');
    setSendingInviteForId(member.id);
    try {
      const res = await ApiClient.updateTeamMember(member.id, { regenerateInvite: true });
      if (!res.inviteCode) {
        if (waWin && !waWin.closed) waWin.close();
        throw new Error(
          t(locale, 'تعذر إنشاء رابط التفعيل.', 'Failed to generate activation link.')
        );
      }

      const role: 'ADMIN' | 'STAFF' = member.role === 'ADMIN' ? 'ADMIN' : 'STAFF';
      const inviteUrl = buildInviteLink(activePharmacy.phone, res.inviteCode);
      const roleLabel =
        locale === 'en' ? getRoleLabelEnglish(role) : getRoleLabelArabic(role);
      const targetPhone = res.member.phone ?? member.phone ?? '';
      const inviteMessage = buildInviteMessage({
        locale,
        pharmacyName: activePharmacy.name,
        pharmacyPhone: activePharmacy.phone,
        memberName: res.member.name,
        memberPhone: targetPhone || undefined,
        roleLabel,
        username: res.member.username,
        code: res.inviteCode,
        inviteUrl,
      });
      const waDigits = formatWhatsAppPhone(targetPhone);
      const waHref = waDigits
        ? `https://wa.me/${waDigits}?text=${encodeURIComponent(inviteMessage)}`
        : `https://wa.me/?text=${encodeURIComponent(inviteMessage)}`;

      setIssuedInvite({
        memberName: res.member.name,
        memberPhone: targetPhone || undefined,
        username: res.member.username,
        role,
        code: res.inviteCode,
        expiresAt: res.inviteExpiresAt,
      });
      setInviteWhatsAppPhone(targetPhone);

      if (waWin && !waWin.closed) {
        waWin.opener = null;
        waWin.location.href = waHref;
      } else {
        window.setTimeout(() => {
          focusAndHighlightElement(inviteBannerRef.current);
        }, 50);
      }

      await loadMembers();
      void OfflinePharmacyService.synchronizePharmacy(activePharmacy.id, { forcePull: true });
      showToast(
        waWin
          ? t(
              locale,
              `تم تجهيز رابط التفعيل وفتح واتساب لـ "${res.member.name}"`,
              `Activation link ready — opening WhatsApp for "${res.member.name}"`
            )
          : t(
              locale,
              'تم تجهيز رابط التفعيل — اضغط على «إرسال على واتساب» بالأعلى',
              'Activation link ready — tap "Send via WhatsApp" above'
            ),
        'success'
      );
    } catch (err) {
      if (waWin && !waWin.closed) waWin.close();
      showToast(
        err instanceof Error
          ? err.message
          : t(locale, 'تعذر تجهيز رابط التفعيل', 'Failed to prepare activation link'),
        'error'
      );
    } finally {
      setSendingInviteForId(null);
    }
  };

  return (
    <section className="space-y-3">
      <SectionHeader
        as="h3"
        title={t(locale, 'إدارة الفريق والصلاحيات', 'Team & Permissions')}
        subtitle={t(
          locale,
          'المالك بتحكم كامل، المدير بصلاحيات واسعة قابلة للتخصيص، والموظف للعمل اليومي',
          'Owner has full control, Admin has customizable broad defaults, Staff handles daily counter tasks'
        )}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <IconActionButton
              placement="bottom"
              disabled={!isOnline || loading}
              onClick={() => void loadMembers()}
              label={t(locale, 'تحديث قائمة الفريق', 'Refresh team roster')}
              icon={<RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />}
            />

            {canAddAdmin && (
              <Button
                variant="secondary"
                size="sm"
                disabled={!isOnline}
                icon={<Shield className="w-3.5 h-3.5 text-ink-secondary" />}
                onClick={() => setAddRole('ADMIN')}
              >
                {t(locale, 'إضافة مدير', 'Add Admin')}
              </Button>
            )}

            {canAddStaff && (
              <Button
                variant="primary"
                size="sm"
                disabled={!isOnline}
                icon={<UserPlus className="w-3.5 h-3.5" />}
                onClick={() => setAddRole('STAFF')}
              >
                {t(locale, 'إضافة موظف', 'Add Staff')}
              </Button>
            )}
          </div>
        }
      />

      {!isOnline && (
        <div className="px-4 py-2.5 rounded-lg bg-warning-soft border border-warning-border text-xs font-medium text-warning">
          {t(
            locale,
            'أنت غير متصل — عرض آخر نسخة محفوظة. تعديل أعضاء الفريق يتطلب اتصالاً بالإنترنت.',
            'Offline — showing cached roster. Team changes require an active internet connection.'
          )}
        </div>
      )}

      {/* One-time Invite Code Callout */}
      {issuedInvite && (() => {
        const inviteUrl = buildInviteLink(activePharmacy.phone, issuedInvite.code);
        const roleLabel =
          locale === 'en'
            ? getRoleLabelEnglish(issuedInvite.role)
            : getRoleLabelArabic(issuedInvite.role);
        const inviteMessage = buildInviteMessage({
          locale,
          pharmacyName: activePharmacy.name,
          pharmacyPhone: activePharmacy.phone,
          memberName: issuedInvite.memberName,
          memberPhone: issuedInvite.memberPhone,
          roleLabel,
          username: issuedInvite.username,
          code: issuedInvite.code,
          inviteUrl,
        });
        const waDigits = formatWhatsAppPhone(inviteWhatsAppPhone);
        const waHref = waDigits
          ? `https://wa.me/${waDigits}?text=${encodeURIComponent(inviteMessage)}`
          : `https://wa.me/?text=${encodeURIComponent(inviteMessage)}`;

        return (
          <div
            ref={inviteBannerRef}
            className="p-4 rounded-[10px] bg-success-soft border border-success-border space-y-3"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="space-y-0.5">
                <div className="text-sm font-semibold text-success">
                  {t(
                    locale,
                    `رمز الدعوة لـ "${issuedInvite.memberName}" (يُعرض مرة واحدة)`,
                    `Invite code for "${issuedInvite.memberName}" (shown once)`
                  )}
                </div>
                <div className="text-xs text-ink-secondary flex flex-wrap items-center gap-1.5">
                  {issuedInvite.memberPhone ? (
                    <>
                      <span>{t(locale, 'موبايل العضو', 'Member phone')}:</span>
                      <CopyPhoneChip phone={issuedInvite.memberPhone} />
                      <span aria-hidden="true">•</span>
                    </>
                  ) : (
                    <>
                      <span>
                        {t(locale, 'اسم المستخدم', 'Username')}:{' '}
                        <span className="ps-code font-medium">{issuedInvite.username}</span>
                      </span>
                      <span aria-hidden="true">•</span>
                    </>
                  )}
                  <span>{t(locale, 'رقم الصيدلية', 'Pharmacy phone')}:</span>
                  <CopyPhoneChip phone={activePharmacy.phone} />
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIssuedInvite(null)}
                aria-label={t(locale, 'إغلاق', 'Close')}
                className="w-8 h-8 rounded-md text-ink-secondary hover:bg-white/70 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2.5 flex-wrap">
              <span
                dir="ltr"
                className="ps-code px-3 py-2 rounded-lg bg-surface border border-success-border text-ink-primary font-semibold text-base tracking-wider"
              >
                {issuedInvite.code}
              </span>

              <div className="flex-1 min-w-[210px] max-w-xs">
                <EgyptianPhoneInput
                  value={inviteWhatsAppPhone}
                  onChange={setInviteWhatsAppPhone}
                  emitFormat="e164"
                  locale={locale}
                  inputClassName="min-h-[38px] py-1.5 text-xs"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <a
                href={waHref}
                target="_blank"
                rel="noreferrer"
                className="min-h-[36px] px-3 py-1.5 rounded-lg bg-success hover:opacity-90 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-opacity"
              >
                <WhatsAppIcon className="w-4 h-4 shrink-0" />
                <span>{t(locale, 'إرسال على واتساب', 'Send via WhatsApp')}</span>
              </a>

              <Button
                variant="secondary"
                size="sm"
                icon={<Copy className="w-3.5 h-3.5" />}
                onClick={() => {
                  void navigator.clipboard?.writeText(inviteMessage);
                  showToast(
                    t(locale, 'تم نسخ رسالة الدعوة والرابط بالكامل', 'Copied invite message & link'),
                    'success'
                  );
                }}
              >
                {t(locale, 'نسخ الرسالة والرابط', 'Copy Message & Link')}
              </Button>

              <Button
                variant="ghost"
                size="sm"
                icon={<Copy className="w-3.5 h-3.5" />}
                onClick={() => {
                  void navigator.clipboard?.writeText(issuedInvite.code);
                  showToast(t(locale, 'تم نسخ رمز الدعوة', 'Invite code copied'), 'success');
                }}
              >
                {t(locale, 'نسخ الرمز فقط', 'Copy Code')}
              </Button>
            </div>

            <p className="text-xs text-ink-secondary">
              {t(
                locale,
                'الرابط يملأ رقم الصيدلية ورمز الدعوة تلقائياً للموظف، ويُولّد رمز PIN آمن على جهازه مباشرة.',
                'The link pre-fills pharmacy phone and invite code; a strong PIN is generated locally on their device.'
              )}
            </p>
          </div>
        );
      })()}

      {/* Team Members Roster */}
      <div className="bg-surface border border-border rounded-[10px] overflow-hidden divide-y divide-border">
        {displayedMembers.map((member) => {
          const status = getMemberStatus(member);
          const isSelf = member.id === activeUser.id;
          const canEdit =
            !isSelf &&
            status !== 'REMOVED' &&
            canEditMemberProfile(activeUser, member).allowed;
          const canCustomizePerms =
            !isSelf &&
            status !== 'REMOVED' &&
            member.role !== 'OWNER' &&
            ((member.role === 'ADMIN' && activeUser.role === 'OWNER') ||
              (member.role === 'STAFF' &&
                canEditMemberProfile(activeUser, member).allowed));
          const canSuspend =
            !isSelf &&
            status === 'ACTIVE' &&
            canChangeMemberStatus(
              activeUser,
              member,
              'SUSPENDED',
              displayedMembers,
              effectivePrimaryOwnerId
            ).allowed;
          const canReactivate =
            !isSelf &&
            status === 'SUSPENDED' &&
            canChangeMemberStatus(
              activeUser,
              member,
              'ACTIVE',
              displayedMembers,
              effectivePrimaryOwnerId
            ).allowed;
          const canDelete =
            !isSelf &&
            canDeleteMember(activeUser, member, displayedMembers, effectivePrimaryOwnerId).allowed;
          const hasServerActivationState = members.length > 0;
          const isUnactivated =
            status === 'ACTIVE' &&
            member.role !== 'OWNER' &&
            (member.hasPendingInvite || (hasServerActivationState && !member.hasPin));
          const canSendActivation = !isSelf && canEdit && isUnactivated;

          const customGranted = member.permissionOverrides?.granted?.length ?? 0;
          const customRevoked = member.permissionOverrides?.revoked?.length ?? 0;
          const isPrimaryOwner = member.role === 'OWNER' && member.id === effectivePrimaryOwnerId;
          const roleLabel =
            member.role === 'OWNER' && ownerCount > 1
              ? isPrimaryOwner
                ? t(locale, 'المالك الرئيسي', 'Primary Owner')
                : t(locale, 'مالك تابع', 'Co-Owner')
              : locale === 'en'
                ? getRoleLabelEnglish(member.role)
                : getRoleLabelArabic(member.role);

          const overflowItems: OverflowMenuItem[] = [];
          if (canSendActivation) {
            overflowItems.push({
              id: 'whatsapp-activate',
              label:
                sendingInviteForId === member.id
                  ? t(locale, 'جاري تجهيز الرابط...', 'Preparing link...')
                  : t(locale, 'تفعيل عبر واتساب', 'Activate via WhatsApp'),
              icon:
                sendingInviteForId === member.id ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <WhatsAppIcon className="w-4 h-4" />
                ),
              tone: 'success',
              disabled: !isOnline || sendingInviteForId !== null,
              onClick: () => {
                void handleSendWhatsAppActivation(member);
              },
            });
          }
          if (canSuspend) {
            overflowItems.push({
              id: 'suspend',
              label: t(locale, 'إيقاف مؤقت', 'Suspend'),
              icon: <Ban className="w-4 h-4" />,
              tone: 'warning',
              disabled: !isOnline,
              onClick: () => setStatusTarget({ member, nextStatus: 'SUSPENDED' }),
            });
          }
          if (canReactivate) {
            overflowItems.push({
              id: 'reactivate',
              label: t(locale, 'إعادة تفعيل', 'Reactivate'),
              icon: <UserCheck className="w-4 h-4" />,
              tone: 'success',
              disabled: !isOnline,
              onClick: () => setStatusTarget({ member, nextStatus: 'ACTIVE' }),
            });
          }
          if (canDelete) {
            overflowItems.push({
              id: 'delete',
              label: t(locale, 'حذف نهائي', 'Delete Permanently'),
              icon: <Trash2 className="w-4 h-4" />,
              tone: 'danger',
              dividerBefore: overflowItems.length > 0,
              disabled: !isOnline,
              onClick: () => setDeleteTarget(member),
            });
          }

          return (
            <div
              key={member.id}
              data-testid={`team-member-row-${member.id}`}
              className={`px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                isSelf
                  ? 'bg-primary-soft/45'
                  : status !== 'ACTIVE'
                    ? 'bg-subtle/50 opacity-90'
                    : 'bg-surface hover:bg-subtle/35'
              }`}
            >
              <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                <IconActionButton
                  label={t(locale, 'عرض النشاط والمبيعات', 'View Activity & Sales')}
                  icon={<Activity className="w-4 h-4 text-primary" />}
                  onClick={() => onViewMemberActivity(member.id)}
                  data-testid={`member-action-activity-${member.id}`}
                  className="mt-0.5 sm:mt-0"
                />

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-semibold text-sm text-ink-primary truncate">
                      {member.name}
                    </span>
                    {isSelf && (
                      <Badge tone="primary">{t(locale, 'أنت', 'You')}</Badge>
                    )}
                    <Badge tone={roleBadgeTone(member.role)}>{roleLabel}</Badge>
                    {statusBadge(status)}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-ink-muted">
                    <span className="ps-code">@{member.username}</span>
                    {member.phone && (
                      <CopyPhoneChip phone={member.phone} />
                    )}

                    {member.role !== 'OWNER' && (customGranted > 0 || customRevoked > 0) && (
                      <Badge tone="warning">
                        {t(
                          locale,
                          `مخصصة (+${customGranted}/-${customRevoked})`,
                          `Custom (+${customGranted}/-${customRevoked})`
                        )}
                      </Badge>
                    )}

                    {member.hasPendingInvite && (
                      <Badge tone="info" icon={<KeyRound className="w-3 h-3" />}>
                        {t(locale, 'بانتظار التفعيل', 'Invite Pending')}
                      </Badge>
                    )}

                    {hasServerActivationState &&
                      !member.hasPin &&
                      !member.hasPendingInvite &&
                      status === 'ACTIVE' &&
                      member.role !== 'OWNER' && (
                        <Badge tone="warning" icon={<KeyRound className="w-3 h-3" />}>
                          {t(locale, 'غير مفعّل بعد', 'Not Activated')}
                        </Badge>
                      )}
                  </div>
                </div>
              </div>

              {(canCustomizePerms || canEdit || overflowItems.length > 0) && (
                <div className="flex items-center justify-start sm:justify-end gap-1.5 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-border">
                  {canCustomizePerms && (
                    <IconActionButton
                      variant="brand"
                      disabled={!isOnline}
                      label={t(locale, 'تخصيص الصلاحيات', 'Customize Permissions')}
                      icon={<Sliders className="w-4 h-4" />}
                      onClick={() => setPermTarget(member)}
                      data-testid={`member-action-perms-${member.id}`}
                    />
                  )}

                  {canEdit && (
                    <IconActionButton
                      disabled={!isOnline}
                      label={t(locale, 'تعديل بيانات العضو', 'Edit Member')}
                      icon={<Edit3 className="w-4 h-4" />}
                      onClick={() => {
                        setEditingMember(member);
                        setEditName(member.name);
                        setEditUsername(member.username);
                        setEditPhone(member.phone ?? '');
                        setEditTempPin('');
                        setShowEditTempPin(true);
                        setEditRegenInvite(false);
                      }}
                      data-testid={`member-action-edit-${member.id}`}
                    />
                  )}

                  <RowOverflowMenu
                    buttonLabel={t(locale, 'خيارات إضافية', 'More actions')}
                    items={overflowItems}
                    data-testid={`member-action-more-${member.id}`}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Add Staff / Add Admin Modal */}
      <Modal
        isOpen={Boolean(addRole)}
        onClose={() => setAddRole(null)}
        title={
          addRole === 'ADMIN'
            ? t(locale, 'إضافة مدير إضافي (Admin)', 'Add Admin')
            : t(locale, 'إضافة موظف جديد', 'Add Staff Member')
        }
        closeLabel={t(locale, 'إغلاق', 'Close')}
        size="md"
      >
        {addRole && (
          <form onSubmit={handleCreateMember} className="space-y-4">
            <p className="p-3 rounded-lg bg-subtle border border-border text-xs text-ink-secondary leading-relaxed">
              {addRole === 'ADMIN'
                ? t(
                    locale,
                    'يحصل المدير تلقائياً على الصلاحيات الإدارية اليومية ويمكنك تخصيصها بعد الإنشاء. لا يمكنه إنشاء مدير آخر أو تعديل حساب المالك.',
                    'Admin receives broad default operational & reporting permissions (customizable anytime). Cannot create Admins or modify the Owner.'
                  )
                : t(
                    locale,
                    'يحصل الموظف على صلاحيات البيع اليومية والمرتجع وعرض مبيعاته الشخصية فقط، ويمكن إضافة صلاحيات المخزن لاحقاً.',
                    'Staff receives daily POS, returns, and own-sales access by default. Inventory permissions can be granted separately.'
                  )}
            </p>

            <TextField
              label={t(locale, 'الاسم الكامل', 'Full Name')}
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={t(locale, 'مثال: د. سارة علي', 'e.g. Dr. Sara Ali')}
            />

            <div className="space-y-1.5">
              <label className="block text-[13px] font-medium text-ink-primary leading-snug">
                {t(locale, 'رقم موبايل الموظف / واتساب', 'Employee Mobile / WhatsApp')}
                <span className="text-danger ms-0.5" aria-hidden="true">*</span>
              </label>
              <EgyptianPhoneInput
                required
                value={newPhone}
                onChange={setNewPhone}
                emitFormat="e164"
                locale={locale}
              />
              <p className="text-xs text-ink-muted">
                {t(
                  locale,
                  'يُستخدم لتسجيل الدخول وإرسال رابط التفعيل عبر واتساب.',
                  'Used for login and WhatsApp activation.'
                )}
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-[13px] font-medium text-ink-primary">
                  {t(locale, 'رمز الدخول السريع (PIN)', 'Login PIN (4–6 digits)')}
                  <span className="text-danger ms-0.5" aria-hidden="true">*</span>
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setNewPin(generateStrongLocalPin());
                    setShowNewPin(true);
                  }}
                  className="text-xs ps-link"
                >
                  <RefreshCw className="w-3 h-3" aria-hidden="true" />
                  <span>{t(locale, 'توليد PIN قوي', 'Generate')}</span>
                </button>
              </div>
              <TextField
                type={showNewPin ? 'text' : 'password'}
                inputMode="numeric"
                dir="ltr"
                required
                minLength={4}
                maxLength={6}
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="7391"
                error={
                  newPin.length >= 4 && !validatePinFormat(newPin).valid
                    ? locale === 'en'
                      ? validatePinFormat(newPin).reasonEn
                      : validatePinFormat(newPin).reasonAr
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
            </div>

            <Checkbox
              checked={generateInvite}
              onChange={(e) => setGenerateInvite(e.target.checked)}
              label={t(
                locale,
                'إنشاء رابط تفعيل عبر واتساب (اختياري)',
                'Generate WhatsApp activation link (optional)'
              )}
            />

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setAddRole(null)}>
                {t(locale, 'إلغاء', 'Cancel')}
              </Button>
              <Button type="submit" variant="primary" loading={submitting}>
                {t(locale, 'إنشاء الحساب', 'Create Account')}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Edit Member Modal */}
      <Modal
        isOpen={Boolean(editingMember)}
        onClose={() => setEditingMember(null)}
        title={
          editingMember
            ? `${t(locale, 'تعديل حساب', 'Edit Account')}: ${editingMember.name}`
            : ''
        }
        closeLabel={t(locale, 'إغلاق', 'Close')}
        size="md"
      >
        {editingMember && (
          <form onSubmit={handleSaveEdit} className="space-y-4">
            <TextField
              label={t(locale, 'الاسم', 'Name')}
              required
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <TextField
                label={t(locale, 'اسم المستخدم', 'Username')}
                dir="ltr"
                monospace
                required
                value={editUsername}
                onChange={(e) => setEditUsername(e.target.value)}
              />
              <div className="space-y-1.5">
                <label className="block text-[13px] font-medium text-ink-primary leading-snug">
                  {t(locale, 'رقم الموبايل / واتساب', 'Phone / WhatsApp')}
                </label>
                <EgyptianPhoneInput
                  value={editPhone}
                  onChange={setEditPhone}
                  emitFormat="e164"
                  locale={locale}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-[13px] font-medium text-ink-primary">
                  {t(locale, 'تعيين رمز PIN مؤقت جديد (اختياري)', 'Reset Temporary PIN (optional)')}
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setEditTempPin(generateStrongLocalPin());
                    setShowEditTempPin(true);
                  }}
                  className="text-xs ps-link shrink-0"
                >
                  <RefreshCw className="w-3 h-3" aria-hidden="true" />
                  <span>{t(locale, 'توليد', 'Generate')}</span>
                </button>
              </div>
              <TextField
                type={showEditTempPin ? 'text' : 'password'}
                inputMode="numeric"
                dir="ltr"
                maxLength={6}
                value={editTempPin}
                onChange={(e) => setEditTempPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="••••"
                helperText={t(locale, 'اتركه فارغاً للإبقاء على الرمز الحالي', 'Leave blank to keep current PIN')}
                error={
                  editTempPin.length >= 4 && !validatePinFormat(editTempPin).valid
                    ? locale === 'en'
                      ? validatePinFormat(editTempPin).reasonEn
                      : validatePinFormat(editTempPin).reasonAr
                    : undefined
                }
                className="text-center tracking-[0.25em] font-semibold ps-num"
                trailingAdornment={
                  <button
                    type="button"
                    onClick={() => setShowEditTempPin((v) => !v)}
                    aria-label={
                      showEditTempPin
                        ? t(locale, 'إخفاء الرمز', 'Hide PIN')
                        : t(locale, 'إظهار الرمز', 'Show PIN')
                    }
                    className="p-1 text-ink-muted hover:text-ink-primary"
                  >
                    {showEditTempPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                }
              />
            </div>

            <Checkbox
              checked={editRegenInvite}
              onChange={(e) => setEditRegenInvite(e.target.checked)}
              label={t(
                locale,
                'إصدار رمز دعوة جديد (يلغي الرموز والجلسات السابقة)',
                'Issue a new invite code (revokes previous invites/sessions)'
              )}
            />

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setEditingMember(null)}>
                {t(locale, 'إلغاء', 'Cancel')}
              </Button>
              <Button type="submit" variant="primary" loading={submitting}>
                {t(locale, 'حفظ التغييرات', 'Save Changes')}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      {/* Permission Customization Modal */}
      {permTarget && (
        <PermissionCustomizationModal
          member={permTarget}
          actor={activeUser}
          onClose={() => setPermTarget(null)}
          onSave={(overrides, resetToDefaults) =>
            handleSavePermissions(permTarget, overrides, resetToDefaults)
          }
        />
      )}

      {/* Status Confirmation Modal */}
      <Modal
        isOpen={Boolean(statusTarget)}
        onClose={() => setStatusTarget(null)}
        title={
          statusTarget?.nextStatus === 'SUSPENDED'
            ? t(locale, 'تأكيد إيقاف الحساب', 'Confirm Suspend Account')
            : statusTarget?.nextStatus === 'REMOVED'
              ? t(locale, 'تأكيد إزالة الحساب', 'Confirm Remove Account')
              : t(locale, 'تأكيد إعادة التفعيل', 'Confirm Reactivate Account')
        }
        closeLabel={t(locale, 'إغلاق', 'Close')}
        size="sm"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="secondary" onClick={() => setStatusTarget(null)}>
              {t(locale, 'إلغاء', 'Cancel')}
            </Button>
            <Button
              variant={statusTarget?.nextStatus === 'ACTIVE' ? 'primary' : 'destructive'}
              loading={submitting}
              onClick={() => void handleConfirmStatus()}
            >
              {t(locale, 'تأكيد', 'Confirm')}
            </Button>
          </div>
        }
      >
        {statusTarget && (
          <p className="text-sm text-ink-secondary leading-relaxed">
            {statusTarget.nextStatus === 'REMOVED'
              ? t(
                  locale,
                  `سيتم تعطيل حساب "${statusTarget.member.name}" مع الاحتفاظ بجميع فواتيره وسجله التاريخي بالكامل.`,
                  `"${statusTarget.member.name}" will be permanently deactivated while preserving all historical sales and audit logs.`
                )
              : statusTarget.nextStatus === 'SUSPENDED'
                ? t(
                    locale,
                    `سيتم إيقاف "${statusTarget.member.name}" فوراً وإبطال جلسته النشطة. يمكنك إعادة تفعيله لاحقاً.`,
                    `"${statusTarget.member.name}" will be suspended immediately and their active session revoked.`
                  )
                : t(
                    locale,
                    `سيتم إعادة تفعيل حساب "${statusTarget.member.name}" والسماح له بالدخول مجدداً.`,
                    `"${statusTarget.member.name}" will be reactivated and allowed to sign in again.`
                  )}
          </p>
        )}
      </Modal>

      {/* Permanent Delete Confirmation Modal (Owner-only) */}
      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title={t(locale, 'تأكيد الحذف النهائي للحساب', 'Confirm Permanent Deletion')}
        closeLabel={t(locale, 'إغلاق', 'Close')}
        size="sm"
        footer={
          <div className="flex items-center justify-end gap-2">
            <Button variant="secondary" onClick={() => setDeleteTarget(null)}>
              {t(locale, 'إلغاء', 'Cancel')}
            </Button>
            <Button
              variant="destructive"
              loading={submitting}
              onClick={() => void handleConfirmDelete()}
            >
              {t(locale, 'حذف نهائي', 'Delete Permanently')}
            </Button>
          </div>
        }
      >
        {deleteTarget && (
          <p className="text-sm text-ink-secondary leading-relaxed">
            {t(
              locale,
              `سيتم حذف حساب "${deleteTarget.name}" نهائياً ولا يمكن التراجع عن هذا الإجراء. ستظل فواتيره وسجل عملياته محفوظة بالكامل.`,
              `"${deleteTarget.name}" will be permanently deleted. This cannot be undone, while historical sales and audit logs remain preserved.`
            )}
          </p>
        )}
      </Modal>
    </section>
  );
};
