// Keeps the data on this device (localStorage), and this phone's own settings apart from the budget.
import { state, LS_KEY, LS_OLD, LS_DEVICE } from './state.js';
import { toast } from './util.js';
import { ensureProfile } from '../core/profile.js';

// Settings that belong to this phone, not to the budget: never synced and never in a backup.
export const Device = {
  data: {},
  load() {
    try { this.data = JSON.parse(localStorage.getItem(LS_DEVICE) || '{}') || {}; } catch (e) { this.data = {}; }
  },
  get(k) { return this.data[k]; },
  set(patch) {
    Object.assign(this.data, patch);
    try { localStorage.setItem(LS_DEVICE, JSON.stringify(this.data)); } catch (e) { /* a few bytes; the data save reports a full storage */ }
  },
};

export const Store = {
  load() {
    Device.load();
    let changed = false;
    try {
      let raw = localStorage.getItem(LS_KEY);
      if (!raw) {
        // First run of v2: copy the v1 data. The v1 copy stays untouched as a backup.
        const old = localStorage.getItem(LS_OLD);
        if (old) { raw = old; state.migrated = true; changed = true; }
      }
      if (raw) { const d = JSON.parse(raw); state.profile = ensureProfile(d.profile); state.months = d.months || {}; }
    } catch (e) { /* storage blocked or unreadable: keep defaults */ }
    // The Android SMS reader's progress used to sit in the shared profile; it belongs to this phone.
    const { smsSince, smsSyncedAt, ...rest } = state.profile;
    if (smsSince !== undefined || smsSyncedAt !== undefined) {
      Device.set({ smsSince, smsSyncedAt });
      state.profile = rest;
      changed = true;
    }
    if (changed) this.save();
  },
  save() {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify({ profile: state.profile, months: state.months }));
      state.storageFull = false;
    } catch (e) {
      // Almost always the browser's quota (about 5 MB on iPhone). The change stays on screen but is not saved.
      if (!state.storageFull) toast('تعذّر الحفظ — مساحة التخزين على هذا الجهاز ممتلئة');
      state.storageFull = true;
    }
  },
};
