// Reading a backup file safely. Every field is checked and converted, anything unexpected is dropped, so a damaged
// or hand-edited file can neither break the app on the next start nor slip markup into the screens.
// Pure: used by the app (restore) and the tests. The same cleaning will guard data arriving from the server.
import { ensureProfile } from './profile.js';
import { rowHash } from './rows.js';

const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const arr = (v) => (Array.isArray(v) ? v : []);
const str = (v, max) => (typeof v === 'string' ? v : typeof v === 'number' && isFinite(v) ? String(v) : '').slice(0, max || 200);
const num = (v) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN);
const pos = (v) => { const n = num(v); return n > 0 && n < 1e9 ? n : 0; };
const int = (v, lo, hi, d) => { const n = Math.floor(num(v)); return n >= lo && n <= hi ? n : d; };
// Out of range goes to the nearest allowed value; only something that is not a number falls back.
const clamp = (v, lo, hi, d) => { const n = Math.floor(num(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const p2 = (n) => String(n).padStart(2, '0');
// The old app also accepted dates without a time («2026-12-05») and single digits: they are completed, never
// dropped, because a dropped date used to drop the whole transaction, payment or start date with it.
const dt = (v) => {
  const m = typeof v === 'string' ? v.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2}))?/) : null;
  if (!m) return '';
  const mo = +m[2], d = +m[3], hh = +(m[4] || 0), mi = +(m[5] || 0);
  return mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && hh <= 23 && mi <= 59 ? m[1] + '-' + p2(mo) + '-' + p2(d) + 'T' + p2(hh) + ':' + p2(mi) : '';
};
// A month, also when written as a full date («2026-08-01»).
const ym = (v) => {
  const m = typeof v === 'string' ? v.trim().match(/^(\d{4})-(\d{1,2})(?:-\d{1,2}(?:T.*)?)?$/) : null;
  return m && +m[2] >= 1 && +m[2] <= 12 ? m[1] + '-' + p2(+m[2]) : '';
};
const noted = (x) => (str(x.note, 200) ? { note: str(x.note, 200) } : {});
const cur = (v) => (v === 'EGP' ? 'EGP' : 'SAR');
const id = (v) => str(v, 64).trim();
const LINE_TYPES = ['Needs', 'Wants', 'Goals', 'Safe'];
const TXN_TYPES = ['expense', 'income', 'internal'];
const r2 = (n) => Math.round(n * 100) / 100;

// Text maps such as learned rules ({merchant: category}): own string keys and short string values only.
function strMap(v, maxVal, test) {
  const out = {};
  if (!plain(v)) return out;
  for (const [k, x] of Object.entries(v)) {
    if (typeof x !== 'string' || k === '__proto__' || k.length > 120) continue;
    if (test && !test(x)) continue;
    out[k] = x.slice(0, maxVal || 120);
  }
  return out;
}
// {period: {item: yes/no}} marks: «paid» commitments and the salary distribution checklist.
function marks(v) {
  const out = {};
  if (!plain(v)) return out;
  for (const [pk, m] of Object.entries(v)) {
    if (!ym(pk) || !plain(m)) continue;
    const inner = {};
    for (const [k, x] of Object.entries(m)) if (k !== '__proto__' && k.length <= 120) inner[k] = x === true;
    out[pk] = inner;
  }
  return out;
}
const uniqueBy = (list, key) => { const seen = new Set(); return list.filter((x) => x && !seen.has(x[key]) && seen.add(x[key])); };

