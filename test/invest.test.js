/** Investment plans, fixed terms and company approvals, with a clock the tests can move. No outside request is made. */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'wdc-invest-'));
Object.assign(process.env, { NODE_ENV: 'test', SITE_URL: 'https://invest.example.test', APP_SECRET: 'test-only-secret-not-for-use-outside-unit-tests-123456', WHITMORE_SANDBOX: '0' });
const { app } = await import('../src/app.js');
const { db, run, one, all, now, setSetting } = await import('../src/db.js');
await (await import('./licence-helper.js')).openEverywhere();
const { sha, seal, newTotpSecret, totpNow } = await import('../src/security.js');
const m = await import('../src/money.js'), v = await import('../src/invest.js'), co = await import('../src/company.js');
const { checkBooks, atomic, move, balance, toAtomic } = await import('../src/ledger.js');
const { links } = await import('../src/links.js');
const { addMonths } = await import('../src/dates.js');

const helper = await (await import('./identity-helper.js')).identity();
const RealDate = Date; let shift = 0;
globalThis.Date = class extends RealDate { constructor(...a) { super(...(a.length ? a : [RealDate.now() + shift])); } static now() { return RealDate.now() + shift; } };
const goTo = (day) => { shift = RealDate.parse(`${day}T12:00:00Z`) - RealDate.now(); run('UPDATE sessions SET expires=?', Date.now() + 6e8); };
const session = (kind, id) => { const t = randomUUID(); run('INSERT INTO sessions VALUES(?,?,?,?,?)', sha(t), kind, id, 'full', Date.now() + 6e8); return `wdc_${kind}=${t}`; };
const admin = (name, perms, role = 'admin') => Number(run('INSERT INTO admins(email,name,role,perms,totp,created) VALUES(?,?,?,?,?,?)', `${name}@example.test`, name, role, JSON.stringify(perms), 'test', now()).lastInsertRowid);
const boss = admin('boss', [], 'super'), ann = admin('ann', ['money']), legal = admin('legal', ['kyc_review']);
const USDT = 'USDT:tron', BTC = 'BTC:bitcoin';
function customer(name, kind = 'person', checked = true) {
  const secret = newTotpSecret();
  const id = Number(run('INSERT INTO customers(email,password,kind,name,company,country,currency,verified,totp,created) VALUES(?,?,?,?,?,?,?,?,?,?)', `${name}@example.test`, 'x', kind, name, kind === 'company' ? `${name} Ltd` : null, 'US', 'USD', 1, seal(secret), now()).lastInsertRowid);
  if (checked) { helper.loadLists(); helper.approve(legal, id); }
  return { id, kind, secret, cookie: session('customer', id) };
}
const fund = (c, asset, amount) => atomic(() => move('deposit', 'test', randomUUID(), asset, toAtomic(asset, amount), [null, 'outside'], [c.id, 'available']));
const has = (c, asset, bucket) => m.units(asset, balance(c.id, asset, bucket)).split(' ')[0];
const price = () => run('INSERT OR REPLACE INTO feeds(key,data,fetched) VALUES(?,?,?)', 'prices', JSON.stringify({ BTC: 50000, USDT: 1 }), now());
const join = (c, slug, kind, asset, amount, id = randomUUID()) => v.join(c.id, { kind, slug, asset, amount, id });
let published = {}; links.resultsOn = true; links.results = (slug) => published[slug] || [];
let server, base;
const go = (url, cookie, body) => fetch(base + url, { method: body ? 'POST' : 'GET', redirect: 'manual', headers: { cookie, ...(body ? { origin: base } : {}) }, body: body && new URLSearchParams(body) });
before(async () => { server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`; goTo('2027-01-10'); price(); setSetting('nowpayments_key', 'k'); setSetting('money_on', '1'); });
after(async () => { assert.deepEqual(checkBooks(), []); await new Promise((r) => server.close(r)); globalThis.Date = RealDate; db.close(); fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true }); });

test('nobody can join until a super admin opens investing, and a fixed term needs a rate', async () => {
  const c = customer('early'); fund(c, USDT, '500');
  assert.throws(() => join(c, 'flex', 'invest', USDT, '200'), /closed today/);
  assert.match(await (await go('/account/invest', c.cookie)).text(), /No plan is open to join today/);
  assert.equal((await go('/admin/go-live', session('admin', ann), { do: 'start', key: 'invest_on' })).status, 403);
  assert.equal((await go('/admin/go-live', session('admin', boss), { do: 'start', key: 'invest_on' })).status, 303);
  assert.throws(() => join(c, 'fixed-6', 'fixed', USDT, '500'), /not open/);
  const stranger = customer('stranger', 'person', false); fund(stranger, USDT, '500'); assert.throws(() => join(stranger, 'flex', 'invest', USDT, '200'), /identity check/);
  links.resultsOn = false; assert.throws(() => join(c, 'flex', 'invest', USDT, '200'), /not open/, 'no results, no plans'); links.resultsOn = true;
  assert.throws(() => join(c, 'flex', 'invest', USDT, '99'), /smallest amount/); assert.throws(() => join(c, 'flex', 'invest', USDT, '501'), /do not have/);
  
  assert.equal(has(c, USDT, 'invested'), '0');
});

test('a plan starts next month, follows only published results, and pays out after its last month', async () => {
  const c = customer('plan'), id = randomUUID(); fund(c, USDT, '1000');
  const form = await (await go('/account/invest/join/invest/flex', c.cookie)).text(); assert.match(form, /1000 available/);
  assert.equal((await go('/account/invest/join/invest/flex', c.cookie, { id, asset: USDT, amount: '1000' })).status, 400, 'the risk box is needed');
  const r = await go('/account/invest/join/invest/flex', c.cookie, { id, asset: USDT, amount: '1000', agree: '1' }); assert.equal(r.headers.get('location'), `/account/invest/${id}`);
  assert.equal((await go('/account/invest/join/invest/flex', c.cookie, { id, asset: USDT, amount: '1000', agree: '1' })).status, 303, 'sending twice joins once');
  assert.equal(v.investments(c.id).length, 1); const x = v.investment(id); assert.deepEqual([x.start_day, x.end_day], ['2027-02-01', '2027-05-01']);
  published = { flex: [{ month: '2027-01', net: '50', id: 1 }] }; v.investDue(); assert.equal(v.investment(id).value, x.principal, 'the month before joining does not count');
  goTo('2027-03-05'); published.flex.push({ month: '2027-02', net: '2.000000', id: 2 }, { month: '2027-03', net: '9', id: 3 }); v.investDue(); v.investDue();
  assert.equal(has(c, USDT, 'invested'), '1020', 'a month that is not over is left alone');
  assert.throws(() => v.cancelInvestment(c.id, id), /has started/);
  goTo('2027-05-02'); published.flex = [published.flex[1], { month: '2027-04', net: '1', id: 4 }]; v.investDue();
  assert.equal(has(c, USDT, 'invested'), '1020', 'a missing month is never treated as zero'); assert.deepEqual(v.missing(v.investment(id)), ['2027-03', '2027-04']);
  assert.match(await (await go('/admin/investments', session('admin', ann))).text(), /Whitmore Flex, 2027-03/);
  assert.match(await (await go(`/account/invest/${id}`, c.cookie)).text(), /2027-03, 2027-04 is not in this value/);
  published.flex.splice(1, 0, { month: '2027-03', net: '-10.000000', id: 5 }); v.investDue();
  assert.equal(v.investment(id).status, 'ended'); assert.equal(has(c, USDT, 'available'), '927.18'); assert.equal(has(c, USDT, 'invested'), '0');
  assert.equal((await go(`/account/invest/${id}`, customer('nosy').cookie)).status, 404);
});

test('a corrected month is put right once, and never taken back after payout', () => {
  goTo('2027-06-10'); published = {}; const c = customer('fix'); fund(c, USDT, '100');
  const { id } = join(c, 'flex', 'invest', USDT, '100'); goTo('2027-09-05');
  published.flex = [{ month: '2027-07', net: '10', id: 10 }, { month: '2027-08', net: '10', id: 11 }]; v.investDue(); assert.equal(has(c, USDT, 'invested'), '121');
  published.flex[0] = { month: '2027-07', net: '-10', id: 12 }; v.investDue(); v.investDue(); assert.equal(has(c, USDT, 'invested'), '99');
  assert.equal(v.results(id).length, 3, 'the first figure stays on record');
  goTo('2027-10-02'); published.flex.push({ month: '2027-09', net: '0', id: 13 }); v.investDue(); assert.equal(has(c, USDT, 'available'), '99');
  published.flex[1] = { month: '2027-08', net: '0', id: 14 }; v.investDue(); assert.equal(has(c, USDT, 'available'), '99', 'not taken back');
  published.flex[0] = { month: '2027-07', net: '20', id: 15 }; v.investDue(); v.investDue(); assert.equal(has(c, USDT, 'available'), '129');
  assert.deepEqual(checkBooks(), []);
});

test('a fixed term pays its rate at the end, and part of it when left early', () => {
  published = {}; goTo('2027-01-31'); price(); run("UPDATE plans SET data=json_set(data,'$.rate','6') WHERE kind='fixed' AND slug='fixed-12'"); run("UPDATE plans SET data=json_set(data,'$.rate','4') WHERE kind='fixed' AND slug='fixed-3'");
  const c = customer('fixed'); fund(c, BTC, '3'); const a = join(c, 'fixed-12', 'fixed', BTC, '1'), b = join(c, 'fixed-12', 'fixed', BTC, '1'), s = join(c, 'fixed-3', 'fixed', BTC, '1');
  assert.equal(s.end_day, '2027-04-30', 'the last day of a shorter month'); assert.equal(v.leaving(s).can, false);
  run("UPDATE plans SET data=json_set(data,'$.rate','1') WHERE slug='fixed-12'"); assert.throws(() => v.leaveEarly(c.id, a.id), /You can leave this term from 30 Apr 2027/);
  goTo('2027-08-01'); v.investDue(); assert.equal(has(c, BTC, 'available'), '1.01', '4% a year for three months');
  const l = v.leaving(v.investment(a.id)); const days = 182 - v.investment(a.id).exit_days; assert.equal(l.back, 6000000n * BigInt(days) / 365n); assert.ok(l.lost > 0n);
  v.leaveEarly(c.id, a.id); assert.throws(() => v.leaveEarly(c.id, a.id), /cannot be left early/);
  const before = balance(c.id, BTC); goTo('2028-01-31'); v.investDue(); assert.equal(balance(c.id, BTC) - before, 106000000n, 'the rate of the day they joined'); assert.equal(v.investment(b.id).status, 'ended');
  assert.throws(() => run('UPDATE money_investments SET value=1 WHERE id=?', b.id), /immutable/);
});

test('an agreement must be signed first, and unsigned money goes back', () => {
  goTo('2027-01-10'); price(); const c = customer('sign'); fund(c, USDT, '300'); const done = new Set(), sent = [];
  links.paper = (event, _c, words, key) => { sent.push([event, words.plan, words.amount, key]); return true; }; links.signed = (_e, key) => done.has(key);
  const a = join(c, 'flex', 'invest', USDT, '100'), b = join(c, 'flex', 'invest', USDT, '200'); assert.equal(a.status, 'signing'); assert.equal(sent[0][2], '100 USDT on Tron (TRC-20)');
  v.signedInvestment(a.id); assert.equal(v.investment(a.id).status, 'signing', 'only a real signature counts');
  done.add(a.id); v.signedInvestment(a.id); v.signedInvestment(a.id); assert.equal(v.investment(a.id).status, 'active');
  goTo('2027-01-26'); v.investDue(); assert.equal(v.investment(b.id).status, 'cancelled'); assert.equal(has(c, USDT, 'available'), '200');
  v.cancelInvestment(c.id, a.id); assert.equal(has(c, USDT, 'available'), '300'); links.paper = () => false; links.signed = () => true;
});

test('a company needs a confirmed approver before money can leave or be invested', async () => {
  goTo('2027-01-10'); price(); const firm = customer('firm', 'company'), al = customer('al'), bo = customer('bo'); fund(firm, USDT, '1000');
  const code = (c) => { shift += 60000; return totpNow(c.secret, Date.now()); }, url = '/account/company', T = 'TJRabPrwbZy45sbavfcjinPJC18kjpRTv8';
  const send = (id) => go('/account/wallet/withdraw', firm.cookie, { id, asset: USDT, amount: '100', address: T, code: code(firm) });
  assert.equal((await send(randomUUID())).status, 400); assert.throws(() => m.requestWithdrawal(firm.id, USDT, '1', T, randomUUID()), /agreement of your company/);
  for (const e of ['nobody@example.test', 'al@example.test', 'bo@example.test']) assert.equal((await go(`${url}/approvers`, firm.cookie, { email: e })).headers.get('location'), `${url}?sent=1`);
  assert.equal((await go(`${url}/invitations/${firm.id}`, al.cookie, { yes: '1' })).status, 303); co.respond(bo.id, firm.id, true);
  assert.equal(co.companyReady(firm.id), false, 'our team confirms each person first');
  assert.equal((await go(`/admin/money/approvers/${firm.id}/${al.id}`, session('admin', ann), { yes: '1' })).status, 303);
  const id = randomUUID(); assert.equal((await send(id)).headers.get('location'), '/account/company?asked=1'); assert.equal(m.payout(id), undefined, 'nothing happens yet');
  assert.equal((await go('/account/wallet/withdraw', firm.cookie, { id: randomUUID(), asset: USDT, amount: '5000', address: T, code: code(firm) })).status, 400, 'an impossible step is refused at once');
  assert.throws(() => co.vote(firm.id, id, true), /not found/); assert.throws(() => co.vote(bo.id, id, true), /not found/);
  assert.equal((await go(`${url}/requests/${id}/vote`, al.cookie, { agree: '1', code: '000000' })).status, 400);
  assert.match(await (await go(url, al.cookie)).text(), /Send 100 USDT to TJRab/);
  assert.equal((await go(`${url}/requests/${id}/vote`, al.cookie, { agree: '1', code: code(al) })).status, 303); assert.equal(m.payout(id).status, 'held'); assert.equal(co.request(id).status, 'done');
  // Three people from now on.
  co.confirmApprover(ann, firm.id, bo.id, true); const rule = randomUUID(); co.ask(firm.id, 'rule', { needed: 3 }, 'Three people', rule); co.vote(al.id, rule, true); assert.equal(co.needed(firm.id), 3);
  const inv = randomUUID(); await go('/account/invest/join/invest/flex', firm.cookie, { id: inv, asset: USDT, amount: '500', agree: '1' }); co.vote(al.id, inv, true); assert.equal(v.investment(inv), undefined);
  co.vote(bo.id, inv, true); assert.equal(v.investment(inv).status, 'active');
  const no = randomUUID(); co.ask(firm.id, 'invest_cancel', { id: inv }, 'Cancel', no); co.vote(bo.id, no, false); assert.equal(co.request(no).status, 'declined'); assert.throws(() => co.vote(al.id, no, true), /closed/); assert.equal(v.investment(inv).status, 'active');
  co.confirmApprover(ann, firm.id, bo.id, false); assert.equal(co.companyReady(firm.id), false); assert.throws(() => co.ask(firm.id, 'invest_cancel', { id: inv }, 'Cancel', randomUUID()), /more confirmed approvers/);
});

test('every page of the customer and the team opens', async () => {
  const c = customer('pages'); fund(c, USDT, '400'); const x = join(c, 'flex', 'invest', USDT, '150');
  for (const p of ['/account', '/account/wallet', '/account/invest', `/account/invest/${x.id}`, '/account/wallet/withdraw']) assert.equal((await go(p, c.cookie)).status, 200, p);
  assert.equal((await go('/account/company', c.cookie)).status, 404);
  for (const p of ['/admin', '/admin/money', '/admin/investments']) assert.equal((await go(p, session('admin', boss))).status, 200, p);
  assert.ok(all('SELECT * FROM outbox').length && one('SELECT count(*) n FROM money_journal').n); assert.equal(addMonths('2027-11-30', 3), '2028-02-29');
});
