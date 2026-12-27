// End to end: two phones running the real app against the real server code. Setting up, joining, syncing both
// ways, edits made offline on both phones, a conflict, and the PIN lock.
import { test, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { freshServer } from '../server/api.mjs';
import { codeHash } from '../../server/crypto.js';
import { openPhone, closeAll } from './phones.mjs';

const SETUP = 'TEST-SETU-PCOD-E234-5678';
process.env.SETUP_CODE_HASH = codeHash(SETUP);
const PIN = '2468';

let pg;
beforeEach(async () => { pg = await freshServer(); });
afterEach(async () => { closeAll(); await pg.close(); });

async function setUpPhone(name) {
  const p = await openPhone(name);
  await p.accountForm('acct-setup', { 'a-code': SETUP, 'a-name': name, 'a-pin': PIN, 'a-pin2': PIN });
  assert.match(p.$('#sheet .bigcode').textContent, /^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/, 'recovery code shown');
  p.$('#a-saved').checked = true;
  p.tap('[data-act="m-save"]');
  await p.wait(0);
  assert.equal(p.$('#sheet').hidden, true);
  return p;
}
async function joinPhone(from, name, opts) {
  from.tap('[data-go="settings"]');
  await from.accountForm('acct-joincode', { 'a-pin': PIN });
  const code = from.$('#sheet .bigcode').textContent;
  from.tap('#sheet [data-act="m-save"]');
  const p = await openPhone(name, opts);
  await p.accountForm('acct-join', { 'a-code': code, 'a-name': name, 'a-pin': PIN });
  return p;
}
const merchants = (p) => p.data().txns.map((t) => t.merchant + ' ' + t.amount).sort();

test('phones: set up on one phone, join on another, sync both ways', async () => {
  const a = await setUpPhone('آيفون');
  assert.equal(a.syncState(), 'ok');
  await a.addExpense(48.5, 'بنده');
  await a.sync();

  // The second phone had an expense of its own before joining: it is kept aside, not mixed in.
  const b0 = await openPhone('أندرويد');
  await b0.addExpense(15, 'قهوة قبل الربط');
  const b = await joinPhone(a, 'أندرويد', { storage: b0.storage() });
  b0.close();
  assert.deepEqual(merchants(b), ['بنده 48.5']);
  b.tap('[data-go="settings"]');
  await b.wait(0);
  assert.match(b.$('section[data-tab="settings"]').textContent, /محفوظة جانباً/);
  b.tap('[data-act="aside-merge"]');
  await b.wait(0);
  await b.sync();

  await a.sync();
  assert.deepEqual(merchants(a), ['بنده 48.5', 'قهوة قبل الربط 15']);
  // A setting changed on one phone reaches the other.
  await a.setIncome(9000);
  await a.sync();
  await b.sync();
  assert.equal(b.data().profile.planIncome, 9000);
  assert.equal(b.$('#s-income').value, '9000');
  // So does a deletion.
  const coffee = b.data().txns.find((t) => t.merchant.startsWith('قهوة'));
  await b.remove(coffee.id);
  await b.sync();
  await a.sync();
  assert.deepEqual(merchants(a), ['بنده 48.5']);
  a.close(); b.close();
});

test('phones: the setup code typed in the wrong form still sets the account up', async () => {
  const p = await openPhone('آيفون');
  p.tap('[data-go="settings"]');
  await p.wait(0);
  // Opened while the server cannot be asked: the recovery form stays, and the code goes in it by mistake.
  p.setOnline(false);
  p.tap('[data-modal="acct-recover"]');
  await p.wait(20);
  assert.match(p.$('#m-title').textContent, /الاسترداد/);
  p.setOnline(true);
  p.$('#a-code').value = SETUP;
  p.$('#a-pin').value = PIN;
  p.$('#a-pin2').value = PIN;
  p.tap('#sheet [data-act="m-save"]');
  for (let i = 0; i < 200 && !/لأول مرة/.test(p.$('#m-title').textContent); i++) await p.wait(5);
  assert.equal(p.$('#m-title').textContent, 'إعداد الحساب لأول مرة');
  assert.equal(p.$('#a-code').value, SETUP, 'the code typed so far is kept');
  await p.wait(20);
  p.$('#a-pin').value = PIN;
  p.$('#a-pin2').value = PIN;
  p.tap('#sheet [data-act="m-save"]');
  for (let i = 0; i < 400 && !p.$('#sheet .bigcode'); i++) await p.wait(5);
  assert.match(p.$('#sheet .bigcode').textContent, /^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/);
  // The other way round: a phone that could not ask the server submits the setup form for an existing account, and
  // is taken to joining instead.
  const q = await openPhone('أندرويد', { offline: true });
  q.tap('[data-go="settings"]');
  await q.wait(20);
  q.tap('[data-modal="acct-setup"]');
  await q.wait(20);
  q.setOnline(true);
  q.$('#a-code').value = SETUP;
  q.$('#a-pin').value = PIN;
  q.$('#a-pin2').value = PIN;
  q.tap('#sheet [data-act="m-save"]');
  for (let i = 0; i < 400 && !/ربط هذا الجهاز/.test(q.$('#m-title').textContent); i++) await q.wait(5);
  assert.equal(q.$('#m-title').textContent, 'ربط هذا الجهاز بحسابك');
});

test('phones: the later of two offline edits to the same expense wins on both', async () => {
  const a = await setUpPhone('آيفون');
  await a.addExpense(100, 'مطعم');
  await a.sync();
  const b = await joinPhone(a, 'أندرويد');
  const id = b.data().txns[0].id;
  a.setOnline(false); b.setOnline(false);
  a.tick(10000); await a.editAmount(id, 110); // first edit, made earlier
  b.tick(20000); await b.editAmount(id, 120); // second edit, made later
  // The phone with the older edit syncs last: it must not win.
  b.setOnline(true); await b.sync();
  a.setOnline(true); await a.sync();
  await b.sync();
  assert.equal(a.data().txns[0].amount, 120);
  assert.equal(b.data().txns[0].amount, 120);
  a.close(); b.close();
});

test('phones: random edits on both phones, online and offline, end up identical', async () => {
  let seed = 12345;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const pick = (list) => list[Math.floor(rnd() * list.length)];
  const a = await setUpPhone('آيفون');
  const b = await joinPhone(a, 'أندرويد');
  const phones = [a, b];
  for (let step = 0; step < 40; step++) {
    const p = pick(phones);
    p.tick(Math.floor(rnd() * 60000) + 1000);
    const r = rnd();
    if (r < 0.15) p.setOnline(!(rnd() < 0.5));
    const txns = p.data().txns;
    if (r < 0.45 || !txns.length) await p.addExpense(Math.floor(rnd() * 500) + 1, 'متجر ' + step);
    else if (r < 0.7) await p.editAmount(pick(txns).id, Math.floor(rnd() * 500) + 1);
    else if (r < 0.85) await p.remove(pick(txns).id);
    else await p.setIncome(Math.floor(rnd() * 10) * 1000 + 5000);
    if (rnd() < 0.3) await p.sync();
  }
  for (const p of phones) p.setOnline(true);
  for (let i = 0; i < 2; i++) for (const p of phones) assert.equal(await p.sync(), 'ok');
  assert.deepEqual(a.data().txns, b.data().txns);
  assert.equal(a.data().profile.planIncome, b.data().profile.planIncome);
  // And both match what the server holds.
  const server = (await pg.query("SELECT data FROM item WHERE kind = 'txn' AND NOT deleted")).rows.map((r) => r.data.id).sort();
  assert.deepEqual(a.data().txns.map((t) => t.id), server);
  assert.ok(a.data().txns.length > 3);
  a.close(); b.close();
});

test('phones: the iPhone steps are in Arabic and English, with the same key', async () => {
  const a = await setUpPhone('آيفون');
  await a.accountForm('acct-link', { 'a-pin': PIN });
  const key = a.$('#sheet .bigcode').textContent;
  assert.match(a.$('#sheet').textContent, /الحصول على محتويات URL/);
  a.tap('#sheet [data-act="guide-lang"]');
  await a.wait(0);
  assert.match(a.$('#sheet .ltr').textContent, /Get Contents of URL/);
  assert.equal(a.$('#sheet .bigcode').textContent, key);
  a.tap('#sheet [data-act="guide-lang"]');
  await a.wait(0);
  assert.equal(a.$('#sheet .ltr'), null);
});

test('lock: opens locked; a wrong PIN stays on the phone; a PIN changed elsewhere is learned after sync', async () => {
  const a = await setUpPhone('آيفون');
  const b = await joinPhone(a, 'أندرويد');
  // Reopening the app locks it.
  let a2 = await a.reopen();
  assert.equal(a2.document.body.classList.contains('locked'), true);
  const keys = async (p, pin) => { for (const d of pin) { p.tap(`#lock [data-key="${d}"]`); await p.wait(0); } for (let i = 0; i < 200 && p.$('#lock .lock-msg') && /جارِ التحقق/.test(p.$('#lock .lock-msg').textContent); i++) await p.wait(5); };
  const pinChecks = async () => (await pg.query("SELECT pin_fails FROM device WHERE name = 'آيفون'")).rows[0].pin_fails;
  await keys(a2, '1111');
  assert.equal(a2.$('#lock .lock-msg').textContent, 'الرمز غير صحيح');
  assert.equal(await pinChecks(), 0, 'a wrong PIN on an up-to-date phone is not sent to the server');
  await keys(a2, PIN);
  assert.equal(a2.document.body.classList.contains('locked'), false);

  // The PIN is changed on the other phone; once this phone has synced, it accepts the new one.
  await b.accountForm('acct-pin', { 'a-pin': PIN, 'a-new': '9753', 'a-new2': '9753' });
  await a2.sync();
  const a3 = await a2.reopen();
  await keys(a3, '9753');
  assert.equal(a3.document.body.classList.contains('locked'), false, 'new PIN accepted via the server');
  const a4 = await a3.reopen();
  await keys(a4, '9753');
  assert.equal(a4.document.body.classList.contains('locked'), false, 'and now remembered on the phone');
  a4.close(); b.close();
});
