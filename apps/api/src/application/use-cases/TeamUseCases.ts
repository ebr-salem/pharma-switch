import { randomBytes, randomUUID } from 'node:crypto';
import {
  canChangeMemberPermissions,
  canChangeMemberRole,
  canChangeMemberStatus,
  canCreateMember,
  canDeleteMember,
  canEditMemberProfile,
  canViewTeamManagement,
  computeEmployeeAccountabilityReport,
  createPinVerifier,
  getEffectivePermissions,
  getMemberStatus,
  hasAnyPermission,
  hasPermission,
  sanitizePermissionOverrides,
  sha256Hex,
  validateEgyptianMobile,
  validatePinFormat,
  type AppUser,
  type AuditLogEntry,
  type PermissionOverrides,
  type UserRole,
  type UserStatus,
} from '@pharma/shared-domain';
import type {
  AuditLogCategory,
  AuditLogPageResult,
  IPharmacyRepository,
} from '../../domain/repositories/IPharmacyRepository.js';
import { hashPassword } from '../../infrastructure/security/passwordHasher.js';
import { BadRequestError, ForbiddenError, NotFoundError } from '../errors.js';

export interface TeamMemberSummary extends AppUser {
  hasPassword: boolean;
  hasPin: boolean;
  hasPendingInvite: boolean;
  inviteExpiresAt: string | null;
  effectivePermissions: string[];
}

