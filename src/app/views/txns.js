// العمليات: the month's transactions with search and filters.
import { LINE, inBudget, inPeriod, lineName, lineOf, partsOf, periodAt, totals, walletOf } from '../model.js';
import { state } from '../state.js';
import { $, dict, esc, fmt, fmtDate, moneyTxt, parseIso } from '../util.js';
import { lineSelect, periodBar, txRow } from './common.js';
import { normalizeDigits } from '../../core/parser.js';

export function txMatches(t, f, q) {
  if (f.type === 'expense' && t.type !== 'expense') return false;
  if (f.type === 'income' && t.type !== 'income') return false;
  if (f.type === 'savings' && inBudget(t)) return false;
  if (f.wallet && walletOf(t).id !== f.wallet) return false;
  if (f.line) {
    const ks = partsOf(t).map(lineOf);
    if (f.line === '__none') { if (t.type !== 'expense' || !ks.includes('')) return false; }
    else if (f.line.startsWith('sec:')) { if (!ks.some((k) => k && LINE()[k].s === f.line.slice(4))) return false; }
    else if (!ks.includes(f.line)) return false;
  }
  if (q) {
    const hay = [t.merchant, t.note, lineName(lineOf(t)), String(t.amount), String(t.orig || '')].join(' ').toLowerCase();
    if (!hay.includes(q)) return false;
  }
  return true;
}

export function renderTxns(el) {
  const p = periodAt(state.offset);
  const f = state.txFilter;
  const q = normalizeDigits(f.q).toLowerCase().trim();
  const list = inPeriod(p).filter((t) => txMatches(t, f, q)).sort((a, b) => (a.date < b.date ? 1 : -1));
  const days = dict();
  list.forEach((t) => (days[t.date.slice(0, 10)] = days[t.date.slice(0, 10)] || []).push(t));
  const tt = totals(list);
  const prevQ = document.activeElement && document.activeElement.id === 'tx-q';
  el.innerHTML = `${periodBar()}
    <div class="filters">
      <input type="search" id="tx-q" placeholder="ابحث بالمتجر أو البند أو المبلغ…" value="${esc(f.q)}" aria-label="بحث">
      <div class="segs" role="group" aria-label="النوع">
        ${[['', 'الكل'], ['expense', 'مصروف'], ['income', 'دخل'], ['savings', 'من المدخرات']].map(([v, l]) => `<button class="seg" data-ftype="${v}" aria-pressed="${f.type === v}">${l}</button>`).join('')}
      </div>
      <div class="row2">
        ${lineSelect(f.line, 'id="tx-line" aria-label="البند"', true)}
        <select id="tx-wallet" aria-label="المحفظة"><option value="">كل المحافظ</option>${state.profile.wallets.map((w) => `<option value="${esc(w.id)}" ${f.wallet === w.id ? 'selected' : ''}>${esc(w.n)}</option>`).join('')}</select>
      </div>
    </div>
    <div class="card">
      <h2><span>${fmt(list.length, 0)} عملية</span><span class="small muted" style="font-weight:400">مصروف ${moneyTxt(tt.spent, 0)}${tt.savings ? ' · مدخرات ' + moneyTxt(tt.savings, 0) : ''}${tt.income ? ' · دخل ' + moneyTxt(tt.income, 0) : ''}</span></h2>
      ${Object.keys(days).length ? Object.entries(days).map(([d, arr]) => {
        const s = arr.reduce((a, t) => a + (t.type === 'expense' ? t.amount : 0), 0);
        return `<div class="day"><div class="dayhead"><span>${esc(fmtDate(parseIso(d), { weekday: 'long', day: 'numeric', month: 'long' }))}</span><span class="num">${s ? '−' + fmt(s) : ''}</span></div>${arr.map(txRow).join('')}</div>`;
      }).join('') : '<div class="empty">لا توجد عمليات مطابقة</div>'}
    </div>`;
  if (prevQ) { const i = $('#tx-q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
}
