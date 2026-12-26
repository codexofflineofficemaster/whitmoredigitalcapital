/** Converting between currencies, fees, and withdrawals to a bank with a receipt, through the real pages. No outside request is made. */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto, { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'wdc-wallet-'));
Object.assign(process.env, { NODE_ENV: 'test', SITE_URL: 'https://money.example.test', APP_SECRET: 'test-only-secret-not-for-use-outside-unit-tests-123456', WHITMORE_SANDBOX: '0' });
const { app } = await import('../src/app.js');
const { db, run, one, all, now, setting, setSetting } = await import('../src/db.js');
const { sha, seal, newTotpSecret, totpNow } = await import('../src/security.js');
const m = await import('../src/money.js');
const { checkBooks, move, atomic, toAtomic, balance } = await import('../src/ledger.js');
const { STEPS } = await import('../src/company.js');
const x = await import('../src/convert.js');
const { validIban, readBank } = await import('../src/bank.js');

const helper = await (await import('./identity-helper.js')).identity(); helper.loadLists();
const admin = (name, perms, role = 'admin') => Number(run('INSERT INTO admins(email,name,role,perms,totp,created) VALUES(?,?,?,?,?,?)', `${name}@example.test`, name, role, JSON.stringify(perms), 'test', now()).lastInsertRowid);
const session = (kind, id) => { const t = randomUUID(); run('INSERT INTO sessions VALUES(?,?,?,?,?)', sha(t), kind, id, 'full', Date.now() + 6e5); return `wdc_${kind}=${t}`; };
const boss = admin('boss', [], 'super'), ann = admin('ann', ['money']), ben = admin('ben', ['money']), support = admin('support', ['tickets']), legal = admin('legal', ['kyc_review']);
function customer(name, twoStep = true) {
  const secret = newTotpSecret();
  const id = Number(run('INSERT INTO customers(email,password,kind,name,country,currency,verified,totp,created) VALUES(?,?,?,?,?,?,?,?,?)', `${name}@example.test`, 'x', 'person', name, 'US', 'EUR', 1, twoStep ? seal(secret) : null, now()).lastInsertRowid);
  if (twoStep) helper.approve(legal, id);
  return { id, secret, cookie: session('customer', id) };
}


