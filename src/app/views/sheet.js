// The bottom sheet: editing a transaction (with splits) and the tracking forms.
import { LINE, amtCur, debtLeft, lineName, lineOf, periodAt, periodKey, planOf, rate, realTxns, reimbOf, sections, toSar, walletOf, withSar } from '../model.js';
import { state } from '../state.js';
import { $, CAT, CUR_AR, INC_CATS, METHODS, esc, fmt, fmtDate, r2, toNum, ymDiff, parseIso } from '../util.js';
import { bmSelect, lineSelect, reimbFields } from './common.js';
import { accountSheet, isAccountSheet } from './account.js';
import { backupDiff } from '../../core/backup.js';

// ----- tracking forms (shown in the bottom sheet) -----
export const curSel = (id, v) => `<select id="${id}"><option value="SAR" ${v !== 'EGP' ? 'selected' : ''}>ريال</option><option value="EGP" ${v === 'EGP' ? 'selected' : ''}>جنيه</option></select>`;
export const fld = (id, label, val, extra) => `<div class="field"><label for="${id}">${label}</label><input id="${id}" type="text" ${extra || ''} value="${esc(val ?? '')}"></div>`;
export function modalHtml(m) {
  if (isAccountSheet(m.kind)) return accountSheet(m);
  const pr = state.profile, find = (arr) => (pr[arr] || []).find((x) => x.id === m.id) || {};
  const pkNow = periodKey(periodAt(0));
  const del = (kind) => (m.id ? (m.confirmDel ? `<button class="btn danger" data-act="m-del-yes">تأكيد الحذف</button>` : `<button class="btn ghost" data-act="m-del" style="color:var(--bad)">حذف</button>`) : '');
  let title = '', body = '';
  if (m.kind === 'debt-new' || m.kind === 'debt-edit') {
    const x = m.kind === 'debt-edit' ? find('debts') : { dir: m.dir, cur: 'SAR' };
    const dir = x.dir || m.dir;
    title = (m.id ? 'تعديل ' : 'إضافة ') + (dir === 'owe' ? 'دين عليّ' : 'مبلغ لي عند شخص');
    body = `${fld('m-name', dir === 'owe' ? 'لمن؟ (شخص أو جهة)' : 'عند مَن؟', x.name, 'dir="auto"')}
        <div class="row2">${fld('m-amount', m.id ? 'المبلغ الأصلي' : 'المبلغ', x.orig || x.amount, 'inputmode="decimal"')}<div class="field"><label for="m-cur">العملة</label>${curSel('m-cur', x.cur)}</div></div>
        ${fld('m-note', 'ملاحظة / مواعيد السداد', x.note, 'dir="auto"')}
        ${dir === 'owe' ? `<div class="field"><label for="m-line">يُخصم تلقائياً عند الصرف على بند (للأقساط)</label>${lineSelect(x.line || '', 'id="m-line"')}</div>` : ''}`;
  } else if (m.kind === 'debt-pay') {
    const x = find('debts');
    title = (x.dir === 'owe' ? 'دفعة لـ ' : 'استلمت من ') + x.name;
    body = `<p class="small muted" style="margin:0">المتبقي: ${withSar(debtLeft(x), x.cur)}</p>
        <div class="row2">${fld('m-amount', 'المبلغ (' + CUR_AR[x.cur] + ')', '', 'inputmode="decimal"')}<div class="field"><label for="m-wallet">${x.dir === 'owe' ? 'دفعت من' : 'استلمته في'}</label><select id="m-wallet">${pr.wallets.map((w) => `<option value="${esc(w.id)}">${esc(w.n)}</option>`).join('')}</select></div></div>
        ${x.line ? '<p class="small muted" style="margin:0">ستُسجَّل عملية على بنده وتُخصم من الدين تلقائياً.</p>'
          : `<label class="check"><input type="checkbox" id="m-record" ${x.kind === 'card' ? '' : 'checked'}> سجّلها أيضاً ${x.dir === 'owe' ? 'كمصروف' : 'كدخل'} في عملياتي</label>${x.kind === 'card' ? '<p class="small muted" style="margin:0">سداد البطاقة لا يُسجَّل كمصروف، لأن مشتريات البطاقة مسجلة أصلاً.</p>' : ''}`}`;
  } else if (m.kind === 'debt-update') {
    const x = find('debts');
    title = 'تحديث رصيد ' + x.name;
    body = `<p class="small muted" style="margin:0">اكتب المبلغ المتبقي الآن كما في تطبيق البنك أو حسب اتفاقكم.</p>${fld('m-amount', 'المتبقي الآن (' + CUR_AR[x.cur] + ')', debtLeft(x), 'inputmode="decimal"')}`;
  } else if (m.kind === 'jam-new' || m.kind === 'jam-edit') {
    const j = m.id ? find('jams') : { cur: 'SAR', start: pkNow, turns: 10, myTurn: 1 };
    title = m.id ? 'تعديل الجمعية' : 'جمعية جديدة';
    body = `${fld('m-name', 'اسم الجمعية', j.name, 'dir="auto"')}
        <div class="row2">${fld('m-amount', 'القسط الشهري', j.monthly, 'inputmode="decimal"')}<div class="field"><label for="m-cur">العملة</label>${curSel('m-cur', j.cur)}</div></div>
        <div class="row2">${fld('m-turns', 'عدد الأدوار', j.turns, 'inputmode="numeric"')}${fld('m-my', 'رقم دوري', j.myTurn, 'inputmode="numeric"')}</div>
        <div class="row2"><div class="field"><label for="m-start">شهر الدور الأول</label><input id="m-start" type="month" value="${esc(j.start)}"></div>${fld('m-payout', 'مبلغ القبض (اختياري)', j.payout, 'inputmode="decimal" placeholder="القسط × الأدوار"')}</div>
        <div class="field"><label for="m-line">بند الدفع في الخطة</label>${lineSelect(j.line || '', 'id="m-line"')}</div>
        ${m.id ? `<label class="check"><input type="checkbox" id="m-received" ${j.received ? 'checked' : ''}> استلمت دوري</label>` : ''}`;
  } else if (m.kind === 'bill-new' || m.kind === 'bill-edit') {
    const b = m.id ? find('bills') : { cur: 'SAR', day: 1 };
    title = m.id ? 'تعديل الالتزام' : 'التزام شهري جديد';
    body = `${fld('m-name', 'الاسم', b.name, 'dir="auto" placeholder="مثلاً: قسط السيارة"')}
        <div class="row2">${fld('m-amount', 'المبلغ الشهري', b.amount, 'inputmode="decimal"')}<div class="field"><label for="m-cur">العملة</label>${curSel('m-cur', b.cur)}</div></div>
        <div class="row2">${fld('m-day', 'يوم الاستحقاق', b.day, 'inputmode="numeric"')}${fld('m-left', 'أقساط باقية بدءاً من ' + fmtDate(periodAt(state.offset).end, { month: 'long' }) + ' (اختياري)', b.left && b.from ? Math.max(0, b.left - ymDiff(b.from, periodKey(periodAt(state.offset)))) : b.left, 'inputmode="numeric"')}</div>
        <div class="field"><label for="m-line">البند في الخطة (يُعلَّم مدفوعاً تلقائياً)</label>${lineSelect(b.line || '', 'id="m-line"')}</div>`;
  } else if (m.kind === 'goal-new' || m.kind === 'goal-edit') {
    const g = m.id ? find('goals') : { cur: 'SAR', saved: 0 };
    title = m.id ? 'تعديل الهدف' : 'هدف جديد';
    body = `${fld('m-name', 'الهدف', g.name, 'dir="auto" placeholder="مثلاً: صندوق طوارئ"')}
        <div class="row2">${fld('m-amount', 'المبلغ المطلوب', g.target, 'inputmode="decimal"')}<div class="field"><label for="m-cur">العملة</label>${curSel('m-cur', g.cur)}</div></div>
        <div class="row2">${fld('m-saved', 'جمعت حتى الآن', g.saved, 'inputmode="decimal"')}<div class="field"><label for="m-deadline">بحلول</label><input id="m-deadline" type="month" value="${esc(g.deadline || '')}"></div></div>`;
  } else if (m.kind === 'reimb-get') {
    const t = realTxns().find((x) => x.id === m.id) || {}, r = reimbOf(t) || { left: 0, from: '' };
    title = 'استلمت من ' + r.from;
    body = `<p class="small muted" style="margin:0">عن: ${esc(t.merchant || lineName(lineOf(t)) || '—')} · الباقي ${amtCur(r.left, t.cur)}. يُسجَّل المبلغ دخلاً تلقائياً.</p>
        <div class="row2">${fld('m-amount', 'المبلغ (' + CUR_AR[t.cur || 'SAR'] + ')', r.left, 'inputmode="decimal"')}<div class="field"><label for="m-wallet">استلمته في</label><select id="m-wallet">${pr.wallets.map((w) => `<option value="${esc(w.id)}">${esc(w.n)}</option>`).join('')}</select></div></div>`;
  } else if (m.kind === 'goal-add') {
    const g = find('goals');
    title = 'إضافة مبلغ إلى «' + g.name + '»';
    body = fld('m-amount', 'المبلغ (' + CUR_AR[g.cur] + ')', '', 'inputmode="decimal"');
  } else if (m.kind === 'restore') {
    // What a backup file would change, shown before anything is touched.
    // The newest transaction in the file matters most: a file from weeks ago restores an old month-end picture.
    const b = m.backup, now = realTxns(), d = backupDiff(now, b);
    const day = (s, y) => fmtDate(parseIso(s), { day: 'numeric', month: 'long', ...(y ? { year: 'numeric' } : {}) });
    const oldDays = b.last ? Math.floor((Date.now() - parseIso(b.last)) / 86400000) : 0;
    const at = b.at && !isNaN(Date.parse(b.at)) ? fmtDate(new Date(b.at), { day: 'numeric', month: 'long', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
    const pf = b.profile, count = (n, one, many) => fmt(n, 0) + ' ' + (n === 1 ? one : many);
    // A restore replaces the plan, so a debt or commitment that is here but not in the file would go: name it first.
    const gone = pf ? ['debts', 'bills', 'jams', 'goals'].flatMap((k) => (state.profile[k] || []).filter((x) => !pf[k].some((y) => y.id === x.id || y.name === x.name))) : [];
    title = 'استعادة نسخة احتياطية';
    body = `<p class="small muted" style="margin:0">${at ? 'نسخة بتاريخ ' + esc(at) + '. ' : ''}لن يتغير شيء قبل أن تضغط «استعادة».</p>
        <ul class="restore">
          <li>العمليات في الملف: <b class="num">${fmt(b.txns.length, 0)}</b>${b.last ? '، آخرها بتاريخ <b>' + esc(day(b.last, true)) + '</b>' : ''}</li>
          ${oldDays > 7 ? `<li class="delta-up">⚠ آخر عملية فيه قبل ${fmt(oldDays, 0)} يوماً، فلن يظهر ما سُجّل بعدها. إن كنت تنقل بياناتك الآن، فاحفظ نسخة جديدة من التطبيق القديم واستعدها بدلاً من هذا الملف.</li>` : ''}
          <li>الجديدة: <b class="num">${fmt(d.add.length, 0)}</b>${d.update.length ? ' · ستُحدَّث بما في الملف: <b class="num">' + fmt(d.update.length, 0) + '</b>' : ''}${d.same ? ' · موجودة كما هي: <b class="num">' + fmt(d.same, 0) + '</b>' : ''}. سيصبح عدد العمليات <b class="num">${fmt(now.length + d.add.length, 0)}</b>.</li>
          ${b.skipped ? `<li class="delta-up">⚠ ${count(b.skipped, 'سطر غير صالح سيُتجاهل', 'أسطر غير صالحة ستُتجاهل')}</li>` : ''}
          ${pf ? `<li>ستُستبدل الخطة والإعدادات بما في الملف: ${count(pf.lines.length, 'بند', 'بنود')}، ${count(pf.wallets.length, 'محفظة', 'محافظ')}، ${count(pf.debts.length, 'دين', 'ديون')}، ${count(pf.bills.length, 'التزام', 'التزامات')}، ${count(pf.jams.length, 'جمعية', 'جمعيات')}، ${count(pf.goals.length, 'هدف', 'أهداف')}.</li>`
            : '<li>الملف لا يحتوي على الخطة والإعدادات — ستُضاف العمليات فقط.</li>'}
          ${gone.length ? `<li class="delta-up">⚠ عندك الآن وليس في الملف، وسيُحذف: ${gone.slice(0, 5).map((x) => '<bdi>' + esc(x.name) + '</bdi>').join('، ')}${gone.length > 5 ? '، و' + fmt(gone.length - 5, 0) + ' غيرها' : ''}.</li>` : ''}
        </ul>`;
  }
  const canDel = /-edit$/.test(m.kind);
  return `<div class="sheet-bg" data-act="close-sheet"><div class="sheet" role="dialog" aria-modal="true" aria-labelledby="m-title">
      <h3><span id="m-title">${esc(title)}</span><button class="iconbtn" data-act="close-sheet" aria-label="إغلاق">✕</button></h3>
      ${body}
      <div class="btns"><button class="btn" data-act="m-save" style="flex:1">${m.kind === 'restore' ? 'استعادة' : 'حفظ'}</button>${canDel ? del() : m.kind === 'restore' ? '<button class="btn ghost" data-act="close-sheet">إلغاء</button>' : ''}</div>
    </div></div>`;
}

// Focus: a sheet that opens takes it (so a screen reader announces it and Tab stays inside), a redraw keeps it on
// the same field, and closing gives it back to the button that opened the sheet.
let opener = null;
export function renderSheet() {
  const host = $('#sheet'), wasOpen = !host.hidden;
  const focusedId = wasOpen && host.contains(document.activeElement) ? document.activeElement.id : '';
  drawSheet(host);
  if (host.hidden) {
    if (wasOpen && opener && document.contains(opener)) opener.focus({ preventScroll: true });
    opener = null;
    return;
  }
  const dialog = host.querySelector('[role="dialog"]');
  if (dialog) dialog.setAttribute('tabindex', '-1');
  if (!wasOpen) { opener = document.activeElement; if (dialog) dialog.focus({ preventScroll: true }); }
  else if (focusedId) {
    const again = document.getElementById(focusedId);
    if (again && host.contains(again)) again.focus({ preventScroll: true });
  }
}

// Tab and Shift+Tab go round the open sheet instead of leaving it.
export function trapTab(ev) {
  const host = $('#sheet');
  if (host.hidden) return;
  const items = [...host.querySelectorAll('button, input, select, textarea, [href]')].filter((el) => !el.disabled && el.offsetParent !== null);
  if (!items.length) return;
  const first = items[0], last = items[items.length - 1], inside = host.contains(document.activeElement);
  if (ev.shiftKey && (document.activeElement === first || !inside)) { last.focus(); ev.preventDefault(); }
  else if (!ev.shiftKey && (document.activeElement === last || !inside)) { first.focus(); ev.preventDefault(); }
}

function drawSheet(host) {
  if (state.modal) { host.hidden = false; host.innerHTML = modalHtml(state.modal); return; }
  const e = state.editing;
  if (!e) { host.hidden = true; host.innerHTML = ''; return; }
  host.hidden = false;
  const t = e.t;
  const k = t.line !== undefined ? t.line : lineOf(t);
  host.innerHTML = `<div class="sheet-bg" data-act="close-sheet"><div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sh-title">
      <h3><span id="sh-title">${t.sample ? 'عملية توضيحية' : 'تعديل العملية'}</span><button class="iconbtn" data-act="close-sheet" aria-label="إغلاق">✕</button></h3>
      ${t.sample ? '<div class="banner sample small">هذه عملية توضيحية ولا يمكن تعديلها.</div>' : ''}
      <div class="segs"><button class="seg" data-etype="expense" aria-pressed="${t.type === 'expense'}">مصروف</button><button class="seg" data-etype="income" aria-pressed="${t.type === 'income'}">دخل</button><button class="seg" data-etype="internal" aria-pressed="${t.type === 'internal'}">${CAT.internal.name}</button></div>
      <div class="row2">
        <div class="field"><label for="e-amount">المبلغ</label><input id="e-amount" type="text" inputmode="decimal" value="${esc(t.cur === 'EGP' ? t.orig : t.amount)}"></div>
        <div class="field"><label for="e-cur">العملة</label><select id="e-cur"><option value="SAR" ${t.cur !== 'EGP' ? 'selected' : ''}>ريال</option><option value="EGP" ${t.cur === 'EGP' ? 'selected' : ''}>جنيه</option></select></div>
      </div>
      ${t.type === 'internal' ? '<p class="small muted" style="margin:0">تحويل بين حساباتك (مثل شحن STC Bank من بطاقة الراجحي) — لا يُحسب في الصرف ولا في الدخل.</p>'
        : t.type === 'expense' && e.split ? splitEditor(t) : t.type === 'expense' ? `<div class="field"><label for="e-line">البند</label>${lineSelect(k, 'id="e-line"')}</div>
      <button type="button" class="btn ghost small-btn" data-act="split-on" style="justify-self:start">🔀 تقسيم على أكثر من بند</button>`
        : `<div class="field"><label for="e-inc">نوع الدخل</label><select id="e-inc">${INC_CATS.map((c) => `<option value="${c.id}" ${t.cat === c.id ? 'selected' : ''}>${c.icon} ${esc(c.name)}</option>`).join('')}</select></div>
         ${t.cat === 'refund' ? `<div class="field"><label for="e-line">يُخصم من بند</label>${lineSelect(k, 'id="e-line"')}</div>` : ''}`}
      <div class="row2">
        <div class="field"><label for="e-wallet">${t.type === 'income' ? 'استلمته في' : 'دفعت من'}</label><select id="e-wallet">${state.profile.wallets.map((w) => `<option value="${esc(w.id)}" ${walletOf(t).id === w.id ? 'selected' : ''}>${esc(w.n)}</option>`).join('')}</select></div>
        <div class="field"><label for="e-method">طريقة الدفع</label><select id="e-method">${(METHODS.includes(t.method || '') ? METHODS : [t.method, ...METHODS]).map((m) => `<option value="${esc(m)}" ${m === (t.method || '') ? 'selected' : ''}>${esc(m || '—')}</option>`).join('')}</select></div>
      </div>
      <div class="field"><label for="e-merchant">المتجر أو الوصف</label><input id="e-merchant" type="text" dir="auto" value="${esc(t.merchant)}"></div>
      <div class="row2">
        <div class="field"><label for="e-date">التاريخ والوقت</label><input id="e-date" type="datetime-local" value="${esc(t.date)}"></div>
        <div class="field"><label for="e-bm">يُحسب في شهر</label>${bmSelect(t, 'id="e-bm"')}</div>
      </div>
      <div class="field"><label for="e-note">ملاحظة</label><input id="e-note" type="text" dir="auto" value="${esc(t.note || '')}"></div>
      ${t.type === 'expense' ? (() => { const r = reimbOf(t); const raw = t.reimb === true ? { from: 'الشركة', amt: t.orig ?? t.amount } : t.reimb || {}; return reimbFields('e', !!t.reimb, raw.from, raw.amt, t.cur) + (r && r.got ? `<div class="small muted">استلمت ${amtCur(r.got, t.cur)}${r.left ? ' · باقي ' + amtCur(r.left, t.cur) : ' · ✓ اكتمل'} <button class="linkbtn" data-act="reimb-undo" data-id="${esc(t.id)}">تراجع عن الاستلام</button></div>` : ''); })() : ''}
      ${t.merchant ? `<label class="check"><input type="checkbox" id="e-remember"> ${t.type === 'internal' ? `اعتبر كل عمليات «${esc(t.merchant)}» بين حساباتي` : `${t.type === 'income' ? 'طبّق نفس نوع الدخل' : 'طبّق نفس البند'} على كل عمليات «${esc(t.merchant)}»`}</label>` : ''}
      ${t.raw ? `<details><summary class="small muted">نص الرسالة الأصلية</summary><div class="small muted" dir="auto" style="white-space:pre-line">${esc(t.raw)}</div></details>` : ''}
      ${t.sample ? '' : `<div class="btns"><button class="btn" data-act="save-edit" style="flex:1">حفظ</button>
      ${e.confirmDel ? '<button class="btn danger" data-act="del-yes">تأكيد الحذف</button>' : '<button class="btn ghost" data-act="del" style="color:var(--bad)">حذف</button>'}</div>`}
    </div></div>`;
}
export function splitEditor(t) {
  const rows = t.splits || [];
  const total = t.orig ?? t.amount, used = rows.reduce((a, sp) => a + (sp.amt || 0), 0), rest = r2(total - used);
  const secs = sections().filter((x) => state.profile.lines.some((l) => l.s === x && planOf(l) > 0));
  const first = rows.find((sp) => sp.line && LINE()[sp.line]);
  const guessSec = first ? LINE()[first.line].s : t.cur === 'EGP' && secs.includes('مصر') ? 'مصر' : secs[0];
  return `<div class="splitbox">
      <div class="tm-row"><b>🔀 تقسيم العملية</b><button type="button" class="link" data-act="split-off">إلغاء التقسيم</button></div>
      <p class="small muted" style="margin:0">عملية واحدة من البنك، موزعة على بنودها. المبالغ ${t.cur === 'EGP' ? 'بالجنيه' : 'بالريال'}.</p>
      <div class="splitfill"><select id="sp-sec" aria-label="القسم">${secs.map((x) => `<option ${x === guessSec ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select><button type="button" class="btn ghost small-btn" data-act="split-fill">املأ من خطة القسم</button></div>
      ${rows.map((sp, i) => `<div class="splitrow">${lineSelect(sp.line || '', `id="sp-l-${i}" aria-label="البند"`)}
      <input id="sp-a-${i}" type="text" inputmode="decimal" aria-label="المبلغ" value="${sp.amt ? esc(r2(sp.amt)) : ''}" placeholder="0">
      <button type="button" class="iconbtn sm" data-splitdel="${i}" aria-label="حذف السطر">✕</button>
      <input id="sp-n-${i}" type="text" dir="auto" class="splitnote" aria-label="ملاحظة" placeholder="ملاحظة (اختياري)" value="${esc(sp.note || '')}"></div>`).join('')}
      <div class="btns"><button type="button" class="btn ghost small-btn" data-act="split-add">＋ بند</button>${rest > 0.009 && rows.length ? `<button type="button" class="btn ghost small-btn" data-act="split-rest">ضع الباقي في آخر بند</button>` : ''}</div>
      <div class="distfoot"><span>الإجمالي ${amtCur(total, t.cur)}</span><span class="${Math.abs(rest) < 0.01 ? 'delta-down' : 'delta-up'}">${Math.abs(rest) < 0.01 ? '✓ موزعة بالكامل' : rest > 0 ? 'غير موزع ' + amtCur(rest, t.cur) : 'زيادة ' + amtCur(-rest, t.cur)}</span></div>
    </div>`;
}
export function readSplits() {
  const t = state.editing.t;
  if (!state.editing.split) return t.splits;
  return (t.splits || []).map((sp, i) => ({ line: $('#sp-l-' + i) ? $('#sp-l-' + i).value : sp.line, amt: $('#sp-a-' + i) ? toNum($('#sp-a-' + i).value) || 0 : sp.amt, note: $('#sp-n-' + i) ? $('#sp-n-' + i).value.trim() : sp.note || '' }));
}
export function readEditForm() {
  const t = state.editing.t;
  if (state.editing.split) t.splits = readSplits();
  const amt = toNum($('#e-amount').value), cur = $('#e-cur').value;
  return { ...t, cur, orig: isNaN(amt) ? t.orig : amt, amount: isNaN(amt) ? t.amount : r2(toSar(amt, cur)), rate: cur === 'EGP' ? rate() : undefined,
    line: $('#e-line') ? $('#e-line').value : t.line, cat: $('#e-inc') ? $('#e-inc').value : t.cat, wallet: $('#e-wallet').value, method: $('#e-method').value,
    merchant: $('#e-merchant').value, date: $('#e-date').value || t.date, bm: $('#e-bm').value, note: $('#e-note').value,
    reimb: !$('#e-reimb') ? t.reimb : !$('#e-reimb').checked ? undefined
      : { from: ($('#e-rfrom') && $('#e-rfrom').value.trim()) || (t.reimb && t.reimb.from) || 'الشركة', amt: $('#e-ramt') && toNum($('#e-ramt').value) > 0 ? toNum($('#e-ramt').value) : (t.reimb && t.reimb.amt) || (isNaN(toNum($('#e-amount').value)) ? t.orig : toNum($('#e-amount').value)) } };
}
