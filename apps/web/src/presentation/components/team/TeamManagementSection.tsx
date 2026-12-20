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
  Phone,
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
import { WhatsAppIcon } from '../WhatsAppIcon';
import { IconActionButton, RowOverflowMenu, type OverflowMenuItem } from '../ActionControls';
import { PermissionCustomizationModal } from './PermissionCustomizationModal';
import { focusAndHighlightElement } from '../../utils/sectionJump';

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

  const roleBadgeClass = (role: string) => {
    if (role === 'OWNER') return 'bg-ps-dark text-white border-ps-dark';
    if (role === 'ADMIN') return 'bg-sky-50 text-sky-900 border-sky-200';
    return 'bg-slate-100 text-slate-700 border-slate-200';
  };

  const statusBadge = (status: UserStatus) => {
    if (status === 'ACTIVE')
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-900 border border-emerald-200 text-[10px] font-extrabold">
          <CheckCircle2 className="w-3 h-3" />
          {t(locale, 'نشط', 'Active')}
        </span>
      );
    if (status === 'SUSPENDED')
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 text-amber-950 border border-amber-200 text-[10px] font-extrabold">
          <Ban className="w-3 h-3" />
          {t(locale, 'موقوف', 'Suspended')}
        </span>
      );
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-red-50 text-red-900 border border-red-200 text-[10px] font-extrabold">
        {t(locale, 'مُزال (محفوظ للسجل)', 'Removed (archived)')}
      </span>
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
    <div className="ps-card overflow-hidden">
      {/* Unified Deep Navy Medicine Carton Header */}
      <div className="px-4 sm:px-5 py-3 bg-ps-dark text-white flex items-center justify-between gap-2.5 flex-wrap">
        <div className="flex items-center gap-2.5 min-w-0">
          <Shield className="w-4 h-4 text-brand-400 shrink-0" />
          <div className="min-w-0">
            <h3 className="font-extrabold text-sm text-white truncate">
              {t(locale, 'إدارة الفريق والأدوار والصلاحيات', 'Team, Roles & Permissions')}
            </h3>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <IconActionButton
            variant="dark"
            placement="bottom"
            disabled={!isOnline || loading}
            onClick={() => void loadMembers()}
            label={t(locale, 'تحديث قائمة الفريق', 'Refresh team roster')}
            icon={<RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />}
          />

          {canAddStaff && (
            <button
              type="button"
              disabled={!isOnline}
              onClick={() => setAddRole('STAFF')}
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-brand-600 hover:bg-brand-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <UserPlus className="w-3.5 h-3.5 shrink-0" />
              <span>{t(locale, 'إضافة موظف', 'Add Staff')}</span>
            </button>
          )}

          {canAddAdmin && (
            <button
              type="button"
              disabled={!isOnline}
              onClick={() => setAddRole('ADMIN')}
              className="min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-600 text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <Shield className="w-3.5 h-3.5 shrink-0 text-brand-400" />
              <span>{t(locale, 'إضافة مدير (Admin)', 'Add Admin')}</span>
            </button>
          )}
        </div>
      </div>
      <div className="h-1 bg-brand-600 w-full" aria-hidden="true" />

      <div className="p-4 sm:p-5 space-y-4">
        <p className="text-xs text-ps-muted font-medium leading-relaxed">
          {t(
            locale,
            'المالك يملك تحكماً كاملاً، والمدير (Admin) بصلاحيات واسعة قابلة للتخصيص، والموظف بصلاحيات العمل اليومي.',
            'Owner has full control, Admin has customizable broad defaults, and Staff handles daily operations.'
          )}
        </p>

      {/* Offline Notice */}
      {!isOnline && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs font-bold text-amber-950">
          {t(
            locale,
            'أنت غير متصل بالإنترنت — عرض آخر نسخة محفوظة. إضافة أو تعديل أعضاء الفريق يتطلب اتصالاً بالسحابة لضمان الأمان.',
            'You are offline — showing cached roster. Team mutations require an active server connection.'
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
            className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 space-y-3"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-xs font-extrabold text-emerald-950">
                  {t(
                    locale,
                    `تم إنشاء رمز الدعوة لـ "${issuedInvite.memberName}" (يُعرض مرة واحدة فقط)`,
                    `Invite code created for "${issuedInvite.memberName}" (shown once only)`
                  )}
                </div>
                <div className="text-[11px] text-emerald-800 font-semibold mt-0.5">
                  {issuedInvite.memberPhone ? (
                    <>
                      {t(locale, 'موبايل العضو', 'Member phone')}:{' '}
                      <span dir="ltr" className="ps-code font-bold">
                        {issuedInvite.memberPhone}
                      </span>{' '}
                      •{' '}
                    </>
                  ) : (
                    <>
                      {t(locale, 'اسم المستخدم', 'Username')}:{' '}
                      <span className="ps-code font-bold">{issuedInvite.username}</span> •{' '}
                    </>
                  )}
                  {t(locale, 'رقم الصيدلية', 'Pharmacy phone')}:{' '}
                  <span className="ps-code font-bold">{activePharmacy.phone}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIssuedInvite(null)}
                className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-900 flex items-center justify-center shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <span
                dir="ltr"
                className="ps-code px-3 py-1.5 rounded-lg bg-white border border-emerald-300 text-emerald-950 font-black text-base tracking-wider"
              >
                {issuedInvite.code}
              </span>

              <div className="flex-1 min-w-[210px] max-w-xs">
                <EgyptianPhoneInput
                  value={inviteWhatsAppPhone}
                  onChange={setInviteWhatsAppPhone}
                  emitFormat="e164"
                  locale={locale}
                  inputClassName="min-h-[36px] py-1.5 text-xs"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <a
                href={waHref}
                target="_blank"
                rel="noreferrer"
                className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors"
              >
                <WhatsAppIcon className="w-4 h-4 shrink-0" />
                <span>{t(locale, 'إرسال على واتساب', 'Send via WhatsApp')}</span>
              </a>

              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(inviteMessage);
                  showToast(
                    t(locale, 'تم نسخ رسالة الدعوة والرابط بالكامل', 'Copied invite message & link'),
                    'success'
                  );
                }}
                className="min-h-[38px] px-3 py-1.5 rounded-lg bg-white hover:bg-emerald-100/70 text-emerald-900 border border-emerald-300 text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors"
              >
                <Copy className="w-3.5 h-3.5 shrink-0" />
                <span>{t(locale, 'نسخ الرسالة والرابط', 'Copy Message & Link')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(issuedInvite.code);
                  showToast(t(locale, 'تم نسخ رمز الدعوة', 'Invite code copied'), 'success');
                }}
                className="min-h-[38px] px-3 py-1.5 rounded-lg bg-emerald-100/80 hover:bg-emerald-200/70 text-emerald-950 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
              >
                <Copy className="w-3.5 h-3.5 shrink-0" />
                <span>{t(locale, 'نسخ الرمز فقط', 'Copy Code Only')}</span>
              </button>
            </div>

            <div className="text-[10px] text-emerald-800/90 font-semibold">
              {t(
                locale,
                'الرابط بيملأ رقم الصيدلية ورمز الدعوة تلقائياً للموظف، وبيولّد له رمز PIN قوي جوه جهازه بأمان بدون ما يتبعت في الشات.',
                'The link pre-fills the pharmacy phone and invite code; a strong PIN is auto-generated locally on their device for safety.'
              )}
            </div>
          </div>
        );
      })()}

      {/* Team Members Roster — Clean Divide-Y Rows (3 Main Icons + Overflow Menu) */}
      <div className="border border-ps-border rounded-xl overflow-hidden divide-y divide-ps-border bg-white">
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
              className={`px-3.5 sm:px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 transition-colors ${
                isSelf
                  ? 'bg-brand-50/45 border-s-[3px] border-s-brand-600'
                  : status !== 'ACTIVE'
                    ? 'bg-slate-50/85 opacity-90'
                    : 'bg-white hover:bg-ps-recessed/70'
              }`}
            >
              {/* Start side (Right in RTL): Activity quick button + Member Identity */}
              <div className="flex items-start sm:items-center gap-2.5 min-w-0 flex-1">
                <IconActionButton
                  label={t(locale, 'عرض النشاط والمبيعات', 'View Activity & Sales')}
                  icon={<Activity className="w-4 h-4 text-brand-700" />}
                  onClick={() => onViewMemberActivity(member.id)}
                  data-testid={`member-action-activity-${member.id}`}
                  className="mt-0.5 sm:mt-0"
                />

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="font-extrabold text-sm text-ps-navy truncate">
                      {member.name}
                    </span>
                    {isSelf && (
                      <span className="px-1.5 py-0.5 rounded bg-brand-600 text-white text-[11px] font-extrabold leading-none">
                        {t(locale, 'أنت', 'You')}
                      </span>
                    )}
                    <span className={`px-2 py-0.5 rounded-md border text-[11px] font-extrabold leading-tight ${roleBadgeClass(member.role)}`}>
                      {roleLabel}
                    </span>
                    {statusBadge(status)}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-ps-muted font-semibold">
                    <span className="ps-code">@{member.username}</span>
                    {member.phone && (
                      <span className="inline-flex items-center gap-0.5 text-slate-600 ps-code">
                        <Phone className="w-3 h-3 shrink-0" />
                        <span dir="ltr">{member.phone}</span>
                      </span>
                    )}

                    {member.role !== 'OWNER' && (customGranted > 0 || customRevoked > 0) ? (
                      <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-200 font-bold">
                        {t(
                          locale,
                          `مخصصة (+${customGranted}/-${customRevoked})`,
                          `Custom (+${customGranted}/-${customRevoked})`
                        )}
                      </span>
                    ) : member.role === 'ADMIN' ? (
                      <span className="px-1.5 py-0.5 rounded bg-ps-recessed text-slate-600 border border-ps-border font-bold">
                        {t(locale, 'الافتراضي للمدير', 'Default Admin')}
                      </span>
                    ) : null}

                    {member.hasPendingInvite && (
                      <span className="px-1.5 py-0.5 rounded bg-brand-50 text-brand-900 border border-brand-200 inline-flex items-center gap-1 font-bold">
                        <KeyRound className="w-3 h-3 text-brand-700 shrink-0" />
                        {t(locale, 'بانتظار التفعيل', 'Invite Pending')}
                      </span>
                    )}

                    {hasServerActivationState &&
                      !member.hasPin &&
                      !member.hasPendingInvite &&
                      status === 'ACTIVE' &&
                      member.role !== 'OWNER' && (
                        <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-900 border border-amber-200 inline-flex items-center gap-1 font-bold">
                          <KeyRound className="w-3 h-3 text-amber-700 shrink-0" />
                          {t(locale, 'غير مفعّل بعد', 'Not Activated Yet')}
                        </span>
                      )}

                    {!member.hasPin && status === 'ACTIVE' && (
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 border border-slate-200 font-bold">
                        {t(locale, 'بدون PIN بعد', 'No PIN yet')}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Management Controls: Permissions, Edit + Overflow Menu */}
              {(canCustomizePerms || canEdit || overflowItems.length > 0) && (
                <div className="flex items-center justify-start sm:justify-end gap-1.5 shrink-0 pt-2 sm:pt-0 border-t sm:border-t-0 border-ps-border/70">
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
      </div>

      {/* Add Staff / Add Admin Modal */}
      {addRole && (
        <div
          role="dialog"
          aria-modal="true"
          className="ps-modal-backdrop fixed inset-0 z-50 bg-ps-dark/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onSubmit={handleCreateMember}
            className="ps-modal-panel bg-white w-full sm:max-w-md rounded-t-xl sm:rounded-xl p-5 safe-sheet-bottom sm:pb-5 shadow-ps-modal border border-ps-border space-y-3.5"
          >
            <div className="flex items-center justify-between pb-3 border-b border-ps-border">
              <h3 className="font-extrabold text-base text-ps-navy">
                {addRole === 'ADMIN'
                  ? t(locale, 'إضافة مدير إضافي (Admin)', 'Add Additional Admin')
                  : t(locale, 'إضافة موظف جديد', 'Add Staff Member')}
              </h3>
              <button
                type="button"
                onClick={() => setAddRole(null)}
                className="w-8 h-8 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-2.5 rounded-xl bg-ps-recessed border border-ps-border text-[11px] text-slate-600 font-semibold leading-relaxed">
              {addRole === 'ADMIN'
                ? t(
                    locale,
                    'يحصل المدير تلقائياً على الصلاحيات الإدارية اليومية (المبيعات، التقارير، السجل، الموظفين، المخزون) ويمكنك تخصيصها بعد الإنشاء. لا يمكنه إنشاء مدير آخر أو المساس بحساب المالك.',
                    'Admin receives broad default operational & reporting permissions (customizable anytime). Cannot create Admins or modify the Owner.'
                  )
                : t(
                    locale,
                    'يحصل الموظف على صلاحيات البيع اليومية والمرتجع وعرض مبيعاته الشخصية فقط، ويمكن للمالك أو المدير المخول إضافة صلاحيات المخزن.',
                    'Staff receives daily POS, returns, and own-sales access by default. Inventory permissions can be granted separately.'
                  )}
            </div>

            <div>
              <label className="block text-xs font-extrabold text-slate-700 mb-1">
                {t(locale, 'الاسم الكامل', 'Full Name')}
              </label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={t(locale, 'مثال: د. سارة علي', 'e.g. Dr. Sara Ali')}
                className="ps-input font-bold"
              />
            </div>

            <div>
              <label className="block text-xs font-extrabold text-slate-700 mb-1">
                {t(locale, 'رقم موبايل الموظف / واتساب', 'Employee Mobile / WhatsApp')}
              </label>
              <EgyptianPhoneInput
                required
                value={newPhone}
                onChange={setNewPhone}
                emitFormat="e164"
                locale={locale}
              />
              <p className="text-[11px] text-ps-muted font-medium mt-1">
                {t(
                  locale,
                  'يُستخدم لتسجيل دخول الموظف وإرسال رابط التفعيل على واتساب.',
                  'Used for employee login and WhatsApp activation.'
                )}
              </p>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="block text-xs font-extrabold text-slate-700">
                  {t(
                    locale,
                    'رمز الدخول السريع (PIN - 4 إلى 6 أرقام)',
                    'Login PIN (4-6 digits)'
                  )}
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setNewPin(generateStrongLocalPin());
                    setShowNewPin(true);
                  }}
                  className="text-[11px] ps-link inline-flex items-center gap-1"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>{t(locale, 'توليد PIN قوي', 'Generate PIN')}</span>
                </button>
              </div>
              <div className="relative">
                <input
                  type={showNewPin ? 'text' : 'password'}
                  inputMode="numeric"
                  dir="ltr"
                  required
                  minLength={4}
                  maxLength={6}
                  value={newPin}
                  onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="7391"
                  className="ps-input ps-num text-center tracking-widest font-bold px-9"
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
              {newPin.length >= 4 && !validatePinFormat(newPin).valid && (
                <p className="text-[11px] font-bold text-red-700 mt-1">
                  {locale === 'en'
                    ? validatePinFormat(newPin).reasonEn
                    : validatePinFormat(newPin).reasonAr}
                </p>
              )}
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-brand-50/60 border border-brand-100 cursor-pointer text-xs font-semibold text-ps-navy">
              <input
                type="checkbox"
                checked={generateInvite}
                onChange={(e) => setGenerateInvite(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-brand-600 shrink-0"
              />
              <span>
                {t(
                  locale,
                  'إنشاء رابط تفعيل عبر واتساب (اختياري — يسمح للموظف بتأكيد أو تغيير الـ PIN من جهازه)',
                  'Generate WhatsApp activation link (optional — lets member confirm or change their PIN)'
                )}
              </span>
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="ps-btn-primary w-full py-3 font-extrabold"
            >
              {submitting
                ? t(locale, 'جاري الإنشاء...', 'Creating...')
                : t(locale, 'إنشاء الحساب', 'Create Account')}
            </button>
          </form>
        </div>
      )}

      {/* Edit Member Modal */}
      {editingMember && (
        <div
          role="dialog"
          aria-modal="true"
          className="ps-modal-backdrop fixed inset-0 z-50 bg-ps-dark/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <form
            onSubmit={handleSaveEdit}
            className="ps-modal-panel bg-white w-full sm:max-w-md rounded-t-xl sm:rounded-xl p-5 safe-sheet-bottom sm:pb-5 shadow-ps-modal border border-ps-border space-y-3.5"
          >
            <div className="flex items-center justify-between pb-3 border-b border-ps-border">
              <h3 className="font-extrabold text-base text-ps-navy">
                {t(locale, 'تعديل حساب', 'Edit Account')}: {editingMember.name}
              </h3>
              <button
                type="button"
                onClick={() => setEditingMember(null)}
                className="w-8 h-8 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-extrabold text-slate-700 mb-1">
                {t(locale, 'الاسم', 'Name')}
              </label>
              <input
                type="text"
                required
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="ps-input font-bold"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-extrabold text-slate-700 mb-1">
                  {t(locale, 'اسم المستخدم', 'Username')}
                </label>
                <input
                  type="text"
                  dir="ltr"
                  required
                  value={editUsername}
                  onChange={(e) => setEditUsername(e.target.value)}
                  className="ps-input ps-code"
                />
              </div>
              <div>
                <label className="block text-xs font-extrabold text-slate-700 mb-1">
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

            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label className="block text-xs font-extrabold text-slate-700">
                  {t(
                    locale,
                    'تعيين رمز PIN مؤقت جديد (يُترك فارغاً للإبقاء على الحالي)',
                    'Reset Temporary PIN (leave blank to keep current)'
                  )}
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setEditTempPin(generateStrongLocalPin());
                    setShowEditTempPin(true);
                  }}
                  className="text-[11px] ps-link inline-flex items-center gap-1 shrink-0"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>{t(locale, 'توليد PIN قوي', 'Generate PIN')}</span>
                </button>
              </div>
              <div className="relative">
                <input
                  type={showEditTempPin ? 'text' : 'password'}
                  inputMode="numeric"
                  dir="ltr"
                  maxLength={6}
                  value={editTempPin}
                  onChange={(e) => setEditTempPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="••••"
                  className="ps-input ps-num text-center tracking-widest font-bold px-9"
                />
                <button
                  type="button"
                  onClick={() => setShowEditTempPin((v) => !v)}
                  aria-label={
                    showEditTempPin
                      ? t(locale, 'إخفاء الرمز', 'Hide PIN')
                      : t(locale, 'إظهار الرمز', 'Show PIN')
                  }
                  className="absolute inset-y-0 end-2 flex items-center text-slate-500 hover:text-ps-navy"
                >
                  {showEditTempPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {editTempPin.length >= 4 && !validatePinFormat(editTempPin).valid && (
                <p className="text-[11px] font-bold text-red-700 mt-1">
                  {locale === 'en'
                    ? validatePinFormat(editTempPin).reasonEn
                    : validatePinFormat(editTempPin).reasonAr}
                </p>
              )}
            </div>

            <label className="flex items-start gap-2.5 p-3 rounded-xl bg-ps-recessed border border-ps-border cursor-pointer text-xs font-semibold text-ps-navy">
              <input
                type="checkbox"
                checked={editRegenInvite}
                onChange={(e) => setEditRegenInvite(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-brand-600 shrink-0"
              />
              <span>
                {t(
                  locale,
                  'إصدار رمز دعوة جديد (يلغي أي رمز دعوة سابق أو جلسة قديمة)',
                  'Issue a new invite code (revokes previous invites/sessions)'
                )}
              </span>
            </label>

            <button
              type="submit"
              disabled={submitting}
              className="ps-btn-primary w-full py-3 font-extrabold"
            >
              {submitting
                ? t(locale, 'جاري الحفظ...', 'Saving...')
                : t(locale, 'حفظ التغييرات', 'Save Changes')}
            </button>
          </form>
        </div>
      )}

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
      {statusTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="ps-modal-backdrop fixed inset-0 z-50 bg-ps-dark/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="ps-modal-panel bg-white w-full sm:max-w-sm rounded-t-xl sm:rounded-xl p-5 safe-sheet-bottom sm:pb-5 shadow-ps-modal border border-ps-border space-y-4">
            <h3 className="font-extrabold text-base text-ps-navy">
              {statusTarget.nextStatus === 'SUSPENDED'
                ? t(locale, 'تأكيد إيقاف الحساب', 'Confirm Suspend Account')
                : statusTarget.nextStatus === 'REMOVED'
                  ? t(locale, 'تأكيد إزالة الحساب', 'Confirm Remove Account')
                  : t(locale, 'تأكيد إعادة التفعيل', 'Confirm Reactivate Account')}
            </h3>
            <p className="text-xs text-slate-600 font-semibold leading-relaxed">
              {statusTarget.nextStatus === 'REMOVED'
                ? t(
                    locale,
                    `سيتم تعطيل حساب "${statusTarget.member.name}" نهائياً مع الاحتفاظ بجميع فواتيره وسجل عملياته التاريخي بالكامل.`,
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
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setStatusTarget(null)}
                className="ps-btn-secondary text-xs px-4"
              >
                {t(locale, 'إلغاء', 'Cancel')}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleConfirmStatus()}
                className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-extrabold text-white ${
                  statusTarget.nextStatus === 'ACTIVE'
                    ? 'bg-emerald-600 hover:bg-emerald-700'
                    : statusTarget.nextStatus === 'SUSPENDED'
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {t(locale, 'تأكيد', 'Confirm')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Permanent Delete Confirmation Modal (Owner-only) */}
      {deleteTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="ps-modal-backdrop fixed inset-0 z-50 bg-ps-dark/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div className="ps-modal-panel bg-white w-full sm:max-w-sm rounded-t-xl sm:rounded-xl p-5 safe-sheet-bottom sm:pb-5 shadow-ps-modal border border-ps-border space-y-4">
            <h3 className="font-extrabold text-base text-red-800">
              {t(locale, 'تأكيد الحذف النهائي للحساب', 'Confirm Permanent Deletion')}
            </h3>
            <p className="text-xs text-slate-600 font-semibold leading-relaxed">
              {t(
                locale,
                `سيتم حذف حساب "${deleteTarget.name}" نهائياً من قائمة الفريق وقاعدة البيانات، ولا يمكن التراجع عن هذا الإجراء. ستظل جميع فواتيره وسجل عملياته التاريخي محفوظة بالكامل في التقارير وسجل المراجعة.`,
                `"${deleteTarget.name}" will be permanently deleted from the team list and database. This action cannot be undone, while all historical sales and audit logs remain preserved.`
              )}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="ps-btn-secondary text-xs px-4"
              >
                {t(locale, 'إلغاء', 'Cancel')}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleConfirmDelete()}
                className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-extrabold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50"
              >
                {submitting
                  ? t(locale, 'جاري الحذف...', 'Deleting...')
                  : t(locale, 'حذف نهائي', 'Delete Permanently')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
