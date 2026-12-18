// الخطة: plan against actual, salary distribution and the 60/10/5/25 rule.
import { LINE, baseIncome, expand, fromSar, inBudget, inPeriod, lineName, lineOf, periodAt, periodKey, planOf, planTotal, secIcon, sections, surplusFor, surplusTarget, totals } from '../model.js';
import { state } from '../state.js';
import { $, curTxt, dict, esc, fmt, moneyTxt, own, TYPE_AR } from '../util.js';
import { drawCumulative, drawMonths } from './charts.js';
import { periodBar } from './common.js';
import { PLAN_TARGETS } from '../../core/plan.js';

// ----- plan (reports) -----
export function renderPlan(el) {
  const p = periodAt(state.offset);
  const list = inPeriod(p);
  const tt = totals(list);
  const base = baseIncome(tt);
  const pt = planTotal();
  const merchants = dict();
  list.filter((t) => t.type === 'expense' && inBudget(t)).forEach((t) => {
    const k = t.merchant || lineName(lineOf(t)) || '—';
    const m = (merchants[k] = merchants[k] || { n: 0, v: 0 }); m.n++; m.v += t.amount;
  });
  const top = Object.entries(merchants).sort((a, b) => b[1].v - a[1].v).slice(0, 8);
  const bar = (a, pl) => { const r = pl ? a / pl : a ? 2 : 0; return `<span class="bar"><i class="${r > 1 ? 'bad' : r >= 0.8 ? 'warn' : ''}" style="width:${Math.min(100, r * 100).toFixed(1)}%"></i></span>`; };
  const savBySec = dict();
  expand(list).filter((t) => t.type === 'expense' && !inBudget(t)).forEach((t) => { const k = lineOf(t); const s = k ? LINE()[k].s : 'بدون بند'; savBySec[s] = (savBySec[s] || 0) + t.amount; });
  const secRows = sections().map((sec) => {
    const ls = state.profile.lines.filter((l) => l.s === sec).map((l) => ({ l, p: planOf(l), a: tt.byLine[l.k] || 0 })).filter((x) => x.p || x.a);
    return { sec, ls, p: ls.reduce((a, x) => a + x.p, 0), a: ls.reduce((a, x) => a + x.a, 0) };
  }).filter((x) => x.ls.length || savBySec[x.sec]);
  const egpSec = (x) => x.ls.some((y) => y.l.cur === 'EGP');
  el.innerHTML = `${periodBar()}
    ${distCard(p, tt, base)}
    <div class="card"><h2>ملخص الشهر</h2>
      <div class="kv">
        <div><div class="small muted">${tt.income ? 'الدخل المستلم' : 'الدخل المخطط'}</div><div class="num big-n" style="color:var(--income)">${moneyTxt(base, 0)}</div></div>
        <div><div class="small muted">المخطط للصرف</div><div class="num big-n">${moneyTxt(pt, 0)}</div></div>
        <div><div class="small muted">صرفت من الراتب</div><div class="num big-n">${moneyTxt(tt.spent, 0)}</div></div>
        <div><div class="small muted">${base - tt.spent >= 0 ? 'المتبقي' : 'العجز'}</div><div class="num big-n" style="color:${base - tt.spent >= 0 ? 'var(--good)' : 'var(--bad)'}">${moneyTxt(Math.abs(base - tt.spent), 0)}</div></div>
      </div>
      ${tt.savings ? `<div class="savings-note">💰 من المدخرات: <b>${moneyTxt(tt.savings, 0)}</b>${tt.savingsEgp ? ' (' + curTxt(tt.savingsEgp, 'EGP', 0) + ')' : ''} — لا تُخصم من الراتب. إجمالي الصرف ${moneyTxt(tt.spent + tt.savings, 0)}.</div>` : ''}
      ${tt.unassigned ? `<div class="banner warn small" style="margin-top:10px"><span>⚠ <b>${moneyTxt(tt.unassigned, 0)}</b> بدون بند.</span><button class="btn ghost" data-filter-line="__none" style="padding:6px 12px">توزيعها</button></div>` : ''}
    </div>
    <div class="card"><h2>الخطة مقابل الفعلي</h2>
      ${secRows.length ? secRows.map((x) => `<details class="sec" ${x.a > x.p ? 'open' : ''}><summary><span class="sec-t">${secIcon(x.sec)} ${esc(x.sec)}</span><span class="num ${x.a > x.p ? 'delta-up' : ''}">${fmt(x.a, 0)} / ${fmt(x.p, 0)}</span></summary>
      ${bar(x.a, x.p)}
      ${savBySec[x.sec] ? `<div class="small muted" style="margin:4px 0">+ ${moneyTxt(savBySec[x.sec], 0)} من المدخرات</div>` : ''}
      <div class="tbl"><table><thead><tr><th>البند</th><th class="n">المخطط</th><th class="n">الفعلي</th><th class="n">المتبقي</th></tr></thead><tbody>
      ${x.ls.map((y) => `<tr data-filter-line="${esc(y.l.k)}" class="clickable"><td>${esc(y.l.n)}${egpSec(x) && y.l.cur === 'EGP' ? `<div class="small muted">${curTxt(fromSar(y.p, 'EGP'), 'EGP', 0)} مخطط${y.a ? ' · ' + curTxt(fromSar(y.a, 'EGP'), 'EGP', 0) + ' فعلي' : ''}</div>` : ''}</td><td class="n">${fmt(y.p, 0)}</td><td class="n">${fmt(y.a, 0)}</td><td class="n ${y.p - y.a < 0 ? 'delta-up' : ''}">${fmt(Math.abs(y.p - y.a) < 0.5 ? 0 : y.p - y.a, 0)}</td></tr>`).join('')}
      </tbody></table></div></details>`).join('') : '<div class="empty">لا توجد بنود</div>'}
    </div>
    ${typeCard(tt, base)}
    <div class="card"><h2>الصرف التراكمي مقابل الخطة</h2><div class="chart" id="ch-cum"></div>
      <div class="legend"><span><i></i>صرفك الفعلي</span><span><i class="dash"></i>المخطط حتى ${moneyTxt(pt, 0)}</span></div></div>
    <div class="card"><h2>آخر ٦ أشهر</h2><div class="chart" id="ch-months"></div>
      <div class="legend"><span><i class="bar"></i>ضمن الخطة</span><span><i class="bad"></i>فوق الخطة</span><span><i class="dash"></i>المخطط</span></div></div>
    <div class="card"><h2>أكثر الجهات صرفاً</h2>
      ${top.length ? `<div class="tbl"><table><thead><tr><th>الجهة</th><th class="n">عدد</th><th class="n">المبلغ</th></tr></thead><tbody>
    ${top.map(([k, m]) => `<tr><td>${esc(k)}</td><td class="n">${fmt(m.n, 0)}</td><td class="n">${fmt(m.v)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">لا توجد بيانات</div>'}
    </div>`;
  drawCumulative($('#ch-cum'), p, list);
  drawMonths($('#ch-months'));
}

export function typeCard(tt, base) {
  const T = PLAN_TARGETS;
  const rows = Object.keys(T).map((ty) => {
    const ls = state.profile.lines.filter((l) => l.t === ty);
    return { ty, target: T[ty] * base, p: ls.reduce((a, l) => a + planOf(l), 0), a: ls.reduce((a, l) => a + (tt.byLine[l.k] || 0), 0) };
  });
  const bad = (r) => ((r.ty === 'Needs' || r.ty === 'Wants') && r.a > r.target) || ((r.ty === 'Safe' || r.ty === 'Goals') && r.a < r.target);
  return `<div class="card"><h2>قاعدة التوزيع</h2>
      <div class="tbl"><table><thead><tr><th>النوع</th><th class="n">المستهدف</th><th class="n">المخطط</th><th class="n">الفعلي</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td>${TYPE_AR[r.ty]} <span class="small muted">${fmt(T[r.ty] * 100, 0)}٪</span></td><td class="n">${fmt(r.target, 0)}</td><td class="n">${fmt(r.p, 0)}</td><td class="n"><span class="${bad(r) ? 'delta-up' : 'delta-down'}">${fmt(r.a, 0)}</span> <span class="small muted">${base ? fmt((r.a / base) * 100, 0) + '٪' : ''}</span></td></tr>`).join('')}
      </tbody></table></div>
      <p class="small muted" style="margin:8px 0 0">نفس النسب في ملفك. الأحمر: ضروريات أو كماليات فوق المستهدف، أو ادخار وأهداف أقل منه.</p></div>`;
}

// Salary distribution: where this month's income should go, section by section, ticked off as it's moved.
export function distCard(p, tt, base) {
  const pk = periodKey(p), marks = own(state.profile.dist, pk), dist = (sec) => !!own(marks, sec);
  const rows = sections().map((sec) => ({ sec, v: state.profile.lines.filter((l) => l.s === sec).reduce((a, l) => a + planOf(l), 0) })).filter((x) => x.v > 0.5);
  const s = surplusFor();
  if (!rows.length && !s) return '';
  const d = surplusTarget();
  if (s) rows.push({ sec: '__surplus', v: s });
  const total = rows.reduce((a, x) => a + x.v, 0), done = rows.filter((x) => dist(x.sec)).length;
  return `<details class="card dist" ${tt.income && done < rows.length ? 'open' : ''}><summary><span>💸 توزيع الراتب</span><span class="small muted">${fmt(done, 0)} / ${fmt(rows.length, 0)}</span></summary>
      <p class="small muted" style="margin:6px 0 10px">أول ما ينزل الراتب: جهّز مبلغ كل قسم، وعلّم عليه بعد ما تحوّله أو تخصصه.</p>
      ${rows.map((x) => `<label class="distrow ${dist(x.sec) ? 'done' : ''}"><input type="checkbox" data-dist="${esc(x.sec)}" ${dist(x.sec) ? 'checked' : ''}>
      <span>${x.sec === '__surplus' ? '🎯 ' + (d && d.target ? esc(d.name) : 'سداد ' + esc(d ? d.name : 'الديون')) : secIcon(x.sec) + ' ' + esc(x.sec)}</span><b class="num">${fmt(x.v, 0)}</b></label>`).join('')}
      <div class="distfoot"><span>الإجمالي ${moneyTxt(total, 0)} من ${moneyTxt(base, 0)}</span><span class="${base - total < 0 ? 'delta-up' : 'delta-down'}">${base - total >= 0 ? 'غير موزع ' : 'عجز '}${moneyTxt(Math.abs(base - total), 0)}</span></div>
    </details>`;
}
