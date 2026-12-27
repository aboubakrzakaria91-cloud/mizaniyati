// Signing in with a PIN, per device.
// - The first device is set up with the one-time setup code: it chooses the PIN and gets a recovery code.
// - More devices join with a 15-minute code made on a signed-in device, plus the PIN.
// - The recovery code (lost phone, forgotten PIN) sets a new PIN and signs every other device out.
// - Day to day the app unlocks on the phone itself; the server checks the PIN only for sensitive changes and when
//   the phone's own copy does not match (the PIN was changed on another device).
import { HttpError, json, readJson, readCookie, sessionCookie, clearSessionCookie, SESSION_COOKIE, SESSION_DAYS, clientIp } from './http.js';
import { sha256, randomToken, newId, newCode, codeHash, normPin, hashPin, checkPin } from './crypto.js';
import { tx, lockWrites } from './db.js';
import { SETUP_CODE_HASH } from './setup-code.js';

const DAY = 86400000;
// Tests (and a re-made code, if ever needed) can set the hash through the environment.
const setupHash = () => process.env.SETUP_CODE_HASH || SETUP_CODE_HASH;
const deviceName = (v) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'جهاز';
const iso = (d) => (d ? new Date(d).toISOString() : null);

// At most `max` attempts per `minutes` for one key (an address, a token).
export async function limit(db, key, max, minutes) {
  await db.query('DELETE FROM attempt WHERE key = $1 AND at < now() - make_interval(mins => $2)', [key, minutes]);
  const [{ n }] = await db.query('SELECT count(*)::int AS n FROM attempt WHERE key = $1', [key]);
  if (n >= max) throw new HttpError(429, 'too_many', 'محاولات كثيرة — حاول بعد قليل');
  await db.query('INSERT INTO attempt (key) VALUES ($1)', [key]);
}

async function newDevice(db, name) {
  const token = randomToken(32), id = newId('d');
  await db.query('INSERT INTO device (id, name, token_hash, expires_at) VALUES ($1, $2, $3, now() + make_interval(days => $4))', [id, deviceName(name), sha256(token), SESSION_DAYS]);
  return { id, name: deviceName(name), token };
}
async function newRecovery(db) {
  await db.query("UPDATE secret SET revoked_at = now() WHERE kind = 'recovery' AND revoked_at IS NULL");
  const code = newCode(16);
  await db.query("INSERT INTO secret (id, kind, hash) VALUES ($1, 'recovery', $2)", [newId('s'), codeHash(code)]);
  return code;
}
async function signedIn(db, dev, extra) {
  const [u] = await db.query('SELECT pin_changed_at FROM app_user WHERE id = 1');
  return json(200, { device: { id: dev.id, name: dev.name }, pinChangedAt: iso(u && u.pin_changed_at), ...extra }, { 'set-cookie': sessionCookie(dev.token) });
}

// This request's device, from its session cookie. The session slides: using the app keeps it alive.
export async function currentDevice(db, req, ctx) {
  const token = readCookie(req, SESSION_COOKIE);
  if (!token) return null;
  const [d] = await db.query('SELECT * FROM device WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now()', [sha256(token)]);
  if (!d) return null;
  if (Date.now() - new Date(d.last_seen).getTime() > DAY) {
    await db.query('UPDATE device SET last_seen = now(), expires_at = now() + make_interval(days => $2) WHERE id = $1', [d.id, SESSION_DAYS]);
    if (ctx) ctx.cookies.push(sessionCookie(token));
  }
  return d;
}
export async function requireDevice(db, req, ctx) {
  const d = await currentDevice(db, req, ctx);
  if (!d) throw new HttpError(401, 'signed_out', 'هذا الجهاز غير مسجّل — أدخل رمز إضافة جهاز');
  return d;
}

// The PIN, checked for one device: 5 wrong in a row → wait 15 minutes; 10 → this device is signed out.
export async function verifyPin(db, device, pinIn) {
  if (device.locked_until && new Date(device.locked_until) > new Date()) {
    const wait = Math.ceil((new Date(device.locked_until) - Date.now()) / 1000);
    throw new HttpError(423, 'locked', 'محاولات خاطئة كثيرة — انتظر ' + Math.ceil(wait / 60) + ' دقيقة', { retryAfter: wait });
  }
  const pin = normPin(pinIn);
  const [user] = await db.query('SELECT pin_hash, pin_changed_at FROM app_user WHERE id = 1');
  if (pin && user && (await checkPin(pin, user.pin_hash))) {
    if (device.pin_fails) await db.query('UPDATE device SET pin_fails = 0, locked_until = NULL WHERE id = $1', [device.id]);
    return user;
  }
  const fails = device.pin_fails + 1;
  if (fails >= 10) {
    await db.query('UPDATE device SET pin_fails = $2, revoked_at = now() WHERE id = $1', [device.id, fails]);
    throw new HttpError(401, 'signed_out', 'خرج هذا الجهاز بعد محاولات خاطئة كثيرة');
  }
  if (fails % 5 === 0) {
    await db.query("UPDATE device SET pin_fails = $2, locked_until = now() + interval '15 minutes' WHERE id = $1", [device.id, fails]);
    throw new HttpError(423, 'locked', 'محاولات خاطئة كثيرة — انتظر 15 دقيقة', { retryAfter: 900 });
  }
  await db.query('UPDATE device SET pin_fails = $2 WHERE id = $1', [device.id, fails]);
  throw new HttpError(403, 'wrong_pin', 'الرمز غير صحيح', { left: 5 - (fails % 5) });
}

