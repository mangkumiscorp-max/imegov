import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    const sqlHost = process.env.SQL_HOST || '';
    const isUnixSocket = sqlHost.startsWith('/');
    const sqlPort = process.env.SQL_PORT ? Number(process.env.SQL_PORT) : undefined;
    const useSsl =
      !isUnixSocket &&
      (process.env.SQL_SSL === 'true' || process.env.SQL_SSL === 'require');

    global._postgresPool = new Pool({
      host: sqlHost || undefined,
      ...(sqlPort && !Number.isNaN(sqlPort) ? { port: sqlPort } : {}),
      user: process.env.SQL_USER,
      password: process.env.SQL_PASSWORD,
      database: process.env.SQL_DB_NAME,
      ...(useSsl ? { ssl: { rejectUnauthorized: false } } : {}),
      max: isUnixSocket ? 10 : 5,
      connectionTimeoutMillis: 15000,
    });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();

export const db = drizzle(pool, { schema });
