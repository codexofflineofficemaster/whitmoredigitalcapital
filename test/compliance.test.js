/** Sanctions lists, identity checks, payment checks and the pages that publish proof. All names and lists here are invented. */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'wdc-compliance-'));
Object.assign(process.env, { NODE_ENV: 'test', APP_SECRET: 'test-only-secret-not-for-use-outside-unit-tests-123456', WHITMORE_SANDBOX: '0' });
const { app } = await import('../src/app.js');
const { db, run, one, all, now, plans } = await import('../src/db.js');
const { sha } = await import('../src/security.js');
const c = await import('../src/compliance.js'), proof = await import('../src/proof.js');
const { checkDetails } = await import('../src/verification-form.js');
const { identity, PERSON, COMPANY, PICTURE } = await import('./identity-helper.js');
const { kyc, lists, loadLists, apply, approve, checksFor } = await identity();

const admin = (name, perms, role = 'admin') => Number(run('INSERT INTO admins(email,name,role,perms,totp,created) VALUES(?,?,?,?,?,?)', `${name}@example.test`, name, role, JSON.stringify(perms), 'test', now()).lastInsertRowid);
const customer = (name, kind = 'person', company = null) => Number(run('INSERT INTO customers(email,password,kind,name,company,country,currency,verified,totp,created) VALUES(?,?,?,?,?,?,?,?,?,?)', `${randomUUID()}@example.test`, 'x', kind, name, company, 'FR', 'EUR', 1, 'test', now()).lastInsertRowid);
const session = (kind, id) => { const t = randomUUID(); run('INSERT INTO sessions VALUES(?,?,?,?,?)', sha(t), kind, id, 'full', Date.now() + 6e5); return `wdc_${kind}=${t}`; };
const boss = admin('boss', [], 'super'), legal = admin('legal', ['kyc_review']), writer = admin('writer', ['proof']), other = admin('other', ['tickets']);
let server, base;
const go = (url, cookie = '', body, headers = {}) => fetch(base + url, { method: body ? 'POST' : 'GET', redirect: 'manual', headers: { cookie, ...(body ? { origin: base } : {}), ...headers }, body: Buffer.isBuffer(body) ? body : body && new URLSearchParams(body) });
before(async () => { server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`; });
after(async () => { await new Promise((r) => server.close(r)); db.close(); fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true }); });

const FILES = {
  ofac: `<?xml version="1.0"?><sdnList><sdnEntry><uid>101</uid><firstName>Dragomir Vel</firstName><lastName>TESTOVICH</lastName><sdnType>Individual</sdnType><programList><program>CYBER2</program></programList><idList><id><uid>5</uid><idType>Digital Currency Address - ETH</idType><idNumber>0xABCDEF0000000000000000000000000000000001</idNumber></id></idList><akaList><aka><uid>7</uid><type>a.k.a.</type><lastName>TESTOVITCH</lastName><firstName>Drago</firstName></aka></akaList><dateOfBirthList><dateOfBirthItem><uid>9</uid><dateOfBirth>12 Mar 1961</dateOfBirth></dateOfBirthItem></dateOfBirthList></sdnEntry><sdnEntry><uid>102</uid><lastName>QUIBBLE &amp; NARWHAL TRADING CO.</lastName><sdnType>Entity</sdnType></sdnEntry></sdnList>`,
  uk: `\uFEFFReport Date: 1 Dec 2026\r\n"Last Updated","Unique ID","Name 6","Name 1","Name 2","Name type","Designation Type","D.O.B","Regime Name"\r\n"1","TST0001","Wexcombe","Philomena","Ada","Primary name","Individual","dd/mm/1970","Example, regime"\r\n"1","TST0001","Wexcomb","Mena","","Alias","Individual","",""\r\n`,
  eu: `<export><sanctionEntity euReferenceNumber="EU.1.1" logicalId="1"><regulation programme="TST" /><subjectType code="person" classificationCode="P"/><nameAlias firstName="Ósvaldur" lastName="Þrastarbur" wholeName="Ósvaldur Þrastarbur" /><birthdate year="1955" birthdate="1955-01-01" /></sanctionEntity></export>`,
  un: `<CONSOLIDATED_LIST><INDIVIDUALS><INDIVIDUAL><DATAID>1</DATAID><FIRST_NAME>ABD</FIRST_NAME><SECOND_NAME>AL-ZAMBUR</SECOND_NAME><THIRD_NAME>QASTIR</THIRD_NAME><UN_LIST_TYPE>Example</UN_LIST_TYPE><REFERENCE_NUMBER>TSi.001</REFERENCE_NUMBER><INDIVIDUAL_ALIAS><QUALITY>Good</QUALITY><ALIAS_NAME>Abu Zambur</ALIAS_NAME></INDIVIDUAL_ALIAS><INDIVIDUAL_DATE_OF_BIRTH><TYPE_OF_DATE>EXACT</TYPE_OF_DATE><DATE>1948-05-05</DATE></INDIVIDUAL_DATE_OF_BIRTH></INDIVIDUAL></INDIVIDUALS><ENTITIES><ENTITY><DATAID>2</DATAID><FIRST_NAME>Plimsoll Heron Front</FIRST_NAME><REFERENCE_NUMBER>TSe.002</REFERENCE_NUMBER></ENTITY></ENTITIES></CONSOLIDATED_LIST>`,
};
const reader = (files) => async (url) => files[Object.keys(lists.SOURCES).find((k) => lists.SOURCES[k].url === url)];

test('each official format is read, a cut-short download is refused, and an old list stops approvals', async () => {
  assert.equal(await lists.refreshLists(reader(FILES)), false);
  assert.match(lists.sources()[0].error, /Only 2 names/); assert.equal(lists.listsReady(), false);
  const least = Object.fromEntries(Object.entries(lists.SOURCES).map(([k, s]) => [k, s.least])); for (const s of Object.values(lists.SOURCES)) s.least = 1;
  assert.equal(await lists.refreshLists(reader(FILES)), true); assert.equal(lists.listsReady(), true);
  assert.equal(await lists.refreshLists(reader(FILES)), false, 'the same file is not read twice');
  const hit = (name, o) => lists.searchNames(name, o).map((x) => x.ref);
  assert.deepEqual(hit('Dragomir Testovich'), ['101']); assert.deepEqual(hit('testovich, dragomir'), ['101']); assert.deepEqual(hit('Drago Testovitch'), ['101']);
  assert.deepEqual(hit('Quibble and Narwhal Trading Ltd'), ['102']);
  assert.deepEqual(hit('Philomena Wexcombe'), ['TST0001']); assert.deepEqual(hit('Osvaldur Thrastarbur'), ['EU.1.1']);
  for (const x of ['Abdalzambur Qastir', 'Qastir Abdalzambur', 'Qastir Abd Zambur']) assert.deepEqual(hit(x), ['TSi.001'], x); assert.deepEqual(hit('Plimsoll Heron Front'), ['TSe.002']);
  for (const fine of ['Maria Gonzalez', 'Dragomir Petrov', 'Testa Quillon Exampleson', 'Ada Lovelace', 'John Smith']) assert.deepEqual(hit(fine), [], fine);
  assert.deepEqual(hit('Dragomir Testovicz', { born: 1995 }), [], 'a loose match with another birth year'); assert.deepEqual(hit('Dragomir Vel Testovich', { born: 1995 }), ['101'], 'an exact name stays');
  assert.equal(lists.searchWallet('0xabcdef0000000000000000000000000000000001')[0].ref, '101'); assert.deepEqual(lists.searchWallet('0xabcdef0000000000000000000000000000000002'), []);
  // A failed read keeps the last good copy, until it is a week old.
  await lists.refreshLists(async () => { throw new Error('offline'); }); assert.equal(lists.listsReady(), true); assert.match(lists.sources()[0].error, /offline/);
  run('UPDATE sanctions_sources SET fetched=? WHERE key=?', new Date(Date.now() - 8 * 864e5).toISOString(), 'un'); assert.equal(lists.listsReady(), false);
  const late = customer('Late Person'), k = apply(late);
  assert.throws(() => kyc.decideCase(legal, k.id, 'approved', checksFor(late), ''), /four lists/);
  for (const [key, n] of Object.entries(least)) lists.SOURCES[key].least = n;
});

test('answers are checked, and a possible match stops approval until a person decides', async () => {
  const errors = (more) => checkDetails({ ...PERSON, ...more }, 'person').errors.join(' ');
  assert.equal(errors({}), ''); assert.match(errors({ born: '2015-01-01' }), /18/); assert.match(errors({ document_expires: '2020-01-01' }), /expired/); assert.match(errors({ last_name: 'Петров' }), /Latin/); assert.match(errors({ nationality: 'XX' }), /Nationality/); assert.match(errors({ public_role: 'yes' }), /public role/);
  loadLists({ ofac: [{ ref: '101', names: ['Dragomir Testovich'], born: [1961], wallets: ['0xABCDEF0000000000000000000000000000000001'] }] });
  const id = customer('D Testovich'), k = apply(id, { ...PERSON, first_names: 'Dragomir', last_name: 'Testovich' });
  assert.equal(c.hits(id).length, 1);
  assert.throws(() => kyc.decideCase(legal, k.id, 'approved', checksFor(id), ''), /possible match/);
  assert.throws(() => c.decideHit(boss, c.hits(id)[0].id, 'false', 'looks fine'), /reviewer/); assert.throws(() => c.decideHit(legal, c.hits(id)[0].id, 'false', ''), /how you decided/);
  const page = await (await go('/account/verification', session('customer', id))).text(); assert.match(page, /Being checked/); assert.doesNotMatch(page, /sanction/i, 'the customer is not told');
  const r = await go(`/admin/compliance/hits/${c.hits(id)[0].id}`, session('admin', legal), { decision: 'false', note: 'Born in another country and year', back: 'https://evil.example/' });
  assert.equal(r.headers.get('location'), '/admin/compliance?ok=1');
  kyc.decideCase(legal, k.id, 'approved', checksFor(id), '', 'low'); assert.equal(c.cleared(id), true);
  c.screenCustomer(id); assert.equal(c.cleared(id), true, 'a match already judged is not raised again');
  // A new entry on a list stops the account until someone looks.
  loadLists({ uk: [{ ref: 'NEW1', names: ['Dragomir Testovich'] }] }); await c.screenEveryone(); assert.equal(c.cleared(id), false);
});

test('a name already matched at sign-up is compared again with the birth date, and shown once', () => {
  loadLists({ ofac: [{ ref: '7', names: ['Hortensia Vandrel'], born: [1950] }] });
  const id = customer('Hortensia Vandrel'); c.screenCustomer(id); assert.match(c.hits(id)[0].why, /No birth year/);
  apply(id, { ...PERSON, first_names: 'Hortensia', last_name: 'Vandrel' }); assert.equal(c.hits(id).length, 1); assert.match(c.hits(id)[0].why, /1950/); loadLists();
});

test('a company names its owners, sends its papers, and every owner is compared', () => {
  loadLists({ eu: [{ ref: 'EU9', names: ['Orla Brindlewick'], born: [1975] }] });
  const id = customer('Testa Exampleson', 'company', 'Quillon Orchard SAS');
  assert.match(checkDetails({ ...COMPANY, p2_share: '70' }, 'company').errors.join(' '), /more than 100%/); assert.match(checkDetails({ ...PERSON, ...Object.fromEntries(Object.entries(COMPANY).filter(([x]) => x.startsWith('company'))), position: 'Director' }, 'company').errors.join(' '), /List every director/);
  const k = apply(id), kinds = kyc.requiredKinds(k); assert.ok(kinds.includes('owner_2') && kinds.includes('certificate') && !kinds.includes('owner_1'));
  assert.equal(c.hits(id)[0].subject, 'Orla Brindlewick'); c.decideHit(legal, c.hits(id)[0].id, 'false', 'Different person, checked the photo');
  assert.throws(() => kyc.decideCase(legal, k.id, 'approved', Object.keys(kyc.CHECKS), ''), /Every review check/);
  kyc.decideCase(legal, k.id, 'approved', checksFor(id), ''); assert.equal(c.cleared(id), true); loadLists();
});

test('an approval runs out by itself, and the customer is asked again', () => {
  const id = customer('Expiring Person'), k = approve(legal, id); assert.ok(c.cleared(id));
  run('UPDATE kyc_details SET valid_until=? WHERE case_id=?', '2026-01-01T00:00:00.000Z', k); assert.equal(c.cleared(id), false, 'even before the hourly job');
  assert.equal(kyc.expireCases(), 1); assert.equal(kyc.currentCase(id).status, 'changes');
  assert.throws(() => kyc.submitCase(id, k), /Change your details/);
  kyc.saveDetails(id, k, { ...PERSON, address: '3 New Street' }); kyc.submitCase(id, k); kyc.decideCase(legal, k, 'approved', checksFor(id), ''); assert.ok(c.cleared(id));
});

test('payments: ordinary ones pass, unusual ones wait, listed addresses are never released', () => {
  loadLists({ ofac: [{ ref: '101', names: ['Dragomir Testovich'], wallets: ['0xABCDEF0000000000000000000000000000000001'] }] });
  const id = customer('Paying Person'); approve(legal, id);
  const check = (more) => c.checkTransaction({ customer: id, kind: 'withdrawal', ref: randomUUID(), asset: 'ETH:ethereum', usd: 50, address: '0x1111111111111111111111111111111111111111', ...more });
  const first = check({ ref: 'one' }); assert.equal(first.state, 'clear'); assert.equal(c.transactionClear('one'), true); assert.equal(check({ ref: 'one', usd: 9e9 }).usd, 50, 'the same payment is checked once');
  const big = check({ usd: 10000 }); assert.equal(big.state, 'review'); assert.equal(c.transactionClear(big.ref), false);
  assert.throws(() => c.decideTransaction(boss, big.ref, 'released', 'fine by me'), /reviewer/); c.decideTransaction(legal, big.ref, 'released', 'Salary seen, amounts fit'); assert.equal(c.transactionClear(big.ref), true);
  assert.match(check({ usd: null }).reasons.join(), /no market price/);
  const bad = check({ address: '0xAbCdEf0000000000000000000000000000000001' }); assert.equal(bad.state, 'blocked'); assert.throws(() => c.decideTransaction(legal, bad.ref, 'released', 'please let it go'), /cannot be released/);
  c.decideTransaction(legal, bad.ref, 'refused', 'Address is on a list'); assert.match(check({ ref: 'later' }).reasons.join(), /earlier payment/);
  const stranger = customer('No Check'); assert.equal(c.checkTransaction({ customer: stranger, kind: 'deposit', ref: 'in', usd: 10 }).state, 'review');
  // An address that is listed after the check stops the payment as well.
  loadLists({ eu: [{ ref: 'E1', names: ['Somebody Listed'], wallets: ['0x1111111111111111111111111111111111111111'] }] }); assert.equal(c.transactionClear('one'), false); loadLists();
});

test('bank payments: another name, a shared account or a listed holder waits, and converting needs an identity check', async () => {
  const id = customer('Paying Person'), other = customer('Paying Person'); approve(legal, id); approve(legal, other);
  const payee = (more) => ({ holder: 'Exampleson Testa', bank: 'Invented Savings', country: 'France', account: 'FR76 3000 1', swift: 'INVEFRPP', ...more }), pay = (more, who = id, ref = randomUUID()) => c.checkTransaction({ customer: who, kind: 'withdrawal', ref, asset: 'EUR:cash', usd: 50, payee: payee(more) });
  const own = pay({}, id, 'bank-1'); assert.equal(own.state, 'clear'); assert.ok(c.isAccountKey(own.address) && !own.address.includes('3000'));
  assert.match(pay({ holder: 'Orla Brindlewick', account: 'FR11' }).reasons.join(), /not a name on this customer/); assert.match(pay({ account: 'fr7630001' }, other).reasons.join(), /same bank account/);
  // Listed after the first look: the payment that was clear now waits.
  loadLists({ eu: [{ ref: 'B1', kind: 'other', names: ['Invented Savings'] }] }); const late = pay({}, id, 'bank-1'); assert.equal(late.state, 'review'); assert.match(late.reasons.join(), /The bank "Invented Savings" may be/); assert.equal(c.transactionClear('bank-1'), false); loadLists();
  assert.throws(() => c.identified(customer('Nobody Yet')), /identity check/);
});

const PDF = Buffer.from(`%PDF-1.4\n${'x'.repeat(60)}\n%%EOF`);
const plan = () => plans('invest')[0].slug;
const result = (month, change, more = {}) => ({ plan: plan(), month, start: '100,000', change, costs: '250', note: '', ...more });

test('proof pages: nothing is there until it is published, and one button hides it all', async () => {
  const me = session('admin', writer), at = '/admin/proof', pages = Object.keys(proof.PAGE);
  for (const u of pages) assert.equal((await go(u)).status, 404, u);
  assert.equal((await go(at, session('admin', other))).status, 403);
  const start = await (await go(at, me)).text(); assert.match(start, /These pages are on/); assert.match(start, /always stay on/);
  let r = await go(`${at}/save/result`, me, result('2026-03', '-1000')); assert.equal(r.status, 303);
  const id = Number(new URL(r.headers.get('location'), base).searchParams.get('open'));
  assert.equal((await go('/results')).status, 404, 'a draft is private'); assert.match(await (await go(`${at}/preview/results`, me)).text(), /−1\.25%/); assert.equal((await go(`${at}/preview/results`)).status, 302);
  assert.equal((await go(`${at}/item/${id}/publish`, me, { x: 1 })).status, 400, 'the box must be ticked');
  assert.equal((await go(`${at}/item/${id}/publish`, me, { checked: '1' })).status, 303);
  let page = await (await go('/results')).text(); assert.match(page, /−1\.00%/); assert.match(page, /0\.25%/); assert.match(page, /−1\.25%/); assert.match(page, /could lose/);
  assert.match(await (await go('/')).text(), /href="\/results"/); assert.match(await (await go('/sitemap.xml')).text(), /\/results</);
  assert.equal((await go(`${at}/switch`, me, { on: '0' })).status, 303);
  assert.equal((await go('/results')).status, 404); assert.doesNotMatch(await (await go('/')).text(), /href="\/results"/); assert.equal(c.cleared(customer('Nobody')), false, 'checks stay on');
  await go(`${at}/switch`, me, { on: '1' }); assert.equal((await go('/results')).status, 200);
  // A gap between months is shown, and the total is left out.
  const may = proof.save({ id: writer, name: 'writer' }, 'result', 0, result('2026-05', '2000')); proof.publish({ id: writer, name: 'writer' }, may, true);
  page = await (await go('/results')).text(); assert.match(page, /April 2026<\/td><td colspan="3">Not published/); assert.match(page, /a month is missing/);
});

test('published figures can only be corrected, and the first figure stays in sight', async () => {
  const who = { id: writer, name: 'writer' }, first = proof.items('result').find((x) => x.data.month === '2026-03');
  assert.throws(() => proof.save(who, 'result', first.id, result('2026-03', '5000')), /cannot be changed/); assert.throws(() => proof.remove(who, first.id), /draft/); assert.throws(() => proof.unpublish(who, first.id), /stay published/);
  assert.throws(() => run("UPDATE proof_items SET data='{}' WHERE id=?", first.id), /never changed/); assert.throws(() => run('DELETE FROM proof_items WHERE id=?', first.id), /never deleted/);
  const twice = proof.save(who, 'result', 0, result('2026-03', '1')); assert.throws(() => proof.publish(who, twice, true), /already published/); proof.remove(who, twice);
  const fix = proof.correct(who, first.id); assert.equal(proof.correct(who, first.id), fix, 'one draft at a time');
  assert.throws(() => proof.publish(who, fix, true), /Say why/); assert.throws(() => proof.save(who, 'result', fix, { ...result('2026-04', '1'), reason: 'x' }), /same plan and month/);
  proof.save(who, 'result', fix, { ...result('2026-03', '-1500'), reason: 'A trading fee was counted twice' }); proof.publish(who, fix, true);
  const page = await (await go('/results')).text(); assert.match(page, /−1\.75%/); assert.match(page, /First published as −1\.25%/); assert.match(page, /counted twice/);
  assert.deepEqual(proof.planResults(plan()).map((x) => [x.month, x.net, x.gross]), [['2026-03', '-1.750000', '-1.500000'], ['2026-05', '1.750000', '2.000000']]);
  assert.throws(() => proof.save(who, 'result', 0, result('2099-01', '1')), /after the month has ended/); assert.throws(() => proof.save(who, 'result', 0, result('2026-02', '1e3')), /check/); assert.throws(() => proof.save(who, 'result', 0, result('2026-02', '5', { start: '0' })), /above zero/);
});

test('reserves and licences need what lets people check them', async () => {
  const who = { id: writer, name: 'writer' }, me = session('admin', writer);
  const r = proof.save(who, 'reserves', 0, { date: '2026-11-30', firm: 'Invented Reviewers', lines: 'BTC | 12.5 | 12.500001\nETH | 10 | 0', method: 'They counted the coins.' });
  assert.throws(() => proof.publish(who, r, true), /Upload the report/);
  const up = (id, body) => go(`/admin/proof/item/${id}/file`, me, body, { 'content-type': 'application/octet-stream' });
  assert.equal((await up(r, PICTURE)).status, 400); assert.equal((await up(r, PDF)).status, 200); assert.equal((await go(`/proof/file/${r}`)).status, 404, 'private until published');
  assert.equal((await go(`/admin/proof/item/${r}/publish`, me, { checked: '1' })).status, 303);
  const page = await (await go('/proof')).text(); assert.match(page, /99\.99/); assert.match(page, /Less than owed/); assert.match(page, /Nothing owed/);
  const f = await go(`/proof/file/${r}`); assert.equal(f.status, 200); assert.equal(f.headers.get('content-type'), 'application/pdf'); assert.equal((await up(r, PDF)).status, 400, 'a published report cannot be swapped');
  // A licence is typed in once, among the licence records. The public page points at that record and follows it.
  const M = await import('../src/markets.js'), top = { id: boss, name: 'boss' }, sheet = { country: 'PT', regulator: 'Invented Authority', licence_number: 'INV-1', services: 'deposits', valid_from: '2026-01-01', expires: 'no expiry', evidence: 'https://register.example/1' };
  M.recordLicence(M.readLicence(sheet).value, top); const rec = M.licences()[0], words = { licence: String(rec.id), type: 'Registration', scope: 'We guarantee profits.', checked: '2026-12-01' };
  assert.match(await (await go('/admin/proof', me)).text(), /Portugal: Invented Authority, INV-1/); assert.throws(() => proof.save(who, 'licence', 0, { ...words, licence: '999' }), /Please check/);
  const l = proof.save(who, 'licence', 0, words); assert.throws(() => proof.publish(who, l, true)); assert.equal((await go('/compliance')).status, 404);
  proof.save(who, 'licence', l, { ...words, scope: 'It covers deposits only.' }); proof.publish(who, l, true); let open = await (await go('/compliance')).text(); assert.match(open, /INV-1/); assert.match(open, /register\.example\/1/);
  M.recordLicence(M.readLicence({ ...sheet, evidence: 'https://register.example/2' }).value, top); open = await (await go('/compliance')).text(); assert.match(open, /register\.example\/2/, 'a new version of the record shows by itself');
  M.revokeLicence(M.licences()[0].id, top, 'It ended'); assert.equal((await go('/compliance')).status, 404, 'an ended licence is never shown');
  const firm = proof.save(who, 'partner', 0, { role: 'Custodian', firm: 'Invented Custody', url: 'https://custody.example' }); proof.publish(who, firm, true);
  assert.match(await (await go('/compliance')).text(), /Custodian: Invented Custody<\/h3><p><a href="https:\/\/custody\.example"/, 'role, name and website are enough'); proof.unpublish(who, firm);
  // Audited accounts were taken out too. No public page may suggest that there are any.
  assert.throws(() => proof.save(who, 'accounts', 0, { auditor: 'Invented Auditors' }), /Unknown kind/);
  for (const u of ['/proof', '/transparency', '/', '/sitemap.xml', '/llms.txt', '/admin/proof']) assert.doesNotMatch(await (await go(u, u.startsWith('/admin') ? me : undefined)).text(), /audited accounts|accounts and reserves/i, u);
  // Leaders were taken out. A record saved before that stays in the database, and nobody can open it.
  assert.throws(() => proof.save(who, 'leader', 0, { name: 'Invented Leader' }), /Unknown kind/);
  const old = Number(run("INSERT INTO proof_items(kind,data,status,published,created,updated) VALUES('leader',?,'published',?,?,?)", JSON.stringify({ name: 'Invented Leader' }), now(), now(), now()).lastInsertRowid);
  run('INSERT INTO proof_files(item_id,mime,bytes,body,created) VALUES(?,?,?,?,?)', old, 'image/png', PICTURE.length, PICTURE, now());
  for (const u of ['/leadership', `/proof/file/${old}`]) for (const as of [undefined, me]) assert.equal((await go(u, as)).status, 404, u);
  for (const u of ['/admin/proof', '/admin/launch', '/transparency', '/']) assert.doesNotMatch(await (await go(u, me)).text(), /leader/i, u);
  assert.ok(all("SELECT * FROM audit WHERE action LIKE 'Published%'").length >= 2);
});
