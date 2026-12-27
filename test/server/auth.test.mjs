// Signing in with a PIN: setup, adding a device, lockouts, recovery, and the checks around them.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { freshServer, device } from './api.mjs';
import { codeHash } from '../../server/crypto.js';

const SETUP = 'TEST-SETU-PCOD-E234-5678';
process.env.SETUP_CODE_HASH = codeHash(SETUP);

let pg;
beforeEach(async () => { pg = await freshServer(); });

async function setUp(pin = '2468') {
  const phone = device('آيفون');
  const r = await phone.call('POST', 'auth/setup', { code: SETUP, pin, name: 'آيفون' });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return { phone, recovery: r.data.recovery };
}

test('setup: needs the setup code, happens once, and signs the first device in', async () => {
  const a = device();
  assert.deepEqual((await a.call('GET', 'auth/status')).data, { ready: false, device: null });
  assert.equal((await a.call('POST', 'auth/setup', { code: 'WRONG', pin: '2468' })).status, 403);
  assert.equal((await a.call('POST', 'auth/setup', { code: SETUP, pin: '12' })).status, 400);
  const { phone, recovery } = await setUp();
  assert.match(recovery, /^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/);
  assert.match(phone.cookie, /^__Host-mz=/);
  const st = (await phone.call('GET', 'auth/status')).data;
  assert.equal(st.ready, true);
  assert.equal(st.device.name, 'آيفون');
  // A second setup is refused, even with the right code.
  assert.equal((await device().call('POST', 'auth/setup', { code: SETUP, pin: '1111' })).status, 409);
  // The PIN and codes are stored only as hashes.
  const user = (await pg.query('SELECT pin_hash FROM app_user')).rows[0];
  assert.match(user.pin_hash, /^scrypt\$/);
  assert.equal((await pg.query("SELECT count(*)::int AS n FROM secret WHERE hash LIKE '%" + recovery.slice(0, 4) + "%'")).rows[0].n, 0);
});

test('before any account exists, joining and recovery say so; a right setup code with a bad PIN creates nothing', async () => {
  const a = device();
  const join = await a.call('POST', 'auth/join', { code: SETUP, pin: '2468' });
  assert.equal(join.status, 409);
  assert.equal(join.data.error, 'not_setup');
  assert.equal((await a.call('POST', 'auth/recover', { code: SETUP, pin: '2468' })).data.error, 'not_setup');
  const half = await a.call('POST', 'auth/setup', { code: SETUP, pin: '1' });
  assert.equal(half.status, 400);
  assert.equal(half.data.error, 'bad_pin', 'the code itself was right');
  assert.equal((await a.call('GET', 'auth/status')).data.ready, false);
});

test('setup: Arabic digits in the PIN and loose typing of the code are accepted', async () => {
  const a = device();
  const r = await a.call('POST', 'auth/setup', { code: SETUP.toLowerCase().replace(/-/g, ' '), pin: '٢٤٦٨' });
  assert.equal(r.status, 200);
  assert.equal((await a.call('POST', 'auth/pin', { pin: '2468' })).status, 200);
});

