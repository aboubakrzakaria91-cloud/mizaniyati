// What taps, typing and form changes do: one delegated listener per event type.
import { Native, syncSms } from './android.js';
import { LINE, addTxns, allTxns, amtCur, commitments, deleteTxn, expand, fromSar, inPeriod, isSplit, knownHashes, lineName, lineOf, periodAt, periodKey, periodOfDate, planOf, rate, realTxns, reimbOf, resetSamples, setProfile, toSar, totals, updateTxn, walletById, walletOf } from './model.js';
import { render, renderSoon } from './render.js';
import { state } from './state.js';
import { Store } from './store.js';
import { $, CAT, CUR_AR, fmt, iso, moneyTxt, monthKey, r2, toNum, toast, uid, ymDiff } from './util.js';
import { SMS_EXAMPLE, convLine, lineBox, newDraft, readDraft, suggestLine } from './views/add.js';
import { readEditForm, readSplits, renderSheet, trapTab } from './views/sheet.js';
import { categorize, normalizeMerchant, parseSms, splitMessages } from '../core/parser.js';
import { readBackup } from '../core/backup.js';
import { accountAction, accountOpened, accountSave, isAccountSheet, lockAfterChanged, refreshLink, refreshServer } from './views/account.js';
import { smsToTxn } from '../core/txn.js';

