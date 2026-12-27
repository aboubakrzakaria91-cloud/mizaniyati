// "Phones" for end-to-end tests: each is the real app in its own jsdom window, with its own storage and session
// cookie, talking to the real server code (in-process, PGlite). A phone can go offline, be reopened, and its
// clock can move on.
import { webcrypto } from 'node:crypto';
import { openApp } from './harness.mjs';
import { handle } from '../../server/router.js';

const ORIGIN = 'https://mizaniyati.test';
const open = new Set();
let seeds = 1000;

// Closes every phone a test opened (their timers would keep the test process alive).
export function closeAll() {
  for (const p of open) p.close();
  open.clear();
}

export async function openPhone(name, { data, storage, cookie: startCookie, now, offline } = {}) {
  let cookie = startCookie || null;
  let online = !offline; // offline: true opens the app with no connection
  // Each phone its own random numbers, so two phones never make the same ids.
  const app = await openApp(data || null, {
    now,
    seed: seeds++,
    before(window) {
      if (storage) for (const [k, v] of Object.entries(storage)) window.localStorage.setItem(k, v);
      if (!window.crypto.subtle) Object.defineProperty(window.crypto, 'subtle', { value: webcrypto.subtle });
      window.fetch = async (url, opts = {}) => {
        if (!online) throw new TypeError('Failed to fetch');
        const headers = new Headers();
        for (const [k, v] of Object.entries(opts.headers || {})) headers.set(k, v);
        headers.set('origin', ORIGIN);
        headers.set('host', 'mizaniyati.test');
        if (cookie) headers.set('cookie', cookie);
        const res = await handle(new Request(ORIGIN + url, { method: opts.method || 'GET', headers, body: opts.body }));
        for (const c of res.headers.getSetCookie()) {
          const pair = c.split(';')[0];
          const [k, v] = pair.split('=');
          if (k === '__Host-mz') cookie = v ? pair : null;
        }
        return res;
      };
    },
  });
  const { window, document } = app;
  const wait = (ms) => new Promise((r) => window.setTimeout(r, ms));
  const phone = {
    ...app,
    close() { open.delete(phone); app.close(); },
    name,
    get cookie() { return cookie; },
    setOnline(v) { online = v; },
    wait,
    $: (s) => document.querySelector(s),
    // Moves this phone's clock on (edits made later carry a later time).
    tick(ms) { window.__clock.advance(ms); },
    type(selector, value) {
      const el = document.querySelector(selector);
      if (!el) throw new Error(name + ': no ' + selector);
      el.value = value;
      el.dispatchEvent(new window.Event('input', { bubbles: true }));
      el.dispatchEvent(new window.Event('change', { bubbles: true }));
    },
    tap(selector) {
      const el = document.querySelector(selector);
      if (!el) throw new Error(name + ': no ' + selector);
      el.click();
    },
    // What this phone holds: transactions by id and the profile.
    data() {
      const d = JSON.parse(window.localStorage.getItem('mizaniyati.v2') || '{}');
      const txns = Object.values(d.months || {}).flat().sort((a, b) => (a.id < b.id ? -1 : 1));
      return { txns, profile: d.profile, inbox: d.inbox || [] };
    },
    storage() {
      const out = {};
      for (let i = 0; i < window.localStorage.length; i++) { const k = window.localStorage.key(i); out[k] = window.localStorage.getItem(k); }
      return out;
    },
    syncState() { return document.querySelector('#storechip').dataset.sync; },
    // Taps «مزامنة الآن» and waits for the sync to finish.
    async sync() {
      if (!document.querySelector('[data-act="sync-now"]')) { phone.tap('[data-go="settings"]'); await wait(0); }
      phone.tap('[data-act="sync-now"]');
      for (let i = 0; i < 400 && phone.syncState() === 'syncing'; i++) await wait(5);
      await wait(0);
      return phone.syncState();
    },
    async addExpense(amount, merchant) {
      phone.tap('[data-go="home"]');
      await wait(0);
      phone.tap('[data-quick="expense"]');
      await wait(0);
      phone.type('#d-amount', String(amount));
      phone.type('#d-merchant', merchant);
      phone.tap('[data-act="save-draft"]');
      await wait(0);
    },
    async editAmount(id, amount) {
      phone.tap('[data-go="txns"]');
      await wait(0);
      phone.tap(`[data-edit="${id}"]`);
      await wait(0);
      phone.$('#e-amount').value = String(amount);
      phone.tap('[data-act="save-edit"]');
      await wait(0);
    },
    async remove(id) {
      phone.tap('[data-go="txns"]');
      await wait(0);
      phone.tap(`[data-edit="${id}"]`);
      await wait(0);
      phone.tap('[data-act="del"]');
      await wait(0);
      phone.tap('[data-act="del-yes"]');
      await wait(0);
    },
    async setIncome(v) {
      phone.tap('[data-go="settings"]');
      await wait(0);
      phone.type('#s-income', String(v));
      await wait(0);
    },
    // Fills and sends an account form (setup, join, recovery…) and waits until it is done.
    async accountForm(kind, fields) {
      phone.tap('[data-go="settings"]');
      await wait(0);
      phone.tap(`[data-modal="${kind}"]`);
      await wait(0);
      for (const [id, v] of Object.entries(fields)) phone.$('#' + id).value = v;
      phone.tap('[data-act="m-save"]');
      for (let i = 0; i < 400; i++) {
        await wait(10);
        const btn = phone.$('#sheet [data-act="m-save"]');
        if (!btn || !btn.disabled) break;
      }
      for (let i = 0; i < 400 && phone.syncState() === 'syncing'; i++) await wait(5);
    },
    // Reopens the app on this phone: same storage, same cookie.
    async reopen() {
      const storage = phone.storage(), c = cookie;
      phone.close();
      return openPhone(name, { storage, cookie: c, now });
    },
  };
  open.add(phone);
  return phone;
}
