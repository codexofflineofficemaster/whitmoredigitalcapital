/**
 * Deposits and withdrawals on the test ledger.
 * Deposits are automatic: the payment provider reports a payment, we ask the provider ourselves, and the amount that arrived is credited once.
 * Withdrawals are manual: the customer asks, staff approve, pay from their own wallet outside this software, then press Completed.
 * Only the provider's sandbox is connected. Nothing here holds a key or sends crypto.
 */
import crypto from 'node:crypto';
import { all, one, run, now, setting, setSetting, audit } from './db.js';
import { PROD, SITE_URL } from './env.js';
import { sandboxEnabled, individualFixtureReady, fromAtomic, toAtomic, ASSETS, core } from './platform-ledger.js';
import { testConfigured, request as provider, decimal } from './nowpayments-test.js';
import { validAddress } from './addresses.js';
import { usdPrice, fx } from './market.js';
import { sendTemplate, link } from './mail.js';
import { report } from './health.js';

const { atomic, postInside, account, balance, integer } = core;
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAYMENT_ID = /^[1-9]\d{0,29}$/;

/** Coins the provider can take in, by asset and network, with the provider's own code. */
export const DEPOSIT_ASSETS = Object.freeze({
  'BTC:bitcoin': 'btc', 'ETH:ethereum': 'eth', 'USDT:tron': 'usdttrc20', 'USDT:ethereum': 'usdterc20', 'SOL:solana': 'sol', 'LTC:litecoin': 'ltc', 'DOGE:dogecoin': 'doge',
});
export const PAYOUT_ASSETS = Object.freeze([...Object.keys(DEPOSIT_ASSETS), 'USDC:ethereum']);
const NETWORK = { bitcoin: 'Bitcoin', bitcoincash: 'Bitcoin Cash', ethereum: 'Ethereum (ERC-20)', tron: 'Tron (TRC-20)', solana: 'Solana', litecoin: 'Litecoin', dogecoin: 'Dogecoin' };
export const symbol = (asset) => asset.split(':')[0];
export const network = (asset) => (asset === 'ETH:ethereum' ? 'Ethereum' : NETWORK[asset.split(':')[1]]);
export const assetName = (asset) => `${symbol(asset)} on ${network(asset)}`;
export const units = (asset, n) => `${fromAtomic(asset, n)} ${symbol(asset)}`;

// ---- Who can use it
export const testers = () => setting('money_testers').toLowerCase().split(/[\s,]+/).filter(Boolean);
/** On the live website only the test accounts a super admin has listed can see test money, so a visitor never does. */
export const moneyOpen = (c) => sandboxEnabled() && !!c && (!PROD || testers().includes(c.email));
export const accountReady = individualFixtureReady;
function ready(customer) {
  const c = one('SELECT * FROM customers WHERE id=?', customer);
  if (!moneyOpen(c)) fail('This is not open yet.', 404);
  if (c.kind !== 'person') fail('Company accounts need two approvers. Use the company area.');
  if (!accountReady(customer)) fail('Confirm your email, turn on two-step login and finish the identity check first.');
  return c;
}
const log = (ref, actor, action) => run('INSERT INTO money_events(ref,actor,action,created) VALUES(?,?,?,?)', ref, actor, action, now());
export const events = (ref) => all('SELECT * FROM money_events WHERE ref=? ORDER BY id', ref);
function tell(customer, subject, message) {
  const c = one('SELECT name,email FROM customers WHERE id=?', customer);
  sendTemplate('money', c.email, { name: c.name, subject, message, link: link('/account/wallet') });
}
const staffAudit = (admin, action, detail) => audit(one('SELECT id,name FROM admins WHERE id=?', admin), action, detail);

