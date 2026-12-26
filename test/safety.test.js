/** Fraud alerts, complaints, support hours, the status page and off-site backups, through the real pages and a stand-in storage. */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'wdc-safety-'));
Object.assign(process.env, { DATA_DIR: DIR, NODE_ENV: 'test', APP_SECRET: 'test-only-secret-not-for-use-outside-unit-tests-123456', WHITMORE_SANDBOX: '0' });
const { app } = await import('../src/app.js');
const { db, run, one, all, now, setting, setSetting } = await import('../src/db.js');
const { sha, hashPassword } = await import('../src/security.js');
const { safetySchema } = await import('../src/safety-schema.js');
const fraud = await import('../src/fraud.js');
const { move, atomic, toAtomic } = await import('../src/ledger.js');
const money = await import('../src/money.js');
const comp = await import('../src/complaints.js');
const compliance = await import('../src/compliance.js');
const hours = await import('../src/hours.js');
const status = await import('../src/status.js');
const off = await import('../src/offsite.js');
const { authorization } = await import('../src/s3.js');
const { newCode, cleanCode, lockFile, openFile } = await import('../src/backup-file.js');
const { openTicket } = await import('../src/tickets.js');
const { wantPerson } = await import('../src/chat.js');

const PASSWORD = 'a long enough phrase', HASH = await hashPassword(PASSWORD);
const admin = (name, perms, role = 'admin') => ({ id: Number(run('INSERT INTO admins(email,name,role,perms,totp,created) VALUES(?,?,?,?,?,?)', `${name}@example.test`, name, role, JSON.stringify(perms), 'x', now()).lastInsertRowid), name });
const session = (kind, id) => { const t = randomUUID(); run('INSERT INTO sessions VALUES(?,?,?,?,?)', sha(t), kind, id, 'full', Date.now() + 6e5); return `wdc_${kind}=${t}`; };
const ago = (h) => new Date(Date.now() - h * 36e5).toISOString();
const customer = (name, days = 100) => Number(run('INSERT INTO customers(email,password,kind,name,country,currency,verified,created) VALUES(?,?,?,?,?,?,1,?)', `${name}@example.test`, HASH, 'person', name, 'US', 'USD', ago(days * 24)).lastInsertRowid);
const boss = admin('boss', [], 'super'), ann = admin('ann', ['money', 'fraud', 'tickets']), ben = admin('ben', ['money']), legal = admin('legal', ['kyc_review']);
const C = Object.fromEntries([boss, ann, ben].map((a) => [a.name, session('admin', a.id)]));
let server, base, net = 0;
const go = async (url, cookie = '', body) => { const r = await fetch(base + url, { method: body ? 'POST' : 'GET', redirect: 'manual', headers: { cookie, ...(body ? { origin: base } : {}) }, body: body && new URLSearchParams(body) }); return { status: r.status, to: r.headers.get('location'), text: await r.text() }; };
before(async () => {
  server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`;
  run("INSERT INTO feeds(key,data,fetched) VALUES('prices',?,?)", JSON.stringify({ BTC: 100000, LTC: 100 }), now());
});
after(async () => { await new Promise((r) => server.close(r)); store.close(); db.close(); fs.rmSync(DIR, { recursive: true, force: true }); });

// ---- Money put straight into the real ledger
const LTC = 'LTC:litecoin';
function arrive(c, amount, hoursAgo = 48) {
  const id = randomUUID(), n = toAtomic(LTC, amount).toString();
  atomic(() => { const j = move('deposit', id, `${id}:in`, LTC, n, [null, 'outside'], [c, 'available']); run("INSERT INTO money_deposits(id,customer_id,asset,price_usd,provider_id,status,credit,credited_atomic,journal_id,created,updated) VALUES(?,?,?,'1',?,'finished','credited',?,?,?,?)", id, c, LTC, String(++net), n, j, ago(hoursAgo), now()); });
}
function ask(c, amount, address = `L${randomUUID()}`) {
  const id = randomUUID(), n = toAtomic(LTC, amount).toString();
  atomic(() => { run('INSERT INTO money_payouts(id,customer_id,asset,atomic_amount,address,created,updated) VALUES(?,?,?,?,?,?,?)', id, c, LTC, n, address, now(), now()); move('withdrawal-hold', id, `${id}:hold`, LTC, n, [c, 'available'], [c, 'held']); });
  return id;
}
/** The compliance checks have their own tests. Here a reviewer lets the payment through, so that only fraud monitoring can hold it. */
const passed = (id) => { if (!money.payable(money.payout(id))) compliance.decideTransaction(legal.id, id, 'released', 'Looked at for a test'); return id; };
const twoStep = (c) => { run("UPDATE customers SET totp='x' WHERE id=?", c); return c; };
const rules = (id) => all('SELECT rule FROM fraud_alerts WHERE ref=? ORDER BY rule', id).map((x) => x.rule);

test('an ordinary withdrawal raises nothing and is paid as usual', () => {
  const c = customer('olive'); arrive(c, '10'); const id = passed(ask(c, '2'));
  assert.equal(fraud.withdrawalHold(id), ''); assert.deepEqual(rules(id), []);
  money.reviewWithdrawal(ann.id, id, 'approve'); money.reviewWithdrawal(ben.id, id, 'complete', 'a'.repeat(64));
  assert.equal(money.payout(id).status, 'sent');
});
test('a serious alert holds a withdrawal until a person clears it and says why', async () => {
  setSetting('alert_email', 'team@example.test');
  const c = customer('large'); arrive(c, '500'); const id = passed(ask(c, '150'));
  assert.throws(() => money.reviewWithdrawal(ann.id, id, 'approve'), /Fraud monitoring is holding/);
  assert.equal(money.payout(id).status, 'held'); assert.deepEqual(rules(id), ['large'], 'the alert stays although the approval was refused');
  const mail = one("SELECT * FROM outbox WHERE recipient='team@example.test' AND subject LIKE 'Fraud alert%'");
  assert.ok(mail); assert.ok(!mail.text.includes('large@example.test') && !mail.text.includes('15,000'));
  assert.equal((await go('/admin/fraud', C.ben)).status, 403);
  const page = await go('/admin/fraud', C.ann); assert.match(page.text, /Large withdrawal/); assert.match(page.text, /\$15,000/);
  assert.match((await go('/admin/money', C.ann)).text, /Open fraud monitoring/); assert.ok(!(await go('/admin/money', C.ben)).text.includes('Open fraud monitoring'));
  const a = one('SELECT id FROM fraud_alerts WHERE ref=?', id).id;
  assert.equal((await go(`/admin/fraud/${a}`, C.ben, { do: 'cleared', note: 'All fine here' })).status, 403);
  assert.equal((await go(`/admin/fraud/${a}`, C.ann, { do: 'cleared', note: '' })).status, 400);
  assert.equal((await go(`/admin/fraud/${a}`, C.ann, { do: 'cleared', note: 'Phoned them, it is theirs' })).status, 303);
  assert.equal((await go(`/admin/fraud/${a}`, C.ann, { do: 'confirmed', note: 'Second thoughts' })).status, 400, 'decided once');
  fraud.scan(); assert.deepEqual(rules(id), ['large']);
  money.reviewWithdrawal(ann.id, id, 'approve'); assert.equal(money.payout(id).status, 'approved');
});
test('confirmed fraud blocks the account, stops the payment, and marks the next one who uses the same address', () => {
  const c = customer('mallory'), d = customer('friend'), at = 'LSharedAddress'; arrive(c, '10'); arrive(d, '10');
  const first = ask(c, '1', at); assert.equal(fraud.withdrawalHold(first), '');
  const second = ask(d, '1', at); assert.match(fraud.withdrawalHold(second), /holding/); assert.deepEqual(rules(second), ['shared_address']);
  run("INSERT INTO sessions VALUES('s1','customer',?,'full',?)", d, Date.now() + 1e6);
  assert.equal(fraud.decide(ann, one('SELECT id FROM fraud_alerts WHERE ref=?', second).id, 'confirmed', 'Same person twice', true), '');
  assert.equal(one('SELECT disabled FROM customers WHERE id=?', d).disabled, 1); assert.ok(!one("SELECT 1 FROM sessions WHERE id='s1'"));
  assert.match(fraud.withdrawalHold(second), /Reject it/);
  assert.match(fraud.withdrawalHold(first), /holding/); assert.deepEqual(rules(first), ['known_fraud', 'shared_address']);
  money.reviewWithdrawal(ann.id, second, 'reject', 'Account closed'); assert.equal(money.payout(second).status, 'rejected');
});
test('account changes and guessed passwords are noticed, from real logins', async () => {
  const c = customer('taken'), mail = 'taken@example.test'; arrive(c, '10');
  run('INSERT INTO account_events(customer_id,kind,net,created) VALUES(?,?,?,?)', c, 'login', fraud.netCode('203.0.113.9'), ago(500));
  for (let i = 0; i < 5; i++) assert.equal((await go('/login', '', { email: mail, password: 'wrong wrong wrong' })).status, 401);
  assert.equal((await go('/login', '', { email: mail, password: PASSWORD })).to, '/account');
  const id = ask(c, '1'); assert.match(fraud.withdrawalHold(id), /holding/); assert.deepEqual(rules(id), ['guessed_login']);
  assert.ok(!JSON.stringify(all('SELECT * FROM account_events')).includes('127.0.0.1'), 'no network address is stored');
  const b = customer('reset'); arrive(b, '10'); await go(`/admin/customers/${b}`, C.boss, { do: 'no2fa' });
  const out = ask(b, '1'); fraud.withdrawalHold(out); assert.deepEqual(rules(out), ['after_change']);
  assert.match((await go(`/admin/customers/${b}`, C.boss)).text, /Team removed two-step login/);
});
test('two lesser alerts together hold a withdrawal, one does not, and tiny tests are left alone', () => {
  const c = customer('fresh', 1); arrive(c, '10', 1);
  assert.equal(fraud.withdrawalHold(ask(c, '0.01')), '', 'about one dollar');
  const id = ask(c, '9'); assert.match(fraud.withdrawalHold(id), /holding/); assert.deepEqual(rules(id), ['in_and_out', 'new_account']);
  const o = customer('newer', 1); arrive(o, '100', 1); const one_ = ask(o, '1'); assert.equal(fraud.withdrawalHold(one_), ''); assert.deepEqual(rules(one_), ['new_account']);
  const p = customer('often'); arrive(p, '100'); let last; for (let i = 0; i < 4; i++) last = ask(p, '0.1'); fraud.withdrawalHold(last); assert.deepEqual(rules(last), ['many_out']);
});
test('patterns across accounts, limits that can be changed, and old login records', async () => {
  for (const n of ['a1', 'a2', 'a3']) run("INSERT INTO account_events(customer_id,kind,net,created) VALUES(?,'register','same',?)", customer(n, 0), now());
  for (let i = 0; i < 20; i++) run("INSERT INTO account_events(customer_id,kind,net,created) VALUES(NULL,'fail','bot',?)", now());
  const m = customer('many'); for (let i = 0; i < 5; i++) arrive(m, '0.1');
  fraud.scan(); fraud.scan();
  for (const r of ['many_accounts', 'guessing', 'many_in']) assert.equal(one('SELECT count(*) n FROM fraud_alerts WHERE rule=?', r).n, 1, r);
  assert.equal(fraud.netCode('2001:db8:1:2:3::4'), fraud.netCode('2001:0db8:1:2:ffff::9')); assert.notEqual(fraud.netCode('2001:db8:1:2::1'), fraud.netCode('2001:db8:1:3::1')); assert.equal(fraud.netCode('::ffff:10.0.0.1'), fraud.netCode('10.0.0.1')); assert.notEqual(fraud.netCode('10.0.0.1'), fraud.netCode('10.0.0.2'));
  const good = { fraud_large_usd: '5000', fraud_per_day: '3', fraud_small_usd: '50', fraud_new_days: '7', fraud_quiet_hours: '24' };
  assert.equal((await go('/admin/fraud/rules', C.ann, good)).status, 403); assert.equal((await go('/admin/fraud/rules', C.boss, { ...good, fraud_large_usd: '-1' })).status, 400);
  assert.equal((await go('/admin/fraud/rules', C.boss, good)).status, 303); assert.equal(setting('fraud_large_usd'), '5000');
  run("INSERT INTO account_events(customer_id,kind,created) VALUES(1,'login',?)", ago(91 * 24)); const n = one('SELECT count(*) n FROM account_events').n; fraud.forgetEvents(); assert.equal(one('SELECT count(*) n FROM account_events').n, n - 1);
});

test('support hours: time zones, clock changes, holidays and plain sentences', async () => {
  // A new database starts with the opening hours.
  assert.deepEqual(hours.week(), [['Monday to Saturday', 'Open 24 hours'], ['Sunday', 'Closed']]);
  assert.equal(hours.nowText(new Date('2026-12-23T09:00:00Z')), 'Our team is available now.');
  assert.equal(hours.nowText(new Date('2026-12-27T18:00:00Z')), 'Our team is away now and is back tomorrow at 00:00 (Chicago time).');
  assert.match((await go('/contact')).text, /Monday to Saturday<\/dt><dd>Open 24 hours<\/dd><\/div><div><dt>Sunday<\/dt><dd>Closed/);
  assert.equal((await go('/admin/hours', C.boss, { do: 'clear' })).status, 303);
  safetySchema(db); assert.equal(setting('support_hours'), '', 'a later start does not bring removed hours back');
  assert.equal(hours.nowText(), ''); assert.ok(!(await go('/contact')).text.includes('When we answer'), 'nothing is shown before hours are set');
  const f = { tz: 'Europe/London', closed: '2026-12-28' }; for (const d of [1, 2, 3, 4, 5]) Object.assign(f, { [`on${d}`]: '1', [`from${d}`]: '09:00', [`to${d}`]: '17:00' });
  assert.equal((await go('/admin/hours', C.ann, f)).status, 403);
  assert.match((await go('/admin/hours', C.boss, { ...f, to1: '08:00' })).text, /later than/); assert.equal((await go('/admin/hours', C.boss, { ...f, closed: '2026-02-30' })).status, 400);
  assert.equal((await go('/admin/hours', C.boss, f)).status, 303);
  assert.equal(hours.nowText(new Date('2026-07-01T08:30:00Z')), 'Our team is available now, until 17:00 (London time).', 'summer time');
  assert.equal(hours.nowText(new Date('2026-12-01T08:30:00Z')), 'Our team is away now and is back today at 09:00 (London time).', 'winter time');
  assert.equal(hours.nowText(new Date('2026-12-26T12:00:00Z')), 'Our team is away now and is back on Tuesday 29 December at 09:00 (London time).', 'skips the weekend and the holiday');
  assert.equal(hours.moment('2026-07-01', '09:00', 'Europe/London').toISOString(), '2026-07-01T08:00:00.000Z');
  assert.deepEqual(hours.week(), [['Monday to Friday', '09:00 to 17:00'], ['Saturday to Sunday', 'Closed']]);
  assert.match((await go('/contact')).text, /When we answer[\s\S]*Monday to Friday/);
  assert.equal(hours.workdaysAfter('2026-12-24T10:00:00Z', 2), '2026-12-29T23:59:59.000Z', 'Friday 25 and Tuesday 29');
});
test('support around the clock reads as 24 hours, not as a time range', async () => {
  const keep = setting('support_hours'), at = new Date('2026-12-26T12:00:00Z');
  assert.equal((await go('/admin/hours', C.boss, { tz: 'America/New_York', always: '1', closed: '' })).status, 303);
  assert.ok(hours.always()); assert.deepEqual(hours.week(), [['Every day', 'Open 24 hours']]);
  for (let h = 0; h < 48; h++) assert.equal(hours.nowText(new Date(+at + h * 36e5)), 'Our team is available now, 24 hours a day.');
  const page = (await go('/contact')).text; assert.match(page, /Every day<\/dt><dd>Open 24 hours/); assert.ok(!page.includes('New York time'));
  assert.match((await go('/es/contact')).text, /Todos los días<\/dt><dd>Abierto las 24 horas/);
  assert.match((await go('/admin/hours', C.boss)).text, /name="always" value="1" checked/);
  assert.equal((await go('/admin/hours', C.boss, { tz: 'UTC', always: '1', closed: '2026-12-28' })).status, 303);
  assert.equal(hours.nowText(at), 'Our team is available now.'); assert.equal(hours.nowText(new Date('2026-12-28T12:00:00Z')), 'Our team is away now and is back tomorrow at 00:00 (UTC).');
  assert.equal((await go('/admin/hours', C.boss, { tz: 'UTC', on6: '1', from6: '09:00', to6: '00:00' })).status, 303, 'until midnight');
  assert.equal(hours.state(at).until.toISOString(), '2026-12-27T00:00:00.000Z'); assert.equal(hours.nowText(new Date('2026-12-27T00:00:00Z')).slice(0, 21), 'Our team is away now ');
  setSetting('support_hours', keep);
});
test('the chat says when the team is back', () => {
  const id = Number(run("INSERT INTO tickets(id,subject,category,channel,status,email,name,created,updated) VALUES(9001,'x','support','chat','open','','Visitor',?,?)", now(), now()).lastInsertRowid);
  const said = () => one("SELECT body FROM messages WHERE ticket_id=? AND author='event' ORDER BY id DESC", id).body, keep = setting('support_hours');
  setSetting('support_hours', JSON.stringify({ tz: 'UTC', days: { [(new Date().getUTCDay() + 3) % 7]: ['09:00', '17:00'] }, closed: [] })); wantPerson(id); assert.match(said(), /away now and is back on .* A person will answer then\./);
  run('UPDATE tickets SET wants=0 WHERE id=?', id); setSetting('support_hours', ''); wantPerson(id); assert.match(said(), /^A person will join here as soon as they can\./); setSetting('support_hours', keep);
});

test('a complaint goes from a named person to a final answer, with deadlines and a record', async () => {
  const id = openTicket({ subject: 'Slow answer', category: 'complaint', channel: 'web', email: 'cross@example.test', name: 'Cross Person', body: 'Two weeks!' }), at = `/admin/complaints/${id}`;
  assert.equal((await go('/admin/complaints', C.ben)).status, 403); assert.match((await go('/admin/complaints', C.ann)).text, /Slow answer/);
  const sent = () => all("SELECT * FROM outbox WHERE recipient='cross@example.test'").length, before_ = sent();
  assert.equal((await go(at, C.ann, { do: 'final', outcome: 'upheld', cause: 'service', text: 'x' })).status, 400, 'not before someone is named');
  assert.match((await go(at, C.ann)).text, /Say who is handling it/);
  assert.equal((await go(at, C.ann, { do: 'ack', handler: ann.id, text: 'We are on it.' })).status, 303); assert.equal(sent(), before_ + 1);
  assert.equal(one('SELECT assigned FROM tickets WHERE id=?', id).assigned, ann.id); assert.equal((await go(at, C.ann, { do: 'ack', handler: ann.id, text: 'again' })).status, 400);
  assert.equal((await go(at, C.ann, { do: 'hold', told: '1' })).status, 303); assert.equal(sent(), before_ + 1, 'told another way, so nothing is sent');
  assert.equal((await go(at, C.ann, { do: 'final', text: 'Sorry.' })).status, 400, 'an outcome is needed');
  assert.equal((await go(at, C.ann, { do: 'final', text: 'Sorry.', outcome: 'upheld', cause: 'service', lesson: '=Answer faster' })).status, 303); assert.equal(sent(), before_ + 2);
  assert.equal(comp.complaint(id).next, null); const file = (await go('/admin/complaints/export', C.ann)).text; assert.match(file, /We agreed/); assert.match(file, /"'=Answer faster"/);
});
test('the team is warned once before a complaint is late and once after, and a deleted ticket leaves no record', () => {
  const id = openTicket({ subject: 'Old one', category: 'complaint', channel: 'web', email: 'old@example.test', name: 'Old', body: 'Hm' }); comp.sync();
  const n = () => one("SELECT count(*) n FROM outbox WHERE recipient='team@example.test' AND subject LIKE ?", `%WDC-${id}%`).n, base_ = n();
  comp.warnDue(); run('UPDATE complaints SET ack_due=? WHERE ticket_id=?', new Date(Date.now() + 36e5).toISOString(), id); comp.warnDue(); comp.warnDue(); assert.equal(n(), base_ + 1);
  run('UPDATE complaints SET ack_due=? WHERE ticket_id=?', ago(1), id); comp.warnDue(); comp.warnDue(); assert.equal(n(), base_ + 2); assert.ok(comp.complaint(id).late);
  run('DELETE FROM messages WHERE ticket_id=?', id); run('DELETE FROM tickets WHERE id=?', id); comp.sync(); assert.ok(!one('SELECT 1 FROM complaints WHERE ticket_id=?', id));
});

test('bank withdrawals are compared by the real account, not by the label', () => {
  const cash = (c, bank) => { const id = randomUUID(); atomic(() => { move('deposit', id, `${id}:in`, 'USD:cash', '20000', [null, 'outside'], [c, 'available']); }); money.requestWithdrawal(c, 'USD:cash', '100', '', id, { bank: { holder: 'A Person', bank: 'First Bank', country: 'United States', address: '1 Main Street', ...bank } }); return id; };
  const [a, b, d, e, f] = ['bank-a', 'bank-b', 'bank-d', 'bank-e', 'bank-f'].map((n) => twoStep(customer(n)));
  const first = cash(a, { account: '111113000', code: '021000021' }), label = cash(b, { account: '222223000', code: '021000021' });
  assert.equal(money.payout(first).address, money.payout(label).address, 'the label is the same');
  assert.equal(fraud.withdrawalHold(label), ''); assert.deepEqual(rules(label), []);
  const other = cash(d, { account: '111113000', code: '999999999' }); assert.equal(fraud.withdrawalHold(other), '', 'the same number at another bank');
  const shared = cash(e, { account: '1111-13000', code: '021 000 021', bank: '1st Bank' }); assert.throws(() => money.reviewWithdrawal(ann.id, shared, 'approve'), /Fraud monitoring is holding/); assert.deepEqual(rules(shared), ['shared_address']);
  cash(f, { account: 'DE89370400440532013000', swift: 'COBADEFF' }); const iban = cash(a, { account: 'DE89 3704 0044 0532 0130 00', code: '37040044' }); fraud.withdrawalHold(iban); assert.ok(rules(iban).includes('shared_address'));
});
test('money that is converted on its way out is still noticed', () => {
  const quick = (name, converts) => { const c = twoStep(customer(name)), id = randomUUID(); arrive(c, '10', 2); atomic(() => { move('deposit', id, `${id}:in`, 'USD:cash', '95000', [null, 'outside'], [c, 'available']); }); if (converts) run('INSERT INTO money_conversions VALUES(?,?,?,?,?,?,?,?)', randomUUID(), c, LTC, 'USD:cash', '1000000000', '95000', '0', now());
    money.requestWithdrawal(c, 'USD:cash', '900', '', id, { bank: { holder: name, bank: 'B', country: 'US', address: 'x', account: `7${c}00001`, code: '1' } }); fraud.withdrawalHold(id); return rules(id); };
  assert.deepEqual(quick('conv-a', true), ['in_and_out']); assert.deepEqual(quick('conv-b', false), []);
});
test('investments and loans join the status page when they open', async () => {
  assert.ok(status.closed().includes('Loans')); assert.ok(status.closed().includes('Fixed-term plan'));
  setSetting('loans_on', '1'); assert.ok(!status.closed().includes('Loans')); assert.equal(status.parts().find((p) => p[0] === 'loans')[2], true);
  run("INSERT INTO health(key,error,error_at) VALUES('loans','No fresh prices',?) ON CONFLICT(key) DO UPDATE SET error=excluded.error", now());
  assert.equal(status.parts().find((p) => p[0] === 'loans')[2], false); assert.match((await go('/status')).text, /Loans[\s\S]*Not available right now/);
  run("DELETE FROM health WHERE key='loans'"); setSetting('loans_on', '0'); assert.ok(status.closed().includes('Loans'));
});
test('the status page measures itself, counts gaps, and never rounds up to 100%', async () => {
  assert.match((await go('/status')).text, /Everything that is open is working|Not everything/);
  const S = 5 * 60e3, end = Math.floor(Date.parse('2026-06-10T12:00:00Z') / S);
  setSetting('status_since', end - 288); setSetting('status_slot', end - 289);
  for (let i = 288; i > 0; i--) if (i > 12 || i <= 0) { status.tick((end - i) * S); status.tick((end - i) * S + 1000); }
  const r = status.record('website', end * S); assert.equal(r.measured, 2); assert.equal(r.share, 276 / 288, 'an hour with no measurements counts as down');
  assert.equal(r.days.at(-1).day, '2026-06-10'); assert.equal(r.days[0].share, null);
  run("DELETE FROM status_days"); setSetting('status_since', ''); setSetting('status_slot', '');
  run("INSERT INTO status_days VALUES('website',?,99999,1)", now().slice(0, 10)); status.tick();
  const page = (await go('/status')).text; assert.match(page, /99\.99% over 1 day/); assert.match(page, /Loans<\/dt><dd><span class="state off">Not open yet/); assert.match(page, /Deposits and withdrawals<\/dt><dd><span class="state off">Not open yet/);
});
test('the team can report a problem and planned work, and customers see it until it is over', async () => {
  const f = { title: 'Chat is slow <b>', body: 'Answers take longer today.', parts: 'chat', impact: 'minor', planned: '0' };
  assert.equal((await go('/admin/status', C.ann, f)).status, 403); assert.equal((await go('/admin/status', C.boss, { ...f, body: 'Your money is fully insured.' })).status, 400); assert.equal((await go('/admin/status', C.boss, { ...f, parts: 'nothing' })).status, 400);
  assert.equal((await go('/admin/status', C.boss, f)).status, 303);
  let page = (await go('/status')).text; assert.match(page, /Happening now[\s\S]*Chat is slow &lt;b&gt;/); assert.match(page, /Partly working/);
  const j = JSON.parse((await go('/status.json')).text); assert.equal(j.ok, false); assert.equal(j.parts.chat.ok, false);
  const id = one('SELECT id FROM incidents').id; assert.equal((await go(`/admin/status/${id}`, C.boss, { state: 'resolved', body: 'It is quick again.' })).status, 303);
  page = (await go('/status')).text; assert.ok(!page.includes('Happening now')); assert.match(page, /Past problems[\s\S]*It is quick again/);
  const t = (h) => new Date(Date.now() + h * 36e5).toISOString().slice(0, 16);
  assert.equal((await go('/admin/status', C.boss, { ...f, planned: '1', starts: t(5), ends: t(2) })).status, 400);
  assert.equal((await go('/admin/status', C.boss, { ...f, title: 'Server move', planned: '1', starts: t(2), ends: t(5) })).status, 303);
  page = (await go('/status')).text; assert.match(page, /Planned work<\/h2>[\s\S]*Server move/); assert.ok(!page.includes('Happening now'));
  run('UPDATE incidents SET starts=? WHERE title=?', ago(1), 'Server move'); assert.match((await go('/status')).text, /Happening now[\s\S]*Server move/);
});

// ---- A stand-in for the storage company. It checks what a real one checks: the length, the hash and the signature.
const files = new Map(), KEYS = { id: 'test-key-id', secret: 'test-secret-key' }; let refuse = false;
const store = http.createServer((req, res) => {
  const got = []; req.on('data', (d) => got.push(d)); req.on('end', () => {
    const body = Buffer.concat(got), u = new URL(req.url, 'http://x'), h = req.headers, no = (c, code) => { res.statusCode = c; res.end(`<Error><Code>${code}</Code></Error>`); };
    const want = authorization({ method: req.method, path: u.pathname, query: Object.fromEntries(u.searchParams), headers: { host: h.host, 'x-amz-content-sha256': h['x-amz-content-sha256'], 'x-amz-date': h['x-amz-date'] }, region: 'auto', ...KEYS });
    if (refuse) return no(500, 'InternalError'); if (h.authorization !== want) return no(403, 'SignatureDoesNotMatch');
    if (createHash('sha256').update(body).digest('hex') !== h['x-amz-content-sha256']) return no(400, 'XAmzContentSHA256Mismatch');
    const key = decodeURIComponent(u.pathname.split('/').slice(2).join('/'));
    if (req.method === 'PUT') { if (Number(h['content-length']) !== body.length) return no(411, 'MissingContentLength'); files.set(key, body); return res.end(); }
    if (req.method === 'DELETE') { files.delete(key); res.statusCode = 204; return res.end(); }
    if (key) return files.has(key) ? res.end(files.get(key)) : no(404, 'NoSuchKey');
    // Two to a page, so that reading further pages is tested too.
    const names = [...files.keys()].filter((k) => k.startsWith(u.searchParams.get('prefix'))).sort(), from = Number(u.searchParams.get('continuation-token') || 0), more = names.length > from + 2;
    return res.end(`<ListBucketResult><IsTruncated>${more}</IsTruncated>${more ? `<NextContinuationToken>${from + 2}</NextContinuationToken>` : ''}${names.slice(from, from + 2).map((k) => `<Contents><Key>${k}</Key><Size>${files.get(k).length}</Size></Contents>`).join('')}</ListBucketResult>`);
  });
});
await new Promise((r) => store.listen(0, '127.0.0.1', r));
const place = () => ({ endpoint: `http://127.0.0.1:${store.address().port}`, region: '', bucket: 'whitmore-test', ...KEYS });

test('the request signature matches the example Amazon publishes', () => {
  const headers = { host: 'examplebucket.s3.amazonaws.com', range: 'bytes=0-9', 'x-amz-content-sha256': 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', 'x-amz-date': '20130524T000000Z' };
  assert.match(authorization({ method: 'GET', path: '/test.txt', headers, region: 'us-east-1', id: 'AKIAIOSFODNN7EXAMPLE', secret: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' }), /Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41$/);
});
test('a locked backup opens only with its code, and a changed one never opens', async () => {
  const f = (n) => path.join(DIR, n), code = newCode(); fs.writeFileSync(f('in'), 'private '.repeat(5000));
  await lockFile(f('in'), f('box'), code); assert.ok(!fs.readFileSync(f('box')).includes('private'));
  await openFile(f('box'), f('out'), cleanCode(` ${code.toLowerCase().replaceAll('-', ' ')} `)); assert.equal(fs.readFileSync(f('out'), 'utf8'), 'private '.repeat(5000)); fs.rmSync(f('out'));
  await assert.rejects(openFile(f('box'), f('out'), newCode()), /does not open/);
  const b = fs.readFileSync(f('box')); b[60] ^= 1; fs.writeFileSync(f('box'), b); await assert.rejects(openFile(f('box'), f('out'), code), /damaged or was changed/); assert.ok(!fs.existsSync(f('out')));
});
test('off-site backups: connect, save the code, copy, test a restore, and restore on an empty server', async () => {
  assert.equal((await go('/admin/backups', C.ann)).status, 403);
  let r = await go('/admin/backups/storage', C.boss, { ...place(), secret: 'wrong-secret-key' }); assert.equal(r.status, 400); assert.match(r.text, /secret key is not right/); assert.equal(setting('offsite_bucket'), '');
  assert.equal((await go('/admin/backups/storage', C.boss, place())).status, 303); assert.equal(files.size, 0, 'the test file is removed');
  const code = setting('offsite_code'); r = await go('/admin/backups', C.boss); assert.ok(r.text.includes(code)); assert.ok(!r.text.includes(KEYS.secret));
  assert.ok(!off.offsiteOn()); await off.offsiteDue(); assert.equal(files.size, 0, 'nothing is sent before the code is saved');
  assert.equal((await go('/admin/backups/code', C.boss, { code: newCode() })).status, 400); assert.equal((await go('/admin/backups/code', C.boss, { code })).status, 303);
  assert.ok(!(await go('/admin/backups', C.boss)).text.includes(code), 'not shown again'); assert.ok(!JSON.stringify(all('SELECT * FROM settings')).includes(code)); assert.ok(!JSON.stringify(all('SELECT * FROM audit')).includes(code));

  await off.offsiteDue(); assert.equal(files.size, 1); assert.equal(off.last('copy').status, 'ok');
  await off.offsiteDue(); assert.equal(off.last('test')?.status, 'ok', off.runs()[0].detail); await off.offsiteDue(); assert.equal(off.runs().length, 2, 'nothing more is due');
  const [name, box] = [...files][0]; assert.ok(!box.includes('SQLite format 3') && !box.includes('example.test'));

  // The restore script, as on a new server: no settings and no app secret.
  const out = path.join(DIR, 'restored.db'), p = place(), kid = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', new URL('../scripts/offsite-restore.js', import.meta.url).pathname, out], { env: { PATH: process.env.PATH }, cwd: os.tmpdir() });
  let said = ''; kid.stdout.on('data', (d) => { said += d; }); kid.stderr.on('data', (d) => { said += d; }); kid.stdin.end([p.endpoint, '', p.bucket, p.id, p.secret, '', code, ''].join('\n'));
  assert.equal(await new Promise((f) => kid.on('close', f)), 0, said); assert.match(said, /is whole/);
  const back = new DatabaseSync(out, { readOnly: true }); assert.deepEqual(back.prepare('SELECT * FROM money_entries ORDER BY journal_id,account_id').all(), all('SELECT * FROM money_entries ORDER BY journal_id,account_id'));
  assert.equal(back.prepare('SELECT count(*) n FROM customers').get().n, one('SELECT count(*) n FROM customers').n); back.close();

  // A copy that rots at the storage company is noticed.
  box[box.length - 40] ^= 1; const bad = await off.testNow(); assert.equal(bad.status, 'failed'); assert.match(bad.detail, /damaged or was changed/);
  refuse = true; assert.equal((await off.copyNow()).status, 'failed'); refuse = false;
  assert.equal(one("SELECT count(*) n FROM outbox WHERE recipient='team@example.test' AND subject='The off-site backup failed'").n, 1);
  assert.match((await go('/admin/health', C.boss)).text, /Off-site backup[\s\S]*Needs attention/); assert.ok(!fs.existsSync(path.join(DIR, 'offsite-work')), 'no readable copy is left behind');
  assert.equal((await go('/admin/backups', C.boss, { do: 'newcode' })).status, 303); assert.ok(!off.offsiteOn(), 'paused until the new code is saved'); assert.notEqual(setting('offsite_code'), code); assert.ok(name);
});
test('old copies are thinned to 30 and one for each month', () => {
  const day = (i) => `whitmore/${new Date(Date.parse('2026-12-26T03:00:00Z') - i * 864e5).toISOString().replace(/[:.]/g, '-')}.wdc`, keys = Array.from({ length: 500 }, (_, i) => day(i)), gone = new Set(off.toDelete([...keys, 'whitmore/other.txt'], new Date('2026-12-26T04:00:00Z'))), kept = keys.filter((k) => !gone.has(k));
  assert.ok(!gone.has('whitmore/other.txt')); assert.ok(keys.slice(0, 30).every((k) => kept.includes(k))); assert.equal(kept.length, 30 + 11); assert.ok(kept.some((k) => k.startsWith('whitmore/2025-12-31')));
});
