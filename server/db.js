// The database. Production: Neon Postgres (Frankfurt), one connection per request so transactions are real.
// Tests and local development: PGlite, the same Postgres running inside Node.
// A connection is { query(text, params) → rows, close() }.
import { HttpError } from './http.js';
import { MIGRATIONS } from './migrations.js';

let open = null; // () => Promise<connection>; set by useDatabase() for tests and the dev server

export function useDatabase(opener) {
  open = opener;
  migrated = null;
}

async function openNeon() {
  const url = process.env.DATABASE_URL || process.env.POSTGRES_URL;
  if (!url) throw new HttpError(503, 'no_database', 'الخادم غير مربوط بقاعدة بيانات بعد');
  if (typeof WebSocket === 'undefined') throw new Error('Node 22 or newer is needed (WebSocket)');
  const { Client } = await import('@neondatabase/serverless');
  const client = new Client({ connectionString: url });
  await client.connect();
  return { query: async (t, p) => (await client.query(t, p)).rows, close: () => client.end() };
}

// PGlite has one connection: requests take turns, like separate connections waiting on each other's locks.
export function pgliteOpener(pg) {
  let queue = Promise.resolve();
  return () => {
    let release;
    const turn = new Promise((r) => (release = r));
    const ready = queue.then(() => ({ query: async (t, p) => (await pg.query(t, p)).rows, close: async () => release() }));
    queue = queue.then(() => turn);
    return ready;
  };
}

export async function tx(db, fn) {
  await db.query('BEGIN');
  try {
    const out = await fn();
    await db.query('COMMIT');
    return out;
  } catch (e) {
    await db.query('ROLLBACK').catch(() => {});
    throw e;
  }
}

// Every write takes the same lock, so revisions are handed out and committed in order (a device that has seen
// revision N has seen everything before it) and two copies of one SMS cannot both get in.
export const lockWrites = (db) => db.query('SELECT pg_advisory_xact_lock(4242)');

let migrated = null;
async function migrate(db) {
  await db.query('CREATE TABLE IF NOT EXISTS schema_migration (id int PRIMARY KEY, at timestamptz NOT NULL DEFAULT now())');
  const done = new Set((await db.query('SELECT id FROM schema_migration')).map((r) => r.id));
  for (const m of MIGRATIONS) {
    if (done.has(m.id)) continue;
    await tx(db, async () => {
      await db.query('SELECT pg_advisory_xact_lock(4243)');
      if ((await db.query('SELECT 1 FROM schema_migration WHERE id = $1', [m.id])).length) return;
      for (const statement of m.sql) await db.query(statement);
      await db.query('INSERT INTO schema_migration (id) VALUES ($1)', [m.id]);
    });
  }
}

export async function withDb(fn) {
  const db = await (open || openNeon)();
  try {
    if (!migrated) migrated = migrate(db).catch((e) => { migrated = null; throw e; });
    await migrated;
    return await fn(db);
  } finally {
    await db.close();
  }
}
