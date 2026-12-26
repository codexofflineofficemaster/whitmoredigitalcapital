/** Deposits through a stand-in payment provider and withdrawals paid by hand, through the real pages. No outside request is made. */
import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto, { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'wdc-money-'));
Object.assign(process.env, { NODE_ENV: 'test', SITE_URL: 'https://money.example.test', APP_SECRET: 'test-only-secret-not-for-use-outside-unit-tests-123456', WHITMORE_SANDBOX: '0' });
const { app } = await import('../src/app.js');
const { db, run, one, all, now, setting, setSetting } = await import('../src/db.js');
const { sha, seal, newTotpSecret, totpNow } = await import('../src/security.js');
const m = await import('../src/money.js');
const { withdrawalHold } = await import('../src/fraud.js');
const { checkBooks } = await import('../src/ledger.js');
const helper = await (await import('./identity-helper.js')).identity(); helper.loadLists();
const { validAddress } = await import('../src/addresses.js');

setSetting('crypto_fee_usd', '0'); setSetting('network_costs', '{"bitcoin":0}'); // Fees have their own tests in wallet.test.js.
const SECRET = 'test-ipn-secret-123';
const admin = (name, perms, role = 'admin') => Number(run('INSERT INTO admins(email,name,role,perms,totp,created) VALUES(?,?,?,?,?,?)', `${name}@example.test`, name, role, JSON.stringify(perms), 'test', now()).lastInsertRowid);
const session = (kind, id) => { const t = randomUUID(); run('INSERT INTO sessions VALUES(?,?,?,?,?)', sha(t), kind, id, 'full', Date.now() + 6e5); return `wdc_${kind}=${t}`; };
const boss = admin('boss', [], 'super'), ann = admin('ann', ['money']), ben = admin('ben', ['money']), support = admin('support', ['tickets']), legal = admin('legal', ['kyc_review']);
/** A customer with an approved identity check, which everyone needs before a deposit. */
function customer(name, twoStep = true, checked = twoStep) {
  const secret = newTotpSecret();
  const id = Number(run('INSERT INTO customers(email,password,kind,name,country,currency,verified,totp,created) VALUES(?,?,?,?,?,?,?,?,?)', `${name}@example.test`, 'x', 'person', name, 'US', 'EUR', 1, twoStep ? seal(secret) : null, now()).lastInsertRowid);
  if (checked) helper.approve(legal, id);
  return { id, secret, cookie: session('customer', id) };
}

// ---- The stand-in provider
const real = globalThis.fetch, payments = new Map();
let next = 5000000000, down = false, refuse = '', calls = [];
const KEY = 'live-key-for-tests-1';
globalThis.fetch = async (url, o = {}) => {
  if (!String(url).startsWith('https://api.nowpayments.io/v1')) { assert.match(String(url), /^http:\/\/127\.0\.0\.1/); return real(url, o); }
  calls.push([url, o]);
  if (down) throw new Error('offline');
  if (o.headers['x-api-key'] !== KEY) return new Response('{"statusCode":403,"code":"INVALID_API_KEY"}', { status: 403 });
  if (url.endsWith('/currencies')) return new Response('{"currencies":["btc","ltc"]}');
  if (url.includes('/min-amount')) { const code = new URL(url).searchParams.get('currency_from'); return code === 'usdtbsc' ? new Response('{"statusCode":400,"code":"BAD_CURRENCY"}', { status: 400 }) : new Response(`{"currency_from":"${code}","min_amount":0.0123,"fiat_equivalent":${code === 'btc' ? 12.4 : 0.53}}`); }
  if (refuse) return new Response(`{"statusCode":400,"code":"${refuse}"}`, { status: 400 });
  if (o.method === 'POST') { const b = JSON.parse(o.body), id = String(next++); payments.set(id, { ...b, payment_id: id, payment_status: 'waiting', pay_address: 'TestAddress1234567890', pay_amount: '0.00250000', actually_paid: '0' }); return text(payments.get(id)); }
  return text(payments.get(url.split('/').at(-1)));
};
// Amounts are sent as bare JSON numbers, as the provider does.
const text = (p) => new Response(JSON.stringify(p).replace(/"(payment_id|pay_amount|actually_paid|parent_payment_id)":"([^"]*)"/g, '"$1":$2'));
const change = (d, status, paid, more = {}) => Object.assign(payments.get(m.deposit(d.id).provider_id), { payment_status: status, actually_paid: paid, ...more });
const sortKeys = (x) => (x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sortKeys(x[k])])) : x);
const ipn = (p, secret = SECRET) => { const body = JSON.stringify(p); return real(`${base}/hooks/nowpayments`, { method: 'POST', body, headers: { 'content-type': 'application/json', 'x-nowpayments-sig': crypto.createHmac('sha512', secret).update(JSON.stringify(sortKeys(p))).digest('hex') } }); };
const have = (id, asset = 'BTC:bitcoin') => { const a = m.overview(id, 'USD').assets.find((x) => x.asset === asset); return a ? [String(a.available), String(a.held)] : ['0', '0']; };
const journals = () => one('SELECT count(*) n FROM money_journal').n;

