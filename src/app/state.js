// The one in-memory state of the app. Modules read and change it; render() shows it.
import { defaultProfile } from '../core/profile.js';

export const LS_KEY = 'mizaniyati.v2';
export const LS_OLD = 'mizaniyati.v1';
export const LS_DEVICE = 'mizaniyati.device';
export const LS_SYNC = 'mizaniyati.sync';
export const LS_ASIDE = 'mizaniyati.aside';

export const state = {
  profile: defaultProfile(),
  months: {},
  inbox: [], // bank messages from the iPhone waiting for review («للمراجعة»)
  sync: 'off', // off | syncing | ok | offline | error | signed_out
  mode: 'connecting',
  tab: 'home',
  offset: 0,
  txFilter: { q: '', type: '', line: '', wallet: '' },
  addMode: 'manual',
  parsed: [],
  draft: null,
  editing: null,
  confirmClear: false,
  confirmLine: null,
  newLine: null,
};
