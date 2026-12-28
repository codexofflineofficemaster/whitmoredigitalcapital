/** Finding companies without a paid service: the map, the company register, the web search with AI, and reading a company's own website. Every answer is played back, and nothing goes online. */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './sales-helper.js';
import { openEverywhere } from './licence-helper.js';
const t = await start('free'), { one, all, run, setSetting } = t, real = globalThis.fetch, asked = [];
let answers = {};
globalThis.fetch = async (u, o = {}) => { const url = new URL(u); if (url.hostname === '127.0.0.1') return real(u, o); asked.push({ host: url.hostname, query: url.searchParams, body: String(o.body || '') }); const a = answers[url.hostname]; if (a === undefined) throw new Error(`unexpected ${url.hostname}`); return new Response(JSON.stringify(a), { status: 200 }); };
const L = await import('../src/lead-sources.js'), C = await import('../src/crm.js'), A = await import('../src/approvals.js'), F = await import('../src/lead-facts.js'), S = await import('../src/site-reader.js'), W = await import('../src/connectors/web-search.js'), O = await import('../src/connectors/openstreetmap.js'), { useReader } = await import('../src/connectors/website.js'), { firstName } = await import('../src/inbox.js'), { fill } = await import('../src/sales-mail.js'), { mayContact } = await import('../src/outreach-gate.js'), { used, during } = await import('../src/ai-usage.js');
const boss = t.staff('Bea', [], 'super'), ruth = t.staff('Ruth', ['rules']), rolf = t.staff('Rolf', ['rules']), mia = t.staff('Mia', ['sales', 'sales_manage']), sam = t.staff('Sam', ['sales']), kim = t.staff('Kim', ['sales']);
after(async () => { globalThis.fetch = real; await t.stop(); });
const src = (k) => L.freeSources().find((s) => s.c.key === k), url = '/admin/leads/services/free';

