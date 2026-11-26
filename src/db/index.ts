import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import { migrate as migratePg } from 'drizzle-orm/node-postgres/migrator';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { Pool } from 'pg';
import { PGlite } from '@electric-sql/pglite';
import * as schema from './schema.js';
import type { Config } from '../config.js';

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
export type DbHandle = { db: Db; close: () => Promise<void>; migrate: () => Promise<void> };

const migrationsFolder = new URL('../../drizzle', import.meta.url).pathname;

export async function createDb(cfg: Pick<Config, 'DATABASE_URL' | 'PGLITE_DIR'>): Promise<DbHandle> {
  if (cfg.DATABASE_URL) {
    const pool = new Pool({ connectionString: cfg.DATABASE_URL, max: 10 });
    const db = drizzlePg(pool, { schema });
    return {
      db: db as unknown as Db,
      close: () => pool.end(),
      migrate: () => migratePg(db, { migrationsFolder }),
    };
  }
  const client = new PGlite(cfg.PGLITE_DIR);
  const db = drizzlePglite(client, { schema });
  return {
    db: db as unknown as Db,
    close: () => client.close(),
    migrate: () => migratePglite(db, { migrationsFolder }),
  };
}