export const val = (id) => ($('#' + id) ? $('#' + id).value.trim() : '');
export const num = (id) => toNum(val(id));
export function saveModal() {
  if (isAccountSheet(state.modal.kind)) { accountSave(state.modal, render, closeSheet); return; }
  const m = state.modal, pr = state.profile, now = iso(new Date());
  const upd = (arr, id, patch) => pr[arr].map((x) => (x.id === id ? { ...x, ...patch } : x));
  if (m.kind === 'debt-new' || m.kind === 'debt-edit') {
    const name = val('m-name'), amount = num('m-amount');
    if (!name || !(amount > 0)) { toast('اكتب الاسم والمبلغ'); return; }
    const patch = { name, cur: val('m-cur'), note: val('m-note'), line: $('#m-line') ? val('m-line') : '' };
    if (m.id) {
      const x = pr.debts.find((d) => d.id === m.id);
      // Changing the original amount re-bases the balance from now.
      const extra = amount !== (x.orig || x.amount) ? { orig: amount, amount, asof: now, pays: [] } : {};
      setProfile({ debts: upd('debts', m.id, { ...patch, ...extra }) });
    } else setProfile({ debts: [...pr.debts, { id: 'd' + uid(), dir: m.dir, amount, orig: amount, asof: now, pays: [], ...patch }] });
  } else if (m.kind === 'debt-pay') {
    const x = pr.debts.find((d) => d.id === m.id), a = num('m-amount'), w = walletById(val('m-wallet'));
    if (!(a > 0)) { toast('اكتب المبلغ'); return; }
    const sar = r2(toSar(a, x.cur));
    const txn = (extra) => ({ id: uid(), amount: sar, cur: x.cur, orig: a, rate: x.cur === 'EGP' ? rate() : undefined, date: now, wallet: w.id, method: '', source: 'manual', ...extra });
    if (x.line) addTxns([txn({ type: 'expense', cat: 'other', merchant: x.name, line: x.line, note: 'دفعة ' + x.name })]);
    else {
      setProfile({ debts: upd('debts', m.id, { pays: [...(x.pays || []), { id: uid(), date: now, amount: a }] }) });
      if ($('#m-record') && $('#m-record').checked) {
        addTxns([x.dir === 'owe' ? txn({ type: 'expense', cat: 'other', merchant: x.name, line: (LINE()['سداد الديون - رد ديون'] ? 'سداد الديون - رد ديون' : ''), note: 'سداد دين' })
          : txn({ type: 'income', cat: 'income_other', merchant: 'تحصيل من ' + x.name, note: 'تحصيل دين' })]);
      }
    }
  } else if (m.kind === 'debt-update') {
    const a = num('m-amount'); if (!(a >= 0)) { toast('اكتب المبلغ'); return; }
    setProfile({ debts: upd('debts', m.id, { amount: a, asof: now }) });
  } else if (m.kind === 'jam-new' || m.kind === 'jam-edit') {
    const name = val('m-name'), monthly = num('m-amount'), turns = parseInt(val('m-turns'), 10), myTurn = parseInt(val('m-my'), 10), start = val('m-start');
    if (!name || !(monthly > 0) || !(turns > 0) || !(myTurn > 0) || !/^\d{4}-\d{2}$/.test(start)) { toast('أكمل بيانات الجمعية'); return; }
    const patch = { name, monthly, cur: val('m-cur'), turns, myTurn, start, payout: num('m-payout') > 0 ? num('m-payout') : null, askPayout: num('m-payout') > 0 ? false : !!(m.id && (pr.jams.find((x) => x.id === m.id) || {}).askPayout), line: val('m-line'), received: $('#m-received') ? $('#m-received').checked : false };
    setProfile({ jams: m.id ? upd('jams', m.id, patch) : [...pr.jams, { id: 'j' + uid(), ...patch }] });
  } else if (m.kind === 'bill-new' || m.kind === 'bill-edit') {
    const name = val('m-name'), amount = num('m-amount'), day = Math.min(28, Math.max(1, parseInt(val('m-day'), 10) || 1)), left = parseInt(val('m-left'), 10);
    if (!name || !(amount > 0)) { toast('اكتب الاسم والمبلغ'); return; }
    const old = m.id ? pr.bills.find((b) => b.id === m.id) : {};
    const pkNow = periodKey(periodAt(state.offset));
    const leftPatch = left > 0 ? (old.left && old.from ? (left !== old.left - ymDiff(old.from, pkNow) ? { left, from: pkNow } : {}) : { left, from: pkNow }) : { left: undefined, from: undefined };
    const patch = { name, amount, cur: val('m-cur'), day, line: val('m-line'), ...leftPatch };
    setProfile({ bills: m.id ? upd('bills', m.id, patch) : [...pr.bills, { id: 'b' + uid(), ...patch }] });
  } else if (m.kind === 'goal-new' || m.kind === 'goal-edit') {
    const name = val('m-name'), target = num('m-amount');
    if (!name || !(target > 0)) { toast('اكتب الهدف والمبلغ'); return; }
    const patch = { name, target, cur: val('m-cur'), saved: num('m-saved') || 0, deadline: val('m-deadline') };
    setProfile({ goals: m.id ? upd('goals', m.id, patch) : [...pr.goals, { id: 'g' + uid(), ...patch }] });
  } else if (m.kind === 'reimb-get') {
    const t = realTxns().find((x) => x.id === m.id), r = reimbOf(t), a = num('m-amount');
    if (!(a > 0)) { toast('اكتب المبلغ'); return; }
    if (a - r.left > 0.01) { toast('المبلغ أكبر من الباقي (' + amtCur(r.left, t.cur) + ')'); return; }
    const inc = { id: uid(), type: 'income', cat: 'reimbursement', amount: r2(toSar(a, t.cur)), cur: t.cur || 'SAR', orig: a, rate: t.cur === 'EGP' ? rate() : undefined,
      merchant: 'استرداد من ' + r.from, note: 'عن: ' + (t.merchant || lineName(lineOf(t)) || ''), date: now, wallet: val('m-wallet'), method: '', source: 'manual', reimbOf: t.id };
    addTxns([inc]);
    updateTxn(t.id, { reimbGot: [...(t.reimbGot || []), { d: now, a, tx: inc.id }] });
    state.modal = null; toast('سُجّل ' + amtCur(a, t.cur) + ' دخلاً من ' + r.from); render(); return;
  } else if (m.kind === 'goal-add') {
    const a = num('m-amount'), g = pr.goals.find((x) => x.id === m.id); if (!(a > 0)) { toast('اكتب المبلغ'); return; }
    setProfile({ goals: upd('goals', m.id, { saved: r2((g.saved || 0) + a) }) });
  } else if (m.kind === 'restore') {
    let n;
    try { n = applyBackup(m.backup); } catch (e) { toast('تعذّرت الاستعادة — لم يتغير شيء'); return; }
    state.modal = null;
    toast((m.backup.profile ? 'تم تحديث الخطة والإعدادات' + (n ? ' و' : '') : '') + (n || !m.backup.profile ? 'تمت استعادة ' + fmt(n, 0) + ' عملية' : ''));
    render(); return;
  }
  state.modal = null; toast('تم الحفظ'); render();
}
export function deleteModalItem() {
  const m = state.modal, arr = { 'debt-edit': 'debts', 'jam-edit': 'jams', 'bill-edit': 'bills', 'goal-edit': 'goals' }[m.kind];
  setProfile({ [arr]: state.profile[arr].filter((x) => x.id !== m.id) });
  state.modal = null; toast('تم الحذف'); render();
}

