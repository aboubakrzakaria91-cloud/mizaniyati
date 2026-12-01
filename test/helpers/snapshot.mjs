// Tiny file-based snapshots: one readable file per case under test/<area>/__snapshots__/.
// A missing file is written on first run; `npm run test:update` rewrites them all after an intended change.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const UPDATE = process.env.UPDATE_SNAPSHOTS === '1';

export function matchSnapshot(dir, name, actual) {
  const file = path.join(dir, '__snapshots__', name);
  if (UPDATE || !fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, actual);
    return;
  }
  const expected = fs.readFileSync(file, 'utf8');
  assert.equal(actual, expected, 'Snapshot "' + name + '" changed. If the change is intended, run: npm run test:update');
}

// Puts each tag on its own line so snapshot diffs point at the element that changed.
export function prettyHtml(html) {
  return html.replace(/>\s*</g, '>\n<').trim() + '\n';
}
