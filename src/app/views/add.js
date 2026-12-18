// إضافة: quick manual entry and pasting bank messages.
import { LINE, fromSar, lineFor, predictLine, rate, secIcon, sections, toSar } from '../model.js';
import { state } from '../state.js';
import { $, CAT, CUR_AR, INC_CATS, curTxt, esc, fmt, iso, moneyTxt, toNum, uid } from '../util.js';
import { lineSelect, reimbFields } from './common.js';
import { categorize } from '../../core/parser.js';

// ----- add -----
export const SMS_EXAMPLE = `شراء عبر نقاط البيع
بطاقة: 4521;مدى-ابل باي
مبلغ: SAR 86.75
لدى: PANDA
في: ${iso(new Date()).slice(0, 10)} 21:14`;

export function newDraft(kind) {
  const egp = kind === 'egp';
  const sav = state.profile.wallets.find((w) => w.budget === false && w.cur === 'EGP');
  return { k: uid(), type: kind === 'income' ? 'income' : 'expense', cur: egp ? 'EGP' : 'SAR', orig: '', line: '', sec: egp ? 'مصر' : '', inc: 'salary',
    wallet: egp && sav ? sav.id : 'bank', merchant: '', date: iso(new Date()), note: '', method: '' };
}
export function readDraft() {
  const d = state.draft; if (!d || !$('#d-amount') || $('#d-amount').dataset.dk !== String(d.k)) return; // never copy a previous form into a new draft
  d.orig = $('#d-amount').value; d.merchant = $('#d-merchant').value; d.date = $('#d-date').value || d.date; d.note = $('#d-note').value;
  if ($('#d-reimb')) d.reimb = $('#d-reimb').checked;
  if ($('#d-rfrom')) { d.rfrom = $('#d-rfrom').value.trim(); d.ramt = $('#d-ramt').value; }
}
export function convLine(d) {
  const n = toNum(d.orig);
  if (!(n > 0)) return d.cur === 'EGP' ? 'بسعر ' + fmt(rate(), 2) + ' جنيه للريال' : '';
  return d.cur === 'EGP' ? '= ' + moneyTxt(toSar(n, 'EGP')) + ' · بسعر ' + fmt(rate(), 2) : '= ' + curTxt(fromSar(n, 'EGP'), 'EGP', 0);
}
export function suggestLine(d) {
  if (d.type !== 'expense' || d.line) return '';
  const amount = toSar(toNum(d.orig) || 0, d.cur);
  if (!d.merchant.trim() && !(amount > 0)) return '';
  const cat = categorize(d.merchant, d.note, 'expense', state.profile.rules);
  return predictLine({ type: 'expense', merchant: d.merchant, note: d.note, cat, amount });
}
export function lineBox(d) {
  const secs = sections(), sug = suggestLine(d), sel = d.line || sug;
  const curSec = d.sec || (sel && LINE()[sel] ? LINE()[sel].s : secs[0]);
  return `<span class="lbl">البند ${sel && LINE()[sel] ? '· <b>' + esc(LINE()[sel].s + ' › ' + LINE()[sel].n) + '</b>' + (!d.line ? ' <span class="autotag">✨ اختاره التطبيق</span>' : '') : '<span class="muted">· اكتب الوصف والمبلغ وسيختار التطبيق البند</span>'}</span>
        <div class="chips scroll" role="group" aria-label="القسم">${secs.map((s) => `<button type="button" class="chip" data-dsec="${esc(s)}" aria-pressed="${s === curSec}">${secIcon(s)} ${esc(s)}</button>`).join('')}</div>
        <div class="chips" role="group" aria-label="البند">${state.profile.lines.filter((l) => l.s === curSec).map((l) => `<button type="button" class="chip ${!d.line && l.k === sug ? 'auto' : ''}" data-dline="${esc(l.k)}" aria-pressed="${sel === l.k}">${esc(l.n)}</button>`).join('')}</div>`;
}

