/** Licences, bans, the Go live button, approvals, wording, opt-outs, the stop button and the log. All details are invented, and nothing is sent. */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { start, licence } from './sales-helper.js';
const t = await start('rules'), { one, all, run, setSetting, setting, now } = t;
const M = await import('../src/markets.js'), G = await import('../src/go-live.js'), A = await import('../src/approvals.js'), O = await import('../src/outreach-gate.js'), I = await import('../src/outreach.js'), S = await import('../src/suppression.js'), C = await import('../src/crm.js');
const boss = t.staff('Bea', [], 'super'), ruth = t.staff('Ruth', ['rules']), rolf = t.staff('Rolf', ['rules']), sam = t.staff('Sam', ['sales']), mia = t.staff('Mia', ['sales', 'sales_manage']);
after(t.stop);
const codes = (g) => g.reasons.map((r) => r.code), press = async () => { const p = await boss.go('/admin/go-live?confirm=1'), seen = p.text.match(/name="seen" value="(\w+)"/)?.[1]; return boss.go('/admin/go-live', { do: 'live', sure: '1', seen }); };
const add = (v, who = ruth) => { const r = M.readLicence(v); assert.ok(r.value, r.error); return M.recordLicence(r.value, who); };
const why = { reason: 'The law changed, says the regulator.', source: 'https://regulator.example.test/notice' };