export function cleanTxn(t) {
  if (!plain(t) || t.sample) return null;
  const tid = id(t.id), date = dt(t.date), amount = pos(t.amount);
  if (!tid || !date || !amount || !TXN_TYPES.includes(t.type)) return null;
  const out = { id: tid, type: t.type, amount: r2(amount), cur: cur(t.cur), orig: pos(t.orig) || r2(amount), date };
  for (const k of ['cat', 'merchant', 'method', 'wallet', 'note', 'source', 'hash', 'bank', 'via', 'sender', 'reimbOf']) {
    if (typeof t[k] === 'string') out[k] = t[k].slice(0, k === 'merchant' || k === 'note' ? 300 : 120);
  }
  // A line of '' means "no line" on purpose; a missing line means "let the app choose".
  if (typeof t.line === 'string') out.line = t.line.slice(0, 120);
  if (typeof t.raw === 'string') out.raw = t.raw.slice(0, 600);
  // A budget month of '' means "by its date" on purpose; a missing one means the app decides.
  if (ym(t.bm)) out.bm = ym(t.bm); else if (t.bm === '') out.bm = '';
  if (pos(t.rate)) out.rate = pos(t.rate);
  if (typeof t.addedAt === 'string') out.addedAt = t.addedAt.slice(0, 30);
  const splits = arr(t.splits).filter(plain).map((sp) => ({ line: str(sp.line, 120), amt: r2(pos(sp.amt)), note: str(sp.note, 200) })).filter((sp) => sp.amt > 0);
  if (splits.length) out.splits = splits;
  if (t.reimb === true) out.reimb = true;
  else if (plain(t.reimb)) out.reimb = { from: str(t.reimb.from, 80) || 'الشركة', amt: pos(t.reimb.amt) || out.orig };
  const got = arr(t.reimbGot).filter(plain).map((g) => ({ d: dt(g.d) || date, a: pos(g.a), ...(typeof g.tx === 'string' ? { tx: id(g.tx) } : {}) })).filter((g) => g.a > 0);
  if (got.length) out.reimbGot = got;
  return out;
}

function cleanLine(l) {
  if (!plain(l)) return null;
  const k = str(l.k, 120).trim(), s = str(l.s, 60).trim(), n = str(l.n, 80).trim();
  if (!k || !s || !n) return null;
  const out = { k, s, n, t: LINE_TYPES.includes(l.t) ? l.t : 'Needs', p: pos(l.p), cur: cur(l.cur) };
  if (out.cur === 'EGP' && l.pe != null) out.pe = pos(l.pe);
  const every = int(l.every, 2, 24, 0);
  if (every && ym(l.from)) { out.every = every; out.from = ym(l.from); }
  if (ym(l.only)) out.only = ym(l.only);
  return { ...out, ...noted(l) };
}
function cleanWallet(w) {
  if (!plain(w)) return null;
  const wid = id(w.id), n = str(w.n, 40).trim();
  if (!wid || !n) return null;
  const out = { id: wid, n, cur: cur(w.cur), open: isFinite(num(w.open)) ? num(w.open) : 0, budget: w.budget !== false };
  if (dt(w.asof)) out.asof = dt(w.asof);
  return out;
}
function cleanDebt(x) {
  if (!plain(x)) return null;
  const did = id(x.id), name = str(x.name, 80).trim();
  if (!did || !name) return null;
  const amount = isFinite(num(x.amount)) ? Math.max(0, num(x.amount)) : 0;
  const out = {
    id: did, dir: x.dir === 'owed' ? 'owed' : 'owe', name, amount, orig: pos(x.orig) || amount, asof: dt(x.asof), cur: cur(x.cur),
    note: str(x.note, 200), line: str(x.line, 120),
    pays: arr(x.pays).filter(plain).map((p) => ({ id: id(p.id) || 'p', date: dt(p.date), amount: pos(p.amount) })).filter((p) => p.date && p.amount),
  };
  if (x.kind === 'card') out.kind = 'card';
  const due = arr(x.due).filter((d) => Array.isArray(d) && ym(d[0]) && pos(d[1])).map((d) => [ym(d[0]), pos(d[1])]);
  if (due.length) out.due = due;
  return out;
}
function cleanJam(j) {
  if (!plain(j)) return null;
  const jid = id(j.id), name = str(j.name, 80).trim(), turns = clamp(j.turns, 0, 120, 0);
  if (!jid || !name || !pos(j.monthly) || !turns || !ym(j.start)) return null;
  return {
    id: jid, name, monthly: pos(j.monthly), cur: cur(j.cur), turns, myTurn: clamp(j.myTurn, 1, turns, 1), start: ym(j.start),
    payout: pos(j.payout) || null, askPayout: j.askPayout === true, line: str(j.line, 120), received: j.received === true,
    day: clamp(j.day, 1, 31, 1), ...(j.skipMine === true ? { skipMine: true } : {}), ...noted(j),
  };
}
function cleanBill(b) {
  if (!plain(b)) return null;
  const bid = id(b.id), name = str(b.name, 80).trim();
  if (!bid || !name || !pos(b.amount)) return null;
  const out = { id: bid, name, amount: pos(b.amount), cur: cur(b.cur), day: clamp(b.day, 1, 31, 1), line: str(b.line, 120) };
  const left = int(b.left, 1, 600, 0);
  if (left && ym(b.from)) { out.left = left; out.from = ym(b.from); }
  const every = int(b.every, 2, 24, 0);
  if (every && ym(b.from)) { out.every = every; out.from = ym(b.from); }
  if (ym(b.only)) out.only = ym(b.only);
  return { ...out, ...noted(b) };
}
function cleanGoal(g) {
  if (!plain(g)) return null;
  const gid = id(g.id), name = str(g.name, 80).trim();
  if (!gid || !name || !pos(g.target)) return null;
  return { id: gid, name, target: pos(g.target), cur: cur(g.cur), saved: isFinite(num(g.saved)) ? Math.max(0, num(g.saved)) : 0, deadline: ym(g.deadline), ...noted(g) };
}

