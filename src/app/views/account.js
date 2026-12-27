// «الحساب والمزامنة»: signing this phone in (first setup, joining with a code, recovery), devices, the PIN and the
// lock, the iPhone link for bank messages, messages waiting for review, and data kept aside from before signing in.
// Each form opens in the bottom sheet; its main button runs save() below.
import { state } from '../state.js';
import { Device, SyncState, Aside, Store } from '../store.js';
import { api, guessDeviceName } from '../api.js';
import { Sync } from '../sync.js';
import { rememberPin, Lock } from '../lock.js';
import { addTxns, deleteTxn, realTxns } from '../model.js';
import { $, esc, fmt, fmtDate, moneyTxt, toast } from '../util.js';
import { smsToTxn } from '../../core/txn.js';

const APP_URL = () => location.origin;
const digits = (s) => String(s || '').replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).trim();
const val = (id) => ($('#' + id) ? $('#' + id).value.trim() : '');
const pinField = (id, label) => `<div class="field"><label for="${id}">${label}</label><input id="${id}" type="password" inputmode="numeric" pattern="[0-9]*" autocomplete="off" maxlength="8"></div>`;
// Fields keep what was typed (m.f) when the sheet redraws for an error or while waiting; PINs are typed again.
let typed = {};
const textField = (id, label, value, extra) => `<div class="field"><label for="${id}">${label}</label><input id="${id}" type="text" value="${esc(typed[id] ?? value ?? '')}" ${extra || ''}></div>`;
const codeField = (id, label) => textField(id, label, '', 'dir="ltr" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false"');
function keepTyped(m) {
  m.f = m.f || {};
  for (const id of ['a-code', 'a-name']) if ($('#' + id)) m.f[id] = $('#' + id).value;
}
const when = (ms) => (ms ? fmtDate(new Date(ms), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');
const copyBtn = (text, label) => `<button type="button" class="btn ghost small-btn" data-act="copy" data-copy="${esc(text)}">${label || 'نسخ'}</button>`;

export const SYNC_TEXT = { off: 'على هذا الجهاز فقط', syncing: 'يتزامن…', ok: 'متزامن ✓', offline: 'بانتظار الاتصال', error: 'تعذّرت المزامنة', signed_out: 'خرج هذا الجهاز' };

function pinOk(pin, again) {
  if (!/^\d{4,8}$/.test(pin)) return 'الرمز السري من 4 إلى 8 أرقام';
  if (again !== undefined && pin !== again) return 'الرمزان غير متطابقين';
  return '';
}

// ----- the cards in الإعدادات ⚙ -----
export function accountCards() {
  const acct = Device.get('account'), aside = Aside.get();
  let h = '';
  if (!acct) {
    const ready = state.server ? state.server.ready : null;
    h += `<div class="card acct"><h2>الحساب والمزامنة</h2>
      <p class="small muted" style="margin-top:0">بياناتك الآن على هذا الجهاز فقط. اربطه بحسابك لتُحفظ على الخادم، وتتزامن بين جوالاتك، وتصل رسائل البنك من الآيفون تلقائياً.</p>
      ${state.sync === 'signed_out' ? '<p class="warnline">خرج هذا الجهاز من الحساب. بياناته باقية هنا؛ اربطه من جديد لتعود المزامنة.</p>' : ''}
      <div class="btns">${ready === false ? '<button class="btn" data-modal="acct-setup">إعداد الحساب لأول مرة</button>'
        : `<button class="btn" data-modal="acct-join">ربط هذا الجهاز</button>${ready === null ? '<button class="btn ghost" data-modal="acct-setup">أول مرة؟ إعداد الحساب</button>' : ''}`}
        <button class="btn ghost" data-modal="acct-recover">لدي رمز استرداد</button></div></div>`;
  } else {
    const st = SyncState.data || {}, lockAfter = Device.get('lockAfter') ?? 5;
    const opts = [[0, 'فوراً'], [1, 'بعد دقيقة'], [5, 'بعد 5 دقائق'], [15, 'بعد 15 دقيقة'], [60, 'بعد ساعة'], [-1, 'لا تقفل']];
    h += `<div class="card acct"><h2>الحساب والمزامنة <span class="pill ${state.sync === 'ok' ? 'good' : state.sync === 'syncing' ? '' : 'warn'}">${esc(SYNC_TEXT[state.sync] || '')}</span></h2>
      <div class="small muted">هذا الجهاز: <b>${esc(acct.name)}</b> · آخر مزامنة: ${esc(when(st.lastOk))}</div>
      ${state.sync === 'error' && state.syncError ? `<p class="warnline">${esc(state.syncError)}</p>` : ''}
      <div class="btns" style="margin-top:10px"><button class="btn" data-act="sync-now">مزامنة الآن</button><button class="btn ghost" data-modal="acct-devices">الأجهزة</button><button class="btn ghost" data-modal="acct-joincode">إضافة جهاز</button></div>
      <details class="sec"><summary>الأمان والرمز السري</summary>
        <div class="field" style="margin-top:8px"><label for="s-lock">قفل التطبيق</label><select id="s-lock">${opts.map(([v, l]) => `<option value="${v}" ${lockAfter === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="btns" style="margin-top:10px"><button class="btn ghost" data-modal="acct-pin">تغيير الرمز السري</button><button class="btn ghost" data-modal="acct-recovery">رمز استرداد جديد</button><button class="btn ghost" data-modal="acct-logout" style="color:var(--bad)">تسجيل الخروج من هذا الجهاز</button></div>
      </details></div>`;
    h += linkCard();
  }
  if (aside) {
    const n = Object.values(aside.months || {}).flat().length;
    h += `<div class="card"><h2>بيانات محفوظة جانباً</h2>
      <p class="small" style="margin-top:0">كان على هذا الجهاز ${fmt(n, 0)} ${n === 1 ? 'عملية' : 'عمليات'} قبل ربطه بحسابك (${esc(when(Date.parse(aside.at)))}). لم تُخلط مع بيانات الحساب.</p>
      <div class="btns"><button class="btn" data-act="aside-merge">أضف عملياتها إلى حسابي</button><button class="btn ghost" data-act="aside-drop" style="color:var(--bad)">احذفها</button></div></div>`;
  }
  return h;
}

// The iPhone link (Shortcuts) and what it brought in lately.
function linkCard() {
  const link = state.link || {}, imported = realTxns().filter((t) => t.via === 'iphone').sort((a, b) => ((a.addedAt || a.date) < (b.addedAt || b.date) ? 1 : -1)).slice(0, 5);
  return `<div class="card"><h2>رسائل البنك من الآيفون</h2>
    ${link.linked ? `<p class="small" style="margin-top:0">✓ الاختصار مربوط. ${link.lastAddedAt ? 'آخر رسالة وصلت: ' + esc(when(Date.parse(link.lastAddedAt))) : 'لم تصل رسائل بعد.'}</p>`
      : '<p class="small muted" style="margin-top:0">مع اختصار في تطبيق «الاختصارات»، تصل رسائل البنك إلى ميزانيتي تلقائياً بمجرد وصولها لجوالك.</p>'}
    <div class="btns"><button class="btn ${link.linked ? 'ghost' : ''}" data-modal="acct-link">${link.linked ? 'إعداد الاختصار من جديد' : 'ربط رسائل الآيفون'}</button>${link.linked ? '<button class="btn ghost" data-modal="acct-unlink" style="color:var(--bad)">إيقاف الربط</button>' : ''}</div>
    ${imported.length ? `<details class="sec"><summary>آخر ما وصل من الآيفون</summary>${imported.map((t) => `<div class="rowline"><span><bdi>${esc(t.merchant || '—')}</bdi> <span class="small muted">· ${esc(when(Date.parse(t.addedAt) || null))}</span></span>
      <span class="btns tight"><b class="num">${fmt(t.amount)}</b><button class="btn ghost small-btn" data-act="imported-del" data-id="${esc(t.id)}" style="color:var(--bad)">حذف</button></span></div>`).join('')}
      <p class="small muted" style="margin:6px 0 0">وصلت رسالة لم تُرسلها البنوك؟ احذفها من هنا.</p></details>` : ''}
  </div>`;
}

// Messages from the iPhone that need a look before they count.
export function inboxBanner() {
  const n = state.inbox.length;
  if (!n) return '';
  return `<div class="banner warn"><span><b>${fmt(n, 0)} ${n === 1 ? 'رسالة' : 'رسائل'} للمراجعة</b> وصلت من الآيفون ولم تُحسب بعد.</span><button class="btn" data-modal="inbox" style="padding:8px 14px">مراجعة</button></div>`;
}

// No message from the iPhone for 3 days while the link is on: the shortcut may have stopped.
export function silenceBanner() {
  const link = state.link;
  if (!Device.get('account') || !link || !link.linked) return '';
  const last = Math.max(Date.parse(link.lastAddedAt) || 0, Date.parse(link.createdAt) || 0);
  if (!last || Date.now() - last < 3 * 86400000) return '';
  return `<div class="banner warn"><span><b>لم تصل رسائل من الآيفون منذ 3 أيام.</b> تأكد أن الاختصار ما زال يعمل، أو أضف رسائلك بالنسخ واللصق.</span><button class="btn ghost" data-go="settings" style="padding:6px 12px">الإعدادات</button></div>`;
}

// ----- the sheets -----
export const isAccountSheet = (kind) => kind.startsWith('acct-') || kind === 'inbox';

export function accountSheet(m) {
  typed = m.f || {};
  const err = m.error ? `<p class="errline">${esc(m.error)}</p>` : '';
  const name = (Device.get('account') || {}).name || guessDeviceName();
  let title = '', body = '', button = 'تم', secondary = '';
  switch (m.kind) {
    case 'acct-setup':
      if (m.recovery) return recoverySaved(m, 'تم إعداد الحساب');
      title = 'إعداد الحساب لأول مرة';
      body = `<p class="small muted" style="margin:0">مرة واحدة فقط، على أول جهاز. اكتب رمز الإعداد، واختر رمزاً سرياً من 4 إلى 8 أرقام تفتح به التطبيق.</p>
        ${codeField('a-code', 'رمز الإعداد')}${textField('a-name', 'اسم هذا الجهاز', name)}
        <div class="row2">${pinField('a-pin', 'الرمز السري')}${pinField('a-pin2', 'تأكيد الرمز')}</div>`;
      button = 'إعداد';
      break;
    case 'acct-join':
      title = 'ربط هذا الجهاز بحسابك';
      body = `<p class="small muted" style="margin:0">من جهازك المرتبط: الإعدادات ⚙ ← الحساب والمزامنة ← «إضافة جهاز»، واكتب هنا الرمز الذي يظهر لك (صالح 15 دقيقة).</p>
        ${codeField('a-code', 'رمز إضافة الجهاز')}${textField('a-name', 'اسم هذا الجهاز', name)}${pinField('a-pin', 'الرمز السري')}`;
      button = 'ربط';
      break;
    case 'acct-recover':
      if (m.recovery) return recoverySaved(m, 'تم الاسترداد');
      title = 'الاسترداد برمز الاسترداد';
      body = `<p class="small muted" style="margin:0">لجهاز مفقود أو رمز سري منسي: تختار رمزاً سرياً جديداً، وتخرج كل الأجهزة الأخرى، ويصلك رمز استرداد جديد.</p>
        ${codeField('a-code', 'رمز الاسترداد')}${textField('a-name', 'اسم هذا الجهاز', name)}
        <div class="row2">${pinField('a-pin', 'رمز سري جديد')}${pinField('a-pin2', 'تأكيد الرمز')}</div>`;
      button = 'استرداد';
      break;
    case 'acct-devices': {
      title = 'الأجهزة المرتبطة';
      const list = m.devices;
      body = !list ? '<p class="small muted">جارِ التحميل…</p>'
        : list.map((d) => `<div class="rowline"><span><b>${esc(d.name)}</b>${d.current ? ' <span class="pill good">هذا الجهاز</span>' : ''}<span class="small muted" style="display:block">آخر استخدام: ${esc(when(Date.parse(d.lastSeen)))}</span></span>
          ${d.current ? '' : `<button type="button" class="btn ghost small-btn" data-act="device-revoke" data-id="${esc(d.id)}" style="color:var(--bad)">إخراج</button>`}</div>`).join('')
          + (list.length > 1 ? pinField('a-pin', 'الرمز السري (لإخراج جهاز)') : '');
      button = 'إغلاق';
      break;
    }
    case 'acct-joincode':
      title = 'إضافة جهاز';
      if (m.code) {
        body = `<p class="small" style="margin:0">على الجهاز الجديد: افتح ميزانيتي ← الإعدادات ⚙ ← «ربط هذا الجهاز»، واكتب هذا الرمز ثم رمزك السري.</p>
          <div class="bigcode" dir="ltr">${esc(m.code)}</div><p class="small muted" style="margin:0">صالح لمدة 15 دقيقة ولمرة واحدة.</p>`;
      } else {
        body = `<p class="small muted" style="margin:0">ستحصل على رمز مؤقت تكتبه على الجهاز الجديد.</p>${pinField('a-pin', 'الرمز السري')}`;
        button = 'إنشاء رمز';
      }
      break;
    case 'acct-pin':
      title = 'تغيير الرمز السري';
      body = `${pinField('a-pin', 'الرمز الحالي')}<div class="row2">${pinField('a-new', 'الرمز الجديد')}${pinField('a-new2', 'تأكيده')}</div>
        <p class="small muted" style="margin:0">يتغير على كل أجهزتك.</p>`;
      button = 'تغيير';
      break;
    case 'acct-recovery':
      if (m.recovery) return recoverySaved(m, 'رمز استرداد جديد');
      title = 'رمز استرداد جديد';
      body = `<p class="small muted" style="margin:0">يلغي الرمز القديم. احفظ الجديد في مكان آمن خارج الجوال (ورقة، أو حساب بريدك).</p>${pinField('a-pin', 'الرمز السري')}`;
      button = 'إنشاء';
      break;
    case 'acct-logout':
      title = 'تسجيل الخروج من هذا الجهاز';
      body = '<p class="small" style="margin:0">تتوقف المزامنة على هذا الجهاز ويُلغى قفله. تبقى بياناته عليه، وتبقى نسختها على الخادم وعلى أجهزتك الأخرى.</p>';
      button = 'تسجيل الخروج';
      break;
    case 'acct-link': {
      // Whoever sets the iPhone up may use it in English, so these steps are in both languages.
      const en = Device.get('guideLang') === 'en', again = (state.link || {}).linked;
      title = en ? 'Connect bank SMS from the iPhone' : 'ربط رسائل الآيفون';
      const lang = `<button type="button" class="btn ghost small-btn" data-act="guide-lang" style="justify-self:start">${en ? 'العربية' : 'English'}</button>`;
      if (m.token) {
        body = lang + (en ? linkGuideEn(m.token) : linkGuide(m.token));
        button = en ? 'Done' : 'تم';
        secondary = `<button type="button" class="btn ghost" data-act="link-test">${en ? 'Test the link' : 'تجربة الرابط'}</button>`;
      } else {
        body = lang + (en ? `<div dir="ltr" lang="en" class="ltr"><p class="small muted" style="margin:0">You'll get a key that the iPhone shortcut sends with every bank message. The key can only add messages; it can't read any of the data.${again ? ' Creating a new key stops the old one.' : ''}</p>${pinField('a-pin', 'PIN')}</div>`
          : `<p class="small muted" style="margin:0">ستحصل على مفتاح يضعه اختصار الآيفون مع كل رسالة. المفتاح يضيف رسائل فقط ولا يقرأ شيئاً من بياناتك.${again ? ' إنشاء مفتاح جديد يوقف القديم.' : ''}</p>${pinField('a-pin', 'الرمز السري')}`);
        button = en ? 'Create the key' : 'إنشاء المفتاح';
      }
      break;
    }
    case 'acct-unlink':
      title = 'إيقاف ربط الآيفون';
      body = `<p class="small" style="margin:0">لن يقبل الخادم رسائل من الاختصار بعد الآن، حتى تنشئ مفتاحاً جديداً.</p>${pinField('a-pin', 'الرمز السري')}`;
      button = 'إيقاف';
      break;
    case 'inbox':
      title = 'رسائل للمراجعة';
      body = state.inbox.length ? state.inbox.map(inboxItem).join('') : '<p class="empty">لا توجد رسائل للمراجعة</p>';
      button = 'إغلاق';
      break;
  }
  const note = m.note ? `<div class="banner sample small">${esc(m.note)}</div>` : '';
  return sheet(title, note + body + err, button, secondary, m.busy);
}

function sheet(title, body, button, secondary, busy) {
  return `<div class="sheet-bg" data-act="close-sheet"><div class="sheet" role="dialog" aria-modal="true" aria-labelledby="m-title">
    <h3><span id="m-title">${esc(title)}</span><button class="iconbtn" data-act="close-sheet" aria-label="إغلاق">✕</button></h3>
    ${body}
    <div class="btns"><button class="btn" data-act="m-save" style="flex:1" ${busy ? 'disabled' : ''}>${busy ? 'جارٍ…' : esc(button)}</button>${secondary || ''}</div>
  </div></div>`;
}

function recoverySaved(m, title) {
  return sheet(title, `<p class="small" style="margin:0"><b>رمز الاسترداد</b> — احفظه الآن في مكان آمن خارج الجوال. تحتاجه إن فقدت جوالك أو نسيت الرمز السري، ولن يظهر مرة أخرى.</p>
    <div class="bigcode" dir="ltr">${esc(m.recovery)}</div>
    <div class="btns">${copyBtn(m.recovery, 'نسخ الرمز')}</div>
    <label class="check"><input type="checkbox" id="a-saved"> حفظت رمز الاسترداد</label>
    ${m.error ? `<p class="errline">${esc(m.error)}</p>` : ''}`, 'تم', '', false);
}

function linkGuide(token) {
  const url = APP_URL() + '/api/ingest';
  return `<p class="small" style="margin:0"><b>المفتاح</b> (يظهر مرة واحدة — انسخه الآن):</p>
    <div class="bigcode small-code" dir="ltr">${esc(token)}</div><div class="btns">${copyBtn(token, 'نسخ المفتاح')}${copyBtn(url, 'نسخ الرابط')}</div>
    <ol class="steps">
      <li>احفظ أسماء البنوك كجهات اتصال: افتح رسالة من البنك ← اضغط اسم المرسل (مثل AlRajhiBank) ← «إنشاء جهة اتصال جديدة». كرر ذلك لكل بنك.</li>
      <li>افتح تطبيق <b>الاختصارات</b> وأنشئ أتمتة لنوع <b>«رسالة»</b>:
        <ul><li>iOS 27: اختصار جديد ← «الأتمتة» ← «رسالة».</li><li>iOS 26: تبويب «الأتمتة» ← «+» ← «رسالة».</li></ul></li>
      <li>في «المرسل» اختر جهات البنوك التي حفظتها، واجعلها تعمل دون سؤال («تشغيل فوراً»، وفي الخصوصية «السماح بالتشغيل عند القفل»).</li>
      <li>أضف إجراء <b>«الحصول على محتويات URL»</b> ثم «إظهار المزيد»:
        <ul><li>الرابط: <span dir="ltr">${esc(url)}</span></li><li>الطريقة: <b>POST</b> · نص الطلب: <b>JSON</b></li>
        <li>أضف ثلاثة حقول نصية: <span dir="ltr">key</span> = المفتاح، و<span dir="ltr">text</span> = «مُدخل الاختصار»، و<span dir="ltr">sender</span> = «مُدخل الاختصار» ثم اضغط عليه واختر «المرسل». إن لم يظهر «المرسل» فاكتب اسم البنك (مثل <span dir="ltr">AlRajhiBank</span>) واعمل أتمتة لكل بنك.</li></ul></li>
      <li>أضف إجراء <b>«إظهار الإشعار»</b> ونصه «محتويات URL»، لتعرف ما أُضيف.</li>
      <li>شغّله مرة بزر التشغيل. إن سألك الآيفون عن السماح بالاتصال بالرابط، اختر «السماح دائماً»، ويجب أن ترى «الرابط يعمل ✓».</li>
    </ol>
    <p class="small muted" style="margin:0">رموز التحقق والعروض ورسائل الأشخاص تُتجاهل، والرسالة المكررة تُحفظ مرة واحدة، وما لا يتضح يصلك «للمراجعة».</p>`;
}

// The same steps in English, with the button names of an iPhone set to English (from Apple's Shortcuts guide).
function linkGuideEn(token) {
  const url = APP_URL() + '/api/ingest';
  return `<div dir="ltr" lang="en" class="ltr"><p class="small" style="margin:0"><b>Your key</b> (shown once, copy it now):</p>
    <div class="bigcode small-code">${esc(token)}</div><div class="btns">${copyBtn(token, 'Copy the key')}${copyBtn(url, 'Copy the link')}</div>
    <ol class="steps">
      <li>Save each bank as a contact: open one of its messages, tap the sender's name (for example AlRajhiBank), then <b>Create New Contact</b>. Repeat for every bank.</li>
      <li>Open the <b>Shortcuts</b> app and start a <b>Message</b> automation:
        <ul><li>iOS 27: new shortcut → <b>Automation</b> → <b>Message</b></li><li>iOS 26: <b>Automation</b> tab → <b>+</b> → <b>Message</b></li></ul></li>
      <li>Under <b>Sender</b>, choose the bank contacts you saved. Set it to run without asking (<b>Run Immediately</b>, and under Privacy <b>Allow Running When Locked</b>).</li>
      <li>Add the action <b>Get Contents of URL</b>, then tap <b>Show More</b>:
        <ul><li>URL: ${esc(url)}</li><li>Method: <b>POST</b>. Request Body: <b>JSON</b></li>
        <li>Add three <b>Text</b> fields:<br><b>key</b> = your key<br><b>text</b> = Shortcut Input<br><b>sender</b> = Shortcut Input, then tap it and choose <b>Sender</b>. If Sender isn't offered, type the bank's name (for example AlRajhiBank) and make one automation per bank.</li></ul></li>
      <li>Add the action <b>Show Notification</b> with <b>Contents of URL</b> as its text, to see what was added.</li>
      <li>Run it once with the play button. If the iPhone asks to connect to the address, choose <b>Always Allow</b>. You should see “الرابط يعمل ✓”, which means the link works.</li>
    </ol>
    <p class="small muted" style="margin:0">Codes (OTP), offers and personal messages are ignored. The same message is added only once. Anything unclear waits under «للمراجعة» (for review) on the home screen.</p></div>`;
}

function inboxItem(it) {
  const p = it.parsed || {}, foreign = p.currency && p.currency !== 'SAR';
  return `<div class="pcard"><div class="head"><b>${p.type === 'income' ? 'دخل' : p.type === 'internal' ? 'بين حساباتي' : 'مصروف'}${p.bank ? ' · ' + esc(p.bank) : ''}</b>
      <span class="num">${fmt(p.amount || 0)} <small class="muted">${esc(foreign ? p.currency : 'ر.س')}</small></span></div>
    ${foreign ? `<div class="field"><label for="ib-${esc(it.id)}">المبلغ بالريال كما خُصم من حسابك</label><input id="ib-${esc(it.id)}" type="text" inputmode="decimal" placeholder="مثلاً ${esc(String(Math.round((p.amount || 0) * 3.75 * 100) / 100))}"></div>` : ''}
    ${p.merchant ? `<div class="small">${esc(p.merchant)}</div>` : ''}
    <div class="raw" dir="auto">${esc(it.raw || '')}</div>
    <div class="btns"><button type="button" class="btn small-btn" data-act="inbox-add" data-id="${esc(it.id)}">إضافة</button><button type="button" class="btn ghost small-btn" data-act="inbox-drop" data-id="${esc(it.id)}" style="color:var(--bad)">حذف</button></div></div>`;
}

// The setup form is for the very first device; joining and recovery need an account that exists. Whichever form was
// opened, the server knows which one fits.
const ALREADY = 'الحساب مُعدّ من قبل. لربط هذا الجهاز: من جهازك المرتبط الإعدادات ⚙ ← «إضافة جهاز»، واكتب هنا الرمز الذي يظهر.';
function switchForm(m, kind, note) {
  m.kind = kind;
  m.note = note;
  m.error = '';
}

// ----- what the main button does -----
export async function accountSave(m, rerender, close) {
  keepTyped(m);
  const run = async (fn) => {
    m.busy = true; m.error = ''; rerender();
    try { await fn(); } catch (e) {
      // Wrong form for this account: go to the right one, keeping the code and name already typed.
      if (e.code === 'not_setup' && m.kind !== 'acct-setup') switchForm(m, 'acct-setup', 'لا يوجد حساب بعد، وهذا أول جهاز. أدخل الرمز السري مرتين لإعداد الحساب.');
      else if (e.code === 'already_setup' && m.kind === 'acct-setup') switchForm(m, 'acct-join', ALREADY);
      else m.error = e.message || 'حدث خطأ';
    }
    m.busy = false; rerender();
  };
  const signedIn = async (r, pin) => {
    Device.set({ account: { id: r.device.id, name: r.device.name, at: Date.now() }, serverPinAt: r.pinChangedAt });
    await rememberPin(pin, r.pinChangedAt);
    state.server = { ready: true };
    Sync.begin().then(() => refreshLink());
  };
  switch (m.kind) {
    case 'acct-setup': case 'acct-recover': {
      if (m.recovery) {
        if (!$('#a-saved') || !$('#a-saved').checked) { m.error = 'احفظ رمز الاسترداد أولاً، ثم علّم «حفظت رمز الاسترداد»'; rerender(); return; }
        close(); return;
      }
      const code = val('a-code'), name = val('a-name') || guessDeviceName(), pin = digits(val('a-pin')), pin2 = digits(val('a-pin2'));
      const bad = !code ? 'اكتب الرمز' : pinOk(pin, pin2);
      if (bad) { m.error = bad; rerender(); return; }
      const path = m.kind === 'acct-setup' ? 'auth/setup' : 'auth/recover';
      await run(async () => {
        const r = await api('POST', path, { code, pin, name, signOutOthers: true });
        await signedIn(r, pin);
        m.recovery = r.recovery;
      });
      return;
    }
    case 'acct-join': {
      const code = val('a-code'), name = val('a-name') || guessDeviceName(), pin = digits(val('a-pin'));
      const bad = !code ? 'اكتب رمز إضافة الجهاز' : pinOk(pin);
      if (bad) { m.error = bad; rerender(); return; }
      await run(async () => {
        const r = await api('POST', 'auth/join', { code, pin, name });
        await signedIn(r, pin);
        close();
        toast('تم ربط الجهاز — جارٍ تنزيل بياناتك');
      });
      return;
    }
    case 'acct-joincode': {
      if (m.code) { close(); return; }
      const pin = digits(val('a-pin'));
      await run(async () => { m.code = (await api('POST', 'admin/join-code', { pin })).code; });
      return;
    }
    case 'acct-pin': {
      const pin = digits(val('a-pin')), n1 = digits(val('a-new')), n2 = digits(val('a-new2'));
      const bad = pinOk(n1, n2);
      if (bad) { m.error = bad; rerender(); return; }
      await run(async () => {
        const r = await api('POST', 'admin/pin', { pin, newPin: n1 });
        await rememberPin(n1, r.pinChangedAt);
        close();
        toast('تم تغيير الرمز السري');
      });
      return;
    }
    case 'acct-recovery': {
      if (m.recovery) {
        if (!$('#a-saved') || !$('#a-saved').checked) { m.error = 'احفظ رمز الاسترداد أولاً، ثم علّم «حفظت رمز الاسترداد»'; rerender(); return; }
        close(); return;
      }
      const pin = digits(val('a-pin'));
      await run(async () => { m.recovery = (await api('POST', 'admin/recovery', { pin })).recovery; });
      return;
    }
    case 'acct-logout':
      await run(async () => {
        await api('POST', 'auth/logout').catch(() => {});
        Device.set({ account: undefined, pin: undefined, lockFails: 0, lockUntil: 0 });
        SyncState.clear();
        state.sync = 'off'; state.link = null;
        close();
        toast('خرج هذا الجهاز — البيانات باقية عليه');
      });
      return;
    case 'acct-link': {
      if (m.token) { close(); refreshLink(); return; }
      const pin = digits(val('a-pin'));
      await run(async () => { m.token = (await api('POST', 'admin/link', { pin })).token; await refreshLink(); });
      return;
    }
    case 'acct-unlink': {
      const pin = digits(val('a-pin'));
      await run(async () => { await api('POST', 'admin/link/revoke', { pin }); await refreshLink(); close(); toast('تم إيقاف ربط الآيفون'); });
      return;
    }
    default:
      close();
  }
}

// Buttons inside the account cards and sheets. Returns true when it handled the tap.
export function accountAction(act, el, rerender) {
  const m = state.modal;
  switch (act) {
    case 'sync-now':
      Sync.now().then(() => { rerender(); toast(state.sync === 'ok' ? 'تمت المزامنة' : SYNC_TEXT[state.sync] || 'تعذّرت المزامنة'); });
      rerender();
      return true;
    case 'copy': {
      const text = el.dataset.copy;
      (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject(new Error('no clipboard'))).then(() => toast('تم النسخ'), () => toast('تعذّر النسخ — انسخه يدوياً'));
      return true;
    }
    case 'device-revoke': {
      const pin = digits(val('a-pin'));
      if (!pin) { m.error = 'اكتب الرمز السري لإخراج الجهاز'; rerender(); return true; }
      m.busy = true; rerender();
      api('POST', 'admin/devices/revoke', { id: el.dataset.id, pin })
        .then(() => api('GET', 'admin/devices'))
        .then((r) => { m.devices = r.devices; m.error = ''; toast('تم إخراج الجهاز'); }, (e) => { m.error = e.message; })
        .finally(() => { m.busy = false; rerender(); });
      return true;
    }
    case 'guide-lang':
      Device.set({ guideLang: Device.get('guideLang') === 'en' ? 'ar' : 'en' });
      rerender();
      return true;
    case 'link-test': {
      const key = m && m.token;
      fetch('/api/ingest', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key, text: '' }) })
        .then((r) => r.text()).then((t) => toast(t || 'الرابط يعمل'), () => toast('لا يوجد اتصال بالإنترنت'));
      return true;
    }
    case 'imported-del': {
      const t = realTxns().find((x) => x.id === el.dataset.id);
      if (!t || !confirm('حذف «' + (t.merchant || '') + '» ' + fmt(t.amount) + ' ر.س؟')) return true;
      deleteTxn(t.id);
      toast('تم الحذف');
      rerender();
      return true;
    }
    case 'inbox-add': return inboxAdd(el.dataset.id, rerender);
    case 'inbox-drop': {
      state.inbox = state.inbox.filter((x) => x.id !== el.dataset.id);
      Store.save(['inbox:' + el.dataset.id]);
      toast('تم الحذف');
      rerender();
      return true;
    }
    case 'aside-merge': {
      const aside = Aside.get();
      const have = new Set(realTxns().map((t) => t.id));
      const add = Object.values(aside.months || {}).flat().filter((t) => !have.has(t.id));
      if (add.length) addTxns(add);
      Aside.clear();
      toast('أُضيفت ' + fmt(add.length, 0) + ' عملية إلى حسابك');
      rerender();
      return true;
    }
    case 'aside-drop':
      if (!confirm('حذف البيانات المحفوظة جانباً نهائياً؟')) return true;
      Aside.clear();
      toast('تم الحذف');
      rerender();
      return true;
  }
  return false;
}

function inboxAdd(id, rerender) {
  const it = state.inbox.find((x) => x.id === id);
  if (!it) return true;
  const p = it.parsed || {};
  let amount = p.amount;
  if (p.currency && p.currency !== 'SAR') {
    const typed = Number(digits(val('ib-' + id)).replace(/,/g, ''));
    if (!(typed > 0)) { toast('اكتب المبلغ بالريال كما خُصم من حسابك'); return true; }
    amount = typed;
  }
  const t = smsToTxn({ ...p, amount, currency: 'SAR', hash: it.hash, raw: it.raw || '' }, { via: 'iphone', addedAt: it.receivedAt, note: p.currency !== 'SAR' ? 'المبلغ الأصلي ' + fmt(p.amount) + ' ' + p.currency : '' });
  state.inbox = state.inbox.filter((x) => x.id !== id);
  Store.save(['inbox:' + id]);
  addTxns([t]);
  toast('أُضيفت: ' + moneyTxt(amount));
  rerender();
  return true;
}

// Opening a sheet that needs data from the server.
export function accountOpened(m, rerender) {
  if (['acct-setup', 'acct-join', 'acct-recover'].includes(m.kind)) {
    refreshServer().then(() => {
      if (state.modal !== m || m.busy || m.recovery || !state.server) return;
      const ready = state.server.ready;
      if (ready === false && m.kind !== 'acct-setup') switchForm(m, 'acct-setup', 'هذا أول جهاز في الحساب: أدخل رمز الإعداد.');
      else if (ready === true && m.kind === 'acct-setup') switchForm(m, 'acct-join', ALREADY);
      else return;
      keepTyped(m);
      rerender();
    });
  }
  if (m.kind === 'acct-devices') {
    api('GET', 'admin/devices').then((r) => { m.devices = r.devices; }, (e) => { m.error = e.message; m.devices = []; }).finally(rerender);
  }
}

// What the server says about this account (set up yet?) and the iPhone link; asked when الإعدادات ⚙ opens.
export async function refreshServer() {
  try {
    const s = await api('GET', 'auth/status');
    state.server = { ready: s.ready };
    if (Device.get('account') && !s.device) { Device.set({ account: undefined }); SyncState.clear(); state.sync = 'signed_out'; }
  } catch (e) { state.server = state.server || null; }
}
export async function refreshLink() {
  if (!Device.get('account')) return;
  try {
    state.link = await api('GET', 'admin/link');
    Device.set({ link: state.link });
  } catch (e) { state.link = state.link || Device.get('link') || null; }
}

export function lockAfterChanged(v) {
  Device.set({ lockAfter: Number(v) });
  toast(Number(v) < 0 ? 'لن يُقفل التطبيق تلقائياً' : 'تم الحفظ');
  if (!Lock.enabled()) state.locked = false;
}
