/** Customer documents: sending, signing, the signing record, automatic steps, reminders and closing accounts. */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'wdc-documents-'));
process.env.APP_SECRET = 'test-only-secret-for-document-tests-1234567890';
const { app } = await import('../src/app.js');
const { db, run, one, all, now, setSetting } = await import('../src/db.js');
await (await import('./licence-helper.js')).openEverywhere();
const sec = await import('../src/security.js');
const { makeToken } = await import('../src/auth.js');
const { checkClaims } = await import('../src/claims.js');
const { DOCUMENTS } = await import('../src/document-copy.js');
const D = await import('../src/documents.js');
const { documentFile, pdfCanShow } = await import('../src/document-pdf.js');
let server, base;
before(async () => { server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`; });
after(async () => { await new Promise((r) => server.close(r)); db.close(); fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true }); });
const PASS = 'a long enough phrase', hash = await sec.hashPassword(PASS);
const customer = (name, o = {}) => Number(run('INSERT INTO customers(email,password,kind,name,company,country,currency,verified,totp,created) VALUES(?,?,?,?,?,?,?,?,?,?)', `${randomUUID()}@example.test`, hash, o.company ? 'company' : 'person', name, o.company || null, 'US', 'USD', o.verified ?? 1, o.totp ? sec.seal(o.totp) : null, now()).lastInsertRowid);
const staff = (role, perms = []) => { const id = Number(run('INSERT INTO admins(email,name,role,perms,totp,created) VALUES(?,?,?,?,?,?)', `${randomUUID()}@example.test`, 'Sam Staff', role, JSON.stringify(perms), 'x', now()).lastInsertRowid); return { id, name: 'Sam Staff' }; };
const session = (kind, id) => { const t = randomUUID(); run('INSERT INTO sessions VALUES(?,?,?,?,?)', sec.sha(t), kind, id, 'full', Date.now() + 6e5); return `wdc_${kind}=${t}`; };
const go = async (url, cookie, body) => { const r = await fetch(base + url, { method: body ? 'POST' : 'GET', redirect: 'manual', headers: { cookie, ...(body ? { origin: base } : {}) }, body: body && new URLSearchParams(body) }); const buf = Buffer.from(await r.arrayBuffer()); return { status: r.status, to: r.headers.get('location'), type: r.headers.get('content-type'), text: buf.toString(), buf }; };
const cust = (id) => one('SELECT * FROM customers WHERE id=?', id);
const mails = (id) => all('SELECT subject,text FROM outbox WHERE recipient=? ORDER BY id', cust(id).email);
const signNow = (id, d, more = {}) => D.signDocument(cust(id), d.id, { digest: d.digest, name: d.signer, capacity: 'Director', agree: '1', method: 'Password', ip: '192.0.2.1', agent: 'Test', ...more });
const INVEST = { plan: 'Whitmore Core', amount: '0.5 BTC', term: '6 months', start: '1 Jan 2027', end: '1 Jul 2027', fee: '1.5% a year', result: 'The gain or loss of the plan, after costs' };
const LOAN = { loan: 'Standard', amount: '5,000 USDC', collateral: '0.2 BTC', term: '6 months', interest: '9% a year', fee: '1%', repayment: 'Six monthly payments', start: '1 Jan 2027', end: '1 Jul 2027' };

test('starting documents pass the wording check and use only details the app has', () => {
  for (const d of DOCUMENTS) {
    assert.deepEqual(checkClaims(d.title, d.body), [], d.slug);
    for (const k of D.placeholders(d.body)) assert.ok(k in D.BASE || k in D.EVENTS[d.event].fields, `${d.slug} ${k}`);
  }
});

test('confirming an email address sends the sign-up documents once, in one email', async () => {
  const id = customer('Ann Lee', { verified: 0 });
  assert.equal((await go(`/verify?t=${makeToken('verify', id, 6e4)}`, '')).status, 200);
  assert.deepEqual(D.libraryOf(id).map((d) => d.slug).sort(), ['account-agreement', 'risk-disclosure']);
  assert.equal(mails(id).length, 1); assert.match(mails(id)[0].text, /Account agreement[\s\S]*Risk disclosure/);
  D.issueFor('signup', id); assert.equal(D.libraryOf(id).length, 2); assert.equal(mails(id).length, 1);
  const firm = customer('Bo Firm', { company: 'Firm Ltd' }); D.issueFor('signup', firm);
  assert.ok(D.libraryOf(firm).some((d) => d.slug === 'company-authority'));
  assert.throws(() => D.issueFor('signup', customer('No Mail', { verified: 0 })), /not confirmed/);
});

test('a customer reads, signs and downloads; every check is enforced', async () => {
  const id = customer('Ann Lee'), a = session('customer', id), b = session('customer', customer('Other Person'));
  const [d] = D.issueFor('signup', id), url = `/account/documents/${d.id}`;
  assert.match((await go('/account', a)).text, /Documents to sign/);
  assert.equal((await go(url, b)).status, 404); assert.equal((await go(`${url}/file`, b)).status, 404); assert.equal((await go(url, '')).to, '/login');
  let r = await go(url, a); assert.equal(r.status, 200); assert.match(r.text, /Ann Lee/); assert.equal(D.document(d.id).status, 'viewed');
  const good = { digest: d.digest, name: 'ann  LEE', password: PASS, agree: '1' };
  assert.equal((await go(`${url}/sign`, b, good)).status, 404);
  assert.equal((await go(`${url}/sign`, a, { ...good, name: 'Someone Else' })).status, 400);
  assert.equal((await go(`${url}/sign`, a, { ...good, password: 'wrong password' })).status, 401);
  assert.equal((await go(`${url}/sign`, a, { ...good, agree: '' })).status, 400);
  assert.equal((await go(`${url}/sign`, a, { ...good, digest: 'x' })).status, 409);
  assert.equal(D.signatureOf(d.id), undefined);
  assert.equal((await go(`${url}/sign`, a, good)).to, `${url}?signed=1`);
  const s = D.signatureOf(d.id); assert.equal(s.digest, d.digest); assert.equal(s.method, 'Password'); assert.ok(s.ip && s.agent !== undefined);
  assert.ok(D.intact(D.document(d.id))); assert.equal((await go(`${url}/sign`, a, good)).status, 409);
  assert.match(mails(id).at(-1).subject, /^Signed: /);
  r = await go(url, a); assert.match(r.text, /Signing record/); assert.ok(!r.text.includes('Sign this document'));
  r = await go(`${url}/file`, a); assert.equal(r.type, 'application/pdf'); assert.equal(r.buf.subarray(0, 5).toString(), '%PDF-');
  assert.deepEqual(D.historyOf(d.id).map((e) => e.action), ['Sent', 'Opened', 'Signed']);
});

test('two-step code is needed when it is on, and works once', async () => {
  const secret = sec.newTotpSecret(), id = customer('Cy Code', { totp: secret }), a = session('customer', id), [x, y] = D.issueFor('signup', id), code = sec.totpNow(secret);
  assert.equal((await go(`/account/documents/${x.id}/sign`, a, { digest: x.digest, name: 'Cy Code', password: PASS, agree: '1' })).status, 401);
  assert.equal((await go(`/account/documents/${x.id}/sign`, a, { digest: x.digest, name: 'Cy Code', code, agree: '1' })).status, 302);
  assert.equal((await go(`/account/documents/${y.id}/sign`, a, { digest: y.digest, name: 'Cy Code', code, agree: '1' })).status, 401);
  assert.equal(D.signatureOf(x.id).method, 'Two-step code');
});

test('what was signed cannot be changed or removed, and a forged record is noticed', () => {
  const id = customer('Di Ends'), [d] = D.issueFor('signup', id); signNow(id, d);
  for (const q of ["UPDATE documents SET body='x' WHERE id=?", "UPDATE documents SET status='withdrawn' WHERE id=?", 'DELETE FROM documents WHERE id=?', 'UPDATE documents SET customer_id=1 WHERE id=?', "UPDATE doc_signatures SET typed_name='x' WHERE document_id=?", 'DELETE FROM doc_signatures WHERE document_id=?', 'DELETE FROM doc_events WHERE document_id=?', "UPDATE doc_versions SET body='x' WHERE id=(SELECT version_id FROM documents WHERE id=?)"]) assert.throws(() => run(q, d.id), undefined, q);
  db.exec('DROP TRIGGER doc_signature_keep'); // Someone with the database file could do this.
  run("UPDATE doc_signatures SET typed_name='Forged' WHERE document_id=?", d.id); assert.equal(D.intact(D.document(d.id)), false);
});

test('investment and loan: sent once per key, signed before start, and other parts are told', () => {
  const id = customer('Eve Vest'), told = []; D.onSigned('investment', (x) => { told.push(x); db.exec('BEGIN IMMEDIATE'); db.exec('COMMIT'); throw new Error('a fault here must not undo the signature'); });
  assert.throws(() => D.issueFor('investment', id, { ...INVEST, amount: '' }, 7), /Amount/); assert.equal(D.libraryOf(id).length, 0);
  assert.throws(() => D.issueFor('investment', id, INVEST), /key/);
  db.exec('BEGIN IMMEDIATE'); const [d] = D.issueFor('investment', id, INVEST, 7); db.exec('COMMIT');
  assert.match(d.body, /0\.5 BTC/); assert.ok(!d.body.includes('{{'));
  assert.equal(D.issueFor('investment', id, INVEST, 7)[0].id, d.id); assert.equal(mails(id).length, 1);
  assert.equal(D.signedFor('investment', 7), false); signNow(id, d); assert.equal(D.signedFor('investment', 7), true); assert.deepEqual(told, [{ customerId: id, key: '7' }]);
  const [l] = D.issueFor('loan', id, LOAN, 7), [l2] = D.issueFor('loan', id, LOAN, 8); assert.notEqual(l.id, l2.id); assert.equal(D.signedFor('loan', 7), false);
  D.declineDocument(cust(id), l.id, 'Too dear', '::1'); assert.equal(D.signedFor('loan', 7), false);
  const [again] = D.issueFor('loan', id, LOAN, 7); assert.notEqual(again.id, l.id); signNow(id, again); assert.ok(D.signedFor('loan', 7)); assert.ok(!D.signedFor('loan', 8));
  assert.match(l.body, /falls to 130%/);
});

test('outstanding lists sign-up documents until each is signed', () => {
  const id = customer('Flo Out'); let o = D.outstanding(id); assert.equal(o.length, 2);
  signNow(id, D.document(o[0].id)); assert.equal(D.outstanding(id).length, 1);
  D.declineDocument(cust(id), o[1].id, 'No', '::1'); o = D.outstanding(id); assert.equal(o[0].status, 'declined');
});

test('details typed by people cannot add links, tables or new details', () => {
  const id = customer('[Free](https://evil.example) **x** {{fee}} | a\n## b'), [d] = D.issueFor('investment', id, INVEST, 'inj');
  assert.ok(!/\]\(https:\/\/evil/.test(d.body)); assert.ok(!d.body.includes('\n## b')); assert.ok(!d.body.includes('**x**'));
});

test('team: permission, new document, versions, one-click sending and withdrawing', async () => {
  const id = customer('Gus Team'), none = session('admin', staff('admin', ['customers']).id), s = session('admin', staff('admin', ['documents', 'customers']).id);
  for (const u of ['/admin/documents', '/admin/documents/templates', '/admin/documents/send']) assert.equal((await go(u, none)).status, 403, u);
  for (const u of ['/admin/documents', '/admin/documents?status=all', '/admin/documents?q=gus', '/admin/documents/templates', '/admin/documents/templates/new', '/admin/documents/templates/loan-agreement', '/admin/documents/templates/loan-agreement/v/1', `/admin/documents/send?customer=${id}&slug=loan-agreement`, `/admin/customers/${id}`]) assert.equal((await go(u, s)).status, 200, u);
  assert.equal((await go('/admin/documents/none', s)).status, 404); assert.equal((await go('/admin/documents/templates/none', s)).status, 404);
  assert.ok(!(await go(`/admin/customers/${id}`, none)).text.includes('Send a document'));
  const make = { title: 'Site visit', body: 'Dear {{customer_name}}, we meet at {{meeting_place}}.', event: 'none', audience: 'all', days: '5', needs_sign: '1' };
  assert.equal((await go('/admin/documents/templates/new', s, { ...make, event: 'signup' })).status, 400, 'the app does not know the meeting place');
  assert.equal((await go('/admin/documents/templates/new', s, make)).to, '/admin/documents/templates/site-visit?ok=1');
  const send = { customer: id, slug: 'site-visit' };
  assert.match((await go(`/admin/documents/send?customer=${id}&slug=site-visit`, s)).text, /Meeting place/);
  assert.equal((await go('/admin/documents/send', s, send)).status, 400);
  const to = (await go('/admin/documents/send', s, { ...send, v_meeting_place: 'the office' })).to, d = D.document(to.match(/documents\/([\w-]+)/)[1]);
  assert.match(d.body, /Gus Team, we meet at the office/); assert.ok(d.due_at);
  // Wording that the website may not use needs a clear yes.
  const pub = { version: '1', title: 'Site visit', body: 'We are licensed by the regulator.' }, p = '/admin/documents/templates/site-visit/publish';
  assert.equal((await go(p, s, pub)).status, 400); assert.equal((await go(p, s, { ...pub, claims: '1' })).status, 302); assert.equal((await go(p, s, { ...pub, body: 'Other' })).status, 409, 'an old page cannot overwrite a newer version');
  assert.equal(D.template('site-visit').version, 2); assert.equal(D.document(d.id).version, 1);
  await go('/admin/documents/send', s, send); assert.equal(D.document(d.id).status, 'withdrawn', 'a new copy replaces the one still waiting');
  const next = D.waitingFor(id)[0]; assert.equal((await go(`/admin/documents/${next.id}/remind`, s, {})).status, 302); assert.match(mails(id).at(-1).subject, /^Reminder/);
  assert.equal((await go(`/admin/documents/${next.id}/withdraw`, s, { reason: 'Mistake' })).status, 302);
  assert.equal((await go(`/account/documents/${next.id}`, session('customer', id))).status, 404); assert.throws(() => signNow(id, next), /not found/);
  assert.equal((await go(`/admin/documents/${next.id}/file`, s)).type, 'application/pdf');
  assert.equal((await go('/admin/documents/templates/site-visit/checked', s, { version: '2', lawyer: 'Law LLP' })).status, 302); assert.equal(D.template('site-visit').lawyer, 'Law LLP');
  assert.equal((await go('/admin/documents/templates/site-visit/rules', s, { event: 'none', audience: 'company', days: '0' })).status, 302); assert.throws(() => D.sendDocument({ id: 1, name: 'x' }, id, 'site-visit'), /not in use/);
});

test('a new version can go to everyone who does not have it, and old signatures stay valid', () => {
  const admin = staff('super'), id = customer('Hal New'), [d] = D.issueFor('signup', id); signNow(id, d);
  const t = D.template(d.slug); D.publishVersion(admin, d.slug, { version: t.version, title: t.title, body: `${t.body}\n\n## 16. New\n\nMore.` });
  const n = D.missingCount(D.template(d.slug)); assert.ok(n > 0); assert.equal(D.sendToMissing(admin, d.slug, 2), n); assert.equal(D.missingCount(D.template(d.slug)), 0);
  assert.ok(D.intact(D.document(d.id))); assert.ok(D.waitingFor(id).some((x) => x.slug === d.slug && x.version === 2));
});

