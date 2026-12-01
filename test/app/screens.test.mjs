// Snapshot of every screen, sheet and form with made-up data. These guard the Phase 1 code split:
// moving code must not change a single rendered character. Intended UI changes → `npm run test:update`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openApp } from './harness.mjs';
import { fixtureData } from './fixture.mjs';
import { matchSnapshot } from '../helpers/snapshot.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));

async function screen(name, steps, capture, data = fixtureData()) {
  const app = await openApp(data);
  try {
    for (const selector of steps) await app.click(selector);
    matchSnapshot(here, name + '.html', capture(app));
    assert.deepEqual(app.errors, [], 'script errors while rendering ' + name);
  } finally {
    app.close();
  }
}

const TABS = ['home', 'txns', 'add', 'reports', 'track', 'settings'];
for (const tab of TABS) {
  test('screen: ' + tab, () =>
    screen('tab-' + tab, tab === 'home' ? [] : ['[data-go="' + tab + '"]'], (app) => (tab === 'home' ? app.header() : '') + app.tab(tab)));
}

test('screen: home, previous month', () => screen('home-prev-month', ['[data-act="prev"]'], (app) => app.tab('home')));

test('screen: home with no data (sample mode)', () => screen('home-sample', [], (app) => app.header() + app.tab('home'), null));

test('screen: add from SMS, example parsed', () =>
  screen('add-sms-example', ['[data-go="add"]', '[data-addmode="sms"]', '[data-act="example"]'], (app) => app.tab('add')));

test('screen: add expense in EGP', () => screen('add-egp', ['[data-quick="egp"]'], (app) => app.tab('add')));

const SHEETS = {
  'edit-split': ['[data-go="txns"]', '[data-edit="t05"]'],
  'edit-reimbursement': ['[data-go="txns"]', '[data-edit="t08"]'],
  'edit-sms': ['[data-go="txns"]', '[data-edit="t03"]'],
  'modal-debt-pay': ['[data-go="track"]', '[data-modal="debt-pay"][data-id="d1"]'],
  'modal-debt-update': ['[data-go="track"]', '[data-modal="debt-update"][data-id="d2"]'],
  'modal-debt-new': ['[data-go="track"]', '[data-modal="debt-new"][data-dir="owe"]'],
  'modal-jam-edit': ['[data-go="track"]', '[data-modal="jam-edit"][data-id="j1"]'],
  'modal-bill-edit': ['[data-go="track"]', '[data-modal="bill-edit"][data-id="b2"]'],
  'modal-goal-add': ['[data-go="track"]', '[data-modal="goal-add"][data-id="g1"]'],
  'modal-reimb-get': ['[data-go="track"]', '[data-modal="reimb-get"][data-id="t08"]'],
};
for (const [name, steps] of Object.entries(SHEETS)) {
  test('sheet: ' + name, () => screen(name, steps, (app) => app.sheet()));
}