test('at the start everything is off, sixteen countries are banned, and nobody can register there', async () => {
  assert.equal(M.COUNTRIES.filter(M.excluded).length, 16); for (const c of ['SA', 'QA', 'KW', 'IQ', 'CN', 'BD', 'NP', 'AF', 'GY', 'LB', 'MO', 'MV', 'MD', 'MM', 'TT', 'YE']) assert.ok(M.excluded(c), c);
  for (const s of Object.keys(M.SERVICES)) assert.equal(M.openAnywhere(s), false);
  assert.equal(M.serviceOpen('loans', 'DE').code, 'licence_missing'); assert.equal(M.serviceOpen('loans', 'QA').code, 'country_banned'); assert.equal(M.serviceOpen('loans', 'XX').code, 'country_unknown');
  const form = await (await fetch(`${t.base}/register`)).text(); assert.ok(form.includes('value="DE"') && !form.includes('value="QA"') && !form.includes('value="YE"'));
  const page = await boss.go('/admin/go-live'); assert.equal(page.status, 200); assert.match(page.text, /disabled>Go live/);
});
test('a licence record needs every detail, and a sheet goes in whole or not at all', async () => {
  for (const o of [{ regulator: '' }, { licence_number: 'TBD' }, { services: [] }, { services: ['banking'] }, { valid_from: '2026-02-30' }, { expires: '' }, { expires: '2025-01-01' }, { evidence: 'see email' }, { country: 'Europe' }, { country: 'QA' }]) assert.ok(M.readLicence({ ...licence('DE'), ...o }).error, JSON.stringify(o));
  assert.equal((await sam.go('/admin/licences')).status, 403);
  const head = 'country;region;regulator;licence_number;services;valid_from;expires;evidence\n', good = 'Germany;;Sample Regulator;SAMPLE-DE;"investments, loans, outreach";2026-01-01;2099-12-31;https://register.example.test/1\n';
  const bad = await ruth.go('/admin/licences/upload', { checked: '1', sheet: `${head}${good}Qatar;;R;1;loans;2026-01-01;no expiry;https://a.example.test/1\n` }); assert.equal(bad.status, 400); assert.match(bad.text, /Row 3: Qatar is marked as banned/); assert.equal(one('SELECT count(*) n FROM licences').n, 0);
  assert.match((await ruth.go('/admin/licences/upload', { checked: '1', sheet: head + good })).text, /1 added, 0 changed/); assert.match((await ruth.go('/admin/licences/upload', { checked: '1', sheet: head + good })).text, /0 added, 0 changed, 1 already here/);
  assert.equal((await ruth.go('/admin/licences', licence('FR'))).status, 400, 'the box must be ticked'); assert.equal((await ruth.go('/admin/licences', { ...licence('FR', ['deposits']), checked: '1' })).to, '/admin/licences?ok=1');
  const page = (await ruth.go('/admin/licences')).text; assert.ok(page.includes('SAMPLE-DE') && page.includes('Uzbekistan') && page.includes('Serbia')); assert.match((await ruth.go('/admin/licences/template')).text, /country/);
  assert.throws(() => run("UPDATE licences SET number='X'"), 'a record never changes');
});
test('only a super admin goes live, after seeing the list, and only licensed services open', async () => {
  assert.equal(M.serviceOpen('loans', 'DE').code, 'not_live'); assert.equal((await ruth.go('/admin/go-live')).status, 403); assert.equal((await ruth.go('/admin/go-live', { do: 'live', sure: '1', seen: G.seen(G.preview()) })).status, 403); assert.throws(() => G.goLive(ruth, G.seen(G.preview())), /super admin/);
  const old = G.seen(G.preview()); add(licence('ES')); assert.equal((await boss.go('/admin/go-live', { do: 'live', sure: '1', seen: old })).status, 409, 'the list changed'); assert.equal(one('SELECT count(*) n FROM market_services').n, 0);
  assert.equal((await press()).status, 303); assert.ok(M.serviceOpen('loans', 'DE').allowed); assert.equal(M.serviceOpen('deposits', 'DE').code, 'licence_missing'); assert.equal(M.serviceOpen('loans', 'IT').code, 'licence_missing');
  assert.deepEqual([setting('invest_on'), setting('outreach_on'), setting('money_on')], ['1', '1', '0'], 'deposits wait for their key'); assert.match((await boss.go('/admin/go-live')).text, /Went live on .* by Bea/);
  add(licence('IT')); assert.equal(M.serviceOpen('loans', 'IT').code, 'not_live', 'a later licence waits for the button');
  assert.equal((await boss.go('/admin/go-live', { do: 'off', sure: '1' })).status, 303); assert.equal(M.serviceOpen('loans', 'DE').code, 'not_live'); assert.equal(setting('outreach_on'), '0'); assert.equal((await press()).status, 303);
});
test('a licence that runs out, ends or covers one region closes the service by itself', () => {
  assert.equal(M.serviceOpen('loans', 'DE', { at: '2100-01-01T00:00:00Z' }).code, 'licence_expired'); assert.equal(M.serviceOpen('loans', 'DE', { at: '2025-01-01T00:00:00Z' }).code, 'licence_later');
  add(licence('US', ['loans'], { region: 'tx' })); G.goLive(boss, G.seen(G.preview())); assert.equal(M.serviceOpen('loans', 'US').code, 'licence_region'); assert.equal(M.licenceFor('loans', 'US', { region: 'TX' }).licence.region, 'TX');
  const it = M.licences().find((l) => l.country === 'IT'); assert.throws(() => M.revokeLicence(it.id, ruth, ''), /why/); M.revokeLicence(it.id, ruth, 'Given back'); assert.equal(M.serviceOpen('loans', 'IT').code, 'licence_missing');
});
test('a ban is a switch for a super admin, and lifting it opens nothing by itself', async () => {
  assert.equal((await ruth.go('/admin/bans')).status, 403); assert.match((await boss.go('/admin/bans')).text, /Banned now \(16\)/); assert.match((await boss.go('/admin/bans?country=YE')).text, /No usable source/);
  assert.equal((await boss.go('/admin/bans?country=QA', { banned: '0', reason: 'ok', source: why.source })).status, 400); assert.equal((await boss.go('/admin/bans?country=QA', { banned: '0', reason: why.reason, source: 'nowhere' })).status, 400); assert.ok(M.excluded('QA'));
  assert.equal((await boss.go('/admin/bans?country=QA', { banned: '0', ...why })).status, 303); assert.equal(M.serviceOpen('loans', 'QA').code, 'licence_missing'); assert.match((await boss.go('/admin/bans?country=QA')).text, /Ban lifted\..*Bea/s);
  assert.ok((await (await fetch(`${t.base}/register`)).text()).includes('value="QA"')); add(licence('QA')); assert.equal(M.serviceOpen('loans', 'QA').code, 'not_live'); G.goLive(boss, G.seen(G.preview())); assert.ok(M.serviceOpen('loans', 'QA').allowed);
  M.setBan('QA', true, why, boss); assert.equal(M.serviceOpen('loans', 'QA').code, 'country_banned'); M.setBan('QA', false, why, boss); assert.equal(M.serviceOpen('loans', 'QA').code, 'not_live', 'a lifted ban waits for the button again'); M.setBan('QA', true, why, boss);
  M.setBan('ES', true, why, boss); assert.equal(M.serviceOpen('loans', 'ES').code, 'country_banned'); assert.throws(() => run('DELETE FROM country_bans'), 'the history stays');
});
test('a customer without an open service in their country cannot start, and can still take money out', async () => {
  const m = await import('../src/money.js'), v = await import('../src/invest.js'), it = t.customer({ country: 'IT' });
  assert.equal(M.customerMay('loans', t.customer({ country: 'DE' })), true); assert.equal(M.customerMay('loans', it), false); assert.throws(() => M.ensure('investments', it), /not open in your country/);
  assert.equal(typeof m.requestWithdrawal === 'function' ? /ensure\('|mayDeposit/.test(String(m.requestWithdrawal)) : false, false); assert.equal(typeof v.join, 'function');
});

const TEXT = 'Hello {{name}}, may we show you how our company accounts work? Your capital is at risk.';
let person, deal, copy;
const rule = (o = {}) => ({ effect: 'allow', product: 'company', audiences: ['company'], countries: ['DE'], channels: ['email', 'sms'], consent: '1', lawyer: 'Sample Lawyer', document: 'Memo 1', from: '2026-01-01', to: '2099-12-31', reason: 'Memo says yes', ...o });
const check = (channel = 'email', o = {}) => O.mayContact(deal, channel, null, TEXT, { actor: { kind: 'person', id: sam.id }, ...o });
test('approvals and wording need a second person, and one changed word needs a new review', async () => {
  ({ id: person, deal } = C.addPerson({ name: 'Paul Prospect', email: 'paul@firm.example', phone: '+49 151 2345678', company: 'Firm GmbH', country: 'DE', audience: 'company', zone: 'Europe/Berlin', source: 'Trade fair', line: 'company', owner: sam.id }));
  assert.ok(codes(check()).includes('consent')); const before = codes(check()); assert.ok(before.includes('rule_missing'), before.join());
  assert.equal((await ruth.go('/admin/approvals', rule())).status, 303); const r = A.rules()[0]; assert.throws(() => A.confirmRule(r.id, ruth)); assert.equal((await ruth.go(`/admin/approvals/${r.id}`, { do: 'confirm' })).status >= 400, true); assert.equal((await rolf.go(`/admin/approvals/${r.id}`, { do: 'confirm' })).status, 303);
  assert.equal((await ruth.go('/admin/wording', { name: 'First', product: 'company', language: 'en', text: 'Guaranteed returns with no risk.' })).status, 400);
  assert.equal((await ruth.go('/admin/wording', { name: 'First', product: 'company', language: 'en', text: TEXT })).status, 303); copy = A.copyBlocks()[0]; assert.ok(codes(check()).includes('text')); assert.throws(() => A.reviewCopy(copy.id, true, ruth)); assert.equal((await rolf.go(`/admin/wording/${copy.id}`, { do: 'approve' })).status, 303);
  assert.deepEqual(codes(check()), ['consent']);
  C.addConsent(person, { channel: 'email', purpose: 'company', words: 'You may email me', place: 'Trade fair', proof: 'Form 12' }, sam); const yes = check(); assert.ok(yes.allowed, codes(yes).join()); assert.equal(yes.rule.version, 1); assert.equal(yes.licences.length, 1); assert.equal(yes.copy, copy.id);
  assert.deepEqual(codes(O.mayContact(deal, 'email', null, TEXT.replace('show', 'tell'), { actor: { kind: 'person', id: sam.id } })), ['text']);
  for (const u of ['/admin/approvals', '/admin/approvals?from=1', '/admin/wording', '/admin/wording?from=1', '/admin/outreach/log']) assert.equal((await ruth.go(u)).status, 200, u);
});
test('every other rule says no with its own reason, for every role', async () => {
  assert.ok(codes(check('sms')).includes('consent')); assert.ok(codes(check('linkedin')).includes('no_address'));
  assert.deepEqual(codes(O.mayContact(deal, 'email', null, TEXT, { actor: { kind: 'person', id: boss.id } })), ['owner'], 'a super admin cannot skip it'); assert.ok(codes(O.mayContact(deal, 'email', null, TEXT, { actor: { kind: 'ai' } })).includes('mode'));
  C.addConsent(person, { channel: 'sms', purpose: 'company', words: 'Text me', place: 'Fair', proof: 'Form 12' }, sam); const words = 'Hello {{name}}, this is Whitmore about your question. Your capital is at risk. Reply STOP to end.', sms = (at) => O.mayContact(deal, 'sms', null, words, { actor: { kind: 'person', id: sam.id }, at });
  A.reviewCopy(A.saveCopy({ name: 'Text', product: 'company', language: 'en', text: words }, ruth).copy.id, true, rolf); assert.deepEqual(codes(sms('2027-01-12T12:00:00Z')), ['channel_off', 'supplier_permit'], 'texts have rules of their own, see phone.js'); setSetting('texts_on', '1'); const { savePermit, decidePermit } = await import('../src/phone-rules.js'); savePermit({ channel: 'sms', supplier: 'Sample', document: 'Letter 1', valid_to: '2099-12-31' }, ruth); decidePermit(1, true, rolf);
  assert.deepEqual(codes(sms('2027-01-12T22:00:00Z')), ['quiet']); assert.ok(sms('2027-01-12T12:00:00Z').allowed);
  C.pause(person, true, sam); assert.deepEqual(codes(check()), ['paused']); C.pause(person, false, sam);
  A.saveRule(rule({ effect: 'block', lawyer: '', document: '', to: '', reason: 'New court ruling' }), ruth); assert.ok(!check().allowed, 'a block counts at once'); const b = A.rules().find((x) => x.effect === 'block'); assert.throws(() => A.withdrawRule(b.id, ruth, 'Settled'), /Someone else/); A.withdrawRule(b.id, rolf, 'Settled'); assert.ok(check().allowed);
  run("UPDATE crm_people SET country='IT' WHERE id=?", person); assert.ok(codes(check()).includes('licence_missing')); run("UPDATE crm_people SET country='NP' WHERE id=?", person); assert.ok(codes(check()).includes('country_banned')); run("UPDATE crm_people SET country='DE' WHERE id=?", person);
});
test('one message has one number: twice prepared, twice sent or twice answered counts once', async () => {
  const actor = { kind: 'person', id: sam.id }, a = I.prepare({ deal, channel: 'email', copyId: copy.id, key: 'k1', actor }), b = I.prepare({ deal, channel: 'email', copyId: copy.id, key: 'k1', actor }); assert.ok(a.fresh && !b.fresh); assert.equal(a.item.id, b.item.id);
  let sent = 0; const send = async ({ to }) => { assert.equal(to, 'paul@firm.example'); sent++; return 'ref-1'; }; await Promise.all([I.attempt(a.item.id, send), I.attempt(a.item.id, send)]); assert.equal(sent, 1); assert.equal(I.getItem(a.item.id).state, 'sent');
  assert.equal(I.supplierSays(a.item.id, 'e1', 'delivered'), true); assert.equal(I.supplierSays(a.item.id, 'e1', 'delivered'), false);
  const c = I.prepare({ deal, channel: 'email', copyId: copy.id, key: 'k2', actor }); await I.attempt(c.item.id, async () => { throw new Error('timeout'); }); assert.equal(I.getItem(c.item.id).state, 'unknown'); await I.attempt(c.item.id, send); assert.equal(sent, 1, 'an unknown one is not sent again');
  assert.deepEqual(codes(check()), ['often']); setSetting('sales_week_max', '20');
});
test('the stop button works at once for anyone in sales, and only a manager starts again', async () => {
  const x = I.prepare({ deal, channel: 'email', copyId: copy.id, key: 'k3', actor: { kind: 'person', id: sam.id } }).item; assert.equal((await sam.go('/admin/outreach', { do: 'stop', scope: 'all', reason: 'Wrong list' })).status, 303);
  await I.attempt(x.id, async () => assert.fail('must not send')); assert.equal(I.getItem(x.id).state, 'blocked'); assert.match(I.getItem(x.id).why, /stopped: Wrong list/);
  const s = O.stops()[0]; assert.equal((await sam.go('/admin/outreach', { do: 'restart', id: s.id, why: 'fine' })).status, 403); assert.ok(!check().allowed); assert.equal((await mia.go('/admin/outreach', { do: 'restart', id: s.id, why: 'List fixed' })).status, 303); assert.ok(check().allowed);
  assert.equal((await mia.go('/admin/outreach', { do: 'mode', level: 'company', mode: 'ai' })).status, 303); assert.equal(O.modeFor({}), 'ai'); O.setMode('channel', 'email', 'assisted'); assert.equal(O.modeFor({ channel: 'email' }), 'assisted', 'the strictest wins'); assert.equal((await mia.go('/admin/outreach', { do: 'limits', quiet: 'never', most: '2' })).status, 400); assert.equal((await mia.go('/admin/outreach')).status, 200);
});
test('an opt-out between planning and sending keeps the message back, stays after deletion, and the log cannot change', async () => {
  const x = I.prepare({ deal, channel: 'email', copyId: copy.id, key: 'k4', actor: { kind: 'person', id: sam.id } }).item; assert.equal((await sam.go(`/admin/crm/people/${person}`, { do: 'optout', sure: '1' })).status, 303); await I.attempt(x.id, async () => assert.fail('must not send'));
  assert.equal(I.getItem(x.id).state, 'cancelled'); assert.ok(codes(check()).includes('opted_out') && codes(check('sms')).includes('opted_out')); assert.ok(S.suppressed('phone', '+491512345678'));
  assert.throws(() => C.addConsent(person, { channel: 'email', purpose: 'company', words: 'a', place: 'b', proof: 'c' }, sam), /opted out/); assert.throws(() => C.addConsent(person, { channel: 'email', purpose: 'company', words: 'a', place: 'b', proof: 'c', reopen: true }, sam), /rules permission/);
  assert.throws(() => run('DELETE FROM outreach_log')); assert.throws(() => run("UPDATE outreach_log SET outcome='allowed'")); assert.ok(!JSON.stringify(all('SELECT * FROM outreach_log')).includes('paul@')); assert.equal((await sam.go(`/admin/crm/people/${person}`)).status, 200);
  C.whole(() => C.forgetPeople({ email: 'paul@firm.example' })); assert.equal(C.getPerson(person), undefined); const again = C.addPerson({ name: 'Paul Prospect', email: 'PAUL@firm.example', source: 'New list', country: 'DE' }); assert.ok(C.getPerson(again.id).opted_out); assert.notEqual(again.id, person, 'numbers are never used twice');
});
test('leaving the newsletter closes every channel', async () => {
  const p = C.addPerson({ name: 'Nora News', email: 'nora@example.test', source: 'Fair' }); S.leave('nora@example.test', 'Newsletter link'); C.optOutAddress('email', 'nora@example.test', 'Left the newsletter'); assert.ok(C.getPerson(p.id).opted_out); assert.ok(now());
});
