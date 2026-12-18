// SMS cases with the correct result for each:
//   banks.json  — real formats from his banks (Al Rajhi, Emirates NBD, STC Bank). Wording and layout are kept
//                 exactly; card numbers, names, amounts and balances are made up because the repo is public.
//   tricky.json — the hard cases: friends' texts, promos, reminders, fraud checks, statements, foreign currencies,
//                 words hidden inside other words, English formats of other banks.
// "accept" is what happens when the message arrives unattended (iPhone link, Android reader): add, review or ignore.
// A case may carry a "todo" note while the parser cannot read it yet; it reports but does not fail.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as P from '../../src/core/parser.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(here, '..', 'fixtures', 'sms');
const cases = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort().flatMap((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).map((c) => ({ ...c, file: f.replace('.json', '') })));
const now = new Date('2026-12-01T13:43:00+03:00');

for (const c of cases) {
  test(c.file + ' sms: ' + c.id, { todo: c.todo || false }, () => {
    const r = P.parseSms(c.text, { now, sender: c.sender, rules: c.rules });
    if (c.accept) assert.equal(P.acceptSms(c.text, { now, sender: c.sender, rules: c.rules }).decision, c.accept, 'unattended decision');
    if (c.expect.ok === false) {
      assert.equal(r.ok, false, 'should be ignored, got ' + JSON.stringify({ type: r.type, amount: r.amount }));
      return;
    }
    assert.equal(r.ok, true, r.error);
    for (const [field, want] of Object.entries(c.expect)) if (field !== 'ok') assert.deepEqual(r[field], want, field);
  });
}
