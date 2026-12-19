// The PIN lock. The app opens locked and locks again after a while in the background (5 minutes unless changed).
// The PIN is checked on the phone itself, against a slow hash of it, so unlocking works offline; the server is
// asked only when that copy is out of date (the PIN was changed on another phone). While the app is in the
// background its content is blurred, so balances don't show in the app switcher.
import { state } from './state.js';
import { Device } from './store.js';
import { api, guessDeviceName } from './api.js';
import { $, esc } from './util.js';

const ITER = 150000;
const enc = (s) => new TextEncoder().encode(s);
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const digitsOf = (s) => String(s || '').replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));

async function derive(pin, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', enc(pin), 'PBKDF2', false, ['deriveBits']);
  return b64(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, key, 256));
}

// Keeps this phone's copy of the PIN check (a salted hash) after the PIN is set or changed.
export async function rememberPin(pin, changedAt) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  Device.set({ pin: { salt: b64(salt), hash: await derive(pin, salt, ITER), iter: ITER, len: pin.length, changedAt: changedAt || null }, lockFails: 0, lockUntil: 0 });
}
async function matchesHere(pin) {
  const p = Device.get('pin');
  return !!p && (await derive(pin, unb64(p.salt), p.iter)) === p.hash;
}

let entry = '', message = '', busy = false, hiddenAt = 0, onUnlock = () => {}, forgot = null;

export const Lock = {
  enabled: () => !!Device.get('pin') && (Device.get('lockAfter') ?? 5) >= 0,
  init(unlocked) {
    onUnlock = unlocked;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now();
        document.body.classList.add('veiled');
        return;
      }
      document.body.classList.remove('veiled');
      const after = Device.get('lockAfter') ?? 5;
      if (this.enabled() && !state.locked && hiddenAt && Date.now() - hiddenAt >= after * 60000) this.show();
    });
    document.addEventListener('keydown', (ev) => {
      if (!state.locked || forgot) return;
      if (/^[0-9٠-٩]$/.test(ev.key)) { press(digitsOf(ev.key)); ev.preventDefault(); }
      else if (ev.key === 'Backspace') { press('del'); ev.preventDefault(); }
    });
    $('#lock').addEventListener('click', onClick);
    if (this.enabled()) this.show();
  },
  show() {
    state.locked = true;
    entry = ''; message = ''; forgot = null;
    document.body.classList.add('locked');
    draw();
  },
  hide() {
    state.locked = false;
    entry = ''; forgot = null;
    document.body.classList.remove('locked');
    const el = $('#lock');
    el.hidden = true;
    el.innerHTML = '';
    onUnlock();
  },
};

function waitLeft() {
  const until = Device.get('lockUntil') || 0;
  return until > Date.now() ? Math.ceil((until - Date.now()) / 60000) : 0;
}

function draw() {
  const el = $('#lock');
  el.hidden = false;
  if (forgot) { el.innerHTML = forgotHtml(); return; }
  const len = (Device.get('pin') || {}).len || 4, wait = waitLeft();
  el.innerHTML = `<div class="lock" role="dialog" aria-modal="true" aria-labelledby="lock-t">
    <div class="lock-in">
      <div class="brand-mark lock-mark" aria-hidden="true">م</div>
      <h2 id="lock-t">ميزانيتي</h2>
      <p class="lock-msg ${message ? 'err' : ''}" role="status">${esc(wait ? 'محاولات خاطئة كثيرة — حاول بعد ' + wait + ' دقيقة' : message || (busy ? 'جارِ التحقق…' : 'أدخل الرمز السري'))}</p>
      <div class="dots" aria-hidden="true">${Array.from({ length: len }, (_, i) => `<i class="${i < entry.length ? 'on' : ''}"></i>`).join('')}</div>
      <div class="keypad" dir="ltr">${['1', '2', '3', '4', '5', '6', '7', '8', '9', '', '0', 'del'].map((k) => (k === '' ? '<span></span>'
        : `<button type="button" data-key="${k}" ${wait || busy ? 'disabled' : ''} aria-label="${k === 'del' ? 'حذف' : k}">${k === 'del' ? '⌫' : k}</button>`)).join('')}</div>
      <button type="button" class="link lock-forgot" data-lockact="forgot">نسيت الرمز؟</button>
    </div></div>`;
}

