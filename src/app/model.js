// Budget logic over the state: plan lines, wallets, transactions, periods, totals, debts, jamiyas and commitments.
// No DOM here except the toast; every screen reads through these functions.
import { state } from './state.js';
import { Store } from './store.js';
import { SEC_ICON, curTxt, dict, fmtDate, iso, moneyTxt, monthKey, own, r2, ymAdd, ymDiff } from './util.js';
import { normalizeMerchant } from '../core/parser.js';
import { PLAN_EGP_RATE } from '../core/plan.js';
import * as P from '../core/periods.js';

// ---------- profile lookups ----------
export const rate = () => (state.profile.rates && state.profile.rates.EGP) || PLAN_EGP_RATE;
export const toSar = (amount, cur) => (cur === 'EGP' ? amount / rate() : amount);
export const fromSar = (sar, cur) => (cur === 'EGP' ? sar * rate() : sar);
let lineCache = null, lineCacheFor = null;
export function LINE() {
  if (lineCacheFor !== state.profile.lines) { lineCache = dict(Object.fromEntries(state.profile.lines.map((l) => [l.k, l]))); lineCacheFor = state.profile.lines; }
  return lineCache;
}
export const sections = () => [...new Set(state.profile.lines.map((l) => l.s))];
// Section icons are inserted as markup, so one from a backup is used only if it is a short plain emoji.
export const secIcon = (s) => {
  const v = SEC_ICON[s] || own(state.profile.secIcons, s);
  return typeof v === 'string' && v.length <= 8 && !/[<>&"'\\]/.test(v) ? v : s === state.profile.meSec ? '👤' : '📁';
};
// A line can apply every N months (e.g. a cost shared month-by-month with family): it plans 0 in the off months.
// …or only in one month (a one-off planned cost).
export const onMonth = (x, pk) => (x.only ? x.only === pk : !(x.every > 1 && x.from) || (((ymDiff(x.from, pk) % x.every) + x.every) % x.every === 0));
export const planOf = (l, pk) => (onMonth(l, pk || periodKey(periodAt(state.offset))) ? (l.cur === 'EGP' && l.pe != null ? l.pe / rate() : l.p || 0) : 0);
export const planTotal = () => state.profile.lines.reduce((a, l) => a + planOf(l), 0);
export const walletById = (id) => state.profile.wallets.find((w) => w.id === id) || state.profile.wallets[0];
export const walletOf = (t) => walletById(t.wallet || (t.method === 'نقداً' ? 'cash' : 'bank'));
export const inBudget = (t) => walletOf(t).budget !== false;
export const isRefund = (t) => t.type === 'income' && t.cat === 'refund';

// Same rules used to fill the Excel sheet; '' means the user picks the line.
export function lineFor(t) {
  if (t.type !== 'expense') return '';
  const L = LINE(), pick = (...ks) => ks.find((k) => L[k]) || '';
  // Several sections can hold a line with the same name (علاج، ملابس…): prefer the user's own section.
  const byName = (re) => {
    const c = state.profile.lines.filter((x) => re.test(x.n));
    const l = c.find((x) => x.s === (state.profile.meSec || 'شخصي')) || c[0];
    return l ? l.k : '';
  };
  const m = (t.merchant || '').toLowerCase(), note = t.note || '', cat = t.cat, amt = t.amount;
  const nm = normalizeMerchant(t.merchant || ''), ruled = nm ? own(state.profile.lineRules, nm) : undefined;
  if (typeof ruled === 'string' && (ruled === '' || L[ruled])) return ruled;
  if (/تذكرة طيران|تذكره طيران|تذاكر/.test(note)) return byName(/تذكر/) || pick('أخرى - طوارئ وغير متوقع');
  if (/ديون|دين/.test(note)) return pick('سداد الديون - رد ديون');
  if (/قسط السيار[ةه]/.test(note) || /\bjebi\b/.test(m)) return byName(/قسط السيار/);
  if (/صيان[ةه]/.test(m + ' ' + note) && /باب|بيت|منزل|شق[ةه]/.test(m + ' ' + note)) return byName(/صيان[ةه] (لل)?(بيت|منزل)|صيانة المنزل/);
  if (/tabby|تابي/.test(m)) return byName(/^تابي/) || byName(/تقسيط/);
  if (/tamara|تمارا/.test(m)) return byName(/^تمارا/) || byName(/تقسيط/);
  if (/perplexity/.test(m)) return byName(/preplex|perplexity/i) || byName(/اشتراكات|المواقع/);
  if (cat === 'subscriptions') return byName(/المواقع|الاشتراكات الرقمية/);
  if (/الكهرباء|كهرباء|\bsec\b/.test(m)) return byName(/الكهرباء/);
  if (/المياه|مياه|\bnwc\b/.test(m)) return byName(/المياه|الكهرباء والماء/);
  if (/^stc\b/.test(m.trim()) && cat === 'bills') return byName(/فاتورة (ال)?جوال/);
  if (cat === 'fuel') return byName(/^بنزين/);
  if (/باركن|parking|مواقف/.test(m)) return byName(/الموقف|مواقف/);
  if (/بلايستيشن|playstation/.test(m)) return byName(/تمشي/);
  if (/baskin|حلويات|حلوى/.test(m)) return byName(/حلويات/);
  if (cat === 'coffee') return byName(/كوفي/);
  if (cat === 'restaurants' || cat === 'delivery') return byName(/^مطاعم/);
  if (cat === 'groceries' || /\bmeed\b/.test(m)) return byName(/المقاضي الشهرية/);
  if (cat === 'health') return byName(/^علاج/);
  if ((cat === 'transport' || cat === 'personal') && amt < 100) return byName(/^مصروف جيب$/);
  if (cat === 'other' && amt < 20) return byName(/^مصروف جيب$/);
  if (cat === 'car' && amt < 50) return byName(/غسيل/);
  if (cat === 'entertainment') return byName(/تمشي/);
  if (cat === 'shopping' || cat === 'personal') return byName(/^ملابس/);
  return '';
}
// Learns from the user's own choices: the line they picked before for the same merchant, the line of a commitment
// with the same amount, a recurring amount they always file the same way — then falls back to keyword rules.
export const GENERIC = /^(حوال[ةه]|تحويل|transfer|تسوق|شراء|سحب|مدى|فيزا)?$/;
let hist = null;
export function learnedLines() {
  if (hist) return hist;
  const byM = dict(), byAmt = dict();
  for (const t of expand(realTxns())) {
    if (t.type !== 'expense' || t.part || !t.line || !LINE()[t.line]) continue;
    const nm = normalizeMerchant(t.merchant || '');
    if (!GENERIC.test(nm)) { const m = (byM[nm] = byM[nm] || dict()); m[t.line] = (m[t.line] || 0) + 1; }
    if (t.amount >= 50) { const key = t.amount.toFixed(2), a = (byAmt[key] = byAmt[key] || dict()); a[t.line] = (a[t.line] || 0) + 1; }
  }
  return (hist = { byM, byAmt });
}
export const topOf = (m, min) => { let best = '', n = 0; for (const [k, c] of Object.entries(m || {})) if (c > n) { best = k; n = c; } return n >= (min || 1) ? best : ''; };
export function predictLine(t) {
  if (t.type !== 'expense') return '';
  const nm = normalizeMerchant(t.merchant || ''), ruled = nm ? own(state.profile.lineRules, nm) : undefined;
  if (typeof ruled === 'string' && (ruled === '' || LINE()[ruled])) return ruled;
  const H = learnedLines();
  if (nm && !GENERIC.test(nm)) { const k = topOf(H.byM[nm]); if (k) return k; }
  // Same amount as a monthly commitment (installments, jamiyas, fixed transfers).
  for (const b of [...(state.profile.bills || []), ...(state.profile.jams || []).map((j) => ({ amount: j.monthly, cur: j.cur, line: j.line }))]) {
    if (!b.line || !LINE()[b.line]) continue;
    const sar = toSar(b.amount, b.cur);
    if (Math.abs(t.amount - sar) <= Math.max(1, sar * 0.01)) return b.line;
  }
  const k = topOf(H.byAmt[(t.amount || 0).toFixed(2)], 2);
  if (k) return k;
  return lineFor(t);
}
export const lineOf = (t) => (t.line !== undefined && (t.line === '' || LINE()[t.line]) ? t.line : predictLine(t));
export const lineName = (k) => (LINE()[k] ? LINE()[k].n : '');

// A split transaction (one bank transfer covering several lines) counts as one part per line;
// whatever isn't split yet stays as an unassigned part. Totals, commitments, debts and the export use parts.
export const isSplit = (t) => Array.isArray(t.splits) && t.splits.length > 0;
export function partsOf(t) {
  if (!isSplit(t)) return [t];
  const total = t.orig ?? t.amount, k = total ? t.amount / total : 1;
  const out = t.splits.map((sp, i) => ({ ...t, splits: undefined, id: t.id + '#' + i, line: sp.line || '', orig: sp.amt, amount: r2(sp.amt * k), note: sp.note || t.note, part: true }));
  const rest = r2(total - t.splits.reduce((a, sp) => a + sp.amt, 0));
  if (rest > 0.009) out.push({ ...t, splits: undefined, id: t.id + '#r', line: '', orig: rest, amount: r2(rest * k), part: true });
  return out;
}
export const expand = (list) => list.flatMap(partsOf);
// Money to get back on an expense — all of it or a share, from the company or a person. Each amount received
// is recorded as an income transaction; deleting that income makes the amount pending again.
export function reimbOf(t) {
  if (!t.reimb || t.type !== 'expense') return null;
  const total = t.orig ?? t.amount;
  const r = t.reimb === true ? { from: 'الشركة', amt: total } : t.reimb;
  const ids = new Set(realTxns().map((x) => x.id));
  const got = (t.reimbGot || []).filter((g) => !g.tx || ids.has(g.tx)).reduce((a, g) => a + g.a, 0);
  return { from: r.from || 'الشركة', amt: r.amt, got, left: Math.max(0, r2(r.amt - got)) };
}
export const reimbNames = () => [...new Set(['الشركة', ...realTxns().map((t) => t.reimb && t.reimb.from).filter(Boolean), ...(state.profile.debts || []).map((x) => x.name.replace(/\s*\(.*\)$/, ''))])];

// ---------- data ops ----------
export const realTxns = () => Object.values(state.months).flat();
export const isSample = () => realTxns().length === 0;
let sampleCache = null;
export function allTxns() {
  const r = realTxns();
  if (r.length) return r;
  return sampleCache || (sampleCache = makeSamples());
}
export function addTxns(list) {
  const touched = new Set();
  for (const t0 of list) {
    const t = autoBudgetMonth(t0);
    const k = monthKey(t.date);
    (state.months[k] = state.months[k] || []).push(t);
    touched.add(k);
  }
  touched.forEach((k) => state.months[k].sort((a, b) => (a.date < b.date ? -1 : 1)));
  Store.save(list.map((t) => 'txn:' + t.id));
}
export function findTxn(id) {
  for (const [k, arr] of Object.entries(state.months)) { const i = arr.findIndex((t) => t.id === id); if (i >= 0) return { k, i }; }
  return null;
}
export function updateTxn(id, patch) {
  const f = findTxn(id); if (!f) return;
  const t = { ...state.months[f.k][f.i], ...patch };
  const nk = monthKey(t.date);
  if (nk === f.k) { state.months[f.k] = state.months[f.k].slice(); state.months[f.k][f.i] = t; }
  else {
    state.months[f.k] = state.months[f.k].filter((x) => x.id !== id);
    (state.months[nk] = state.months[nk] || []).push(t); state.months[nk].sort((a, b) => (a.date < b.date ? -1 : 1));
  }
  Store.save(['txn:' + id]);
}
export function deleteTxn(id) {
  const f = findTxn(id); if (!f) return;
  state.months[f.k] = state.months[f.k].filter((x) => x.id !== id);
  Store.save(['txn:' + id]);
}
export function setProfile(patch) { state.profile = { ...state.profile, ...patch }; Store.save(Object.keys(patch).map((k) => 'pf:' + k)); }
export function knownHashes() { return new Set(realTxns().map((t) => t.hash).filter(Boolean)); }

// ---------- periods ----------
export const startDay = () => P.clampStartDay(state.profile.startDay || 1);
export const periodAt = (offset) => P.periodAt(offset, startDay());
export const periodOfDate = (isoStr) => P.periodOfDate(isoStr, startDay());
export function periodLabel(p) {
  const last = new Date(p.end.getTime() - 86400000);
  const name = fmtDate(last, { month: 'long', year: 'numeric' });
  if (startDay() === 1) return name;
  return name + ' · ' + fmtDate(p.start, { day: 'numeric', month: 'short' }) + ' – ' + fmtDate(last, { day: 'numeric', month: 'short' });
}
// A transaction counts in its date's period unless it carries a budget month (bm = 'YYYY-MM' of that period's start).
// A period is named after the month it pays for: the month its last day falls in (salary-to-salary months).
export const periodKey = P.periodKey;
export const inPeriod = (p) => { const k = periodKey(p); return allTxns().filter((t) => (t.bm ? t.bm === k : t.date >= p.s && t.date < p.e)); };
export const autoBudgetMonth = (t) => P.autoBudgetMonth(t, state.profile);
export const elapsed = (p) => P.elapsed(p);
// Money for one period: what came in, what went out from salary wallets, and what was paid from savings.
export function totals(list) {
  let income = 0, spent = 0, savings = 0, savingsEgp = 0;
  const byLine = dict(), bySec = dict(); let unassigned = 0;
  for (const t of expand(list)) {
    if (t.type === 'internal') continue; // money moved between his own accounts is neither spent nor earned
    const budget = inBudget(t);
    if (t.type === 'income') {
      if (!budget) continue;
      if (isRefund(t)) { spent -= t.amount; const k = lineOf(t); if (k) { byLine[k] = (byLine[k] || 0) - t.amount; const s = LINE()[k].s; bySec[s] = (bySec[s] || 0) - t.amount; } }
      else income += t.amount;
      continue;
    }
    if (!budget) { savings += t.amount; savingsEgp += t.cur === 'EGP' ? t.orig : fromSar(t.amount, 'EGP'); continue; }
    spent += t.amount;
    const k = lineOf(t);
    if (k) { byLine[k] = (byLine[k] || 0) + t.amount; const s = LINE()[k].s; bySec[s] = (bySec[s] || 0) + t.amount; }
    else unassigned += t.amount;
  }
  return { income, spent, savings, savingsEgp, byLine, bySec, unassigned };
}
export const baseIncome = (tt) => tt.income || state.profile.planIncome || 0;

// ---------- sample data (shown only while there is no real data) ----------
export function makeSamples() {
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const plan = [
    ['groceries', 'بنده', 6, 90, 420], ['restaurants', 'البيك', 5, 28, 75], ['coffee', 'بارنز', 9, 12, 32], ['fuel', 'الدريس', 4, 90, 150],
    ['shopping', 'أمازون', 2, 90, 480], ['health', 'صيدلية النهدي', 2, 40, 180], ['entertainment', 'VOX Cinemas', 1, 110, 220],
  ];
  const out = [];
  for (let off = -2; off <= 0; off++) {
    const p = periodAt(off);
    const lim = off === 0 ? Math.max(1, elapsed(p).daysGone) : p.days;
    for (const [cat, merchant, n, lo, hi] of plan) {
      for (let i = 0; i < n; i++) {
        const day = Math.floor(rnd() * lim);
        const d = new Date(p.start.getFullYear(), p.start.getMonth(), p.start.getDate() + day, 8 + Math.floor(rnd() * 14), Math.floor(rnd() * 60));
        const amount = r2(lo + rnd() * (hi - lo));
        out.push({ id: 's' + out.length, type: 'expense', amount, cur: 'SAR', orig: amount, cat, merchant, date: iso(d), method: 'مدى', wallet: 'bank', source: 'sms', sample: true });
      }
    }
    out.push({ id: 's' + out.length, type: 'income', amount: 10000, cur: 'SAR', orig: 10000, cat: 'salary', merchant: 'راتب', date: iso(new Date(p.start.getTime() + 5 * 86400000)), wallet: 'bank', source: 'sms', sample: true });
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : 1));
}

