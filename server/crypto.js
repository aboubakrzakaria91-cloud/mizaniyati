// Secrets: the PIN is stored only as a slow scrypt hash; codes and tokens (long and random) only as SHA-256.
import crypto from 'node:crypto';
import { promisify } from 'node:util';

const scrypt = promisify(crypto.scrypt);

export const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
export const randomToken = (bytes) => crypto.randomBytes(bytes || 32).toString('base64url');
export const newId = (prefix) => (prefix || '') + crypto.randomBytes(9).toString('base64url');

// Codes a person types or reads aloud: no 0/O, 1/I/L. Groups of four.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function newCode(length) {
  let out = '';
  while (out.length < length) {
    for (const b of crypto.randomBytes(length * 2)) {
      if (b < 248 && out.length < length) out += ALPHABET[b % 31]; // 248 = 8 × 31: no bias
    }
  }
  return out.match(/.{1,4}/g).join('-');
}
// What people actually type: lower case, spaces, dashes, Arabic-keyboard digits.
export function normCode(s) {
  return String(s || '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}
export const codeHash = (s) => sha256('code:' + normCode(s));

// A PIN is 4 to 8 digits (Arabic digits accepted).
export function normPin(pin) {
  const p = String(pin ?? '').replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
  return /^\d{4,8}$/.test(p) ? p : null;
}

const N = 16384, R = 8, P = 1;
export async function hashPin(pin) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(pin, salt, 32, { N, r: R, p: P });
  return ['scrypt', N, R, P, salt.toString('base64'), key.toString('base64')].join('$');
}
export async function checkPin(pin, stored) {
  const [alg, n, r, p, salt, key] = String(stored || '').split('$');
  if (alg !== 'scrypt' || !pin) return false;
  const want = Buffer.from(key, 'base64');
  const got = await scrypt(pin, Buffer.from(salt, 'base64'), want.length, { N: +n, r: +r, p: +p });
  return crypto.timingSafeEqual(got, want);
}
