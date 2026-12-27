/**
 * Real deposits and withdrawals, open to every customer once a super admin switches deposits on.
 * Deposits are automatic: NOWPayments reports a payment, we ask NOWPayments ourselves, and the amount that arrived is credited once.
 * Withdrawals are manual: the customer asks, staff approve, pay from the company wallet outside this software, then press Completed.
 */
import { customerMay, notHere } from './markets.js';
import crypto from 'node:crypto';
import { all, one, run, now, setting, setSetting, audit } from './db.js';
import { SETTINGS } from './defaults.js';
import { SITE_URL } from './env.js';
import { ASSETS, isCash, fail, atomic, move, balance, holdings, toAtomic, fromAtomic } from './ledger.js';
import { CODES, call, decimal, minimums } from './nowpayments.js';
import { validAddress } from './addresses.js';
import { usdPrice, fx } from './market.js';
import { readBank, bankLabel, saveBank, bankOf, hasReceipt, saveReceipt, receiptOf } from './bank.js';
import { sendTemplate, link } from './mail.js';
import { withdrawalHold } from './fraud.js';
import { report } from './health.js';
import { identified, checkTransaction, transactionClear } from './compliance.js';
import { checkTotp, unseal } from './security.js';

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAYMENT_ID = /^[1-9]\d{0,29}$/;
const NETWORK = { bitcoin: 'Bitcoin', ethereum: 'Ethereum (ERC-20)', tron: 'Tron (TRC-20)', solana: 'Solana', litecoin: 'Litecoin', dogecoin: 'Dogecoin', bsc: 'BNB Smart Chain (BEP-20)', bitcoincash: 'Bitcoin Cash', cardano: 'Cardano', avalanche: 'Avalanche C-Chain', cash: 'Balance' };
/** The value in US dollars, or null without a current price. A dollar coin counts as one dollar. */
export const dollars = (asset, n) => { const p = symbol(asset) === 'USDT' ? 1 : usdPrice(symbol(asset)); return p === null ? null : Number(fromAtomic(asset, n)) * p; };
export const symbol = (asset) => asset.split(':')[0];
export const network = (asset) => ({ 'ETH:ethereum': 'Ethereum', 'TRX:tron': 'Tron' })[asset] || NETWORK[asset.split(':')[1]];
export const assetName = (asset) => (isCash(asset) ? `${symbol(asset)} balance` : `${symbol(asset)} on ${network(asset)}`);
export const units = (asset, n) => `${fromAtomic(asset, n)} ${symbol(asset)}`;

// ---- Who can use it
/** Open to every customer while deposits are switched on. Anyone with a record keeps their wallet when they are switched off. */
export const moneyOpen = (c) => !!c && (depositsOpen() || !!one('SELECT 1 FROM money_accounts WHERE owner_id=?', c.id));
export const accountReady = (c) => !!(c.verified && c.totp && !c.disabled);
/** Companies whose approvers have just agreed to a step. Filled only while that one step runs. */
const agreed = new Set();
export function asCompany(id, work) { agreed.add(id); try { return work(); } finally { agreed.delete(id); } }
export function ready(id, moneyIn = false) {
  const c = one('SELECT * FROM customers WHERE id=?', id);
  if (!moneyOpen(c)) fail('This is not open yet.', 404);
  if (!accountReady(c)) fail('Confirm your email and turn on two-step login first.');
  if (c.kind === 'company' && !moneyIn && !agreed.has(id)) fail('This needs the agreement of your company\'s approvers.', 403);
  return c;
}
/** Runs a step after a fresh code from the authenticator app. The code is used up only when the step worked. */
export function withCode(id, code, work) {
  const c = one('SELECT totp,totp_step FROM customers WHERE id=?', id);
  if (!c?.totp) fail('Turn on two-step login first.');
  const step = checkTotp(unseal(c.totp), code, c.totp_step);
  if (!step) fail('That code is not right or has been used. Wait for the next one.');
  const r = work(); run('UPDATE customers SET totp_step=? WHERE id=?', step, id); return r;
}
export function staff(id, perm = 'money') {
  const a = one('SELECT * FROM admins WHERE id=? AND disabled=0', id);
  if (!a || !(a.role === 'super' || JSON.parse(a.perms).includes(perm))) fail(`Your role does not include ${perm === 'loans' ? 'loans' : 'deposits and withdrawals'}.`, 403);
  if (!a.totp || setting('admin_2fa') === '0') fail('Turn on two-step login for admins before handling real money.', 403);
  return a;
}
export const log = (ref, actor, action) => run('INSERT INTO money_events(ref,actor,action,created) VALUES(?,?,?,?)', ref, actor, action, now());
export const events = (ref) => all('SELECT * FROM money_events WHERE ref=? ORDER BY id', ref);
export function tell(customer, subject, message, page = '/account/wallet') {
  const c = one('SELECT name,email FROM customers WHERE id=?', customer);
  sendTemplate('money', c.email, { name: c.name, subject, message, link: link(page) });
}

