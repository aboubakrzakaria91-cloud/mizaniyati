// الإعدادات ⚙: month and salary settings, wallets, plan lines, SMS reading, export and backup.
import { Native, nativeSmsOn } from '../android.js';
import { planOf, planTotal, rate, realTxns, secIcon, sections, startDay, surplusFor, walletBalance } from '../model.js';
import { state } from '../state.js';
import { Device } from '../store.js';
import { accountCards } from './account.js';
import { CUR_AR, TYPE_AR, curTxt, esc, fmt, fmtDate, moneyTxt, r2, ymName } from '../util.js';

export function renderSettings(el) {
  const pr = state.profile;
  const days = Array.from({ length: 28 }, (_, i) => i + 1);
  const nl = state.newLine;
  const TYPES = Object.keys(TYPE_AR);
  el.innerHTML = `${accountCards()}
    <div class="card" style="display:grid;gap:12px"><h2 style="margin:0">الشهر والراتب</h2>
      <div class="row2">
        <div class="field"><label for="s-income">الراتب الشهري المخطط (ر.س)</label><input id="s-income" type="text" inputmode="decimal" value="${esc(pr.planIncome)}"></div>
        <div class="field"><label for="s-rate">سعر الريال بالجنيه</label><input id="s-rate" type="text" inputmode="decimal" value="${esc(rate())}"></div>
      </div>
      <div class="row2">
        <div class="field"><label for="s-start">يبدأ الشهر يوم</label><select id="s-start">${days.map((d) => `<option value="${d}" ${d === startDay() ? 'selected' : ''}>${d === 1 ? '1 (بداية الشهر)' : d}</option>`).join('')}</select></div>
        <div class="field"><label for="s-early">الراتب المبكر</label><select id="s-early"><option value="on" ${pr.earlySalary !== false ? 'selected' : ''}>يُحسب للشهر التالي</option><option value="off" ${pr.earlySalary === false ? 'selected' : ''}>حسب تاريخه</option></select></div>
      </div>
      <div class="row2">
        <div class="field"><label for="s-surplus">مبلغ شهري للسداد أو الادخار (ر.س)</label><input id="s-surplus" type="text" inputmode="decimal" value="${pr.surplusAuto ? '' : pr.surplus ? esc(pr.surplus) : ''}" placeholder="${pr.surplusAuto ? 'تلقائي: ' + fmt(surplusFor(), 0) : '0'}" ${pr.surplusAuto ? 'disabled' : ''}>
          <label class="check small"><input type="checkbox" id="s-sauto" ${pr.surplusAuto ? 'checked' : ''}> تلقائي: كل ما يتبقى بعد الخطة</label></div>
        <div class="field"><label for="s-sdebt">يذهب إلى</label><select id="s-sdebt"><option value="">—</option>${(pr.debts || []).filter((x) => x.dir === 'owe').map((x) => `<option value="${esc(x.id)}" ${pr.surplusDebt === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}${(pr.goals || []).map((x) => `<option value="${esc(x.id)}" ${pr.surplusDebt === x.id ? 'selected' : ''}>⭐ ${esc(x.name)}</option>`).join('')}</select></div>
      </div>
      <div class="field"><label for="s-mesec">قسمي الشخصي (لاقتراح البنود)</label><select id="s-mesec">${sections().map((x) => `<option ${x === (pr.meSec || 'شخصي') ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></div>
      <p class="small muted" style="margin:0">الراتب الذي يصل في آخر 7 أيام من الشهر يُحسب للشهر التالي. ويمكنك نقل أي عملية لشهر آخر من شاشة تعديلها.</p>
      <div class="field"><span class="lbl">شكل الأرقام</span><div class="segs"><button class="seg" data-digits="latn" aria-pressed="${pr.digits !== 'arab'}">123</button><button class="seg" data-digits="arab" aria-pressed="${pr.digits === 'arab'}">١٢٣</button></div></div>
    </div>

    <details class="card" ${state.openSet === 'wallets' ? 'open' : ''} data-set="wallets"><summary>المحافظ ومصادر الفلوس</summary>
      <p class="small muted" style="margin-top:0">كل عملية تُدفع من محفظة. المحافظ «من الراتب» تُخصم من ميزانية الشهر، أما «لا تُخصم» مثل المدخرات فتُسجَّل في إجمالي صرفك فقط. اكتب الرصيد الافتتاحي ليظهر لك الرصيد الحالي.</p>
      <div class="wallets">${pr.wallets.map((w, i) => `<div class="wallet">
      <div class="row2"><div class="field"><label for="w-n-${i}">الاسم</label><input id="w-n-${i}" type="text" dir="auto" data-wallet="${esc(w.id)}" data-wf="n" value="${esc(w.n)}"></div>
        <div class="field"><label for="w-o-${i}">الرصيد الافتتاحي (${CUR_AR[w.cur]})</label><input id="w-o-${i}" type="text" inputmode="decimal" data-wallet="${esc(w.id)}" data-wf="open" value="${w.open ? esc(w.open) : ''}" placeholder="0"></div></div>
      <div class="row2"><div class="field"><label for="w-c-${i}">العملة</label><select id="w-c-${i}" data-wallet="${esc(w.id)}" data-wf="cur"><option value="SAR" ${w.cur === 'SAR' ? 'selected' : ''}>ريال</option><option value="EGP" ${w.cur === 'EGP' ? 'selected' : ''}>جنيه</option></select></div>
        <div class="field"><label for="w-b-${i}">من الراتب؟</label><select id="w-b-${i}" data-wallet="${esc(w.id)}" data-wf="budget"><option value="1" ${w.budget !== false ? 'selected' : ''}>نعم، تُخصم من الراتب</option><option value="0" ${w.budget === false ? 'selected' : ''}>لا تُخصم (مدخرات)</option></select></div></div>
      <div class="wallet-foot"><span>الرصيد الحالي: <b class="num">${curTxt(walletBalance(w), w.cur, 0)}</b></span>${w.id !== 'bank' ? `<button class="btn ghost small-btn" data-delwallet="${esc(w.id)}" style="color:var(--bad)">حذف</button>` : ''}</div>
    </div>`).join('')}</div>
      <button class="btn ghost" data-act="add-wallet">＋ محفظة جديدة</button>
    </details>

    <details class="card" ${state.openSet === 'lines' ? 'open' : ''} data-set="lines"><summary>البنود والخطة الشهرية</summary>
      <p class="small muted" style="margin-top:0">نفس بنود ملف الإكسيل. عدّل المبلغ المخطط لكل بند، وبنود مصر تُكتب بالجنيه وتتحول للريال تلقائياً. إجمالي الخطة الآن: <b>${moneyTxt(planTotal(), 0)}</b> من راتب ${moneyTxt(pr.planIncome || 0, 0)}.</p>
      <div class="btns" style="margin-bottom:10px"><button class="btn ghost" data-act="plan-suggest">اقترح الخطة من صرف الشهر السابق</button></div>
      ${sections().map((sec) => `<div class="secblock"><div class="sechead">${secIcon(sec)} ${esc(sec)} <span class="muted small">${fmt(state.profile.lines.filter((l) => l.s === sec).reduce((a, l) => a + planOf(l), 0), 0)} ر.س</span></div>
      ${state.profile.lines.map((l, i) => (l.s !== sec ? '' : `<div class="linerow">
          <span class="lname"><input type="text" dir="auto" aria-label="اسم البند" data-line="${esc(l.k)}" data-lf="n" value="${esc(l.n)}">${l.only ? `<span class="small muted">${esc(ymName(l.only))} فقط</span>` : l.every > 1 ? `<span class="small muted">كل ${fmt(l.every, 0)} أشهر · من ${esc(ymName(l.from))}</span>` : ''}</span>
          <select aria-label="النوع" data-line="${esc(l.k)}" data-lf="t">${TYPES.map((t) => `<option value="${t}" ${l.t === t ? 'selected' : ''}>${TYPE_AR[t]}</option>`).join('')}</select>
          <span class="planin"><input type="text" inputmode="decimal" aria-label="المخطط" data-line="${esc(l.k)}" data-lf="plan" value="${l.cur === 'EGP' ? (l.pe ? esc(l.pe) : '') : l.p ? esc(r2(l.p)) : ''}" placeholder="0"><span class="muted small">${CUR_AR[l.cur]}</span></span>
          ${state.confirmLine === l.k ? `<button class="btn danger small-btn" data-delline="${esc(l.k)}">تأكيد</button>` : `<button class="iconbtn sm" data-askdel="${esc(l.k)}" aria-label="حذف البند">✕</button>`}
        </div>`)).join('')}</div>`).join('')}
      <div class="newline">
        <div class="lbl" style="font-weight:600">＋ بند جديد</div>
        <div class="row2">
          <div class="field"><label for="nl-s">القسم</label><input id="nl-s" type="text" dir="auto" list="nl-secs" value="${esc(nl ? nl.s : '')}" placeholder="مثلاً: مصر"><datalist id="nl-secs">${sections().map((s) => `<option value="${esc(s)}"></option>`).join('')}</datalist></div>
          <div class="field"><label for="nl-n">اسم البند</label><input id="nl-n" type="text" dir="auto" value="${esc(nl ? nl.n : '')}" placeholder="مثلاً: مصاريف المدرسة"></div>
        </div>
        <div class="row2">
          <div class="field"><label for="nl-p">المبلغ المخطط</label><input id="nl-p" type="text" inputmode="decimal" placeholder="0"></div>
          <div class="field"><label for="nl-c">العملة / النوع</label><div class="row2 tight"><select id="nl-c"><option value="SAR">ريال</option><option value="EGP">جنيه</option></select><select id="nl-t">${TYPES.map((t) => `<option value="${t}">${TYPE_AR[t]}</option>`).join('')}</select></div></div>
        </div>
        <button class="btn" data-act="add-line">إضافة البند</button>
      </div>
    </details>

    ${Native ? `<div class="card" style="display:grid;gap:10px"><h2 style="margin:0">قراءة رسائل البنك تلقائياً</h2>
    ${nativeSmsOn() ? `<div class="pill good" style="justify-self:start">✓ مفعّلة</div>
      <p class="small muted" style="margin:0">يقرأ رسائل البنوك الجديدة كلما فتحت التطبيق.${Device.get('smsSyncedAt') ? ' آخر مزامنة: ' + esc(fmtDate(new Date(Device.get('smsSyncedAt')), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })) : ''}</p>
      <div class="btns"><button class="btn" data-act="sms-sync">مزامنة الآن</button><button class="btn ghost" data-act="sms-resync">إعادة فحص آخر 3 أشهر</button></div>`
    : `<button class="btn" data-act="sms-enable" style="justify-self:start">تفعيل القراءة التلقائية</button>`}</div>` : `
  <details class="card"><summary>تسجيل رسائل البنك بسرعة</summary>
    <ol class="steps">
      <li><b>آيفون:</b> اضغط مطولاً على رسالة البنك ← نسخ ← افتح التطبيق ← ＋ ← «من رسالة البنك» ← الصق.</li>
      <li><b>أندرويد:</b> ثبّت <a href="https://aboubakrzakaria91-cloud.github.io/mizaniyati/mizaniyati.apk" style="color:var(--accent);font-weight:600">تطبيق الأندرويد</a> ليقرأ الرسائل تلقائياً.</li>
    </ol>
  </details>`}

    <div class="card" style="display:grid;gap:10px"><h2 style="margin:0">ملف الإكسيل والبيانات</h2>
      <p class="small muted" style="margin:0">«تصدير Excel» يعطيك ملفاً أعمدته من A إلى I بنفس ترتيب ورقة «الحركات» في ملفك، فتلصقه من الصف 6 ويتحدث «اجمالي الدفع الفعلي». الصرف من المدخرات يُصدَّر بنوع «مصروف من المدخرات» فلا يُخصم من الراتب في الإكسيل.</p>
      <div class="btns"><button class="btn" data-act="export" ${realTxns().length ? '' : 'disabled'}>تصدير Excel</button><button class="btn ghost" data-act="backup" ${realTxns().length ? '' : 'disabled'}>حفظ نسخة احتياطية</button>
        <label class="btn ghost" for="restore-file" style="cursor:pointer">استعادة نسخة</label><input id="restore-file" type="file" accept=".json,application/json" hidden></div>
      <div class="small muted">عدد العمليات: ${fmt(realTxns().length, 0)}</div>
      <div>${state.confirmClear ? `<button class="btn danger" data-act="clear-yes">نعم، احذف كل العمليات</button> <button class="btn ghost" data-act="clear-no">إلغاء</button>` : `<button class="btn ghost" data-act="clear" ${realTxns().length ? '' : 'disabled'} style="color:var(--bad)">حذف كل العمليات</button>`}</div>
    </div>`;
}