let server, base;
const go = (url, cookie, body, raw) => fetch(base + url, { method: body ? 'POST' : 'GET', redirect: 'manual', headers: { cookie, ...(body ? { origin: base } : {}), ...(raw ? { 'content-type': 'application/octet-stream' } : {}) }, body: raw ? body : body && new URLSearchParams(body) });
before(async () => { server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`; });
after(async () => { await new Promise((r) => server.close(r)); db.close(); fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true }); });
const BTC = 'BTC:bitcoin', USD = 'USD:cash', EUR = 'EUR:cash', ADDRESS = '1BoatSLRHtKNngkdXEeobR76b53LETtpyT';
const price = (list = { BTC: 100000, ETH: 4000 }) => { run('INSERT OR REPLACE INTO feeds(key,data,fetched) VALUES(?,?,?)', 'prices', JSON.stringify(list), now()); run('INSERT OR REPLACE INTO feeds(key,data,fetched) VALUES(?,?,?)', 'fx', JSON.stringify({ day: now().slice(0, 10), perUsd: { USD: 1, EUR: 0.8 } }), now()); };
const fund = (c, asset, amount) => { const id = randomUUID(); atomic(() => move('deposit', id, id, asset, toAtomic(asset, amount), [null, 'outside'], [c.id, 'available'])); };
const convert = (c, from, to, amount, id = randomUUID()) => x.accept(c.id, x.quote(c.id, { from, to, amount }), id);
const bank = { holder: 'Mia', home: '1 Main Street, Springfield', bank: 'First Bank', country: 'Germany', account: 'DE89 3704 0044 0532 0130 00', swift: 'COBADEFFXXX' };
const PDF = Buffer.from(`%PDF-1.4\n${'receipt '.repeat(40)}`);
const hidden = (html) => Object.fromEntries([...html.matchAll(/<input type="hidden" name="(\w+)" value="([^"]*)"/g)].map((a) => [a[1], a[2]]));

test('converting gives the rate that was shown, once, and is free inside the platform', async () => {
  price(); const c = customer('kim'); fund(c, BTC, '0.01');
  let r = await go('/account/wallet/convert', c.cookie, { from: BTC, to: EUR, amount: '0.005' }); const html = await r.text();
  assert.equal(r.status, 200); assert.match(html, /400(\.00?)? EUR/);
  const form = hidden(html);
  assert.equal((await go('/account/wallet/convert/confirm', c.cookie, { ...form, gets: '999999' })).status, 400, 'a changed offer is refused');
  assert.equal((await go('/account/wallet/convert/confirm', c.cookie, form)).status, 303); await go('/account/wallet/convert/confirm', c.cookie, form);
  assert.equal(balance(c.id, EUR), 40000n); assert.equal(balance(c.id, BTC), 500000n);
  const q = x.quote(c.id, { from: BTC, to: EUR, amount: 'all' }); price({ BTC: 90000, ETH: 4000 });
  assert.throws(() => x.accept(c.id, q, randomUUID()), /rate has changed/); price();
  const old = x.quote(c.id, { from: BTC, to: EUR, amount: 'all' }), clock = Date.now; Date.now = () => clock() + 61000;
  try { assert.throws(() => x.accept(c.id, old, randomUUID()), /rate has changed/); } finally { Date.now = clock; }
  assert.throws(() => x.quote(c.id, { from: BTC, to: EUR, amount: '1' }), /do not have/);
  run("UPDATE feeds SET fetched=? WHERE key='prices'", new Date(Date.now() - 2e5).toISOString()); assert.throws(() => x.quote(c.id, { from: BTC, to: EUR, amount: 'all' }), /no current rate/); price();
  x.saveConvert(boss, { on: '1', fee: '1' }); convert(c, EUR, BTC, '100'); assert.equal(balance(c.id, BTC), 500000n + 123750n); x.saveConvert(boss, { on: '1', fee: '0' });
  const other = customer('lee'); fund(other, BTC, '1'); assert.throws(() => x.accept(other.id, q, randomUUID()), /start again/);
  assert.deepEqual(checkBooks(), []);
  const eur = x.position().find((p) => p.asset === EUR); assert.equal(eur.owed, 30000n); assert.equal(eur.got, 0n);
});

test('a crypto withdrawal shows its fee first, and the fee goes to the company', async () => {
  price(); const c = customer('noa'); fund(c, BTC, '0.01');
  assert.equal((await go('/admin/money/fees', session('admin', ann), { crypto_fee: '0' })).status, 403);
  const fees = { bank_on: '1', crypto_fee: '0', crypto_fee_usd: '1', bank_fee: '1.4', bank_fee_usd: '20', net_bitcoin: '2' };
  assert.equal((await go('/admin/money/fees', session('admin', boss), { ...fees, bank_fee: '50' })).status, 400);
  assert.equal((await go('/admin/money/fees', session('admin', boss), fees)).status, 303);
  assert.equal(m.withdrawalFee(BTC, 10000n), 3000n, '$1 plus $2 on $10'); assert.equal(m.withdrawalFee(BTC, 5000n), 2500n, 'our part is at most 10% of a small amount'); assert.equal(m.networkCost('USDT:tron'), 2);
  const html = await (await go('/account/wallet/withdraw', c.cookie, { asset: BTC, amount: '0.005', address: ADDRESS })).text(), form = hidden(html);
  assert.match(html, /0\.00497 BTC/); assert.equal(form.shown, '3000'); assert.equal(balance(c.id, BTC), 1000000n, 'nothing moves before the code');
  assert.equal((await go('/account/wallet/withdraw', c.cookie, { asset: BTC, amount: '0.00002', address: ADDRESS })).status, 400, 'the fee is not more than the amount');
  assert.equal((await go('/account/wallet/withdraw', c.cookie, { ...form, shown: '100', code: totpNow(c.secret) })).status, 409, 'a higher fee must be shown again');
  const d = customer('oda'); fund(d, BTC, '0.01');
  assert.equal((await go('/account/wallet/withdraw', d.cookie, { ...form, id: randomUUID(), code: totpNow(d.secret) })).status, 303);
  const p = one('SELECT * FROM money_payouts WHERE customer_id=?', d.id); m.reviewWithdrawal(ann, p.id, 'approve');
  assert.match(await (await go('/admin/money', session('admin', ben))).text(), /Send <strong>0\.00497 BTC/);
  m.reviewWithdrawal(ben, p.id, 'complete', 'b'.repeat(64));
  assert.equal(balance(d.id, BTC), 500000n); assert.equal(balance(d.id, BTC, 'held'), 0n);
  assert.equal(x.earnings().crypto.toFixed(2), '3.00'); assert.deepEqual(checkBooks(), []);
});

test('a bank withdrawal: form, approval, receipt, completed, and the receipt is private', async () => {
  price(); const c = customer('mia'), other = customer('pat'); fund(c, BTC, '0.02'); convert(c, BTC, USD, '0.01'); assert.equal(balance(c.id, USD), 100000n, 'converting is free');
  const ask = { asset: USD, amount: '500', ...bank };
  assert.match(await (await go('/account/wallet/withdraw', c.cookie, { ...ask, account: 'DE89 3704 0044 0532 0130 01' })).text(), /typing mistake/);
  const html = await (await go('/account/wallet/withdraw', c.cookie, ask)).text(), form = hidden(html); assert.match(html, /473(\.00?)? USD/); assert.equal(form.shown, '2700');
  assert.equal((await go('/account/wallet/withdraw', c.cookie, { ...form, code: totpNow(c.secret) })).status, 303);
  const id = form.id, p = m.payout(id), at = `/admin/money/withdrawals/${id}`, A = session('admin', ann), B = session('admin', ben);
  assert.equal(p.address, 'First Bank, account ending 3000'); assert.doesNotMatch(JSON.stringify(all('SELECT * FROM money_banks')), /DE89|Springfield/, 'bank details are encrypted'); assert.doesNotMatch(JSON.stringify(all('SELECT * FROM outbox')), /DE8937/);
  assert.match(await (await go('/admin/money', A)).text(), /DE89370400440532013000/); assert.equal((await go('/admin/money', session('admin', support))).status, 403);
  assert.equal((await go(`${at}/receipt`, A, PDF, true)).status, 409, 'not before the approval');
  assert.equal((await go(`${at}/approve`, A, {})).status, 303);
  assert.equal((await go(`${at}/complete`, B, { detail: 'WIRE-1' })).status, 400, 'a receipt is needed');
  assert.equal((await go(`${at}/receipt`, B, Buffer.from('<script>'.repeat(40)), true)).status, 400);
  assert.equal((await go(`${at}/receipt`, session('admin', support), PDF, true)).status, 403); assert.equal((await go(`${at}/receipt`, B, PDF, true)).status, 200);
  const mine = `/account/wallet/withdraw/${id}/receipt`; assert.equal((await go(mine, c.cookie)).status, 404, 'not before it is completed');
  assert.equal((await go(`${at}/complete`, A, { detail: 'WIRE-1' })).status, 400, 'a second person completes it'); assert.equal((await go(`${at}/complete`, B, { detail: 'WIRE-1' })).status, 303);
  const got = await go(mine, c.cookie); assert.equal(got.status, 200); assert.match(got.headers.get('content-disposition'), /attachment/); assert.deepEqual(Buffer.from(await got.arrayBuffer()), PDF);
  assert.equal((await go(mine, other.cookie)).status, 404); assert.equal((await go(`${at}/receipt`, B, PDF, true)).status, 409, 'the receipt is fixed now'); assert.throws(() => run('DELETE FROM money_receipts'), /immutable/);
  const wallet = await (await go('/account/wallet', c.cookie)).text(); assert.match(wallet, /Transfer receipt/); assert.match(wallet, /WIRE-1/);
  assert.equal(balance(c.id, USD), 50000n); assert.equal(x.earnings().bank.toFixed(2), '27.00', 'the margin is taken once'); assert.deepEqual(checkBooks(), []);
  assert.equal((await (await go('/account/data', c.cookie)).json()).withdrawals[0].bank.account, 'DE89370400440532013000');
  for (const u of ['/account/wallet', '/account/statements', '/account/wallet/withdraw', '/account/wallet/convert', '/account/history.csv']) assert.ok([200, 404].includes((await go(u, c.cookie)).status), u);
  assert.match(await (await go('/fees', '')).text(), /1\.4% plus a \$20 transfer fee/);
});

test('bank withdrawals can be switched off, cancelled and rejected', () => {
  price(); const c = customer('quin'); fund(c, BTC, '0.01'); convert(c, BTC, USD, 'all'); const form = { ...bank, address: bank.home };
  const a = randomUUID(); m.requestWithdrawal(c.id, USD, '100', '', a, { bank: form }); m.cancelWithdrawal(c.id, a); assert.equal(balance(c.id, USD), 100000n);
  const b = randomUUID(); m.requestWithdrawal(c.id, USD, '100', '', b, { bank: form }); m.reviewWithdrawal(ann, b, 'reject', 'Wrong name'); assert.equal(balance(c.id, USD), 100000n);
  assert.throws(() => m.requestWithdrawal(c.id, USD, '20', '', randomUUID(), { bank: form }), /fee for this withdrawal/);
  setSetting('bank_on', '0'); assert.throws(() => m.requestWithdrawal(c.id, USD, '100', '', randomUUID(), { bank: form }), /switched off/); setSetting('bank_on', '1');
  assert.ok(validIban('GB82WEST12345698765432')); assert.ok(!validIban('GB82WEST12345698765433')); assert.throws(() => readBank({ ...form, swift: '', code: '' }), /SWIFT/); assert.ok(readBank({ ...form, account: '000123456789', swift: '', code: '021000021' }));
  // A company's request waits for approvers with its bank details encrypted.
  const id = randomUUID(); STEPS.withdraw(c.id, { asset: USD, amount: '100', bank: seal(JSON.stringify(form)), shown: '2140' }, id); assert.equal(m.payout(id).fee, '2140');
});