export function cleanProfile(p) {
  if (!plain(p)) return null;
  const rateEgp = pos(p.rates && p.rates.EGP) || pos(p.egpRate);
  const out = {
    startDay: clamp(p.startDay, 1, 28, 1),
    digits: p.digits === 'arab' ? 'arab' : 'latn',
    earlySalary: p.earlySalary !== false,
    rules: strMap(p.rules, 40),
    lineRules: strMap(p.lineRules, 120),
    planIncome: pos(p.planIncome),
    lines: uniqueBy(arr(p.lines).map(cleanLine), 'k'),
    wallets: uniqueBy(arr(p.wallets).map(cleanWallet), 'id'),
    debts: uniqueBy(arr(p.debts).map(cleanDebt), 'id'),
    jams: uniqueBy(arr(p.jams).map(cleanJam), 'id'),
    bills: uniqueBy(arr(p.bills).map(cleanBill), 'id'),
    goals: uniqueBy(arr(p.goals).map(cleanGoal), 'id'),
    paid: marks(p.paid),
    dist: marks(p.dist),
    surplus: pos(p.surplus),
    surplusAuto: p.surplusAuto === true,
    surplusDebt: id(p.surplusDebt),
    meSec: str(p.meSec, 60).trim() || 'شخصي',
    // Icons are shown as markup: short plain text (an emoji) only.
    secIcons: strMap(p.secIcons, 8, (x) => x.length <= 8 && !/[<>&"'\\]/.test(x)),
  };
  if (rateEgp) out.rates = { EGP: rateEgp };
  const esd = clamp(p.earlySalaryDays, 1, 15, 0);
  if (esd) out.earlySalaryDays = esd;
  if (p.plan && plain(p.plan) && !out.lines.length) out.plan = Object.fromEntries(Object.entries(p.plan).filter(([, v]) => pos(v)).map(([k, v]) => [str(k, 120), pos(v)]));
  return ensureProfile(out);
}

// A whole backup file: { app: 'mizaniyati', v, at, profile, months: { 'YYYY-MM': [txn…] } }.
export function readBackup(text) {
  let d;
  try { d = JSON.parse(text); } catch (e) { throw new Error('الملف ليس نسخة احتياطية صالحة'); }
  if (!plain(d) || d.app !== 'mizaniyati' || !plain(d.months)) throw new Error('هذا الملف ليس نسخة احتياطية من ميزانيتي');
  const txns = [], ids = new Set();
  let skipped = 0;
  for (const list of Object.values(d.months)) {
    for (const t of arr(list)) {
      const c = cleanTxn(t);
      if (c && !ids.has(c.id)) { ids.add(c.id); txns.push(c); } else if (!(plain(t) && t.sample)) skipped++;
    }
  }
  const profile = Number(d.v) >= 2 && plain(d.profile) ? cleanProfile(d.profile) : null;
  // The newest transaction tells how current the file is (its own date can be edited or missing).
  const last = txns.reduce((m, t) => (t.date > m ? t.date : m), '');
  return { at: str(d.at, 40), txns, skipped, profile, last };
}

// What restoring would do to the transactions already here. The file wins: one that is in both with different
// details takes the file's version. The same bank message is never added twice, even under another id.
export function backupDiff(current, b) {
  const byId = new Map(current.map((t) => [t.id, t])), hashes = new Set(current.map((t) => t.hash).filter(Boolean));
  const add = [], update = [];
  let same = 0;
  for (const t of b.txns) {
    const have = byId.get(t.id);
    if (have) { if (rowHash(cleanTxn(have) || have) === rowHash(t)) same++; else update.push(t); }
    else if (t.hash && hashes.has(t.hash)) same++;
    else add.push(t);
  }
  return { add, update, same };
}
