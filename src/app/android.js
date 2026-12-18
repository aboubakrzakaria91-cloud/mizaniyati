// Android app (APK): reads bank SMS from the inbox through the native bridge.
import { doParse } from './actions.js';
import { addTxns, knownHashes, periodAt, setProfile } from './model.js';
import { render } from './render.js';
import { state } from './state.js';
import { $, fmt, toast, uid } from './util.js';
import { parseSms } from '../core/parser.js';

export const Native = window.MizaniyatiAndroid || null;
export const nativeSmsOn = () => { try { return !!(Native && Native.hasSmsPermission()); } catch (e) { return false; } };
export const TXN_WORDS = /(شراء|سحب|حوالة|حواله|تحويل|إيداع|ايداع|راتب|استرداد|مسترد|سداد|خصم من|مدين|دائن|Purchase|POS|Withdraw|Transfer|Deposit|Salary|Refund|Payment|debited|credited)/i;
export const PROMO_WORDS = /(عرض|عروض|اربح|فرصة|احصل على|سارع|offer|promo|\bwin\b|cashback|كاش باك|\d\s?%|٪)/i;
export function smsSyncFrom() { return state.profile.smsSince || periodAt(-2).start.getTime(); }
export function smsToTxn(r, extra) {
  const note = [r.currency !== 'SAR' ? 'المبلغ بعملة ' + r.currency : '', r.fee ? 'شامل رسوم ' + fmt(r.fee, 2) : ''].filter(Boolean).join(' · ');
  return { id: uid(), type: r.type, amount: r.amount, cur: 'SAR', orig: r.amount, cat: r.cat, merchant: (r.merchant || '').trim(), date: r.date, method: r.method || '', wallet: 'bank',
    note, source: 'sms', hash: r.hash, raw: r.raw.slice(0, 600), bank: r.bank || '', ...(extra || {}) };
}
export function syncSms(since) {
  if (!nativeSmsOn()) return 0;
  let msgs = [];
  try { msgs = JSON.parse(Native.readSms(String(since ?? smsSyncFrom()))) || []; } catch (e) { msgs = []; }
  const hashes = knownHashes(), add = [];
  let last = state.profile.smsSince || 0;
  for (const m of msgs) {
    last = Math.max(last, m.date + 1);
    // Bank senders are names (AlRajhiBank, SNB-AlAhli…) or short codes; full phone numbers are personal chats.
    if (/^\+?\d{8,}$/.test(String(m.address || '').replace(/[\s-]/g, ''))) continue;
    if (!TXN_WORDS.test(m.body) || PROMO_WORDS.test(m.body)) continue;
    const r = parseSms(m.body, { rules: state.profile.rules, now: new Date(m.date), sender: m.address });
    if (!r.ok || hashes.has(r.hash)) continue;
    hashes.add(r.hash);
    add.push(smsToTxn(r, { bank: r.bank || m.address || '' }));
  }
  if (add.length) addTxns(add);
  setProfile({ smsSince: Math.max(last, state.profile.smsSince || 0), smsSyncedAt: Date.now() });
  if (add.length) toast('أُضيفت ' + fmt(add.length, 0) + (add.length === 1 ? ' عملية' : ' عمليات') + ' من رسائل البنك');
  render();
  return add.length;
}
window.onSmsPermission = (granted) => {
  if (granted) { const n = syncSms(); if (!n) toast('تم التفعيل — لا توجد رسائل بنك جديدة'); }
  else { toast('لم يتم منح صلاحية قراءة الرسائل'); render(); }
};
window.mizaniyatiResume = () => { if (nativeSmsOn()) syncSms(); };
window.mizaniyatiShare = (text) => {
  state.tab = 'add'; state.addMode = 'sms'; render();
  $('#sms-in').value = String(text || ''); doParse();
};