test('the free sources are set up in one step, and a second person confirms them', async () => {
  assert.match((await sam.go('/admin/leads')).text, /No source is ready yet/);
  assert.equal((await mia.go(url, { do: 'terms', read: '1' })).status, 403); assert.equal((await ruth.go(url, { do: 'terms' })).status, 400); assert.equal((await ruth.go(url, { do: 'terms', read: '1' })).status, 303);
  assert.equal(L.freeSources().filter((s) => s.wait).length, 4); assert.equal(src('gleif').limits.credits, L.FREE_MONTH); const ids = L.freeSources().map((s) => s.wait.id);
  assert.equal((await ruth.go(url, { do: 'confirm', terms: ids })).status, 403); assert.equal((await rolf.go(url, { do: 'confirm', terms: ids.slice(1) })).status, 409); assert.equal((await rolf.go(url, { do: 'confirm', terms: ids })).status, 303); assert.ok(L.freeSources().every((s) => s.agreed && !s.on));
  await assert.rejects(L.search({ source: src('gleif').source, kind: 'companies', country: 'DE', company: 'x', key: 'a' }, sam), /not live yet/); setSetting('sourcing_on', '1'); assert.ok(src('gleif').on && src('openstreetmap').on && src('website').on); assert.match(src('web').own, /switched off/); assert.equal(src('web').on, false);
  const page = (await sam.go('/admin/leads')).text; assert.match(page, /OpenStreetMap/); assert.match(page, /Law firms/); assert.doesNotMatch(page, /Web search with AI/);
});
test('the map search asks safely, saves a company, and finds the office on its website', async () => {
  const q = O.question({ country: 'DE', city: 'Köln"];node(1);out;', trade: 'adviser' }); assert.ok(!q.includes('Köln"]')); assert.match(q, /area\["ISO3166-1"="DE"\]/); assert.match(q, /office"="financial_advisor/);
  answers = { 'overpass-api.de': { elements: [{ type: 'node', id: 1, tags: { name: 'Muster Beratung GmbH', website: 'https://www.muster.example', office: 'financial_advisor' } }, { type: 'node', id: 2, tags: { name: 'Zweite Beratung', 'contact:email': 'anna.schmidt@zweite.example', website: 'http://zweite.example' } }, { type: 'way', id: 3, tags: { name: 'Dritte Beratung', email: 'info@dritte.example' } }, { type: 'node', id: 4, tags: {} }] } };
  assert.equal((await sam.go('/admin/leads/search', { source: src('openstreetmap').source, kind: 'companies', country: 'DE', trade: 'adviser', key: 'n1' })).status, 400, 'a city is needed');
  const r = await sam.go('/admin/leads/search', { source: src('openstreetmap').source, kind: 'companies', country: 'DE', trade: 'adviser', city: 'Köln', key: 'k1' }); assert.equal(r.status, 303); const page = await sam.go(r.to); assert.match(page.text, /Muster Beratung GmbH/); assert.match(page.text, /OpenStreetMap contributors/); assert.equal((await kim.go(r.to)).text.includes('Muster'), false);
  const list = L.results(r.to.split('/').pop()); assert.equal(list.length, 3); let read = 0; useReader(async (w) => { read++; return w.includes('muster') ? { email: 'info@muster.example' } : { email: '', why: 'No general address stands on the website.' }; });
  // Without a licence and the lawyer's approval only the company itself is saved.
  let said = await sam.go(r.to, { pick: list.map((x) => x.id), want: 'office', line: 'partners', mine: '1' }); assert.match(said.text, /3 of 3 saved/); assert.match(said.text, /was not looked up/); assert.equal(read, 0); assert.equal(one('SELECT count(*) n FROM crm_people').n, 0);
  const firm = one("SELECT * FROM crm_companies WHERE name LIKE 'Muster%'"); assert.match((await sam.go('/admin/crm/companies')).text, /Muster/, 'sales staff see a company that nobody works with');
  await openEverywhere(); A.confirmRule(A.saveRule({ effect: 'allow', product: 'partners', audiences: ['adviser'], countries: ['DE'], channels: ['email'], consent: '0', lawyer: 'Sample', document: 'Memo', from: '2026-01-01', to: '2099-12-31', reason: 'Sample' }, ruth).id, rolf);
  said = await sam.go(r.to, { pick: list.map((x) => x.id), want: 'office', line: 'partners', mine: '1' }); assert.match(said.text, /Found: info@muster.example/); assert.match(said.text, /Found: info@dritte.example/); assert.match(said.text, /No general address/); assert.equal(read, 2);
  const p = one("SELECT * FROM crm_people WHERE name='Muster Beratung GmbH (office)'"), d = C.openDeal(p.id); assert.equal(d.owner_id, sam.id); assert.equal(p.company_id, firm.id); assert.equal(p.audience, 'adviser'); assert.equal(firstName(p.name), ''); assert.equal(fill('Hello {{name}}, x', p), 'Hello, x');
  assert.equal(F.factsOfPerson(p.id).find((f) => f.field === 'email').label, 'Company websites'); assert.equal(all("SELECT p.id FROM crm_points q JOIN crm_people p ON p.id=q.person_id WHERE q.source LIKE '%'").length, 2, "anna's own address is not taken");
  assert.equal((await kim.go(`/admin/crm/companies/${firm.id}`)).status, 404, 'now a colleague works with them'); setSetting('outreach_on', '1'); const g = mayContact(d.id, 'email', null, undefined, { actor: { kind: 'person', id: sam.id }, save: false }); assert.deepEqual(g.reasons.map((x) => x.code), ['text'], 'only the words are missing');
  await sam.go(r.to, { pick: list[0].id, want: 'office', line: 'partners' }); assert.equal(read, 2, 'nothing is read twice');
});
test('the company register gives names and numbers, and a company page can look up its office', async () => {
  answers = { 'api.gleif.org': { data: [{ id: 'LEI1', attributes: { entity: { legalName: { name: 'NORDLICHT CAPITAL GMBH' }, status: 'ACTIVE', category: 'GENERAL', legalAddress: { city: 'HAMBURG', country: 'DE' } } } }, { id: 'LEI2', attributes: { entity: { legalName: { name: 'Hans Beispiel' }, status: 'ACTIVE', category: 'SOLE_PROPRIETOR', legalAddress: { country: 'DE' } } } }] } };
  const c = await L.search({ source: src('gleif').source, kind: 'companies', country: 'DE', company: 'Nordlicht', key: 'g1' }, sam), [r, ...rest] = L.results(c.id); assert.equal(rest.length, 0, 'one person trading alone is a private person'); assert.equal(r.name, 'Nordlicht Capital Gmbh'); assert.equal(asked.at(-1).query.get('filter[entity.legalAddress.country]'), 'DE');
  const [s] = await L.takeResults(c.id, [r.id], { line: 'company', want: ['office'] }, sam); assert.match(s.said, /not looked up/); const page = `/admin/crm/companies/${s.company}`; assert.match((await sam.go(page)).text, /LEI LEI1/);
  A.confirmRule(A.saveRule({ effect: 'allow', product: 'company', audiences: ['company'], countries: ['DE'], channels: ['email'], consent: '0', lawyer: 'Sample', document: 'Memo', from: '2026-01-01', to: '2099-12-31', reason: 'Sample' }, ruth).id, rolf);
  assert.match((await sam.go(page, { do: 'office', line: 'company' })).text, /do not know the website/); run("UPDATE crm_companies SET website='https://muster.example/n' WHERE id=?", s.company); assert.match((await sam.go(page, { do: 'office', line: 'company' })).text, /Found: info@muster.example/);
});
test('the web search with AI has a price, a limit and no people', () => {
  for (const [k, v] of Object.entries({ anthropic_on: '1', anthropic_key: 'x', anthropic_model: 'm', job_sales_provider: 'anthropic', anthropic_price_in: '3', anthropic_price_out: '15' })) setSetting(k, v);
  run("INSERT INTO ai_roles(role,live,provider,budget,updated) VALUES('researcher',1,'',500,?)", t.now()); assert.match(src('web').own, /web search costs/); setSetting('anthropic_price_web', '10'); assert.equal(src('web').own, ''); assert.ok(src('web').on);
  during({ role: 'researcher' }, () => used('anthropic', 'm', 1000, 100, 3)); assert.equal(one("SELECT cost FROM ai_usage WHERE role='researcher'").cost.toFixed(2), '3.45');
  const q = W.question({ country: 'DE', city: 'Berlin', trade: 'it', words: 'family\n"offices"' }); assert.match(q, /Germany/); assert.match(q, /Never list a private person/);
  const rows = W.readList('Here: {"companies":[{"name":"A One","website":"https://www.a-one.example/about","city":"Berlin","what":"funds"},{"name":"A One again","website":"a-one.example"},{"name":"Page","website":"https://facebook.com/x"},{"name":"No site"}]}', 'DE'); assert.deepEqual(rows.map((r) => r.website), ['https://a-one.example']); assert.throws(() => W.readList('sorry', 'DE'));
});
test('reading a website: polite, only general addresses, and nothing when it says no', async () => {
  const site = (pages) => async (u) => { const p = new URL(u).pathname, x = pages[p]; if (x === undefined) throw new Error('The website answered with error 404.'); if (x instanceof Error) throw x; return x; }, go = (pages, w = 'https://www.firm.example') => S.readOffice(w, { read: site(pages) });
  assert.equal((await go({ '/': '<a href="/kontakt">Kontakt</a> max.muster@firm.example', '/kontakt': 'Schreiben Sie an <a href="mailto:info&#64;firm.example">uns</a>' })).email, 'info@firm.example');
  assert.match((await go({ '/': 'max.muster@firm.example info@agency.example' })).why, /No general address/); assert.match((await go({ '/robots.txt': 'User-agent: *\nDisallow: /', '/': 'info@firm.example' })).why, /does not let programs/);
  assert.match((await go({ '/': 'info@firm.example <a href="/impressum">Impressum</a>', '/impressum': 'Der Nutzung der Kontaktdaten zur Übersendung von nicht ausdrücklich angeforderter Werbung wird hiermit widersprochen.' })).why, /does not want advertising/);
  assert.match((await go({ '/robots.txt': new Error('The website answered with error 503.'), '/': 'info@firm.example' })).why, /could not be reached/); assert.equal((await go({ '/robots.txt': 'User-agent: BadBot\nDisallow: /\n\nUser-agent: *\nDisallow: /private\nAllow: /', '/': 'office@firm.example' })).email, 'office@firm.example');
  assert.equal(S.allowed('User-agent: *\nDisallow: /*.php$\nDisallow: /a\nAllow: /a/b', '/a/b/c'), true); assert.equal(S.allowed('User-agent: *\nDisallow: /*.php$', '/x.php'), false); assert.equal(S.isGeneral('info.de@x.example'), true); assert.equal(S.isGeneral('anna@x.example'), false);
});
