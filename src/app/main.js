// ===== ميزانيتي =====
// Every expense sits on a budget line (section → item, the same as the Excel sheet) and is paid from a wallet.
// Wallets marked "from salary" count against the month's budget; savings wallets are recorded but don't touch it.
// Tracking adds debts, money owed, jamiyas, monthly commitments, goals and work expenses to be refunded.
import { state } from './state.js';
import { Store } from './store.js';
import { render } from './render.js';
import { nativeSmsOn, syncSms } from './android.js';
import { doParse } from './actions.js';
import { $ } from './util.js';
import { initPwa } from './pwa.js';

// Android share sheet: a bank SMS shared to the installed web app arrives as ?text=…
let sharedText = '';
try {
  const qs = new URLSearchParams(location.search);
  sharedText = [qs.get('title'), qs.get('text')].filter(Boolean).join('\n').trim();
  if (sharedText) history.replaceState(null, '', location.pathname);
} catch (e) { sharedText = ''; }

Store.load();
state.mode = 'local';
render();
initPwa();
if (nativeSmsOn()) syncSms();
if (sharedText) {
  state.tab = 'add'; state.addMode = 'sms'; render();
  $('#sms-in').value = sharedText; doParse();
}