export async function status(req, db, ctx) {
  const [{ n }] = await db.query('SELECT count(*)::int AS n FROM app_user');
  const d = await currentDevice(db, req, ctx);
  return json(200, { ready: n > 0, device: d ? { id: d.id, name: d.name } : null });
}

// Joining or recovering before any account exists: whoever is typing holds the setup code and picked the wrong
// form. The app moves them to the setup form with what they typed.
async function requireAccount(db) {
  if (!(await db.query('SELECT 1 FROM app_user')).length) {
    throw new HttpError(409, 'not_setup', 'الحساب لم يُعدّ بعد. هذا أول جهاز: أدخل رمز الإعداد في «إعداد الحساب لأول مرة»');
  }
}

export async function setup(req, db) {
  const b = await readJson(req, 4000);
  await limit(db, 'setup:' + clientIp(req), 10, 60);
  // The code first: a right code with a bad PIN says so, and creates nothing.
  if (!setupHash() || codeHash(b.code) !== setupHash()) throw new HttpError(403, 'bad_code', 'رمز الإعداد غير صحيح');
  const pin = normPin(b.pin);
  if (!pin) throw new HttpError(400, 'bad_pin', 'الرمز السري من 4 إلى 8 أرقام');
  const pinHash = await hashPin(pin);
  const out = await tx(db, async () => {
    await lockWrites(db);
    if ((await db.query('SELECT 1 FROM app_user')).length) throw new HttpError(409, 'already_setup', 'التطبيق مُعدّ من قبل — استخدم رمز إضافة جهاز من جهازك الآخر');
    await db.query('INSERT INTO app_user (id, pin_hash) VALUES (1, $1)', [pinHash]);
    return { dev: await newDevice(db, b.name), recovery: await newRecovery(db) };
  });
  return signedIn(db, out.dev, { recovery: out.recovery });
}

export async function join(req, db) {
  const b = await readJson(req, 4000);
  await requireAccount(db);
  await limit(db, 'join:' + clientIp(req), 10, 60);
  const pin = normPin(b.pin);
  if (!pin) throw new HttpError(400, 'bad_pin', 'الرمز من 4 إلى 8 أرقام');
  const [s] = await db.query("SELECT * FROM secret WHERE hash = $1 AND kind = 'join'", [codeHash(b.code)]);
  if (!s || s.revoked_at || s.used_at || new Date(s.expires_at) < new Date()) throw new HttpError(403, 'bad_code', 'رمز إضافة الجهاز غير صحيح أو انتهت مدته — اطلب رمزاً جديداً');
  const [user] = await db.query('SELECT pin_hash FROM app_user WHERE id = 1');
  if (!user || !(await checkPin(pin, user.pin_hash))) {
    // Five wrong PINs cancel the code.
    await db.query('UPDATE secret SET fails = fails + 1, revoked_at = CASE WHEN fails + 1 >= 5 THEN now() ELSE revoked_at END WHERE id = $1', [s.id]);
    throw new HttpError(403, 'wrong_pin', 'الرمز غير صحيح');
  }
  const dev = await tx(db, async () => {
    await lockWrites(db);
    const used = await db.query('UPDATE secret SET used_at = now(), uses = uses + 1 WHERE id = $1 AND used_at IS NULL AND revoked_at IS NULL RETURNING id', [s.id]);
    if (!used.length) throw new HttpError(403, 'bad_code', 'رمز إضافة الجهاز استُخدم من قبل');
    return newDevice(db, b.name);
  });
  return signedIn(db, dev);
}

export async function recover(req, db) {
  const b = await readJson(req, 4000);
  await requireAccount(db);
  await limit(db, 'recover:' + clientIp(req), 5, 60);
  const pin = normPin(b.pin);
  if (!pin) throw new HttpError(400, 'bad_pin', 'الرمز الجديد من 4 إلى 8 أرقام');
  const [s] = await db.query("SELECT id FROM secret WHERE hash = $1 AND kind = 'recovery' AND revoked_at IS NULL", [codeHash(b.code)]);
  if (!s) throw new HttpError(403, 'bad_code', 'رمز الاسترداد غير صحيح');
  const pinHash = await hashPin(pin);
  const out = await tx(db, async () => {
    await lockWrites(db);
    await db.query('UPDATE app_user SET pin_hash = $1, pin_changed_at = now() WHERE id = 1', [pinHash]);
    if (b.signOutOthers !== false) await db.query('UPDATE device SET revoked_at = now() WHERE revoked_at IS NULL');
    await db.query("UPDATE secret SET revoked_at = now() WHERE kind = 'join' AND revoked_at IS NULL");
    // The code just used is replaced by a new one.
    return { dev: await newDevice(db, b.name), recovery: await newRecovery(db) };
  });
  return signedIn(db, out.dev, { recovery: out.recovery });
}

