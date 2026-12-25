/** Strictly simulated money. This module has no network or signing capability. */
import { randomUUID, createHash } from 'node:crypto';
import { db, one, all, run, now } from './db.js';
import { PROD } from './env.js';

export const sandboxEnabled = () => !PROD && process.env.WHITMORE_SANDBOX === '1';
export const ASSETS = Object.freeze({
  'BTC:bitcoin': 8, 'BCH:bitcoincash': 8, 'ETH:ethereum': 18,
  'USDT:ethereum': 6, 'USDC:ethereum': 6, 'USDT:tron': 6,
  'SOL:solana': 9, 'LTC:litecoin': 8, 'DOGE:dogecoin': 8,
});
const fail = (message) => { const e = new Error(message); e.status = 400; throw e; };
const enabled = () => { if (!sandboxEnabled()) fail('Sandbox is disabled'); };
const assertAsset = (asset) => { if (!Object.hasOwn(ASSETS, asset)) fail('Unknown asset and network'); };
const integer = (v) => {
  if (typeof v !== 'string' || !/^-?(0|[1-9]\d{0,59})$/.test(v) || v === '-0') fail('Invalid atomic amount');
  return BigInt(v);
};
export function toAtomic(asset, amount) {
  assertAsset(asset);
  if (typeof amount !== 'string' || !/^(0|[1-9]\d{0,29})(\.\d+)?$/.test(amount)) fail('Enter a positive decimal amount');
  const [whole, fraction = ''] = amount.split('.');
  const scale = ASSETS[asset];
  if (fraction.length > scale) fail('Too many decimal places for this asset');
  const n = BigInt(whole + fraction.padEnd(scale, '0'));
  if (n <= 0n) fail('Amount must be greater than zero');
  return n.toString();
}
export function fromAtomic(asset, amount) {
  assertAsset(asset);
  const n = integer(amount), abs = (n < 0n ? -n : n).toString().padStart(ASSETS[asset]+1,'0');
  const decimals = ASSETS[asset], tail = abs.slice(-decimals).replace(/0+$/, '');
  return (n < 0n ? '-' : '') + abs.slice(0,-decimals) + (tail ? '.' + tail : '');
}
function atomic(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const result = fn(); db.exec('COMMIT'); return result; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}
function account(owner, asset, bucket) {
  assertAsset(asset);
  const existing = one('SELECT id FROM sandbox_accounts WHERE owner_id IS ? AND asset=? AND bucket=?', owner, asset, bucket);
  if (existing) return existing.id;
  const id = randomUUID();
  run('INSERT INTO sandbox_accounts VALUES(?,?,?,?)', id, owner, asset, bucket);
  return id;
}
function balance(id) {
  return all('SELECT delta FROM sandbox_entries e JOIN sandbox_journal j ON j.id=e.journal_id WHERE e.account_id=? AND j.posted=1', id)
    .reduce((sum, x) => sum + integer(x.delta), 0n);
}
function postInside(kind, reference, key, entries) {
  if (entries.length < 2 || entries.length > 100) fail('Need at least two ledger lines');
  const lines = entries.map(([id, delta]) => ({ id, delta: integer(delta).toString() })).sort((a,b) => a.id.localeCompare(b.id));
  if (new Set(lines.map(l => l.id)).size !== lines.length || lines.some(l => l.delta === '0')) fail('Duplicate or zero ledger line');
  const fingerprint = createHash('sha256').update(JSON.stringify([kind, reference, lines])).digest('hex');
  const previous = one('SELECT * FROM sandbox_journal WHERE idempotency=?', key);
  if (previous) {
    if (previous.fingerprint !== fingerprint || !previous.posted) fail('Conflicting idempotency key');
    return previous.id;
  }
  const totals = new Map();
  for (const line of lines) {
    const a = one('SELECT * FROM sandbox_accounts WHERE id=?', line.id);
    if (!a) fail('Unknown ledger account');
    const delta = integer(line.delta);
    totals.set(a.asset, (totals.get(a.asset) || 0n) + delta);
    const next = balance(a.id) + delta;
    integer(next.toString());
    if (a.owner_id !== null && next < 0n) fail('Insufficient sandbox funds');
  }
  if ([...totals.values()].some(n => n !== 0n)) fail('Journal must balance in each asset');
  const id = randomUUID();
  run('INSERT INTO sandbox_journal(id,idempotency,fingerprint,kind,reference,created) VALUES(?,?,?,?,?,?)', id,key,fingerprint,kind,reference,now());
  for (const line of lines) run('INSERT INTO sandbox_entries VALUES(?,?,?)',id,line.id,line.delta);
  run('UPDATE sandbox_journal SET posted=1 WHERE id=?',id);
  return id;
}
const event = (id, actor, action) => run('INSERT INTO sandbox_events VALUES(?,?,?,?,?)',randomUUID(),id,actor,action,now());
const request = (id) => one('SELECT * FROM sandbox_requests WHERE id=?',id);
const activeCustomer = (id) => {
  const c = one('SELECT verified,disabled FROM customers WHERE id=?',id);
  if (!c?.verified || c.disabled) fail('Confirm your email and use an active customer account');
};
const reviewer = (id) => {
  const a = one('SELECT role,perms,disabled FROM admins WHERE id=?',id);
  if (!a || a.disabled || !(a.role === 'super' || JSON.parse(a.perms).includes('sandbox_money'))) fail('Sandbox finance permission required');
};
export function createRequest(customer, kind, asset, amount, id) {
  enabled(); activeCustomer(customer);
  if (!['deposit','withdrawal'].includes(kind) || typeof id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) fail('Invalid request');
  const n = toAtomic(asset,amount);
  return atomic(() => {
    const old = request(id);
    if (old) {
      if (old.customer_id !== customer || old.kind !== kind || old.asset !== asset || old.atomic_amount !== n) fail('Conflicting request ID');
      return old;
    }
    run('INSERT INTO sandbox_requests(id,customer_id,kind,asset,atomic_amount,status,created,updated) VALUES(?,?,?,?,?,?,?,?)', id,customer,kind,asset,n,kind==='deposit'?'requested':'held',now(),now());
    if (kind === 'withdrawal') postInside('hold',id,id+':hold',[[account(customer,asset,'available'),(-integer(n)).toString()],[account(customer,asset,'held'),n]]);
    event(id,'customer:'+customer,'created');
    return request(id);
  });
}
/** Staff may simulate deposits and approve withdrawals; second staff member settles them.
 * Settlement NEVER sends a transaction or creates an address. */
