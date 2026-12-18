// SVG charts for the plan tab: cumulative spending and the last six months.
import { elapsed, inBudget, inPeriod, isRefund, periodAt, periodLabel, planCurve, planTotal, startDay, totals } from '../model.js';
import { state } from '../state.js';
import { esc, fmt, fmtDate, moneyTxt, parseIso } from '../util.js';

// ----- charts -----
export function svgEl(w, h, inner) { return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img">${inner}</svg><div class="tip" hidden></div>`; }
export function niceMax(v) {
  if (v <= 0) return 100;
  const e = Math.pow(10, Math.floor(Math.log10(v))); const f = v / e;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * e;
}
export const shortNum = (v) => (v >= 1000 ? fmt(v / 1000, v % 1000 ? 1 : 0) + 'k' : fmt(v, 0));
export function attachTip(box, n, xAt, html) {
  const svg = box.querySelector('svg'), tip = box.querySelector('.tip'), cross = box.querySelector('.cross');
  const move = (ev) => {
    const r = svg.getBoundingClientRect();
    const x = ev.clientX - r.left;
    let best = 0, bd = Infinity;
    for (let i = 0; i < n; i++) { const d = Math.abs(xAt(i) - x); if (d < bd) { bd = d; best = i; } }
    const h = html(best); if (!h) { tip.hidden = true; return; }
    tip.innerHTML = h.text; tip.hidden = false;
    const tx = Math.max(70, Math.min(r.width - 70, xAt(best)));
    tip.style.left = (tx - tip.offsetWidth / 2) + 'px'; tip.style.transform = 'translate(0,-100%)';
    tip.style.top = Math.max(0, h.y - 8) + 'px';
    if (cross) { cross.setAttribute('x1', xAt(best)); cross.setAttribute('x2', xAt(best)); cross.style.opacity = 1; }
  };
  svg.addEventListener('pointermove', move);
  svg.addEventListener('pointerdown', move);
  svg.addEventListener('pointerleave', () => { tip.hidden = true; if (cross) cross.style.opacity = 0; });
}
export function drawCumulative(box, p, list) {
  const W = Math.max(260, box.clientWidth), H = 200, padT = 14, padB = 24, padL = 8, padR = 40;
  const budget = planTotal(), plan = budget ? planCurve(p) : null;
  const daily = new Array(p.days).fill(0);
  list.forEach((t) => {
    if (!inBudget(t)) return;
    const sign = t.type === 'expense' ? 1 : isRefund(t) ? -1 : 0;
    if (!sign) return;
    const i = Math.min(p.days - 1, Math.max(0, Math.floor((parseIso(t.date) - p.start) / 86400000)));
    daily[i] += sign * t.amount;
  });
  const el2 = elapsed(p);
  const lastIdx = el2.current ? el2.daysGone - 1 : el2.future ? -1 : p.days - 1;
  const cum = []; let s = 0;
  for (let i = 0; i <= lastIdx; i++) { s += daily[i]; cum.push(s); }
  const ymax = niceMax(Math.max(budget, s, plan ? plan[p.days - 1] : 0) * 1.05);
  // RTL: day 1 on the right, time flows leftwards like the page.
  const x = (i) => W - padR - (i / (p.days - 1)) * (W - padR - padL);
  const y = (v) => padT + (1 - Math.max(0, v) / ymax) * (H - padT - padB);
  let g = '';
  for (let k = 0; k <= 4; k++) { const v = (ymax / 4) * k; g += `<line class="grid" x1="${padL}" x2="${W - padR}" y1="${y(v)}" y2="${y(v)}"/><text x="${W - padR + 6}" y="${y(v) + 4}" text-anchor="start">${shortNum(v)}</text>`; }
  const ticks = [0, Math.floor((p.days - 1) / 3), Math.floor((2 * (p.days - 1)) / 3), p.days - 1];
  ticks.forEach((i) => { const d = new Date(p.start.getFullYear(), p.start.getMonth(), p.start.getDate() + i); g += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${fmtDate(d, { day: 'numeric', month: 'short' })}</text>`; });
  // The plan line steps up on each commitment's due day and rises evenly for day-to-day spending.
  const pace = plan ? `<polyline points="${plan.map((v, i) => x(i).toFixed(1) + ',' + y(v).toFixed(1)).join(' ')}" fill="none" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="5 4"/>` : '';
  const pts = cum.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const area = cum.length ? `<polygon points="${x(0)},${y(0)} ${pts} ${x(cum.length - 1)},${y(0)}" fill="var(--accent)" opacity=".12"/>` : '';
  const line = cum.length ? `<polyline points="${pts}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>` : '';
  const end = cum.length ? `<circle cx="${x(cum.length - 1)}" cy="${y(s)}" r="4.5" fill="var(--accent)" stroke="var(--surface)" stroke-width="2"/><text x="${x(cum.length - 1)}" y="${y(s) - 10}" text-anchor="middle" style="fill:var(--ink);font-weight:600">${shortNum(s)}</text>` : '';
  box.innerHTML = svgEl(W, H, `${g}<line class="base" x1="${padL}" x2="${W - padR}" y1="${y(0)}" y2="${y(0)}"/>${pace}${area}${line}<line class="cross" x1="0" x2="0" y1="${padT}" y2="${y(0)}" stroke="var(--muted)" stroke-width="1" style="opacity:0"/>${end}`);
  attachTip(box, cum.length, x, (i) => {
    const d = new Date(p.start.getFullYear(), p.start.getMonth(), p.start.getDate() + i);
    return { y: y(cum[i]), text: `<b>${fmtDate(d, { weekday: 'short', day: 'numeric', month: 'short' })}</b><br>هذا اليوم: ${moneyTxt(daily[i])}<br>التراكمي: ${moneyTxt(cum[i], 0)}${plan ? '<br>المخطط حتى اليوم: ' + moneyTxt(plan[i], 0) : ''}` };
  });
}
export function drawMonths(box) {
  const W = Math.max(260, box.clientWidth), H = 190, padT = 18, padB = 24, padL = 8, padR = 40;
  const budget = planTotal();
  const data = [];
  for (let o = state.offset - 5; o <= state.offset; o++) { const p = periodAt(o); data.push({ p, v: Math.max(0, totals(inPeriod(p)).spent), cur: o === state.offset }); }
  const ymax = niceMax(Math.max(budget, ...data.map((d) => d.v)) * 1.08);
  const n = data.length, slot = (W - padL - padR) / n, bw = Math.min(38, slot * 0.56);
  const cx = (i) => W - padR - slot * (i + 0.5);
  const y = (v) => padT + (1 - v / ymax) * (H - padT - padB);
  let g = '';
  for (let k = 0; k <= 4; k++) { const v = (ymax / 4) * k; g += `<line class="grid" x1="${padL}" x2="${W - padR}" y1="${y(v)}" y2="${y(v)}"/><text x="${W - padR + 6}" y="${y(v) + 4}" text-anchor="start">${shortNum(v)}</text>`; }
  let bars = '';
  data.forEach((d, i) => {
    const over = budget && d.v > budget;
    const top = y(d.v), h = y(0) - top, r = Math.min(4, h / 2);
    const x0 = cx(i) - bw / 2;
    if (h > 0.5) bars += `<path d="M${x0},${y(0)} V${top + r} Q${x0},${top} ${x0 + r},${top} H${x0 + bw - r} Q${x0 + bw},${top} ${x0 + bw},${top + r} V${y(0)} Z" fill="${over ? 'var(--bad)' : 'var(--accent)'}" opacity="${d.cur ? 1 : 0.72}"/>`;
    const lab = startDay() === 1 ? fmtDate(d.p.start, { month: 'short' }) : fmtDate(d.p.start, { day: 'numeric', month: 'short' });
    bars += `<text x="${cx(i)}" y="${H - 6}" text-anchor="middle" style="${d.cur ? 'fill:var(--ink);font-weight:600' : ''}">${lab}</text>`;
    if ((d.cur || over) && d.v) bars += `<text x="${cx(i)}" y="${top - 5}" text-anchor="middle" style="fill:var(--ink);font-size:10.5px">${over ? '⚠ ' : ''}${shortNum(d.v)}</text>`;
  });
  const bl = budget ? `<line x1="${padL}" x2="${W - padR}" y1="${y(budget)}" y2="${y(budget)}" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="5 4"/>` : '';
  box.innerHTML = svgEl(W, H, `${g}${bars}<line class="base" x1="${padL}" x2="${W - padR}" y1="${y(0)}" y2="${y(0)}"/>${bl}`);
  attachTip(box, n, cx, (i) => {
    const d = data[i], diff = budget ? d.v - budget : 0;
    return { y: y(d.v), text: `<b>${esc(periodLabel(d.p))}</b><br>المصروف: ${moneyTxt(d.v, 0)}${budget ? '<br>' + (diff > 0 ? 'فوق الخطة بـ ' : 'أقل من الخطة بـ ') + moneyTxt(Math.abs(diff), 0) : ''}` };
  });
}
