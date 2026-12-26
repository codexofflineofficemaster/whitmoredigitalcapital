import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { APP_SECRET } from './env.js';

const scrypt = promisify(crypto.scrypt);
const OPTS = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(pw.normalize('NFKC'), salt, 32, OPTS);
  return `${salt.toString('base64')}.${key.toString('base64')}`;
}
export async function checkPassword(pw, stored) {
  // A missing account still costs one hash, so timing does not reveal who is registered.
  const [s, k] = (stored || `${Buffer.alloc(16).toString('base64')}.${Buffer.alloc(32).toString('base64')}`).split('.');
  const key = await scrypt(String(pw).normalize('NFKC'), Buffer.from(s, 'base64'), 32, OPTS);
  return crypto.timingSafeEqual(key, Buffer.from(k, 'base64')) && Boolean(stored);
}
export const token = (n = 32) => crypto.randomBytes(n).toString('base64url');
export const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');

const boxKey = crypto.scryptSync(APP_SECRET, 'whitmore-box', 32);
export function seal(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', boxKey, iv);
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}
export function unseal(b64) {
  if (!b64) return '';
  const b = Buffer.from(b64, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', boxKey, b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
}

/** The same box for whole files, tied to what the file belongs to, so one record can never be shown as another. */
export function sealFile(buf, about) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', boxKey, iv).setAAD(Buffer.from(about)), body = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]);
}
export function openFile(box, about) {
  const b = Buffer.from(box), d = crypto.createDecipheriv('aes-256-gcm', boxKey, b.subarray(0, 12)).setAAD(Buffer.from(about)).setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]);
}

// Signed links that never expire, e.g. unsubscribe.
export const sign = (s) => crypto.createHmac('sha256', boxKey).update(s).digest('base64url').slice(0, 32);

const A32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function newTotpSecret() {
  return [...crypto.randomBytes(32)].map((b) => A32[b & 31]).join('');
}
function hotp(secret, counter) {
  let bits = '';
  for (const c of secret) bits += A32.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map((x) => parseInt(x, 2)));
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const h = crypto.createHmac('sha1', key).update(msg).digest();
  const o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
export const totpNow = (secret, t = Date.now()) => hotp(secret, Math.floor(t / 30000));
/** Returns the matching time step, or 0. Callers store it so a code cannot be used twice. */
export function checkTotp(secret, code, lastStep = 0, t = Date.now()) {
  const now = Math.floor(t / 30000);
  const clean = String(code || '').replace(/\s/g, '');
  for (const step of [now, now - 1, now + 1]) if (step > lastStep && hotp(secret, step) === clean) return step;
  return 0;
}
