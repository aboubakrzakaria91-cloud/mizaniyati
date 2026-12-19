// Talking to the server: same address, the session cookie travels by itself, errors come back in Arabic.

export class ApiError extends Error {
  constructor(status, code, message, data) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data || {};
  }
}

export async function api(method, path, body) {
  let res;
  try {
    res = await fetch('/api/' + path, {
      method,
      headers: body !== undefined ? { 'content-type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
      cache: 'no-store',
    });
  } catch (e) {
    throw new ApiError(0, 'offline', 'لا يوجد اتصال بالإنترنت');
  }
  let data = null;
  try { data = await res.json(); } catch (e) { data = null; }
  if (!res.ok) throw new ApiError(res.status, (data && data.error) || 'error', (data && data.msg) || 'تعذّر الاتصال بالخادم', data);
  return data;
}

// What this phone is called in the list of devices, guessed from the browser.
export function guessDeviceName() {
  const ua = navigator.userAgent || '';
  if (/iPhone/.test(ua)) return 'آيفون';
  if (/iPad/.test(ua)) return 'آيباد';
  if (/Android/.test(ua)) return 'أندرويد';
  return 'متصفح';
}
