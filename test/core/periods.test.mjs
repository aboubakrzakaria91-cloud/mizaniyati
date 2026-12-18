// Budget months: custom start day (salary day), names, and early salary counting for the next month.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { periodAt, periodOfDate, periodKey, autoBudgetMonth, elapsed } from '../../src/core/periods.js';

const at = (s) => new Date(s); // local time (the tests run in Asia/Riyadh)

test('periods: calendar months by default', () => {
  const p = periodAt(0, 1, at('2026-11-15T10:00'));
  assert.equal(p.s, '2026-11-01T00:00');
  assert.equal(p.e, '2026-12-01T00:00');
  assert.equal(p.days, 30);
  assert.equal(periodKey(p), '2026-11');
  assert.equal(periodKey(periodAt(-1, 1, at('2026-11-15T10:00'))), '2026-10');
});

test('periods: a month that starts on salary day is named after the month it pays for', () => {
  // Start day 25: 20 November falls in 25 Oct – 24 Nov, which pays for November.
  const p = periodAt(0, 25, at('2026-11-20T09:00'));
  assert.equal(p.s, '2026-10-25T00:00');
  assert.equal(p.e, '2026-11-25T00:00');
  assert.equal(periodKey(p), '2026-11');
  assert.equal(periodKey(periodOfDate('2026-11-26T08:00', 25)), '2026-12');
  // Out-of-range start days are clamped to 1…28.
  assert.equal(periodAt(0, 31, at('2026-11-20T09:00')).s, '2026-10-28T00:00');
});

test('periods: salary in the last week counts for the next month', () => {
  const profile = { startDay: 1, earlySalary: true };
  const salary = { type: 'income', cat: 'salary', date: '2026-10-27T09:00', amount: 12000 };
  assert.equal(autoBudgetMonth(salary, profile).bm, '2026-11');
  assert.equal(autoBudgetMonth({ ...salary, date: '2026-10-20T09:00' }, profile).bm, undefined);
  assert.equal(autoBudgetMonth(salary, { ...profile, earlySalary: false }).bm, undefined);
  assert.equal(autoBudgetMonth(salary, { ...profile, earlySalaryDays: 3 }).bm, undefined);
  assert.equal(autoBudgetMonth({ ...salary, cat: 'transfer_in' }, profile).bm, undefined);
  // A month already chosen by hand is kept.
  assert.equal(autoBudgetMonth({ ...salary, bm: '2026-10' }, profile).bm, '2026-10');
});

test('periods: elapsed share of the month', () => {
  const p = periodAt(0, 1, at('2026-11-15T10:00'));
  const e = elapsed(p, at('2026-11-15T10:00'));
  assert.equal(e.current, true);
  assert.equal(e.daysGone, 15);
  assert.equal(e.daysLeft, 16);
  assert.ok(Math.abs(e.frac - 14.4167 / 30) < 1e-3);
  assert.equal(elapsed(p, at('2026-12-02T00:00')).current, false);
  assert.equal(elapsed(p, at('2026-10-02T00:00')).future, true);
});
