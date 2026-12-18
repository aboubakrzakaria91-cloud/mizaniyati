// Runs the API in-process against a fresh PGlite database, with "devices" that keep their own cookie.
import { PGlite } from '@electric-sql/pglite';
import { handle } from '../../server/router.js';
import { useDatabase, pgliteOpener } from '../../server/db.js';

export const ORIGIN = 'https://mizaniyati.test';

export async function freshServer() {
  const pg = new PGlite();
  useDatabase(pgliteOpener(pg));
  return pg;
}

export function device(name = 'جهاز') {
  let cookie = null;
  const dev = {
    name,
    get cookie() { return cookie; },
    set cookie(v) { cookie = v; },
    async call(method, path, body, opts = {}) {
      const headers = new Headers(opts.headers || {});
      if (!headers.has('origin') && opts.origin !== null) headers.set('origin', opts.origin || ORIGIN);
      headers.set('host', 'mizaniyati.test');
      if (cookie) headers.set('cookie', cookie);
      let payload;
      if (body !== undefined) {
        if (typeof body === 'string') payload = body;
        else { payload = JSON.stringify(body); if (!headers.has('content-type')) headers.set('content-type', 'application/json'); }
      }
      const res = await handle(new Request(ORIGIN + '/api/' + path, { method, headers, body: payload }));
      for (const c of res.headers.getSetCookie()) {
        const [pair] = c.split(';');
        const [k, v] = pair.split('=');
        if (k === '__Host-mz') cookie = v ? k + '=' + v : null;
      }
      const ct = res.headers.get('content-type') || '';
      const data = res.status === 204 ? null : ct.includes('json') ? await res.json() : await res.text();
      return { status: res.status, data, headers: res.headers };
    },
  };
  return dev;
}
