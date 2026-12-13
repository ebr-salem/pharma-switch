import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AuthUseCases } from '../../application/use-cases/AuthUseCases.js';
import type { SyncUseCases } from '../../application/use-cases/SyncUseCases.js';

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

export function registerApiRoutes(
  app: FastifyInstance,
  deps: { authUseCases: AuthUseCases; syncUseCases: SyncUseCases }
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
      const body = request.body as { operations?: unknown[] };
      const ops = Array.isArray(body?.operations) ? body.operations : [];
      if (ops.length > 500) {
        return reply.code(400).send({ error: 'تجاوز الحد الأقصى لدفعة المزامنة الواحدة (500 عملية).' });
      }
      const result = await deps.syncUseCases.pushOperations(pharmacyId, ops);
      return result;
    } catch (err) {
      return reply.code(400).send({
        error: err instanceof Error ? err.message : 'فشل في مزامنة العمليات',
      });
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

  app.post('/api/backup/restore', { preHandler: [authenticate] }, async (request, reply) => {
    try {
      const { pharmacyId } = request.user as { pharmacyId: string };
      const body = request.body as { snapshot: any };
      if (!body?.snapshot || typeof body.snapshot !== 'object') {
        return reply.code(400).send({ error: 'ملف النسخة الاحتياطية غير صالح.' });
      }
      const snapshot = await deps.syncUseCases.restoreBackup(pharmacyId, body.snapshot);
      return { snapshot };
    } catch {
      return reply.code(400).send({
        error: 'تعذر استعادة النسخة الاحتياطية',
      });
    }
  });
}