// ---- Deposits
export const deposit = (id) => one('SELECT * FROM money_deposits WHERE id=?', id);
export const deposits = (customer) => all('SELECT * FROM money_deposits WHERE customer_id=? ORDER BY created DESC LIMIT 100', customer);
export const depositsOpen = () => sandboxEnabled() && testConfigured();
export const ipnReady = () => !!setting('nowpayments_sandbox_ipn') && SITE_URL.startsWith('https://');
export const ipnUrl = `${SITE_URL}/hooks/nowpayments`;
const STATES = new Set(['waiting', 'confirming', 'confirmed', 'sending', 'partially_paid', 'finished', 'failed', 'refunded', 'expired']);
const ENDED = ['finished', 'failed', 'refunded', 'expired'];
export const CASES = Object.freeze({ success: 'Payment arrives in full', partially_paid: 'Too little arrives', failed: 'Payment fails' });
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
    || String(data.pay_currency).toLowerCase() !== DEPOSIT_ASSETS[d.asset]) bad();
  // A later payment to the same address may carry its parent's order number and price.
  if (!d.parent_id && (data.order_id !== d.id || String(data.price_currency).toLowerCase() !== 'usd' || decimal(String(data.price_amount)) !== decimal(d.price_usd))) bad();
  return { id, status: data.payment_status, paid: exact(d.asset, data.actually_paid ?? '0') };
}
export async function createDeposit(customer, asset, usd, id, test = 'success') {
  ready(customer);
  if (!depositsOpen()) fail('Deposits are not switched on yet.', 503);
  if (!UUID.test(String(id)) || !Object.hasOwn(DEPOSIT_ASSETS, asset) || !Object.hasOwn(CASES, test)) fail('Choose a coin from the list.');
  if (typeof usd !== 'string' || !/^(0|[1-9]\d{0,6})(\.\d{1,2})?$/.test(usd) || !Number(usd)) fail('Enter an amount in US dollars, for example 250 or 99.50.');
  const old = deposit(id);
  if (old) return old.customer_id === customer && old.asset === asset && old.price_usd === usd ? old : fail('Please start the deposit again.', 409);
  atomic(() => {
    run("INSERT INTO money_deposits(id,customer_id,asset,price_usd,status,created,updated) VALUES(?,?,?,?,'creating',?,?)", id, customer, asset, usd, now(), now());
    log(id, `customer:${customer}`, 'started');
  });
  let d = deposit(id);
  try {
    const data = await provider('/payment', {
      price_amount: Number(usd), price_currency: 'usd', pay_currency: DEPOSIT_ASSETS[asset], order_id: id, order_description: 'Account deposit, test money', case: test,
      ...(ipnReady() ? { ipn_callback_url: ipnUrl } : {}),
    });
    const got = read(d, data), quoted = decimal(String(data.pay_amount ?? '')), memo = data.payin_extra_id ? String(data.payin_extra_id) : null;
    if (!/^[A-Za-z0-9:]{10,120}$/.test(String(data.pay_address)) || !quoted || (memo && !/^[\w-]{1,64}$/.test(memo))) fail('The payment provider did not send payment details.', 502);
    atomic(() => { run('UPDATE money_deposits SET provider_id=?,address=?,memo=?,pay_amount=?,updated=? WHERE id=?', got.id, data.pay_address, memo, String(data.pay_amount), now(), id); apply(id, got); });
  } catch (e) {
    // The provider may have made the payment even though its answer was lost, so this is never tried again by itself.
    d = deposit(id);
    if (!d.provider_id) atomic(() => { run("UPDATE money_deposits SET status='unverified',updated=? WHERE id=?", now(), id); log(id, 'system', 'provider did not confirm the request'); });
    throw e;
  }
  return deposit(id);
}
/** Credit what arrived, once. The ledger key is the provider's payment number, so a repeated report changes nothing. */
function credit(d, n, actor) {
  const journal = postInside('deposit', d.id, `nowpayments:${d.provider_id}:credit`, [[account(null, d.asset, 'clearing'), (-integer(n)).toString()], [account(d.customer_id, d.asset, 'available'), n]]);
  run("UPDATE money_deposits SET credit='credited',credited_atomic=?,journal_id=?,reason=NULL,updated=? WHERE id=?", n, journal, now(), d.id);
  log(d.id, actor, `credited ${units(d.asset, n)}`);
  tell(d.customer_id, 'Your deposit has arrived', `We added **${units(d.asset, n)}** to your account.`);
}
/** Takes in one checked answer from the provider. Runs inside a transaction. */
function apply(id, got) {
  const d = deposit(id), paid = got.paid && integer(got.paid) > 0n;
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
  if (!sandboxEnabled() || !d?.provider_id) return d;
  run('UPDATE money_deposits SET checked=? WHERE id=?', Date.now(), id);
  const got = read(d, await provider(`/payment/${d.provider_id}`));
  atomic(() => apply(id, got));
  return deposit(id);
}
let busy = false;
/** Catches payments whose message never reached us: every two minutes at first, then every half hour for eight days. */
export async function refreshDue() {
  if (busy || !depositsOpen()) return;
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
const signed = (text, sig) => { const a = crypto.createHmac('sha512', setting('nowpayments_sandbox_ipn')).update(text).digest(), b = Buffer.from(sig, 'hex'); return a.length === b.length && crypto.timingSafeEqual(a, b); };
/** The provider's signed message. Returns the HTTP status to answer with; anything but 200 is sent again. */
export async function hook(body, sig) {
  if (!depositsOpen() || !setting('nowpayments_sandbox_ipn')) return 404;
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
  if (!d) return 200; // Not one of ours, such as a staff provider test.
  try { await refreshDeposit(d.id); report('payments'); return 200; } catch (e) { report('payments', e); return 503; }
}
/** For payments that need a person. Staff can credit exactly what the provider reports, never an amount they type. */
export function settleReview(admin, id, action) {
  if (!sandboxEnabled()) fail('Not open.', 404);
  core.reviewer(admin);
  return atomic(() => {
    const d = deposit(id);
    if (!d) fail('Deposit not found.', 404);
    if (action === 'seen' && d.alert) run('UPDATE money_deposits SET alert=NULL WHERE id=?', id);
    else if (action === 'credit' && d.credit === 'review') {
      if (!d.paid_atomic || integer(d.paid_atomic) <= 0n || !['finished', 'partially_paid', 'expired'].includes(d.status)) fail('The provider does not report an amount that can be credited.');
      credit(d, d.paid_atomic, `admin:${admin}`);
    } else if (action === 'close' && (d.credit === 'review' || (d.status === 'unverified' && d.credit === 'none'))) {
      run("UPDATE money_deposits SET credit='closed',updated=? WHERE id=?", now(), id);
    } else fail('That deposit has already been dealt with.', 409);
    log(id, `admin:${admin}`, { seen: 'marked the alert as seen', credit: 'reviewed and credited', close: 'closed without credit' }[action]);
    staffAudit(admin, 'Reviewed a deposit', `${id}: ${action}`);
    return deposit(id);
  });
}

// ---- Withdrawals
const PAYOUT = 'SELECT r.*,p.address,p.tx_ref,p.reason,p.outcome,c.name,c.email FROM money_payouts p JOIN sandbox_requests r ON r.id=p.request_id JOIN customers c ON c.id=r.customer_id';
export const payout = (id) => one(`${PAYOUT} WHERE r.id=?`, id);
export const payouts = (customer) => all(`${PAYOUT} WHERE r.customer_id=? ORDER BY r.created DESC LIMIT 100`, customer);
export function requestWithdrawal(customer, asset, amount, address, id) {
  ready(customer);
  if (!UUID.test(String(id)) || !PAYOUT_ASSETS.includes(asset)) fail('Choose a coin from the list.');
  const to = String(address || '').trim(), n = toAtomic(asset, String(amount || '').trim());
  if (!validAddress(asset.split(':')[1], to)) fail(`That is not a valid ${network(asset)} address. Copy it again from your wallet.`);
  return atomic(() => {
    const old = payout(id);
    if (old && old.address !== to) fail('Please start the withdrawal again.', 409);
    if (!old && balance(account(customer, asset, 'available')) < integer(n)) fail(`You do not have ${units(asset, n)} available.`);
    core.requestInside(customer, 'withdrawal', asset, n, id);
    if (!old) {
      run('INSERT INTO money_payouts(request_id,address,updated) VALUES(?,?,?)', id, to, now());
      log(id, `customer:${customer}`, 'requested');
      tell(customer, 'We have your withdrawal request', `You asked us to send **${units(asset, n)}** to this ${network(asset)} address:\n\n${to}\n\nThe amount is on hold while our team checks the request. If this was not you, cancel it in your wallet and change your password.`);
    }
    return payout(id);
  });
}
function release(r, status) { postInside('release', r.id, `${r.id}:release`, [[account(r.customer_id, r.asset, 'held'), (-integer(r.atomic_amount)).toString()], [account(r.customer_id, r.asset, 'available'), r.atomic_amount]]); run("UPDATE sandbox_requests SET status='rejected',updated=? WHERE id=?", now(), r.id); run('UPDATE money_payouts SET outcome=?,updated=? WHERE request_id=?', status, now(), r.id); }
export function cancelWithdrawal(customer, id) {
  if (!sandboxEnabled()) fail('Not open.', 404);
  return atomic(() => {
    const r = payout(id);
    if (!r || r.customer_id !== customer) fail('Withdrawal not found.', 404);
    if (r.status !== 'held') fail('This can no longer be cancelled, because our team has already approved or finished it.', 409);
    release(r, 'cancelled'); log(id, `customer:${customer}`, 'cancelled');
    return payout(id);
  });
}
export const twoPerson = () => setting('money_two_person') !== '0';
export function reviewWithdrawal(admin, id, action, detail = '') {
  if (!sandboxEnabled()) fail('Not open.', 404);
  core.reviewer(admin);
  const text = String(detail || '').trim().slice(0, 300);
  return atomic(() => {
    const r = payout(id);
    if (!r) fail('Withdrawal not found.', 404);
    const amount = units(r.asset, r.atomic_amount);
    if (action === 'approve') {
      if (r.status !== 'held') fail('This withdrawal is not waiting for approval.', 409);
      core.activeCustomer(r.customer_id);
      if (!accountReady(r.customer_id)) fail('The customer needs an approved identity check first.');
      run("UPDATE sandbox_requests SET status='approved',first_reviewer=?,updated=? WHERE id=?", admin, now(), id);
    } else if (action === 'complete') {
      if (r.status !== 'approved') fail('Approve the withdrawal before marking it completed.', 409);
      if (twoPerson() && r.first_reviewer === admin) fail('A different team member must mark it completed. A super admin can change this rule below.');
      if (!/^[A-Za-z0-9_-]{8,128}$/.test(text)) fail('Enter the transaction ID from your wallet.');
      postInside('withdrawal', id, `${id}:settle`, [[account(r.customer_id, r.asset, 'held'), (-integer(r.atomic_amount)).toString()], [account(null, r.asset, 'clearing'), r.atomic_amount]]);
      run("UPDATE sandbox_requests SET status='settled',second_reviewer=?,updated=? WHERE id=?", admin, now(), id);
      run("UPDATE money_payouts SET outcome='paid',tx_ref=?,updated=? WHERE request_id=?", text, now(), id);
      tell(r.customer_id, 'Your withdrawal has been sent', `We sent **${amount}** to this ${network(r.asset)} address:\n\n${r.address}\n\nTransaction ID: ${text}`);
    } else if (action === 'reject') {
      if (!['held', 'approved'].includes(r.status)) fail('This withdrawal is already finished.', 409);
      if (text.length < 3) fail('Write a short reason. The customer will see it.');
      run('UPDATE money_payouts SET reason=? WHERE request_id=?', text, id);
      run('UPDATE sandbox_requests SET second_reviewer=? WHERE id=?', admin, id);
      release(r, 'rejected');
      tell(r.customer_id, 'Your withdrawal was not approved', `We did not send **${amount}**. It is available in your account again.\n\nReason: ${text}`);
    } else fail('Unknown action.');
    const done = { approve: 'approved', complete: 'marked completed', reject: 'rejected' }[action];
    log(id, `admin:${admin}`, done); staffAudit(admin, `Withdrawal ${done}`, `${id}: ${amount}`);
    return payout(id);
  });
}

// ---- What the customer holds
/** Every figure is added up from posted ledger entries. A coin with no current price has no value shown, never a guess. */
export function overview(customer, currency) {
  const rate = currency === 'USD' ? 1 : fx()?.perUsd[currency], cur = rate ? currency : 'USD', held = new Map();
  for (const a of all('SELECT id,asset,bucket FROM sandbox_accounts WHERE owner_id=?', customer)) {
    const x = held.get(a.asset) || { asset: a.asset, available: 0n, held: 0n };
    x[a.bucket] = balance(a.id); held.set(a.asset, x);
  }
  const value = (asset, n) => { const p = usdPrice(symbol(asset)); return n === 0n ? 0 : p === null ? null : Number(fromAtomic(asset, n.toString())) * p * (rate || 1); };
  const add = (rows) => { const v = rows.map(([asset, n]) => value(asset, n)); return { value: v.reduce((a, x) => a + (x ?? 0), 0), missing: v.includes(null) }; };
  const assets = [...held.values()].filter((x) => x.available + x.held > 0n).map((x) => ({ asset: x.asset, available: x.available.toString(), held: x.held.toString(), value: value(x.asset, x.available + x.held) })).sort((a, b) => (b.value ?? 0) - (a.value ?? 0) || a.asset.localeCompare(b.asset));
  return {
    currency: cur, assets,
    total: add(assets.map((x) => [x.asset, BigInt(x.available) + BigInt(x.held)])),
    available: add(assets.map((x) => [x.asset, BigInt(x.available)])),
    invested: add(all("SELECT asset,principal FROM sandbox_positions WHERE customer_id=? AND status IN ('active','result_proposed')", customer).map((p) => [p.asset, BigInt(p.principal)])),
    owed: add(all("SELECT asset,principal,repaid FROM sandbox_loans WHERE customer_id=? AND status='active'", customer).map((l) => [l.asset, BigInt(l.principal) - BigInt(l.repaid)])),
  };
}
const KIND = { deposit: 'Deposit', withdrawal: 'Withdrawal sent', hold: 'Withdrawal on hold', release: 'Withdrawal returned', 'investment-hold': 'Invested', 'investment-settlement': 'Investment ended', 'loan-collateral': 'Crypto pledged for a loan', 'loan-collateral-release': 'Pledged crypto returned', 'loan-disbursement': 'Loan paid out', 'loan-repayment': 'Loan repayment', 'deposit-reversal': 'Deposit reversed' };
/** One line for each posted movement of the customer's money, newest first. */
export const activity = (customer, max = 100) => all(`SELECT j.id,j.kind,j.reference,j.created,a.asset,
    max(CASE WHEN a.bucket='available' THEN e.delta END) available, max(CASE WHEN a.bucket='held' THEN e.delta END) held
  FROM sandbox_journal j JOIN sandbox_entries e ON e.journal_id=j.id JOIN sandbox_accounts a ON a.id=e.account_id
  WHERE j.posted=1 AND a.owner_id=? GROUP BY j.id,a.asset ORDER BY j.created DESC,j.rowid DESC LIMIT ?`, customer, max)
  .map((x) => ({ ...x, name: KIND[x.kind] || x.kind, delta: x.available ?? x.held }));

// ---- For staff
export function queues() {
  return {
    approve: all(`${PAYOUT} WHERE r.status='held' ORDER BY r.created`), pay: all(`${PAYOUT} WHERE r.status='approved' ORDER BY r.updated`),
    finished: all(`${PAYOUT} WHERE p.outcome IS NOT NULL ORDER BY p.updated DESC LIMIT 50`),
    review: all("SELECT d.*,c.name,c.email FROM money_deposits d JOIN customers c ON c.id=d.customer_id WHERE d.credit='review' OR d.alert IS NOT NULL OR (d.status='unverified' AND d.credit='none') ORDER BY d.created"),
    deposits: all('SELECT d.*,c.name,c.email FROM money_deposits d JOIN customers c ON c.id=d.customer_id ORDER BY d.created DESC LIMIT 50'),
  };
}
export function saveRules(admin, { testers: list = '', two_person, ipn = '' }) {
  if (one('SELECT role FROM admins WHERE id=? AND disabled=0', admin)?.role !== 'super') fail('Only a super admin can change this.', 403);
  const mails = [...new Set(String(list).toLowerCase().split(/[\s,]+/).filter(Boolean))], secret = String(ipn).trim();
  if (mails.length > 200 || mails.some((m) => !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(m))) fail('Enter one email address on each line.');
  if (secret && !/^[!-~]{8,256}$/.test(secret)) fail('That IPN secret does not look right. Copy it again from NOWPayments.');
  setSetting('money_testers', mails.join('\n')); setSetting('money_two_person', two_person === '0' ? '0' : '1');
  if (secret) setSetting('nowpayments_sandbox_ipn', secret);
  staffAudit(admin, 'Changed the test money rules', `${mails.length} test accounts; ${twoPerson() ? 'two people' : 'one person'} for each withdrawal${secret ? '; IPN secret updated' : ''}`);
}
