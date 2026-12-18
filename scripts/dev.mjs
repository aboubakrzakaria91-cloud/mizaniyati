// Local development server: builds the app, serves dist/ on http://localhost:8765 with the same headers as Vercel
// (vercel.json, so a Content-Security-Policy problem shows up here first) and rebuilds when src/ or pwa/ changes.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from './build.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const port = Number(process.env.PORT) || 8765;

// vercel.json header rules: «/(.*)»-style sources become regular expressions.
const toRegExp = (source) => new RegExp('^' + source.split('(.*)').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.*)') + '$');
const headerRules = JSON.parse(fs.readFileSync(path.join(root, 'vercel.json'), 'utf8')).headers.map((r) => ({ re: toRegExp(r.source), headers: r.headers }));
function vercelHeaders(urlPath) {
  const out = {};
  for (const r of headerRules) if (r.re.test(urlPath)) for (const h of r.headers) out[h.key] = h.value;
  return out;
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function rebuild() {
  try {
    const { bytes } = build();
    console.log(new Date().toLocaleTimeString() + ' built (' + Math.round(bytes / 1024) + ' KB)');
  } catch (e) {
    console.error('Build failed:', e.message);
  }
}

function fileFor(urlPath) {
  let p;
  try { p = decodeURIComponent(urlPath.split('?')[0]); } catch { return null; }
  const full = path.join(dist, path.normalize(p));
  if (full !== dist && !full.startsWith(dist + path.sep)) return null; // no escaping dist/
  if (fs.existsSync(full) && fs.statSync(full).isDirectory()) return path.join(full, 'index.html');
  return full;
}

rebuild();
let timer;
for (const dir of ['src', 'pwa']) {
  fs.watch(path.join(root, dir), { recursive: true }, () => { clearTimeout(timer); timer = setTimeout(rebuild, 120); });
}

http.createServer((req, res) => {
  if (req.url.startsWith('/api/')) {
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ error: 'not_found', msg: 'لا يوجد خادم بعد' }));
    return;
  }
  const file = fileFor(req.url);
  if (!file || !fs.existsSync(file)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }
  res.writeHead(200, {
    ...vercelHeaders(req.url.split('?')[0]),
    'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': 'no-store',
  });
  fs.createReadStream(file).pipe(res);
}).listen(port, () => console.log('ميزانيتي dev server → http://localhost:' + port));