export const inCur = (t, cur) => (t.cur === cur ? t.orig ?? t.amount : fromSar(t.amount, cur));
export const amtCur = (n, cur) => curTxt(n, cur, Math.abs(n) < 1000 && n % 1 ? 2 : 0);
export const withSar = (n, cur) => amtCur(n, cur) + (cur === 'EGP' ? ` <span class="muted small">≈ ${moneyTxt(toSar(n, 'EGP'), 0)}</span>` : '');

// Debt balance: last recorded balance, minus payments after it, minus spending on its linked line after it.
export function debtLeft(x) {
  const since = x.asof || '';
  let r = x.amount;
  (x.pays || []).forEach((p) => { if (p.date > since) r -= p.amount; });
  if (x.line) expand(realTxns()).forEach((t) => { if (t.type === 'expense' && lineOf(t) === x.line && t.date > since) r -= inCur(t, x.cur); });
  return Math.max(0, r2(r));
}
export const debtsOf = (dir) => (state.profile.debts || []).filter((x) => x.dir === dir);
export const sumSar = (list) => list.reduce((a, x) => a + toSar(debtLeft(x), x.cur), 0);

export function jamState(j, pk) {
  const turn = ymDiff(j.start, pk) + 1;
  const payoutMonth = ymAdd(j.start, (j.myTurn || 1) - 1);
  const payout = j.payout ? j.payout : j.askPayout ? 0 : j.turns ? j.monthly * j.turns : 0;
  return { turn, active: turn >= 1 && turn <= j.turns, payoutMonth, payout, toPayout: ymDiff(pk, payoutMonth) };
}

