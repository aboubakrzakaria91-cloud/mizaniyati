// Formatting, escaping, small helpers and fixed lookup tables used by every screen.
import { state } from './state.js';
import { CATEGORIES, isoLocal, normalizeDigits } from '../core/parser.js';
import { parseIso } from '../core/periods.js';
import { uid } from '../core/txn.js';

export { parseIso, uid };

// Lookups keyed by text that comes from data (SMS, backups) have no prototype, so a key such as «__proto__» or
// «constructor» is just a missing entry, never Object's own machinery.
export const dict = (entries) => Object.assign(Object.create(null), entries || {});
export const own = (o, k) => (o != null && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);

export const CAT = dict(Object.fromEntries(CATEGORIES.map((c) => [c.id, c])));
export const INC_CATS = CATEGORIES.filter((c) => c.kind === 'income');

export const TYPE_AR = dict({ Needs: 'ضروريات', Wants: 'كماليات', Goals: 'أهداف', Safe: 'ادخار وأمان' });
export const SEC_ICON = dict({ 'الجمعيات': '🔄', 'المنزل': '🏠', 'العائلة': '👨‍👩‍👧', 'شخصي': '👤', 'ادخار واستثمار': '📈', 'السعودية': '🏠', 'مصر': '🇪🇬', 'السيارة': '🚗', 'الترفيه': '☕', 'اشتراكات': '📺', 'أقساط': '🧾', 'سداد الديون': '💳', 'الاستثمارات': '📈', 'أخرى': '•' });
export const CUR_AR = dict({ SAR: 'ر.س', EGP: 'ج.م' });

export const METHODS = ['', 'مدى', 'مدى · Apple Pay', 'فيزا', 'فيزا · Apple Pay', 'ماستركارد', 'STC Pay', 'نقداً', 'تحويل بنكي', 'أخرى'];

// ---------- helpers ----------
export const $ = (s, r = document) => r.querySelector(s);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const iso = (d) => isoLocal(d);
export const monthKey = (isoStr) => isoStr.slice(0, 7);
export const loc = () => (state.profile.digits === 'arab' ? 'ar-SA-u-nu-arab-ca-gregory' : 'ar-SA-u-nu-latn-ca-gregory');
export function fmt(n, dec) {
  const d = dec ?? (Math.abs(n) < 1000 && n % 1 ? 2 : 0);
  return new Intl.NumberFormat(loc(), { minimumFractionDigits: d, maximumFractionDigits: d }).format(n);
}
export const money = (n, dec) => fmt(n, dec) + ' <span class="cur">ر.س</span>';
export const moneyTxt = (n, dec) => fmt(n, dec) + ' ر.س';
export const curTxt = (n, cur, dec) => fmt(n, dec) + ' ' + CUR_AR[cur || 'SAR'];
export function fmtDate(d, opts) { return new Intl.DateTimeFormat(loc(), opts).format(d); }
export const toNum = (v) => { const n = parseFloat(normalizeDigits(v).replace(/,/g, '')); return isFinite(n) ? n : NaN; };
export const r2 = (n) => Math.round(n * 100) / 100;
let toastTimer;
export function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (el.hidden = true), 2600);
}

export const ymAdd = (ym, n) => { const d = new Date(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
export const ymDiff = (a, b) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5, 7) - +a.slice(5, 7));
export const ymName = (ym) => fmtDate(new Date(+ym.slice(0, 4), +ym.slice(5, 7) - 1, 1), { month: 'long', year: 'numeric' });