export function renderAdd(el) {
  if (!state.draft) state.draft = newDraft();
  readDraft();
  const d = state.draft;
  const smsVal = $('#sms-in') ? $('#sms-in').value : '';
  el.innerHTML = `
    <div class="segs center" role="tablist" aria-label="طريقة الإضافة">
      <button class="seg" data-addmode="manual" aria-pressed="${state.addMode === 'manual'}">إدخال سريع</button>
      <button class="seg" data-addmode="sms" aria-pressed="${state.addMode === 'sms'}">من رسالة البنك</button>
    </div>
    ${state.addMode === 'sms' ? `
  <div class="card" style="display:grid;gap:10px">
    <h2 style="margin:0">الصق رسالة البنك</h2>
    <p class="small muted" style="margin:0">انسخ رسالة العملية والصقها هنا، ويمكن لصق عدة رسائل بينها سطر فارغ. يتعرف التطبيق على المبلغ والمتجر والتاريخ والبند.</p>
    <textarea id="sms-in" dir="auto" placeholder="الصق الرسالة هنا">${esc(smsVal)}</textarea>
    <div class="btns"><button class="btn" data-act="parse">قراءة الرسائل</button><button class="btn ghost" data-act="example">مثال</button><button class="btn ghost" data-act="clear-sms">مسح</button></div>
  </div>
  ${renderParsed()}` : `
  <div class="card form">
    <div class="segs center">
      <button class="seg" data-dtype="expense" aria-pressed="${d.type === 'expense'}">مصروف</button>
      <button class="seg" data-dtype="income" aria-pressed="${d.type === 'income'}">دخل</button>
    </div>
    <div class="amountbox">
      <input id="d-amount" data-dk="${esc(d.k)}" class="amount-in" type="text" inputmode="decimal" placeholder="0" value="${esc(d.orig)}" autocomplete="off" aria-label="المبلغ">
      <div class="segs center curseg" role="group" aria-label="العملة">
        <button class="seg" data-dcur="SAR" aria-pressed="${d.cur === 'SAR'}">ريال ر.س</button>
        <button class="seg" data-dcur="EGP" aria-pressed="${d.cur === 'EGP'}">جنيه ج.م</button>
      </div>
      <div class="conv" id="d-conv">${esc(convLine(d))}</div>
    </div>
    <div class="field"><label for="d-merchant">${d.type === 'income' ? 'المصدر' : 'على ماذا؟ (المتجر أو الوصف)'}</label><input id="d-merchant" type="text" dir="auto" placeholder="${d.type === 'income' ? 'مثلاً: راتب نوفمبر' : 'مثلاً: بنده، مصروف البيت، هدية'}" value="${esc(d.merchant)}"></div>
    ${d.type === 'expense' ? `
      <div class="field" id="d-linebox">${lineBox(d)}</div>` : `
      <div class="field"><span class="lbl">نوع الدخل</span><div class="chips">${INC_CATS.map((c) => `<button type="button" class="chip" data-dinc="${c.id}" aria-pressed="${d.inc === c.id}">${c.icon} ${esc(c.name)}</button>`).join('')}</div></div>`}
    <div class="field"><span class="lbl">${d.type === 'income' ? 'أين استلمته؟' : 'من أين دفعت؟'}</span>
      <div class="chips">${state.profile.wallets.map((w) => `<button type="button" class="chip" data-dwallet="${esc(w.id)}" aria-pressed="${d.wallet === w.id}">${esc(w.n)} <span class="muted small">${CUR_AR[w.cur]}${w.budget === false ? ' · لا يُخصم من الراتب' : ''}</span></button>`).join('')}</div>
    </div>
    <div class="row2">
      <div class="field"><label for="d-date">التاريخ</label><input id="d-date" type="datetime-local" value="${esc(d.date)}"></div>
      <div class="field"><span class="lbl">&nbsp;</span><div class="chips"><button type="button" class="chip" data-ddate="0">اليوم</button><button type="button" class="chip" data-ddate="1">أمس</button></div></div>
    </div>
    <div class="field"><label for="d-note">ملاحظة (اختياري)</label><input id="d-note" type="text" dir="auto" value="${esc(d.note)}"></div>
    ${d.type === 'expense' ? reimbFields('d', d.reimb, d.rfrom, d.ramt, d.cur) : ''}
    <div class="btns"><button class="btn big-btn" data-act="save-draft" style="flex:2">حفظ</button>${d.type === 'expense' ? '<button class="btn ghost big-btn" data-act="save-split-draft" style="flex:1">🔀 حفظ وتقسيم</button>' : ''}</div>
  </div>`}`;
}