// ---- Deposits
export const deposit = (id) => one('SELECT * FROM money_deposits WHERE id=?', id);
export const deposits = (customer) => all('SELECT * FROM money_deposits WHERE customer_id=? ORDER BY created DESC LIMIT 100', customer);
export const connected = () => !!setting('nowpayments_key');
export const depositsOpen = () => connected() && setting('money_on') === '1';
export const ipnReady = () => !!setting('nowpayments_ipn') && SITE_URL.startsWith('https://');
export const ipnUrl = `${SITE_URL}/hooks/nowpayments`;
const STATES = new Set(['waiting', 'confirming', 'confirmed', 'sending', 'partially_paid', 'finished', 'failed', 'refunded', 'expired']);
const ENDED = ['finished', 'failed', 'refunded', 'expired'];
/** Last known smallest payment for each coin: { asset: { coin, usd } }, and when it was read. */
export function smallest() { try { const m = JSON.parse(setting('nowpayments_min')); return m && m.list ? m : { at: null, list: {} }; } catch { return { at: null, list: {} }; } }
export async function refreshMinimums(key) { const list = await minimums(key); setSetting('nowpayments_min', JSON.stringify({ at: now(), list })); return list; }
/** Once an hour while deposits are on. */
export async function minimumsDue() { if (depositsOpen()) try { await refreshMinimums(); report('payments'); } catch (e) { report('payments', e); } }
const SCALE = 30;
/** The provider's decimal amount in the coin's smallest unit, or null if it does not fit exactly. */
function exact(asset, text) {
  const n = decimal(String(text ?? '')), step = 10n ** BigInt(SCALE - ASSETS[asset]);
  return n === null || n % step ? null : (n / step).toString();
}
function read(d, data) {
  const bad = () => fail('The payment provider sent an answer that does not match this deposit.', 502);
  if (!data || typeof data !== 'object' || Array.isArray(data)) bad();
  const id = String(data.payment_id ?? '');
  if (!PAYMENT_ID.test(id) || (d.provider_id && d.provider_id !== id) || !STATES.has(data.payment_status)
    || String(data.pay_currency).toLowerCase() !== CODES[d.asset]) bad();
  // A later payment to the same address may carry its parent's order number and price.
  if (!d.parent_id && (data.order_id !== d.id || String(data.price_currency).toLowerCase() !== 'usd' || decimal(String(data.price_amount)) !== decimal(d.price_usd))) bad();
  return { id, status: data.payment_status, paid: exact(d.asset, data.actually_paid ?? '0') };
}
export const mayDeposit = (customer) => customerMay('deposits', customer) || !!one("SELECT 1 FROM money_loans WHERE customer_id=? AND status IN ('approved','pledged','active')", customer);
export async function createDeposit(customer, asset, usd, id) {
  ready(customer, true); identified(customer);
  if (!depositsOpen()) fail('Deposits are not switched on yet.', 503);
  // Someone with an approved or running loan can always add money: to pledge, to repay, or to keep the loan healthy.
  if (!mayDeposit(customer)) fail(notHere('deposits'), 403);
  if (!UUID.test(String(id)) || !Object.hasOwn(CODES, asset)) fail('Choose a coin from the list.');
  if (typeof usd !== 'string' || !/^(0|[1-9]\d{0,6})(\.\d{1,2})?$/.test(usd) || !Number(usd)) fail('Enter an amount in US dollars, for example 25 or 1.50.');
  const least = smallest().list[asset]?.usd;
  if (least && Number(usd) < least) fail(`The smallest deposit in ${assetName(asset)} is about $${(Math.ceil(least * 100) / 100).toFixed(2)} right now. Add more, or choose another coin.`);
  const old = deposit(id);
  if (old) return old.customer_id === customer && old.asset === asset && old.price_usd === usd ? old : fail('Please start the deposit again.', 409);
  atomic(() => {
    run("INSERT INTO money_deposits(id,customer_id,asset,price_usd,status,created,updated) VALUES(?,?,?,?,'creating',?,?)", id, customer, asset, usd, now(), now());
    log(id, `customer:${customer}`, 'started');
  });
  let d = deposit(id);
  try {
    const data = await call('/payment', { body: {
      price_amount: Number(usd), price_currency: 'usd', pay_currency: CODES[asset], order_id: id, order_description: 'Account deposit',
      ...(ipnReady() ? { ipn_callback_url: ipnUrl } : {}),
    } });
    const got = read(d, data), quoted = decimal(String(data.pay_amount ?? '')), memo = data.payin_extra_id ? String(data.payin_extra_id) : null;
    if (!/^[A-Za-z0-9:]{10,120}$/.test(String(data.pay_address)) || !quoted || (memo && !/^[\w-]{1,64}$/.test(memo))) fail('The payment provider did not send payment details.', 502);
    atomic(() => { run('UPDATE money_deposits SET provider_id=?,address=?,memo=?,pay_amount=?,updated=? WHERE id=?', got.id, data.pay_address, memo, String(data.pay_amount), now(), id); apply(id, got); });
  } catch (e) {
    // The provider may have made the payment even though its answer was lost, so this is never tried again by itself.
    d = deposit(id);
    // A clear refusal made no payment. Anything else is unsure.
    if (!d.provider_id) atomic(() => { run('UPDATE money_deposits SET status=?,updated=? WHERE id=?', e.refused ? 'failed' : 'unverified', now(), id); log(id, 'system', e.refused ? 'NOWPayments refused the request' : 'NOWPayments did not confirm the request'); });
    throw e;
  }
  return deposit(id);
}
/** Credit what arrived, once. The ledger key is the provider's payment number, so a repeated report changes nothing. */
/** What an amount is worth in US dollars now, or null when there is no price. */
function credit(d, n, actor) {
  const journal = move('deposit', d.id, `nowpayments:${d.provider_id}:credit`, d.asset, n, [null, 'outside'], [d.customer_id, 'available']);
  run("UPDATE money_deposits SET credit='credited',credited_atomic=?,journal_id=?,reason=NULL,updated=? WHERE id=?", n, journal, now(), d.id);
  log(d.id, actor, `credited ${units(d.asset, n)}`);
  // The crypto is already here, so a check can raise a flag for the team but never stops this entry.
  try { checkTransaction({ customer: d.customer_id, kind: 'deposit', ref: d.id, asset: d.asset, usd: dollars(d.asset, n) ?? Number(d.price_usd) }); } catch (e) { report('sanctions', e); }
  tell(d.customer_id, 'Your deposit has arrived', `We added **${units(d.asset, n)}** to your account.`);
}
/** Takes in one checked answer from the provider. Runs inside a transaction. */
function apply(id, got) {
  const d = deposit(id), paid = got.paid && BigInt(got.paid) > 0n;
  // Answers can arrive out of order. Once a payment has finished, an older answer is ignored.
  if (d.status === 'finished' && !ENDED.includes(got.status)) return;
  if (d.status !== got.status) log(id, 'provider', got.status);
  run('UPDATE money_deposits SET status=?,paid_atomic=?,checked=?,updated=? WHERE id=?', got.status, got.paid, Date.now(), now(), id);
  if (d.credit === 'closed') { if (paid && got.paid !== d.paid_atomic) run('UPDATE money_deposits SET alert=? WHERE id=?', 'More arrived after this was closed.', id); return; }
  if (d.credit === 'credited') {
    if (['failed', 'refunded', 'expired'].includes(got.status)) run('UPDATE money_deposits SET alert=? WHERE id=?', `The provider changed this to "${got.status}" after it was credited.`, id);
    else if (got.paid !== d.credited_atomic) run('UPDATE money_deposits SET alert=? WHERE id=?', 'The provider now reports a different amount from the one credited.', id);
    return;
  }
  if (got.status === 'finished' && paid && !d.parent_id) return credit(deposit(id), got.paid, 'system');
  const reason = got.paid === null ? 'The amount reported cannot be recorded exactly.'
    : got.status === 'finished' && !paid ? 'The provider says finished but reports no amount.'
      : d.parent_id && paid ? 'A second payment to an address that was already used.'
        : paid && ['partially_paid', 'expired', 'failed', 'refunded'].includes(got.status) ? `Some crypto arrived, but the payment is "${got.status}".` : null;
  if (reason && reason !== d.reason) { run("UPDATE money_deposits SET credit='review',reason=? WHERE id=?", reason, id); log(id, 'system', `needs a person: ${reason}`); }
}
/** Always asks the provider directly. A message to our webhook is only a hint to look. */
export async function refreshDeposit(id) {
  const d = deposit(id);
  if (!d?.provider_id) return d;
  run('UPDATE money_deposits SET checked=? WHERE id=?', Date.now(), id);
  const got = read(d, await call(`/payment/${d.provider_id}`));
  atomic(() => apply(id, got));
  return deposit(id);
}
let busy = false;
/** Catches payments whose message never reached us: every two minutes at first, then every half hour for eight days. */
export async function refreshDue() {
  if (busy || !connected()) return;
  busy = true;
  try {
    const t = Date.now(), ago = (ms) => new Date(t - ms).toISOString();
    for (const { id } of all(`SELECT id FROM money_deposits WHERE provider_id IS NOT NULL AND status NOT IN ('finished','failed','refunded','expired') AND credit IN ('none','review')
      AND created>? AND checked<CASE WHEN created>? THEN ? ELSE ? END ORDER BY checked LIMIT 10`, ago(8 * 864e5), ago(72e5), t - 12e4, t - 18e5)) {
      try { await refreshDeposit(id); report('payments'); } catch (e) { report('payments', e); }
    }
  } finally { busy = false; }
}
const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
const signed = (text, sig) => { const a = crypto.createHmac('sha512', setting('nowpayments_ipn')).update(text).digest(), b = Buffer.from(sig, 'hex'); return a.length === b.length && crypto.timingSafeEqual(a, b); };
/** The provider's signed message. Returns the HTTP status to answer with; anything but 200 is sent again. */
export async function hook(body, sig) {
  if (!connected() || !setting('nowpayments_ipn')) return 404;
  if (!/^[0-9a-f]{128}$/i.test(sig || '')) return 403;
  let data; try { data = JSON.parse(body); } catch { return 400; }
  // They sign the body with its keys in order. The untouched body is accepted too, because long numbers can change when re-written.
  if (!signed(JSON.stringify(sorted(data)), sig) && !signed(body, sig)) return 403;
  const text = (k) => String(body).match(new RegExp(`"${k}"\\s*:\\s*"?([1-9]\\d{0,29})"?\\s*[,}]`))?.[1];
  const id = text('payment_id'), parentId = text('parent_payment_id');
  if (!id) return 400;
  let d = one('SELECT * FROM money_deposits WHERE provider_id=?', id);
  const parent = !d && parentId && one('SELECT * FROM money_deposits WHERE provider_id=?', parentId);
  if (parent) {
    const child = crypto.randomUUID();
    atomic(() => {
      run("INSERT OR IGNORE INTO money_deposits(id,customer_id,parent_id,asset,price_usd,provider_id,address,status,created,updated) VALUES(?,?,?,?,?,?,?,'waiting',?,?)", child, parent.customer_id, parent.id, parent.asset, parent.price_usd, id, parent.address, now(), now());
    });
    d = one('SELECT * FROM money_deposits WHERE provider_id=?', id);
  }
  if (!d) return 200; // Not one of ours.
  try { await refreshDeposit(d.id); report('payments'); return 200; } catch (e) { report('payments', e); return 503; }
}
/** For payments that need a person. Staff can credit exactly what the provider reports, never an amount they type. */
export function settleReview(admin, id, action) {
  const who = staff(admin);
  return atomic(() => {
    const d = deposit(id);
    if (!d) fail('Deposit not found.', 404);
    if (action === 'seen' && d.alert) run('UPDATE money_deposits SET alert=NULL WHERE id=?', id);
    else if (action === 'credit' && d.credit === 'review') {
      if (!d.paid_atomic || BigInt(d.paid_atomic) <= 0n || !['finished', 'partially_paid', 'expired'].includes(d.status)) fail('The provider does not report an amount that can be credited.');
      credit(d, d.paid_atomic, `admin:${admin}`);
    } else if (action === 'close' && (d.credit === 'review' || (d.status === 'unverified' && d.credit === 'none'))) {
      run("UPDATE money_deposits SET credit='closed',updated=? WHERE id=?", now(), id);
    } else fail('That deposit has already been dealt with.', 409);
    log(id, `admin:${admin}`, { seen: 'marked the alert as seen', credit: 'reviewed and credited', close: 'closed without credit' }[action]);
    audit(who, 'Reviewed a deposit', `${id}: ${action}`);
    return deposit(id);
  });
}

