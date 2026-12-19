// Keeps the data on this device (localStorage), this phone's own settings, and its sync bookkeeping.
import { state, LS_KEY, LS_OLD, LS_DEVICE, LS_SYNC, LS_ASIDE } from './state.js';
import { toast } from './util.js';
import { ensureProfile } from '../core/profile.js';

const readJson = (key) => { try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (e) { return null; } };
const writeJson = (key, v) => { try { localStorage.setItem(key, JSON.stringify(v)); return true; } catch (e) { return false; } };

// Settings that belong to this phone, not to the budget: never synced and never in a backup.
export const Device = {
  data: {},
  load() { this.data = readJson(LS_DEVICE) || {}; },
  get(k) { return this.data[k]; },
  set(patch) {
    Object.assign(this.data, patch);
    for (const k of Object.keys(patch)) if (patch[k] === undefined) delete this.data[k];
    writeJson(LS_DEVICE, this.data); // a few bytes; the data save reports a full storage
  },
};

// Sync bookkeeping, once this phone is signed in: the last server revision it has, the version (hash) of each
// row it last agreed on with the server, and when each row was last changed here since then.
export const SyncState = {
  data: null, // { cursor, base: {key: hash}, dirtyAt: {key: ms}, lastOk }
  load() { this.data = readJson(LS_SYNC); },
  save() { if (this.data) writeJson(LS_SYNC, this.data); },
  start() { this.data = { cursor: null, base: {}, dirtyAt: {}, lastOk: 0 }; this.save(); },
  clear() { this.data = null; try { localStorage.removeItem(LS_SYNC); } catch (e) { /* nothing to clear */ } },
};

// Data that was on this phone before it joined an account with data of its own: kept apart, never mixed in silently.
export const Aside = {
  get() { return readJson(LS_ASIDE); },
  put(v) { return writeJson(LS_ASIDE, v); },
  clear() { try { localStorage.removeItem(LS_ASIDE); } catch (e) { /* nothing to clear */ } },
};

export const Store = {
  onSaved: null, // set by sync: a change schedules the next sync
  load() {
    Device.load();
    SyncState.load();
    let changed = false;
    try {
      let raw = localStorage.getItem(LS_KEY);
      if (!raw) {
        // First run of v2: copy the v1 data. The v1 copy stays untouched as a backup.
        const old = localStorage.getItem(LS_OLD);
        if (old) { raw = old; state.migrated = true; changed = true; }
      }
      if (raw) {
        const d = JSON.parse(raw);
        state.profile = ensureProfile(d.profile);
        state.months = d.months || {};
        state.inbox = Array.isArray(d.inbox) ? d.inbox : [];
      }
    } catch (e) { /* storage blocked or unreadable: keep defaults */ }
    // The Android SMS reader's progress used to sit in the shared profile; it belongs to this phone.
    const { smsSince, smsSyncedAt, ...rest } = state.profile;
    if (smsSince !== undefined || smsSyncedAt !== undefined) {
      Device.set({ smsSince, smsSyncedAt });
      state.profile = rest;
      changed = true;
    }
    if (changed) this.save(['pf:smsSince', 'pf:smsSyncedAt']);
  },
  // touched: the rows this change affected ('txn:<id>', 'pf:<setting>', 'inbox:<id>'), so sync knows what to send
  // and when it was edited.
  save(touched) {
    if (touched && SyncState.data) {
      const now = Date.now();
      for (const k of touched) SyncState.data.dirtyAt[k] = now;
      SyncState.save();
    }
    try {
      localStorage.setItem(LS_KEY, JSON.stringify({ profile: state.profile, months: state.months, inbox: state.inbox }));
      state.storageFull = false;
    } catch (e) {
      // Almost always the browser's quota (about 5 MB on iPhone). The change stays on screen but is not saved.
      if (!state.storageFull) toast('تعذّر الحفظ — مساحة التخزين على هذا الجهاز ممتلئة');
      state.storageFull = true;
    }
    if (touched && this.onSaved) this.onSaved();
  },
};