function forgotHtml() {
  const f = forgot;
  if (f.done) {
    return `<div class="lock"><div class="lock-in wide">
      <h2>تم تعيين الرمز الجديد</h2>
      <p class="small">رمز الاسترداد الجديد — احفظه الآن في مكان آمن، فالقديم لم يعد يعمل:</p>
      <div class="bigcode" dir="ltr">${esc(f.done)}</div>
      <button type="button" class="btn block" data-lockact="enter">دخول</button></div></div>`;
  }
  return `<div class="lock"><div class="lock-in wide">
    <h2>نسيت الرمز؟</h2>
    <p class="small muted">أدخل رمز الاسترداد الذي حفظته عند الإعداد، واختر رمزاً سرياً جديداً. ستخرج الأجهزة الأخرى وتحتاج إلى ربطها من جديد. يلزم اتصال بالإنترنت.</p>
    <div class="field"><label for="lk-code">رمز الاسترداد</label><input id="lk-code" type="text" dir="ltr" autocomplete="off" autocapitalize="characters" spellcheck="false"></div>
    <div class="row2"><div class="field"><label for="lk-pin">رمز سري جديد</label><input id="lk-pin" type="password" inputmode="numeric" autocomplete="off" maxlength="8"></div>
      <div class="field"><label for="lk-pin2">تأكيده</label><input id="lk-pin2" type="password" inputmode="numeric" autocomplete="off" maxlength="8"></div></div>
    ${f.error ? `<p class="errline">${esc(f.error)}</p>` : ''}
    <div class="btns"><button type="button" class="btn" data-lockact="recover" ${f.busy ? 'disabled' : ''}>${f.busy ? 'جارٍ…' : 'استرداد'}</button><button type="button" class="btn ghost" data-lockact="back">رجوع</button></div>
  </div></div>`;
}

function onClick(ev) {
  const b = ev.target.closest('[data-key],[data-lockact]');
  if (!b || b.disabled) return;
  if (b.dataset.key) { press(b.dataset.key); return; }
  const act = b.dataset.lockact;
  if (act === 'forgot') { forgot = {}; draw(); }
  else if (act === 'back') { forgot = null; draw(); }
  else if (act === 'enter') Lock.hide();
  else if (act === 'recover') recover();
}

// A tap repaints only the dots, the message and the keys' state, so the keypad keeps its focus.
function paint() {
  const el = $('#lock');
  if (forgot || !el.querySelector('.keypad')) { draw(); return; }
  const len = (Device.get('pin') || {}).len || 4, wait = waitLeft();
  el.querySelector('.dots').innerHTML = Array.from({ length: len }, (_, i) => `<i class="${i < entry.length ? 'on' : ''}"></i>`).join('');
  const msg = el.querySelector('.lock-msg');
  msg.textContent = wait ? 'محاولات خاطئة كثيرة — حاول بعد ' + wait + ' دقيقة' : message || (busy ? 'جارِ التحقق…' : 'أدخل الرمز السري');
  msg.classList.toggle('err', !!(message || wait));
  el.querySelectorAll('.keypad button').forEach((b) => { b.disabled = !!(wait || busy); });
}

function press(k) {
  if (busy || waitLeft()) return;
  const len = (Device.get('pin') || {}).len || 4;
  if (k === 'del') entry = entry.slice(0, -1);
  else if (entry.length < len) entry += k;
  message = '';
  paint();
  if (entry.length === len) check(entry);
}

// This phone's copy of the PIN is out of date when sync reported a later change (made on another phone).
function copyIsOld() {
  const p = Device.get('pin') || {}, server = Date.parse(Device.get('serverPinAt') || '');
  return !!server && (!p.changedAt || server > Date.parse(p.changedAt));
}

async function check(pin) {
  busy = true;
  paint();
  let ok = await matchesHere(pin).catch(() => false);
  // Only then is the server asked: a wrong PIN on an up-to-date phone stays on the phone, so fumbling with the
  // keypad cannot sign the device out remotely.
  if (!ok && Device.get('account') && copyIsOld()) {
    try {
      const r = await api('POST', 'auth/pin', { pin });
      await rememberPin(pin, r.pinChangedAt);
      ok = true;
    } catch (e) {
      if (e.status === 423 || e.status === 401) message = e.message;
      if (e.status === 401) Device.set({ account: undefined });
    }
  }
  busy = false;
  entry = '';
  if (ok) { Device.set({ lockFails: 0, lockUntil: 0 }); Lock.hide(); return; }
  const fails = (Device.get('lockFails') || 0) + 1;
  // On the phone: 5 wrong → 5 minutes, and 30 minutes for every 5 after that.
  Device.set({ lockFails: fails, lockUntil: fails % 5 === 0 ? Date.now() + (fails === 5 ? 5 : 30) * 60000 : 0 });
  if (!message) message = 'الرمز غير صحيح';
  paint();
}

async function recover() {
  const code = $('#lk-code').value.trim(), pin = digitsOf($('#lk-pin').value.trim()), pin2 = digitsOf($('#lk-pin2').value.trim());
  if (!code) { forgot.error = 'اكتب رمز الاسترداد'; draw(); return; }
  if (!/^\d{4,8}$/.test(pin)) { forgot.error = 'الرمز السري من 4 إلى 8 أرقام'; draw(); return; }
  if (pin !== pin2) { forgot.error = 'الرمزان غير متطابقين'; draw(); return; }
  forgot = { busy: true };
  draw();
  try {
    const r = await api('POST', 'auth/recover', { code, pin, name: (Device.get('account') || {}).name || guessDeviceName(), signOutOthers: true });
    Device.set({ account: { id: r.device.id, name: r.device.name, at: Date.now() }, serverPinAt: r.pinChangedAt });
    await rememberPin(pin, r.pinChangedAt);
    forgot = { done: r.recovery };
  } catch (e) {
    forgot = { error: e.message };
  }
  draw();
}
