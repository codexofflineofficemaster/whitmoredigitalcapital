/** The locked backup file: compressed, then encrypted with the recovery code. Uses no settings, so a new, empty server can open one. */
import crypto from 'node:crypto';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';

const MAGIC = Buffer.from('WDCBK1\n'), HEAD = MAGIC.length + 8 + 12, A32 = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789+'.slice(0, 31);
/** 40 letters and numbers without look-alikes, in groups of five. About 198 bits. */
export const newCode = () => Array.from({ length: 40 }, () => A32[crypto.randomInt(A32.length)]).join('').match(/.{5}/g).join('-');
export const cleanCode = (s) => { const x = String(s || '').toUpperCase().replace(/[\s-]/g, ''); return x.length === 40 && [...x].every((c) => A32.includes(c)) ? x.match(/.{5}/g).join('-') : ''; };
const keyOf = (code) => Buffer.from(crypto.hkdfSync('sha256', code, 'whitmore-offsite', 'encrypt', 32));
/** A short mark that shows which code locked a file, without helping anyone find the code. */
export const codeMark = (code) => Buffer.from(crypto.hkdfSync('sha256', code, 'whitmore-offsite', 'mark', 8));
const count = (into) => new Transform({ transform(d, _e, next) { into.hash.update(d); into.bytes += d.length; next(null, d); } });
const counter = () => ({ hash: crypto.createHash('sha256'), bytes: 0 });

/** Returns { bytes, sha } of the locked file and plainSha of what went in. */
export async function lockFile(from, to, code) {
  const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', keyOf(code), iv), head = Buffer.concat([MAGIC, codeMark(code), iv]), plain = counter(), out = counter();
  cipher.setAAD(head);
  let first = true;
  const wrap = new Transform({ transform(d, _e, next) { if (first) { first = false; this.push(head); } next(null, d); }, flush(done) { this.push(cipher.getAuthTag()); done(); } });
  await pipeline(fs.createReadStream(from), count(plain), zlib.createGzip(), cipher, wrap, count(out), fs.createWriteStream(to, { mode: 0o600 }));
  return { bytes: out.bytes, sha: out.hash.digest('hex'), plainSha: plain.hash.digest('hex') };
}
/** Writes the readable file only if every byte is as it was locked. A changed file leaves nothing behind. Returns { sha }. */
export async function openFile(from, to, code) {
  const size = fs.statSync(from).size, head = Buffer.alloc(HEAD), tag = Buffer.alloc(16), fd = fs.openSync(from, 'r');
  try { fs.readSync(fd, head, 0, HEAD, 0); if (size > HEAD + 16) fs.readSync(fd, tag, 0, 16, size - 16); } finally { fs.closeSync(fd); }
  if (size <= HEAD + 16 || !head.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error('This is not a Whitmore backup file.');
  if (!head.subarray(MAGIC.length, MAGIC.length + 8).equals(codeMark(code))) throw new Error('This recovery code does not open this backup. It may belong to an older or newer one.');
  const open = crypto.createDecipheriv('aes-256-gcm', keyOf(code), head.subarray(MAGIC.length + 8)), plain = counter();
  open.setAAD(head); open.setAuthTag(tag);
  try { await pipeline(fs.createReadStream(from, { start: HEAD, end: size - 17 }), open, zlib.createGunzip(), count(plain), fs.createWriteStream(to, { mode: 0o600 })); } catch { fs.rmSync(to, { force: true }); throw new Error('This backup file is damaged or was changed.'); }
  return { sha: plain.hash.digest('hex') };
}
