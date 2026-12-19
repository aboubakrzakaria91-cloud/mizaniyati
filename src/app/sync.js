// Sync between his phones through the server. Local first: the app always works on this phone's copy; a sync
// sends what changed here and brings what changed elsewhere, the newest edit of each row winning.
// When it runs: soon after a change, on opening and returning to the app, when the connection comes back, and every
// minute while the app is open.
import { state } from './state.js';
import { Store, SyncState, Device, Aside } from './store.js';
import { api } from './api.js';
import { rowsOf, rowHash, keyOf, splitKey, applyRow } from '../core/rows.js';
import { ensureProfile } from '../core/profile.js';

const PROTOCOL = 1;
const CHUNK = 400;
let running = null, again = false, timer = null, lastTry = 0;
let onChange = () => {}, onStatus = () => {};

const setStatus = (s) => { if (state.sync !== s) { state.sync = s; onStatus(s); } };
const wire = (c) => {
  const { kind, id } = splitKey(c.key);
  return c.value === null ? { kind, id, deleted: true, mtime: c.mtime } : { kind, id, data: c.value, mtime: c.mtime };
};

// Rows whose content differs from the version last agreed with the server (new, edited or deleted here).
function pending(st) {
  const rows = rowsOf(state), out = [], now = Date.now();
  for (const [key, value] of rows) {
    const hash = rowHash(value);
    if (st.base[key] !== hash) out.push({ key, value, hash, mtime: st.dirtyAt[key] || now });
  }
  for (const key of Object.keys(st.base)) if (!rows.has(key)) out.push({ key, value: null, hash: null, mtime: st.dirtyAt[key] || now });
  return out;
}

// Takes the server's rows in. sent: key → the version this request carried.
function receive(st, rows, sent) {
  const data = { profile: state.profile, months: state.months, inbox: state.inbox };
  const index = rowsOf(data);
  let changed = false;
  for (const r of rows) {
    const key = keyOf(r.kind, r.id), theirs = r.deleted ? null : rowHash(r.data);
    const mine = index.has(key) ? rowHash(index.get(key)) : null;
    let take;
    if (sent.has(key)) take = mine === sent.get(key); // untouched since sent: the server's answer stands (ours or newer)
    else if (mine === (st.base[key] ?? null)) take = true; // not changed here
    else take = r.mtime > (st.dirtyAt[key] || 0); // changed on both phones: the newest edit wins
    if (take) {
      if (mine !== theirs) {
        applyRow(data, r.kind, r.id, r.deleted ? null : r.data);
        if (r.deleted) index.delete(key); else index.set(key, r.data);
        changed = true;
      }
      delete st.dirtyAt[key];
    }
    if (theirs === null) delete st.base[key]; else st.base[key] = theirs;
  }
  if (changed) {
    state.profile = ensureProfile(data.profile);
    state.months = data.months;
    state.inbox = data.inbox;
  }
  return changed;
}

// A phone that has never synced downloads everything first. If the account already has data, this phone takes
// it, and whatever this phone had of its own is kept aside (Aside) for him to merge or drop.
async function firstSync(st) {
  const rows = [];
  let since = 0, res;
  do {
    res = await api('POST', 'sync', { v: PROTOCOL, since, fresh: true, changes: [] });
    rows.push(...res.rows);
    since = res.cursor;
  } while (res.more);
  const live = rows.filter((r) => !r.deleted);
  st.cursor = since;
  st.dirtyAt = {};
  if (!live.length) {
    // An empty account: this phone's data becomes the account's, in the next step.
    st.base = {};
    SyncState.save();
    return false;
  }
  const own = Object.values(state.months).some((l) => l.length) || state.inbox.length;
  if (own) Aside.put({ at: new Date().toISOString(), profile: state.profile, months: state.months, inbox: state.inbox });
  const data = { profile: {}, months: {}, inbox: [] };
  for (const r of live) applyRow(data, r.kind, r.id, r.data);
  state.profile = ensureProfile(data.profile);
  state.months = data.months;
  state.inbox = data.inbox;
  st.base = {};
  for (const r of live) st.base[keyOf(r.kind, r.id)] = rowHash(r.data);
  SyncState.save();
  Store.save();
  return true;
}

async function run() {
  const st = SyncState.data;
  let changed = false;
  setStatus('syncing');
  try {
    if (st.cursor === null || st.cursor === undefined) changed = (await firstSync(st)) || changed;
    for (let round = 0; round < 5; round++) {
      const todo = pending(st);
      const chunks = [];
      for (let i = 0; i < todo.length; i += CHUNK) chunks.push(todo.slice(i, i + CHUNK));
      if (!chunks.length) chunks.push([]);
      for (const chunk of chunks) {
        let send = chunk, res;
        do {
          const sent = new Map(send.map((c) => [c.key, c.hash]));
          res = await api('POST', 'sync', { v: PROTOCOL, since: st.cursor, changes: send.map(wire) });
          changed = receive(st, [...res.rows, ...res.mine], sent) || changed;
          st.cursor = res.cursor;
          if (res.pinChangedAt && res.pinChangedAt !== Device.get('serverPinAt')) Device.set({ serverPinAt: res.pinChangedAt });
          SyncState.save();
          send = []; // the next pages only bring rows down
        } while (res.more);
      }
      if (!pending(st).length) break; // changes made while a request was out go in another round
    }
    st.lastOk = Date.now();
    SyncState.save();
    if (changed) Store.save();
    setStatus('ok');
  } catch (e) {
    if (e.status === 401) {
      // This device was signed out (from another phone, or after too many wrong PINs). Its data stays here.
      Device.set({ account: undefined });
      SyncState.clear();
      setStatus('signed_out');
    } else setStatus(e.code === 'offline' ? 'offline' : 'error');
    if (e.status !== 401 && e.code !== 'offline') state.syncError = e.message;
  }
  return changed;
}

export const Sync = {
  enrolled: () => !!(Device.get('account') && SyncState.data),
  init(hooks) {
    onChange = hooks.changed || onChange;
    onStatus = hooks.status || onStatus;
    Store.onSaved = () => this.soon();
    state.sync = this.enrolled() ? 'ok' : 'off';
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && Date.now() - lastTry > 10000) this.now(); });
    window.addEventListener('online', () => this.now());
    setInterval(() => { if (document.visibilityState === 'visible') this.now(); }, 60000);
  },
  // Right after signing in on this phone.
  begin() {
    SyncState.start();
    state.sync = 'ok';
    return this.now();
  },
  soon(ms) {
    if (!this.enrolled()) return;
    clearTimeout(timer);
    timer = setTimeout(() => this.now(), ms ?? 1500);
  },
  now() {
    if (!this.enrolled() || state.locked) return Promise.resolve(false);
    if (running) { again = true; return running; }
    lastTry = Date.now();
    clearTimeout(timer);
    running = run().then((changed) => {
      running = null;
      if (changed) onChange();
      if (again) { again = false; this.soon(300); }
      return changed;
    });
    return running;
  },
};
