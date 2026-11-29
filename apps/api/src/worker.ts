import { PgBoss } from 'pg-boss';
import { loadConfig } from './config.js';

/**
 * Background worker. Runs the same image as the API with a different entrypoint.
 * Job handlers (BGG imports, deadline reminders...) are registered here from Phase 1 on;
 * each one calls an application use case, never the database directly.
 */
const config = loadConfig();
const log = (msg: string, extra: object = {}) =>
  console.log(JSON.stringify({ level: 'info', time: Date.now(), msg, ...extra }));

const boss = new PgBoss({ connectionString: config.DATABASE_URL, schema: 'pgboss' });
boss.on('error', (err) =>
  console.error(
    JSON.stringify({ level: 'error', time: Date.now(), msg: 'pg-boss error', err: String(err) }),
  ),
);

await boss.start();
log('Worker started', { queues: [] });

let stopping = false;
async function shutdown(signal: string) {
  if (stopping) return;
  stopping = true;
  log('Worker stopping', { signal });
  await boss.stop({ graceful: true });
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