test('time limits and reminders', () => {
  const id = customer('Ida Late'); run("UPDATE doc_kinds SET days=5 WHERE slug='loan-agreement'"); const [d] = D.issueFor('loan', id, LOAN, 'late');
  D.remindDue(); assert.equal(mails(id).length, 1, 'not yet');
  for (let i = 0; i < 5; i++) { run("UPDATE documents SET reminded_at='2020-01-01T00:00:00.000Z' WHERE id=?", d.id); D.remindDue(); }
  assert.equal(mails(id).length, 4, 'three reminders at most');
  setSetting('doc_remind_days', '0'); run("UPDATE documents SET reminders=0,due_at='2020-01-01T00:00:00.000Z' WHERE id=?", d.id); D.remindDue(); assert.equal(mails(id).length, 4);
  assert.equal(D.state(D.document(d.id)), 'expired'); assert.throws(() => signNow(id, d), /no longer/); assert.notEqual(D.issueFor('loan', id, LOAN, 'late')[0].id, d.id);
});

test('declining opens a ticket for the team', async () => {
  const id = customer('Jo Nope'), [d] = D.issueFor('signup', id), a = session('customer', id);
  assert.equal((await go(`/account/documents/${d.id}/decline`, a, { reason: '' })).status, 400);
  assert.equal((await go(`/account/documents/${d.id}/decline`, a, { reason: 'Clause 7 is unclear' })).to, '/account/documents');
  assert.equal(one('SELECT count(*) n FROM tickets WHERE customer_id=?', id).n, 1); assert.throws(() => signNow(id, d), /no longer/);
});