// The lock screen asks here when the PIN typed does not match the phone's copy (e.g. changed on another device).
export async function checkPinRoute(req, db, ctx) {
  const me = await requireDevice(db, req, ctx);
  const b = await readJson(req, 1000);
  const user = await verifyPin(db, me, b.pin);
  return json(200, { ok: true, pinChangedAt: iso(user.pin_changed_at) });
}

export async function logout(req, db, ctx) {
  const me = await currentDevice(db, req, ctx);
  if (me) await db.query('UPDATE device SET revoked_at = now() WHERE id = $1', [me.id]);
  return json(200, { ok: true }, { 'set-cookie': clearSessionCookie() });
}

// ----- settings that need the PIN again -----
async function withPin(req, db, ctx) {
  const me = await requireDevice(db, req, ctx);
  const b = await readJson(req, 4000);
  await verifyPin(db, me, b.pin);
  return { me, b };
}

export async function devices(req, db, ctx) {
  const me = await requireDevice(db, req, ctx);
  const rows = await db.query('SELECT id, name, created_at, last_seen FROM device WHERE revoked_at IS NULL AND expires_at > now() ORDER BY created_at');
  return json(200, { devices: rows.map((r) => ({ id: r.id, name: r.name, createdAt: iso(r.created_at), lastSeen: iso(r.last_seen), current: r.id === me.id })) });
}

export async function revokeDevice(req, db, ctx) {
  const { me, b } = await withPin(req, db, ctx);
  await db.query('UPDATE device SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL', [String(b.id || '')]);
  return json(200, { ok: true }, String(b.id) === me.id ? { 'set-cookie': clearSessionCookie() } : undefined);
}

export async function joinCode(req, db, ctx) {
  await withPin(req, db, ctx);
  const code = newCode(8);
  const [row] = await tx(db, async () => {
    await db.query("UPDATE secret SET revoked_at = now() WHERE kind = 'join' AND revoked_at IS NULL AND used_at IS NULL");
    return db.query("INSERT INTO secret (id, kind, hash, expires_at) VALUES ($1, 'join', $2, now() + interval '15 minutes') RETURNING expires_at", [newId('s'), codeHash(code)]);
  });
  return json(200, { code, expiresAt: iso(row.expires_at) });
}

export async function changePin(req, db, ctx) {
  const { b } = await withPin(req, db, ctx);
  const pin = normPin(b.newPin);
  if (!pin) throw new HttpError(400, 'bad_pin', 'الرمز الجديد من 4 إلى 8 أرقام');
  const [row] = await db.query('UPDATE app_user SET pin_hash = $1, pin_changed_at = now() WHERE id = 1 RETURNING pin_changed_at', [await hashPin(pin)]);
  return json(200, { ok: true, pinChangedAt: iso(row.pin_changed_at) });
}

export async function recoveryCode(req, db, ctx) {
  await withPin(req, db, ctx);
  const recovery = await tx(db, () => newRecovery(db));
  return json(200, { recovery });
}

// ----- the iPhone link (Shortcuts): a token that can only add messages -----
export const linkHash = (token) => sha256('link:' + token);

export async function linkStatus(req, db, ctx) {
  await requireDevice(db, req, ctx);
  const [s] = await db.query("SELECT created_at, last_used_at, uses FROM secret WHERE kind = 'link' AND revoked_at IS NULL ORDER BY created_at DESC LIMIT 1");
  const [last] = await db.query("SELECT max(at) AS at FROM ingest_log WHERE result IN ('added', 'review')");
  return json(200, { linked: !!s, createdAt: iso(s && s.created_at), lastUsedAt: iso(s && s.last_used_at), uses: s ? s.uses : 0, lastAddedAt: iso(last && last.at) });
}

export async function linkCreate(req, db, ctx) {
  await withPin(req, db, ctx);
  const token = randomToken(24);
  await tx(db, async () => {
    await db.query("UPDATE secret SET revoked_at = now() WHERE kind = 'link' AND revoked_at IS NULL");
    await db.query("INSERT INTO secret (id, kind, hash) VALUES ($1, 'link', $2)", [newId('s'), linkHash(token)]);
  });
  return json(200, { token });
}

export async function linkRevoke(req, db, ctx) {
  await withPin(req, db, ctx);
  await db.query("UPDATE secret SET revoked_at = now() WHERE kind = 'link' AND revoked_at IS NULL");
  return json(200, { ok: true });
}