export function reviewRequest(admin, id, action) {
  enabled(); reviewer(admin);
  if (!['approve','settle','reject'].includes(action)) fail('Invalid action');
  return atomic(() => {
    const r = request(id);
    if (!r) fail('Unknown request');
    const n = r.atomic_amount, minus = (-integer(n)).toString();
    const available = () => account(r.customer_id,r.asset,'available');
    const held = () => account(r.customer_id,r.asset,'held');
    const clearing = () => account(null,r.asset,'clearing');
    if (action==='reject') {
      if (!['requested','held','approved'].includes(r.status)) fail('Request cannot be rejected');
      if (r.kind==='withdrawal') postInside('release',id,id+':release',[[held(),minus],[available(),n]]);
      run("UPDATE sandbox_requests SET status='rejected',second_reviewer=?,updated=? WHERE id=?",admin,now(),id);
    } else if (action==='approve') {
      if (!['requested','held'].includes(r.status)) fail('Request cannot be approved');
      activeCustomer(r.customer_id);
      run("UPDATE sandbox_requests SET status='approved',first_reviewer=?,updated=? WHERE id=?",admin,now(),id);
    } else {
      if (r.status!=='approved' || !r.first_reviewer || r.first_reviewer===admin) fail('A different reviewer must settle an approved request');
      reviewer(r.first_reviewer);
      activeCustomer(r.customer_id);
      const lines = r.kind==='deposit' ? [[clearing(),minus],[available(),n]] : [[held(),minus],[clearing(),n]];
      postInside(r.kind,id,id+':settle',lines);
      run("UPDATE sandbox_requests SET status='settled',second_reviewer=?,updated=? WHERE id=?",admin,now(),id);
    }
    event(id,'admin:'+admin,action);
    return request(id);
  });
}
export function wallet(customer) {
  enabled();
  return all('SELECT id,asset,bucket FROM sandbox_accounts WHERE owner_id=? ORDER BY asset,bucket',customer)
    .map(a => ({asset:a.asset,bucket:a.bucket,amount:fromAtomic(a.asset,balance(a.id).toString())}));
}
export const customerRequests = (customer) => { enabled(); return all('SELECT * FROM sandbox_requests WHERE customer_id=? ORDER BY created DESC',customer); };
export const staffRequests = () => { enabled(); return all('SELECT * FROM sandbox_requests ORDER BY created DESC LIMIT 200'); };
