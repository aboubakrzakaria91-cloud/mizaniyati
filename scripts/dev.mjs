// Local development server: builds the app, serves dist/ on http://localhost:8765 with the same headers as Vercel
// (vercel.json, so a Content-Security-Policy problem shows up here first) and rebuilds when src/ or pwa/ changes.
// /api/… runs the real server code against a local PGlite database in .data/ (or DATABASE_URL, if set).
// The setup code for this local database is printed when it starts.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from './build.mjs';
import { handle } from '../server/router.js';
import { useDatabase, pgliteOpener } from '../server/db.js';
import { codeHash } from '../server/crypto.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const port = Number(process.env.PORT) || 8765;

if (!process.env.DATABASE_URL) {
  const { PGlite } = await import('@electric-sql/pglite');
  fs.mkdirSync(path.join(root, '.data'), { recursive: true });
  useDatabase(pgliteOpener(new PGlite(path.join(root, '.data', 'pglite'))));
  // A fixed, local-only setup code: the real one (SETUP-CODE.txt) is never used against a test database.
  process.env.SETUP_CODE_HASH = codeHash('LOCAL-DEV0-SETU-P234');
  console.log('Local database in .data/ — setup code: LOCAL-DEV0-SETU-P234');
}

// Node request → Web Request → the API → Node response.
async function api(req, res) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) if (v !== undefined) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
  const body = chunks.length ? Buffer.concat(chunks) : undefined;
  const out = await handle(new Request('http://localhost:' + port + req.url, { method: req.method, headers, body: req.method === 'GET' ? undefined : body }));
  const head = {};
  out.headers.forEach((v, k) => { if (k !== 'set-cookie') head[k] = v; });
  const cookies = out.headers.getSetCookie();
  if (cookies.length) head['set-cookie'] = cookies;
  res.writeHead(out.status, head);
  res.end(Buffer.from(await out.arrayBuffer()));
}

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
    api(req, res).catch((e) => { console.error(e); res.writeHead(500); res.end(); });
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
