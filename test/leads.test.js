/** Lead sources: supplier terms, the practice pilot, costs, where each detail came from, consent lists, partners and letting go. All people, companies and suppliers are invented, and nothing goes online. */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { start, licence } from './sales-helper.js';
process.env.LEAD_TIMEOUT_MS = '60';
const t = await start('leads'), { one, all, run, setting, setSetting, now } = t;
const L = await import('../src/lead-sources.js'), F = await import('../src/lead-facts.js'), P = await import('../src/partners.js'), C = await import('../src/crm.js'), O = await import('../src/outreach-gate.js'), I = await import('../src/outreach.js'), A = await import('../src/approvals.js'), G = await import('../src/go-live.js'), M = await import('../src/markets.js'), { addConnector } = await import('../src/connectors/index.js');
const boss = t.staff('Bea', [], 'super'), ruth = t.staff('Ruth', ['rules']), rolf = t.staff('Rolf', ['rules']), mia = t.staff('Mia', ['sales', 'sales_manage']), sam = t.staff('Sam', ['sales']);
after(t.stop);
const codes = (g) => g.reasons.map((r) => r.code), inDays = (n) => new Date(Date.now() + n * 864e5).toISOString(), today = now().slice(0, 10), person = (name) => one('SELECT * FROM crm_people WHERE name=?', name), mail = (p) => C.pointsOf(p.id).find((x) => x.kind === 'email')?.value;
const pick = async (source, kind, o = {}) => { const c = await L.search({ source, kind, key: Math.random().toString(36), ...o }, mia); return { c, list: L.results(c.id) }; };

let sample, register;
test('nobody without the permission gets in, and without practice or terms there is nothing to search', async () => {
  const tim = t.staff('Tim', ['tickets']); for (const u of ['', '/services', '/files', '/partners', '/costs', '/search/1']) assert.equal((await tim.go(`/admin/leads${u}`)).status, 403, u); for (const u of ['/services', '/files', '/partners', '/costs']) assert.equal((await sam.go(`/admin/leads${u}`)).status, 403, u); assert.equal((await sam.go('/admin/leads')).status, 200, 'sales staff may search'); assert.equal((await mia.go('/admin/supplier-terms')).status, 403);
  assert.equal((await mia.go('/admin/leads/practice', {})).status, 303); await mia.go('/admin/leads/practice', {}); assert.equal(L.sources().length, 2, 'starting twice adds nothing');
  sample = L.sources().find((s) => s.kind === 'supplier').source; register = L.sources().find((s) => s.kind === 'register').source; assert.equal(setting('sourcing_on'), '0');
});
test('the practice pilot: search, save, and see the source of each imported field', async () => {
  const r = await mia.go('/admin/leads/search', { source: sample, kind: 'people', words: 'adviser', key: 'k1' }); assert.equal(r.status, 303); const page = await mia.go(r.to); assert.match(page.text, /Tessa Marlow/); assert.match(page.text, /marked as banned/); assert.match(page.text, /With a real supplier, these would be needed first/);
  const list = L.results(r.to.split('/').pop()), tessa = list.find((x) => x.name === 'Tessa Marlow'), idris = list.find((x) => x.name === 'Idris Quill'), omar = list.find((x) => x.name === 'Omar Sample'), body = { pick: [tessa.id, idris.id, omar.id], want: ['email', 'phone'], line: 'partners' };
  const said = await mia.go(r.to, body); assert.match(said.text, /2 of 3 saved/); assert.equal(person('Omar Sample'), undefined, 'a banned country is never saved');
  assert.equal(L.spent(sample), 2, 'one credit for each address'); await mia.go(r.to, body); assert.equal(L.spent(sample), 2, 'pressing twice costs nothing more'); assert.equal(one("SELECT count(*) n FROM crm_people WHERE name='Tessa Marlow'").n, 1);
  const p = person('Tessa Marlow'), facts = F.factsOfPerson(p.id); assert.deepEqual([...new Set(facts.map((f) => f.field))].sort(), ['company', 'country', 'email', 'job', 'name', 'profile'], 'phone numbers are never bought'); for (const f of facts) { assert.ok(f.label && f.terms_id && f.call_id && f.got && f.keep_until && f.ref, f.field); assert.equal(f.used, 1); }
  assert.ok(F.factsOfCompany(p.company_id).some((f) => f.field === 'website')); const html = (await mia.go(`/admin/crm/people/${p.id}`)).text; assert.match(html, /Where each detail came from/); assert.match(html, /Practice supplier, terms version 1/); assert.match((await mia.go(`/admin/crm/companies/${p.company_id}`)).text, /Where each detail came from/);
  assert.ok(!all('SELECT value FROM lead_facts').some((x) => !x.value)); assert.match(t.db.prepare("SELECT value FROM lead_facts WHERE field='email'").get().value, /^enc1:/, 'addresses are stored encrypted');
  assert.equal(C.getDeal(C.openDeal(p.id).id).stage, 'new'); assert.throws(() => C.move(C.openDeal(p.id).id, 'talking', { admin: mia }), /may not contact/);
});
test('an address check is shown, and an address that does not work blocks contact', async () => {
  const { list, c } = await pick(sample, 'people', { country: 'FR' }); const [r] = await L.takeResults(c.id, [list[0].id], { want: ['email'] }, mia), p = C.getPerson(r.person), point = C.pointsOf(p.id).find((x) => x.kind === 'email');
  const html = (await mia.go(`/admin/crm/people/${p.id}`)).text; assert.match(html, /Check the email address with/); assert.equal((await mia.go(`/admin/leads/person/${p.id}`, { do: 'check', source: sample, point: point.id, key: 'c1' })).status, 303);
  assert.match((await mia.go(`/admin/crm/people/${p.id}`)).text, /it does not work/); assert.ok(codes(O.mayContact(C.openDeal(p.id).id, 'email')).includes('bad_address'));
  assert.equal((await mia.go(`/admin/leads/person/${person('Tessa Marlow').id}`, { do: 'check', source: sample, point: point.id, key: 'c2' })).status, 404); assert.equal((await t.staff('Tom', ['tickets']).go(`/admin/leads/person/${p.id}`, { do: 'fill', source: sample, want: 'email', key: 'c3' })).status, 403);
});
test('invented answers never go into the record of a real person', async () => {
  const real = C.addPerson({ name: 'Tessa Marlow', phone: '+44 20 7946 0001', country: 'GB', audience: 'adviser', source: 'Fair', line: 'partners' }); await assert.rejects(L.fillIn(real.id, sample, ['email'], 'x1', mia), /only works on practice records/);
  const c = C.companyFor('Lindenhof Beratung', { country: 'DE', source: 'Fair' }), { list, c: call } = await pick(register, 'companies', { country: 'DE' }); await L.takeResults(call.id, list.map((x) => x.id), {}, mia);
  const facts = F.factsOfCompany(c); assert.equal(facts.find((f) => f.field === 'name').used, 0, 'our own value stays'); assert.ok(facts.find((f) => f.field === 'number')); await assert.rejects(L.search({ source: register, kind: 'people', key: 'x2' }, mia), /do not allow/);
  C.forgetOne(C.getPerson(real.id));
});

