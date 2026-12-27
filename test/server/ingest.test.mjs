// Bank SMS from the iPhone shortcut: added, ignored, kept once, or held for review.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { freshServer, device } from './api.mjs';
import { codeHash } from '../../server/crypto.js';
import { riyadhNow } from '../../server/ingest.js';

const SETUP = 'TEST-SETU-PCOD-E234-5678';
process.env.SETUP_CODE_HASH = codeHash(SETUP);

let pg, phone, token;
beforeEach(async () => {
  pg = await freshServer();
  phone = device('آيفون');
  await phone.call('POST', 'auth/setup', { code: SETUP, pin: '2468' });
  token = (await phone.call('POST', 'admin/link', { pin: '2468' })).data.token;
});

const shortcut = device('Shortcuts'); // no cookie, no Origin: like the iPhone automation
const send = (body, headers) => shortcut.call('POST', 'ingest', body, { origin: null, headers });
const PURCHASE = 'شراء عبر نقاط البيع\nبطاقة:5678 ;فيزا-ابل باي\nلدى:DUNKIN 10\nمبلغ:27 SAR\nرصيد:9876.54 SAR\n؜15/11/26 08:51';

test('ingest: a purchase is added and the shortcut gets a one-line summary', async () => {
  const r = await send({ key: token, text: PURCHASE, sender: 'AlRajhiBank' });
  assert.equal(r.status, 200);
  assert.equal(r.data, 'تمت إضافة مصروف 27 ر.س — DUNKIN 10');
  const rows = (await pg.query("SELECT data FROM item WHERE kind = 'txn'")).rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].data.amount, 27);
  assert.equal(rows[0].data.via, 'iphone');
  assert.equal(rows[0].data.bank, 'الراجحي');
  // The phone receives it on its next sync.
  const s = await phone.call('POST', 'sync', { v: 1, since: 0, changes: [] });
  assert.equal(s.data.rows.filter((x) => x.kind === 'txn').length, 1);
});

test('ingest: the token can also travel in the Authorization header', async () => {
  const r = await send({ text: PURCHASE, sender: 'AlRajhiBank' }, { authorization: 'Bearer ' + token });
  assert.equal(r.status, 200);
});

test('ingest: run by hand, with no message, it says the link works and adds nothing', async () => {
  for (const body of [{ key: token, text: '', sender: '' }, { key: token }]) {
    const r = await send(body);
    assert.equal(r.status, 200);
    assert.match(r.data, /^الرابط يعمل ✓/);
  }
  assert.equal((await pg.query('SELECT count(*)::int AS n FROM item')).rows[0].n, 0);
});

test('ingest: the same message twice (two automations) is kept once', async () => {
  const [r1, r2] = await Promise.all([send({ key: token, text: PURCHASE, sender: 'AlRajhiBank' }), send({ key: token, text: PURCHASE, sender: 'AlRajhiBank' })]);
  assert.deepEqual([r1.status, r2.status].sort(), [200, 204]);
  assert.equal((await pg.query("SELECT count(*)::int AS n FROM item WHERE kind = 'txn'")).rows[0].n, 1);
});

test('ingest: OTPs, promos and people\'s texts add nothing, and their text is not kept', async () => {
  assert.equal((await send({ key: token, text: 'رمز التحقق 482913 لا تشاركه', sender: 'AlRajhiBank' })).status, 204);
  assert.equal((await send({ key: token, text: 'احصل على خصم 20% على مشترياتك', sender: 'AlRajhiBank' })).status, 204);
  assert.equal((await send({ key: token, text: 'حولت لك 500 ريال', sender: '+966501234567' })).status, 204);
  assert.equal((await pg.query('SELECT count(*)::int AS n FROM item')).rows[0].n, 0);
  const log = (await pg.query('SELECT fp, result FROM ingest_log ORDER BY at')).rows;
  assert.deepEqual(log.map((r) => r.result), ['ignored:otp', 'ignored:promo', 'ignored:person']);
  assert.ok(log.every((r) => /^h[0-9a-z]+$/.test(r.fp)), 'only fingerprints');
});

test('ingest: an unsure message waits for review and counts nowhere', async () => {
  const r = await send({ key: token, text: 'Online Purchase of USD 15.99 at NETFLIX.COM with card ending 4521 on 28/11/26 03:10', sender: 'SNB-AlAhli' });
  assert.equal(r.status, 200);
  assert.equal(r.data, 'للمراجعة في ميزانيتي: 15.99 USD — NETFLIX.COM');
  const rows = (await pg.query('SELECT kind, data FROM item')).rows;
  assert.deepEqual(rows.map((x) => x.kind), ['inbox']);
  assert.equal(rows[0].data.parsed.currency, 'USD');
});

test('ingest: his own rules apply (the employer transfer is salary, counted for next month)', async () => {
  await phone.call('POST', 'sync', { v: 1, changes: [{ kind: 'pf', id: 'rules', data: { 'شركة الامثلة للتجارة': 'salary' }, mtime: Date.now() - 1000 }] });
  const sms = 'حوالة واردة: محلية\nعبر:STAR\nمبلغ:SAR 9999.00\nالى:1111\nمن:شركة الامثلة للتجارة\nمن:3333\nفي:26-11-27 14:05';
  const r = await send({ key: token, text: sms, sender: 'AlRajhiBank' });
  assert.equal(r.status, 200);
  const t = (await pg.query("SELECT data FROM item WHERE kind = 'txn'")).rows[0].data;
  assert.equal(t.cat, 'salary');
  assert.equal(t.bm, '2026-12');
});

test('ingest: a wrong or revoked token is refused, and bursts are limited', async () => {
  assert.equal((await send({ key: 'nope', text: PURCHASE })).status, 401);
  assert.equal((await send({ text: PURCHASE })).status, 401);
  await phone.call('POST', 'admin/link/revoke', { pin: '2468' });
  assert.equal((await send({ key: token, text: PURCHASE })).status, 401);
  const fresh = (await phone.call('POST', 'admin/link', { pin: '2468' })).data.token;
  await pg.query("INSERT INTO attempt (key) SELECT 'ingest:' || id FROM secret, generate_series(1, 120) WHERE kind = 'link' AND revoked_at IS NULL");
  assert.equal((await send({ key: fresh, text: PURCHASE })).status, 429);
});

test('ingest: link status shows when the shortcut last delivered', async () => {
  await send({ key: token, text: PURCHASE, sender: 'AlRajhiBank' });
  const s = (await phone.call('GET', 'admin/link')).data;
  assert.equal(s.linked, true);
  assert.equal(s.uses, 1);
  assert.ok(s.lastAddedAt);
});

test('ingest: «now» is Riyadh time on any server clock', () => {
  const d = riyadhNow(Date.UTC(2026, 10, 30, 21, 30)); // 21:30 UTC = 00:30 the next day in Riyadh
  assert.equal(d.getDate(), 1);
  assert.equal(d.getMonth(), 11);
  assert.equal(d.getHours(), 0);
  assert.equal(d.getMinutes(), 30);
});
