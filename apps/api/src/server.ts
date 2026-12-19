import { createPgPool } from './infrastructure/db/pool.js';
import { runMigrations } from './infrastructure/db/migrations.js';
import { PostgresCentralCatalogRepository } from './infrastructure/repositories/PostgresCentralCatalogRepository.js';
import { MeilisearchCatalogIndex } from './infrastructure/search/MeilisearchCatalogIndex.js';
import { CatalogUseCases } from './application/use-cases/CatalogUseCases.js';
import { buildApiApp } from './app.js';

async function bootstrap() {
  const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? 'https://pharma-switch.iclever.online')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret || jwtSecret.length < 32) {
    throw new Error('JWT_SECRET must be set and at least 32 characters long.');
  }

  const pool = createPgPool();

  // Wait for PostgreSQL readiness & run idempotent schema + RBAC data migrations
  let retries = 15;
  while (retries > 0) {
    try {
      await runMigrations(pool);
      break;
    } catch (err) {
      retries -= 1;
      console.warn(`Waiting for PostgreSQL... (${retries} retries left)`);
      if (retries === 0) throw err;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }

  const catalogRepo = new PostgresCentralCatalogRepository(pool);
  const meiliIndex = new MeilisearchCatalogIndex();
  const catalogUseCases = new CatalogUseCases(catalogRepo, meiliIndex, console as any);

  const app = await buildApiApp({
    pool,
    jwtSecret,
    allowedOrigins,
    catalogUseCases,
    logger: true,
  });

  const port = Number(process.env.PORT ?? 4000);
  await app.listen({ port, host: '0.0.0.0' });
  app.log.info(`Pharma Clean Architecture API listening on 0.0.0.0:${port}`);

  // Seed authoritative central catalog & synchronize Meilisearch index asynchronously without blocking healthcheck
  void catalogUseCases.initializeCatalogAndIndex().then(() => {
    catalogUseCases.startScheduledSyncIfConfigured();
  });
}

bootstrap().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
