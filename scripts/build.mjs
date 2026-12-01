// Builds the app from src/index.html:
//   dist/                              → what Vercel serves (page, service worker, manifest, icons)
//   android/app/src/main/assets/       → the same page for the Android app, without the service worker
// Plain Node, no shell or Python needed, so it runs the same on Windows, macOS and Vercel.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const at = (...p) => path.join(root, ...p);
const read = (p) => fs.readFileSync(at(p), 'utf8');

// src/parser.js ends with a CommonJS export block for the tests; the browser copy stops before it.
function browserParser() {
  const src = read('src/parser.js');
  const cut = src.search(/^if \(typeof module/m);
  if (cut < 0) throw new Error('src/parser.js: export block not found');
  return src.slice(0, cut);
}

const INLINE = {
  'src/style.css': () => read('src/style.css'),
  'src/parser.js (browser)': browserParser,
  'src/plan.js': () => read('src/plan.js'),
  'src/app.js': () => read('src/app.js'),
};

export function renderPage() {
  return read('src/index.html').replace(/^<!-- inline: (.+?) -->\n/gm, (_, key) => {
    if (!INLINE[key]) throw new Error('src/index.html: unknown inline marker "' + key + '"');
    return INLINE[key]();
  });
}

function copyDir(from, to, filter) {
  fs.mkdirSync(to, { recursive: true });
  for (const name of fs.readdirSync(from)) if (!filter || filter(name)) fs.copyFileSync(path.join(from, name), path.join(to, name));
}

export function build() {
  const html = renderPage();

  fs.rmSync(at('dist'), { recursive: true, force: true });
  fs.mkdirSync(at('dist'), { recursive: true });
  fs.writeFileSync(at('dist/index.html'), html);
  for (const f of ['manifest.webmanifest', 'sw.js']) fs.copyFileSync(at('pwa', f), at('dist', f));
  copyDir(at('pwa/icons'), at('dist/icons'), (n) => n.endsWith('.png'));

  const android = html.split('\n').filter((line) => !line.includes('navigator.serviceWorker.register')).join('\n');
  fs.mkdirSync(at('android/app/src/main/assets'), { recursive: true });
  fs.writeFileSync(at('android/app/src/main/assets/index.html'), android);

  return { bytes: Buffer.byteLength(html) };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { bytes } = build();
  console.log('Built dist/ and the Android asset (' + Math.round(bytes / 1024) + ' KB page).');
}
