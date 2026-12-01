// Real bank SMS formats from the user's banks (Al Rajhi, Emirates NBD, STC Bank). Wording and layout are
// kept exactly; card numbers, names, amounts and balances are made up because the repo is public.
// A case may carry a "todo" note while the parser cannot read it yet; it reports but does not fail.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as P from '../../src/core/parser.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const cases = JSON.parse(fs.readFileSync(path.join(here, '..', 'fixtures', 'sms', 'banks.json'), 'utf8'));
const now = new Date('2026-12-01T13:43:00+03:00');

for (const c of cases) {
  test('bank sms: ' + c.id, { todo: c.todo || false }, () => {
    const r = P.parseSms(c.text, { now, sender: c.sender, rules: c.rules });
    if (c.expect.ok === false) {
      assert.equal(r.ok, false, 'should be ignored, got ' + JSON.stringify({ type: r.type, amount: r.amount }));
      return;
    }
    assert.equal(r.ok, true, r.error);
    for (const [field, want] of Object.entries(c.expect)) if (field !== 'ok') assert.deepEqual(r[field], want, field);
  });
}