function generateInviteCode(): { code: string; hash: string; expiresAt: string } {
  const raw = randomBytes(4).toString('hex').toUpperCase();
  const code = `PS-${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
  const hash = sha256Hex(code);
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
  return { code, hash, expiresAt };
}

function normalizeUsername(raw: string): string {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '_')
    .replace(/[^a-z0-9_.\u0621-\u064a-]/g, '');
  return cleaned || `member_${randomBytes(2).toString('hex')}`;
}

export class TeamUseCases {
  constructor(private readonly repo: IPharmacyRepository) {}

  async listTeamMembers(params: {
    pharmacyId: string;
    actor: AppUser;
  }): Promise<TeamMemberSummary[]> {
    if (!canViewTeamManagement(params.actor) && !hasPermission(params.actor, 'VIEW_EMPLOYEE_PERFORMANCE')) {
      throw new ForbiddenError('ليست لديك صلاحية عرض قائمة الفريق.');
    }

    const nowMs = Date.now();
    const records = await this.repo.listPharmacyUserAuthRecords(params.pharmacyId);
    return records.map((rec) => {
      const hasPendingInvite = Boolean(
        rec.inviteTokenHash && rec.inviteExpiresAt && new Date(rec.inviteExpiresAt).getTime() > nowMs
      );
      return {
        ...rec.user,
        hasPassword: Boolean(rec.passwordHash),
        hasPin: Boolean(rec.pinHash || rec.user.pinVerifier),
        hasPendingInvite,
        inviteExpiresAt: hasPendingInvite ? rec.inviteExpiresAt : null,
        effectivePermissions: [...getEffectivePermissions(rec.user)].sort(),
      };
    });
  }

  async createMember(params: {
    pharmacyId: string;
    actor: AppUser;
    name: string;
    username?: string;
    phone?: string;
    role: UserRole;
    permissionOverrides?: PermissionOverrides;
    initialPinCode?: string;
    generateInvite?: boolean;
  }): Promise<{
    member: TeamMemberSummary;
    inviteCode: string | null;
    inviteExpiresAt: string | null;
    syncRevision: number;
  }> {
    const decision = canCreateMember(params.actor, params.role, params.permissionOverrides);
    if (!decision.allowed) {
      throw new ForbiddenError(decision.reasonAr);
    }

    const shouldGenerateInvite = params.generateInvite !== false;
    const cleanPin = params.initialPinCode?.trim() ?? '';
    if (!shouldGenerateInvite && !cleanPin) {
      throw new BadRequestError('يجب إنشاء رمز دعوة أو تعيين رمز دخول سريع (PIN) أولي على الأقل.');
    }

    let pinHash: string | null = null;
    let pinProofKey: string | null = null;
    let pinVerifier: AppUser['pinVerifier'];
    if (cleanPin) {
      const pinCheck = validatePinFormat(cleanPin);
      if (!pinCheck.valid) {
        throw new BadRequestError(pinCheck.reasonAr ?? 'رمز الـ PIN غير صالح.');
      }
      pinHash = hashPassword(cleanPin);
      const created = createPinVerifier(cleanPin);
      pinVerifier = created.pinVerifier;
      pinProofKey = created.proofKey;
    }

    const existingRecords = await this.repo.listPharmacyUserAuthRecords(params.pharmacyId);
    const desiredUsername = normalizeUsername(params.username?.trim() || params.name);
    const usernameExists = existingRecords.some(
      (r) => r.user.username.toLowerCase() === desiredUsername.toLowerCase()
    );
    const finalUsername = usernameExists
      ? `${desiredUsername}_${randomBytes(2).toString('hex')}`
      : desiredUsername;

    const invite = shouldGenerateInvite ? generateInviteCode() : null;
    const sanitizedOverrides = sanitizePermissionOverrides(params.role, params.permissionOverrides);
    const nowIso = new Date().toISOString();

    let cleanPhone: string | undefined;
    if (params.phone && params.phone.trim().length > 0) {
      const phoneCheck = validateEgyptianMobile(params.phone);
      if (!phoneCheck.valid) {
        throw new BadRequestError(phoneCheck.errorAr ?? 'رقم الموبايل المصري غير صحيح.');
      }
      cleanPhone = phoneCheck.e164;
      const phoneExists = existingRecords.some((r) => {
        if (!r.user.phone) return false;
        const existingCheck = validateEgyptianMobile(r.user.phone);
        return existingCheck.valid
          ? existingCheck.e164 === cleanPhone
          : r.user.phone.trim() === cleanPhone;
      });
      if (phoneExists) {
        throw new BadRequestError('رقم الموبايل مسجل بالفعل لعضو آخر داخل الصيدلية.');
      }
    }
    const newUser: AppUser = {
      id: `usr-${randomUUID()}`,
      pharmacyId: params.pharmacyId,
      name: params.name.trim(),
      username: finalUsername,
      ...(cleanPhone ? { phone: cleanPhone } : {}),
      role: params.role,
      ...(pinVerifier ? { pinVerifier } : {}),
      pinSetupRequired: Boolean(invite) || !cleanPin,
      permissionOverrides: sanitizedOverrides,
      status: 'ACTIVE',
      active: true,
      createdByUserId: params.actor.id,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const auditLog: AuditLogEntry = {
      id: randomUUID(),
      pharmacyId: params.pharmacyId,
      action: 'USER_CREATED',
      entityType: 'AppUser',
      entityId: newUser.id,
      summary: `إضافة عضو جديد: "${newUser.name}" (${newUser.role}) بواسطة ${params.actor.name}`,
      userId: params.actor.id,
      userName: params.actor.name,
      actorType: 'USER',
      result: 'SUCCESS',
      source: 'SERVER',
      after: {
        id: newUser.id,
        name: newUser.name,
        username: newUser.username,
        role: newUser.role,
        status: newUser.status,
        permissionOverrides: sanitizedOverrides,
        hasInvite: Boolean(invite),
        hasInitialPin: Boolean(cleanPin),
      },
      createdAt: nowIso,
      receivedAt: nowIso,
    };

    const created = await this.repo.createTeamMember({
      pharmacyId: params.pharmacyId,
      user: newUser,
      pinHash,
      pinProofKey,
      inviteTokenHash: invite?.hash ?? null,
      inviteExpiresAt: invite?.expiresAt ?? null,
      auditLog,
    });

    return {
      member: {
        ...created.user,
        hasPassword: false,
        hasPin: Boolean(pinHash),
        hasPendingInvite: Boolean(invite),
        inviteExpiresAt: invite?.expiresAt ?? null,
        effectivePermissions: [...getEffectivePermissions(created.user)].sort(),
      },
      inviteCode: invite?.code ?? null,
      inviteExpiresAt: invite?.expiresAt ?? null,
      syncRevision: created.syncRevision,
    };
  }

  async updateMember(params: {
    pharmacyId: string;
    actor: AppUser;
    memberId: string;
    name?: string;
    username?: string;
    phone?: string;
    role?: UserRole;
    permissionOverrides?: PermissionOverrides;
    resetToRoleDefaults?: boolean;
    temporaryPinCode?: string;
    regenerateInvite?: boolean;
  }): Promise<{
    member: TeamMemberSummary;
    inviteCode: string | null;
    inviteExpiresAt: string | null;
    syncRevision: number;
  }> {
    const allRecords = await this.repo.listPharmacyUserAuthRecords(params.pharmacyId);
    const targetRec = allRecords.find((r) => r.user.id === params.memberId);
    if (!targetRec) {
      throw new NotFoundError('المستخدم غير موجود ضمن هذه الصيدلية.');
    }

    const target = targetRec.user;
    const allUsers = allRecords.map((r) => r.user);
    const nowIso = new Date().toISOString();
    const auditLogs: AuditLogEntry[] = [];
    let bumpSessionVersion = false;

    let nextName = target.name;
    let nextUsername = target.username;
    let nextPhone = target.phone;
    let nextRole = target.role;
    let nextOverrides = target.permissionOverrides ?? { granted: [], revoked: [] };
    let nextPinVerifier = target.pinVerifier;
    let nextPinSetupRequired = target.pinSetupRequired;
    let nextPinHash: string | undefined;
    let nextPinProofKey: string | undefined;
    let nextInviteHash: string | null | undefined;
    let nextInviteExpiresAt: string | null | undefined;
    let issuedInviteCode: string | null = null;
    let issuedInviteExpiresAt: string | null = null;

    // 1. Profile edit check
    if (params.name !== undefined || params.username !== undefined || params.phone !== undefined) {
      const profileDecision = canEditMemberProfile(params.actor, target);
      if (!profileDecision.allowed) throw new ForbiddenError(profileDecision.reasonAr);

      const prevProfile = { name: target.name, username: target.username, phone: target.phone ?? '' };
      if (params.name !== undefined) {
        const cleaned = params.name.trim();
        if (cleaned.length < 2) throw new BadRequestError('اسم المستخدم قصير جداً.');
        nextName = cleaned;
      }
      if (params.username !== undefined) {
        const cleaned = normalizeUsername(params.username);
        const dup = allRecords.some(
          (r) => r.user.id !== target.id && r.user.username.toLowerCase() === cleaned.toLowerCase()
        );
        if (dup) throw new BadRequestError('اسم المستخدم مستخدم بالفعل داخل الصيدلية.');
        nextUsername = cleaned;
      }
      if (params.phone !== undefined) {
        const rawPhone = params.phone.trim();
        if (rawPhone.length > 0) {
          const phoneCheck = validateEgyptianMobile(rawPhone);
          if (!phoneCheck.valid) {
            throw new BadRequestError(phoneCheck.errorAr ?? 'رقم الموبايل المصري غير صحيح.');
          }
          const dupPhone = allRecords.some((r) => {
            if (r.user.id === target.id || !r.user.phone) return false;
            const existingCheck = validateEgyptianMobile(r.user.phone);
            return existingCheck.valid
              ? existingCheck.e164 === phoneCheck.e164
              : r.user.phone.trim() === phoneCheck.e164;
          });
          if (dupPhone) {
            throw new BadRequestError('رقم الموبايل مسجل بالفعل لعضو آخر داخل الصيدلية.');
          }
          nextPhone = phoneCheck.e164;
        } else {
          nextPhone = undefined;
        }
      }
      if (
        nextName !== prevProfile.name ||
        nextUsername !== prevProfile.username ||
        (nextPhone ?? '') !== prevProfile.phone
      ) {
        auditLogs.push({
          id: randomUUID(),
          pharmacyId: params.pharmacyId,
          action: 'USER_UPDATED',
          entityType: 'AppUser',
          entityId: target.id,
          summary: `تعديل بيانات "${target.name}"`,
          userId: params.actor.id,
          userName: params.actor.name,
          actorType: 'USER',
          result: 'SUCCESS',
          source: 'SERVER',
          before: prevProfile,
          after: { name: nextName, username: nextUsername, phone: nextPhone ?? '' },
          createdAt: nowIso,
          receivedAt: nowIso,
        });
      }
    }

    // 2. Role change check
    if (params.role !== undefined && params.role !== target.role) {
      const roleDecision = canChangeMemberRole(params.actor, target, params.role, allUsers);
      if (!roleDecision.allowed) throw new ForbiddenError(roleDecision.reasonAr);

      const prevRole = target.role;
      nextRole = params.role;
      // When changing role without explicit overrides, reset to clean defaults of the new role
      if (!params.permissionOverrides) {
        nextOverrides = { granted: [], revoked: [] };
      }
      bumpSessionVersion = true;
      auditLogs.push({
        id: randomUUID(),
        pharmacyId: params.pharmacyId,
        action: 'USER_ROLE_CHANGED',
        entityType: 'AppUser',
        entityId: target.id,
        summary: `تغيير دور "${nextName}" من ${prevRole} إلى ${nextRole}`,
        userId: params.actor.id,
        userName: params.actor.name,
        actorType: 'USER',
        result: 'SUCCESS',
        source: 'SERVER',
        before: { role: prevRole },
        after: { role: nextRole },
        createdAt: nowIso,
        receivedAt: nowIso,
      });
    }

    // 3. Permission customization check
    if (params.resetToRoleDefaults || params.permissionOverrides !== undefined) {
      const requestedOverrides: PermissionOverrides = params.resetToRoleDefaults
        ? { granted: [], revoked: [] }
        : params.permissionOverrides!;

      const effectiveTarget: AppUser = { ...target, role: nextRole };
      const permDecision = canChangeMemberPermissions(
        params.actor,
        effectiveTarget,
        requestedOverrides
      );
      if (!permDecision.allowed) throw new ForbiddenError(permDecision.reasonAr);

      const prevOverrides = sanitizePermissionOverrides(target.role, target.permissionOverrides);
      const sanitizedNext = sanitizePermissionOverrides(nextRole, requestedOverrides);
      nextOverrides = sanitizedNext;
      bumpSessionVersion = true;
      auditLogs.push({
        id: randomUUID(),
        pharmacyId: params.pharmacyId,
        action: 'USER_PERMISSIONS_CHANGED',
        entityType: 'AppUser',
        entityId: target.id,
        summary: params.resetToRoleDefaults
          ? `استعادة الصلاحيات الافتراضية للحساب "${nextName}"`
          : `تخصيص صلاحيات الحساب "${nextName}"`,
        userId: params.actor.id,
        userName: params.actor.name,
        actorType: 'USER',
        result: 'SUCCESS',
        source: 'SERVER',
        before: { permissionOverrides: prevOverrides },
        after: { permissionOverrides: sanitizedNext },
        createdAt: nowIso,
        receivedAt: nowIso,
      });
    }

    // 4. Temporary PIN reset (never returns existing PIN)
    if (params.temporaryPinCode !== undefined && params.temporaryPinCode.trim().length > 0) {
      const profileDecision = canEditMemberProfile(params.actor, target);
      if (!profileDecision.allowed) throw new ForbiddenError(profileDecision.reasonAr);
      if (target.id === params.actor.id) {
        throw new BadRequestError('لتغيير رمزك الشخصي استخدم قسم بيانات الدخول الشخصية.');
      }

      const pinCheck = validatePinFormat(params.temporaryPinCode);
      if (!pinCheck.valid) throw new BadRequestError(pinCheck.reasonAr ?? 'رمز الـ PIN غير صالح.');
      const cleanPin = params.temporaryPinCode.trim();
      nextPinHash = hashPassword(cleanPin);
      const created = createPinVerifier(cleanPin);
      nextPinVerifier = created.pinVerifier;
      nextPinProofKey = created.proofKey;
      nextPinSetupRequired = true;
      bumpSessionVersion = true;
      auditLogs.push({
        id: randomUUID(),
        pharmacyId: params.pharmacyId,
        action: 'USER_PIN_CHANGED',
        entityType: 'AppUser',
        entityId: target.id,
        summary: `إعادة تعيين رمز الدخول المؤقت للحساب "${nextName}" بواسطة ${params.actor.name}`,
        userId: params.actor.id,
        userName: params.actor.name,
        actorType: 'USER',
        result: 'SUCCESS',
        source: 'SERVER',
        createdAt: nowIso,
        receivedAt: nowIso,
      });
    }

    // 5. Regenerate invite code
    if (params.regenerateInvite) {
      const profileDecision = canEditMemberProfile(params.actor, target);
      if (!profileDecision.allowed) throw new ForbiddenError(profileDecision.reasonAr);
      if (target.id === params.actor.id || target.role === 'OWNER') {
        throw new ForbiddenError('لا يمكن إنشاء رمز دعوة لهذا الحساب.');
      }
      const inv = generateInviteCode();
      nextInviteHash = inv.hash;
      nextInviteExpiresAt = inv.expiresAt;
      issuedInviteCode = inv.code;
      issuedInviteExpiresAt = inv.expiresAt;
      bumpSessionVersion = true;
      auditLogs.push({
        id: randomUUID(),
        pharmacyId: params.pharmacyId,
        action: 'USER_UPDATED',
        entityType: 'AppUser',
        entityId: target.id,
        summary: `إنشاء رمز دعوة جديد للحساب "${nextName}"`,
        userId: params.actor.id,
        userName: params.actor.name,
        actorType: 'USER',
        result: 'SUCCESS',
        source: 'SERVER',
        after: { inviteRegenerated: true, inviteExpiresAt: inv.expiresAt },
        createdAt: nowIso,
        receivedAt: nowIso,
      });
    }

    const updatedUser: AppUser = {
      ...target,
      name: nextName,
      username: nextUsername,
      ...(nextPhone ? { phone: nextPhone } : {}),
      role: nextRole,
      ...(nextPinVerifier ? { pinVerifier: nextPinVerifier } : {}),
      pinSetupRequired: nextPinSetupRequired,
      permissionOverrides: nextRole === 'OWNER' ? undefined : nextOverrides,
      updatedAt: nowIso,
    };
    if (!nextPhone) {
      delete updatedUser.phone;
    }
    if (nextRole === 'OWNER') {
      delete updatedUser.permissionOverrides;
    }

    const res = await this.repo.updateTeamMember({
      pharmacyId: params.pharmacyId,
      userId: target.id,
      user: updatedUser,
      pinHash: nextPinHash,
      pinProofKey: nextPinProofKey,
      inviteTokenHash: nextInviteHash,
      inviteExpiresAt: nextInviteExpiresAt,
      bumpSessionVersion,
      resetFailedAttempts: Boolean(nextPinHash),
      auditLogs,
    });

    const hasPendingInvite = Boolean(
      (nextInviteExpiresAt ?? targetRec.inviteExpiresAt) &&
        (nextInviteHash === undefined ? targetRec.inviteTokenHash : nextInviteHash) &&
        new Date((nextInviteExpiresAt ?? targetRec.inviteExpiresAt)!).getTime() > Date.now()
    );

    return {
      member: {
        ...res.user,
        hasPassword: Boolean(targetRec.passwordHash),
        hasPin: Boolean(nextPinHash ?? targetRec.pinHash ?? res.user.pinVerifier),
        hasPendingInvite,
        inviteExpiresAt: hasPendingInvite
          ? (nextInviteExpiresAt ?? targetRec.inviteExpiresAt)
          : null,
        effectivePermissions: [...getEffectivePermissions(res.user)].sort(),
      },
      inviteCode: issuedInviteCode,
      inviteExpiresAt: issuedInviteExpiresAt,
      syncRevision: res.syncRevision,
    };
  }

  async changeMemberStatus(params: {
    pharmacyId: string;
    actor: AppUser;
    memberId: string;
    status: UserStatus;
  }): Promise<{ member: TeamMemberSummary; syncRevision: number }> {
    const allRecords = await this.repo.listPharmacyUserAuthRecords(params.pharmacyId);
    const targetRec = allRecords.find((r) => r.user.id === params.memberId);
    if (!targetRec) {
      throw new NotFoundError('المستخدم غير موجود ضمن هذه الصيدلية.');
    }

    const target = targetRec.user;
    const prevStatus = getMemberStatus(target);
    const pharmacy = await this.repo.findPharmacyById(params.pharmacyId);
    const decision = canChangeMemberStatus(
      params.actor,
      target,
      params.status,
      allRecords.map((r) => r.user),
      pharmacy?.ownerUserId
    );
    if (!decision.allowed) {
      throw new ForbiddenError(decision.reasonAr);
    }

    const nowIso = new Date().toISOString();
    const updatedUser: AppUser = {
      ...target,
      status: params.status,
      active: params.status === 'ACTIVE',
      statusChangedAt: nowIso,
      updatedAt: nowIso,
    };

    const action =
      params.status === 'SUSPENDED'
        ? 'USER_SUSPENDED'
        : params.status === 'REMOVED'
          ? 'USER_REMOVED'
          : 'USER_REACTIVATED';

    const label =
      params.status === 'SUSPENDED'
        ? 'إيقاف حساب'
        : params.status === 'REMOVED'
          ? 'إزالة حساب (مع حفظ السجل التاريخي)'
          : 'إعادة تفعيل حساب';

    const auditLog: AuditLogEntry = {
      id: randomUUID(),
      pharmacyId: params.pharmacyId,
      action,
      entityType: 'AppUser',
      entityId: target.id,
      summary: `${label}: "${target.name}" بواسطة ${params.actor.name}`,
      userId: params.actor.id,
      userName: params.actor.name,
      actorType: 'USER',
      result: 'SUCCESS',
      source: 'SERVER',
      before: { status: prevStatus, active: prevStatus === 'ACTIVE' },
      after: { status: params.status, active: params.status === 'ACTIVE' },
      createdAt: nowIso,
      receivedAt: nowIso,
    };

    const res = await this.repo.updateTeamMember({
      pharmacyId: params.pharmacyId,
      userId: target.id,
      user: updatedUser,
      inviteTokenHash: params.status === 'ACTIVE' ? undefined : null,
      inviteExpiresAt: params.status === 'ACTIVE' ? undefined : null,
      bumpSessionVersion: true,
      resetFailedAttempts: params.status === 'ACTIVE',
      auditLogs: [auditLog],
    });

    return {
      member: {
        ...res.user,
        hasPassword: Boolean(targetRec.passwordHash),
        hasPin: Boolean(targetRec.pinHash || res.user.pinVerifier),
        hasPendingInvite: false,
        inviteExpiresAt: null,
        effectivePermissions: [...getEffectivePermissions(res.user)].sort(),
      },
      syncRevision: res.syncRevision,
    };
  }

  async deleteMember(params: {
    pharmacyId: string;
    actor: AppUser;
    memberId: string;
  }): Promise<{ deletedMemberId: string; syncRevision: number }> {
    const pharmacy = await this.repo.findPharmacyById(params.pharmacyId);
    const allRecords = await this.repo.listPharmacyUserAuthRecords(params.pharmacyId);
    const targetRec = allRecords.find((r) => r.user.id === params.memberId);
    if (!targetRec) {
      throw new NotFoundError('المستخدم غير موجود ضمن هذه الصيدلية.');
    }

    const target = targetRec.user;
    const decision = canDeleteMember(
      params.actor,
      target,
      allRecords.map((r) => r.user),
      pharmacy?.ownerUserId
    );
    if (!decision.allowed) {
      throw new ForbiddenError(decision.reasonAr);
    }

    const nowIso = new Date().toISOString();
    const auditLog: AuditLogEntry = {
      id: randomUUID(),
      pharmacyId: params.pharmacyId,
      action: 'USER_DELETED',
      entityType: 'AppUser',
      entityId: target.id,
      summary: `حذف حساب نهائياً: "${target.name}" (${target.role}) بواسطة ${params.actor.name}`,
      userId: params.actor.id,
      userName: params.actor.name,
      actorType: 'USER',
      result: 'SUCCESS',
      source: 'SERVER',
      before: {
        id: target.id,
        name: target.name,
        username: target.username,
        role: target.role,
        status: getMemberStatus(target),
      },
      after: { deleted: true },
      createdAt: nowIso,
      receivedAt: nowIso,
    };

    const res = await this.repo.deleteTeamMember({
      pharmacyId: params.pharmacyId,
      userId: target.id,
      auditLog,
    });

    return {
      deletedMemberId: res.deletedUserId,
      syncRevision: res.syncRevision,
    };
  }

  async getAuditLogs(params: {
    pharmacyId: string;
    actor: AppUser;
    userId?: string;
    action?: string;
    category?: AuditLogCategory;
    from?: string;
    to?: string;
    limit?: number;
    offset?: number;
  }): Promise<AuditLogPageResult> {
    if (!hasPermission(params.actor, 'AUDIT_VIEW_ALL')) {
      throw new ForbiddenError('ليست لديك صلاحية عرض سجل النشاط الكامل.');
    }
    return this.repo.queryAuditLogs({
      pharmacyId: params.pharmacyId,
      userId: params.userId,
      action: params.action,
      category: params.category,
      from: params.from,
      to: params.to,
      limit: params.limit,
      offset: params.offset,
    });
  }

  async getTeamAccountabilityReport(params: {
    pharmacyId: string;
    actor: AppUser;
    fromDateIso?: string;
    toDateIso?: string;
  }) {
    if (!hasAnyPermission(params.actor, ['VIEW_EMPLOYEE_PERFORMANCE', 'SALES_VIEW_ALL'])) {
      throw new ForbiddenError('ليست لديك صلاحية عرض تقرير أداء الموظفين.');
    }

    const canSeeProfit = hasPermission(params.actor, 'VIEW_PROFIT_NUMBERS');
    const canSeePayments = hasPermission(params.actor, 'VIEW_PAYMENT_BREAKDOWN');
    const snapshot = await this.repo.getPharmacySnapshot(params.pharmacyId);

    const report = computeEmployeeAccountabilityReport({
      users: snapshot.users,
      sales: snapshot.sales,
      purchases: snapshot.purchases,
      adjustments: snapshot.adjustments,
      auditLogs: snapshot.auditLogs,
      fromDateIso: params.fromDateIso,
      toDateIso: params.toDateIso,
    });

    return {
      employees: report.employees.map((row) => ({
        ...row,
        completedNetProfit: canSeeProfit ? row.completedNetProfit : null,
        paymentBreakdown: canSeePayments ? row.paymentBreakdown : null,
      })),
      totals: {
        ...report.totals,
        completedNetProfit: canSeeProfit ? report.totals.completedNetProfit : null,
        paymentBreakdown: canSeePayments ? report.totals.paymentBreakdown : null,
      },
      redacted: {
        profitHidden: !canSeeProfit,
        paymentBreakdownHidden: !canSeePayments,
      },
    };
  }
}
