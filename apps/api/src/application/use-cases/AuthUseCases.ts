import { randomUUID } from 'node:crypto';
import {
  buildCatalogProductsForPharmacy,
  buildDemoPharmacyDataset,
  createPinVerifier,
  isMemberActive,
  sha256Hex,
  validateEgyptianMobile,
  validatePinFormat,
  type AppUser,
  type AuditLogEntry,
  type PharmacyProfile,
  type Supplier,
} from '@pharma/shared-domain';
import type {
  IPharmacyRepository,
  PharmacySnapshot,
  UserCredentialSeed,
} from '../../domain/repositories/IPharmacyRepository.js';
import { hashPassword, verifyPassword } from '../../infrastructure/security/passwordHasher.js';
import {
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  TooManyRequestsError,
  UnauthorizedError,
} from '../errors.js';
import { sanitizeUserForClient, scopeSnapshotForViewer } from '../services/SnapshotScoper.js';

export interface AuthSessionResult {
  snapshot: PharmacySnapshot;
  activeUser: AppUser;
  sessionVersion: number;
  sessionMode: 'TERMINAL' | 'PERSONAL';
}

export class AuthUseCases {
  constructor(private readonly repo: IPharmacyRepository) {}

  async registerPharmacy(input: {
    pharmacyName: string;
    ownerName: string;
    phone: string;
    address?: string;
    password: string;
    ownerPin?: string;
    preloadEgyptianCatalog: boolean;
  }): Promise<AuthSessionResult> {
    const phoneCheck = validateEgyptianMobile(input.phone);
    if (!phoneCheck.valid) {
      throw new BadRequestError(phoneCheck.errorAr ?? 'رقم الموبايل المصري غير صحيح.');
    }
    const cleanPhone = phoneCheck.local11;
    const existing = await this.repo.findPharmacyByPhone(cleanPhone);
    if (existing) {
      throw new BadRequestError('رقم الهاتف مسجل بالفعل لصيدلية أخرى. يمكنك تسجيل الدخول مباشرة.');
    }

    let pinHash: string | null = null;
    let pinProofKey: string | null = null;
    let pinVerifier: AppUser['pinVerifier'];
    let pinSetupRequired = true;

    if (input.ownerPin && input.ownerPin.trim().length > 0) {
      const pinCheck = validatePinFormat(input.ownerPin);
      if (!pinCheck.valid) {
        throw new BadRequestError(pinCheck.reasonAr ?? 'رمز الـ PIN غير صالح.');
      }
      const cleanPin = input.ownerPin.trim();
      pinHash = hashPassword(cleanPin);
      const created = createPinVerifier(cleanPin);
      pinVerifier = created.pinVerifier;
      pinProofKey = created.proofKey;
      pinSetupRequired = false;
    }

    const pharmacyId = `ph-${randomUUID()}`;
    const nowIso = new Date().toISOString();
    const passwordHash = hashPassword(input.password);

    const pharmacy: PharmacyProfile = {
      id: pharmacyId,
      name: input.pharmacyName.trim(),
      phone: cleanPhone,
      address: (input.address ?? '').trim() || 'مصر',
      isDemo: false,
      createdAt: nowIso,
    };

    const ownerUser: AppUser = {
      id: `${pharmacyId}-owner`,
      pharmacyId,
      name: input.ownerName.trim(),
      username: 'owner',
      role: 'OWNER',
      ...(pinVerifier ? { pinVerifier } : {}),
      pinSetupRequired,
      status: 'ACTIVE',
      active: true,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const defaultSuppliers: Supplier[] = [
      {
        id: `${pharmacyId}-sup-ibnsina`,
        pharmacyId,
        name: 'ابن سينا فارما (Ibnsina)',
        representativeName: 'مندوب المبيعات',
        phone: '16017',
        whatsapp: '',
        paymentTermsDays: 15,
        balanceDue: 0,
        updatedAt: nowIso,
      },
      {
        id: `${pharmacyId}-sup-ucp`,
        pharmacyId,
        name: 'المتحدة للصيادلة (UCP)',
        representativeName: 'مندوب المبيعات',
        phone: '16789',
        whatsapp: '',
        paymentTermsDays: 30,
        balanceDue: 0,
        updatedAt: nowIso,
      },
    ];

    const products = input.preloadEgyptianCatalog
      ? buildCatalogProductsForPharmacy(pharmacyId, nowIso)
      : [];

    const initAudit: AuditLogEntry = {
      id: `${pharmacyId}-aud-init`,
      pharmacyId,
      action: 'USER_CREATED',
      entityType: 'AppUser',
      entityId: ownerUser.id,
      summary: `إنشاء حساب "${pharmacy.name}" وحساب المالك "${ownerUser.name}"${input.preloadEgyptianCatalog ? ' مع تحميل دليل الأدوية المصرية الأساسي' : ''}`,
      userId: ownerUser.id,
      userName: ownerUser.name,
      actorType: 'USER',
      result: 'SUCCESS',
      source: 'SERVER',
      after: { id: ownerUser.id, name: ownerUser.name, username: ownerUser.username, role: 'OWNER' },
      createdAt: nowIso,
      receivedAt: nowIso,
    };

    await this.repo.createPharmacyWithSnapshot({
      pharmacy,
      passwordHash,
      ownerUserId: ownerUser.id,
      markRbacMigrated: true,
      users: [ownerUser],
      userCredentials: [
        {
          userId: ownerUser.id,
          pinHash,
          pinProofKey,
          passwordHash,
        },
      ],
      suppliers: defaultSuppliers,
      products,
      batches: [],
      purchases: [],
      sales: [],
      auditLogs: [initAudit],
    });

    const snapshot = await this.repo.getPharmacySnapshot(pharmacyId);
    return {
      snapshot: scopeSnapshotForViewer(snapshot, ownerUser, 'TERMINAL'),
      activeUser: sanitizeUserForClient(ownerUser, false),
      sessionVersion: 1,
      sessionMode: 'TERMINAL',
    };
  }

  private async verifyUserPinWithLockout(params: {
    pharmacyId: string;
    isDemo: boolean;
    userRec: {
      user: AppUser;
      pinHash: string | null;
      lockedUntil: string | null;
    };
    pinCode: string;
    invalidMessage: string;
  }): Promise<void> {
    const { pharmacyId, isDemo, userRec, pinCode, invalidMessage } = params;
    if (userRec.lockedUntil && new Date(userRec.lockedUntil).getTime() > Date.now()) {
      throw new TooManyRequestsError(
        'تم قفل الرمز مؤقتاً بسبب محاولات خاطئة متكررة. حاول بعد بضع دقائق.',
        'PIN_LOCKED'
      );
    }

    const cleanPin = pinCode.trim();
    let pinValid = false;
    if (userRec.pinHash) {
      pinValid = verifyPassword(cleanPin, userRec.pinHash);
    } else if (isDemo && userRec.user.pinCode) {
      pinValid = userRec.user.pinCode === cleanPin;
    } else {
      throw new BadRequestError(
        'لم يتم إعداد رمز دخول سريع (PIN) لهذا الحساب بعد. يرجى تفعيل رابط الدعوة أولاً.'
      );
    }

    if (!pinValid) {
      const nowIso = new Date().toISOString();
      const lockoutLog: AuditLogEntry = {
        id: randomUUID(),
        pharmacyId,
        action: 'USER_LOCKED_OUT',
        entityType: 'AppUser',
        entityId: userRec.user.id,
        summary: `قفل رمز الدخول مؤقتاً للمستخدم "${userRec.user.name}" بعد 5 محاولات خاطئة`,
        userId: 'system',
        userName: 'System Security',
        actorType: 'SYSTEM',
        result: 'DENIED',
        source: 'SERVER',
        createdAt: nowIso,
        receivedAt: nowIso,
      };
      const attempt = await this.repo.recordPinAttemptResult({
        pharmacyId,
        userId: userRec.user.id,
        success: false,
        maxAttempts: 5,
        lockDurationMs: 5 * 60 * 1000,
        lockoutAuditLog: lockoutLog,
      });
      if (attempt.lockedUntil) {
        throw new TooManyRequestsError(
          'تم قفل الرمز مؤقتاً لمدة 5 دقائق بسبب محاولات خاطئة متكررة.',
          'PIN_LOCKED'
        );
      }
      throw new UnauthorizedError(invalidMessage);
    }

    await this.repo.recordPinAttemptResult({
      pharmacyId,
      userId: userRec.user.id,
      success: true,
    });
  }

  async loginPharmacy(input: {
    phone: string;
    password?: string;
    username?: string;
    memberPhone?: string;
    pinCode?: string;
  }): Promise<AuthSessionResult> {
    const found = await this.repo.findPharmacyByPhone(input.phone.trim());
    if (!found) {
      throw new UnauthorizedError('رقم الهاتف أو بيانات الدخول غير صحيحة.');
    }

    const cleanMemberPhone = input.memberPhone?.trim();
    if (cleanMemberPhone) {
      const cleanPin = input.pinCode?.trim() ?? '';
      if (!cleanPin) {
        throw new UnauthorizedError('يرجى إدخال رمز الـ PIN.');
      }
      let userRec = await this.repo.findUserAuthRecordByPhone(found.pharmacy.id, cleanMemberPhone);
      if (!userRec) {
        const memCheck = validateEgyptianMobile(cleanMemberPhone);
        const phCheck = validateEgyptianMobile(found.pharmacy.phone);
        if (memCheck.valid && phCheck.valid && memCheck.e164 === phCheck.e164) {
          userRec = await this.repo.findPrimaryOwnerAuthRecord(found.pharmacy.id);
        }
      }
      if (!userRec) {
        throw new UnauthorizedError('رقم موبايل الموظف أو رمز الـ PIN غير صحيح.');
      }
      if (!isMemberActive(userRec.user)) {
        throw new ForbiddenError(
          'تم إيقاف هذا الحساب. يرجى التواصل مع إدارة الصيدلية.',
          'USER_SUSPENDED'
        );
      }
      await this.verifyUserPinWithLockout({
        pharmacyId: found.pharmacy.id,
        isDemo: Boolean(found.pharmacy.isDemo),
        userRec,
        pinCode: cleanPin,
        invalidMessage: 'رقم موبايل الموظف أو رمز الـ PIN غير صحيح.',
      });
      const sessionMode: 'TERMINAL' | 'PERSONAL' =
        userRec.user.role === 'OWNER' ? 'TERMINAL' : 'PERSONAL';
      const fullSnapshot = await this.repo.getPharmacySnapshot(found.pharmacy.id);
      return {
        snapshot: scopeSnapshotForViewer(fullSnapshot, userRec.user, sessionMode),
        activeUser: sanitizeUserForClient(userRec.user, Boolean(found.pharmacy.isDemo)),
        sessionVersion: userRec.sessionVersion,
        sessionMode,
      };
    }

    const cleanUsername = input.username?.trim();
    if (cleanUsername) {
      // Individual team member personal login (legacy username + password or username + PIN)
      const userRec = await this.repo.findUserAuthRecordByUsername(found.pharmacy.id, cleanUsername);
      if (!userRec) {
        throw new UnauthorizedError('بيانات الدخول غير صحيحة.');
      }
      if (!isMemberActive(userRec.user)) {
        throw new ForbiddenError(
          'تم إيقاف هذا الحساب. يرجى التواصل مع إدارة الصيدلية.',
          'USER_SUSPENDED'
        );
      }
      if (input.password) {
        if (!userRec.passwordHash || !verifyPassword(input.password, userRec.passwordHash)) {
          throw new UnauthorizedError('بيانات الدخول غير صحيحة.');
        }
      } else if (input.pinCode?.trim()) {
        await this.verifyUserPinWithLockout({
          pharmacyId: found.pharmacy.id,
          isDemo: Boolean(found.pharmacy.isDemo),
          userRec,
          pinCode: input.pinCode.trim(),
          invalidMessage: 'بيانات الدخول غير صحيحة.',
        });
      } else {
        throw new UnauthorizedError('بيانات الدخول غير صحيحة.');
      }
      const fullSnapshot = await this.repo.getPharmacySnapshot(found.pharmacy.id);
      return {
        snapshot: scopeSnapshotForViewer(fullSnapshot, userRec.user, 'PERSONAL'),
        activeUser: sanitizeUserForClient(userRec.user, Boolean(found.pharmacy.isDemo)),
        sessionVersion: userRec.sessionVersion,
        sessionMode: 'PERSONAL',
      };
    }

    // Owner terminal login
    if (!input.password || !verifyPassword(input.password, found.passwordHash)) {
      throw new UnauthorizedError('رقم الهاتف أو كلمة المرور غير صحيحة.');
    }
    const ownerRec = await this.repo.findPrimaryOwnerAuthRecord(found.pharmacy.id);
    if (!ownerRec || !isMemberActive(ownerRec.user)) {
      throw new ForbiddenError('لا يوجد حساب مالك نشط لهذه الصيدلية.');
    }
    const fullSnapshot = await this.repo.getPharmacySnapshot(found.pharmacy.id);
    return {
      snapshot: scopeSnapshotForViewer(fullSnapshot, ownerRec.user, 'TERMINAL'),
      activeUser: sanitizeUserForClient(ownerRec.user, Boolean(found.pharmacy.isDemo)),
      sessionVersion: ownerRec.sessionVersion,
      sessionMode: 'TERMINAL',
    };
  }

  /**
   * Creates an isolated cloud-synced Demo Pharmacy session for prospective clients.
   * Strictly rejects reusing any non-demo pharmacy ID (IDOR protection).
   */
  async startDemoSession(existingDemoId?: string): Promise<AuthSessionResult> {
    if (existingDemoId) {
      const existing = await this.repo.findPharmacyById(existingDemoId);
      if (existing) {
        if (!existing.isDemo) {
          throw new ForbiddenError('غير مصرح بالوصول إلى هذه الصيدلية عبر الوضع التجريبي.');
        }
        const ownerRec = await this.repo.findPrimaryOwnerAuthRecord(existingDemoId);
        const snapshot = await this.repo.getPharmacySnapshot(existingDemoId);
        const activeUser = ownerRec?.user ?? snapshot.users[0];
        return {
          snapshot: scopeSnapshotForViewer(snapshot, activeUser, 'TERMINAL'),
          activeUser: sanitizeUserForClient(activeUser, true),
          sessionVersion: ownerRec?.sessionVersion ?? 1,
          sessionMode: 'TERMINAL',
        };
      }
    }

    const demoId = `demo-${randomUUID().slice(0, 8)}`;
    const dataset = buildDemoPharmacyDataset(demoId, new Date());
    dataset.pharmacy.phone = `DEMO-${demoId}`;

    const ownerUser = dataset.users.find((u) => u.role === 'OWNER') ?? dataset.users[0];
    const demoPasswordHash = hashPassword('demo1234');

    const userCredentials: UserCredentialSeed[] = dataset.users.map((u) => {
      const rawPin = u.pinCode ?? '1111';
      const salt =
        u.role === 'OWNER'
          ? '01010101010101010101010101010101'
          : u.role === 'ADMIN'
            ? '02020202020202020202020202020202'
            : '03030303030303030303030303030303';
      const { proofKey } = createPinVerifier(rawPin, salt);
      return {
        userId: u.id,
        pinHash: hashPassword(rawPin),
        pinProofKey: proofKey,
        passwordHash: u.id === ownerUser.id ? demoPasswordHash : null,
      };
    });

    await this.repo.createPharmacyWithSnapshot({
      pharmacy: dataset.pharmacy,
      passwordHash: demoPasswordHash,
      ownerUserId: ownerUser.id,
      markRbacMigrated: true,
      users: dataset.users,
      userCredentials,
      suppliers: dataset.suppliers,
      products: dataset.products,
      batches: dataset.batches,
      purchases: dataset.purchases,
      sales: dataset.sales,
      auditLogs: dataset.auditLogs,
    });

    const snapshot = await this.repo.getPharmacySnapshot(demoId);
    return {
      snapshot: scopeSnapshotForViewer(snapshot, ownerUser, 'TERMINAL'),
      activeUser: sanitizeUserForClient(ownerUser, true),
      sessionVersion: 1,
      sessionMode: 'TERMINAL',
    };
  }

  async activateInvite(input: {
    phone: string;
    inviteCode: string;
    password?: string;
    pinCode: string;
  }): Promise<AuthSessionResult> {
    const cleanPassword = input.password?.trim() ?? '';
    if (cleanPassword.length > 0 && cleanPassword.length < 6) {
      throw new BadRequestError('كلمة المرور يجب ألا تقل عن 6 أحرف أو أرقام.');
    }
    const pinCheck = validatePinFormat(input.pinCode);
    if (!pinCheck.valid) {
      throw new BadRequestError(pinCheck.reasonAr ?? 'رمز الـ PIN غير صالح.');
    }

    const found = await this.repo.findPharmacyByPhone(input.phone.trim());
    if (!found) {
      throw new BadRequestError('رمز الدعوة أو رقم الصيدلية غير صحيح.');
    }

    const inviteHash = sha256Hex(input.inviteCode.trim().toUpperCase());
    const userRec = await this.repo.findUserByInviteHash(found.pharmacy.id, inviteHash);
    if (!userRec) {
      throw new BadRequestError('رمز الدعوة غير صحيح أو تم استخدامه مسبقاً.');
    }
    if (!isMemberActive(userRec.user)) {
      throw new ForbiddenError('تم إيقاف هذا الحساب ولا يمكن تفعيله حالياً.', 'USER_SUSPENDED');
    }
    if (!userRec.inviteExpiresAt || new Date(userRec.inviteExpiresAt).getTime() < Date.now()) {
      throw new BadRequestError('انتهت صلاحية رمز الدعوة. اطلب من الإدارة إنشاء دعوة جديدة.');
    }

    const nowIso = new Date().toISOString();
    const cleanPin = input.pinCode.trim();
    const { pinVerifier, proofKey } = createPinVerifier(cleanPin);
    const updatedUser: AppUser = {
      ...userRec.user,
      pinVerifier,
      pinSetupRequired: false,
      updatedAt: nowIso,
    };

    const auditLogs: AuditLogEntry[] = [
      {
        id: randomUUID(),
        pharmacyId: found.pharmacy.id,
        action: 'USER_UPDATED',
        entityType: 'AppUser',
        entityId: updatedUser.id,
        summary: `تفعيل حساب المستخدم "${updatedUser.name}" عبر رمز الدعوة`,
        userId: updatedUser.id,
        userName: updatedUser.name,
        actorType: 'USER',
        result: 'SUCCESS',
        source: 'SERVER',
        createdAt: nowIso,
        receivedAt: nowIso,
      },
      {
        id: randomUUID(),
        pharmacyId: found.pharmacy.id,
        action: 'USER_PIN_CHANGED',
        entityType: 'AppUser',
        entityId: updatedUser.id,
        summary: cleanPassword
          ? `إعداد رمز الدخول السريع (PIN) وكلمة المرور للحساب "${updatedUser.name}"`
          : `إعداد رمز الدخول السريع (PIN) للحساب "${updatedUser.name}"`,
        userId: updatedUser.id,
        userName: updatedUser.name,
        actorType: 'USER',
        result: 'SUCCESS',
        source: 'SERVER',
        createdAt: nowIso,
        receivedAt: nowIso,
      },
    ];

    const updated = await this.repo.updateTeamMember({
      pharmacyId: found.pharmacy.id,
      userId: updatedUser.id,
      user: updatedUser,
      pinHash: hashPassword(cleanPin),
      pinProofKey: proofKey,
      passwordHash: cleanPassword ? hashPassword(cleanPassword) : undefined,
      inviteTokenHash: null,
      inviteExpiresAt: null,
      bumpSessionVersion: true,
      resetFailedAttempts: true,
      auditLogs,
    });

    const fullSnapshot = await this.repo.getPharmacySnapshot(found.pharmacy.id);
    return {
      snapshot: scopeSnapshotForViewer(fullSnapshot, updated.user, 'PERSONAL'),
      activeUser: updated.user,
      sessionVersion: updated.sessionVersion,
      sessionMode: 'PERSONAL',
    };
  }

  async switchTerminalUser(params: {
    pharmacyId: string;
    targetUserId: string;
    pinCode: string;
  }): Promise<{ user: AppUser; sessionVersion: number }> {
    const pharmacy = await this.repo.findPharmacyById(params.pharmacyId);
    if (!pharmacy) {
      throw new NotFoundError('الصيدلية غير موجودة.');
    }

    const targetRec = await this.repo.findUserAuthRecordById(params.pharmacyId, params.targetUserId);
    if (!targetRec) {
      throw new NotFoundError('المستخدم غير موجود ضمن هذه الصيدلية.');
    }
    if (!isMemberActive(targetRec.user)) {
      throw new ForbiddenError('تم إيقاف هذا الحساب أو إزالته ولا يمكن الدخول إليه.', 'USER_SUSPENDED');
    }

    if (targetRec.lockedUntil && new Date(targetRec.lockedUntil).getTime() > Date.now()) {
      throw new TooManyRequestsError(
        'تم قفل الرمز مؤقتاً بسبب محاولات خاطئة متكررة. حاول بعد بضع دقائق.',
        'PIN_LOCKED'
      );
    }

    const cleanPin = params.pinCode.trim();
    let pinValid = false;
    if (targetRec.pinHash) {
      pinValid = verifyPassword(cleanPin, targetRec.pinHash);
    } else if (pharmacy.isDemo && targetRec.user.pinCode) {
      pinValid = targetRec.user.pinCode === cleanPin;
    } else {
      throw new BadRequestError(
        'لم يتم إعداد رمز دخول سريع (PIN) لهذا الحساب بعد. يرجى الدخول بكلمة المرور أو تفعيل الدعوة.'
      );
    }

    if (!pinValid) {
      const nowIso = new Date().toISOString();
      const lockoutLog: AuditLogEntry = {
        id: randomUUID(),
        pharmacyId: params.pharmacyId,
        action: 'USER_LOCKED_OUT',
        entityType: 'AppUser',
        entityId: targetRec.user.id,
        summary: `قفل رمز الدخول مؤقتاً للمستخدم "${targetRec.user.name}" بعد 5 محاولات خاطئة`,
        userId: 'system',
        userName: 'System Security',
        actorType: 'SYSTEM',
        result: 'DENIED',
        source: 'SERVER',
        createdAt: nowIso,
        receivedAt: nowIso,
      };
      const attempt = await this.repo.recordPinAttemptResult({
        pharmacyId: params.pharmacyId,
        userId: targetRec.user.id,
        success: false,
        maxAttempts: 5,
        lockDurationMs: 5 * 60 * 1000,
        lockoutAuditLog: lockoutLog,
      });
      if (attempt.lockedUntil) {
        throw new TooManyRequestsError(
          'تم قفل الرمز مؤقتاً لمدة 5 دقائق بسبب محاولات خاطئة متكررة.',
          'PIN_LOCKED'
        );
      }
      throw new UnauthorizedError('رمز الـ PIN غير صحيح.');
    }

    await this.repo.recordPinAttemptResult({
      pharmacyId: params.pharmacyId,
      userId: targetRec.user.id,
      success: true,
    });

    return {
      user: sanitizeUserForClient(targetRec.user, Boolean(pharmacy.isDemo)),
      sessionVersion: targetRec.sessionVersion,
    };
  }

  async updateOwnCredentials(params: {
    pharmacyId: string;
    actorId: string;
    currentPinOrPassword?: string;
    newPinCode?: string;
    newPassword?: string;
  }): Promise<{ user: AppUser; sessionVersion: number; syncRevision: number }> {
    const actorRec = await this.repo.findUserAuthRecordById(params.pharmacyId, params.actorId);
    if (!actorRec) {
      throw new NotFoundError('المستخدم غير موجود.');
    }
    if (!isMemberActive(actorRec.user)) {
      throw new ForbiddenError('حسابك غير نشط.', 'USER_SUSPENDED');
    }
    if (!params.newPinCode && !params.newPassword) {
      throw new BadRequestError('يرجى إدخال رمز PIN جديد أو كلمة مرور جديدة.');
    }

    // Require current secret unless this is an Owner/first-time member with no PIN yet
    const isInitialPinOnlySetup =
      Boolean(actorRec.user.pinSetupRequired) && !actorRec.pinHash && Boolean(params.newPinCode) && !params.newPassword;

    if (!isInitialPinOnlySetup) {
      const provided = (params.currentPinOrPassword ?? '').trim();
      if (!provided) {
        throw new BadRequestError('يرجى إدخال رمز الـ PIN أو كلمة المرور الحالية للتأكيد.');
      }
      let verified = false;
      if (actorRec.pinHash && verifyPassword(provided, actorRec.pinHash)) verified = true;
      if (!verified && actorRec.passwordHash && verifyPassword(provided, actorRec.passwordHash)) {
        verified = true;
      }
      if (!verified && actorRec.user.role === 'OWNER') {
        const ph = await this.repo.findPharmacyById(params.pharmacyId);
        if (ph) {
          const phAuth = await this.repo.findPharmacyByPhone(ph.phone);
          if (phAuth && verifyPassword(provided, phAuth.passwordHash)) verified = true;
        }
      }
      if (!verified) {
        throw new UnauthorizedError('بيانات التحقق الحالية غير صحيحة.');
      }
    }

    let nextPinHash: string | undefined;
    let nextPinProofKey: string | undefined;
    let nextPinVerifier = actorRec.user.pinVerifier;
    let nextPinSetupRequired = actorRec.user.pinSetupRequired;

    if (params.newPinCode) {
      const pinCheck = validatePinFormat(params.newPinCode);
      if (!pinCheck.valid) {
        throw new BadRequestError(pinCheck.reasonAr ?? 'رمز الـ PIN غير صالح.');
      }
      const cleanPin = params.newPinCode.trim();
      nextPinHash = hashPassword(cleanPin);
      const created = createPinVerifier(cleanPin);
      nextPinVerifier = created.pinVerifier;
      nextPinProofKey = created.proofKey;
      nextPinSetupRequired = false;
    }

    let nextPasswordHash: string | undefined;
    if (params.newPassword) {
      if (params.newPassword.length < 6) {
        throw new BadRequestError('كلمة المرور يجب ألا تقل عن 6 أحرف أو أرقام.');
      }
      nextPasswordHash = hashPassword(params.newPassword);
    }

    const nowIso = new Date().toISOString();
    const updatedUser: AppUser = {
      ...actorRec.user,
      ...(nextPinVerifier ? { pinVerifier: nextPinVerifier } : {}),
      pinSetupRequired: nextPinSetupRequired,
      updatedAt: nowIso,
    };

    const auditLog: AuditLogEntry = {
      id: randomUUID(),
      pharmacyId: params.pharmacyId,
      action: 'USER_PIN_CHANGED',
      entityType: 'AppUser',
      entityId: updatedUser.id,
      summary: `تحديث بيانات الدخول الشخصية للمستخدم "${updatedUser.name}" (${[
        params.newPinCode ? 'PIN' : null,
        params.newPassword ? 'كلمة المرور' : null,
      ]
        .filter(Boolean)
        .join(' + ')})`,
      userId: updatedUser.id,
      userName: updatedUser.name,
      actorType: 'USER',
      result: 'SUCCESS',
      source: 'SERVER',
      after: {
        updatedPin: Boolean(params.newPinCode),
        updatedPassword: Boolean(params.newPassword),
      },
      createdAt: nowIso,
      receivedAt: nowIso,
    };

    return this.repo.updateTeamMember({
      pharmacyId: params.pharmacyId,
      userId: updatedUser.id,
      user: updatedUser,
      pinHash: nextPinHash,
      pinProofKey: nextPinProofKey,
      passwordHash: nextPasswordHash,
      bumpSessionVersion: true,
      resetFailedAttempts: true,
      auditLogs: [auditLog],
    });
  }
}
