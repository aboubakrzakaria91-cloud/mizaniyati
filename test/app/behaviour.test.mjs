// What the app does, beyond how screens look: the bugs found in the review stay fixed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { openApp } from './harness.mjs';
import { fixtureData } from './fixture.mjs';

async function withApp(data, opts, fn) {
  const app = await openApp(data, opts);
  try { await fn(app); assert.deepEqual(app.errors, [], 'script errors'); } finally { app.close(); }
}
const text = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');

test('a bank SMS shared to the app (Android share sheet) opens the paste screen, read', async () => {
  const sms = 'شراء عبر نقاط البيع\nبطاقة: 4521;مدى-ابل باي\nمبلغ: SAR 86.75\nلدى: PANDA\nفي: 2026-11-14 21:14';
  await withApp(fixtureData(), { url: 'https://mizaniyati.test/?text=' + encodeURIComponent(sms) }, async (app) => {
    const add = app.document.querySelector('section[data-tab="add"]');
    assert.equal(add.hidden, false);
    assert.match(text(add.querySelector('.pcard')), /86\.75/);
    assert.equal(app.window.location.search, ''); // the text leaves the address bar
  });
});

test('names like «__proto__» or «constructor» in the data break nothing', async () => {
  const d = fixtureData();
  d.months['2026-11'].push(
    { id: 'p1', date: '2026-11-10T10:00', type: 'expense', amount: 20, cur: 'SAR', orig: 20, cat: 'other', merchant: '__proto__', wallet: 'bank', reimb: { from: '__proto__', amt: 20 } },
    { id: 'p2', date: '2026-11-10T11:00', type: 'expense', amount: 30, cur: 'SAR', orig: 30, cat: 'constructor', merchant: 'constructor', line: 'toString', wallet: 'bank' },
  );
  d.profile.lineRules = { constructor: 'hasOwnProperty' };
  await withApp(d, {}, async (app) => {
    for (const tab of ['txns', 'reports', 'track', 'settings']) await app.click('[data-go="' + tab + '"]');
    assert.equal(({}).n, undefined, 'Object.prototype was changed');
    assert.equal(app.window.eval('({}).n'), undefined, 'the page\'s Object.prototype was changed');
    await app.click('[data-go="track"]');
    assert.match(text(app.document.querySelector('section[data-tab="track"]')), /__proto__/);
  });
});

test('a section icon from a backup cannot inject markup', async () => {
  const d = fixtureData();
  d.profile.secIcons = { 'المنزل': '<img src=x onerror="window.pwned=1">' };
  d.profile.lines[0].s = 'قسم جديد';
  d.profile.secIcons['قسم جديد'] = '<b id="evil">x</b>';
  await withApp(d, {}, async (app) => {
    await app.click('[data-go="reports"]');
    await app.click('[data-go="settings"]');
    assert.equal(app.document.querySelector('#evil'), null);
    assert.equal(app.window.pwned, undefined);
  });
});

test('a «paid» mark from a backup is only ever yes or no', async () => {
  const d = fixtureData();
  d.profile.paid = { '2026-11': { b1: '"><b id="evil">x</b>' } };
  await withApp(d, {}, async (app) => {
    await app.click('[data-go="track"]');
    assert.equal(app.document.querySelector('#evil'), null);
    assert.equal(app.document.querySelector('[data-paid="b1"]').getAttribute('aria-pressed'), 'true');
  });
});

test('a full phone storage is reported instead of silently losing changes', async () => {
  await withApp(fixtureData(), {}, async (app) => {
    app.window.Storage.prototype.setItem = () => { throw new app.window.DOMException('full', 'QuotaExceededError'); };
    await app.click('[data-go="settings"]');
    await app.click('[data-digits="arab"]');
    await app.click('[data-go="home"]');
    assert.match(text(app.document.querySelector('.banner.bad')), /لم تُحفظ/);
    assert.match(text(app.document.querySelector('#toast')), /ممتلئة/);
  });
});

