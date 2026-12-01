// Loads a browser script (written for <script> tags, not as a module) and returns what it exports.
// Used until Phase 1 turns src/parser.js into an ES module.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

export function loadParser() {
  const context = vm.createContext({ module: { exports: {} }, console });
  const file = path.join(root, 'src', 'parser.js');
  vm.runInContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
  return context.module.exports;
}
