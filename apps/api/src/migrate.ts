import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDatabase } from './infrastructure/db/client.js';

/**
 * Applies pending SQL migrations from apps/api/drizzle, then exits.
 * Runs as a one-shot service before the API and worker start (see deploy/docker-compose.yml).
 */
const url = process.env.DATABASE_URL;
if (!url) throw new Error('DATABASE_URL is required.');

const migrationsFolder = fileURLToPath(new URL('../drizzle', import.meta.url));
const { db, pool } = createDatabase(url);
try {
  await migrate(db, { migrationsFolder });
  console.log(JSON.stringify({ level: 'info', msg: 'Migrations applied', migrationsFolder }));
} finally {
  await pool.end();
}
