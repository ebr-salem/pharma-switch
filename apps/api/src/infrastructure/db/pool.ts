import pg from 'pg';

const { Pool } = pg;

export function createPgPool(): pg.Pool {
  const connectionString =
    process.env.DATABASE_URL ??
    `postgresql://${process.env.POSTGRES_USER ?? 'pharma_user'}:${process.env.POSTGRES_PASSWORD ?? 'pharma_secure_pwd_2026'}@${process.env.POSTGRES_HOST ?? 'db'}:${process.env.POSTGRES_PORT ?? '5432'}/${process.env.POSTGRES_DB ?? 'pharma_db'}`;

  return new Pool({
    connectionString,
    max: 15,
    idleTimeoutMillis: 30000,
  });
}
