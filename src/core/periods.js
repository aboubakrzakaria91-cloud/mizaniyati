// Budget months ("periods"). A month can start on any day (salary day) and is named after the month it pays for:
// the month its last day falls in. Pure: the start day and "now" are passed in, so the server and tests use the same
// rules as the app.
import { isoLocal } from './parser.js';

const DAY = 86400000;

export const clampStartDay = (d) => Math.min(28, Math.max(1, Math.floor(d) || 1));

export function parseIso(s) {
  const [a, b] = s.split('T');
  const [y, m, d] = a.split('-').map(Number);
  const [hh, mi] = (b || '00:00').split(':').map(Number);
  return new Date(y, m - 1, d, hh, mi);
}

function make(y, m, S) {
  const start = new Date(y, m, S), end = new Date(y, m + 1, S);
  return { start, end, s: isoLocal(start), e: isoLocal(end), days: Math.round((end - start) / DAY) };
}

// The period `offset` months from the one containing `now`.
export function periodAt(offset, startDay, now) {
  const S = clampStartDay(startDay), n = now || new Date();
  let m = n.getMonth();
  if (n.getDate() < S) m -= 1;
  return make(n.getFullYear(), m + offset, S);
}

export function periodOfDate(isoStr, startDay) {
  const S = clampStartDay(startDay), d = parseIso(isoStr);
  let m = d.getMonth();
  if (d.getDate() < S) m -= 1;
  return make(d.getFullYear(), m, S);
}

export const periodKey = (p) => isoLocal(new Date(p.end.getTime() - DAY)).slice(0, 7);

// Salary that lands in the last days of a period pays for the next one: it gets that period as its budget month (bm).
export function autoBudgetMonth(t, profile) {
  if (t.bm !== undefined || t.type !== 'income' || t.cat !== 'salary' || profile.earlySalary === false) return t;
  const p = periodOfDate(t.date, profile.startDay);
  const daysLeft = (p.end - parseIso(t.date)) / DAY;
  return daysLeft <= (profile.earlySalaryDays || 7) ? { ...t, bm: periodKey(periodOfDate(p.e, profile.startDay)) } : t;
}

export function elapsed(p, now) {
  const n = now || new Date();
  if (n >= p.end) return { frac: 1, daysGone: p.days, daysLeft: 0, current: false };
  if (n < p.start) return { frac: 0, daysGone: 0, daysLeft: p.days, current: false, future: true };
  const daysGone = Math.floor((n - p.start) / DAY) + 1;
  return { frac: (n - p.start) / (p.end - p.start), daysGone, daysLeft: p.days - daysGone + 1, current: true };
}
