/**
 * Changes a balance from one currency into another inside the account: coins, dollar coins and money balances such as USD or EUR.
 * Nothing moves on a blockchain. The company takes over the first currency and owes the second one instead.
 */
import { all, one, run, now, setting, setSetting, audit } from './db.js';
import { ASSETS, isCash, fail, atomic, move, balance, toAtomic, fromAtomic } from './ledger.js';
import { ready, superAdmin, log, tell, symbol, units, assetName, UUID } from './money.js';
import { livePrice } from './market.js';
import { sign } from './security.js';
import { identified } from './compliance.js';

export const QUOTE_SECONDS = 60;
export const convertOn = () => setting('convert_on') === '1';
/** The company's fee in percent, already inside every rate that a customer sees. */
export const convertFee = () => Number(setting('convert_fee')) || 0;
const scaled = (p) => BigInt(Math.round(p * 1e12));
/** What an amount becomes at today's market rate, less the fee. Rounded down. */
function result(from, to, n) {
  const a = livePrice(symbol(from)), b = livePrice(symbol(to));
  if (a === null || b === null) fail(`There is no current rate for ${symbol(a === null ? from : to)}. Try again in a few minutes.`, 503);
  const keep = 1000000n - BigInt(Math.round(convertFee() * 1e4));
  return (n * scaled(a) * 10n ** BigInt(ASSETS[to]) * keep) / (scaled(b) * 10n ** BigInt(ASSETS[from]) * 1000000n);
}
const seal = (c, q) => sign(['convert', c, q.from, q.to, q.amount, q.gets, q.at].join('|'));
/** An offer that stands for one minute. It is signed, so the form cannot change it. */
export function quote(customer, { from, to, amount }) {
  ready(customer, true); identified(customer);
  if (!convertOn()) fail('Converting is switched off at the moment.', 503);
  if (from === to) fail('Choose two different currencies.');
  if (!Object.hasOwn(ASSETS, String(to))) fail('Choose a currency from the list.');
  const n = String(amount).trim().toLowerCase() === 'all' ? balance(customer, from) : toAtomic(from, String(amount || '').trim());
  if (n <= 0n || balance(customer, from) < n) fail(`You do not have ${n > 0n ? units(from, n) : 'any of that'} available.`);
  const gets = result(from, to, n);
  if (gets <= 0n) fail('That amount is too small to convert.');
  const q = { from, to, amount: String(n), gets: String(gets), at: Date.now(), fee: convertFee() };
  return { ...q, sig: seal(customer, q) };
}
/** One unit of the first currency in the second, for reading. */
export const rateOf = (q) => Number(fromAtomic(q.to, q.gets)) / Number(fromAtomic(q.from, q.amount));
/** Makes sure an offer that comes back from a form is the one we made. */
export function checked(customer, q) { if (String(q.sig) !== seal(customer, q)) fail('Please start again.'); return q; }
function carry(customer, id, from, to, n, gets) {
  return atomic(() => {
    if (balance(customer, from) < n) fail(`You do not have ${units(from, n)} available.`);
    move('convert_out', id, `${id}:out`, from, n, [customer, 'available'], [null, 'exchange']);
    move('convert_in', id, `${id}:in`, to, gets, [null, 'exchange'], [customer, 'available']);
    run('INSERT INTO money_conversions VALUES(?,?,?,?,?,?,?,?)', id, customer, from, to, String(n), String(gets), String(convertFee()), now());
    log(id, `customer:${customer}`, `converted ${units(from, n)} to ${units(to, gets)}`);
    tell(customer, 'You converted money', `**${units(from, n)}** became **${units(to, gets)}** in your Whitmore balance. If this was not you, change your password and contact us.`);
    return conversion(id);
  });
}
const known = (customer, id) => { const old = conversion(id); if (old && old.customer_id !== customer) fail('Please start again.', 409); return old; };
/** A person accepts an offer. It is refused when it is too old or the market has moved against it, and a new one is shown. */
export function accept(customer, q, id) {
  ready(customer);
  if (!UUID.test(String(id))) fail('Please start again.');
  const old = known(customer, id); if (old) return old;
  identified(customer);
  if (!convertOn()) fail('Converting is switched off at the moment.', 503);
  checked(customer, q);
  const n = BigInt(q.amount), gets = BigInt(q.gets), best = result(q.from, q.to, n);
  if (Date.now() - Number(q.at) > QUOTE_SECONDS * 1000 || gets * 1000n > best * 1002n) fail('The rate has changed. Look at the new one and confirm again.', 409);
  return carry(customer, id, q.from, q.to, n, gets);
}
/** A company's approvers need time, so it gets the rate of the moment when the last one agrees, and never less than `least`. */
export function convertLater(customer, { from, to, amount, least }, id) {
  ready(customer);
  const old = known(customer, id); if (old) return old;
  identified(customer);
  if (!convertOn()) fail('Converting is switched off at the moment.', 503);
  const gets = result(from, to, BigInt(amount));
  if (gets < BigInt(least)) fail('The rate has fallen by more than 2% since this was asked for. Please ask again.', 409);
  return carry(customer, id, from, to, BigInt(amount), gets);
}
export const conversion = (id) => one('SELECT * FROM money_conversions WHERE id=?', id);
export const conversions = (customer) => all('SELECT * FROM money_conversions WHERE customer_id=? ORDER BY created DESC LIMIT 50', customer);