test('company: the signer gives their role', () => {
  const id = customer('Kim Boss', { company: 'Kim GmbH' }), [d] = D.issueFor('signup', id);
  assert.match(d.body, /Kim GmbH/); assert.throws(() => signNow(id, d, { capacity: '' }), /role/); signNow(id, d); assert.equal(D.signatureOf(d.id).capacity, 'Director');
});

test('names in any alphabet get a readable copy', async () => {
  assert.ok(pdfCanShow('Łukasz Żółć, Ελένη, Юрий')); assert.ok(!pdfCanShow('山田太郎')); assert.ok(!pdfCanShow('أحمد'));
  const id = customer('山田太郎'), [d] = D.issueFor('signup', id); signNow(id, d);
  const f = await documentFile(D.document(d.id), D.signatureOf(d.id)); assert.match(f.type, /text\/html/); assert.match(f.body, /山田太郎/);
});

test('the information download has the documents, and closing keeps only signed ones, away from new customers', async () => {
  const id = customer('Lu Close'), a = session('customer', id), [x, y] = D.issueFor('signup', id); signNow(id, x);
  const data = JSON.parse((await go('/account/data', a)).text); assert.equal(data.documents.length, 2); assert.ok(data.documents.some((d) => d.signature?.name === 'Lu Close'));
  const email = cust(id).email;
  assert.equal((await go('/account/close', a, { password: PASS, sure: 'on' })).status, 200); assert.equal(cust(id), undefined);
  assert.equal(D.document(y.id), undefined); assert.equal(D.document(x.id).customer_id, null); assert.ok(D.intact(D.document(x.id)));
  const next = customer('Mo Next'); assert.equal(D.libraryOf(next).length, 0);
  const s = session('admin', staff('super').id), r = await go(`/admin/documents?q=${encodeURIComponent(email)}`, s); assert.match(r.text, /Lu Close/); assert.match((await go(`/admin/documents/${x.id}`, s)).text, /account closed/);
});