test('writes from another site are refused; the iPhone link is exempt', async () => {
  const a = device();
  assert.equal((await a.call('POST', 'auth/setup', { code: SETUP, pin: '2468' }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await a.call('POST', 'auth/setup', { code: SETUP, pin: '2468' }, { origin: null })).status, 403);
  assert.equal((await a.call('POST', 'ingest', { key: 'x', text: 'y' }, { origin: null })).status, 401); // reaches the token check
});

test('join: a second phone needs a fresh code from the first one and the PIN', async () => {
  const { phone } = await setUp();
  const android = device('أندرويد');
  assert.equal((await android.call('POST', 'admin/join-code', { pin: '2468' })).status, 401); // not signed in
  assert.equal((await phone.call('POST', 'admin/join-code', { pin: '0000' })).status, 403); // wrong PIN
  const { code } = (await phone.call('POST', 'admin/join-code', { pin: '2468' })).data;
  assert.match(code, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal((await android.call('POST', 'auth/join', { code, pin: '1357', name: 'أندرويد' })).status, 403);
  const ok = await android.call('POST', 'auth/join', { code, pin: '2468', name: 'أندرويد' });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.device.name, 'أندرويد');
  // The code works once.
  assert.equal((await device().call('POST', 'auth/join', { code, pin: '2468' })).status, 403);
  const list = (await phone.call('GET', 'admin/devices')).data.devices;
  assert.deepEqual(list.map((d) => [d.name, d.current]), [['آيفون', true], ['أندرويد', false]]);
});

test('join: a code expires after 15 minutes and dies after 5 wrong PINs', async () => {
  const { phone } = await setUp();
  let { code } = (await phone.call('POST', 'admin/join-code', { pin: '2468' })).data;
  await pg.query("UPDATE secret SET expires_at = now() - interval '1 second' WHERE kind = 'join'");
  assert.equal((await device().call('POST', 'auth/join', { code, pin: '2468' })).status, 403);
  ({ code } = (await phone.call('POST', 'admin/join-code', { pin: '2468' })).data);
  for (let i = 0; i < 5; i++) assert.equal((await device().call('POST', 'auth/join', { code, pin: '0000' })).status, 403);
  assert.equal((await device().call('POST', 'auth/join', { code, pin: '2468' })).status, 403);
});

test('PIN: 5 wrong → wait 15 minutes; 10 wrong → this device is signed out', async () => {
  const { phone } = await setUp();
  for (let i = 1; i <= 4; i++) {
    const r = await phone.call('POST', 'auth/pin', { pin: '0000' });
    assert.equal(r.status, 403);
    assert.equal(r.data.left, 5 - i);
  }
  assert.equal((await phone.call('POST', 'auth/pin', { pin: '0000' })).status, 423);
  assert.equal((await phone.call('POST', 'auth/pin', { pin: '2468' })).status, 423, 'still locked, even with the right PIN');
  await pg.query('UPDATE device SET locked_until = now() - interval \'1 second\'');
  for (let i = 0; i < 4; i++) await phone.call('POST', 'auth/pin', { pin: '0000' });
  const last = await phone.call('POST', 'auth/pin', { pin: '0000' });
  assert.equal(last.status, 401);
  assert.equal((await phone.call('GET', 'auth/status')).data.device, null);
});

test('PIN: a right PIN clears the count', async () => {
  const { phone } = await setUp();
  for (let i = 0; i < 4; i++) await phone.call('POST', 'auth/pin', { pin: '0000' });
  assert.equal((await phone.call('POST', 'auth/pin', { pin: '2468' })).status, 200);
  assert.equal((await phone.call('POST', 'auth/pin', { pin: '0000' })).data.left, 4);
});

test('changing the PIN needs the old one', async () => {
  const { phone } = await setUp();
  assert.equal((await phone.call('POST', 'admin/pin', { pin: '1111', newPin: '9999' })).status, 403);
  const r = await phone.call('POST', 'admin/pin', { pin: '2468', newPin: '9753' });
  assert.equal(r.status, 200);
  assert.ok(r.data.pinChangedAt);
  assert.equal((await phone.call('POST', 'auth/pin', { pin: '9753' })).status, 200);
});

test('recovery: a lost phone — new PIN, every other device out, a new recovery code', async () => {
  const { phone, recovery } = await setUp();
  const { code } = (await phone.call('POST', 'admin/join-code', { pin: '2468' })).data;
  const android = device();
  await android.call('POST', 'auth/join', { code, pin: '2468' });
  const fresh = device('آيفون جديد');
  assert.equal((await fresh.call('POST', 'auth/recover', { code: 'AAAA-BBBB-CCCC-DDDD', pin: '1212' })).status, 403);
  const r = await fresh.call('POST', 'auth/recover', { code: recovery, pin: '1212', name: 'آيفون جديد' });
  assert.equal(r.status, 200);
  assert.notEqual(r.data.recovery, recovery);
  assert.equal((await phone.call('GET', 'auth/status')).data.device, null);
  assert.equal((await android.call('GET', 'auth/status')).data.device, null);
  assert.equal((await fresh.call('POST', 'auth/pin', { pin: '1212' })).status, 200);
  // The old recovery code is spent.
  assert.equal((await device().call('POST', 'auth/recover', { code: recovery, pin: '3434' })).status, 403);
});

test('revoking a device and signing out', async () => {
  const { phone } = await setUp();
  const { code } = (await phone.call('POST', 'admin/join-code', { pin: '2468' })).data;
  const android = device();
  const joined = await android.call('POST', 'auth/join', { code, pin: '2468' });
  assert.equal((await phone.call('POST', 'admin/devices/revoke', { id: joined.data.device.id, pin: '2468' })).status, 200);
  assert.equal((await android.call('POST', 'sync', { v: 1, since: 0, changes: [] })).status, 401);
  assert.equal((await phone.call('POST', 'auth/logout')).status, 200);
  assert.equal(phone.cookie, null);
});

test('rate limits: guessing setup codes from one address stops after 10 tries an hour', async () => {
  const a = device();
  for (let i = 0; i < 10; i++) await a.call('POST', 'auth/setup', { code: 'GUESS' + i, pin: '2468' });
  assert.equal((await a.call('POST', 'auth/setup', { code: SETUP, pin: '2468' })).status, 429);
});
