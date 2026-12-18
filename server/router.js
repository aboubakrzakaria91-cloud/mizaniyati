// Every /api/… request: routing, the same-site check for writes, the database connection and errors in Arabic.
import { HttpError, json, sameOrigin } from './http.js';
import { withDb } from './db.js';
import * as auth from './auth.js';
import { sync } from './sync.js';
import { ingest } from './ingest.js';

async function health(req, db) {
  await db.query('SELECT 1');
  return json(200, { ok: true });
}

const ROUTES = {
  'GET health': health,
  'GET auth/status': auth.status,
  'POST auth/setup': auth.setup,
  'POST auth/join': auth.join,
  'POST auth/recover': auth.recover,
  'POST auth/pin': auth.checkPinRoute,
  'POST auth/logout': auth.logout,
  'GET admin/devices': auth.devices,
  'POST admin/devices/revoke': auth.revokeDevice,
  'POST admin/join-code': auth.joinCode,
  'POST admin/pin': auth.changePin,
  'POST admin/recovery': auth.recoveryCode,
  'GET admin/link': auth.linkStatus,
  'POST admin/link': auth.linkCreate,
  'POST admin/link/revoke': auth.linkRevoke,
  'POST sync': sync,
  'POST ingest': ingest,
};
// The iPhone shortcut is not a web page and sends no Origin; it proves itself with its link token instead.
const NO_ORIGIN_CHECK = new Set([ingest]);

export async function handle(req) {
  const url = new URL(req.url);
  // On Vercel every /api/… path is rewritten to the one function with ?path=…
  const path = (url.searchParams.get('path') ?? url.pathname.replace(/^\/api\//, '')).replace(/^\/+|\/+$/g, '');
  const route = ROUTES[req.method + ' ' + path];
  if (!route) return json(404, { error: 'not_found', msg: 'غير موجود' });
  if (req.method === 'POST' && !NO_ORIGIN_CHECK.has(route) && !sameOrigin(req)) return json(403, { error: 'origin', msg: 'طلب من مصدر غير معروف' });
  const ctx = { cookies: [] };
  try {
    const res = await withDb((db) => route(req, db, ctx));
    if (!ctx.cookies.length || res.headers.has('set-cookie')) return res;
    const headers = new Headers(res.headers);
    for (const c of ctx.cookies) headers.append('set-cookie', c);
    return new Response(res.body, { status: res.status, headers });
  } catch (e) {
    if (e instanceof HttpError) return json(e.status, { error: e.code, msg: e.message, ...(e.extra || {}) });
    // Never the request itself: it may hold a bank message.
    console.error('api', path, e && e.message);
    return json(500, { error: 'server', msg: 'حدث خطأ في الخادم — حاول مرة أخرى' });
  }
}