test('investments and loans: sign-up documents first, then the agreement, and the money starts on signature', async () => {
  const helper = await (await import('./identity-helper.js')).identity(); helper.loadLists();
  const { connectPapers } = await import('../src/papers.js'), { links } = await import('../src/links.js'), v = await import('../src/invest.js'), { atomic, move, balance } = await import('../src/ledger.js');
  connectPapers(); for (const [k, x] of [['nowpayments_key', 'k'], ['money_on', '1'], ['invest_on', '1']]) setSetting(k, x);
  run("UPDATE plans SET data=json_set(data,'$.rate','5') WHERE slug='fixed-6'"); run('INSERT OR REPLACE INTO feeds(key,data,fetched) VALUES(?,?,?)', 'prices', JSON.stringify({ USDT: 1, BTC: 50000 }), now());
  const A = 'USDT:tron', id = customer('Nia Real', { totp: sec.newTotpSecret() }); atomic(() => move('deposit', 'test', randomUUID(), A, 2000000000n, [null, 'outside'], [id, 'available']));
  const join = () => v.join(id, { kind: 'fixed', slug: 'fixed-6', asset: A, amount: '600', id: randomUUID() });
  assert.throws(join, /Account agreement, Risk disclosure/); for (const d of D.waitingFor(id)) signNow(id, d);
  assert.throws(join, /identity check/); helper.approve(staff('admin', ['kyc_review']).id, id);
  const before = mails(id).length, x = join(); assert.equal(x.status, 'signing'); assert.equal(mails(id).length, before + 1, 'one email, not two');
  const [d] = D.waitingFor(id); assert.match(d.body, /600 USDT/); assert.match(d.body, /5% a year/);
  signNow(id, d); assert.equal(v.investment(x.id).status, 'active', 'it starts at once');
  const y = join(), [e] = D.waitingFor(id); v.cancelInvestment(id, y.id); assert.equal(D.document(e.id).status, 'withdrawn'); assert.equal(balance(id, A), 1400000000n);
  // Declined by mistake: the team sends the same text again for the same investment.
  const z = join(), [f] = D.waitingFor(id); D.declineDocument(cust(id), f.id, 'Oops', '::1'); assert.equal(links.signed('investment', z.id), false);
  const g = D.resendDocument({ id: 1, name: 'Sam' }, f.id); assert.throws(() => D.resendDocument({ id: 1, name: 'Sam' }, f.id), /newer copy/); signNow(id, g); assert.equal(v.investment(z.id).status, 'active');
});

test('the investment page leads to the agreement while it waits', async () => {
  const v = await import('../src/invest.js'), x = one("SELECT * FROM money_investments LIMIT 1"); assert.ok(x); const s = session('customer', x.customer_id);
  const y = v.join(x.customer_id, { kind: 'fixed', slug: 'fixed-6', asset: x.asset, amount: '500', id: randomUUID() }), r = await go(`/account/invest/${y.id}`, s);
  assert.equal(r.status, 200); assert.match(r.text, /Open the agreement/); assert.match((await go('/account/documents', s)).text, /Investment agreement/);
});