export function renderParsed() {
  if (!state.parsed.length) return '';
  const n = state.parsed.filter((r) => r.ok && r.include).length;
  return `<div class="parsed">${state.parsed.map((r, i) => {
      if (!r.ok) return `<div class="pcard err"><div class="errline">${esc(r.error)}</div><div class="raw" dir="auto">${esc(r.raw)}</div></div>`;
      const k = r.line !== undefined ? r.line : lineFor({ type: r.type, merchant: r.merchant, cat: r.cat, amount: r.amount, note: '' });
      return `<div class="pcard ${r.include ? '' : 'off'}">
      <div class="head"><label class="check"><input type="checkbox" data-pinc="${i}" ${r.include ? 'checked' : ''}> ${r.type === 'income' ? 'دخل' : r.type === 'internal' ? CAT.internal.name : 'مصروف'}${r.bank ? ' · ' + esc(r.bank) : ''}</label>
        <span class="num" style="font-size:18px;${r.type === 'income' ? 'color:var(--income)' : r.type === 'internal' ? 'color:var(--muted)' : ''}">${r.type === 'income' ? '+' : ''}${fmt(r.amount)} <small class="muted">${esc(r.currency === 'SAR' ? 'ر.س' : r.currency)}</small></span></div>
      ${r.dup ? '<div class="warnline">⚠ هذه الرسالة مسجلة مسبقاً — لن تُحفظ مرتين إلا إذا فعّلتها</div>' : ''}
      ${r.confidence === 'low' ? '<div class="warnline">⚠ لا تبدو رسالة من البنك — راجعها قبل الحفظ</div>' : ''}
      ${r.type === 'internal' ? '<div class="small muted">تحويل بين حساباتك — لا يُحسب في الصرف ولا في الدخل.</div>' : ''}
      ${r.fee ? `<div class="small muted">المبلغ شامل رسوم البنك ${esc(fmt(r.fee, 2))} ر.س</div>` : ''}
      ${r.warnings.map((w) => `<div class="warnline">⚠ ${esc(w)}</div>`).join('')}
      <div class="row2">
        <div class="field"><label for="p-m-${i}">المتجر</label><input id="p-m-${i}" type="text" dir="auto" data-pf="merchant" data-pi="${i}" value="${esc(r.merchant)}"></div>
        <div class="field"><label for="p-a-${i}">المبلغ (ر.س)</label><input id="p-a-${i}" type="text" inputmode="decimal" data-pf="amount" data-pi="${i}" value="${esc(r.amount)}"></div>
      </div>
      ${r.type === 'expense' ? `<div class="field"><label for="p-l-${i}">البند</label>${lineSelect(k, `id="p-l-${i}" data-pf="line" data-pi="${i}"`)}</div>` : ''}
      <div class="raw" dir="auto">${esc(r.raw)}</div>
    </div>`;
    }).join('')}
    ${n ? `<button class="btn block" data-act="save-parsed">حفظ ${fmt(n, 0)} ${n === 1 ? 'عملية' : 'عمليات'}</button>` : ''}</div>`;
}
