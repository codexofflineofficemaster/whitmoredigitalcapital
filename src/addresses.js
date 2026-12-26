/** Checks a withdrawal address before anyone pays it. Checksums catch typing mistakes; they cannot show who owns an address. */
import { createHash } from 'node:crypto';

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function base58(s) {
  let n = 0n;
  for (const c of s) { const i = B58.indexOf(c); if (i < 0) return null; n = n * 58n + BigInt(i); }
  let hex = n ? n.toString(16) : ''; if (hex.length % 2) hex = `0${hex}`;
  return Buffer.concat([Buffer.alloc(s.match(/^1*/)[0].length), Buffer.from(hex, 'hex')]);
}
const sha = (b) => createHash('sha256').update(b).digest();
/** Base58 with a checksum, starting with one of the version bytes. */
function base58check(s, versions) {
  const b = base58(s);
  return !!b && b.length === 25 && versions.includes(b[0]) && sha(sha(b.subarray(0, 21))).subarray(0, 4).equals(b.subarray(21));
}
const B32 = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l', GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
/** Segwit addresses: bech32 for version 0, bech32m for later versions. */
function segwit(address, prefix) {
  if (address !== address.toLowerCase() && address !== address.toUpperCase()) return false;
  const s = address.toLowerCase();
  if (!s.startsWith(`${prefix}1`) || s.length > 90) return false;
  const data = [...s.slice(prefix.length + 1)].map((c) => B32.indexOf(c));
  if (data.length < 8 || data.includes(-1)) return false;
  let chk = 1;
  for (const v of [...[...prefix].map((c) => c.charCodeAt(0) >> 5), 0, ...[...prefix].map((c) => c.charCodeAt(0) & 31), ...data]) {
    const top = chk >>> 25; chk = ((chk & 0x1ffffff) << 5) ^ v;
    GEN.forEach((g, i) => { if ((top >>> i) & 1) chk ^= g; });
  }
  const version = data[0], bits = (data.length - 7) * 5, bytes = Math.floor(bits / 8);
  const spare = parseInt(data.slice(1, -6).map((x) => x.toString(2).padStart(5, '0')).join('').slice(bytes * 8) || '0', 2);
  return version <= 16 && bits % 8 < 5 && spare === 0 && (version === 0 ? [20, 32].includes(bytes) : bytes >= 2 && bytes <= 40) && (chk >>> 0) === (version === 0 ? 1 : 0x2bc830a3);
}
/** Cardano addresses are bech32 without a length limit. */
function cardano(a) {
  if (!/^addr1[02-9ac-hj-np-z]{50,100}$/.test(a)) return false;
  let chk = 1;
  for (const v of [...[...'addr'].map((c) => c.charCodeAt(0) >> 5), 0, ...[...'addr'].map((c) => c.charCodeAt(0) & 31), ...[...a.slice(5)].map((c) => B32.indexOf(c))]) { const top = chk >>> 25; chk = ((chk & 0x1ffffff) << 5) ^ v; GEN.forEach((g, i) => { if ((top >>> i) & 1) chk ^= g; }); }
  return (chk >>> 0) === 1;
}
/** Bitcoin Cash addresses in their own format. The old format looks exactly like a Bitcoin address, so it is not accepted. */
const CASH_GEN = [0x98f2bc8e61n, 0x79b76d99e2n, 0xf33e5fb3c4n, 0xae2eabe2a8n, 0x1e4f43e470n];
function cashaddr(a) {
  const s = a.toLowerCase().replace(/^bitcoincash:/, '');
  if ((a !== a.toLowerCase() && a !== a.toUpperCase()) || !/^[qp][02-9ac-hj-np-z]{41}$/.test(s)) return false;
  let chk = 1n;
  for (const v of [...[...'bitcoincash'].map((c) => c.charCodeAt(0) & 31), 0, ...[...s].map((c) => B32.indexOf(c))]) { const top = chk >> 35n; chk = ((chk & 0x07ffffffffn) << 5n) ^ BigInt(v); CASH_GEN.forEach((g, i) => { if ((top >> BigInt(i)) & 1n) chk ^= g; }); }
  return chk === 1n;
}
const evm = (a) => /^0x[0-9a-fA-F]{40}$/.test(a) && !/^0x0{40}$/.test(a);
const RULES = {
  bitcoin: (a) => base58check(a, [0x00, 0x05]) || segwit(a, 'bc'),
  litecoin: (a) => base58check(a, [0x30, 0x32]) || segwit(a, 'ltc'),
  dogecoin: (a) => base58check(a, [0x1e, 0x16]),
  tron: (a) => base58check(a, [0x41]),
  ethereum: evm,
  bsc: evm,
  avalanche: evm,
  cardano,
  bitcoincash: cashaddr,
  solana: (a) => /^.{32,44}$/.test(a) && base58(a)?.length === 32,
};
export const validAddress = (network, address) => typeof address === 'string' && address.length <= 130 && !!RULES[network]?.(address);
