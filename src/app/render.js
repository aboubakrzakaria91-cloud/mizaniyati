// Draws the current tab, the header and the bottom sheet from the state.
import { resetLearned } from './model.js';
import { state } from './state.js';
import { $ } from './util.js';
import { renderAdd } from './views/add.js';
import { renderHome } from './views/home.js';
import { renderPlan } from './views/plan.js';
import { renderSettings } from './views/settings.js';
import { renderSheet } from './views/sheet.js';
import { renderTrack } from './views/track.js';
import { renderTxns } from './views/txns.js';

// ---------- rendering ----------
export function render() {
  resetLearned();
  renderHeader();
  document.querySelectorAll('section[data-tab]').forEach((s) => (s.hidden = s.dataset.tab !== state.tab));
  document.querySelectorAll('nav.tabs button, .top [data-go]').forEach((b) => b.setAttribute('aria-current', b.dataset.go === state.tab ? 'page' : 'false'));
  const fn = { home: renderHome, txns: renderTxns, add: renderAdd, reports: renderPlan, track: renderTrack, settings: renderSettings }[state.tab];
  fn($('section[data-tab="' + state.tab + '"]'));
  renderSheet();
}

export function renderHeader() {
  const hijri = new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura-nu-' + (state.profile.digits === 'arab' ? 'arab' : 'latn'), { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
  $('#hijri').textContent = hijri;
  $('#storechip').textContent = state.mode === 'cloud' ? 'محفوظ في حسابك' : state.mode === 'local' ? 'محفوظ على هذا الجهاز' : 'جارِ التحميل…';
}
