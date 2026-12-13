import Fastify from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import { createPgPool } from './infrastructure/db/pool.js';
import { runMigrations } from './infrastructure/db/migrations.js';
import { PostgresPharmacyRepository } from './infrastructure/repositories/PostgresPharmacyRepository.js';
import { SyncRealtimeHub } from './infrastructure/realtime/SyncRealtimeHub.js';
import { AuthUseCases } from './application/use-cases/AuthUseCases.js';
import { SyncUseCases } from './application/use-cases/SyncUseCases.js';
import { registerApiRoutes } from './presentation/routes/apiRoutes.js';

async function bootstrap() {
  const app = Fastify({
    logger: true,
    trustProxy: true,
    bodyLimit: 8 * 1024 * 1024, // 8MB max for backup restore; auth routes enforce 64KB
  });

  const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? 'https://pharma-switch.iclever.online')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  await app.register(cors, {
    origin: (origin, cb) => {
      // Allow same-origin server-to-server / curl (no Origin header) or explicitly whitelisted origins
      if (!origin || allowedOrigins.includes(origin)) {
        cb(null, true);
        return;
      }
      cb(new Error('CORS origin not allowed'), false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'OPTIONS'],
  });

  // Ensure API responses are never cached by intermediate proxies
  app.addHook('onSend', async (_request, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Cache-Control', 'no-store');
    return payload;
  });

  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret || jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must be set and at least 32 characters long.');
  }

  await app.register(jwt, {
    secret: jwtSecret,
  });

  const pool = createPgPool();

  // Wait for PostgreSQL readiness & run idempotent migrations
  let retries = 15;
  while (retries > 0) {
    try {
      await runMigrations(pool);
      app.log.info('PostgreSQL migrations verified successfully.');
      break;
    } catch (err) {
      retries -= 1;
      app.log.warn(`Waiting for PostgreSQL... (${retries} retries left)`);
      if (retries === 0) throw err;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }

  // Dependency Injection (Clean Architecture Composition Root)
  const pharmacyRepo = new PostgresPharmacyRepository(pool);
  const authUseCases = new AuthUseCases(pharmacyRepo);
  const syncUseCases = new SyncUseCases(pharmacyRepo);
  const realtimeHub = new SyncRealtimeHub();

  registerApiRoutes(app, { authUseCases, syncUseCases, realtimeHub, allowedOrigins });

  const port = Number(process.env.PORT ?? 4000);
  await app.listen({ port, host: '0.0.0.0' });
  app.log.info(`Pharma Clean Architecture API listening on 0.0.0.0:${port}`);
}

bootstrap().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
