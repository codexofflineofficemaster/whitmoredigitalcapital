/**
 * The ledger for real customer money. Every movement is a balanced, permanent entry; a balance is only ever the sum of entries.
 * It shares nothing with the practice ledger in platform-ledger.js, so made-up money can never appear here.
 */
import { randomUUID, createHash } from 'node:crypto';
import { db, one, all, run, now } from './db.js';
import { usdPrice, fx, CASH } from './market.js';
export { CASH };

/** Decimal places for each coin on each network. The network matters: the same coin can differ between them. Money balances such as USD:cash exist only inside an account. */
export const ASSETS = Object.freeze({
  'BTC:bitcoin': 8, 'ETH:ethereum': 18, 'LTC:litecoin': 8, 'DOGE:dogecoin': 8, 'SOL:solana': 9, 'TRX:tron': 6, 'BNB:bsc': 18,
  'USDT:tron': 6, 'USDT:ethereum': 6, 'USDT:solana': 6, 'USDT:bsc': 18,
  'USDC:ethereum': 6, 'USDC:solana': 6, 'DAI:ethereum': 18, 'BCH:bitcoincash': 8, 'ADA:cardano': 6, 'AVAX:avalanche': 18, 'LINK:ethereum': 18,
  ...Object.fromEntries(CASH.map((c) => [`${c}:cash`, 2])),
});
export const isCash = (asset) => asset.endsWith(':cash');
export const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
export function toAtomic(asset, amount) {
  if (!Object.hasOwn(ASSETS, asset)) fail('Choose a coin from the list.');
  if (typeof amount !== 'string' || !/^(0|[1-9]\d{0,29})(\.\d+)?$/.test(amount)) fail('Enter an amount, for example 0.5.');
  const [whole, part = ''] = amount.split('.');
  if (part.length > ASSETS[asset]) fail(`Use at most ${ASSETS[asset]} decimal places for this coin.`);
  const n = BigInt(whole + part.padEnd(ASSETS[asset], '0'));
  if (n <= 0n) fail('The amount must be more than zero.');
  return n;
}
export function fromAtomic(asset, value) {
  const n = BigInt(value), places = ASSETS[asset], s = (n < 0n ? -n : n).toString().padStart(places + 1, '0'), part = s.slice(-places).replace(/0+$/, '');
  return `${n < 0n ? '-' : ''}${s.slice(0, -places)}${part && `.${part}`}`;
}
let trying = false;
export function atomic(work) {
  db.exec('BEGIN IMMEDIATE');
  try { const r = work(); db.exec(trying ? 'ROLLBACK' : 'COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}
/** Runs a step to see if it would work, and keeps nothing of it, not even its emails. The step must use atomic() once. */
export function rehearse(work) { trying = true; try { return work(); } finally { trying = false; } }
/** owner null is the company's side. Its 'outside' account stands for crypto that came in or went out. */
function account(owner, asset, bucket) {
  const old = one('SELECT id FROM money_accounts WHERE owner_id IS ? AND asset=? AND bucket=?', owner, asset, bucket);
  if (old) return old.id;
  const id = randomUUID(); run('INSERT INTO money_accounts VALUES(?,?,?,?)', id, owner, asset, bucket); return id;
}
const sum = (id) => all('SELECT delta FROM money_entries WHERE account_id=?', id).reduce((a, x) => a + BigInt(x.delta), 0n);
export const balance = (owner, asset, bucket = 'available') => { const a = one('SELECT id FROM money_accounts WHERE owner_id IS ? AND asset=? AND bucket=?', owner, asset, bucket); return a ? sum(a.id) : 0n; };
/** Moves an amount from one place to another, once for each key. Call it inside atomic(). */
export function move(kind, reference, key, asset, amount, [fromOwner, fromBucket], [toOwner, toBucket]) {
  const n = BigInt(amount), print = createHash('sha256').update(JSON.stringify([kind, reference, asset, String(n), fromOwner, fromBucket, toOwner, toBucket])).digest('hex');
  if (n <= 0n) fail('The amount must be more than zero.');
  const old = one('SELECT * FROM money_journal WHERE key=?', key);
  if (old) { if (old.fingerprint !== print) fail('This was already recorded with different details.', 409); return old.id; }
  if (fromOwner !== null && balance(fromOwner, asset, fromBucket) < n) fail(`There is not enough ${asset.split(':')[0]} for this.`);
  const from = account(fromOwner, asset, fromBucket), to = account(toOwner, asset, toBucket), id = randomUUID();
  run('INSERT INTO money_journal(id,key,fingerprint,kind,reference,created) VALUES(?,?,?,?,?,?)', id, key, print, kind, reference, now());
  run('INSERT INTO money_entries VALUES(?,?,?)', id, from, String(-n)); run('INSERT INTO money_entries VALUES(?,?,?)', id, to, String(n));
  run('UPDATE money_journal SET posted=1 WHERE id=?', id);
  const price = usdPrice(asset.split(':')[0]), rates = fx();
  if (rates) run('INSERT OR IGNORE INTO money_fx VALUES(?,?)', rates.day, JSON.stringify(rates.perUsd));
  if (price !== null) run('INSERT INTO money_prices VALUES(?,?,?)', id, String(price), rates?.day ?? null);
  return id;
}
/** What a customer holds, by coin and network. */
export function holdings(owner) {
  const got = new Map();
  for (const a of all('SELECT * FROM money_accounts WHERE owner_id=?', owner)) { const x = got.get(a.asset) || { asset: a.asset, available: 0n, held: 0n, invested: 0n, pledged: 0n }; x[a.bucket] = sum(a.id); got.set(a.asset, x); }
  return [...got.values()].filter((x) => x.available + x.held + x.invested + x.pledged > 0n);
}
/** Checks the whole ledger against itself, the open withdrawals and the credited deposits. Returns the problems found. */
export function checkBooks() {
  const bad = [], journals = new Map(), held = new Map(), add = (m, k, n) => m.set(k, (m.get(k) || 0n) + n), kept = new Map(), pledged = new Map();
  for (const e of all('SELECT e.*,a.asset FROM money_entries e JOIN money_accounts a ON a.id=e.account_id')) add(journals, `${e.journal_id} ${e.asset}`, BigInt(e.delta));
  for (const [k, n] of journals) if (n !== 0n) bad.push(`Entry ${k} does not balance.`);
  for (const j of all('SELECT id FROM money_journal WHERE posted=0 OR id NOT IN (SELECT journal_id FROM money_entries)')) bad.push(`Entry ${j.id} is incomplete.`);
  for (const a of all('SELECT * FROM money_accounts WHERE owner_id IS NOT NULL')) { const n = sum(a.id); if (n < 0n) bad.push(`Customer ${a.owner_id} has less than zero ${a.asset}.`); if (a.bucket === 'held') add(held, `${a.owner_id} ${a.asset}`, n); if (a.bucket === 'invested') add(kept, `${a.owner_id} ${a.asset}`, n); if (a.bucket === 'pledged') add(pledged, `${a.owner_id} ${a.asset}`, n); }
  for (const p of all("SELECT * FROM money_payouts WHERE status IN ('held','approved')")) add(held, `${p.customer_id} ${p.asset}`, -BigInt(p.atomic_amount));
  for (const [k, n] of held) if (n !== 0n) bad.push(`The amount on hold for customer ${k} does not match the open withdrawals.`);
  for (const x of all("SELECT * FROM money_investments WHERE status IN ('signing','active')")) add(kept, `${x.customer_id} ${x.asset}`, -BigInt(x.value));
  for (const [k, n] of kept) if (n !== 0n) bad.push(`The amount invested for customer ${k} does not match their open investments.`);
  for (const x of all('SELECT * FROM money_loans')) add(pledged, `${x.customer_id} ${x.pledge_asset}`, -BigInt(x.pledged));
  for (const [k, n] of pledged) if (n !== 0n) bad.push(`The crypto pledged by customer ${k} does not match their loans.`);
  for (const d of all("SELECT d.id FROM money_deposits d WHERE credit='credited' AND NOT EXISTS(SELECT 1 FROM money_entries e JOIN money_accounts a ON a.id=e.account_id WHERE e.journal_id=d.journal_id AND a.owner_id=d.customer_id AND a.asset=d.asset AND a.bucket='available' AND e.delta=d.credited_atomic)")) bad.push(`Deposit ${d.id} does not match its entry.`);
  for (const p of all("SELECT id FROM money_payouts WHERE status='sent' AND NOT EXISTS(SELECT 1 FROM money_journal j WHERE j.key=money_payouts.id||':sent')")) bad.push(`Withdrawal ${p.id} has no entry.`);
  return bad;
}