// ---------- actions ----------
export function readParsedField(el) {
  const i = +el.dataset.pi, f = el.dataset.pf, r = state.parsed[i]; if (!r) return;
  if (f === 'amount') { const n = toNum(el.value); if (!isNaN(n)) r.amount = n; }
  else r[f] = el.value;
}
export function doParse() {
  const msgs = splitMessages($('#sms-in').value);
  if (!msgs.length) { toast('الصق رسالة البنك أولاً'); return; }
  const hashes = knownHashes(), seen = new Set();
  state.parsed = msgs.map((s) => {
    const r = parseSms(s, { rules: state.profile.rules });
    // A message without bank wording (e.g. a friend's «حولت لك») starts unticked.
    if (r.ok) { r.dup = hashes.has(r.hash) || seen.has(r.hash); r.include = !r.dup && r.confidence !== 'low'; seen.add(r.hash); }
    return r;
  });
  render();
}
export function saveParsed() {
  const list = state.parsed.filter((r) => r.ok && r.include && r.amount > 0).map((r) => smsToTxn({ ...r, amount: r2(r.amount) }, r.line !== undefined ? { line: r.line } : {}));
  if (!list.length) return;
  addTxns(list);
  state.parsed = []; if ($('#sms-in')) $('#sms-in').value = '';
  toast('تم حفظ ' + fmt(list.length, 0) + (list.length === 1 ? ' عملية' : ' عمليات'));
  state.tab = 'home'; state.offset = 0; render();
}
export function saveDraft(thenSplit) {
  readDraft();
  const d = state.draft, n = toNum(d.orig);
  if (!(n > 0)) { toast('اكتب المبلغ'); $('#d-amount').focus(); return; }
  const amount = r2(toSar(n, d.cur));
  const cat = d.type === 'income' ? d.inc : categorize(d.merchant, d.note, 'expense', state.profile.rules);
  const t = { id: uid(), type: d.type, amount, cur: d.cur, orig: n, rate: d.cur === 'EGP' ? rate() : undefined, cat, merchant: d.merchant.trim(),
    date: d.date || iso(new Date()), wallet: d.wallet, method: '', note: d.note.trim(), source: 'manual', ...(d.type === 'expense' && d.reimb ? { reimb: { from: d.rfrom || 'الشركة', amt: Math.min(n, toNum(d.ramt) > 0 ? toNum(d.ramt) : n) } } : {}) };
  // A line the user picked is stored; one the app picked stays automatic (✨) so it keeps learning.
  if (d.type === 'expense' && d.line) t.line = d.line;
  addTxns([t]);
  const w = walletById(d.wallet);
  toast('تم الحفظ' + (d.cur === 'EGP' ? ' · ' + moneyTxt(amount) : '') + (w.budget === false ? ' · من ' + w.n : ''));
  state.draft = newDraft(d.cur === 'EGP' ? 'egp' : d.type === 'income' ? 'income' : '');
  state.tab = 'home'; state.offset = 0; render();
  if (thenSplit) { state.editing = { t: { ...t, splits: [{ line: t.line || suggestLine({ ...d, line: '' }) || '', amt: 0, note: '' }] }, split: true }; renderSheet(); }
}
export function saveEdit() {
  const t = readEditForm();
  if (!(t.amount > 0)) { toast('المبلغ غير صحيح'); return; }
  let splits;
  if (state.editing.split) {
    splits = (t.splits || []).filter((sp) => sp.amt > 0);
    const used = splits.reduce((a, sp) => a + sp.amt, 0);
    if (used - t.orig > 0.01) { toast('مجموع التقسيم أكبر من مبلغ العملية'); return; }
    if (!splits.length) splits = undefined;
  }
  if ($('#e-remember') && $('#e-remember').checked && t.merchant && !splits) {
    const nm = normalizeMerchant(t.merchant);
    // Generic names (a bare «حوالة») would capture every transfer, so no rule is saved for them.
    if (!/^(حوال[ةه]|تحويل|transfer|تسوق|شراء|سحب|راتب|بين حساباتي)$/.test(nm)) {
      // Expenses remember the budget line; income and own-account moves remember the category, which the
      // SMS reader applies next time (e.g. transfers from his employer → «راتب»).
      if (t.type === 'expense') setProfile({ lineRules: { ...(state.profile.lineRules || {}), [nm]: t.line || '' } });
      else setProfile({ rules: { ...(state.profile.rules || {}), [nm]: t.type === 'internal' ? 'internal' : t.cat } });
    }
  }
  updateTxn(t.id, { type: t.type, amount: t.amount, cur: t.cur, orig: t.orig, rate: t.rate, line: t.line, cat: t.cat, wallet: t.wallet, method: t.method, merchant: t.merchant.trim(), date: t.date, bm: t.bm, note: t.note.trim(), reimb: t.reimb || undefined, reimbDone: undefined, splits });
  state.editing = null; toast(splits ? 'تم حفظ التقسيم على ' + fmt(splits.length, 0) + ' بنود' : 'تم الحفظ'); render();
}

