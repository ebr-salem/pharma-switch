import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  ALL_PERMISSIONS,
  hasPermission,
  isMemberActive,
  type AppUser,
} from '@pharma/shared-domain';
import { HttpError } from '../../application/errors.js';
import type { AuthUseCases } from '../../application/use-cases/AuthUseCases.js';
import type { CatalogUseCases } from '../../application/use-cases/CatalogUseCases.js';
import type { SyncUseCases } from '../../application/use-cases/SyncUseCases.js';
import type { TeamUseCases } from '../../application/use-cases/TeamUseCases.js';
import type { IPharmacyRepository } from '../../domain/repositories/IPharmacyRepository.js';
import type { SyncRealtimeHub } from '../../infrastructure/realtime/SyncRealtimeHub.js';

const RegisterBodySchema = z.object({
  pharmacyName: z.string().trim().min(2).max(120),
  ownerName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(6).max(25),
  address: z.string().trim().max(200).optional(),
  password: z.string().min(6, 'كلمة المرور يجب ألا تقل عن 6 أحرف أو أرقام').max(128),
  ownerPin: z.string().trim().max(6).optional(),
  preloadEgyptianCatalog: z.boolean().default(true),
});

const LoginBodySchema = z
  .object({
    phone: z.string().trim().min(3).max(40),
    password: z.string().min(4).max(128).optional(),
    username: z.string().trim().max(80).optional(),
    memberPhone: z.string().trim().min(3).max(40).optional(),
    pinCode: z.string().trim().min(4).max(6).optional(),
  })
  .refine((d) => Boolean(d.password || d.pinCode), {
    message: 'يرجى إدخال كلمة المرور أو رمز الـ PIN.',
  });

const DemoBodySchema = z.object({
  existingDemoId: z.string().max(64).optional(),
});

const ActivateInviteBodySchema = z.object({
  phone: z.string().trim().min(3).max(40),
  inviteCode: z.string().trim().min(4).max(40),
  password: z.string().min(6, 'كلمة المرور يجب ألا تقل عن 6 أحرف أو أرقام').max(128).optional(),
  pinCode: z.string().trim().min(4).max(6),
});

const SwitchUserBodySchema = z.object({
  userId: z.string().trim().min(1).max(120),
  pinCode: z.string().trim().min(4).max(6),
});

const UpdateOwnCredentialsSchema = z.object({
  currentPinOrPassword: z.string().max(128).optional(),
  newPinCode: z.string().trim().max(6).optional(),
  newPassword: z.string().max(128).optional(),
});

const PermissionEnumSchema = z.enum(ALL_PERMISSIONS);

const PermissionOverridesSchema = z.object({
  granted: z.array(PermissionEnumSchema).max(50).default([]),
  revoked: z.array(PermissionEnumSchema).max(50).default([]),
});

const CreateTeamMemberSchema = z.object({
  name: z.string().trim().min(2).max(120),
  username: z.string().trim().max(60).optional(),
  phone: z.string().trim().max(30).optional(),
  role: z.enum(['OWNER', 'ADMIN', 'STAFF']),
  permissionOverrides: PermissionOverridesSchema.optional(),
  initialPinCode: z.string().trim().max(6).optional(),
  generateInvite: z.boolean().optional(),
});

const UpdateTeamMemberSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  username: z.string().trim().max(60).optional(),
  phone: z.string().trim().max(30).optional(),
  role: z.enum(['OWNER', 'ADMIN', 'STAFF']).optional(),
  permissionOverrides: PermissionOverridesSchema.optional(),
  resetToRoleDefaults: z.boolean().optional(),
  temporaryPinCode: z.string().trim().max(6).optional(),
  regenerateInvite: z.boolean().optional(),
});

const ChangeStatusSchema = z.object({
  status: z.enum(['ACTIVE', 'SUSPENDED', 'REMOVED']),
});

const AUTH_BODY_LIMIT = 64 * 1024;
const SSE_HEARTBEAT_MS = 20_000;

interface JwtPayloadShape {
  pharmacyId: string;
  userId?: string;
  sv?: number;
  sessionMode?: 'TERMINAL' | 'PERSONAL';
}