// ---- Withdrawals
const PAYOUT = 'SELECT p.*,c.name,c.email FROM money_payouts p JOIN customers c ON c.id=p.customer_id';
export const payout = (id) => one(`${PAYOUT} WHERE p.id=?`, id);
export const payouts = (customer) => all(`${PAYOUT} WHERE p.customer_id=? ORDER BY p.created DESC LIMIT 100`, customer);
/** What a payment costs us, in US dollars. Tokens cost more than the network's own coin on Ethereum and Tron. Staff can change each one. */
const costKey = (asset) => { const [sym, net] = asset.split(':'); return (net === 'ethereum' && sym !== 'ETH') || (net === 'tron' && sym !== 'TRX') ? `${net}_token` : net; };
const costs = () => ({ ...JSON.parse(SETTINGS.network_costs), ...JSON.parse(setting('network_costs')) });
export const networkCost = (asset) => Number(costs()[costKey(asset)]) || 0;
export const NETWORK_COSTS = Object.keys(JSON.parse(SETTINGS.network_costs));
export const costOf = (key) => costs()[key];
export const costName = (key) => ({ ethereum: 'ETH on Ethereum', ethereum_token: 'Tokens on Ethereum, such as USDT', tron: 'TRX on Tron', tron_token: 'USDT on Tron' })[key] || NETWORK[key];
const SMALL = 0.1; // On a small crypto withdrawal, our fixed fee is never more than this part of the amount.
/** The parts of the fee for one withdrawal: a percentage, a fixed amount in US dollars, and the cost of the network. */
export function feeParts(asset, n) {
  const kind = isCash(asset) ? 'bank' : 'crypto', part = Number(setting(`${kind}_fee`)) || 0, full = Number(setting(`${kind}_fee_usd`)) || 0;
  if (kind === 'bank' || !full) return { part, fixed: full, net: kind === 'bank' ? 0 : networkCost(asset) };
  const worth = dollars(asset, n);
  return { part, fixed: worth === null ? full : Math.min(full, worth * SMALL), net: networkCost(asset) };
}
/** The fee in the currency that is withdrawn. Rounded up. */
export function withdrawalFee(asset, n) {
  const { part, fixed, net } = feeParts(asset, n), add = fixed + net;
  let fee = (n * BigInt(Math.round(part * 1e4)) + 999999n) / 1000000n;
  if (add) { const p = usdPrice(symbol(asset)); if (p === null) fail(`There is no current price for ${symbol(asset)}, so the fee cannot be worked out. Try again in a few minutes.`, 503); const d = Math.min(8, ASSETS[asset]); fee += toAtomic(asset, (Math.ceil(add / p * 10 ** d) / 10 ** d).toFixed(d)); }
  return fee;
}
/** What a customer sees before they confirm. */
export function previewWithdrawal(asset, amount) {
  const n = toAtomic(asset, String(amount || '').trim()), fee = withdrawalFee(asset, n);
  if (fee >= n) fail(`The fee for this withdrawal is ${units(asset, fee)}. Withdraw more than that.`);
  return { n, fee, gets: n - fee };
}
export const getsOf = (p) => BigInt(p.atomic_amount) - BigInt(p.fee);
export const isBank = (p) => isCash(p.asset);
const target = (p) => (isBank(p) ? `your bank account (${p.address})` : `this ${network(p.asset)} address:\n\n${p.address}\n\n`);
/** The amount includes the fee. `shown` is the fee the customer agreed to, and `bank` the details for a bank transfer. */
export function requestWithdrawal(customer, asset, amount, address, id, { bank, shown } = {}) {
  ready(customer);
  if (!UUID.test(String(id))) fail('Please start the withdrawal again.');
  const cashOut = Object.hasOwn(ASSETS, String(asset)) && isCash(asset), details = cashOut ? readBank(bank || {}) : null;
  if (cashOut && setting('bank_on') !== '1') fail('Bank withdrawals are switched off at the moment.', 503);
  const to = cashOut ? bankLabel(details) : String(address || '').trim(), { n, fee } = previewWithdrawal(asset, amount);
  if (shown !== undefined && fee * 100n > BigInt(shown) * 102n) fail('The fee has changed. Look at it again and confirm.', 409);
  if (!cashOut && !validAddress(asset.split(':')[1], to)) fail(`That is not a valid ${network(asset)} address. Copy it again from your wallet.`);
  return atomic(() => {
    const old = payout(id);
    if (old) return old.customer_id === customer && old.address === to && old.asset === asset && old.atomic_amount === String(n) ? old : fail('Please start the withdrawal again.', 409);
    if (balance(customer, asset) < n) fail(`You do not have ${units(asset, n)} available.`);
    move('hold', id, `${id}:hold`, asset, n, [customer, 'available'], [customer, 'held']);
    run('INSERT INTO money_payouts(id,customer_id,asset,atomic_amount,fee,address,created,updated) VALUES(?,?,?,?,?,?,?,?)', id, customer, asset, String(n), String(fee), to, now(), now());
    if (details) saveBank(id, details);
    log(id, `customer:${customer}`, 'requested');
    checkPayout(payout(id));
    tell(customer, 'We have your withdrawal request', `You asked us to send **${units(asset, n - fee)}** to ${target(payout(id))}${cashOut ? '. ' : ''}${fee > 0n ? `The fee is ${units(asset, fee)}. ` : ''}The amount is on hold while our team checks the request. If this was not you, cancel it in your wallet and change your password.`);
    return payout(id);
  });
}
const release = (p) => move('release', p.id, `${p.id}:release`, p.asset, p.atomic_amount, [p.customer_id, 'held'], [p.customer_id, 'available']);
export function cancelWithdrawal(customer, id) {
  return atomic(() => {
    const p = payout(id);
    if (!p || p.customer_id !== customer) fail('Withdrawal not found.', 404);
    if (p.status !== 'held') fail('This can no longer be cancelled, because our team has already approved or finished it.', 409);
    release(p); run("UPDATE money_payouts SET status='cancelled',updated=? WHERE id=?", now(), id); log(id, `customer:${customer}`, 'cancelled');
    return payout(id);
  });
}
/** A bank account is compared by the name of its holder and its bank. The number is kept only as a fingerprint, to notice when two customers use it. */
const checkPayout = (p) => checkTransaction({ customer: p.customer_id, kind: 'withdrawal', ref: p.id, asset: p.asset, usd: dollars(p.asset, p.atomic_amount), ...(isBank(p) ? { payee: bankOf(p.id) } : { address: p.address }) });
/** Whether the team may pay this withdrawal: it passed the checks, or a compliance reviewer let it go ahead. */
export const payable = (p) => { checkPayout(p); return transactionClear(p.id); };
export const twoPerson = () => setting('money_two_person') !== '0';
export function reviewWithdrawal(admin, id, action, detail = '') {
  const who = staff(admin), text = String(detail || '').trim().slice(0, 300);
  const hold = ['approve', 'complete'].includes(action) && withdrawalHold(id);
  if (hold) fail(hold, 409);
  return atomic(() => {
    const p = payout(id);
    if (!p) fail('Withdrawal not found.', 404);
    const amount = units(p.asset, p.atomic_amount);
    if (['approve', 'complete'].includes(action) && ['held', 'approved'].includes(p.status) && !payable(p)) fail('A compliance reviewer has to look at this withdrawal first. Do not send it yet.', 409);
    if (action === 'approve') {
      if (p.status !== 'held') fail('This withdrawal is not waiting for approval.', 409);
      if (one('SELECT disabled FROM customers WHERE id=?', p.customer_id).disabled) fail('This customer account is blocked.');
      run("UPDATE money_payouts SET status='approved',approved_by=?,updated=? WHERE id=?", admin, now(), id);
    } else if (action === 'complete') {
      if (p.status !== 'approved') fail('Approve the withdrawal before marking it completed.', 409);
      if (twoPerson() && p.approved_by === admin) fail('A different team member must mark it completed. A super admin can change this rule below.');
      if (!(isBank(p) ? /^[A-Za-z0-9_-]{3,128}$/ : /^[A-Za-z0-9_-]{8,128}$/).test(text)) fail(isBank(p) ? 'Enter the reference of the bank transfer, with letters, digits and dashes only.' : 'Enter the transaction ID from your wallet.');
      if (isBank(p) && !hasReceipt(id)) fail('Upload the transfer receipt first.');
      move('withdrawal', id, `${id}:sent`, p.asset, getsOf(p), [p.customer_id, 'held'], [null, 'outside']);
      if (BigInt(p.fee) > 0n) move('withdrawal_fee', id, `${id}:fee`, p.asset, p.fee, [p.customer_id, 'held'], [null, 'fees']);
      run("UPDATE money_payouts SET status='sent',finished_by=?,tx_ref=?,updated=? WHERE id=?", admin, text, now(), id);
      tell(p.customer_id, 'Your withdrawal has been sent', `We sent **${units(p.asset, getsOf(p))}** to ${target(p)}${isBank(p) ? `. Reference: ${text}. The receipt is in your wallet. Banks can take a few working days.` : `Transaction ID: ${text}`}`);
    } else if (action === 'reject') {
      if (!['held', 'approved'].includes(p.status)) fail('This withdrawal is already finished.', 409);
      if (text.length < 3) fail('Write a short reason. The customer will see it.');
      release(p); run("UPDATE money_payouts SET status='rejected',finished_by=?,reason=?,updated=? WHERE id=?", admin, text, now(), id);
      tell(p.customer_id, 'Your withdrawal was not approved', `We did not send **${amount}**. It is available in your account again.\n\nReason: ${text}`);
    } else fail('Unknown action.');
    const done = { approve: 'approved', complete: 'marked completed', reject: 'rejected' }[action];
    log(id, `admin:${admin}`, done); audit(who, `Withdrawal ${done}`, `${id}: ${amount}`);
    return payout(id);
  });
}

