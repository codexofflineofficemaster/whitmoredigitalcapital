import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'wdc-s-'));
const { app } = await import('../src/app.js');
const { one, all, run, setSetting, setting, now } = await import('../src/db.js');
const { checkClaims, checkOthers } = await import('../src/claims.js');
const { REGIONS } = await import('../src/defaults.js');
const { publicPages, search } = await import('../src/pages.js');
const { RULES, CURRENCY, STANCES, slugOf } = await import('../src/countries.js');
const { DRAFTS } = await import('../src/country-drafts.js');
const T = await import('../src/tracking.js');
const { invite } = await import('../src/admin.js');
const { SITE_URL } = await import('../src/env.js');
const sec = await import('../src/security.js');
let server, base, boss;
const client = () => {
  const jar = {};
  return async (url, body) => {
    const r = await fetch(base + url, { method: body ? 'POST' : 'GET', redirect: 'manual', headers: { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '), ...(body ? { origin: base } : {}) }, body: body && new URLSearchParams(body) });
    for (const c of r.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split('='); if (v) jar[k] = v; else delete jar[k]; }
    return { status: r.status, to: r.headers.get('location'), text: await r.text() };
  };
};
async function newAdmin(email, role, perms = []) {
  const c = client(), id = Number(run('INSERT INTO admins(email,name,role,perms,created) VALUES(?,?,?,?,?)', email, 'Admin', role, JSON.stringify(perms), now()).lastInsertRowid), u = new URL(invite(id));
  const secret = (await c(u.pathname + u.search, { password: 'another long phrase' })).text.match(/name="secret" value="([^"]+)"/)[1];
  assert.equal((await c('/admin/enrol', { secret, code: sec.totpNow(sec.unseal(secret)) })).to, '/admin'); return c;
}
before(async () => { server = app.listen(0); await new Promise((r) => server.once('listening', r)); base = `http://localhost:${server.address().port}`; boss = await newAdmin('boss@example.com', 'super'); });
after(() => server.close());
const data = (html) => [...html.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => JSON.parse(m[1]));

test('questions: the starting text passes the wording check, and each page leads with its short answer', async () => {
  const c = client(), list = all('SELECT * FROM answers'); assert.equal(list.length, 23);
  for (const a of list) {
    assert.deepEqual(checkClaims(a.question, a.short, a.body), [], a.slug);
    const n = a.short.split(/\s+/).length; assert.ok(n >= 20 && n <= 60, `${a.slug} ${n}`);
    const r = await c(`/answers/${a.slug}`); assert.equal(r.status, 200, a.slug); assert.ok(r.text.indexOf('Short answer.') < r.text.indexOf('<h2'), a.slug);
    assert.equal(data(r.text)[0].mainEntity[0].name, a.question); assert.ok(!data(r.text)[0].author, 'no author is made up');
    for (const p of a.related.split(/,\s*/)) assert.equal((await c(p)).status, 200, `${a.slug} ${p}`);
  }
  assert.equal((await c('/answers/none')).status, 404); assert.ok(search('liquidation price').some((r) => r.path === '/answers/liquidation-price'));
});
test('countries: a page for each country whose rules were checked, and none claims a licence', async () => {
  const c = client(), codes = Object.values(REGIONS).flat(), offered = new Set(publicPages().map((p) => p.path)), map = (await c('/sitemap.xml')).text;
  for (const x of codes) {
    assert.ok(CURRENCY[x], x); const u = `/countries/${slugOf(x)}`, r = await c(u), good = !!RULES[x] && RULES[x].stance !== 'barred';
    if (!RULES[x]) { assert.equal(r.status, 404, u); assert.ok(!offered.has(u) && !map.includes(`${u}<`), u); continue; }
    assert.equal(r.status, 200, u); assert.match(r.text, /has not published a licence/); assert.equal(/content="noindex"/.test(r.text), !good, u); assert.equal(offered.has(u), good, u); assert.equal(map.includes(`${u}<`), good, u);
  }
  for (const [x, r] of Object.entries(RULES)) { assert.ok(codes.includes(x) && Object.hasOwn(STANCES, r.stance) && r.sources.length, x); assert.deepEqual(checkOthers(r.regulator, r.rules), [], x); }
  assert.ok(checkOthers('Whitmore is licensed by the regulator.').length); assert.deepEqual(checkOthers('Exchanges are licensed by the regulator.'), []);
  setSetting('countries_off', 'SG'); assert.equal((await c('/countries/singapore')).status, 404); assert.ok(!(await c('/who-can-join')).text.includes('/countries/singapore')); setSetting('countries_off', '');
});
test('countries: the team can write the rules with a source, and go back', async () => {
  const c = client(), v = { stance: 'open', regulator: 'Central Bank', rules: 'Firms are licensed by the central bank.', sources: 'Notice | https://example.com/x', read: '1' };
  assert.equal((await c('/countries/peru')).status, 404);
  assert.equal((await boss('/admin/countries/PE', { ...v, sources: 'no address' })).status, 400); assert.equal((await boss('/admin/countries/PE', { ...v, read: '' })).status, 400); assert.equal((await boss('/admin/countries/PE', { ...v, rules: 'Whitmore is licensed by the central bank.' })).status, 400);
  assert.equal((await boss('/admin/countries/PE', v)).status, 302); const r = (await c('/countries/peru')).text; assert.ok(!r.includes('noindex') && r.includes('https://example.com/x'));
  assert.equal((await boss('/admin/countries/NG', v)).to, '/admin/countries'); await boss('/admin/countries/PE', { do: 'reset' }); assert.equal((await c('/countries/peru')).status, 404);
  assert.ok(!(await boss('/admin/countries')).text.includes('say different things'), 'the pages and the bans agree from the start');
  const { excluded, setBan } = await import('../src/markets.js'), why = { reason: 'The law changed, says the regulator.', source: 'https://regulator.example.test/notice' };
  setBan('QA', false, why, { id: 1, name: 'Admin', role: 'super' }); assert.equal(excluded('QA'), false); assert.match((await boss('/admin/countries')).text, /say different things for:<\/b> Qatar/);
  setBan('QA', true, why, { id: 1, name: 'Admin', role: 'super' }); assert.ok(!(await boss('/admin/countries')).text.includes('say different things'));
});
test('country drafts: every country without rules has one, only admin sees it, and saving it publishes it', async () => {
  const c = client(), codes = Object.values(REGIONS).flat(), strip = (s) => s.replace(/&#?\w+;|['’]/g, '');
  assert.deepEqual(Object.keys(DRAFTS).sort(), codes.filter((x) => !RULES[x]).sort());
  for (const [x, d] of Object.entries(DRAFTS)) {
    assert.ok(Object.hasOwn(STANCES, d.stance) && d.regulator && d.regulator.length <= 160 && d.rules.length <= 6000 && d.unsure.length, x); assert.deepEqual(checkOthers(d.regulator, d.rules), [], x);
    assert.ok(d.sources.every(([n, u]) => n && !n.includes('|') && /^https:\/\/\S+$/.test(u)), x); assert.ok(d.sources.length || /no source/.test(d.unsure[0]), x);
    const r = await c(`/countries/${slugOf(x)}`); assert.equal(r.status, 404, x); assert.ok(!strip(r.text).includes(strip(d.rules.slice(0, 60))), x);
  }
  assert.match((await boss('/admin/countries')).text, /57 drafts wait for review/); assert.match((await boss('/admin/countries/GE')).text, /This is a draft from/);
  const d = DRAFTS.GE, v = { stance: d.stance, regulator: d.regulator, rules: d.rules, sources: d.sources.map((s) => s.join(' | ')).join('\n') };
  assert.equal((await boss('/admin/countries/GE', v)).status, 400, 'not without reading the sources'); assert.equal((await boss('/admin/countries/GE', { ...v, read: '1' })).status, 302);
  const r = (await c('/countries/georgia')).text; assert.ok(!r.includes('noindex') && !r.includes(d.unsure[0]) && r.includes('nbg.gov.ge')); assert.ok(!(await boss('/admin/countries/GE')).text.includes('This is a draft from'));
  await boss('/admin/countries/GE', { do: 'reset' }); assert.equal((await c('/countries/georgia')).status, 404);
});
test('authors and reviewers: only confirmed people, never the same person, and a check ends when the text changes', async () => {
  const c = client(), p = { name: 'Test Writer', title: 'Accountant', qualifications: 'Example diploma, 2015', about: 'Writes about lending.', links: 'https://example.com/w', real: '1' };
  assert.equal((await boss('/admin/authors', { ...p, real: '' })).status, 400); assert.equal((await boss('/admin/authors', p)).status, 302); await boss('/admin/authors', { ...p, name: 'Test Checker' });
  const [w, k] = all('SELECT * FROM writers ORDER BY id'), a = one("SELECT * FROM articles WHERE slug='staking-explained'"), post = (o) => boss(`/admin/articles/${a.id}`, { title: a.title, summary: a.summary, topic: a.topic, body: a.body.replace(/\n/g, '\r\n'), status: 'published', author_id: w.id, reviewer_id: k.id, ...o }), read = async () => (await c('/learn/staking-explained')).text;
  assert.ok(!(await read()).includes('byline'));
  assert.equal((await post({ reviewer_id: w.id })).status, 400); assert.equal((await post({ reviewer_id: '', checked: '1' })).status, 400);
  await post({}); let r = await read(); assert.ok(r.includes('Written by') && !r.includes('Checked by'), 'a reviewer who has not approved the text is not shown');
  await post({ checked: '1' }); r = await read(); assert.match(r, /Checked by/); assert.equal(data(r)[0].author.name, 'Test Writer'); assert.equal(data(r)[0].mainEntityOfPage.reviewedBy.name, 'Test Checker');
  await post({}); assert.match(await read(), /Checked by/, 'saving without a change keeps the check'); await post({ body: `${a.body}\n\nNew words.` }); assert.ok(!(await read()).includes('Checked by'));
  const page = await c('/authors/test-writer'); assert.equal(page.status, 200); assert.match(page.text, /staking-explained/);
  await boss('/admin/authors', { id: w.id, do: 'delete' }); assert.equal((await c('/authors/test-writer')).status, 404); assert.ok(!(await read()).includes('byline'));
});
test('questions: written, checked and unpublished in admin', async () => {
  const c = client(), q = { question: 'Is this a test?', short: 'Yes, it is.', topic: 'Basics', body: '## Why\n\nText.', related: '/loans', status: 'published' };
  assert.equal((await boss('/admin/answers/new', { ...q, short: 'Guaranteed returns.' })).status, 400); assert.equal((await boss('/admin/answers/new', { ...q, related: 'https://x.y' })).status, 400);
  const to = (await boss('/admin/answers/new', q)).to.split('?')[0]; assert.equal((await c('/answers/is-this-a-test')).status, 200); await boss(to, { ...q, status: 'draft' }); assert.equal((await c('/answers/is-this-a-test')).status, 404);
  const staff = await newAdmin('s@example.com', 'admin', ['tickets']); for (const u of ['answers', 'authors', 'countries', 'search']) assert.equal((await staff(`/admin/${u}`)).status, 403, u);
});
test('Google report: connects with a key file, keeps the key secret, and saves only whole months', async () => {
  const real = globalThis.fetch, { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } }), key = JSON.stringify({ type: 'service_account', client_email: 'r@p.iam.gserviceaccount.com', private_key: privateKey, token_uri: 'https://evil.example/' }), seen = []; let deny = true;
  globalThis.fetch = async (u, o) => { u = String(u); if (u.startsWith(base)) return real(u, o); seen.push(u); if (u === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 't' }); if (deny) return Response.json({ error: { message: 'no' } }, { status: 403 }); const b = JSON.parse(o.body), n = { query: 'crypto backed loan', page: `${SITE_URL}/loans`, country: 'usa' }[b.dimensions[0]]; return Response.json({ rows: [{ keys: n && [n], clicks: b.scope ? 1 : 5, impressions: 90, position: b.scope ? undefined : 8.4 }] }); };
  const at = Date.UTC(2026, 11, 6), f = { part: 'google', site: 'sc-domain:example.com', key };
  try {
    assert.equal((await boss('/admin/search', { ...f, key: '{}' })).status, 400); assert.equal((await boss('/admin/search', { ...f, site: 'example.com' })).status, 400);
    const r = await boss('/admin/search', f); assert.equal(r.status, 400); assert.match(r.text, /Add r@p\.iam/); assert.equal(setting('google_on'), '0'); assert.equal(T.months().length, 0);
    deny = false; assert.equal((await boss('/admin/search', { ...f, key: '' })).status, 302); assert.equal(setting('google_on'), '1'); assert.ok(seen.every((u) => new URL(u).hostname.endsWith('googleapis.com')));
    assert.ok(!one("SELECT value FROM settings WHERE key='google_key'").value.includes('PRIVATE')); run('DELETE FROM search_months');
    await T.monthly(Date.UTC(2026, 11, 3)); assert.equal(T.months().length, 0, 'not before the 5th'); await T.monthly(at); assert.deepEqual(T.months(), ['2026-11']);
    const p = (await boss('/admin/search')).text; assert.ok(p.includes('8.4') && p.includes('/loans') && !p.includes('PRIVATE KEY')); assert.match((await boss('/admin/search/export?month=2026-11')).text, /"Google search","crypto backed loan","8.4"/);
  } finally { globalThis.fetch = real; T.connect('', ''); setSetting('google_on', '0'); }
});
test('AI report: asks with web search, counts names and links, and a paid question is not repeated', async () => {
  const real = globalThis.fetch, asked = []; let fail = true;
  const put = (o) => Object.entries(o).forEach(([k, v]) => setSetting(k, v)); put({ openai_on: '1', openai_key: 'k', anthropic_on: '1', anthropic_key: 'k', deepseek_on: '1', deepseek_key: 'k', track_questions: 'Who lends against crypto?\nIs Whitmore good?', track_ai: '0' });
  globalThis.fetch = async (u, o) => {
    u = String(u?.url || u); if (u.startsWith(base)) return real(u, o); const b = JSON.parse(o.body); asked.push([new URL(u).hostname, b]);
    if (u.includes('openai')) return fail ? Response.json({ error: { message: 'busy' } }, { status: 500 }) : Response.json({ output: [{ type: 'web_search_call' }, { content: [{ type: 'output_text', text: 'Others.', annotations: [{ type: 'url_citation', url: 'https://www.other.example/a' }] }] }] });
    const pause = b.messages.length === 1; return Response.json({ id: 'm', type: 'message', role: 'assistant', model: 'x', stop_reason: pause ? 'pause_turn' : 'end_turn', container: { id: 'c1' }, usage: {}, content: [{ type: 'text', text: pause ? 'One is ' : 'Whitmore Digital Capital.', citations: pause ? null : [{ type: 'web_search_result_location', url: `${SITE_URL}/loans` }] }] });
  };
  try {
    await T.monthly(Date.UTC(2026, 10, 2)); assert.equal(asked.length, 0, 'off until it is switched on');
    await T.askAll('2026-11'); let m = T.mentions('2026-11'); assert.equal(m.length, 2, 'not DeepSeek, and not the question with our name');
    assert.deepEqual([m[0].provider, m[0].named, m[0].linked, m[0].error], ['anthropic', 1, 1, null]); assert.equal(asked[1][1].container, 'c1'); assert.match(m[1].error, /busy/);
    fail = false; await T.askAll('2026-11'); m = T.mentions('2026-11'); assert.deepEqual([m[1].named, m[1].linked, m[1].sites], [0, 0, ['other.example']]);
    const n = asked.length; await T.askAll('2026-11'); assert.equal(asked.length, n); assert.match((await boss('/admin/search?month=2026-11')).text, /not named/);
    assert.equal((await boss('/admin/search', { part: 'follow', questions: 'What is Whitmore?', phrases: '' })).status, 400); assert.equal((await boss('/admin/search', { part: 'follow', questions: 'Who lends?', phrases: 'a', track_ai: '1' })).status, 302);
  } finally { globalThis.fetch = real; put({ openai_on: '0', anthropic_on: '0', deepseek_on: '0', track_ai: '0' }); }
});
test('listings: only a live one with an address is given to search engines as ours', async () => {
  const c = client(), l = one("SELECT * FROM listings WHERE name='Crunchbase'"), put = (o) => boss('/admin/search', { part: 'listing', id: l.id, name: l.name, ...o });
  assert.equal((await put({ status: 'live', url: '' })).status, 400); assert.equal((await put({ status: 'live', url: 'javascript:alert(1)' })).status, 400);
  await put({ status: 'sent', url: 'https://example.com/w' }); assert.ok(!JSON.stringify(data((await c('/')).text)).includes('example.com/w')); await put({ status: 'live', url: 'https://example.com/w' }); assert.ok(data((await c('/')).text)[0].sameAs.includes('https://example.com/w'));
  assert.match((await c('/press')).text, /icon-512\.png/);
});
test('the AI assistant is not sent every country and question with each chat', async () => {
  const AI = await import('../src/ai.js'), real = globalThis.fetch; let system;
  globalThis.fetch = async (u, o) => { system = JSON.parse(o.body).messages[0].content; return Response.json({ choices: [{ message: { content: '{"reply":"Hi","simple":true,"needs_human":false}' } }] }); };
  setSetting('deepseek_on', '1'); setSetting('deepseek_key', 'k'); setSetting('job_chat_provider', 'deepseek');
  try { await AI.draftReply({ channel: 'chat', category: 'support' }, [{ author: 'customer', body: 'crypto rules in Singapore' }]); } finally { globalThis.fetch = real; setSetting('deepseek_on', '0'); }
  assert.ok(system.includes('Monetary Authority of Singapore') && !system.includes('Monetary Authority (CIMA)') && !system.includes('Bangko Sentral'));
  assert.equal(AI.placeLinks({ channel: 'chat' }, 'See [this](/answers/liquidation-price).'), 'See [this](/answers/liquidation-price).');
});
test('who we are: search engines get only the facts that were entered, and never the private postal address', async () => {
  const c = client(), org = async (u = '/') => data((await c(u)).text).find((x) => x['@type'] === 'Organization'); setSetting('legal_name', ''); setSetting('socials', '');
  run("UPDATE listings SET status='todo'"); let o = await org(); for (const k of ['legalName', 'identifier', 'address', 'sameAs', 'foundingDate', 'telephone']) assert.ok(!(k in o), k); assert.match(o.description, /^Whitmore Digital Capital is/);
  setSetting('legal_name', 'Example Name LLC'); setSetting('postal_address', 'PO Box 12345, Secretville'); setSetting('socials', 'LinkedIn | https://www.linkedin.com/company/example');
  for (const u of ['/', '/about', '/press', '/es']) { o = await org(u); assert.equal(o.legalName, 'Example Name LLC', u); assert.deepEqual(o.sameAs, ['https://www.linkedin.com/company/example'], u); assert.equal(o['@id'], `${SITE_URL}/#organization`, u); }
  for (const u of ['/', '/about', '/press', '/llms.txt', '/llms-full.txt']) assert.ok(!(await c(u)).text.includes('Secretville'), u);
  const P = await import('../src/proof.js'), v = { registered_name: 'Example Register LLC', number: 'X-1', country: 'Exampleland', address: '1 Example Street' }, who = one('SELECT * FROM admins ORDER BY id LIMIT 1'), id = P.save(who, 'company', 0, v);
  assert.equal((await org()).legalName, 'Example Name LLC', 'a draft is not used'); P.publish(who, id, true); o = await org('/about');
  assert.deepEqual([o.legalName, o.identifier.value, o.address.streetAddress, o.sameAs[0]], ['Example Register LLC', 'X-1', '1 Example Street', 'https://www.linkedin.com/company/example']);
  assert.match((await c('/about')).text, /Example Register LLC.*X-1/s); assert.doesNotMatch((await boss('/admin/proof')).text, /public company register<|name="register_url"/);
  assert.match((await boss('/admin/proof')).text, /LinkedIn or other public profile<small>Optional\.<\/small>/); assert.match((await boss('/admin/proof')).text, /Registered address<small>Optional\. Shown/); assert.doesNotMatch((await boss('/admin/proof')).text, /Registration number<small>Optional/);
  const lead = P.save(who, 'leader', 0, { name: 'Sample Leader', role: 'Director', bio: 'Joined in 2020.', url: '' }); assert.throws(() => P.publish(who, lead, true), /photo/, 'the profile link may be empty, the photo may not'); assert.match((await c('/llms.txt')).text, /Registered name: Example Register LLC/);
  P.unpublish(who, id); P.save(who, 'company', id, { ...v, address: '' }); P.publish(who, id, true); o = await org('/about');
  assert.ok(!('address' in o), 'the address is optional'); assert.equal(o.identifier.value, 'X-1'); assert.doesNotMatch((await c('/about')).text, /Registered address/);
  const p = (await boss('/admin/search')).text; assert.match(p, /Can Google and AI tell who we are/); assert.match(p, /To do<\/span>[^]*?Google Search Console/);
});
test('search engines: every address in the site map opens without a redirect and names itself', async () => {
  const c = client(), list = [...(await c('/sitemap.xml')).text.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]); assert.ok(list.includes(`${SITE_URL}/es`));
  for (const u of list) { const r = await c(u.slice(SITE_URL.length) || '/'); assert.equal(r.status, 200, u); assert.equal(r.text.match(/rel="canonical" href="(.*?)"/)?.[1], u); assert.ok(!r.text.includes('content="noindex"'), u); }
  assert.match((await c('/about/')).text, new RegExp(`rel="canonical" href="${SITE_URL}/about"`));
  const en = (await c('/fees')).text, es = (await c('/es/fees')).text, d = (t, k) => t.match(new RegExp(`${k}" content="(.*?)"`))[1]; for (const k of ['name="description', 'og:title', 'og:description']) assert.notEqual(d(es, k), d(en, k), k);
});
