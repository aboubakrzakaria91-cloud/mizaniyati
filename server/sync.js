// Sync: a device sends the rows it changed and receives every row changed since its last sync, in one round trip.
// - Rows: one per transaction ('txn'), per profile setting ('pf') and per message waiting for review ('inbox').
// - The newest edit of a row wins (by the time it was made on the phone, never later than now).
// - Every accepted change gets the next revision under one lock, so "everything after revision N" never skips one.
// - Deletions stay as tombstones so every device learns about them.
// - A device that has never synced and still has data of its own is refused (409) when the server already has
//   data: it downloads first, and the app keeps its own copy aside.
import { HttpError, json, readJson } from './http.js';
import { tx, lockWrites } from './db.js';
import { requireDevice } from './auth.js';

export const PROTOCOL = 1; // raised when an old app version must not push any more
const KINDS = new Set(['txn', 'pf', 'inbox']);
const MAX_ROW = 64 * 1024;
const MAX_CHANGES = 500;
const PAGE = 2000;

const ROW_SQL = "SELECT kind, id, data, deleted, (extract(epoch FROM mtime) * 1000)::float8 AS mtime, rev FROM item";
const out = (r) => ({ kind: r.kind, id: r.id, data: r.deleted ? null : r.data, deleted: r.deleted, mtime: Math.round(Number(r.mtime)), rev: Number(r.rev) });

export async function sync(req, db, ctx) {
  await requireDevice(db, req, ctx);
  const b = await readJson(req, 4.4e6);
  if ((Number(b.v) || 0) < PROTOCOL) throw new HttpError(426, 'old_app', 'حدّث التطبيق أولاً (اسحب الصفحة للأسفل أو أعد فتحه)');
  const since = Math.max(0, Math.floor(Number(b.since) || 0));
  const now = Date.now();

  const byKey = new Map();
  for (const c of Array.isArray(b.changes) ? b.changes : []) {
    if (!c || !KINDS.has(c.kind) || typeof c.id !== 'string' || !c.id || c.id.length > 120) throw new HttpError(400, 'bad_row', 'بيانات غير صالحة');
    const deleted = c.deleted === true;
    if (!deleted && (c.data === undefined || c.data === null)) throw new HttpError(400, 'bad_row', 'بيانات غير صالحة');
    const data = deleted ? null : JSON.stringify(c.data);
    if (data && data.length > MAX_ROW) throw new HttpError(413, 'row_too_large', 'عنصر أكبر من المسموح');
    const mtime = Math.min(Number(c.mtime) > 0 ? Number(c.mtime) : now, now); // a phone clock ahead of time cannot win forever
    byKey.set(c.kind + '\u0000' + c.id, { kind: c.kind, id: c.id, data, deleted, mtime });
  }
  if (byKey.size > MAX_CHANGES) throw new HttpError(413, 'too_many', 'تغييرات كثيرة في طلب واحد');
  const list = [...byKey.values()];
  const kinds = list.map((c) => c.kind), ids = list.map((c) => c.id);

  const res = await tx(db, async () => {
    await lockWrites(db);
    if (b.fresh && list.length && (await db.query('SELECT 1 FROM item LIMIT 1')).length) {
      throw new HttpError(409, 'server_has_data', 'على الخادم بيانات — نزّلها أولاً');
    }
    if (list.length) {
      await db.query(
        `INSERT INTO item (kind, id, data, deleted, mtime, rev)
         SELECT k, i, d::jsonb, del, to_timestamp(m / 1000.0), nextval('rev_seq')
         FROM unnest($1::text[], $2::text[], $3::text[], $4::boolean[], $5::float8[]) AS c(k, i, d, del, m)
         ON CONFLICT (kind, id) DO UPDATE SET data = EXCLUDED.data, deleted = EXCLUDED.deleted, mtime = EXCLUDED.mtime, rev = EXCLUDED.rev
         WHERE item.mtime <= EXCLUDED.mtime`,
        [kinds, ids, list.map((c) => c.data), list.map((c) => c.deleted), list.map((c) => c.mtime)],
      );
    }
    const rows = await db.query(ROW_SQL + ' WHERE rev > $1 ORDER BY rev LIMIT $2', [since, PAGE]);
    // What the server now holds for every row this device sent: its own change, or a newer one from elsewhere.
    const mine = list.length ? await db.query(ROW_SQL + ' WHERE (kind, id) IN (SELECT * FROM unnest($1::text[], $2::text[]))', [kinds, ids]) : [];
    const [user] = await db.query('SELECT pin_changed_at FROM app_user WHERE id = 1');
    return { rows, mine, pinChangedAt: user ? new Date(user.pin_changed_at).toISOString() : null };
  });

  const more = res.rows.length === PAGE;
  const cursor = res.rows.length ? Number(res.rows[res.rows.length - 1].rev) : since;
  // pinChangedAt: a phone whose copy of the PIN is older asks the server when the PIN typed does not match it.
  return json(200, { cursor, more, rows: res.rows.map(out), mine: res.mine.map(out), serverTime: now, pinChangedAt: res.pinChangedAt });
}
