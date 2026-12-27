// Pieces shared by several screens: month switcher, banners, transaction rows, section bars, selects.
import { Native, nativeSmsOn } from '../android.js';
import { LINE, amtCur, isSample, isSplit, lineName, lineOf, partsOf, periodAt, periodKey, periodLabel, periodOfDate, planOf, reimbNames, secIcon, sections, surplusFor, surplusTarget, walletOf } from '../model.js';
import { state } from '../state.js';
import { CAT, CUR_AR, curTxt, dict, esc, fmt, fmtDate, iso, moneyTxt, parseIso } from '../util.js';
import { inboxBanner, silenceBanner } from './account.js';

export const reimbFields = (pre, on, from, amt, cur) => `<label class="check"><input type="checkbox" id="${pre}-reimb" ${on ? 'checked' : ''}> سيُسترد هذا المبلغ أو جزء منه</label>
      ${on ? `<div class="row2 reimbbox"><div class="field"><label for="${pre}-rfrom">من؟</label><input id="${pre}-rfrom" type="text" dir="auto" list="${pre}-rnames" value="${esc(from || '')}" placeholder="الشركة، صديق…"><datalist id="${pre}-rnames">${reimbNames().map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist></div>
      <div class="field"><label for="${pre}-ramt">المبلغ المسترد (${CUR_AR[cur || 'SAR']})</label><input id="${pre}-ramt" type="text" inputmode="decimal" value="${amt ? esc(amt) : ''}" placeholder="كامل المبلغ"></div></div>` : ''}`;
export const lineSelect = (sel, attrs, withSections) => `<select ${attrs}>${withSections ? '<option value="">كل البنود</option><option value="__none" ' + (sel === '__none' ? 'selected' : '') + '>⚠ بدون بند</option>' : '<option value="">— بدون بند —</option>'}${sections().map((sec) => `<optgroup label="${esc(secIcon(sec) + ' ' + sec)}">${withSections ? `<option value="sec:${esc(sec)}" ${sel === 'sec:' + sec ? 'selected' : ''}>كل ${esc(sec)}</option>` : ''}${state.profile.lines.filter((l) => l.s === sec).map((l) => `<option value="${esc(l.k)}" ${l.k === sel ? 'selected' : ''}>${esc(l.n)}</option>`).join('')}</optgroup>`).join('')}</select>`;

export function periodBar() {
  const p = periodAt(state.offset);
  return `<div class="period">
      <button class="iconbtn" data-act="prev" aria-label="الشهر السابق">›</button>
      <div class="label">${esc(periodLabel(p))}${state.offset ? ' <button class="link small" data-act="today">العودة لهذا الشهر</button>' : ''}</div>
      <button class="iconbtn" data-act="next" aria-label="الشهر التالي" ${state.offset >= 3 ? 'disabled' : ''}>‹</button>
    </div>`;
}

export function banners() {
  let h = '';
  h += inboxBanner() + silenceBanner();
  if (state.storageFull) h += `<div class="banner bad"><span><b>آخر تعديلاتك لم تُحفظ على هذا الجهاز</b> لأن مساحة التخزين ممتلئة. احفظ نسخة احتياطية من الإعدادات ⚙ الآن.</span><button class="btn" data-go="settings" style="padding:8px 14px">الإعدادات</button></div>`;
  if (state.migrated) h += `<div class="banner sample"><span><b>تم الانتقال للإصدار الجديد.</b> نُقلت كل عملياتك، ونسخة الإصدار القديم باقية على جهازك كما هي.</span><button class="btn ghost" data-act="dismiss-migrated" style="padding:6px 12px">تمام</button></div>`;
  if (isSample()) h += `<div class="banner sample"><span><b>هذه بيانات توضيحية</b>. ستختفي عند إضافة أول عملية لك.</span><button class="btn" data-go="add" style="padding:8px 14px">أضف أول عملية</button></div>`;
  if (Native && !nativeSmsOn()) h += `<div class="banner sample"><span><b>فعّل قراءة رسائل البنك تلقائياً</b> ليسجّل التطبيق عملياتك بنفسه.</span><button class="btn" data-act="sms-enable" style="padding:8px 14px">تفعيل</button></div>`;
  return h;
}

export function amountHtml(t) {
  const sign = t.type === 'income' ? '+' : '';
  const egp = t.cur === 'EGP' ? `<span class="src">${sign}${curTxt(t.orig, 'EGP', 0)}</span>` : '';
  return `<span class="a ${t.type === 'income' ? 'in' : t.type === 'internal' ? 'moved' : ''}">${sign}${fmt(t.amount)}</span>${egp}`;
}
export function txRow(t) {
  const k = lineOf(t), L = LINE()[k], w = walletOf(t);
  if (isSplit(t)) return splitRow(t);
  const moved = t.type === 'internal';
  const icon = moved ? CAT.internal.icon : t.type === 'income' ? (CAT[t.cat] || CAT.income_other).icon : L ? secIcon(L.s) : '❔';
  const title = t.merchant || (moved ? CAT.internal.name : L ? L.n : t.type === 'income' ? (CAT[t.cat] || CAT.income_other).name : 'بدون وصف');
  const sub = [moved ? 'بين حساباتك · لا يُحسب' : t.type === 'income' ? (CAT[t.cat] || CAT.income_other).name : L ? (t.line === undefined ? '✨ ' : '') + L.s + ' › ' + L.n : '⚠ بدون بند', fmtDate(parseIso(t.date), { hour: 'numeric', minute: '2-digit' }), w.n].filter(Boolean).join(' · ');
  return `<button class="tx ${w.budget === false ? 'saving' : ''}" data-edit="${esc(t.id)}">
      <span class="ic" aria-hidden="true">${icon}</span>
      <span style="min-width:0"><span class="t1" style="display:block">${esc(title)}</span><span class="t2" style="display:block">${esc(sub)}</span></span>
      <span>${amountHtml(t)}${w.budget === false ? '<span class="src">من المدخرات</span>' : ''}</span>
    </button>`;
}

export function splitRow(t) {
  const ps = partsOf(t), w = walletOf(t), named = ps.filter((x) => x.line).map((x) => lineName(x.line));
  const rest = ps.find((x) => !x.line);
  return `<button class="tx ${w.budget === false ? 'saving' : ''}" data-edit="${esc(t.id)}">
      <span class="ic" aria-hidden="true">🔀</span>
      <span style="min-width:0"><span class="t1" style="display:block">${esc(t.merchant || 'عملية مقسّمة')}</span><span class="t2" style="display:block">مقسّمة على ${fmt(named.length, 0)} بنود: ${esc(named.slice(0, 3).join('، '))}${named.length > 3 ? '…' : ''}${rest ? ' · ⚠ باقي ' + amtCur(rest.orig, t.cur) : ''} · ${esc(w.n)}</span></span>
      <span>${amountHtml(t)}${w.budget === false ? '<span class="src">من المدخرات</span>' : ''}</span>
    </button>`;
}

export function sectionBars(tt, limit) {
  const rows = Object.entries(tt.bySec).sort((a, b) => b[1] - a[1]);
  if (tt.unassigned) rows.push(['__none', tt.unassigned]);
  if (!rows.length) return '<div class="empty">لا توجد مصروفات في هذا الشهر</div>';
  const plans = dict(); state.profile.lines.forEach((l) => (plans[l.s] = (plans[l.s] || 0) + planOf(l)));
  const max = Math.max(...rows.map((r) => Math.max(r[1], plans[r[0]] || 0)));
  return '<div class="cats">' + rows.slice(0, limit || rows.length).map(([s, v]) => {
    const p = plans[s] || 0, over = p && v > p;
    return `<button class="catrow plain" data-filter-line="${s === '__none' ? '__none' : 'sec:' + esc(s)}"><span class="ic" aria-hidden="true">${s === '__none' ? '❔' : secIcon(s)}</span><span class="nm">${s === '__none' ? 'بدون بند' : esc(s)}</span><span class="amt ${over ? 'delta-up' : ''}">${fmt(v, 0)}</span>
        <span class="bar"><i class="${over ? 'bad' : ''}" style="width:${((v / max) * 100).toFixed(1)}%"></i>${p ? `<b class="planmark" style="inset-inline-start:${Math.min(100, (p / max) * 100).toFixed(1)}%"></b>` : ''}</span>
        <span class="meta">${s === '__none' ? 'اضغط لتوزيعها على بنودها' : p ? 'المخطط ' + fmt(p, 0) + (over ? ' · تجاوز ' + fmt(v - p, 0) : ' · متبقي ' + fmt(p - v, 0)) : 'غير مخطط له'}</span></button>`;
  }).join('') + '</div>';
}

export function overCard(tt) {
  const over = state.profile.lines.map((l) => ({ l, p: planOf(l), a: tt.byLine[l.k] || 0 })).filter((x) => x.a > x.p + 0.5).sort((a, b) => (b.a - b.p) - (a.a - a.p)).slice(0, 5);
  if (!over.length) return '';
  return `<div class="card"><h2>تجاوزت الخطة <button class="link" data-go="reports">الخطة كاملة</button></h2><div class="cats">
      ${over.map((x) => `<button class="catrow plain" data-filter-line="${esc(x.l.k)}"><span class="ic" aria-hidden="true">⚠</span><span class="nm">${esc(x.l.n)} <span class="small muted">${esc(x.l.s)}</span></span><span class="amt delta-up">+${fmt(x.a - x.p, 0)}</span>
      <span class="meta">${x.p ? 'صرفت ' + fmt(x.a, 0) + ' من مخطط ' + fmt(x.p, 0) : 'غير مخطط له · ' + fmt(x.a, 0) + ' ر.س'}</span></button>`).join('')}</div></div>`;
}

export function surplusNote(rem) {
  const s = surplusFor();
  if (!s) return '';
  const d = surplusTarget();
  return `<div class="surplus-note">🎯 <b>${moneyTxt(s, 0)}</b> مخصصة ${d && d.target ? 'لـ«' + esc(d.name) + '»' : 'لسداد ' + esc(d ? d.name : 'الديون')} · المتاح لك للصرف <b class="${rem - s < 0 ? 'delta-up' : ''}">${moneyTxt(rem - s, 0)}</b></div>`;
}

export function bmSelect(t, attrs) {
  const own = periodOfDate(t.date), prev = periodOfDate(iso(new Date(own.start.getTime() - 86400000))), next = periodOfDate(own.e);
  const opt = (v, label) => `<option value="${v}" ${(t.bm || '') === v ? 'selected' : ''}>${esc(label)}</option>`;
  return `<select ${attrs}>${opt('', 'حسب التاريخ (' + periodLabel(own) + ')')}${opt(periodKey(next), 'الشهر التالي: ' + periodLabel(next))}${opt(periodKey(prev), 'الشهر السابق: ' + periodLabel(prev))}</select>`;
}
