// Restoring a backup must never break the app or slip markup into it, whatever the file contains.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readBackup, cleanTxn, cleanProfile, backupDiff } from '../../src/core/backup.js';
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

test('backup: dates the old app accepted are completed, never dropped with what they belong to', () => {
  const b = readBackup(file({
    app: 'mizaniyati', v: 2,
    profile: {
      debts: [{ id: 'd1', name: 'A', amount: 900, orig: 1000, asof: '2026-10-01', pays: [{ id: 'p1', date: '2026-11-1', amount: 100 }] }],
      wallets: [{ id: 'bank', n: 'B', open: 10, asof: '2026-10-01' }],
      jams: [{ id: 'j1', name: 'J', monthly: 100, turns: '10', myTurn: 3, start: '2026-08-01', note: 'ملاحظة' }],
      goals: [{ id: 'g1', name: 'G', target: 100, deadline: '2027-06-01' }],
    },
    months: { '2026-12': [
      { id: 'a', type: 'expense', amount: 10, date: '2026-12-05' },
      { id: 'b', type: 'expense', amount: 10, date: '2026-12-5 9:05' },
      { id: 'c', type: 'income', cat: 'salary', amount: 10, date: '2026-12-29T10:00', bm: '' },
      { id: 'd', type: 'expense', amount: 10, date: '2026-13-05' }, // no such month: still skipped
    ] },
  }));
  assert.deepEqual(b.txns.map((t) => t.date), ['2026-12-05T00:00', '2026-12-05T09:05', '2026-12-29T10:00']);
  assert.equal(b.txns[2].bm, '', '"count it by its date" is a choice, and is kept');
  assert.equal(b.skipped, 1);
  assert.equal(b.last, '2026-12-29T10:00');
  assert.equal(b.profile.debts[0].asof, '2026-10-01T00:00');
  assert.deepEqual(b.profile.debts[0].pays, [{ id: 'p1', date: '2026-11-01T00:00', amount: 100 }]);
  assert.equal(b.profile.wallets[0].asof, '2026-10-01T00:00');
  assert.deepEqual([b.profile.jams[0].start, b.profile.jams[0].turns, b.profile.jams[0].note], ['2026-08', 10, 'ملاحظة']);
  assert.equal(b.profile.goals[0].deadline, '2027-06');
});

test('backup: a bill keeps its due day (the 29th used to become the 1st)', () => {
  const p = cleanProfile({ bills: [29, 31, 45, 0, '5', 'x'].map((day, i) => ({ id: 'b' + i, name: 'N' + i, amount: 10, day })) });
  assert.deepEqual(p.bills.map((x) => x.day), [29, 31, 31, 1, 5, 1]);
});

test('backup: the file wins over what is here, and one bank message is never added twice', () => {
  const t = (id, amount, extra) => ({ id, type: 'expense', amount, date: '2026-12-01T10:00', ...extra });
  const here = [t('same', 1), t('edited', 2, { line: 'أ' }), t('sms-here', 3, { hash: 'h1' }), t('only-here', 4)];
  const b = readBackup(file({ app: 'mizaniyati', v: 1, months: { '2026-12': [t('same', 1), t('edited', 2, { line: 'ب' }), t('sms-there', 3, { hash: 'h1' }), t('new', 5)] } }));
  const d = backupDiff(here, b);
  assert.deepEqual([d.add.map((x) => x.id), d.update.map((x) => x.id), d.same], [['new'], ['edited'], 2]);
});