/** Staff add the bank's receipt before they complete a bank withdrawal. It can be replaced until then. */
export function addReceipt(admin, id, buf) {
  const who = staff(admin);
  return atomic(() => {
    const p = payout(id);
    if (!p || !isBank(p)) fail('Withdrawal not found.', 404);
    if (p.status !== 'approved') fail('A receipt can be added after the approval and before the withdrawal is completed.', 409);
    saveReceipt(admin, id, buf); log(id, `admin:${admin}`, 'added the transfer receipt'); audit(who, 'Added a transfer receipt', id);
  });
}
/** Customers see the receipt once the withdrawal is completed. */
export function readReceipt(id, { customer, admin }) {
  if (admin) staff(admin);
  const p = payout(id);
  if (!p || (!admin && (p.customer_id !== customer || p.status !== 'sent'))) fail('Receipt not found.', 404);
  return receiptOf(id);
}

// ---- What the customer holds
/** Every figure is added up from posted ledger entries. A coin with no current price has no value shown, never a guess. */
export function overview(customer, currency) {
  const rate = currency === 'USD' ? 1 : fx()?.perUsd[currency], cur = rate ? currency : 'USD';
  const value = (asset, n) => { const p = usdPrice(symbol(asset)); return n === 0n ? 0 : p === null ? null : Number(fromAtomic(asset, n)) * p * (rate || 1); };
  const total = (rows) => { const v = rows.map(([asset, n]) => value(asset, n)); return { value: v.reduce((a, x) => a + (x ?? 0), 0), missing: v.includes(null) }; };
  const whole = (x) => x.available + x.held + x.invested + x.pledged;
  const assets = holdings(customer).map((x) => ({ ...x, all: whole(x), value: value(x.asset, whole(x)) })).sort((a, b) => (b.value ?? 0) - (a.value ?? 0) || a.asset.localeCompare(b.asset));
  const sum = (k) => total(assets.map((x) => [x.asset, x[k]]));
  return { currency: cur, rate: rate || 1, assets, total: sum('all'), available: sum('available'), held: sum('held'), invested: sum('invested'), pledged: sum('pledged') };
}
export const KIND = { deposit: 'Deposit', withdrawal: 'Withdrawal sent', withdrawal_fee: 'Withdrawal fee', hold: 'Withdrawal on hold', release: 'Withdrawal returned',
  convert_out: 'Converted from', convert_in: 'Converted to',
  invest: 'Moved into an investment', invest_back: 'Investment cancelled', invest_paid: 'Investment paid out', return: 'Investment result', correction: 'Corrected result',
  pledge: 'Pledged for a loan', unpledge: 'Pledge returned', loan: 'Loan paid out', loan_fee: 'Loan arrangement fee', repay: 'Loan repayment', pledge_sold: 'Pledged crypto sold', loan_left: 'Left over after a sale', interest: 'Loan interest' };
