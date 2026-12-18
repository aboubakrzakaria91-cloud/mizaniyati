// HTTP helpers for the API: JSON answers in Arabic, the session cookie, and who is asking.

export class HttpError extends Error {
  constructor(status, code, message, extra) {
    super(message);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export function json(status, body, headers) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

export function text(status, body) {
  return new Response(body, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } });
}

export async function readJson(req, maxBytes) {
  const raw = await req.text();
  if (raw.length > (maxBytes || 1e6)) throw new HttpError(413, 'too_large', 'الطلب أكبر من المسموح');
  if (!raw) return {};
  try {
    const v = JSON.parse(raw);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch (e) {
    throw new HttpError(400, 'bad_json', 'طلب غير صالح');
  }
}

// One cookie holds this device's session. __Host- means: this exact site only, HTTPS only, the whole site.
// HttpOnly keeps it away from page scripts; SameSite=Strict keeps other sites from using it.
export const SESSION_COOKIE = '__Host-mz';
export const SESSION_DAYS = 400; // the longest a browser keeps a cookie; renewed as the app is used

export function readCookie(req, name) {
  for (const part of (req.headers.get('cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return null;
}
export const sessionCookie = (token) => `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${SESSION_DAYS * 86400}; HttpOnly; Secure; SameSite=Strict`;
export const clearSessionCookie = () => `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;

// Writes must come from the app's own pages: browsers always send Origin with a POST, and no CORS headers are
// ever sent, so no other site can call the API with his cookie.
export function sameOrigin(req) {
  const origin = req.headers.get('origin');
  if (!origin) return false;
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || new URL(req.url).host;
  try { return new URL(origin).host === host; } catch (e) { return false; }
}

export function clientIp(req) {
  return (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || req.headers.get('x-real-ip') || 'local';
}
