// ===== ميزانيتي =====
// Every expense sits on a budget line (section → item, the same as the Excel sheet) and is paid from a wallet.
// Wallets marked "from salary" count against the month's budget; savings wallets are recorded but don't touch it.
// Tracking adds debts, money owed, jamiyas, monthly commitments, goals and work expenses to be refunded.
// The data lives on the phone (works offline) and, once signed in with the PIN, syncs through the server.
import { state } from './state.js';
import { Store, Device, SyncState } from './store.js';
import { render, renderSoon, renderHeader } from './render.js';
import { nativeSmsOn, syncSms } from './android.js';
import { doParse } from './actions.js';
import { $ } from './util.js';
import { initPwa } from './pwa.js';
import { Sync } from './sync.js';
import { Lock } from './lock.js';
import { refreshLink, refreshServer } from './views/account.js';

// Android share sheet: a bank SMS shared to the installed web app arrives as ?text=…
let sharedText = '';
try {
  const qs = new URLSearchParams(location.search);
  sharedText = [qs.get('title'), qs.get('text')].filter(Boolean).join('\n').trim();
  if (sharedText) history.replaceState(null, '', location.pathname);
} catch (e) { sharedText = ''; }

Store.load();
state.mode = 'local';
state.link = Device.get('link') || null;
Sync.init({
  changed: renderSoon,
  status: () => (state.tab === 'settings' ? renderSoon() : renderHeader()),
});

// Each time the app is unlocked (or opened, without a lock): bring the data up to date.
function unlocked() {
  if (Device.get('account') && !SyncState.data) Sync.begin(); else Sync.now();
  refreshLink().then(renderSoon);
}

render();
initPwa();
Lock.init(unlocked);
if (!state.locked) unlocked();
refreshServer().then(() => { if (state.tab === 'settings') renderSoon(); });
if (nativeSmsOn()) syncSms();
if (sharedText) {
  state.tab = 'add'; state.addMode = 'sms'; render();
  $('#sms-in').value = sharedText; doParse();
}