const terms = (o = {}) => ({ name: 'Sample Data Ltd', kind: 'supplier', link: 'https://supplier.example/terms', read_on: today, uses: ['companies', 'people', 'fill'], use_email: 'yes', keep_days: '90', approval: 'Letter of 1 December, folder 4', valid_to: inDays(300).slice(0, 10), ...o });
let real;
test('terms need every detail and a second person, and a confirmed version never changes', async () => {
  for (const o of [{ name: '' }, { link: 'their site' }, { read_on: inDays(3).slice(0, 10) }, { uses: [] }, { keep_days: '' }, { keep_days: '0' }, { approval: '' }, { valid_to: '2020-01-01' }, { kind: 'register' }, { connector: 'sample-people' }]) assert.equal((await ruth.go('/admin/supplier-terms', terms(o))).status, 400, JSON.stringify(o));
  assert.equal((await ruth.go('/admin/supplier-terms', terms())).status, 303); const x = L.termsList().find((s) => s.name === 'Sample Data Ltd'); real = x.source; assert.equal(L.sourceWaits(real), 'This source has no confirmed terms.');
  assert.equal((await ruth.go(`/admin/supplier-terms/${x.id}`, { do: 'confirm' })).status, 403); assert.equal((await rolf.go(`/admin/supplier-terms/${x.id}`, { do: 'confirm' })).status, 303); assert.throws(() => run('UPDATE data_sources SET keep_days=999 WHERE id=?', x.id)); assert.throws(() => run('DELETE FROM data_sources WHERE id=?', x.id));
  assert.match(L.sourceWaits(real), /not live yet/); for (const u of ['', `?from=${x.id}`]) { const r = await ruth.go(`/admin/supplier-terms${u}`); assert.equal(r.status, 200); assert.ok(!/undefined|\[object/.test(r.text)); }
});
const file = (sheet, o = {}) => ({ kind: 'file', source: real, line: 'partners', sheet, ...o }), sheet = 'name,email,company,country,job\nVera Vale,vera@vale.example,Vale Advisers,Germany,Director\nIvo Iron,ivo@iron.example,Iron Ltd,Italy,Owner\nQuin Quay,quin@quay.example,Quay,Qatar,Owner\n,,Only Firm,Germany,\n';
test('real outside data comes in only after Go live, a licence and a lawyer\'s approval', async () => {
  assert.throws(() => L.importList(file(sheet), mia), /not live yet/); const sw = () => G.preview().switches.find((s) => s.key === 'sourcing_on'); assert.equal(sw().on, false);
  const r = M.readLicence(licence('DE', ['outreach'])); M.recordLicence(r.value, ruth); assert.equal(sw().on, true); G.goLive(boss, G.seen(G.preview())); assert.equal(setting('sourcing_on'), '1');
  const n = L.importList(file(sheet), mia); assert.equal(n.fresh, 0); assert.equal(n.companies, 1); assert.match(n.bad.join(), /No lawyer's approval/); assert.match(n.bad.join(), /Qatar is marked as banned/);
  const rule = A.saveRule({ effect: 'allow', product: 'partners', audiences: ['adviser'], countries: ['DE'], channels: ['email'], consent: '0', lawyer: 'Sample Lawyer', document: 'Memo 2', from: '2026-01-01', to: '2099-12-31', reason: 'Memo says yes' }, ruth); A.confirmRule(rule.id, rolf);
  assert.equal(L.importList(file(sheet), mia).fresh, 1); assert.equal(L.importList(file(sheet), mia).found, 1); assert.throws(() => L.importList(file('name,email,agreed\nA B,a@b.example,email'), mia), /cannot give consent/); assert.throws(() => L.importList(file(sheet, { line: 'investments' }), mia), /only for companies and advisers/);
  assert.equal((await mia.go('/admin/leads/files', file(sheet))).status, 200); assert.equal((await mia.go('/admin/leads/files', file(sheet, { source: sample }))).status, 400);
});
test('what the supplier allows counts on top of the lawyer\'s rule, in every new version', () => {
  const p = person('Vera Vale'), d = C.openDeal(p.id); run("UPDATE crm_deals SET owner_kind='person',owner_id=? WHERE id=?", sam.id, d.id);
  const c = A.saveCopy({ name: 'Partner note', product: 'partners', language: 'en', text: 'Hello {{name}}, may we talk about a partnership?' }, ruth).copy; A.reviewCopy(c.id, true, rolf); const actor = { kind: 'person', id: sam.id }, check = (ch = 'email', o = {}) => codes(O.mayContact(d.id, ch, null, c.text, { actor, ...o }));
  assert.deepEqual(check(), [], 'the lawyer and the supplier both allow it'); assert.ok(check('linkedin').includes('no_address'));
  const wait = I.prepare({ deal: d.id, channel: 'email', copyId: c.id, key: 'lead-1', actor }); assert.ok(wait.item);
  const v2 = L.saveTerms(terms({ source: real, use_email: 'consent' }), ruth); assert.deepEqual(check(), [], 'an unconfirmed version changes nothing'); L.confirmTerms(v2.id, rolf); assert.deepEqual(check(), ['consent'], 'the supplier asks for consent');
  C.addConsent(p.id, { channel: 'email', purpose: 'partners', words: 'You may write to me', place: 'Sample fair', proof: 'Note 3' }, sam); assert.deepEqual(check(), []);
  const v3 = L.saveTerms(terms({ source: real, use_email: 'no' }), ruth); L.confirmTerms(v3.id, rolf); assert.deepEqual(check(), ['source_use']); F.ownAddresses(p.id, [C.pointCode('email', 'vera@vale.example')]); assert.deepEqual(check(), [], 'the person gave us the address themselves');
  run('UPDATE lead_facts SET ours=NULL WHERE person_id=?', p.id); const v4 = L.saveTerms(terms({ source: real }), ruth); L.confirmTerms(v4.id, rolf); assert.deepEqual(check(), []); assert.deepEqual(check('email', { at: inDays(301) }).filter((x) => x.startsWith('source')), ['source_terms', 'source_keep']);
  assert.deepEqual(codes(O.mayContact(C.openDeal(person('Tessa Marlow').id).id, 'email')).includes('practice'), true);
});
test('an opt-out counts for data that comes later, also after the person was deleted', async () => {
  const p = C.addPerson({ name: 'Nora No', email: 'nora@no.example', country: 'DE', source: 'Fair' }); C.optOut(p.id); C.forgetOne(C.getPerson(p.id)); const n = L.importList(file('name,email,country\nNora No,nora@no.example,DE\n'), mia); assert.match(n.bad[0], /asked us not to contact/); assert.equal(person('Nora No'), undefined);
  const { suppress } = await import('../src/suppression.js'); suppress('email', 'jonas.feldrand@lindenhof-beratung.example', { reason: 'Stop', source: 'test' }); const { c, list } = await pick(sample, 'people', { country: 'DE', words: 'Jonas' }), [r] = await L.takeResults(c.id, [list[0].id], { want: ['email'] }, mia);
  assert.equal(r.saved, false); assert.match(r.said, /not saved/); assert.equal(person('Jonas Feldrand'), undefined);
});

let live = { asked: 0, mode: 'ok' };
test('a request is limited, stopped and never paid twice, and one broken supplier does not stop another', async () => {
  addConnector({ key: 'test-supplier', name: 'Test', kind: 'supplier', practice: false, can: ['people', 'fill'], cost: (job) => (job === 'fill' ? 4 : 0), search: async () => ({ rows: [{ ref: 'a1', name: 'Rob\u202E Row <b>', company: 'Row Ltd', country: 'DE', website: 'javascript:alert(1)' }, { ref: 'a2', name: 'Sue Sill', company: 'Sill Ltd', country: 'DE' }, { ref: 'a3', name: 'Tim Tor', country: 'Nowhere' }], credits: 0 }),
    fill: async ({ ref }) => { live.asked++; if (live.mode === 'slow') await new Promise((r) => setTimeout(r, 200)); if (live.mode === 'refuse') throw Object.assign(new Error('No such person'), { refused: true }); return { fields: { email: `${ref}@row.example`, phone: 'call me' }, credits: 3 }; } });
  const x = L.saveTerms(terms({ name: 'Wired Data Ltd', connector: 'test-supplier' }), ruth); L.confirmTerms(x.id, rolf); const s = x.source, { c, list } = await pick(s, 'people'); const rob = list[0]; assert.ok(!/\u202E/.test(rob.name)); assert.equal(rob.website, '');
  const none = await L.takeResults(c.id, [rob.id], { want: ['email'] }, mia); assert.match(none[0].said, /0 are left/, 'without a limit nothing can be spent'); assert.equal(live.asked, 0); L.setLimit(s, 10, mia);
  const both = await Promise.allSettled([1, 2].map(() => L.fillIn(none[0].person ?? person(rob.name).id, s, ['email'], 'same', mia))); assert.equal(both.filter((r) => r.status === 'fulfilled').length, 1); assert.equal(live.asked, 1); assert.equal(L.spent(s), 3); assert.equal(mail(person(rob.name)), 'a1@row.example');
  const gone = await L.takeResults(c.id, [list[2].id], {}, mia); assert.match(gone[0].said, /country is not known/);
  const [sue] = await L.takeResults(c.id, [list[1].id], {}, mia); live.mode = 'refuse'; await assert.rejects(L.fillIn(sue.person, s, ['email'], 'r1', mia), /No such person/); assert.equal(L.spent(s), 3, 'a refusal is free');
  live.mode = 'slow'; await assert.rejects(L.fillIn(sue.person, s, ['email'], 'r2', mia), /too long/); assert.equal(L.spent(s), 7, 'it may have been charged'); await assert.rejects(L.fillIn(sue.person, s, ['email'], 'r3', mia), /3 are left/);
  assert.equal(all("SELECT 1 FROM audit WHERE action='A lead source has used 80% of its limit'").length, 0); L.setLimit(s, 14, mia); live.mode = 'ok'; await L.fillIn(sue.person, s, ['email'], 'r4', mia); assert.equal(L.spent(s), 10); C.pointsOf(sue.person).forEach((q) => run('DELETE FROM crm_points WHERE id=?', q.id)); L.setLimit(s, 16, mia); await L.fillIn(sue.person, s, ['email'], 'r5', mia); assert.equal(L.spent(s), 13); assert.equal(all("SELECT 1 FROM audit WHERE action='A lead source has used 80% of its limit'").length, 1);
  L.setLimit(s, 100, mia); C.pointsOf(sue.person).forEach((q) => run('DELETE FROM crm_points WHERE id=?', q.id)); live.mode = 'refuse'; for (const k of ['f1', 'f2', 'f3']) await assert.rejects(L.fillIn(sue.person, s, ['email'], k, mia)); assert.match(L.sourceWaits(s), /Three requests in a row/); assert.equal(L.sourceWaits(real), '');
  assert.equal((await mia.go('/admin/leads/costs', { source: s, do: 'start' })).status, 303); assert.equal(L.sourceWaits(s), ''); O.stopNow('all', 'Test stop', 'Mia'); assert.match(L.sourceWaits(s), /Outreach is stopped/); O.restart(O.stops()[0].id, 'fine', 'Mia');
  run("INSERT INTO lead_calls(key,source,terms_id,job,state,credits,at) VALUES('open',?,?,'fill','asking',4,?)", s, x.id, now()); assert.equal(L.leadsRestart(), 1); assert.equal(one("SELECT state FROM lead_calls WHERE key='open'").state, 'unknown');
});

test('a list from an event keeps the consent for each channel, and never revives an opt-out', async () => {
  const b = { kind: 'event', place: 'Sample Fair, Berlin', held: '2026-12-01', words: 'Whitmore may contact me about partnerships.', proof: 'Cards, folder 12', line: 'partners', audience: 'adviser', sheet: 'name;email;phone;country;agreed;date\nEda Event;eda@event.example;+49 171 3920050;Germany;email, linkedin;\nVera Vale;vera@vale.example;;Germany;;2026-12-02\nBen Bad;ben@bad.example;;Germany;fax;\nCal Card;cal@card.example;;Germany;email;2099-01-01\nNora No;nora@no.example;;Germany;email;\n' };
  assert.equal((await mia.go('/admin/leads/files', { ...b, proof: '' })).status, 400); assert.equal(person('Eda Event'), undefined, 'nothing is half saved'); const r = await mia.go('/admin/leads/files', b); assert.match(r.text, /1 people added, 1 found again, 0 companies, 2 consents saved, 3 rows skipped/);
  const eda = person('Eda Event'), list = all('SELECT * FROM consents WHERE person_id=? ORDER BY id', eda.id); assert.deepEqual(list.map((c) => [c.channel, c.purpose, c.given.slice(0, 10), c.place, c.words, c.proof]), ['email', 'linkedin'].map((c) => [c, 'partners', '2026-12-01', 'Sample Fair, Berlin', b.words, b.proof]));
  await mia.go('/admin/leads/files', b); assert.equal(one('SELECT count(*) n FROM consents WHERE person_id=?', eda.id).n, 2, 'a second upload adds no second consent'); assert.ok(F.factsOfPerson(person('Vera Vale').id).find((f) => f.field === 'email' && f.source).ours, 'Vera gave us the address herself'); assert.equal(person('Nora No'), undefined);
  assert.equal(C.crmData('eda@event.example')[0].gathered.find((g) => g.detail === 'Email').came_from, 'Sample Fair, Berlin');
});
test('a partner needs an agreement and a checked licence, and links are counted without a reward', async () => {
  const b = { name: 'Alp Advisers', country: 'CH', regulator: 'Sample Regulator', number: 'SAMPLE-7', evidence: 'https://register.example/7', checked: '1' }; assert.equal((await mia.go('/admin/leads/partners', { ...b, checked: '' })).status, 400); assert.equal((await mia.go('/admin/leads/partners', { ...b, country: 'QA' })).status, 400); assert.equal((await mia.go('/admin/leads/partners', b)).status, 303);
  const p = P.partners()[0], share = { kind: 'partner', partner: p.id, held: today, words: 'You may pass on my details', proof: 'Partner form', line: 'partners', audience: 'adviser', sheet: 'name,email,country,agreed\nSia Shared,sia@shared.example,Switzerland,email' }; assert.match(P.partnerWaits(p), /no written agreement/); assert.equal(P.partnerLink(p), ''); assert.throws(() => L.importList(share, mia), /no written agreement/);
  assert.equal((await mia.go('/admin/leads/partners', { ...b, id: p.id, agreement: 'Contract 7', agreed_on: today })).status, 303); const q = P.getPartner(p.id), url = new URL(P.partnerLink(q)); assert.equal(L.importList(share, mia).consents, 1); assert.match(P.partnerWaits(q, inDays(366)), /Check it again/);
  await fetch(`${t.base}/${url.search}`, { headers: { accept: 'text/html', 'user-agent': 'Mozilla/5.0 Firefox/140' } }); assert.equal(P.came(q.code).visits, 1); P.endPartner(q.id, 'Contract over', mia); assert.equal(P.partnerLink(P.getPartner(q.id)), '');
  const eda = person('Eda Event'); assert.equal((await mia.go('/admin/leads/referral', { person: eda.id })).status, 409); run('UPDATE crm_people SET customer_id=? WHERE id=?', t.customer({ email: 'eda@event.example' }), eda.id); assert.equal((await mia.go('/admin/leads/referral', { person: eda.id })).status, 303); assert.match(P.referral(eda.id).link, /utm_campaign=friend-/); assert.match((await mia.go('/admin/leads/partners')).text, /Nothing is paid/);
});
test('merging keeps the limits of a source, unless we had the address ourselves', () => {
  L.importList(file('name,email,country\nMax Merge,max@merge.example,DE\nMia Mix,mix@merge.example,DE\n'), mia); const [a, b] = ['Max Merge', 'Mia Mix'].map(person), own = C.addPerson({ name: 'Maximilian Merge', email: 'max@merge.example', source: 'Fair' }), other = C.addPerson({ name: 'Mia Mixer', phone: '+49 171 3920060', source: 'Fair' });
  C.merge(own.id, a.id, mia); assert.ok(F.factsOfPerson(own.id).find((f) => f.field === 'email').ours); C.merge(other.id, b.id, mia); const f = F.factsOfPerson(other.id).find((x) => x.field === 'email'); assert.equal(f.ours, null); assert.equal(f.used, 1);
});
test('details go when their time is over; people we know stay, and people known only from a source go', () => {
  L.importList(file('name,email,company,country,job\nTia Time,tia@time.example,Time GmbH,DE,Owner\n'), mia); const tia = person('Tia Time'), vera = person('Vera Vale'); assert.ok(tia.company_id && vera.job); assert.equal(L.leadsDue(inDays(20)), null, 'nothing is due yet');
  const v = L.saveTerms(terms({ source: real, keep_days: '30' }), ruth); L.confirmTerms(v.id, rolf); const n = L.leadsDue(inDays(31)); assert.ok(n.people >= 1); assert.equal(person('Tia Time'), undefined); assert.equal(one("SELECT 1 FROM crm_companies WHERE name='Time GmbH'"), undefined);
  const after = person('Vera Vale'); assert.equal(after.job, '', 'the job came only from the supplier'); assert.equal(mail(after), 'vera@vale.example', 'she gave us the address herself'); assert.equal(one('SELECT count(*) n FROM lead_facts WHERE source=?', real).n, 0);
  L.endTerms(v.id, 'Contract over', ruth); assert.match(L.sourceWaits(real), /no confirmed terms/);
});
test('every page opens, and removing the practice data leaves nothing of it', async () => {
  const call = one("SELECT id FROM lead_calls WHERE job='people' AND state='done' ORDER BY id DESC").id; for (const u of ['', `/search/${call}`, '/search/999', '/files', '/files?kind=partner', '/files?kind=file', '/partners', '/partners?from=1', '/costs']) { const r = await mia.go(`/admin/leads${u}`); assert.equal(r.status, 200, u); assert.ok(!/undefined|\[object|NaN/.test(r.text), u); }
  assert.equal(person('Tessa Marlow'), undefined, 'the practice terms allow 30 days'); const { c, list } = await pick(sample, 'people', { country: 'GB' }); await L.takeResults(c.id, list.map((x) => x.id), { want: ['email'] }, mia); assert.ok(person('Tessa Marlow')); run("INSERT INTO crm_events(person_id,kind,body,created) VALUES(?,'note','x',?)", person('Tessa Marlow').id, now()); for (const s of [sample, register]) assert.equal((await mia.go('/admin/leads/costs', { source: s, do: 'remove', sure: '1' })).status, 303);
  for (const x of ['Tessa Marlow', 'Idris Quill', 'Joan Farrow']) assert.equal(person(x), undefined, x); assert.equal(one("SELECT count(*) n FROM crm_companies WHERE source LIKE 'Practice%'").n, 0); assert.ok(one("SELECT 1 FROM crm_companies WHERE name='Lindenhof Beratung'"), 'our own record stays');
  G.closeAll(boss); assert.equal(setting('sourcing_on'), '0'); assert.equal((await mia.go('/admin/crm/import')).status, 200); setSetting('sourcing_on', '0');
});