/** One line for each posted movement of the customer's money, newest first. */
export const activity = (customer, max = 100) => all(`SELECT j.id,j.kind,j.reference,j.created,a.asset,
    max(CASE WHEN a.bucket='available' THEN e.delta END) available, max(CASE WHEN a.bucket='held' THEN e.delta END) held, max(CASE WHEN a.bucket IN ('invested','pledged') THEN e.delta END) kept
  FROM money_journal j JOIN money_entries e ON e.journal_id=j.id JOIN money_accounts a ON a.id=e.account_id
  WHERE a.owner_id=? GROUP BY j.id,a.asset ORDER BY j.created DESC,j.rowid DESC LIMIT ?`, customer, max)
  .map((x) => ({ ...x, name: KIND[x.kind] || x.kind, delta: x.available ?? x.held ?? x.kept }));

// ---- For staff
export function queues() {
  return {
    approve: all(`${PAYOUT} WHERE p.status='held' ORDER BY p.created`), pay: all(`${PAYOUT} WHERE p.status='approved' ORDER BY p.updated`),
    finished: all(`${PAYOUT} WHERE p.status IN ('sent','rejected','cancelled') ORDER BY p.updated DESC LIMIT 50`),
    review: all("SELECT d.*,c.name,c.email FROM money_deposits d JOIN customers c ON c.id=d.customer_id WHERE d.credit='review' OR d.alert IS NOT NULL OR (d.status='unverified' AND d.credit='none') ORDER BY d.created"),
    deposits: all('SELECT d.*,c.name,c.email FROM money_deposits d JOIN customers c ON c.id=d.customer_id ORDER BY d.created DESC LIMIT 50'),
  };
}
export const superAdmin = (id) => { const a = staff(id); if (a.role !== 'super') fail('Only a super admin can change this.', 403); return a; };
/** A key is saved only after NOWPayments has accepted it. */
export async function connect(admin, { key = '', ipn = '' }) {
  const who = superAdmin(admin), k = String(key).trim(), secret = String(ipn).trim();
  if (!k && !secret) fail('Paste the API key, the IPN secret, or both.');
  if ((k && !/^[!-~]{8,256}$/.test(k)) || (secret && !/^[!-~]{8,256}$/.test(secret))) fail('That does not look right. Copy it again from NOWPayments.');
  if (k) { await call('/currencies', { key: k }); await refreshMinimums(k); setSetting('nowpayments_key', k); report('payments'); }
  if (secret) setSetting('nowpayments_ipn', secret);
  audit(who, 'Changed the NOWPayments connection', [k && 'API key saved', secret && 'IPN secret saved'].filter(Boolean).join(', '));
}
export function disconnect(admin) { const who = superAdmin(admin); for (const k of ['nowpayments_key', 'nowpayments_ipn', 'nowpayments_min']) setSetting(k, ''); setSetting('money_on', '0'); audit(who, 'Removed the NOWPayments connection'); }
/** What each withdrawal costs. */
export function saveFees(admin, b) {
  const who = superAdmin(admin), keys = ['crypto_fee', 'crypto_fee_usd', 'bank_fee', 'bank_fee_usd'], v = Object.fromEntries(keys.map((k) => [k, String(b[k] ?? '').trim()]));
  if (keys.some((k) => !/^\d{1,3}(\.\d{1,2})?$/.test(v[k]) || Number(v[k]) > (k.endsWith('usd') ? 500 : 20))) fail('Use fees between 0 and 20%, and fixed amounts between $0 and $500, with at most two decimals.');
  const provider = String(b.provider_cost ?? setting('provider_cost')).trim();
  if (!/^\d(\.\d{1,2})?$/.test(provider)) fail('Enter what NOWPayments charges as a percentage below 10.');
  const nets = Object.fromEntries(NETWORK_COSTS.map((n) => [n, String(b[`net_${n}`] ?? costOf(n)).trim() || '0']));
  if (Object.values(nets).some((c) => !/^\d{1,3}(\.\d{1,2})?$/.test(c))) fail('Enter each network cost in US dollars, with at most two decimals.');
  setSetting('provider_cost', String(Number(provider)));
  setSetting('network_costs', JSON.stringify(Object.fromEntries(Object.entries(nets).map(([n, c]) => [n, Number(c)]))));
  for (const k of keys) setSetting(k, String(Number(v[k]))); setSetting('bank_on', b.bank_on === '1' ? '1' : '0');
  audit(who, 'Changed withdrawal fees', `Crypto ${v.crypto_fee}% + $${v.crypto_fee_usd}, bank ${v.bank_fee}% + $${v.bank_fee_usd}, bank withdrawals ${b.bank_on === '1' ? 'on' : 'off'}`);
}
export function saveRules(admin, { two_person, on }) {
  const who = superAdmin(admin);
  if (on === '1' && !connected()) fail('Connect NOWPayments before switching deposits on.');
  setSetting('money_two_person', two_person === '0' ? '0' : '1'); setSetting('money_on', on === '1' ? '1' : '0');
  audit(who, 'Changed the deposit and withdrawal rules', `Deposits ${on === '1' ? 'on' : 'off'}; ${twoPerson() ? 'two people' : 'one person'} for each withdrawal`);
}
