// Real bank SMS formats from the user's banks (Al Rajhi, Emirates NBD, STC Bank). Wording and layout are
// kept exactly; card numbers, names, amounts and balances are made up because the repo is public.
// Cases with a "todo" note describe what the parser must learn in Phase 2; they report but don't fail yet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadParser } from '../helpers/browser-script.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const P = loadParser();
const cases = JSON.parse(fs.readFileSync(path.join(here, '..', 'fixtures', 'sms', 'banks.json'), 'utf8'));
const now = new Date('2026-12-01T13:43:00+03:00');

for (const c of cases) {
  test('bank sms: ' + c.id, { todo: c.todo || false }, () => {
    const r = P.parseSms(c.text, { now, sender: c.sender });
    if (c.expect.ok === false) {
      assert.equal(r.ok, false, 'should be ignored, got ' + JSON.stringify({ type: r.type, amount: r.amount }));
      return;
    }
    assert.equal(r.ok, true, r.error);
    for (const [field, want] of Object.entries(c.expect)) if (field !== 'ok') assert.deepEqual(r[field], want, field);
  });
}
