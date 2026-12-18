// Restoring a backup must never break the app or slip markup into it, whatever the file contains.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readBackup, cleanTxn, cleanProfile } from '../../src/core/backup.js';
import { fixtureData } from '../app/fixture.mjs';

const file = (obj) => JSON.stringify(obj);

test('backup: rejects files that are not a Mizaniyati backup', () => {
  assert.throws(() => readBackup('not json'), /ليس نسخة احتياطية/);
  assert.throws(() => readBackup(file({ app: 'other', months: {} })), /ليس نسخة احتياطية من ميزانيتي/);
  assert.throws(() => readBackup(file({ app: 'mizaniyati' })), /ليس نسخة احتياطية من ميزانيتي/);
});

test('backup: a real-shaped backup comes back whole', () => {
  const d = fixtureData();
  const b = readBackup(file({ app: 'mizaniyati', v: 2, at: '2026-11-15T07:00:00.000Z', ...d }));
  const total = Object.values(d.months).flat().length;
  assert.equal(b.txns.length, total);
  assert.equal(b.skipped, 0);
  assert.equal(b.profile.lines.length, d.profile.lines.length);
  assert.equal(b.profile.wallets.length, 3);
  assert.equal(b.profile.debts.length, 3);
  assert.deepEqual(b.profile.bills.map((x) => x.id), ['b1', 'b2', 'b3']);
  // A split, a reimbursement, an EGP amount and an explicit "no line" survive as they were.
  const byId = Object.fromEntries(b.txns.map((t) => [t.id, t]));
  assert.deepEqual(byId.t05.splits, d.months['2026-11'].find((t) => t.id === 't05').splits);
  assert.deepEqual(byId.t08.reimb, { from: 'الشركة', amt: 250 });
  assert.equal(byId.t06.cur, 'EGP');
  assert.equal(byId.t06.orig, 5000);
  assert.equal(byId.t13.line, '');
  assert.equal(byId.t03.line, undefined);
  assert.equal(byId.t01.bm, '2026-11');
});

test('backup: broken transactions are skipped, not fatal', () => {
  const b = readBackup(file({
    app: 'mizaniyati', v: 1,
    months: {
      '2026-11': [
        { id: 'ok', type: 'expense', amount: 10, date: '2026-11-02T10:00', merchant: 'A' },
        { id: 'ok', type: 'expense', amount: 10, date: '2026-11-02T10:00' }, // duplicate id
        { type: 'expense', amount: 10, date: '2026-11-02T10:00' }, // no id
        { id: 'neg', type: 'expense', amount: -5, date: '2026-11-02T10:00' },
        { id: 'date', type: 'expense', amount: 5, date: 'yesterday' },
        { id: 'kind', type: 'gift', amount: 5, date: '2026-11-02T10:00' },
        { id: 's1', type: 'expense', amount: 5, date: '2026-11-02T10:00', sample: true }, // sample data: dropped quietly
        'garbage', null, 42,
      ],
      '2026-12': 'not a list',
    },
  }));
  assert.deepEqual(b.txns.map((t) => t.id), ['ok']);
  assert.equal(b.skipped, 8);
  assert.equal(b.profile, null); // a v1 file only adds its transactions
});

test('backup: transaction fields are typed and bounded', () => {
  const t = cleanTxn({
    id: 'x1', type: 'expense', amount: '12.345', cur: 'USD', date: '2026-11-02T10:00:59.000Z', merchant: 'M'.repeat(1000),
    splits: [{ line: 'L', amt: '5' }, { line: 'L2', amt: -1 }, 'bad'], reimb: { from: 7, amt: 'x' }, reimbGot: [{ a: 3, tx: 9 }, { a: 0 }],
    bm: '2026-13', rate: 'abc', note: { evil: true },
  });
  assert.equal(t.amount, 12.35);
  assert.equal(t.cur, 'SAR');
  assert.equal(t.date, '2026-11-02T10:00');
  assert.equal(t.merchant.length, 300);
  assert.deepEqual(t.splits, [{ line: 'L', amt: 5, note: '' }]);
  assert.deepEqual(t.reimb, { from: '7', amt: 12.35 });
  assert.deepEqual(t.reimbGot, [{ d: '2026-11-02T10:00', a: 3 }]);
  assert.equal(t.bm, undefined);
  assert.equal(t.rate, undefined);
  assert.equal(t.note, undefined);
});

test('backup: markup and prototype keys in a profile go nowhere', () => {
  const evil = JSON.parse(`{
    "lines": [{"k": "a - b", "s": "a", "n": "b", "t": "Hack", "p": "100"}, {"k": "", "s": "x", "n": "y"}, {"k": "a - b", "s": "dup", "n": "dup"}],
    "wallets": [{"id": "bank", "n": "البنك"}, {"id": "bank", "n": "مكرر"}, {"n": "بدون معرّف"}],
    "secIcons": {"a": "<img src=x onerror=alert(1)>", "b": "🏠", "__proto__": {"polluted": true}},
    "rules": {"__proto__": "x", "panda": "groceries", "n": 5},
    "paid": {"2026-11": {"b1": "\\"><img src=x>", "b2": true}, "bad": {"x": true}},
    "startDay": "abc", "digits": "roman", "planIncome": "-5", "surplusDebt": {"x": 1}
  }`);
  const p = cleanProfile(evil);
  assert.equal(({}).polluted, undefined);
  assert.deepEqual(p.lines, [{ k: 'a - b', s: 'a', n: 'b', t: 'Needs', p: 100, cur: 'SAR' }]);
  assert.deepEqual(p.wallets.map((w) => w.n), ['البنك']);
  assert.deepEqual(p.secIcons, { b: '🏠' });
  assert.deepEqual(p.rules, { panda: 'groceries' });
  assert.deepEqual(p.paid, { '2026-11': { b1: false, b2: true } });
  assert.equal(p.startDay, 1);
  assert.equal(p.digits, 'latn');
  assert.equal(p.planIncome, 0);
  assert.equal(p.surplusDebt, '');
});

test('backup: an empty profile still gives a usable plan and wallets', () => {
  const p = cleanProfile({});
  assert.ok(p.lines.length > 10);
  assert.deepEqual(p.wallets.map((w) => w.id), ['bank', 'cash', 'savings']);
  assert.ok(p.rates.EGP > 0);
});
