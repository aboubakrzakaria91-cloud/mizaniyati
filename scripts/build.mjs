// Builds the app from src/:
//   dist/                         → what Vercel serves: index.html, hashed assets in assets/ (script, styles,
//                                   self-hosted fonts), the service worker with its precache list, manifest, icons
//   android/app/src/main/assets/  → one self-contained page for the Android app (no service worker, system fonts)
// The JavaScript is ES modules (src/app/main.js imports the rest), bundled by esbuild. Hashed file names change
// whenever the content does, so they can be cached for a year and a new version is never mixed with an old one.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const at = (...p) => path.join(root, ...p);
const read = (p) => fs.readFileSync(at(p), 'utf8');
const hash = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 10);

function appBundle() {
  const result = buildSync({
    entryPoints: [at('src/app/main.js')],
    bundle: true,
    format: 'iife',
    target: 'es2020', // iOS 14+ and current Android WebView; the source needs no down-levelling
    charset: 'utf8', // keep Arabic text readable instead of \u escapes
    legalComments: 'none',
    write: false,
    logLevel: 'silent',
  });
  return result.outputFiles[0].text;
}

// The two typefaces (SIL Open Font License), Arabic and Latin letters only, served from our own address so the app
// works offline and no request leaves for Google.
const FONTS = [
  { pkg: 'ibm-plex-sans-arabic', family: 'IBM Plex Sans Arabic', weights: [400, 500, 600] },
  { pkg: 'readex-pro', family: 'Readex Pro', weights: [400, 500, 600, 700] },
];
function fonts() {
  const files = [], css = [];
  for (const f of FONTS) {
    for (const w of f.weights) {
      const src = read(path.join('node_modules/@fontsource', f.pkg, w + '.css'));
      for (const block of src.split(/(?=\/\* )/)) {
        const m = block.match(/\/\* (\S+)-(arabic|latin)-(\d+)-normal \*\//);
        if (!m) continue;
        const name = `${f.pkg}-${m[2]}-${w}-normal.woff2`;
        const range = block.match(/unicode-range:\s*([^;]+);/)[1];
        files.push({ name, from: at('node_modules/@fontsource', f.pkg, 'files', name) });
        css.push(`@font-face{font-family:'${f.family}';font-style:normal;font-display:swap;font-weight:${w};src:url(fonts/${name}) format('woff2');unicode-range:${range}}`);
      }
    }
  }
  return { files, css: css.join('\n') };
}

// src/index.html marks where the styles and the script go: linked files on the web, inline for Android.
function page(styles, script) {
  return read('src/index.html')
    .replace('<!-- build: styles -->', styles)
    .replace('<!-- build: script -->', script);
}

export function renderPage() {
  return page('<style>\n' + read('src/style.css') + '</style>', '<script>\n' + appBundle() + '</script>');
}

function copyDir(from, to, filter) {
  fs.mkdirSync(to, { recursive: true });
  for (const name of fs.readdirSync(from)) if (!filter || filter(name)) fs.copyFileSync(path.join(from, name), path.join(to, name));
}

export function build() {
  const js = appBundle(), styles = read('src/style.css'), font = fonts();
  const css = font.css + '\n' + styles;
  const jsName = `app.${hash(js)}.js`, cssName = `app.${hash(css)}.css`;

  fs.rmSync(at('dist'), { recursive: true, force: true });
  fs.mkdirSync(at('dist/assets/fonts'), { recursive: true });
  fs.writeFileSync(at('dist/assets', jsName), js);
  fs.writeFileSync(at('dist/assets', cssName), css);
  for (const f of font.files) fs.copyFileSync(f.from, at('dist/assets/fonts', f.name));
  for (const f of FONTS) fs.copyFileSync(at('node_modules/@fontsource', f.pkg, 'LICENSE'), at('dist/assets/fonts', f.pkg + '-OFL.txt'));

  const preload = font.files.find((f) => f.name === 'ibm-plex-sans-arabic-arabic-400-normal.woff2');
  const html = page(
    `<link rel="preload" href="assets/fonts/${preload.name}" as="font" type="font/woff2" crossorigin>\n<link rel="stylesheet" href="assets/${cssName}">`,
    `<script src="assets/${jsName}"></script>`,
  );
  fs.writeFileSync(at('dist/index.html'), html);
  fs.copyFileSync(at('pwa/manifest.webmanifest'), at('dist/manifest.webmanifest'));
  copyDir(at('pwa/icons'), at('dist/icons'), (n) => n.endsWith('.png'));

  // The service worker learns the exact files of this build; its version changes with any of them.
  const precache = ['./', 'manifest.webmanifest', `assets/${jsName}`, `assets/${cssName}`, ...font.files.map((f) => 'assets/fonts/' + f.name),
    ...fs.readdirSync(at('dist/icons')).map((n) => 'icons/' + n)];
  const version = hash(html + precache.join('|'));
  fs.writeFileSync(at('dist/sw.js'), read('pwa/sw.js').replace("'__VERSION__'", JSON.stringify(version)).replace('[/* __PRECACHE__ */]', JSON.stringify(precache)));

  // Android: one self-contained page (its WebView has no service worker for local files); fonts fall back to the system's.
  fs.mkdirSync(at('android/app/src/main/assets'), { recursive: true });
  fs.writeFileSync(at('android/app/src/main/assets/index.html'), page('<style>\n' + styles + '</style>', '<script>\n' + js + '</script>'));

  return { bytes: Buffer.byteLength(html) + Buffer.byteLength(js) + Buffer.byteLength(css), version };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { bytes, version } = build();
  console.log('Built dist/ (' + Math.round(bytes / 1024) + ' KB page, script and styles; version ' + version + ') and the Android page.');
}