// ---- For staff
/** For each currency: what customers are owed, and what really came in less what was sent out. The difference is the company's own risk. */
export function position() {
  const owed = new Map(), got = new Map();
  for (const r of all("SELECT a.asset,a.owner_id,e.delta FROM money_entries e JOIN money_accounts a ON a.id=e.account_id WHERE a.owner_id IS NOT NULL OR a.bucket='outside'")) { const m = r.owner_id === null ? got : owed, d = BigInt(r.delta); m.set(r.asset, (m.get(r.asset) || 0n) + (r.owner_id === null ? -d : d)); }
  return [...new Set([...owed.keys(), ...got.keys()])].map((asset) => { const o = owed.get(asset) || 0n, g = got.get(asset) || 0n, p = livePrice(symbol(asset)); return { asset, name: assetName(asset), owed: o, got: g, gap: g - o, usd: p === null ? null : Number(fromAtomic(asset, g - o)) * p }; })
    .filter((x) => x.owed || x.got).sort((a, b) => (a.usd ?? 0) - (b.usd ?? 0) || a.asset.localeCompare(b.asset));
}
export function saveConvert(admin, { on, fee }) {
  const who = superAdmin(admin), f = String(fee ?? '').trim();
  if (!/^\d{1,2}(\.\d{1,2})?$/.test(f) || Number(f) > 10) fail('The fee must be between 0 and 10%, with at most two decimals.');
  setSetting('convert_on', on === '1' ? '1' : '0'); setSetting('convert_fee', String(Number(f))); audit(who, 'Changed converting', `${on === '1' ? 'On' : 'Off'}, fee ${Number(f)}%`);
}
/** What the company earned in fees and what NOWPayments charged for the deposits, in US dollars at the price of each moment. */
export function earnings() {
  const sums = {}, get = (k) => sums[k] || 0, cost = Number(setting('provider_cost')) || 0;
  let unpriced = 0;
  for (const r of all("SELECT j.kind,a.asset,e.delta,p.usd FROM money_entries e JOIN money_accounts a ON a.id=e.account_id JOIN money_journal j ON j.id=e.journal_id LEFT JOIN money_prices p ON p.journal_id=j.id WHERE a.bucket='fees' OR (a.bucket='outside' AND j.kind='deposit')")) {
    const price = r.usd ?? (symbol(r.asset) === 'USDT' ? 1 : null);
    if (price === null) { unpriced++; continue; }
    const key = r.kind === 'withdrawal_fee' && isCash(r.asset) ? 'bank_fee' : r.kind;
    sums[key] = get(key) + Math.abs(Number(fromAtomic(r.asset, r.delta))) * Number(price);
  }
  const bank = get('bank_fee'), crypto = get('withdrawal_fee'), loans = get('loan_fee') + get('interest'), deposits = get('deposit'), spent = deposits * cost / 100;
  return { bank, crypto, loans, deposits, cost, spent, net: bank + crypto + loans - spent, unpriced };
}
