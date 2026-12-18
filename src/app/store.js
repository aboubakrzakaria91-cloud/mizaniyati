// Keeps the data on this device (localStorage).
import { state, LS_KEY, LS_OLD } from './state.js';
import { ensureProfile } from '../core/profile.js';

export const Store = {
  loadLocal() {
    try {
      let raw = localStorage.getItem(LS_KEY);
      if (!raw) {
        // First run of v2: copy the v1 data. The v1 copy stays untouched as a backup.
        const old = localStorage.getItem(LS_OLD);
        if (old) { raw = old; state.migrated = true; }
      }
      if (raw) { const d = JSON.parse(raw); state.profile = ensureProfile(d.profile); state.months = d.months || {}; }
      if (state.migrated) this.saveLocal();
    } catch (e) { /* storage blocked: keep defaults */ }
  },
  saveLocal() {
    try { localStorage.setItem(LS_KEY, JSON.stringify({ profile: state.profile, months: state.months })); } catch (e) { /* ignore */ }
  },
  saveMonth() { this.saveLocal(); },
  saveProfile() { this.saveLocal(); },
};
