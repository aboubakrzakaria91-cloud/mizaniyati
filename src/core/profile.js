// The budget profile: plan lines, wallets, tracking lists and settings. Pure, shared by the app, the server and tests.
import { PLAN_INCOME, PLAN_LINES, PLAN_EGP_RATE } from './plan.js';

export const DEFAULT_WALLETS = [
  { id: 'bank', n: 'البنك', cur: 'SAR', open: 0, budget: true },
  { id: 'cash', n: 'كاش', cur: 'SAR', open: 0, budget: true },
  { id: 'savings', n: 'مدخرات سابقة', cur: 'EGP', open: 0, budget: false },
];

export function defaultProfile() {
  return {
    v: 3, startDay: 1, digits: 'latn', earlySalary: true, rules: {}, lineRules: {},
    rates: { EGP: PLAN_EGP_RATE }, planIncome: PLAN_INCOME,
    lines: PLAN_LINES.map((l) => ({ ...l })), wallets: DEFAULT_WALLETS.map((w) => ({ ...w })),
    debts: [], jams: [], bills: [], goals: [], paid: {}, dist: {}, surplus: 0, surplusDebt: '', meSec: 'شخصي',
  };
}
// Brings a v1 (or partial) profile up to v2 without losing anything the user set.
export function ensureProfile(p) {
  const d = defaultProfile();
  const out = { ...d, ...(p || {}) };
  if (!p || !Array.isArray(p.lines) || !p.lines.length) {
    const over = (p && p.plan) || {};
    out.lines = d.lines.map((l) => (over[l.k] != null ? { ...l, p: over[l.k], pe: undefined, cur: l.cur === 'EGP' && over[l.k] ? 'SAR' : l.cur } : l));
  }
  if (!p || !Array.isArray(p.wallets) || !p.wallets.length) out.wallets = d.wallets;
  if (!out.rates || !out.rates.EGP) out.rates = { EGP: (p && p.egpRate) || PLAN_EGP_RATE };
  if (out.planIncome == null) out.planIncome = PLAN_INCOME;
  for (const k of ['debts', 'jams', 'bills', 'goals']) if (!Array.isArray(out[k])) out[k] = [];
  for (const k of ['paid', 'dist']) if (!out[k] || typeof out[k] !== 'object') out[k] = {};
  out.v = 3;
  return out;
}