let server, base;
const go = (url, cookie, body) => real(base + url, { method: body ? 'POST' : 'GET', redirect: 'manual', headers: { cookie, ...(body ? { origin: base } : {}) }, body: body && new URLSearchParams(body) });
before(async () => { server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`; });
after(async () => { await new Promise((r) => server.close(r)); globalThis.fetch = real; db.close(); fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true }); });
beforeEach(() => { calls = []; down = false; refuse = ''; });
/** Someone looked at the fraud alerts. Every customer here is new and uses the same address, so each withdrawal has some. */
const cleared = (id) => { withdrawalHold(id); run("UPDATE fraud_alerts SET status='cleared' WHERE ref=?", id); };
const BTC = '1BoatSLRHtKNngkdXEeobR76b53LETtpyT';
const fund = async (c, paid = '0.0025') => { const d = await m.createDeposit(c.id, 'BTC:bitcoin', '100', randomUUID()); change(d, 'finished', paid); return m.refreshDeposit(d.id); };

test('the key is saved only when NOWPayments accepts it, and is never shown', async () => {
  const c = customer('zoe'), top = session('admin', boss), at = '/admin/money';
  assert.match(await (await go('/account/wallet', c.cookie)).text(), /Whitmore has no deposit address yet/);
  assert.equal((await go(`${at}/rules`, top, { on: '1', two_person: '1' })).status, 400, 'cannot be on without a key');
  assert.equal((await go(`${at}/connection`, session('admin', ann), { key: KEY })).status, 403);
  assert.equal((await go(`${at}/connection`, top, { key: 'a-wrong-key-123' })).status, 502); assert.equal(setting('nowpayments_key'), '');
  assert.equal((await go(`${at}/connection`, top, { key: KEY, ipn: SECRET })).status, 303);
  assert.equal((await go(`${at}/rules`, top, { on: '1', two_person: '1' })).status, 303);
  const page = await (await go(at, top)).text();
  assert.match(page, /saved and accepted/); assert.match(page, /\$0\.53/); assert.match(page, /\$12\.40/); assert.ok(!page.includes(KEY) && !page.includes(SECRET));
  assert.ok(!JSON.stringify(all('SELECT * FROM settings')).includes(KEY)); assert.ok(!JSON.stringify(all('SELECT * FROM audit')).includes(KEY));
  const form = await (await go('/account/wallet/deposit', c.cookie)).text();
  assert.match(form, /LTC on Litecoin, from about \$0\.53/); assert.ok(!form.includes('USDT on BNB'), 'a coin the account does not have is left out');
  calls = []; await assert.rejects(m.createDeposit(c.id, 'BTC:bitcoin', '1', randomUUID()), /smallest deposit in BTC on Bitcoin is about \$12\.40/); assert.equal(calls.length, 0);
  const id = randomUUID(); refuse = 'AMOUNT_MINIMAL_ERROR';
  await assert.rejects(m.createDeposit(c.id, 'LTC:litecoin', '1', id), /below the smallest amount/); assert.equal(m.deposit(id).status, 'failed');
});

test('each entry keeps the price and exchange rates of its moment', async () => {
  const c = customer('priced'), at = now(), put = (k, d) => run('INSERT OR REPLACE INTO feeds(key,data,fetched) VALUES(?,?,?)', k, JSON.stringify(d), at);
  put('prices', { BTC: 40000 }); put('fx', { day: at.slice(0, 10), perUsd: { USD: 1, EUR: 0.9 } });
  await fund(c); put('prices', { BTC: 1 });
  const row = one('SELECT p.*,f.per_usd FROM money_prices p JOIN money_fx f ON f.day=p.fx_day WHERE journal_id=(SELECT journal_id FROM money_deposits WHERE customer_id=?)', c.id);
  assert.equal(row.usd, '40000'); assert.equal(JSON.parse(row.per_usd).EUR, 0.9);
  assert.throws(() => run('UPDATE money_prices SET usd=1'), /immutable/); run('DELETE FROM feeds');
});

test('a deposit is credited by itself, once, for exactly what arrived', async () => {
  const c = customer('alice'), id = randomUUID();
  let r = await go('/account/wallet/deposit', c.cookie, { id, asset: 'BTC:bitcoin', usd: '100' });
  assert.equal(r.status, 303);
  const sent = JSON.parse(calls[0][1].body);
  assert.equal(sent.ipn_callback_url, 'https://money.example.test/hooks/nowpayments');
  assert.equal(sent.order_id, id); assert.equal(sent.price_amount, 100);
  const page = await (await go(`/account/wallet/deposit/${id}`, c.cookie)).text();
  assert.match(page, /TestAddress1234567890/); assert.match(page, /0\.00250000 BTC/); assert.doesNotMatch(page, /test money/i);
  assert.equal((await go(`/account/wallet/deposit/${id}`, customer('nosy').cookie)).status, 404);
  const d = m.deposit(id);
  change(d, 'confirming', '0.00249999'); assert.equal((await ipn({ payment_id: Number(d.provider_id), payment_status: 'finished', fee: { b: 1, a: 2 } })).status, 200);
  assert.deepEqual(have(c.id), ['0', '0'], 'the message said finished, but the provider itself did not');
  change(d, 'finished', '0.00249999');
  const message = { payment_id: Number(d.provider_id), payment_status: 'finished' };
  await Promise.all([ipn(message), ipn(message), m.refreshDeposit(id)]);
  assert.equal((await ipn(message)).status, 200);
  assert.deepEqual(have(c.id), ['249999', '0']);
  assert.equal(all('SELECT * FROM money_journal WHERE reference=?', id).length, 1);
  assert.equal(all("SELECT * FROM outbox WHERE recipient='alice@example.test' AND subject='Your deposit has arrived'").length, 1);
  // An older answer that turns up late does not undo it.
  change(d, 'confirming', '0'); await m.refreshDeposit(id);
  assert.equal(m.deposit(id).status, 'finished'); assert.equal(m.deposit(id).alert, null);
  assert.throws(() => run("UPDATE money_deposits SET credited_atomic='999' WHERE id=?", id), /immutable/);
  r = await (await go('/account/wallet', c.cookie)).text();
  assert.match(r, /0\.00249999/); assert.match(r, /Added to your account/);
  assert.match(await (await go('/account/wallet/history.csv', c.cookie)).text(), /"Deposit","BTC","Bitcoin","0\.00249999"/);
  change(d, 'refunded', '0.00249999'); await m.refreshDeposit(id);
  assert.match(m.deposit(id).alert, /refunded/); assert.deepEqual(have(c.id), ['249999', '0']);
  m.settleReview(ann, id, 'seen');
});

test('unsigned, altered or unknown messages change nothing', async () => {
  const c = customer('bella'), d = await m.createDeposit(c.id, 'BTC:bitcoin', '50', randomUUID());
  change(d, 'finished', '0.001'); calls = [];
  const n = journals(), p = { payment_id: Number(m.deposit(d.id).provider_id) };
  assert.equal((await ipn(p, 'another-secret')).status, 403);
  assert.equal((await real(`${base}/hooks/nowpayments`, { method: 'POST', body: JSON.stringify(p) })).status, 403);
  assert.equal((await ipn({ payment_id: 123 })).status, 200);
  assert.equal(calls.length, 0); assert.equal(journals(), n);
  // An answer for another order, coin or price is refused.
  for (const wrong of [{ order_id: randomUUID() }, { pay_currency: 'eth' }, { price_amount: 5000 }]) {
    const p0 = payments.get(m.deposit(d.id).provider_id), keep = { ...p0 }; Object.assign(p0, wrong);
    await assert.rejects(m.refreshDeposit(d.id), /does not match/); Object.assign(p0, keep);
  }
  assert.equal(journals(), n);
  down = true; assert.equal((await ipn(p)).status, 503, 'the provider sends it again later');
  down = false; run('UPDATE money_deposits SET checked=0 WHERE id=?', d.id); await m.refreshDue();
  assert.deepEqual(have(c.id), ['100000', '0'], 'found by checking, without a message');
});

test('a wrong amount or second payment waits for a person, who can only credit what the provider reports', async () => {
  const c = customer('carl'), d = await m.createDeposit(c.id, 'BTC:bitcoin', '100', randomUUID());
  change(d, 'partially_paid', '0.001'); await m.refreshDeposit(d.id);
  assert.equal(m.deposit(d.id).credit, 'review'); assert.deepEqual(have(c.id), ['0', '0']);
  assert.ok(m.queues().review.some((x) => x.id === d.id));
  assert.throws(() => m.settleReview(support, d.id, 'credit'), /role does not include/);
  assert.match(await (await go('/admin/money', session('admin', ann))).text(), /Add 0\.001 BTC to the account/);
  assert.equal((await go(`/admin/money/deposits/${d.id}`, session('admin', ann), { action: 'credit' })).status, 303);
  assert.deepEqual(have(c.id), ['100000', '0']);
  assert.throws(() => m.settleReview(ben, d.id, 'credit'), /already/);
  // A second payment to the same address arrives with its own number.
  const parent = m.deposit(d.id).provider_id, child = '6000000001';
  payments.set(child, { ...payments.get(parent), payment_id: child, parent_payment_id: parent, payment_status: 'finished', actually_paid: '0.0005' });
  await ipn({ payment_id: Number(child), parent_payment_id: Number(parent) }); await ipn({ payment_id: Number(child), parent_payment_id: Number(parent) });
  const second = all('SELECT * FROM money_deposits WHERE parent_id=?', d.id);
  assert.equal(second.length, 1); assert.equal(second[0].credit, 'review'); assert.deepEqual(have(c.id), ['100000', '0']);
  m.settleReview(ann, second[0].id, 'credit'); assert.deepEqual(have(c.id), ['150000', '0']);
  // More decimals than Bitcoin has cannot be rounded into a balance.
  const odd = await m.createDeposit(c.id, 'BTC:bitcoin', '100', randomUUID()); change(odd, 'finished', '0.0010000001'); await m.refreshDeposit(odd.id);
  assert.equal(m.deposit(odd.id).credit, 'review'); assert.throws(() => m.settleReview(ann, odd.id, 'credit'), /does not report/);
  m.settleReview(ann, odd.id, 'close');
});

test('a lost answer never makes a second payment, and small numbers are read exactly', async () => {
  const c = customer('dora'), id = randomUUID(); down = true;
  await assert.rejects(m.createDeposit(c.id, 'ETH:ethereum', '100', id), /could not be reached/); down = false;
  assert.equal((await m.createDeposit(c.id, 'ETH:ethereum', '100', id)).status, 'unverified');
  assert.equal(calls.length, 1); m.settleReview(ann, id, 'close');
  const d = await m.createDeposit(c.id, 'ETH:ethereum', '99.50', randomUUID()); change(d, 'finished', '1.23456789012345678e-7'); 
  await m.refreshDeposit(d.id); assert.equal(m.deposit(d.id).credit, 'review');
  change(d, 'finished', '0.041234567890123456'); await m.refreshDeposit(d.id);
  assert.deepEqual(have(c.id, 'ETH:ethereum'), ['41234567890123456', '0']);
  for (const usd of ['0', '-5', '1e3', '10.123', '', 'abc']) await assert.rejects(m.createDeposit(c.id, 'BTC:bitcoin', usd, randomUUID()), /US dollars/);
});

test('a withdrawal is held, approved, paid by hand and completed by a second person', async () => {
  run('INSERT OR REPLACE INTO feeds(key,data,fetched) VALUES(?,?,?)', 'prices', JSON.stringify({ BTC: 40000 }), now());
  const c = customer('erin'); await fund(c);
  const id = randomUUID(), form = { id, asset: 'BTC:bitcoin', amount: '0.001', address: BTC };
  assert.equal((await go('/account/wallet/withdraw', c.cookie, { ...form, code: '000000' })).status, 400);
  assert.deepEqual(have(c.id), ['250000', '0']);
  assert.equal((await go('/account/wallet/withdraw', c.cookie, { ...form, address: `${BTC.slice(0, -1)}U`, code: totpNow(c.secret) })).status, 400);
  const code = totpNow(c.secret);
  assert.equal((await go('/account/wallet/withdraw', c.cookie, { ...form, code })).status, 303);
  assert.equal((await go('/account/wallet/withdraw', c.cookie, { ...form, code })).status, 303, 'a double press is one request');
  assert.equal((await go('/account/wallet/withdraw', c.cookie, { ...form, id: randomUUID(), code })).status, 400, 'a code works once');
  assert.deepEqual(have(c.id), ['150000', '100000']);
  assert.throws(() => m.requestWithdrawal(c.id, 'BTC:bitcoin', '0.002', BTC, randomUUID()), /do not have/);
  const annC = session('admin', ann), benC = session('admin', ben), at = `/admin/money/withdrawals/${id}`;
  assert.equal((await go('/admin/money', session('admin', support))).status, 403);
  assert.equal((await go(`${at}/complete`, benC, { detail: 'a'.repeat(64) })).status, 400 + 9);
  cleared(id); assert.equal((await go(`${at}/approve`, annC, {})).status, 303);
  assert.equal((await go(`/account/wallet/withdraw/${id}/cancel`, c.cookie, {})).status, 409);
  assert.equal((await go(`${at}/complete`, annC, { detail: 'a'.repeat(64) })).status, 400);
  assert.equal((await go(`${at}/complete`, benC, { detail: '' })).status, 400);
  assert.deepEqual(have(c.id), ['150000', '100000']);
  assert.equal((await go(`${at}/complete`, benC, { detail: 'a'.repeat(64) })).status, 303);
  assert.equal((await go(`${at}/complete`, benC, { detail: 'a'.repeat(64) })).status, 409);
  assert.equal((await go(`${at}/reject`, benC, { detail: 'too late' })).status, 409);
  assert.deepEqual(have(c.id), ['150000', '0']);
  assert.match(await (await go('/account/wallet', c.cookie)).text(), /Withdrawal sent/);
  assert.equal(all("SELECT * FROM outbox WHERE recipient='erin@example.test' AND subject='Your withdrawal has been sent'").length, 1);
  assert.throws(() => run('UPDATE money_payouts SET address=? WHERE id=?', 'x', id), /immutable/);
  const data = await (await go('/account/data', c.cookie)).json(); assert.equal(data.withdrawals.length, 1); assert.equal(data.deposits.length, 1);
});

test('cancelling and rejecting return the money, and one person can do both steps when a super admin allows it', async () => {
  const c = customer('finn'); await fund(c);
  const ask = () => { const id = randomUUID(); m.requestWithdrawal(c.id, 'BTC:bitcoin', '0.001', '3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy', id); cleared(id); return id; };
  let id = ask();
  assert.throws(() => m.cancelWithdrawal(customer('gail').id, id), /not found/);
  m.cancelWithdrawal(c.id, id); assert.deepEqual(have(c.id), ['250000', '0']);
  assert.throws(() => m.reviewWithdrawal(ann, id, 'approve'), /not waiting/);
  id = ask(); m.reviewWithdrawal(ann, id, 'approve');
  assert.throws(() => m.reviewWithdrawal(ann, id, 'reject', ''), /reason/);
  m.reviewWithdrawal(ann, id, 'reject', 'Address belongs to an exchange'); assert.deepEqual(have(c.id), ['250000', '0']);
  assert.throws(() => m.saveRules(ann, { two_person: '0' }), /super admin/);
  assert.equal((await go('/admin/money/rules', session('admin', ann), { two_person: '0' })).status, 403);
  m.saveRules(boss, { on: '1', two_person: '0' }); id = ask(); m.reviewWithdrawal(ann, id, 'approve'); m.reviewWithdrawal(ann, id, 'complete', 'b'.repeat(64));
  m.saveRules(boss, { on: '1', two_person: '1' }); assert.deepEqual(have(c.id), ['150000', '0']);
  assert.ok(!all('SELECT detail FROM audit').some((x) => x.detail.includes(SECRET)));
});

test('deposits are open to every customer with two-step login, and close again without locking anyone out of their money', async () => {
  const c = customer('hana', false);
  assert.match(await (await go('/account/wallet/deposit', c.cookie)).text(), /Finish your account first/);
  await assert.rejects(m.createDeposit(c.id, 'BTC:bitcoin', '100', randomUUID()), /two-step login/);
  assert.throws(() => m.requestWithdrawal(c.id, 'BTC:bitcoin', '1', BTC, randomUUID()), /two-step login/);
  const holder = customer('ivan'); await fund(holder);
  const pending = await m.createDeposit(holder.id, 'BTC:bitcoin', '100', randomUUID());
  m.saveRules(boss, { on: '0', two_person: '1' });
  assert.match(await (await go('/account/wallet', c.cookie)).text(), /Whitmore has no deposit address yet/);
  assert.equal((await go('/account/wallet/deposit', c.cookie)).status, 404);
  assert.match(await (await go('/account/wallet', holder.cookie)).text(), /0\.0025/);
  await assert.rejects(m.createDeposit(holder.id, 'BTC:bitcoin', '100', randomUUID()), /not switched on/);
  // Crypto already on its way still arrives.
  change(pending, 'finished', '0.001'); run('UPDATE money_deposits SET checked=0 WHERE id=?', pending.id); await m.refreshDue();
  assert.deepEqual(have(holder.id), ['350000', '0']);
  m.requestWithdrawal(holder.id, 'BTC:bitcoin', '0.001', BTC, randomUUID());
  m.saveRules(boss, { on: '1', two_person: '1' });
});

test('real money needs an admin with two-step login', () => {
  const c = customer('jane'), none = Number(run("INSERT INTO admins(email,name,role,perms,created) VALUES('no2@example.test','no2','super','[]',?)", now()).lastInsertRowid);
  assert.throws(() => m.saveRules(none, { on: '1' }), /two-step/); assert.ok(c);
  setSetting('admin_2fa', '0'); assert.throws(() => m.reviewWithdrawal(boss, randomUUID(), 'approve'), /two-step/); setSetting('admin_2fa', '1');
});

test('the wallet is valued in the home currency, and a missing price is said, not guessed', async () => {
  const c = customer('iris'); await fund(c); run('DELETE FROM feeds');
  assert.equal(m.overview(c.id, 'EUR').total.missing, true);
  run('INSERT OR REPLACE INTO feeds(key,data,fetched) VALUES(?,?,?)', 'prices', JSON.stringify({ BTC: 100000 }), now());
  run('INSERT OR REPLACE INTO feeds(key,data,fetched) VALUES(?,?,?)', 'fx', JSON.stringify({ day: now().slice(0, 10), perUsd: { USD: 1, EUR: 0.9 } }), now());
  const o = m.overview(c.id, 'EUR'); assert.equal(o.total.value, 225); assert.equal(o.total.missing, false);
  assert.match(await (await go('/account', c.cookie)).text(), /€225\.00/);
  setSetting('market_on', '0'); assert.equal(m.overview(c.id, 'EUR').total.missing, true); setSetting('market_on', '1');
});

test('the books balance after all of this', () => {
  assert.deepEqual(checkBooks(), []);
  assert.throws(() => run("UPDATE money_entries SET delta='1'"), /immutable/); assert.throws(() => run('DELETE FROM money_journal'), /immutable/);
  assert.equal(one('SELECT count(*) n FROM sandbox_journal').n, 0);
});

test('addresses are checked for the network they are for', () => {
  const good = { bitcoin: [BTC, '3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy', 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4', 'bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0'], ethereum: ['0x52908400098527886E0F7030069857D2E4169EE7'], tron: ['TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t'], solana: ['EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'], dogecoin: ['DH5yaieqoZN36fDVciNyRueRGvGLR3mr7L'] };
  for (const [n, list] of Object.entries(good)) for (const a of list) {
    assert.ok(validAddress(n, a), a);
    for (const other of Object.keys(good)) if (other !== n) assert.ok(!validAddress(other, a) || other === 'solana', `${a} on ${other}`);
  }
  for (const [n, a] of [['bitcoin', 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t5'], ['tron', 'TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6u'], ['ethereum', '0x123'], ['bitcoin', ''], ['bitcoin', `${BTC} `], ['nope', BTC]]) assert.ok(!validAddress(n, a), a);
});
