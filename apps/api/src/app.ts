import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import type pg from 'pg';
import { AuthUseCases } from './application/use-cases/AuthUseCases.js';
import type { CatalogUseCases } from './application/use-cases/CatalogUseCases.js';
import { SyncUseCases } from './application/use-cases/SyncUseCases.js';
import { TeamUseCases } from './application/use-cases/TeamUseCases.js';
import { SyncRealtimeHub } from './infrastructure/realtime/SyncRealtimeHub.js';
import { PostgresPharmacyRepository } from './infrastructure/repositories/PostgresPharmacyRepository.js';
import { registerApiRoutes } from './presentation/routes/apiRoutes.js';

export async function buildApiApp(options: {
  pool: pg.Pool;
  jwtSecret: string;
  allowedOrigins: string[];
  catalogUseCases?: CatalogUseCases;
  logger?: boolean;
}): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ?? true,
    trustProxy: true,
    bodyLimit: 8 * 1024 * 1024, // 8MB max for backup restore; auth routes enforce 64KB
  });

  await app.register(cors, {
    origin: (origin, cb) => {
      if (!origin || options.allowedOrigins.includes(origin)) {
        cb(null, true);
        return;
      }
      cb(new Error('CORS origin not allowed'), false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
  });

  app.addHook('onSend', async (_request, reply, payload) => {
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Cache-Control', 'no-store');
    return payload;
  });

  if (!options.jwtSecret || options.jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must be set and at least 32 characters long.');
  }

  await app.register(jwt, {
    secret: options.jwtSecret,
  });

  const pharmacyRepo = new PostgresPharmacyRepository(options.pool);
  const authUseCases = new AuthUseCases(pharmacyRepo);
  const syncUseCases = new SyncUseCases(pharmacyRepo);
  const teamUseCases = new TeamUseCases(pharmacyRepo);
  const realtimeHub = new SyncRealtimeHub();

  registerApiRoutes(app, {
    pharmacyRepo,
    authUseCases,
    syncUseCases,
    teamUseCases,
    catalogUseCases: options.catalogUseCases,
    realtimeHub,
    allowedOrigins: options.allowedOrigins,
  });

  return app;
}
