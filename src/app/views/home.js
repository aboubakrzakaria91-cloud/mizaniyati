// الرئيسية: what is left this month, pace, quick add, commitments and recent transactions.
import { amtCur, baseIncome, commitments, debtsOf, forecast, inBudget, inPeriod, isSample, periodAt, realTxns, reimbOf, sumSar, surplusFor, toSar, totals } from '../model.js';
import { state } from '../state.js';
import { curTxt, esc, fmt, fmtDate, iso, money, moneyTxt } from '../util.js';
import { banners, overCard, periodBar, sectionBars, surplusNote, txRow } from './common.js';

export function renderHome(el) {
  const p = periodAt(state.offset);
  const list = inPeriod(p);
  const tt = totals(list);
  const base = baseIncome(tt);
  const rem = base - tt.spent;
  const fc = forecast(p, tt, base), el2 = fc.el, projected = fc.projected;
  const frac = base ? tt.spent / base : 0;
  // Pace: compared with where spending should be by today if it follows the plan, commitments paid so far included.
  const paceFrac = base ? Math.min(1, fc.expectedNow / base) : el2.frac;
  let status = 'good', statusTxt = 'ضمن الخطة';
  if (frac >= 1) { status = 'bad'; statusTxt = 'تجاوزت الدخل'; }
  else if (el2.current && tt.spent > fc.expectedNow + 0.03 * base) { status = 'warn'; statusTxt = 'تصرف أسرع من الخطة'; }
  else if (el2.future) statusTxt = 'شهر قادم';
  // What can still go on day-to-day spending each day: after commitments still due and the monthly amount set aside.
  const daily = el2.current && el2.daysLeft ? Math.max(0, rem - fc.fixedDue - surplusFor()) / el2.daysLeft : 0;
  const todayIso = iso(new Date()).slice(0, 10);
  const today = list.filter((t) => t.type === 'expense' && inBudget(t) && t.date.slice(0, 10) === todayIso).reduce((a, t) => a + t.amount, 0);
  const recent = list.slice().sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 6);
  el.innerHTML = `${periodBar()}${banners()}
    <div class="hero">
      <div class="hero-head"><span class="eyebrow">${rem >= 0 ? 'المتبقي من ' + (tt.income ? 'الراتب' : 'الدخل المخطط') : 'صرفت أكثر من الدخل بـ'}</span>
        <span class="pill ${status}">${status === 'good' ? '✓' : '⚠'} ${statusTxt}</span></div>
      <div class="big ${rem < 0 ? 'neg' : ''}">${money(Math.abs(rem), 0)}</div>
      <div class="gauge ${el2.current ? 'paced' : ''}" role="img" aria-label="صرفت ${fmt(frac * 100, 0)}٪ من الدخل">
        <div class="fill ${status === 'good' ? '' : status}" style="width:${Math.min(100, frac * 100).toFixed(1)}%"></div>
        ${el2.current ? `<div class="pace ${paceFrac < 0.12 ? 'at-start' : paceFrac > 0.88 ? 'at-end' : ''}" style="inset-inline-start:${(paceFrac * 100).toFixed(1)}%" data-label="المخطط لليوم"></div>` : ''}
      </div>
      <div class="gauge-legend"><span>صرفت <b class="num">${fmt(tt.spent, 0)}</b> من <span class="num">${fmt(base, 0)}</span> ر.س</span><span class="num">${fmt(frac * 100, 0)}٪</span></div>
      ${surplusNote(rem)}
      ${tt.savings ? `<div class="savings-note">💰 صرفت أيضاً <b>${moneyTxt(tt.savings, 0)}</b>${tt.savingsEgp ? ' (' + curTxt(tt.savingsEgp, 'EGP', 0) + ')' : ''} من المدخرات · الإجمالي ${moneyTxt(tt.spent + tt.savings, 0)}</div>` : ''}
    </div>
    <div class="quick">
      <button class="btn" data-quick="expense">＋ مصروف</button>
      <button class="btn ghost" data-quick="egp">＋ بالجنيه</button>
      <button class="btn ghost" data-quick="income">＋ دخل</button>
    </div>
    <div class="stats">
      <div class="stat"><div class="k">صرفت اليوم</div><div class="v">${fmt(today, 0)} <small>ر.س</small></div><div class="h">${el2.current ? 'المسموح ' + fmt(daily, 0) + ' يومياً' : '—'}</div></div>
      <div class="stat"><div class="k">${el2.current ? 'المتوقع نهاية الشهر' : 'الدخل'}</div><div class="v" style="${el2.current && projected > base ? 'color:var(--bad)' : ''}">${fmt(el2.current ? projected : tt.income, 0)} <small>ر.س</small></div><div class="h">${el2.current ? (projected > base ? 'فوق الدخل بـ ' + fmt(projected - base, 0) : 'ضمن الدخل') : tt.income ? 'مستلم' : 'لم يُسجَّل'}</div></div>
    </div>
    ${isSample() ? '' : homeTrack(p, tt)}
    ${isSample() ? '' : overCard(tt)}
    <div class="card"><h2>أين ذهبت أموالك؟ <button class="link" data-go="reports">الخطة</button></h2>${sectionBars(tt, 7)}</div>
    <div class="card"><h2>آخر العمليات <button class="link" data-go="txns">عرض الكل</button></h2>
      ${recent.length ? recent.map(txRow).join('') : '<div class="empty">لا توجد عمليات بعد. اضغط ＋ لإضافة أول عملية.</div>'}</div>`;
}

export function homeTrack(p, tt) {
  const cm = commitments(p);
  const pend = realTxns().reduce((a, t) => { const r = reimbOf(t); return a + (r ? toSar(r.left, t.cur) : 0); }, 0);
  const owe = debtsOf('owe');
  if (!cm.length && !pend && !owe.length) return '';
  const paid = cm.filter((x) => x.paid), next = cm.find((x) => !x.paid);
  const left = cm.filter((x) => !x.paid).reduce((a, x) => a + x.sar, 0);
  const orig = owe.reduce((a, x) => a + toSar(x.orig || x.amount, x.cur), 0), now = sumSar(owe);
  return `<button class="card trackmini" data-go="track">
      ${cm.length ? `<div class="tm-row"><span>📋 التزامات الشهر</span><b>${fmt(paid.length, 0)} / ${fmt(cm.length, 0)} مدفوعة</b></div>
    ${next ? `<div class="tm-sub ${next.late ? 'delta-up' : ''}">${next.late ? '⚠ متأخر: ' : 'التالي: '}<bdi>${esc(next.name)}</bdi> · ${amtCur(next.amount, next.cur)} · ${esc(fmtDate(next.due, { day: 'numeric', month: 'short' }))} · المتبقي ${moneyTxt(left, 0)}</div>` : '<div class="tm-sub delta-down">✓ كل التزامات الشهر مدفوعة</div>'}` : ''}
      ${owe.length ? `<div class="tm-row"><span>⛓ الديون المتبقية</span><b>${moneyTxt(now, 0)}</b></div><span class="bar"><i style="width:${orig ? Math.min(100, ((orig - now) / orig) * 100).toFixed(1) : 0}%"></i></span>` : ''}
      ${pend ? `<div class="tm-row"><span>↩︎ مبالغ ستُسترد</span><b>${moneyTxt(pend)}</b></div>` : ''}
    </button>`;
}