test('settings rows are changed by id, not by their place in the list', async () => {
  await withApp(fixtureData(), {}, async (app) => {
    await app.click('[data-go="settings"]');
    await app.change('[data-wallet="cash"][data-wf="n"]', 'محفظة الجيب');
    await app.change('[data-line="السيارة - بنزين"][data-lf="plan"]', '450');
    const p = app.saved().profile;
    assert.equal(p.wallets.find((w) => w.id === 'cash').n, 'محفظة الجيب');
    assert.equal(p.wallets.find((w) => w.id === 'bank').n, 'البنك');
    assert.equal(p.lines.find((l) => l.k === 'السيارة - بنزين').p, 450);
    await app.click('[data-askdel="أخرى - متفرقات"]');
    await app.click('[data-delline="أخرى - متفرقات"]');
    assert.equal(app.saved().profile.lines.some((l) => l.k === 'أخرى - متفرقات'), false);
  });
});

test('the Android SMS reader keeps its progress on the phone, not in the shared profile', async () => {
  const d = fixtureData();
  d.profile.smsSince = 1763000000000;
  d.profile.smsSyncedAt = 1763000000000;
  await withApp(d, {}, async (app) => {
    assert.equal(app.saved().profile.smsSince, undefined);
    assert.equal(JSON.parse(app.window.localStorage.getItem('mizaniyati.device')).smsSince, 1763000000000);
  });
});

test('restoring a backup shows what will change and applies only on confirm', async () => {
  const backup = fixtureData();
  backup.months['2026-11'].push({ id: 'new1', date: '2026-11-14T12:00', type: 'expense', amount: 99, cur: 'SAR', orig: 99, merchant: 'جديد', wallet: 'bank' });
  backup.profile.planIncome = 15000;
  const start = fixtureData();
  await withApp(start, {}, async (app) => {
    const { window, document } = app;
    const pick = async (content) => {
      const input = document.querySelector('#restore-file');
      Object.defineProperty(input, 'files', { configurable: true, value: [new window.File([content], 'backup.json', { type: 'application/json' })] });
      input.dispatchEvent(new window.Event('change', { bubbles: true }));
      await new Promise((r) => window.setTimeout(r, 30));
    };
    await app.click('[data-go="settings"]');
    await pick('{"app":"other"}');
    assert.match(text(document.querySelector('#toast')), /ليس نسخة احتياطية من ميزانيتي/);
    await pick(JSON.stringify({ app: 'mizaniyati', v: 2, at: '2026-11-14T09:00:00.000Z', ...backup }));
    const sheet = document.querySelector('#sheet');
    assert.match(text(sheet), /استعادة نسخة احتياطية/);
    assert.match(text(sheet), /الجديدة منها: 1/);
    assert.equal(app.saved().profile.planIncome, 12000, 'nothing changes before confirming');
    await app.click('[data-act="m-save"]');
    const saved = app.saved();
    assert.equal(saved.profile.planIncome, 15000);
    assert.equal(Object.values(saved.months).flat().filter((t) => t.id === 'new1').length, 1);
    assert.equal(Object.values(saved.months).flat().length, Object.values(start.months).flat().length + 1);
  });
});

test('paying rent on day 1 is not "spending too fast" and the forecast stays sane', async () => {
  const d = fixtureData();
  d.months['2026-11'] = d.months['2026-11'].filter((t) => ['t02', 't12'].includes(t.id)); // rent and the jamiya, both early
  d.months['2026-11'].forEach((t) => (t.date = '2026-11-01T09:00'));
  await withApp(d, { now: '2026-11-01T12:00:00+03:00' }, async (app) => {
    const home = app.document.querySelector('section[data-tab="home"]');
    assert.match(text(home.querySelector('.pill')), /ضمن الخطة/);
    assert.doesNotMatch(text(home.querySelector('.stats')), /فوق الدخل/);
  });
});