// This period's commitments: fixed bills plus each running jamiya's payment.
export function commitments(p) {
  const pk = periodKey(p), list = inPeriod(p), manual = own(state.profile.paid, pk) || {};
  const items = [];
  for (const b of state.profile.bills || []) {
    let left = null;
    if (b.left && b.from) { const gone = ymDiff(b.from, pk); if (gone < 0 || gone >= b.left) continue; left = b.left - gone; }
    if (b.every > 1 && !onMonth(b, pk)) continue;
    items.push({ id: b.id, src: b, name: b.name, amount: b.amount, cur: b.cur, day: b.day || 1, line: b.line, left, kind: 'bill' });
  }
  for (const j of state.profile.jams || []) {
    const js = jamState(j, pk); if (!js.active) continue;
    if (j.skipMine && js.turn === j.myTurn) continue; // no payment in the month I collect
    items.push({ id: 'jam:' + j.id, src: j, name: j.name, sub: 'الدور ' + js.turn + ' من ' + j.turns + (js.payoutMonth === pk ? ' · 🎉 دورك هذا الشهر' : ''), amount: j.monthly, cur: j.cur, day: j.day || 1, line: j.line, kind: 'jam' });
  }
  const now = new Date();
  for (const it of items) {
    const got = it.line ? expand(list).filter((t) => t.type === 'expense' && lineOf(t) === it.line).reduce((a, t) => a + inCur(t, it.cur), 0) : 0;
    it.auto = got >= it.amount * 0.9;
    const mark = own(manual, it.id);
    it.paid = mark !== undefined ? !!mark : it.auto;
    it.got = got;
    it.sar = toSar(it.amount, it.cur);
    // Due on the 29th to 31st: the last day of a shorter month, not the 1st of the next one.
    const on = (m) => new Date(p.start.getFullYear(), m, Math.min(it.day, new Date(p.start.getFullYear(), m + 1, 0).getDate()));
    let due = on(p.start.getMonth());
    if (due < p.start) due = on(p.start.getMonth() + 1);
    it.due = due; it.late = !it.paid && now > new Date(due.getTime() + 86400000);
  }
  return items.sort((a, b) => a.due - b.due);
}