interface AuthRequestContext {
  pharmacyId: string;
  user: AppUser;
  sessionVersion: number;
  sessionMode: 'TERMINAL' | 'PERSONAL';
  isDemoPharmacy: boolean;
}

function handleRouteError(reply: FastifyReply, err: unknown, fallbackMessage: string) {
  if (err instanceof z.ZodError) {
    return reply.code(400).send({ error: err.issues[0]?.message ?? 'بيانات غير صالحة' });
  }
  if (err instanceof HttpError) {
    return reply.code(err.statusCode).send({
      error: err.message,
      ...(err.code ? { code: err.code } : {}),
    });
  }
  return reply.code(400).send({
    error: err instanceof Error ? err.message : fallbackMessage,
  });
}

export function registerApiRoutes(
  app: FastifyInstance,
  deps: {
    pharmacyRepo: IPharmacyRepository;
    authUseCases: AuthUseCases;
    syncUseCases: SyncUseCases;
    teamUseCases: TeamUseCases;
    catalogUseCases?: CatalogUseCases;
    realtimeHub: SyncRealtimeHub;
    allowedOrigins: string[];
  }
) {
  const resolveAuthContext = async (
    request: FastifyRequest,
    reply: FastifyReply,
    options?: { allowRevokedTerminalUserForSwitch?: boolean }
  ): Promise<AuthRequestContext | null> => {
    try {
      await request.jwtVerify();
    } catch {
      void reply.code(401).send({ error: 'جلسة الدخول غير صالحة أو منتهية.', code: 'TOKEN_INVALID' });
      return null;
    }

    const payload = request.user as JwtPayloadShape;
    if (!payload?.pharmacyId) {
      void reply.code(401).send({ error: 'جلسة الدخول غير صالحة.', code: 'TOKEN_INVALID' });
      return null;
    }

    const pharmacy = await deps.pharmacyRepo.findPharmacyById(payload.pharmacyId);
    if (!pharmacy) {
      void reply.code(401).send({ error: 'الصيدلية غير موجودة.', code: 'TOKEN_INVALID' });
      return null;
    }

    const sessionMode: 'TERMINAL' | 'PERSONAL' = payload.sessionMode ?? 'TERMINAL';

    if (options?.allowRevokedTerminalUserForSwitch) {
      if (sessionMode === 'PERSONAL') {
        void reply.code(403).send({
          error: 'التبديل السريع متاح على جهاز الصيدلية الرئيسي فقط.',
          code: 'SWITCH_FORBIDDEN',
        });
        return null;
      }
      const userRec = payload.userId
        ? await deps.pharmacyRepo.findUserAuthRecordById(payload.pharmacyId, payload.userId)
        : await deps.pharmacyRepo.findPrimaryOwnerAuthRecord(payload.pharmacyId);
      return {
        pharmacyId: payload.pharmacyId,
        user: userRec?.user ?? {
          id: 'terminal',
          pharmacyId: payload.pharmacyId,
          name: 'Terminal',
          username: 'terminal',
          role: 'STAFF',
          active: false,
          status: 'SUSPENDED',
          createdAt: pharmacy.createdAt,
        },
        sessionVersion: userRec?.sessionVersion ?? 0,
        sessionMode,
        isDemoPharmacy: Boolean(pharmacy.isDemo),
      };
    }

    const userRec = payload.userId
      ? await deps.pharmacyRepo.findUserAuthRecordById(payload.pharmacyId, payload.userId)
      : await deps.pharmacyRepo.findPrimaryOwnerAuthRecord(payload.pharmacyId);

    if (!userRec || !isMemberActive(userRec.user)) {
      void reply.code(403).send({
        error: 'تم إيقاف هذا الحساب. يرجى التواصل مع إدارة الصيدلية.',
        code: 'USER_SUSPENDED',
      });
      return null;
    }

    if (typeof payload.sv === 'number' && payload.sv !== userRec.sessionVersion) {
      void reply.code(401).send({
        error: 'تغيرت صلاحيات الجلسة أو بيانات الدخول. يرجى إعادة تسجيل الدخول.',
        code: 'SESSION_REVOKED',
      });
      return null;
    }

    return {
      pharmacyId: payload.pharmacyId,
      user: userRec.user,
      sessionVersion: userRec.sessionVersion,
      sessionMode,
      isDemoPharmacy: Boolean(pharmacy.isDemo),
    };
  };

  const authenticate = async (request: FastifyRequest, reply: FastifyReply) => {
    const ctx = await resolveAuthContext(request, reply);
    if (!ctx) return;
    (request as any).authContext = ctx;
  };

  const authenticateTerminalForSwitch = async (request: FastifyRequest, reply: FastifyReply) => {
    const ctx = await resolveAuthContext(request, reply, {
      allowRevokedTerminalUserForSwitch: true,
    });
    if (!ctx) return;
    (request as any).authContext = ctx;
  };

  const getAuth = (request: FastifyRequest): AuthRequestContext => {
    return (request as any).authContext as AuthRequestContext;
  };

  const publishRevision = (pharmacyId: string, syncRevision: number, sourceDeviceId?: string) => {
    deps.realtimeHub.publish({
      type: 'SYNC_UPDATED',
      pharmacyId,
      syncRevision,
      serverTimestamp: new Date().toISOString(),
      sourceDeviceId,
    });
  };

  const signUserToken = (
    pharmacyId: string,
    userId: string,
    sv: number,
    sessionMode: 'TERMINAL' | 'PERSONAL',
    expiresIn = '14d'
  ) =>
    app.jwt.sign(
      { pharmacyId, userId, sv, sessionMode },
      { expiresIn }
    );

  // --- Health ---
  app.get('/api/health', async () => ({
    status: 'ok',
    timestamp: new Date().toISOString(),
  }));

  // --- Authentication & Session Lifecycle ---
  app.post('/api/auth/register', { bodyLimit: AUTH_BODY_LIMIT }, async (request, reply) => {
    try {
      const body = RegisterBodySchema.parse(request.body);
      const res = await deps.authUseCases.registerPharmacy(body);
      const token = signUserToken(
        res.snapshot.pharmacy.id,
        res.activeUser.id,
        res.sessionVersion,
        res.sessionMode,
        '14d'
      );
      return {
        token,
        snapshot: res.snapshot,
        activeUserId: res.activeUser.id,
        sessionMode: res.sessionMode,
      };
    } catch (err) {
      return handleRouteError(reply, err, 'تعذر إنشاء الحساب');
    }
  });

  app.post('/api/auth/login', { bodyLimit: AUTH_BODY_LIMIT }, async (request, reply) => {
    try {
      const body = LoginBodySchema.parse(request.body);
      const res = await deps.authUseCases.loginPharmacy(body);
      const token = signUserToken(
        res.snapshot.pharmacy.id,
        res.activeUser.id,
        res.sessionVersion,
        res.sessionMode,
        '14d'
      );
      return {
        token,
        snapshot: res.snapshot,
        activeUserId: res.activeUser.id,
        sessionMode: res.sessionMode,
      };
    } catch (err) {
      if (
        err instanceof z.ZodError ||
        (err instanceof HttpError &&
          (err.statusCode === 400 || err.statusCode === 403 || err.statusCode === 429))
      ) {
        return handleRouteError(reply, err, 'تعذر تسجيل الدخول.');
      }
      if (err instanceof HttpError && err.statusCode === 401) {
        return reply.code(401).send({ error: err.message });
      }
      return reply.code(401).send({
        error: 'بيانات الدخول غير صحيحة.',
      });
    }
  });

  app.post('/api/auth/demo', { bodyLimit: AUTH_BODY_LIMIT }, async (request, reply) => {
    try {
      const body = DemoBodySchema.parse(request.body ?? {});
      const res = await deps.authUseCases.startDemoSession(body.existingDemoId);
      const token = signUserToken(
        res.snapshot.pharmacy.id,
        res.activeUser.id,
        res.sessionVersion,
        res.sessionMode,
        '7d'
      );
      return {
        token,
        snapshot: res.snapshot,
        activeUserId: res.activeUser.id,
        sessionMode: res.sessionMode,
      };
    } catch (err) {
      if (err instanceof HttpError) {
        return handleRouteError(reply, err, 'تعذر بدء الوضع التجريبي.');
      }
      return reply.code(500).send({
        error: 'تعذر بدء الوضع التجريبي حالياً.',
      });
    }
  });

  app.post('/api/auth/activate-invite', { bodyLimit: AUTH_BODY_LIMIT }, async (request, reply) => {
    try {
      const body = ActivateInviteBodySchema.parse(request.body);
      const res = await deps.authUseCases.activateInvite(body);
      const token = signUserToken(
        res.snapshot.pharmacy.id,
        res.activeUser.id,
        res.sessionVersion,
        res.sessionMode,
        '14d'
      );
      publishRevision(res.snapshot.pharmacy.id, res.snapshot.syncRevision);
      return {
        token,
        snapshot: res.snapshot,
        activeUserId: res.activeUser.id,
        sessionMode: res.sessionMode,
      };
    } catch (err) {
      return handleRouteError(reply, err, 'تعذر تفعيل رمز الدعوة');
    }
  });

  app.post(
    '/api/auth/switch-user',
    { bodyLimit: AUTH_BODY_LIMIT, preHandler: [authenticateTerminalForSwitch] },
    async (request, reply) => {
      try {
        const auth = getAuth(request);
        const body = SwitchUserBodySchema.parse(request.body);
        const res = await deps.authUseCases.switchTerminalUser({
          pharmacyId: auth.pharmacyId,
          targetUserId: body.userId,
          pinCode: body.pinCode,
        });
        const token = signUserToken(
          auth.pharmacyId,
          res.user.id,
          res.sessionVersion,
          'TERMINAL',
          '14d'
        );
        return {
          token,
          user: res.user,
          activeUserId: res.user.id,
          sessionMode: 'TERMINAL' as const,
        };
      } catch (err) {
        return handleRouteError(reply, err, 'تعذر تبديل المستخدم');
      }
    }
  );

  app.post(
    '/api/auth/me/credentials',
    { bodyLimit: AUTH_BODY_LIMIT, preHandler: [authenticate] },
    async (request, reply) => {
      try {
        const auth = getAuth(request);
        const body = UpdateOwnCredentialsSchema.parse(request.body);
        const res = await deps.authUseCases.updateOwnCredentials({
          pharmacyId: auth.pharmacyId,
          actorId: auth.user.id,
          currentPinOrPassword: body.currentPinOrPassword,
          newPinCode: body.newPinCode,
          newPassword: body.newPassword,
        });
        const token = signUserToken(
          auth.pharmacyId,
          res.user.id,
          res.sessionVersion,
          auth.sessionMode,
          '14d'
        );
        publishRevision(auth.pharmacyId, res.syncRevision);
        return {
          token,
          user: res.user,
          syncRevision: res.syncRevision,
        };
      } catch (err) {
        return handleRouteError(reply, err, 'تعذر تحديث بيانات الدخول');
      }
    }
  );

  // --- Team Management & Accountability (Server-Enforced RBAC) ---
  app.get('/api/team/members', { preHandler: [authenticate] }, async (request, reply) => {
    try {
      const auth = getAuth(request);
      const [members, pharmacy] = await Promise.all([
        deps.teamUseCases.listTeamMembers({
          pharmacyId: auth.pharmacyId,
          actor: auth.user,
        }),
        deps.pharmacyRepo.findPharmacyById(auth.pharmacyId),
      ]);
      return { members, primaryOwnerId: pharmacy?.ownerUserId ?? null };
    } catch (err) {
      return handleRouteError(reply, err, 'تعذر جلب قائمة الفريق');
    }
  });

  app.post('/api/team/members', { preHandler: [authenticate] }, async (request, reply) => {
    try {
      const auth = getAuth(request);
      const body = CreateTeamMemberSchema.parse(request.body);
      const res = await deps.teamUseCases.createMember({
        pharmacyId: auth.pharmacyId,
        actor: auth.user,
        name: body.name,
        username: body.username,
        phone: body.phone,
        role: body.role,
        permissionOverrides: body.permissionOverrides,
        initialPinCode: body.initialPinCode,
        generateInvite: body.generateInvite,
      });
      publishRevision(auth.pharmacyId, res.syncRevision);
      return reply.code(201).send(res);
    } catch (err) {
      return handleRouteError(reply, err, 'تعذر إضافة العضو');
    }
  });

  const handleUpdateTeamMember = async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const auth = getAuth(request);
      const params = request.params as { memberId: string };
      const body = UpdateTeamMemberSchema.parse(request.body);
      const res = await deps.teamUseCases.updateMember({
        pharmacyId: auth.pharmacyId,
        actor: auth.user,
        memberId: params.memberId,
        ...body,
      });
      publishRevision(auth.pharmacyId, res.syncRevision);
      return res;
    } catch (err) {
      return handleRouteError(reply, err, 'تعذر تعديل بيانات العضو');
    }
  };

  app.patch('/api/team/members/:memberId', { preHandler: [authenticate] }, handleUpdateTeamMember);
  app.post(
    '/api/team/members/:memberId/update',
    { preHandler: [authenticate] },
    handleUpdateTeamMember
  );

  app.post(
    '/api/team/members/:memberId/status',
    { preHandler: [authenticate] },
    async (request, reply) => {
      try {
        const auth = getAuth(request);
        const params = request.params as { memberId: string };
        const body = ChangeStatusSchema.parse(request.body);
        const res = await deps.teamUseCases.changeMemberStatus({
          pharmacyId: auth.pharmacyId,
          actor: auth.user,
          memberId: params.memberId,
          status: body.status,
        });
        publishRevision(auth.pharmacyId, res.syncRevision);
        return res;
      } catch (err) {
        return handleRouteError(reply, err, 'تعذر تغيير حالة العضو');
      }
    }
  );

  const handleDeleteTeamMember = async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      const auth = getAuth(request);
      const params = request.params as { memberId: string };
      const res = await deps.teamUseCases.deleteMember({
        pharmacyId: auth.pharmacyId,
        actor: auth.user,
        memberId: params.memberId,
      });
      publishRevision(auth.pharmacyId, res.syncRevision);
      return res;
    } catch (err) {
      return handleRouteError(reply, err, 'تعذر حذف العضو');
    }
  };

  app.delete('/api/team/members/:memberId', { preHandler: [authenticate] }, handleDeleteTeamMember);
  app.post(
    '/api/team/members/:memberId/delete',
    { preHandler: [authenticate] },
    handleDeleteTeamMember
  );

  app.get('/api/audit-logs', { preHandler: [authenticate] }, async (request, reply) => {
    try {
      const auth = getAuth(request);
      const q = (request.query ?? {}) as {
        userId?: string;
        action?: string;
        category?: string;
        from?: string;
        to?: string;
        limit?: string;
        offset?: string;
      };
      const rawCat = typeof q.category === 'string' ? q.category.trim().toUpperCase() : '';
      const category =
        rawCat === 'SALES' || rawCat === 'INVENTORY' || rawCat === 'TEAM' ? rawCat : 'ALL';
      const limitVal = q.limit !== undefined ? Number(q.limit) : undefined;
      const offsetVal = q.offset !== undefined ? Number(q.offset) : undefined;

      return await deps.teamUseCases.getAuditLogs({
        pharmacyId: auth.pharmacyId,
        actor: auth.user,
        userId: typeof q.userId === 'string' && q.userId.trim() ? q.userId.trim() : undefined,
        action: typeof q.action === 'string' && q.action.trim() ? q.action.trim() : undefined,
        category,
        from: typeof q.from === 'string' && q.from.trim() ? q.from.trim() : undefined,
        to: typeof q.to === 'string' && q.to.trim() ? q.to.trim() : undefined,
        limit: limitVal !== undefined && Number.isFinite(limitVal) ? limitVal : undefined,
        offset: offsetVal !== undefined && Number.isFinite(offsetVal) ? offsetVal : undefined,
      });
    } catch (err) {
      return handleRouteError(reply, err, 'تعذر جلب سجل النشاط');
    }
  });

  app.get(
    '/api/reports/team-accountability',
    { preHandler: [authenticate] },
    async (request, reply) => {
      try {
        const auth = getAuth(request);
        const q = (request.query ?? {}) as { from?: string; to?: string };
        return await deps.teamUseCases.getTeamAccountabilityReport({
          pharmacyId: auth.pharmacyId,
          actor: auth.user,
          fromDateIso: typeof q.from === 'string' && q.from.trim() ? q.from.trim() : undefined,
          toDateIso: typeof q.to === 'string' && q.to.trim() ? q.to.trim() : undefined,
        });
      } catch (err) {
        return handleRouteError(reply, err, 'تعذر جلب تقرير أداء الموظفين');
      }
    }
  );

  // --- Offline-First Two-Way Sync Engine ---
  app.post('/api/sync/push', { preHandler: [authenticate] }, async (request, reply) => {
    try {
      const auth = getAuth(request);
      const body = request.body as { operations?: unknown[]; deviceId?: string };
      const ops = Array.isArray(body?.operations) ? body.operations : [];
      if (ops.length > 500) {
        return reply.code(400).send({ error: 'تجاوز الحد الأقصى لدفعة المزامنة الواحدة (500 عملية).' });
      }
      const sourceDeviceId =
        typeof body?.deviceId === 'string' && body.deviceId.length <= 80 ? body.deviceId : undefined;

      const result = await deps.syncUseCases.pushOperations(auth.pharmacyId, ops, {
        requestingUser: auth.user,
        sessionMode: auth.sessionMode,
        isDemoPharmacy: auth.isDemoPharmacy,
      });

      if (result.appliedIds.length > 0) {
        publishRevision(auth.pharmacyId, result.syncRevision, sourceDeviceId);
      }

      return result;
    } catch (err) {
      return handleRouteError(reply, err, 'فشل في مزامنة العمليات');
    }
  });

  app.get('/api/sync/status', { preHandler: [authenticate] }, async (request, reply) => {
    try {
      const auth = getAuth(request);
      return await deps.syncUseCases.getSyncStatus(auth.pharmacyId);
    } catch {
      return reply.code(404).send({ error: 'تعذر التحقق من حالة المزامنة' });
    }
  });

  app.get('/api/sync/pull', { preHandler: [authenticate] }, async (request, reply) => {
    try {
      const auth = getAuth(request);
      const snapshot = await deps.syncUseCases.pullSnapshot(
        auth.pharmacyId,
        auth.user,
        auth.sessionMode
      );
      return { snapshot };
    } catch {
      return reply.code(404).send({
        error: 'فشل في جلب البيانات من السحابة',
      });
    }
  });

  /**
   * Authenticated Server-Sent Events (SSE) stream via Authorization: Bearer <jwt>.
   */
  app.get('/api/sync/events', { preHandler: [authenticate] }, async (request, reply) => {
    const auth = getAuth(request);
    const { pharmacyId } = auth;

    let initialStatus: { syncRevision: number; serverTimestamp: string };
    try {
      initialStatus = await deps.syncUseCases.getSyncStatus(pharmacyId);
    } catch {
      return reply.code(404).send({ error: 'الصيدلية غير موجودة' });
    }

    reply.hijack();

    const headers: Record<string, string> = {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
      'X-Content-Type-Options': 'nosniff',
    };

    const origin = request.headers.origin;
    if (origin && deps.allowedOrigins.includes(origin)) {
      headers['Access-Control-Allow-Origin'] = origin;
      headers['Access-Control-Allow-Credentials'] = 'true';
      headers.Vary = 'Origin';
    }

    reply.raw.writeHead(200, headers);
    reply.raw.flushHeaders();

    const writeEvent = (payload: unknown) => {
      if (reply.raw.writableEnded || reply.raw.destroyed) return;
      reply.raw.write(`event: sync\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    writeEvent({
      type: 'SYNC_INIT',
      pharmacyId,
      syncRevision: initialStatus.syncRevision,
      serverTimestamp: initialStatus.serverTimestamp,
    });

    const unsubscribe = deps.realtimeHub.subscribe(pharmacyId, (evt) => {
      writeEvent(evt);
    });

    const heartbeat = setInterval(() => {
      if (reply.raw.writableEnded || reply.raw.destroyed) return;
      reply.raw.write(`: ping ${Date.now()}\n\n`);
    }, SSE_HEARTBEAT_MS);

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      clearInterval(heartbeat);
      unsubscribe();
    };

    request.raw.on('close', cleanup);
    request.raw.on('error', cleanup);
    reply.raw.on('close', cleanup);
  });

  // --- Backup Restore (Owner-only) ---
  app.post('/api/backup/restore', { preHandler: [authenticate] }, async (request, reply) => {
    try {
      const auth = getAuth(request);
      if (auth.user.role !== 'OWNER' || !hasPermission(auth.user, 'BACKUP_RESTORE')) {
        return reply.code(403).send({ error: 'استعادة النسخة الاحتياطية متاحة لمالك الصيدلية فقط.' });
      }
      const body = request.body as { snapshot: any };
      if (!body?.snapshot || typeof body.snapshot !== 'object') {
        return reply.code(400).send({ error: 'ملف النسخة الاحتياطية غير صالح.' });
      }
      const snapshot = await deps.syncUseCases.restoreBackup(
        auth.pharmacyId,
        body.snapshot,
        auth.user
      );

      publishRevision(auth.pharmacyId, snapshot.syncRevision);

      return { snapshot };
    } catch (err) {
      return handleRouteError(reply, err, 'تعذر استعادة النسخة الاحتياطية');
    }
  });

  /**
   * Central Egyptian Medicine Catalog Endpoints (JWT-authenticated).
   */
  if (deps.catalogUseCases) {
    const catalog = deps.catalogUseCases;

    app.get('/api/catalog/search', { preHandler: [authenticate] }, async (request, reply) => {
      try {
        const queryObj = (request.query ?? {}) as { q?: string; limit?: string };
        const q = typeof queryObj.q === 'string' ? queryObj.q.slice(0, 160) : '';
        const limit = queryObj.limit ? Math.min(20, Math.max(1, Number(queryObj.limit) || 8)) : 8;
        return await catalog.searchCatalog({ query: q, limit });
      } catch {
        return reply.code(500).send({ error: 'تعذر البحث في الدليل الدوائي حالياً' });
      }
    });

    app.get('/api/catalog/barcode/:barcode', { preHandler: [authenticate] }, async (request, reply) => {
      try {
        const params = (request.params ?? {}) as { barcode?: string };
        const rawBc = typeof params.barcode === 'string' ? params.barcode.slice(0, 120) : '';
        return await catalog.lookupExactBarcode(rawBc);
      } catch {
        return reply.code(500).send({ error: 'تعذر البحث بالباركود حالياً' });
      }
    });

    app.get('/api/catalog/changes', { preHandler: [authenticate] }, async (request, reply) => {
      try {
        const queryObj = (request.query ?? {}) as {
          sinceVersion?: string;
          afterId?: string;
          limit?: string;
          prioritizeBarcoded?: string;
        };
        const sinceVersion = Math.max(0, Number(queryObj.sinceVersion ?? 0) || 0);
        const afterId = typeof queryObj.afterId === 'string' ? queryObj.afterId.slice(0, 80) : '';
        const limit = queryObj.limit ? Math.min(1000, Math.max(1, Number(queryObj.limit) || 500)) : 500;
        const prioritizeBarcoded = queryObj.prioritizeBarcoded !== 'false';
        return await catalog.getDeltaChanges({
          sinceVersion,
          afterId,
          limit,
          prioritizeBarcoded,
        });
      } catch {
        return reply.code(500).send({ error: 'تعذر مزامنة تحديثات الدليل الدوائي' });
      }
    });

    app.get('/api/catalog/status', { preHandler: [authenticate] }, async (_request, reply) => {
      try {
        return await catalog.getCatalogStatus();
      } catch {
        return reply.code(500).send({ error: 'تعذر جلب حالة الدليل الدوائي' });
      }
    });
  }
}
