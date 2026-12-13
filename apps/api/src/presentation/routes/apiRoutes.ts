import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AuthUseCases } from '../../application/use-cases/AuthUseCases.js';
import type { SyncUseCases } from '../../application/use-cases/SyncUseCases.js';
import type { SyncRealtimeHub } from '../../infrastructure/realtime/SyncRealtimeHub.js';

const RegisterBodySchema = z.object({
  pharmacyName: z.string().trim().min(2).max(120),
  ownerName: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(6).max(25),
  address: z.string().trim().max(200).optional(),
  password: z.string().min(6, 'كلمة المرور يجب ألا تقل عن 6 أحرف أو أرقام').max(128),
  preloadEgyptianCatalog: z.boolean().default(true),
});

const LoginBodySchema = z.object({
  phone: z.string().trim().min(3).max(40),
  password: z.string().min(4).max(128),
});

const DemoBodySchema = z.object({
  existingDemoId: z.string().max(64).optional(),
});

const AUTH_BODY_LIMIT = 64 * 1024; // 64KB strict cap on auth endpoints
const SSE_HEARTBEAT_MS = 20_000;

export function registerApiRoutes(
  app: FastifyInstance,
  deps: {
    authUseCases: AuthUseCases;
    syncUseCases: SyncUseCases;
    realtimeHub: SyncRealtimeHub;
    allowedOrigins: string[];
  }
) {
  const authenticate = async (request: FastifyRequest, reply: FastifyReply) => {
    try {
      await request.jwtVerify();
    } catch {
      return reply.code(401).send({ error: 'جلسة الدخول غير صالحة أو منتهية.' });
    }
  };

  app.get('/api/health', async () => ({
    status: 'ok',
    timestamp: new Date().toISOString(),
  }));

  app.post('/api/auth/register', { bodyLimit: AUTH_BODY_LIMIT }, async (request, reply) => {
    try {
      const body = RegisterBodySchema.parse(request.body);
      const snapshot = await deps.authUseCases.registerPharmacy(body);
      const token = app.jwt.sign({ pharmacyId: snapshot.pharmacy.id }, { expiresIn: '14d' });
      return { token, snapshot };
    } catch (err) {
      if (err instanceof z.ZodError) {
        return reply.code(400).send({ error: err.issues[0]?.message ?? 'بيانات غير صالحة' });
      }
      return reply.code(400).send({
        error: err instanceof Error ? err.message : 'تعذر إنشاء الحساب',
      });
    }
  });

  app.post('/api/auth/login', { bodyLimit: AUTH_BODY_LIMIT }, async (request, reply) => {
    try {
      const body = LoginBodySchema.parse(request.body);
      const snapshot = await deps.authUseCases.loginPharmacy(body);
      const token = app.jwt.sign({ pharmacyId: snapshot.pharmacy.id }, { expiresIn: '14d' });
      return { token, snapshot };
    } catch {
      return reply.code(401).send({
        error: 'رقم الهاتف أو كلمة المرور غير صحيحة.',
      });
    }
  });

  app.post('/api/auth/demo', { bodyLimit: AUTH_BODY_LIMIT }, async (request, reply) => {
    try {
      const body = DemoBodySchema.parse(request.body ?? {});
      const snapshot = await deps.authUseCases.startDemoSession(body.existingDemoId);
      const token = app.jwt.sign({ pharmacyId: snapshot.pharmacy.id }, { expiresIn: '7d' });
      return { token, snapshot };
    } catch {
      return reply.code(500).send({
        error: 'تعذر بدء الوضع التجريبي حالياً.',
      });
    }
  });

  app.post('/api/sync/push', { preHandler: [authenticate] }, async (request, reply) => {
    try {
      const { pharmacyId } = request.user as { pharmacyId: string };
      const body = request.body as { operations?: unknown[]; deviceId?: string };
      const ops = Array.isArray(body?.operations) ? body.operations : [];
      if (ops.length > 500) {
        return reply.code(400).send({ error: 'تجاوز الحد الأقصى لدفعة المزامنة الواحدة (500 عملية).' });
      }
      const sourceDeviceId =
        typeof body?.deviceId === 'string' && body.deviceId.length <= 80 ? body.deviceId : undefined;

      const result = await deps.syncUseCases.pushOperations(pharmacyId, ops);

      // Notify all other open devices of this pharmacy immediately when new operations were applied
      if (result.appliedIds.length > 0) {
        deps.realtimeHub.publish({
          type: 'SYNC_UPDATED',
          pharmacyId,
          syncRevision: result.syncRevision,
          serverTimestamp: result.serverTimestamp,
          sourceDeviceId,
        });
      }

      return result;
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : 'فشل في مزامنة العمليات',
      });
    }
  });

  app.get('/api/sync/status', { preHandler: [authenticate] }, async (request, reply) => {
    try {
      const { pharmacyId } = request.user as { pharmacyId: string };
      return await deps.syncUseCases.getSyncStatus(pharmacyId);
    } catch {
      return reply.code(404).send({ error: 'تعذر التحقق من حالة المزامنة' });
    }
  });

  app.get('/api/sync/pull', { preHandler: [authenticate] }, async (request, reply) => {
    try {
      const { pharmacyId } = request.user as { pharmacyId: string };
      const snapshot = await deps.syncUseCases.pullSnapshot(pharmacyId);
      return { snapshot };
    } catch {
      return reply.code(404).send({
        error: 'فشل في جلب البيانات من السحابة',
      });
    }
  });

  /**
   * Authenticated Server-Sent Events (SSE) stream via Authorization: Bearer <jwt>.
   * Delivers instant (< 200ms) sync notifications across all open devices for the same pharmacy
   * without exposing JWT tokens in URL query strings.
   */
  app.get('/api/sync/events', { preHandler: [authenticate] }, async (request, reply) => {
    const { pharmacyId } = request.user as { pharmacyId: string };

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

    // Immediately inform the connecting client of the current cloud syncRevision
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

  app.post('/api/backup/restore', { preHandler: [authenticate] }, async (request, reply) => {
    try {
      const { pharmacyId } = request.user as { pharmacyId: string };
      const body = request.body as { snapshot: any };
      if (!body?.snapshot || typeof body.snapshot !== 'object') {
        return reply.code(400).send({ error: 'ملف النسخة الاحتياطية غير صالح.' });
      }
      const snapshot = await deps.syncUseCases.restoreBackup(pharmacyId, body.snapshot);

      deps.realtimeHub.publish({
        type: 'SYNC_UPDATED',
        pharmacyId,
        syncRevision: snapshot.syncRevision,
        serverTimestamp: snapshot.serverTimestamp,
      });

      return { snapshot };
    } catch {
      return reply.code(400).send({
        error: 'تعذر استعادة النسخة الاحتياطية',
      });
    }
  });
}