// The monthly amount set aside for debts or a goal: fixed, or automatically whatever this month's plan leaves.
export const surplusTarget = () => [...(state.profile.debts || []), ...(state.profile.goals || [])].find((x) => x.id === state.profile.surplusDebt);
export function surplusFor() {
  if (state.profile.surplusAuto) return Math.max(0, Math.floor(((state.profile.planIncome || 0) - planTotal()) / 10) * 10);
  return state.profile.surplus || 0;
}

export function walletBalance(w) {
  let b = w.open || 0;
  for (const t of realTxns()) {
    if (t.type === 'internal' || walletOf(t).id !== w.id || (w.asof && t.date <= w.asof)) continue;
    const v = t.cur === w.cur ? t.orig ?? t.amount : fromSar(t.amount, w.cur);
    b += t.type === 'income' ? v : -v;
  }
  return b;
}

// Caches rebuilt from the data: cleared on every render and when the month start changes.
export function resetLearned() { hist = null; }
export function resetSamples() { sampleCache = null; }

// ---------- forecast ----------
// Commitments (rent, installments, jamiyas) are paid once a month, so paying them early is not "spending fast": they
// count at their full amount. Only day-to-day spending is spread over the month: by the plan in the first week (too
// little data to extrapolate), then at the actual pace.
export function forecast(p, tt, base) {
  const el = elapsed(p), cm = commitments(p), L = LINE();
  const fixedLines = new Set(cm.map((x) => x.line).filter((k) => k && L[k]));
  let fixedSpent = 0, fixedPlan = 0;
  for (const k of fixedLines) { fixedSpent += tt.byLine[k] || 0; fixedPlan += planOf(L[k]); }
  // What is still to pay this month on commitments not yet marked paid.
  const fixedDue = cm.filter((x) => !x.paid).reduce((a, x) => a + Math.max(0, x.sar - toSar(x.got || 0, x.cur)), 0);
  const varSpent = tt.spent - fixedSpent;
  const planVar = planTotal() - fixedPlan;
  const varBudget = planVar > 0 ? planVar : Math.max(0, base - fixedSpent - fixedDue);
  let projected = tt.spent;
  if (el.current) projected = fixedSpent + fixedDue + (el.daysGone >= 7 ? (varSpent / el.daysGone) * p.days : Math.max(varSpent, varBudget));
  // Where spending should be by now if it follows the plan: commitments paid so far plus the elapsed share of the rest.
  const expectedNow = el.current ? fixedSpent + varBudget * el.frac : tt.spent;
  return { el, cm, projected, expectedNow, fixedSpent, fixedDue, varSpent, varBudget };
}

// The plan as a running total over the period, for the cumulative chart: each commitment on its due day, the rest
// spread evenly.
export function planCurve(p) {
  const L = LINE(), cm = commitments(p), fixedLines = new Set(cm.map((x) => x.line).filter((k) => k && L[k]));
  let fixedPlan = 0; for (const k of fixedLines) fixedPlan += planOf(L[k]);
  const varPlan = Math.max(0, planTotal() - fixedPlan);
  const steps = new Array(p.days).fill(0);
  for (const x of cm) steps[Math.min(p.days - 1, Math.max(0, Math.floor((x.due - p.start) / 86400000)))] += x.sar;
  const out = []; let fixed = 0;
  for (let i = 0; i < p.days; i++) { fixed += steps[i]; out.push(fixed + (varPlan * (i + 1)) / p.days); }
  return out;
}