export async function exportCsv() {
  const rows = [['التاريخ', 'النوع', 'المبلغ', 'البند', 'الجهة', 'طريقة الدفع', 'المصدر', 'ملاحظة', 'البند في الميزانية', 'المحفظة', 'العملة', 'المبلغ بالعملة', 'سعر التحويل']];
  // One row per part, so the Excel sheet adds each part to its own line.
  expand(realTxns()).sort((a, b) => (a.date < b.date ? -1 : 1)).forEach((t) => {
    if (t.type === 'internal') return; // not spending or income, so it stays out of the Excel sheet
    const w = walletOf(t), k = lineOf(t);
    const type = t.type === 'income' ? 'دخل' : w.budget === false ? 'مصروف من المدخرات' : 'مصروف';
    rows.push([t.date.replace('T', ' '), type, t.amount, t.type === 'income' ? (CAT[t.cat] || CAT.income_other).name : lineName(k), t.merchant, t.method || w.n, t.source === 'sms' ? 'رسالة' : 'يدوي', t.note || '', k, w.n, CUR_AR[t.cur || 'SAR'], t.orig ?? t.amount, t.cur === 'EGP' ? t.rate || rate() : '']);
  });
  const csv = '﻿' + rows.map((r) => r.map((v) => '"' + String(v ?? '').replace(/"/g, '""') + '"').join(',')).join('\r\n');
  await offerFile('mizaniyati-' + iso(new Date()).slice(0, 10) + '.csv', csv, 'text/csv');
}
export async function offerFile(filename, text, type) {
  if (Native && Native.saveFile) { try { toast(Native.saveFile(filename, text)); } catch (e) { toast('تعذّر حفظ الملف'); } return; }
  const blob = new Blob([text], { type });
  try {
    const file = new File([blob], filename, { type });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: filename }); return; }
  } catch (e) { if (e && e.name === 'AbortError') return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
export function exportBackup() {
  const data = JSON.stringify({ app: 'mizaniyati', v: 2, at: new Date().toISOString(), profile: state.profile, months: state.months });
  offerFile('mizaniyati-backup-' + iso(new Date()).slice(0, 10) + '.json', data, 'application/json');
}
// Restoring a backup: the file is checked and cleaned first, then what it would change is shown, and only on
// «استعادة» is it applied — all at once, so a failure leaves the data as it was.
export function importBackup(file) {
  const rd = new FileReader();
  rd.onload = () => {
    try { state.modal = { kind: 'restore', backup: readBackup(String(rd.result)) }; renderSheet(); }
    catch (e) { toast(e.message || 'الملف غير صالح — اختر ملف نسخة احتياطية من ميزانيتي'); }
  };
  rd.readAsText(file);
}
export function applyBackup(b) {
  const before = { profile: state.profile, months: state.months };
  try {
    const have = new Set(realTxns().map((t) => t.id)), add = b.txns.filter((t) => !have.has(t.id));
    const months = { ...state.months }, touched = new Set();
    for (const t of add) { const k = monthKey(t.date); if (!touched.has(k)) { months[k] = (months[k] || []).slice(); touched.add(k); } months[k].push(t); }
    touched.forEach((k) => months[k].sort((a, c) => (a.date < c.date ? -1 : 1)));
    // A v2 backup carries the plan and wallets; a v1 backup only adds its transactions.
    const pfKeys = b.profile ? [...new Set([...Object.keys(state.profile), ...Object.keys(b.profile)])].map((k) => 'pf:' + k) : [];
    if (b.profile) state.profile = b.profile;
    state.months = months;
    Store.save([...add.map((t) => 'txn:' + t.id), ...pfKeys]);
    return add.length;
  } catch (e) {
    state.profile = before.profile; state.months = before.months;
    throw e;
  }
}
export function clearAll() {
  const gone = realTxns().map((t) => 'txn:' + t.id);
  state.months = {};
  Store.save(gone);
  state.confirmClear = false; toast('تم حذف كل العمليات'); render();
}
export function updateLine(k, patch) {
  setProfile({ lines: state.profile.lines.map((l) => (l.k === k ? { ...l, ...patch } : l)) });
}
export function addLine() {
  const s = $('#nl-s').value.trim(), n = $('#nl-n').value.trim();
  if (!s || !n) { toast('اكتب القسم واسم البند'); return; }
  const cur = $('#nl-c').value, t = $('#nl-t').value, amt = toNum($('#nl-p').value) || 0;
  let k = s + ' - ' + n, i = 2;
  while (LINE()[k]) k = s + ' - ' + n + ' ' + i++;
  const line = { k, s, n, t, cur, p: cur === 'SAR' ? amt : 0, ...(cur === 'EGP' ? { pe: amt } : {}) };
  // Keep sections together: insert after the last line of the same section.
  const lines = state.profile.lines.slice();
  let at = -1; lines.forEach((l, j) => { if (l.s === s) at = j; });
  if (at < 0) lines.push(line); else lines.splice(at + 1, 0, line);
  setProfile({ lines }); state.newLine = null; state.openSet = 'lines';
  toast('تمت إضافة «' + n + '»'); render();
}

export function closeSheet() {
  state.editing = null; state.modal = null;
  renderSheet();
  if (state.renderPending) render();
}

export function goFilter(line) {
  state.tab = 'txns'; state.txFilter = { q: '', type: '', line, wallet: '' }; render(); window.scrollTo(0, 0);
}

document.addEventListener('click', (ev) => {
  const t = ev.target.closest('[data-splitplan],[data-splitdel],[data-modal],[data-paid],[data-go],[data-act],[data-edit],[data-ftype],[data-addmode],[data-dtype],[data-dcur],[data-dsec],[data-dline],[data-dinc],[data-dwallet],[data-ddate],[data-quick],[data-digits],[data-etype],[data-filter-line],[data-delwallet],[data-askdel],[data-delline]');
  if (!t) return;
  const d = t.dataset;
  if (d.modal) { state.modal = { kind: d.modal, id: d.id, dir: d.dir }; renderSheet(); accountOpened(state.modal, renderSheet); return; }
  if (d.paid) {
    const p = periodAt(state.offset), pk = periodKey(p), it = commitments(p).find((x) => x.id === d.paid);
    const paid = { ...(state.profile.paid || {}) }; paid[pk] = { ...(paid[pk] || {}), [d.paid]: !(it && it.paid) };
    setProfile({ paid }); render(); return;
  }
  if (d.go) {
    if (state.tab === 'add') readDraft();
    state.tab = d.go; state.editing = null; render(); window.scrollTo(0, 0);
    if (d.go === 'settings') Promise.all([refreshServer(), refreshLink()]).then(() => { if (state.tab === 'settings') renderSoon(); });
    return;
  }
  if (d.quick) { state.draft = newDraft(d.quick === 'egp' ? 'egp' : d.quick); state.addMode = 'manual'; state.tab = 'add'; render(); window.scrollTo(0, 0); setTimeout(() => { const a = $('#d-amount'); if (a) a.focus(); }, 50); return; }
  if (d.filterLine !== undefined) { goFilter(d.filterLine); return; }
  if (d.edit) { const tx = allTxns().find((x) => x.id === d.edit); if (tx) { state.editing = { t: { ...tx, cur: tx.cur || 'SAR', orig: tx.orig ?? tx.amount, splits: tx.splits ? tx.splits.map((x) => ({ ...x })) : undefined }, split: isSplit(tx) }; renderSheet(); } return; }
  if (d.act === 'split-fill') { d.splitplan = $('#sp-sec').value; }
  if (d.splitplan) {
    // Fill the split from this month's plan for a section, in the transaction's currency; leftover stays visible.
    const e = state.editing; e.t = readEditForm();
    const pk = periodKey(periodOfDate(e.t.date));
    const rows = state.profile.lines.filter((l) => l.s === d.splitplan && planOf(l, pk) > 0).map((l) => ({ line: l.k, amt: r2(fromSar(planOf(l, pk), e.t.cur)), note: '' }));
    const keep = (e.t.splits || []).filter((sp) => sp.amt > 0 && !rows.some((r) => r.line === sp.line));
    e.t.splits = [...keep, ...rows]; renderSheet(); return;
  }
  if (d.splitdel !== undefined) { const e = state.editing; e.t = readEditForm(); e.t.splits.splice(+d.splitdel, 1); renderSheet(); return; }
  if (d.ftype !== undefined) { state.txFilter.type = d.ftype; render(); return; }
  if (d.addmode) { readDraft(); state.addMode = d.addmode; render(); return; }
  const draft = state.draft;
  if (d.dtype) { readDraft(); draft.type = d.dtype; draft.line = ''; render(); return; }
  if (d.dcur) { readDraft(); draft.cur = d.dcur; render(); return; }
  if (d.dsec) { readDraft(); draft.sec = d.dsec; render(); return; }
  if (d.dline) { readDraft(); draft.line = draft.line === d.dline ? '' : d.dline; if (draft.line) draft.sec = LINE()[draft.line].s; render(); return; }
  if (d.dinc) { readDraft(); draft.inc = d.dinc; render(); return; }
  if (d.dwallet) { readDraft(); draft.wallet = d.dwallet; const w = walletById(d.dwallet); if (w.cur !== draft.cur && !toNum(draft.orig)) draft.cur = w.cur; render(); return; }
  if (d.ddate !== undefined) { readDraft(); const x = new Date(); x.setDate(x.getDate() - +d.ddate); draft.date = iso(x); render(); return; }
  if (d.digits) { setProfile({ digits: d.digits }); render(); return; }
  if (d.delwallet !== undefined) {
    const w = state.profile.wallets.find((x) => x.id === d.delwallet);
    if (!w) return;
    if (realTxns().some((x) => walletOf(x).id === w.id)) { toast('لا يمكن حذف محفظة عليها عمليات'); return; }
    setProfile({ wallets: state.profile.wallets.filter((x) => x.id !== w.id) }); state.openSet = 'wallets'; render(); return;
  }
  if (d.askdel !== undefined) { state.confirmLine = d.askdel; state.openSet = 'lines'; render(); return; }
  if (d.delline !== undefined) {
    const l = state.profile.lines.find((x) => x.k === d.delline);
    if (!l) return;
    setProfile({ lines: state.profile.lines.filter((x) => x.k !== l.k) }); state.confirmLine = null; state.openSet = 'lines';
    toast('حُذف «' + l.n + '» — عملياته صارت بدون بند'); render(); return;
  }
  if (d.etype) {
    const e = state.editing; e.t = { ...readEditForm(), type: d.etype };
    e.t.cat = d.etype === 'internal' ? 'internal'
      : d.etype === 'income' ? (CAT[e.t.cat] && CAT[e.t.cat].kind === 'income' ? e.t.cat : 'income_other') : (CAT[e.t.cat] && CAT[e.t.cat].kind === 'expense' ? e.t.cat : 'other');
    renderSheet(); return;
  }
  if (d.act && accountAction(d.act, t, render)) return;
  switch (d.act) {
    case 'prev': state.offset--; render(); break;
    case 'next': if (state.offset < 3) { state.offset++; render(); } break;
    case 'today': state.offset = 0; render(); break;
    case 'dismiss-migrated': state.migrated = false; render(); break;
    case 'parse': doParse(); break;
    case 'example': $('#sms-in').value = SMS_EXAMPLE; doParse(); break;
    case 'clear-sms': $('#sms-in').value = ''; state.parsed = []; render(); break;
    case 'save-parsed': saveParsed(); break;
    case 'save-draft': saveDraft(); break;
    case 'close-sheet': if (ev.target === t) closeSheet(); break;
    case 'm-save': saveModal(); break;
    case 'm-del': state.modal.confirmDel = true; renderSheet(); break;
    case 'm-del-yes': deleteModalItem(); break;
    case 'save-edit': saveEdit(); break;
    case 'split-on': { const e = state.editing; e.t = readEditForm(); const k = e.t.line !== undefined ? e.t.line : lineOf(e.t); e.split = true; e.t.splits = e.t.splits && e.t.splits.length ? e.t.splits : [{ line: k || '', amt: 0, note: '' }]; renderSheet(); break; }
    case 'reimb-undo': {
      const t = realTxns().find((x) => x.id === d.id); if (!t) break;
      const r = reimbOf(t);
      if (!confirm('التراجع عن استلام ' + amtCur(r.got, t.cur) + ' من ' + r.from + '؟ سيُحذف الدخل المسجَّل ويعود المبلغ «سيُسترد».')) break;
      (t.reimbGot || []).forEach((g) => g.tx && deleteTxn(g.tx));
      updateTxn(t.id, { reimbGot: undefined, reimbDone: undefined });
      state.editing = null; renderSheet(); toast('تم التراجع — المبلغ ظاهر في «مبالغ ستُسترد»'); render(); break;
    }
    case 'split-off': { const e = state.editing; e.split = false; e.t.splits = undefined; renderSheet(); break; }
    case 'split-add': { const e = state.editing; e.t = readEditForm(); e.t.splits = [...(e.t.splits || []), { line: '', amt: 0, note: '' }]; renderSheet(); break; }
    case 'split-rest': {
      const e = state.editing; e.t = readEditForm();
      const used = e.t.splits.reduce((a, sp) => a + sp.amt, 0), last = e.t.splits[e.t.splits.length - 1];
      last.amt = r2(last.amt + (e.t.orig - used)); renderSheet(); break;
    }
    case 'save-split-draft': saveDraft(true); break;
    case 'del': state.editing.confirmDel = true; renderSheet(); break;
    case 'del-yes': deleteTxn(state.editing.t.id); state.editing = null; toast('تم حذف العملية'); render(); break;
    case 'export': exportCsv(); break;
    case 'backup': exportBackup(); break;
    case 'clear': state.confirmClear = true; render(); break;
    case 'clear-no': state.confirmClear = false; render(); break;
    case 'clear-yes': clearAll(); break;
    case 'add-wallet': setProfile({ wallets: [...state.profile.wallets, { id: 'w' + uid(), n: 'محفظة جديدة', cur: 'SAR', open: 0, budget: true }] }); state.openSet = 'wallets'; render(); break;
    case 'add-line': addLine(); break;
    case 'plan-suggest': {
      const tt = totals(inPeriod(periodAt(state.offset - 1)));
      let n = 0;
      const lines = state.profile.lines.map((l) => {
        const a = tt.byLine[l.k] || 0;
        if (a <= planOf(l)) return l;
        n++;
        const v = Math.ceil(fromSar(a, l.cur) / 50) * 50;
        return l.cur === 'EGP' ? { ...l, pe: v } : { ...l, p: v };
      });
      setProfile({ lines }); state.openSet = 'lines';
      toast(n ? 'رُفعت ' + fmt(n, 0) + ' بنود حسب صرف الشهر السابق' : 'الخطة تغطي صرف الشهر السابق'); render(); break;
    }
    case 'sms-enable': if (Native) Native.requestSmsPermission(); break;
    case 'sms-sync': { const n = syncSms(); if (!n) toast('لا توجد رسائل بنك جديدة'); break; }
    case 'sms-resync': { const n = syncSms(periodAt(-2).start.getTime()); if (!n) toast('كل رسائل آخر 3 أشهر مسجلة مسبقاً'); break; }
  }
});

document.addEventListener('input', (ev) => {
  const el = ev.target;
  if (el.id === 'tx-q') { state.txFilter.q = el.value; render(); return; }
  if ((el.id === 'd-amount' || el.id === 'd-merchant' || el.id === 'd-note') && state.draft) {
    if (el.id === 'd-amount') { state.draft.orig = el.value; const c = $('#d-conv'); if (c) c.textContent = convLine(state.draft); }
    if (el.id === 'd-merchant') state.draft.merchant = el.value;
    if (el.id === 'd-note') state.draft.note = el.value;
    if (!state.draft.line) state.draft.sec = '';
    const box = $('#d-linebox'); if (box) box.innerHTML = lineBox(state.draft);
    return;
  }
  if (el.dataset.pf) { readParsedField(el); return; }
  if (/^sp-a-/.test(el.id) && state.editing) {
    const e = state.editing, rows = readSplits(), total = e.t.orig ?? e.t.amount, rest = r2(total - rows.reduce((a, sp) => a + sp.amt, 0));
    const foot = $('.splitbox .distfoot span:last-child');
    if (foot) { foot.textContent = Math.abs(rest) < 0.01 ? '✓ موزعة بالكامل' : rest > 0 ? 'غير موزع ' + amtCur(rest, e.t.cur) : 'زيادة ' + amtCur(-rest, e.t.cur); foot.className = Math.abs(rest) < 0.01 ? 'delta-down' : 'delta-up'; }
  }
});
document.addEventListener('change', (ev) => {
  const el = ev.target;
  if (el.dataset.dist !== undefined) {
    const pk = periodKey(periodAt(state.offset)), dist = { ...(state.profile.dist || {}) };
    dist[pk] = { ...(dist[pk] || {}), [el.dataset.dist]: el.checked }; setProfile({ dist }); render(); return;
  }
  if (el.id === 'restore-file') { if (el.files && el.files[0]) importBackup(el.files[0]); el.value = ''; return; }
  if (el.id === 'tx-line') { state.txFilter.line = el.value; render(); return; }
  if (el.id === 'tx-wallet') { state.txFilter.wallet = el.value; render(); return; }
  if (el.dataset.pinc !== undefined) { const r = state.parsed[+el.dataset.pinc]; r.include = el.checked; render(); return; }
  if (el.dataset.pf) { readParsedField(el); return; }
  if (el.id === 'd-reimb' && state.draft) { readDraft(); render(); return; }
  if (el.id === 'e-reimb' && state.editing) { state.editing.t = readEditForm(); if (state.editing.t.reimb === undefined && el.checked) state.editing.t.reimb = { from: 'الشركة', amt: state.editing.t.orig }; renderSheet(); return; }
  if (el.id === 'e-cur' && state.editing) { state.editing.t = readEditForm(); renderSheet(); return; }
  if (el.id === 'e-inc' && state.editing) { state.editing.t = readEditForm(); renderSheet(); return; }
  if (el.id === 's-income') { const n = toNum(el.value); if (n > 0) { setProfile({ planIncome: r2(n) }); toast('تم تحديث الراتب المخطط'); } return; }
  if (el.id === 's-rate') { const n = toNum(el.value); if (n > 0) { setProfile({ rates: { ...(state.profile.rates || {}), EGP: n } }); toast('تم تحديث سعر الجنيه'); } return; }
  if (el.id === 's-sauto') { setProfile({ surplusAuto: el.checked }); render(); return; }
  if (el.id === 's-surplus') { setProfile({ surplus: Math.max(0, toNum(el.value) || 0) }); toast('تم الحفظ'); return; }
  if (el.id === 's-sdebt') { setProfile({ surplusDebt: el.value }); toast('تم الحفظ'); return; }
  if (el.id === 's-mesec') { setProfile({ meSec: el.value }); toast('تم الحفظ'); return; }
  if (el.id === 's-lock') { lockAfterChanged(el.value); render(); return; }
  if (el.id === 's-early') { setProfile({ earlySalary: el.value === 'on' }); toast('تم الحفظ'); return; }
  if (el.id === 's-start') { setProfile({ startDay: +el.value }); state.offset = 0; resetSamples(); toast('تم تحديث بداية الشهر'); return; }
  if (el.dataset.wallet !== undefined) {
    const ws = state.profile.wallets.slice(), i = ws.findIndex((x) => x.id === el.dataset.wallet), f = el.dataset.wf;
    if (i < 0) return;
    const w = { ...ws[i] };
    if (f === 'n') w.n = el.value.trim() || w.n;
    if (f === 'open') { w.open = toNum(el.value) || 0; w.asof = iso(new Date()); }
    if (f === 'cur') w.cur = el.value;
    if (f === 'budget') w.budget = el.value === '1';
    ws[i] = w; setProfile({ wallets: ws }); state.openSet = 'wallets'; if (f !== 'n') render(); return;
  }
  if (el.dataset.line !== undefined) {
    const k = el.dataset.line, f = el.dataset.lf, l = state.profile.lines.find((x) => x.k === k);
    if (!l) return;
    if (f === 'n') { if (el.value.trim()) updateLine(k, { n: el.value.trim() }); return; }
    if (f === 't') { updateLine(k, { t: el.value }); return; }
    if (f === 'plan') { const v = Math.max(0, toNum(el.value) || 0); updateLine(k, l.cur === 'EGP' ? { pe: v } : { p: v }); state.openSet = 'lines'; render(); return; }
  }
});
document.addEventListener('toggle', (ev) => { const d = ev.target; if (d.dataset && d.dataset.set) state.openSet = d.open ? d.dataset.set : state.openSet === d.dataset.set ? null : state.openSet; }, true);
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && (state.editing || state.modal)) closeSheet();
  if (ev.key === 'Tab' && (state.editing || state.modal)) trapTab(ev);
});
// A sync that arrived while a field had focus is shown once he leaves it.
document.addEventListener('focusout', () => setTimeout(() => { if (state.renderPending && !state.editing && !state.modal) render(); }, 0));
let rz; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (state.tab === 'reports') render(); }, 150); });
