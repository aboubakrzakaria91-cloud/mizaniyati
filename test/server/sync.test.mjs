// Sync on the server: push and pull in one round trip, newest edit wins, tombstones, the download-first rule.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { freshServer, device } from './api.mjs';
import { codeHash } from '../../server/crypto.js';

const SETUP = 'TEST-SETU-PCOD-E234-5678';
process.env.SETUP_CODE_HASH = codeHash(SETUP);

let pg;
beforeEach(async () => { pg = await freshServer(); });

async function twoPhones() {
  const a = device('آيفون');
  await a.call('POST', 'auth/setup', { code: SETUP, pin: '2468' });
  const { code } = (await a.call('POST', 'admin/join-code', { pin: '2468' })).data;
  const b = device('أندرويد');
  await b.call('POST', 'auth/join', { code, pin: '2468' });
  return { a, b };
}
const sync = (dev, body) => dev.call('POST', 'sync', { v: 1, since: 0, changes: [], ...body });
const txn = (id, amount, extra) => ({ kind: 'txn', id, data: { id, type: 'expense', amount, date: '2026-11-10T10:00', ...extra }, mtime: Date.now() - 1000 });

test('sync: what one phone pushes, the other pulls', async () => {
  const { a, b } = await twoPhones();
  const r1 = await sync(a, { changes: [txn('t1', 50), { kind: 'pf', id: 'planIncome', data: 12000, mtime: Date.now() - 1000 }] });
  assert.equal(r1.status, 200, JSON.stringify(r1.data));
  assert.equal(r1.data.mine.length, 2);
  const r2 = await sync(b, { since: 0 });
  assert.deepEqual(r2.data.rows.map((r) => r.kind + ':' + r.id).sort(), ['pf:planIncome', 'txn:t1']);
  assert.equal(r2.data.rows.find((r) => r.id === 't1').data.amount, 50);
  // Nothing new since its cursor.
  const r3 = await sync(b, { since: r2.data.cursor });
  assert.equal(r3.data.rows.length, 0);
  assert.equal(r3.data.cursor, r2.data.cursor);
});

test('sync: the newest edit of a row wins, whichever phone syncs last', async () => {
  const { a, b } = await twoPhones();
  const t0 = Date.now() - 60000;
  await sync(a, { changes: [{ ...txn('t1', 50), mtime: t0 }] });
  // b edited later (t0 + 20s) but syncs first; a's older offline edit (t0 + 10s) arrives after and loses.
  await sync(b, { changes: [{ ...txn('t1', 70), mtime: t0 + 20000 }] });
  const late = await sync(a, { changes: [{ ...txn('t1', 60), mtime: t0 + 10000 }] });
  assert.equal(late.data.mine[0].data.amount, 70, 'the server tells a about the newer edit');
  const pulled = await sync(device('x'), {}); // not signed in
  assert.equal(pulled.status, 401);
  const rows = (await pg.query("SELECT data FROM item WHERE id = 't1'")).rows;
  assert.equal(rows[0].data.amount, 70);
});

test('sync: a deletion reaches the other phone as a tombstone', async () => {
  const { a, b } = await twoPhones();
  await sync(a, { changes: [txn('t1', 50)] });
  const first = await sync(b, {});
  await sync(a, { changes: [{ kind: 'txn', id: 't1', deleted: true, mtime: Date.now() }] });
  const next = await sync(b, { since: first.data.cursor });
  assert.deepEqual(next.data.rows.map((r) => [r.id, r.deleted, r.data]), [['t1', true, null]]);
});

test('sync: a phone clock in the future cannot win forever', async () => {
  const { a, b } = await twoPhones();
  await sync(a, { changes: [{ ...txn('t1', 50), mtime: Date.now() + 365 * 86400000 }] });
  await new Promise((r) => setTimeout(r, 5));
  const r = await sync(b, { changes: [{ ...txn('t1', 99), mtime: Date.now() }] });
  assert.equal(r.data.mine[0].data.amount, 99);
});

test('sync: a never-synced phone with its own data must download first', async () => {
  const { a, b } = await twoPhones();
  await sync(a, { changes: [txn('t1', 50)] });
  const r = await sync(b, { fresh: true, changes: [txn('mine', 5)] });
  assert.equal(r.status, 409);
  assert.equal((await pg.query("SELECT count(*)::int AS n FROM item WHERE id = 'mine'")).rows[0].n, 0);
  // With an empty server, the first phone's data goes up.
  await pg.query('DELETE FROM item');
  assert.equal((await sync(b, { fresh: true, changes: [txn('mine', 5)] })).status, 200);
});

test('sync: bad rows, old app versions and oversized requests are refused', async () => {
  const { a } = await twoPhones();
  assert.equal((await sync(a, { changes: [{ kind: 'user', id: 'x', data: {} }] })).status, 400);
  assert.equal((await sync(a, { changes: [{ kind: 'txn', id: '', data: {} }] })).status, 400);
  assert.equal((await sync(a, { changes: [{ kind: 'txn', id: 'x' }] })).status, 400);
  assert.equal((await sync(a, { v: 0 })).status, 426);
  assert.equal((await sync(a, { changes: [txn('big', 1, { note: 'x'.repeat(70000) })] })).status, 413);
  const many = Array.from({ length: 501 }, (_, i) => txn('t' + i, 1));
  assert.equal((await sync(a, { changes: many })).status, 413);
});

test('sync: a long history comes down in pages', async () => {
  const { a, b } = await twoPhones();
  for (let k = 0; k < 5; k++) await sync(a, { changes: Array.from({ length: 500 }, (_, i) => txn('t' + k + '-' + i, 1)) });
  let since = 0, pages = 0, got = 0;
  for (;;) {
    const r = await sync(b, { since });
    pages++; got += r.data.rows.length; since = r.data.cursor;
    if (!r.data.more) break;
  }
  assert.equal(got, 2500);
  assert.equal(pages, 2);
});

test('sync: revisions only go up, so a cursor never skips a change', async () => {
  const { a, b } = await twoPhones();
  const seen = new Set();
  let since = 0;
  for (let k = 0; k < 6; k++) {
    await Promise.all([sync(a, { changes: [txn('a' + k, k)] }), sync(b, { changes: [txn('b' + k, k)] })]);
    const r = await sync(device('reader'), {});
    assert.equal(r.status, 401);
    const pull = await sync(a, { since });
    for (const row of pull.data.rows) seen.add(row.id);
    since = pull.data.cursor;
  }
  assert.equal(seen.size, 12);
});
