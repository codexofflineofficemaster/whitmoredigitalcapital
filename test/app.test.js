import { test, before, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
// Every test here runs on a Wednesday at noon in Chicago, while support is open, so the day they really run on makes no difference.
const OPEN = Date.parse('2026-12-30T18:00:00Z');
mock.timers.enable({ apis: ['Date'], now: OPEN });
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'wdc-'));
const { app } = await import('../src/app.js');
const { one, all, run, setSetting, setting, now } = await import('../src/db.js');
const { BLOCKS, TEMPLATES, REGIONS } = await import('../src/defaults.js');
const { checkClaims } = await import('../src/claims.js');
const sec = await import('../src/security.js');
const { invite } = await import('../src/admin.js');
const { parseCsv } = await import('../src/csv.js');
const { receive, flushOutbox } = await import('../src/mail.js');
const { sendDue } = await import('../src/newsletter.js');
const { weeklyGuide } = await import('../src/guides.js');
const { csv } = await import('../src/admin-more.js');
const { PAGES, search } = await import('../src/pages.js');
const PATHS = [...PAGES.keys()];
const T = await import('../src/tickets.js');
const { SITE_URL } = await import('../src/env.js');
const { md } = await import('../src/html.js');
let server, base;
before(async () => { server = app.listen(0); await new Promise((r) => server.once('listening', r)); base = `http://localhost:${server.address().port}`; });
after(() => server.close());

const client = () => {
  const jar = {};
  return async (url, body, headers = {}) => {
    const r = await fetch(base + url, { method: body ? 'POST' : 'GET', redirect: 'manual', headers: { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '), ...(body ? { origin: base } : {}), ...headers }, body: body && new URLSearchParams(body) });
    for (const c of r.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split('='); if (v) jar[k] = v; else delete jar[k]; }
    return { status: r.status, to: r.headers.get('location'), text: await r.text() };
  };
};
const person = { kind: 'person', name: 'Test Person', email: 'person@example.com', country: 'US', currency: 'EUR', password: 'a long enough phrase', agree: 'on' };
async function newAdmin(email, role, perms = [], c = client()) {
  const id = Number(run('INSERT INTO admins(email,name,role,perms,created) VALUES(?,?,?,?,?)', email, 'Admin', role, JSON.stringify(perms), now()).lastInsertRowid);
  const r = await c(new URL(invite(id)).pathname + new URL(invite(id)).search, { password: 'another long phrase' });
  const secret = r.text.match(/name="secret" value="([^"]+)"/)[1];
  assert.equal((await c('/admin')).to, '/admin/login', 'no access before two-step login');
  assert.equal((await c('/admin/enrol', { secret, code: sec.totpNow(sec.unseal(secret)) })).to, '/admin');
  return c;
}

test('starting content passes its own wording check', () => {
  for (const [k, b] of Object.entries(BLOCKS)) assert.deepEqual(checkClaims(b.text), [], k);
  for (const [k, t] of Object.entries(TEMPLATES)) assert.deepEqual(checkClaims(t.subject, t.body), [], k);
  for (const a of all('SELECT * FROM articles')) assert.deepEqual(checkClaims(a.title, a.summary, a.body), [], a.slug);
});
test('wording check stops false claims', () => {
  for (const s of ['Your money is fully backed by the FDIC.', 'Guaranteed returns every month.', 'Earn 12% a month.', 'A risk-free plan.', 'We are licensed by the SEC.', 'The first AI crypto loan platform.', 'Please send 500 USDC to this wallet.', 'We are an SEC-registered adviser.', 'Open a crypto fixed deposit today.', 'Safer than a bank.']) assert.ok(checkClaims(s).length, s);
  assert.deepEqual(checkClaims('Returns are not guaranteed. Crypto is not FDIC insured.'), []);
});
test('one-time codes match the published standard and cannot be reused', () => {
  const s = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  assert.equal(sec.totpNow(s, 59000), '287082');
  const step = sec.checkTotp(s, '287082', 0, 59000);
  assert.ok(step); assert.equal(sec.checkTotp(s, '287082', step, 59000), 0);
});
test('markdown never lets HTML or script links through', () => {
  const o = md('<script>x</script> [a](javascript:alert(1)) "q"').toString();
  assert.ok(!o.includes('<script') && !o.includes('href'));
});
test('public pages load, say what can be used today, and list no African country', async () => {
  const c = client();
  for (const u of ['/', '/invest', '/loans', '/how-returns-are-earned', ...PATHS, '/learn', '/learn/staking-explained', '/learn/laddering-terms', '/help', '/risk', '/security', '/terms', '/privacy', '/contact', '/register']) { const r = await c(u); assert.equal(r.status, 200, u); assert.match(r.text, /takes no deposits, investments or loan applications today/, u); assert.doesNotMatch(r.text, /class="status"/, 'no banner'); }
  assert.equal((await c('/learn/none')).status, 404);
  for (const x of ['NG', 'ZA', 'KE', 'EG', 'GH', 'IR', 'KP', 'CU']) assert.ok(!Object.values(REGIONS).flat().includes(x), x);
});
test('sign-up rules', async () => {
  const c = client();
  assert.equal((await c('/register', { ...person, country: 'NG' })).status, 400);
  assert.equal((await c('/register', { ...person, password: 'short' })).status, 400);
  assert.equal((await c('/register', person)).to, '/account');
  assert.match((await c('/account')).text, /Hello, Test/);
  const r = await c('/verify?t=' + one("SELECT text FROM outbox WHERE recipient='person@example.com'").text.match(/t=([\w-]+)/)[1]);
  assert.equal(r.status, 200); assert.equal(one("SELECT verified FROM customers WHERE email='person@example.com'").verified, 1);
  assert.equal((await client()('/account')).to, '/login');
  assert.equal((await c('/contact', { name: 'a', email: 'a@b.co', message: 'x' }, { origin: 'https://evil.example' })).status, 403);
});
test('customers cannot read each other’s tickets', async () => {
  const a = client(), b = client();
  await a('/register', { ...person, email: 'a@example.com' }); await b('/register', { ...person, email: 'b@example.com' });
  const t = (await a('/account/messages', { subject: 'Private', category: 'support', message: 'Mine' })).to;
  assert.equal((await a(t)).status, 200); assert.equal((await b(t)).status, 404); assert.equal((await b(t, { message: 'x' })).status, 404);
});
test('password reset works once and ends old sessions', async () => {
  const c = client(); await c('/register', { ...person, email: 'r@example.com' });
  await c('/forgot', { email: 'r@example.com' });
  const u = new URL(one("SELECT text FROM outbox WHERE recipient='r@example.com' ORDER BY id DESC").text.match(/http\S+/)[0]);
  assert.match((await c(u.pathname + u.search, { password: 'brand new long phrase' })).text, /Password changed/);
  assert.equal((await c('/account')).to, '/login');
  assert.equal((await c(u.pathname + u.search, { password: 'brand new long phrase' })).status, 400);
});
test('admin roles are enforced', async () => {
  const boss = await newAdmin('boss@example.com', 'super'), helper = await newAdmin('helper@example.com', 'admin', ['tickets']);
  for (const p of ['inbox', 'customers', 'plans', 'rates', 'pages', 'articles', 'contacts', 'email', 'ai', 'settings', 'team', 'activity']) {
    assert.equal((await boss(`/admin/${p}`)).status, 200, p);
    assert.equal((await helper(`/admin/${p}`)).status, p === 'inbox' ? 200 : 403, p);
  }
  assert.equal((await helper('/admin/team', { do: 'add', name: 'x', email: 'x@y.co', role: 'super' })).status, 403);
  assert.equal((await boss('/admin/pages', { home_title: 'Guaranteed returns for all' })).status, 400);
  assert.equal((await boss('/admin/pages', { home_title: 'A new headline' })).to, '/admin/pages?ok=1');
  assert.match((await boss('/')).text, /A new headline/);
  const plan = one("SELECT * FROM plans WHERE slug='core'");
  assert.equal((await boss('/admin/plans', { id: plan.id, kind: 'invest', name: 'Whitmore Core', term: '6 months', notice: 'At the end', minimum: '2000', about: 'Steady.', pos: '1', visible: '1' })).to, '/admin/plans?ok=1');
  assert.match((await boss('/invest')).text, /\$2,000/);
  await boss('/admin/ai', { part: 'openai', openai_on: '1', openai_model: 'm', openai_key: 'sk-secret-value' });
  assert.equal(setting('openai_key'), 'sk-secret-value');
  assert.ok(!one("SELECT value FROM settings WHERE key='openai_key'").value.includes('secret'));
  assert.ok(!(await boss('/admin/ai')).text.includes('sk-secret-value'));
  run("INSERT INTO contacts(email,name,source,created) VALUES('c1@example.com','Lee, Sam','event','2026-01-01')");
  const contacts = await boss('/admin/contacts'); assert.match(contacts.text, /Lee, Sam/); assert.match(contacts.text, /admin\/crm\/import/); assert.ok(!contacts.text.includes('name="csv"'), 'lists are imported in one place');
});
test('AI modes: auto, semi-auto, manual, and unsafe replies', async () => {
  let out = {};
  const ai = http.createServer((q, s) => { q.resume(); s.setHeader('content-type', 'application/json'); s.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(out) } }] })); }).listen(0);
  const real = globalThis.fetch;
  globalThis.fetch = (u, o) => real(String(u).startsWith('https://api.deepseek.com') ? `http://localhost:${ai.address().port}` : u, o);
  try {
    setSetting('deepseek_on', '1'); setSetting('deepseek_key', 'k'); setSetting('job_support_provider', 'deepseek');
    const ask = async (mode, reply) => { out = reply; setSetting('job_support_mode', mode); const id = T.openTicket({ subject: 's', category: 'support', channel: 'web', email: 'q@example.com', name: 'Q', body: 'Hi' }); return [await T.answer(id), id]; };
    const ok = { reply: 'We are not open yet.', simple: true, needs_human: false };
    assert.equal((await ask('manual', ok))[0], 'draft');
    assert.equal((await ask('semi', ok))[0], 'sent');
    assert.equal((await ask('semi', { ...ok, simple: false }))[0], 'draft');
    assert.equal((await ask('auto', { ...ok, simple: false }))[0], 'sent');
    assert.equal((await ask('auto', { ...ok, needs_human: true }))[0], 'draft');
    assert.equal((await ask('auto', { ...ok, reply: 'Guaranteed returns of 10%!' }))[0], 'draft');
    const [, id] = await ask('auto', ok);
    T.addMessage(id, 'agent', 'A person here'); T.addMessage(id, 'customer', 'thanks');
    assert.equal(await T.answer(id), 'draft', 'AI does not talk over a person');
    assert.ok(!T.history(id).some((m) => m.author === 'draft'), 'customers never see drafts');
  } finally { globalThis.fetch = real; ai.close(); }
});
test('incoming email becomes tickets, and only the right person can add to one', async () => {
  const mail = (from, subject, body, extra = '') => receive(`From: ${from}\r\nTo: s@x.co\r\nSubject: ${subject}\r\n${extra}\r\n${body}`, T);
  const a = await mail('Ann <ann@example.com>', 'Question', 'Hello');
  assert.ok(a.fresh);
  assert.equal((await mail('ann@example.com', `Re: [WDC-${a.ticket}] Question`, 'More\n\nOn Monday X wrote:\n> old')).fresh, false);
  assert.equal(T.history(a.ticket).at(-1).body, 'More');
  assert.notEqual((await mail('eve@example.com', `Re: [WDC-${a.ticket}]`, 'Let me in')).ticket, a.ticket);
  assert.equal(await mail('ann@example.com', 'Away', 'Out', 'Auto-Submitted: auto-replied\r\n'), null);
});
test('csv parsing', () => assert.deepEqual(parseCsv('a,b\r\n"x ""y""",\n'), [['a', 'b'], ['x "y"', '']]));
const talk = () => {
  const jar = {};
  const go = async (method, body) => { const r = await fetch(`${base}/chat`, { method, headers: { 'content-type': 'application/json', origin: base, cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') }, body: body && JSON.stringify(body) }); for (const c of r.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split('='); jar[k] = v; } return r.json(); };
  return { say: (message) => go('POST', { message }), act: (what) => go('POST', { do: what }), get: () => go('GET') };
};
const soon = async (f) => { for (let i = 0; i < 100; i++) { if (await f()) return; await new Promise((r) => setTimeout(r, 20)); } assert.fail(`never happened: ${f}`); };
const newest = () => one("SELECT * FROM tickets WHERE channel='chat' ORDER BY id DESC");
test('chat: asks for a name and an email, gives a ticket number, and works with no AI', async () => {
  const v = talk(), last = async () => (await v.get()).messages.at(-1);
  assert.match((await v.say('How do crypto loans work?')).messages.at(-1).html, /automated assistant.*your name/);
  assert.match((await v.say('why do you need that?')).messages.at(-1).html, /What name should I use/);
  assert.match((await v.say("I'm Ann Lee")).messages.at(-1).html, /Ann\. And your email/);
  assert.match((await v.say('not telling')).messages.at(-1).html, /does not look like an email/);
  await v.say('ann.chat@example.com'); const t = newest(); assert.deepEqual([t.name, t.email, t.stage, t.wants], ['Ann Lee', 'ann.chat@example.com', null, 1]);
  const d = await v.get(); assert.equal(d.ref, `WDC-${t.id}`); assert.ok(d.messages.some((m) => m.html?.includes(`WDC-${t.id}`))); assert.ok(d.messages.some((m) => m.html?.includes('href="/')), 'points to pages');
  assert.match((await last()).html, /A person will join/);
  assert.equal((await talk().get()).messages.length, 0, 'each visitor sees only their own chat');
  const w = talk(); await w.say('hello'); await w.say('Sam, sam@example.com'); assert.deepEqual([newest().name, newest().email, newest().stage], ['Sam', 'sam@example.com', null]);
  const x = talk(); await x.say('hello'); await x.say('Kim'); await x.say('skip'); await x.say('skip'); assert.deepEqual([newest().name, newest().email, newest().stage], ['Kim', '', null]);
  assert.equal((await x.act('end')).closed, true); await x.say('again'); assert.equal((await x.get()).closed, false);
});
let agent; // Setting up admins is rate limited, so later tests share these.
test('chat: the AI answers, a person takes over at any time, and can give it back', async () => {
  const real = globalThis.fetch, sent = []; let reply = { reply: 'Read [fees](/fees).', simple: true, needs_human: false }, hold = null;
  globalThis.fetch = async (u, o) => { if (!String(u).includes('api.deepseek.com')) return real(u, o); sent.push(o.body); if (hold) await hold; return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] })); };
  for (const [k, x] of [['deepseek_on', '1'], ['deepseek_key', 'k'], ['job_chat_provider', 'deepseek'], ['job_chat_mode', 'auto']]) setSetting(k, x);
  try {
    const boss = agent = await newAdmin('chatter@example.com', 'admin', ['tickets']), post = (id, b) => boss(`/admin/chat/${id}`, b), v = talk();
    await v.say('What are the fees?'); await v.say('Bo'); await v.say('bo@example.com'); const { id } = newest(); await soon(async () => (await v.get()).messages.at(-1).from === 'ai');
    assert.match((await v.get()).messages.at(-1).html, /<a href="\/fees">/); assert.ok(sent[0].includes('What are the fees?') && !sent[0].includes('bo@example.com'), 'the AI does not get the email address');
    assert.equal(JSON.parse((await boss('/admin/chat/list')).text).open.find((t) => t.id === id).state, 'ai');
    let free; hold = new Promise((r) => { free = r; }); await v.say('And more?'); await soon(() => sent.length === 2); assert.equal((await v.get()).typing, 'ai');
    assert.equal(JSON.parse((await post(id, { do: 'take' })).text).state, 'person'); free(); hold = null; await soon(async () => (await v.get()).typing !== 'ai');
    const now1 = await v.get(); assert.equal(now1.person, 'Admin'); assert.equal(now1.messages.filter((m) => m.from === 'ai').length, 1, 'an answer already being written is not sent after a person joins');
    await post(id, { do: 'send', text: 'Hello from a person' }); await v.say('thanks'); await new Promise((r) => setTimeout(r, 60)); assert.equal(sent.length, 2, 'the AI stays out'); assert.equal((await v.get()).messages.at(-2).from, 'team');
    assert.equal((await post(id, { do: 'send', text: 'Guaranteed returns.' })).status, 400); await post(id, { do: 'note', text: 'Private' }); assert.ok(!JSON.stringify(await v.get()).includes('Private'));
    await post(id, { do: 'release' }); await soon(async () => (await v.get()).messages.at(-1).from === 'ai');
    reply = { ...reply, needs_human: true }; await v.say('I want to complain'); await soon(() => one('SELECT wants FROM tickets WHERE id=?', id).wants === 1); assert.ok(!JSON.stringify(await v.get()).includes('AI suggests'));
    assert.ok(JSON.parse((await boss(`/admin/chat/${id}`)).text).draft); await post(id, { do: 'close' }); assert.equal((await v.get()).closed, true); assert.equal((await post(id, { do: 'send', text: 'Hi' })).status, 400);
    assert.match((await boss('/admin/chat')).text, /Whitmore Chat/); assert.equal(JSON.parse((await boss('/admin/chat/app.webmanifest')).text).start_url, '/admin/chat'); assert.equal((await client()('/admin/chat/app.webmanifest')).to, '/admin/login'); assert.equal((await client()('/admin/chat/list')).to, '/admin/login');
  } finally { globalThis.fetch = real; setSetting('deepseek_on', '0'); }
});
test('AI answers that are not JSON: asked again, kept as a draft, never sent unchecked', async () => {
  const AI = await import('../src/ai.js'), real = globalThis.fetch, asked = []; let says = [];
  globalThis.fetch = async (u, o) => { if (!String(u).includes('api.deepseek.com')) return real(u, o); asked.push(JSON.parse(o.body)); return new Response(JSON.stringify({ choices: [{ message: { content: says.length > 1 ? says.shift() : says[0] } }] })); };
  aiOn(true); const good = JSON.stringify({ reply: 'See [plans](/invest).', simple: true, needs_human: false }), ask = (channel, ...x) => { says = x; asked.length = 0; return AI.draftReply({ channel, category: 'support' }, [{ author: 'customer', body: 'Hi' }]); };
  try {
    assert.equal((await ask('chat', `\`\`\`json\n${good}\n\`\`\``)).reply, 'See [plans](/invest).'); assert.equal(asked.length, 1); assert.deepEqual(asked[0].response_format, { type: 'json_object' });
    for (const bad of ['Hello there.', '   \n ', '{"reply": "cut o', '{"answer": "x"}']) { const r = await ask('chat', bad, good); assert.deepEqual([r.reply, r.needsHuman, asked.length], ['See [plans](/invest).', false, 2], bad); }
    const plain = await ask('whatsapp', 'Hello, see [plans](/invest) today.'); assert.equal(plain.reply, `Hello, see plans today.\n${SITE_URL}/invest`); assert.deepEqual([plain.simple, plain.needsHuman], [false, true]);
    assert.equal((await ask('telegram', good)).reply, `See [plans](${SITE_URL}/invest).`);
    await assert.rejects(ask('chat', '{"reply": "cut o'), /expected form/); await assert.rejects(ask('chat', ' '), /empty reply/);
    const id = T.openTicket({ subject: 'Plans', category: 'support', channel: 'chat', email: 'pat@example.com', name: 'Pat', body: 'What plans?' });
    says = ['We have three plans.']; assert.equal(await T.answer(id), 'draft', 'plain words wait for a person, even in auto'); assert.ok(!one("SELECT 1 FROM messages WHERE ticket_id=? AND author='ai'", id));
    says = ['We have three plans.', good]; assert.equal(await T.answer(id), 'sent');
  } finally { globalThis.fetch = real; aiOn(false); }
});
test('AI knows the website, and links read well in each app', async () => {
  const AI = await import('../src/ai.js'), real = globalThis.fetch; let system;
  globalThis.fetch = async (u, o) => { if (!String(u).includes('api.deepseek.com')) return real(u, o); system = JSON.parse(o.body).messages[0].content; return new Response(JSON.stringify({ choices: [{ message: { content: '{"reply":"Hi","simple":true,"needs_human":false}' } }] })); };
  aiOn(true); try { await AI.draftReply({ channel: 'chat', category: 'support' }, [{ author: 'customer', body: 'What is a margin call?' }]); } finally { globalThis.fetch = real; aiOn(false); }
  for (const x of ['(/fees)', 'Dogecoin (DOGE)', 'Whitmore Reserve', '60 days of return', '### Margin calls', 'takes no deposits, investments or loan applications today']) assert.ok(system.includes(x), x);
  const at = (channel, x) => AI.placeLinks({ channel }, x), W = SITE_URL;
  assert.equal(at('whatsapp', 'Our [investment plans](/invest) run for 3 months. See [fees](/fees).\n\nAnything else?'), `Our investment plans run for 3 months. See fees.\n${W}/invest\n${W}/fees\n\nAnything else?`);
  assert.equal(at('whatsapp', '- [Fees](/fees)\n- [Loans](/loans)'), `- Fees: ${W}/fees\n- Loans: ${W}/loans`);
  assert.equal(at('chat', 'See [plans](/invest), [this](/made-up) and [help](/help#loans).'), 'See [plans](/invest), this and [help](/help#loans).');
  assert.equal(at('telegram', `See [plans](${W}/invest).`), `See [plans](${W}/invest).`);
});
test('robot check: off without keys, on only after it passed once, and never closes the forms by itself', async () => {
  const real = globalThis.fetch, far = { 'x-forwarded-for': '203.0.113.9' }, who = client(), c = (u, b) => who(u, b, far), post = (x = {}) => c('/contact', { name: 'Rob', email: 'rob@example.com', topic: 'support', message: 'Hello', agree: 'on', ...x }); let answer = { success: true }, asked = [];
  globalThis.fetch = async (u, o) => { if (!String(u).includes('challenges.cloudflare.com')) return real(u, o); asked.push(JSON.parse(o.body)); if (answer === 'down') throw new Error('down'); return new Response(JSON.stringify(answer)); };
  app.set('trust proxy', 1); // Its own address, so it does not use up the other tests' limits.
  run("UPDATE admins SET role='super' WHERE email='chatter@example.com'");
  try {
    // Cloudflare's script throws on ready() when it is loaded async, so the box would never show.
    assert.ok(!(await (await real(base + '/turnstile.js')).text()).includes('.ready('));
    const boss = agent, set = (b) => boss('/admin/settings', { part: 'turnstile', ...b }), csp = async (u) => (await real(base + u)).headers.get('content-security-policy');
    assert.ok(!(await c('/contact')).text.includes('class="human"')); assert.ok(!(await csp('/')).includes('cloudflare'));
    assert.equal((await set({ do: 'keys', turnstile_site: '0x4AAAAAAAsitekey', turnstile_secret: '0x4AAAAAAAsecretkey' })).to, '/admin/settings?ok=1&check=1#robots');
    assert.match((await boss('/admin/settings?ok=1&check=1')).text, /data-auto=/, 'turns itself on after saving'); assert.ok(!(await boss('/admin/settings')).text.includes('data-auto='), 'but not on a later visit'); assert.equal(setting('turnstile_on'), '0'); assert.ok(!(await boss('/admin/settings')).text.includes('0x4AAAAAAAsecretkey'));
    answer = { success: false, 'error-codes': ['invalid-input-secret'] }; assert.equal((await set({ do: 'on', 'cf-turnstile-response': 'x' })).status, 400); assert.equal(setting('turnstile_on'), '0');
    answer = { success: true }; await set({ do: 'on', 'cf-turnstile-response': 'x' }); assert.equal(setting('turnstile_on'), '1'); assert.equal(asked.at(-1).secret, '0x4AAAAAAAsecretkey');
    for (const u of ['/contact', '/register', '/login', '/forgot']) assert.match((await c(u)).text, /<div class="human" data-key="0x4AAAAAAAsitekey" ><\/div>/, u);
    // One entry covers every public form. A new form without the check fails here.
    run("INSERT INTO sales_webinars(slug,title,speaker,about,starts,minutes,status,created) VALUES('robot-check','Robots','Ann','About',?,30,'open',?)", new Date(Date.now() + 864e5).toISOString(), now());
    for (const u of [...PATHS, '/contact', '/register', '/login', '/forgot', '/webinars', '/webinars/robot-check']) for (const f of (await c(u)).text.match(/<form[^>]*method="post"[\s\S]*?<\/form>/g) || []) assert.match(f, /class="human"/, `${u} ${f.slice(0, 80)}`);
    assert.match((await c('/webinars/robot-check')).text, /Save a place/); assert.equal((await c('/webinars/robot-check', { name: 'Rob', email: 'rob@example.com' })).status, 400); run("DELETE FROM sales_webinars WHERE slug='robot-check'");
    assert.match(await csp('/'), /script-src 'self' https:\/\/challenges.cloudflare.com; frame-src https:\/\/challenges.cloudflare.com/); assert.match((await c('/privacy')).text, /Cloudflare Turnstile/);
    assert.equal((await post()).status, 400, 'no answer'); answer = { success: false, 'error-codes': ['timeout-or-duplicate'] }; assert.equal((await post({ 'cf-turnstile-response': 'old' })).status, 400);
    for (const [u, b] of [['/newsletter', { email: 'n@example.com', agree: 'on' }], ['/register', person], ['/login', { email: 'a@example.com', password: 'x' }], ['/forgot', { email: 'a@example.com' }]]) { const r = await c(u, b); assert.equal(r.status, 400, u); assert.match(r.text, /confirm that you are a person/, u); }
    assert.equal((await fetch(`${base}/chat`, { method: 'POST', headers: { origin: base, ...far, 'content-type': 'application/json' }, body: '{"message":"hi"}' })).status, 400);
    answer = { success: true }; assert.equal((await post({ 'cf-turnstile-response': 'good' })).status, 200); answer = 'down'; assert.equal((await post({ 'cf-turnstile-response': 'good' })).status, 200, 'open while Cloudflare is down');
    await set({ do: 'off' }); assert.equal((await post()).status, 200);
  } finally { globalThis.fetch = real; setSetting('turnstile_on', '0'); app.set('trust proxy', 0); run("UPDATE admins SET role='admin' WHERE email='chatter@example.com'"); }
});
test('search engines: tags, key file, and only changed pages are sent', async () => {
  const S = await import('../src/seo.js'), real = globalThis.fetch, sent = []; let status = 200;
  globalThis.fetch = async (u, o) => { if (!String(u).includes('api.indexnow.org')) return real(u, o); sent.push(JSON.parse(o.body)); return new Response('', { status }); };
  try {
    assert.ok((await S.submit()).error, 'never from a test server'); status = 403; assert.match((await S.submit(false, true)).error, /key file/); status = 200;
    assert.ok((await S.submit(false, true)).sent > 80); assert.ok(sent.at(-1).urlList.includes(`${SITE_URL}/assets`)); assert.ok(!sent.at(-1).urlList.some((u) => /admin|account|chat/.test(u)));
    assert.equal((await S.submit(false, true)).sent, 0); run("UPDATE articles SET body=body||' More.' WHERE slug='staking-explained'"); await S.submit(false, true); assert.deepEqual(sent.at(-1).urlList, [`${SITE_URL}/learn/staking-explained`]);
    const c = client(); assert.equal((await c(`/${sent.at(-1).key}.txt`)).text, sent.at(-1).key); assert.equal((await c('/other.txt')).status, 404);
    setSetting('google_tag', 'abc_123-XYZ'); assert.match((await c('/')).text, /google-site-verification" content="abc_123-XYZ"/);
    assert.match((await c('/sitemap.xml')).text, /\/assets<\/loc><lastmod>20/); const full = (await c('/llms-full.txt')).text; assert.ok(full.includes('Dogecoin') && full.includes('## Fees'));
  } finally { globalThis.fetch = real; setSetting('google_tag', ''); }
});
test('phone alerts go only to real push services, to people who answer chats, and carry no customer words', async () => {
  const P = await import('../src/push.js'), a = one("SELECT id FROM admins WHERE email='chatter@example.com'").id, sub = (endpoint) => ({ endpoint, keys: { p256dh: 'p', auth: 'a' } });
  for (const e of ['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://evil.com/fcm.googleapis.com', 'https://fcm.googleapis.com.evil.com/x', 'https://notfcm.googleapis.com.co/']) assert.equal(P.subscribe(a, sub(e)), false, e);
  assert.ok(P.subscribe(a, sub('https://fcm.googleapis.com/fcm/send/1'))); const got = [], send = async (s, body) => { got.push(body); };
  await P.alertTeam({ title: 'New chat WDC-1', body: 'x', url: '/admin/chat#1' }, null, send); assert.equal(got.length, 1);
  run("UPDATE admins SET perms='[]' WHERE id=?", a); await P.alertTeam({ title: 't' }, null, send); assert.equal(got.length, 1); run(`UPDATE admins SET perms='["tickets"]' WHERE id=?`, a);
  await P.alertTeam({ title: 't' }, null, async () => { throw Object.assign(new Error('gone'), { statusCode: 410 }); }); assert.equal(P.devices(a), 0, 'a removed app is forgotten');
  assert.ok(!one("SELECT value FROM settings WHERE key='push_private'").value.includes(setting('push_private')));
});
/** Stands in for Telegram, Meta and DeepSeek. fail(url, body) may return an error answer. */
function outsideWorld() {
  const real = globalThis.fetch, w = { sent: [], ai: [], calls: [], fail: () => null, reply: { reply: 'Read [fees](/fees).', simple: true, needs_human: false }, done: () => { globalThis.fetch = real; } };
  const json = (d, status = 200) => new Response(JSON.stringify(d), { status });
  globalThis.fetch = async (u, o) => {
    const url = String(u), body = o?.body && !url.startsWith(base) ? JSON.parse(o.body) : null;
    if (url.includes('api.deepseek.com')) { w.ai.push(o.body); return json({ choices: [{ message: { content: JSON.stringify(w.reply) } }] }); }
    const tg = url.includes('api.telegram.org'), wa = url.includes('graph.facebook.com'); if (!tg && !wa) return real(u, o);
    const bad = w.fail(url, body); if (bad) return json(...bad); w.calls.push([url, body]);
    if (tg) { if (/getUpdates/.test(url)) return new Promise((_r, no) => { o.signal.addEventListener('abort', () => no(new Error('stopped'))); }); if (/sendMessage/.test(url)) w.sent.push({ to: body.chat_id, text: body.text, buttons: body.reply_markup?.inline_keyboard.flat().map((b) => b.callback_data) }); return json({ ok: true, result: /getMe/.test(url) ? { id: 12345678, username: 'WhitmoreTestBot' } : /getWebhookInfo/.test(url) ? { url: '' } : {} }); }
    if (/\/messages$/.test(url) && body.type) { w.sent.push({ to: body.to || body.recipient, text: body.text?.body || body.interactive.body.text, buttons: body.interactive?.action.buttons.map((b) => b.reply.id) }); return json({ messages: [{ id: `wamid.out${w.sent.length}` }] }); }
    return json({ success: true, display_phone_number: '+1 555 010 0000', verified_name: 'Whitmore' });
  };
  return w;
}
const lastOf = (channel) => one('SELECT * FROM tickets WHERE channel=? ORDER BY id DESC', channel);
const rawText = () => { const d = new DatabaseSync(path.join(process.env.DATA_DIR, 'whitmore.db'), { readOnly: true }); const s = JSON.stringify([d.prepare("SELECT t.subject,t.name,t.email,t.peer_box,m.body FROM tickets t LEFT JOIN messages m ON m.ticket_id=t.id WHERE t.channel IN ('telegram','whatsapp')").all(), d.prepare('SELECT * FROM settings').all()]); d.close(); return s; };
const aiOn = (on) => { for (const [k, x] of [['deepseek_on', on ? '1' : '0'], ['deepseek_key', 'k'], ['job_chat_provider', 'deepseek'], ['job_chat_mode', 'auto']]) setSetting(k, x); };
let boss;
test('telegram: connects, asks before AI reads, becomes a ticket, and a person can take over', async () => {
  const w = outsideWorld(), TG = await import('../src/telegram.js'), key = `12345678:${'A'.repeat(35)}`; let n = 0;
  const from = { id: 77, is_bot: false, first_name: 'Ivo', last_name: 'Novak' }, chat = { id: 77, type: 'private' };
  const write = (x) => TG.handle({ update_id: ++n, message: { message_id: n, from, chat, ...(typeof x === 'string' ? { text: x } : x) } }), press = (data) => TG.handle({ update_id: ++n, callback_query: { id: 'q', from, data, message: { chat, from: { is_bot: true } } } });
  const until = (re) => soon(() => w.sent.some((m) => re.test(m.text))), has = (t) => one("SELECT count(*) n FROM messages WHERE ticket_id=?", t.id).n;
  aiOn(true); boss = await newAdmin('apps@example.com', 'super');
  try {
    assert.equal((await boss('/admin/apps', { app: 'telegram', do: 'connect', token: 'nonsense' })).status, 400);
    assert.match((await boss('/admin/apps', { app: 'telegram', do: 'connect', token: key })).text, /@WhitmoreTestBot/);
    assert.match((await client()('/contact')).text, /t\.me\/WhitmoreTestBot/);
    write('What are the <b>fees</b>?'); await until(/Who would you like/); const t = lastOf('telegram');
    assert.deepEqual([t.name, t.stage, t.ai_ok], ['Ivo Novak', 'choice', null]); assert.deepEqual(w.sent.at(-1).buttons, ['ai', 'person']); assert.match(w.sent[0].text, /takes no deposits, investments or loan applications today/); assert.equal(w.ai.length, 0, 'AI reads nothing before the person agrees');
    write('hello?'); await until(/press one of the buttons/); press('ai'); await until(/email address/); write('ivo@example.com'); await until(/AI assistant<\/b>\nRead <a href="http[^"]+\/fees">fees<\/a>/);
    assert.ok(w.sent.some((m) => m.text.includes(`<b>WDC-${t.id}</b>`))); assert.ok(w.ai[0].includes('fees') && !w.ai[0].includes('ivo@example.com'));
    const raw = rawText(); for (const x of ['Ivo', 'ivo@example.com', 'hello?', key]) assert.ok(!raw.includes(x), `${x} is stored encrypted`);
    assert.match((await boss('/admin/inbox?q=ivo%20nov')).text, new RegExp(`WDC-${t.id}`), 'search still finds it');
    const row = JSON.parse((await boss('/admin/chat/list')).text).open.find((x) => x.id === t.id); assert.deepEqual([row.app, row.state, row.name], ['Telegram', 'ai', 'Ivo Novak']);
    await boss(`/admin/chat/${t.id}`, { do: 'send', text: 'Hello <Ivo> & welcome' }); await until(/<b>Admin, Whitmore team<\/b>\nHello &lt;Ivo&gt; &amp; welcome/);
    const calls = w.ai.length; write('thanks'); await new Promise((r) => setTimeout(r, 60)); assert.equal(w.ai.length, calls, 'the AI stays out');
    await boss(`/admin/chat/${t.id}`, { do: 'release' }); await soon(() => w.ai.length === calls + 1);
    write('/person'); await until(/A person will join/); const c2 = w.ai.length; write('still here'); await new Promise((r) => setTimeout(r, 60)); assert.equal(w.ai.length, c2, 'AI stops when the person asks'); assert.equal((await boss(`/admin/chat/${t.id}`, { do: 'release' })).status, 400); assert.match((await boss(`/admin/tickets/${t.id}`, { do: 'draft' })).text, /chose a person instead of AI/);
    write({ photo: [{}] }); await until(/only read text/); assert.match(one("SELECT body FROM messages WHERE ticket_id=? AND author='customer' ORDER BY id DESC", t.id).body, /Sent a photo/);
    const all1 = has(t); TG.handle({ update_id: ++n, message: { from, chat: { id: -5, type: 'group' }, text: 'hi' } }); assert.equal(has(t), all1); assert.equal(lastOf('telegram').id, t.id, 'groups are ignored');
    w.fail = (u) => (/sendMessage/.test(u) ? [{ ok: false, error_code: 403, description: 'Forbidden: bot was blocked by the user' }, 403] : null);
    await boss(`/admin/chat/${t.id}`, { do: 'send', text: 'Are you there?' }); await soon(async () => { const m = JSON.parse((await boss(`/admin/chat/${t.id}`)).text).messages; return m.some((x) => x.failed) && m.some((x) => x.from === 'note' && /blocked the bot/.test(x.html)); }); w.fail = () => null;
    write('/end'); await until(/You ended this chat/); write('One more question'); await soon(() => lastOf('telegram').id !== t.id); assert.deepEqual([lastOf('telegram').stage, lastOf('telegram').email], [null, 'ivo@example.com'], 'a returning person is not asked again');
    run("UPDATE tickets SET category='complaint' WHERE id=?", t.id); write('/delete'); await until(/cannot be undone/); press('erase'); await until(/have been deleted/); assert.equal(lastOf('telegram').id, t.id, 'only the complaint is kept');
    const s0 = w.sent.length; for (let i = 0; i < 60; i++) write('/privacy'); await soon(() => w.sent.some((m) => /many messages/.test(m.text))); await new Promise((r) => setTimeout(r, 30)); assert.ok(w.sent.length - s0 <= 41);
    await boss('/admin/apps', { app: 'telegram', do: 'off' }); assert.equal(setting('telegram_token'), ''); assert.equal((await boss(`/admin/chat/${t.id}`, { do: 'send', text: 'x' })).status, 400); assert.doesNotMatch((await client()('/contact')).text, /t\.me/);
  } finally { TG.stop(); w.done(); aiOn(false); }
});
test('whatsapp: only signed messages count, once, and problems show without stopping the rest', async () => {
  const w = outsideWorld(), secret = 'ab'.repeat(16), phone = '106540352242922'; let n = 0; const until = (re) => soon(() => w.sent.some((m) => re.test(m.text)));
  const hook = (value, key = secret) => { const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ field: 'messages', value: { metadata: { phone_number_id: phone }, ...value } }] }] }); return fetch(`${base}/hooks/whatsapp`, { method: 'POST', body, headers: { 'content-type': 'application/json', 'x-hub-signature-256': `sha256=${crypto.createHmac('sha256', key).update(body).digest('hex')}` } }); };
  const write = (x, id = `wamid.${++n}`) => hook({ contacts: [{ profile: { name: 'Ana Ruiz' }, wa_id: '34600000001', user_id: 'ES.1' }], messages: [{ from: '34600000001', from_user_id: 'ES.1', id, timestamp: '1', ...(typeof x === 'string' ? { type: 'text', text: { body: x } } : x) }] });
  aiOn(true);
  try {
    assert.equal((await fetch(`${base}/hooks/whatsapp?hub.mode=subscribe&hub.verify_token=&hub.challenge=1`)).status, 403); assert.equal((await write('early')).status, 403, 'nothing is taken in before it is connected');
    const token = (await boss('/admin/apps')).text.match(/Verify token<\/dt><dd><code>([^<]+)/)[1]; assert.equal(await (await fetch(`${base}/hooks/whatsapp?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=987`)).text(), '987');
    const form = { app: 'whatsapp', do: 'connect', phone, account: '102290129340398', token: 'EAAtest', secret, pin: '' };
    assert.equal((await boss('/admin/apps', { ...form, phone: '+1 555' })).status, 400); w.fail = () => [{ error: { code: 190, message: 'x' } }, 401]; assert.match((await boss('/admin/apps', form)).text, /no longer works/); assert.equal(setting('whatsapp_token'), ''); w.fail = () => null;
    assert.match((await boss('/admin/apps', form)).text, /\+1 555 010 0000/); assert.ok(w.calls.some(([u]) => u.endsWith('/102290129340398/subscribed_apps'))); assert.match((await client()('/contact')).text, /wa\.me\/15550100000/);
    assert.equal((await hook({ messages: [] }, 'cd'.repeat(16))).status, 403); await write('How do **loans** work?', 'same'); await write('How do **loans** work?', 'same'); await until(/AI assistant answers here/); await until(/email address/);
    const t = lastOf('whatsapp'); assert.equal(t.name, 'Ana Ruiz'); assert.equal(one("SELECT count(*) n FROM messages WHERE ticket_id=? AND author='customer'", t.id).n, 1, 'a repeated message counts once'); assert.ok(!w.sent.some((m) => m.buttons), 'nothing to agree to first');
    await write('skip'); await until(/\*AI assistant\*\nRead fees\.\nhttp/); assert.ok(!rawText().includes('34600000001') && !rawText().includes('EAAtest'));
    await write('Person'); await until(/A person will join/); const calls = w.ai.length; await write('still there?'); await new Promise((r) => setTimeout(r, 60)); assert.equal(w.ai.length, calls, 'AI waits when a person was asked for');
    assert.equal((await boss(`/admin/chat/${t.id}`, { do: 'release' })).status, 200); await soon(() => w.ai.length === calls + 1); await soon(() => !T.working.has(t.id));
    // A chat from before AI was connected: the team can use AI at once, and the customer is told before it answers.
    run('UPDATE tickets SET ai_ok=NULL,wants=1 WHERE id=?', t.id); assert.doesNotMatch((await boss(`/admin/tickets/${t.id}`, { do: 'draft' })).text, /note bad/); const told = () => w.sent.filter((m) => /AI assistant answers here/.test(m.text)).length, was = told(); await write('One more'); await soon(() => told() === was + 1); await soon(() => w.ai.length === calls + 3);
    // The question can be switched on again.
    await boss('/admin/apps', { app: 'whatsapp', do: 'public', public: '1', ask: '1' }); await hook({ contacts: [{ profile: { name: 'Asked' }, user_id: 'US.7' }], messages: [{ from_user_id: 'US.7', id: 'a1', type: 'text', text: { body: 'hello' } }] }); await until(/Who would you like/); assert.deepEqual(w.sent.at(-1).buttons, ['ai', 'person']); assert.match((await boss(`/admin/tickets/${lastOf('whatsapp').id}`, { do: 'draft' })).text, /not agreed to AI yet/);
    await boss('/admin/apps', { app: 'whatsapp', do: 'public', public: '1', ask: '0' }); await hook({ contacts: [{ profile: { name: 'Asked' }, user_id: 'US.7' }], messages: [{ from_user_id: 'US.7', id: 'a2', type: 'text', text: { body: 'hello?' } }] }); await soon(() => lastOf('whatsapp').stage === 'email');
    await boss(`/admin/chat/${t.id}`, { do: 'send', text: 'Hi Ana' }); await until(/\*Admin, Whitmore team\*\nHi Ana/);
    // Meta says later that it could not be delivered, because the account was limited.
    await soon(() => one("SELECT ext FROM messages WHERE ticket_id=? AND author='agent'", t.id).ext); await hook({ statuses: [{ id: one("SELECT ext FROM messages WHERE ticket_id=? AND author='agent'", t.id).ext, status: 'failed', errors: [{ code: 368, title: 'Blocked' }] }] });
    assert.equal(one("SELECT sent FROM messages WHERE ticket_id=? AND author='agent'", t.id).sent, -1); assert.match((await boss('/admin')).text, /WhatsApp: /); assert.match((await boss('/admin/apps')).text, /blocked or limited this account/); assert.equal((await talk().say('hello')).messages.length, 2, 'the website chat still works');
    // Someone who hides their number is reached by the ID WhatsApp gives.
    await hook({ contacts: [{ profile: { name: 'Hidden' }, user_id: 'US.9' }], messages: [{ from_user_id: 'US.9', id: 'h1', type: 'text', text: { body: 'hello' } }] }); await soon(() => w.sent.some((m) => m.to === 'US.9'));
    run('UPDATE tickets SET heard=? WHERE id=?', new Date(Date.now() - 25 * 36e5).toISOString(), t.id); assert.match((await boss(`/admin/chat/${t.id}`, { do: 'send', text: 'late' })).text, /within 24 hours/);
  } finally { w.done(); aiOn(false); run("DELETE FROM health WHERE key='whatsapp'"); }
});
test('asking for a person: every chat says when the team is back on a Sunday, and that someone will join on a working day', async () => {
  const { incoming } = await import('../src/conversation.js'), { wantPerson } = await import('../src/chat.js'), soonest = /^A person will join here as soon as they can\./, monday = /^Our team is away now and is back tomorrow at 00:00 \(Chicago time\)\. A person will answer then\./;
  const said = (id) => T.history(id).filter((m) => m.author === 'event').at(-1).body, again = (id) => { run('UPDATE tickets SET wants=0 WHERE id=?', id); wantPerson(id); return said(id); };
  mock.timers.setTime(Date.parse('2027-01-03T18:00:00Z'));
  const site = talk(); await site.say('A question'); await site.say('Sun Day, sunday@example.com'); const ids = [newest().id];
  const apps = ['telegram', 'whatsapp'].map((channel) => ({ channel, name: channel, command: (word) => word, typing() {}, tell() {} })), who = { key: 'sunday', address: 'sunday', name: 'Sun Day' };
  for (const app of apps) { incoming(app, who, { text: 'A question' }); incoming(app, who, { text: 'skip' }); ids.push(lastOf(app.channel).id); }
  try {
    // Chicago is six hours behind UTC in winter. Support is closed from the first minute of Sunday to the last.
    for (const [at, want] of [['2027-01-03T05:59:59Z', soonest], ['2027-01-03T06:00:00Z', monday], ['2027-01-03T18:00:00Z', monday], ['2027-01-04T05:59:59Z', monday], ['2027-01-04T06:00:00Z', soonest], ['2027-01-04T18:00:00Z', soonest]]) {
      mock.timers.setTime(Date.parse(at));
      for (const id of ids) assert.match(again(id), want, `${one('SELECT channel FROM tickets WHERE id=?', id).channel} at ${at}`);
    }
  } finally { mock.timers.setTime(OPEN); for (const app of apps) incoming(app, who, { command: 'erase' }); }
});
test('deleting: only with permission, complaints only by a super admin, and a number is never used twice', async () => {
  const staff = agent, v = talk(); await v.say('Please delete me'); await v.say('Del'); await v.say('del@example.com');
  const t = newest(), rm = (c, id, sure) => c('/admin/tickets/delete', { ids: String(id), ...(sure ? { sure: '1' } : {}) });
  await boss(`/admin/chat/${t.id}`, { do: 'send', text: 'Hello Del' });
  run("INSERT INTO outbox(recipient,subject,html,text,status,created) VALUES('del@example.com',?,'','','waiting','x')", `[WDC-${t.id}] Your chat`);
  assert.equal((await rm(staff, t.id, true)).status, 403); assert.equal((await staff(`/admin/chat/${t.id}`, { do: 'delete' })).status, 403); assert.doesNotMatch((await staff(`/admin/tickets/${t.id}`)).text, /Delete this ticket/);
  run(`UPDATE admins SET perms='["tickets","remove"]' WHERE email='chatter@example.com'`); run("UPDATE tickets SET category='complaint' WHERE id=?", t.id);
  assert.match((await staff(`/admin/chat/${t.id}`, { do: 'delete' })).text, /super admin/); assert.equal((await rm(staff, t.id, true)).status, 400); run("UPDATE tickets SET category='support' WHERE id=?", t.id);
  assert.match((await rm(staff, t.id)).text, /cannot be undone/); assert.ok(one('SELECT 1 FROM tickets WHERE id=?', t.id), 'the first step only asks');
  assert.deepEqual(JSON.parse((await staff(`/admin/chat/${t.id}`, { do: 'delete' })).text), { gone: true });
  assert.ok(!one('SELECT 1 FROM messages WHERE ticket_id=?', t.id) && !one("SELECT 1 FROM outbox WHERE instr(subject,?)", `[WDC-${t.id}]`)); assert.equal((await staff(`/admin/chat/${t.id}`)).status, 404);
  assert.equal((await v.get()).messages.length, 0); await v.say('hello again'); assert.equal(newest().id, t.id + 1, 'the old number is not used again');
  assert.equal((await rm(boss, newest().id, true)).to, '/admin/inbox?gone=1'); assert.match((await boss('/admin/activity')).text, /Deleted ticket/);
  // The AI is still writing when the chat is deleted.
  const w = outsideWorld(), real = globalThis.fetch; let free; const hold = new Promise((r) => { free = r; }); globalThis.fetch = async (u, o) => { if (String(u).includes('deepseek')) await hold; return real(u, o); }; aiOn(true);
  try { const x = talk(); await x.say('What are the fees?'); await x.say('Al'); await x.say('al@example.com'); const { id } = newest(); await soon(() => T.working.has(id)); await boss(`/admin/chat/${id}`, { do: 'delete' }); free(); await soon(() => !T.working.has(id)); assert.ok(!one('SELECT 1 FROM messages WHERE ticket_id=?', id)); } finally { w.done(); aiOn(false); }
});
test('notes about a person follow them, stay with the team, and go when they go', async () => {
  const v = talk(); await v.say('First question'); const a = newest(), ab = (id, b) => boss(`/admin/chat/${id}`, b), about = async (id) => JSON.parse((await ab(id)).text).about.map((n) => n.text);
  await ab(a.id, { do: 'about', text: 'Prefers <calls>' }); await v.say('Noa'); await v.say('Noa@example.com');
  const v2 = talk(); await v2.say('Second question'); await v2.say('Noa'); await v2.say('noa@example.com'); const b = newest(); assert.deepEqual(await about(b.id), ['Prefers <calls>'], 'a note written before the address was given still follows');
  assert.ok(!JSON.stringify([await v.get(), await v2.get()]).includes('Prefers')); assert.match((await boss(`/admin/tickets/${b.id}`)).text, /Prefers &lt;calls&gt;/);
  const x = talk(); await x.say('Someone else'); await x.say('Zed'); await x.say('zed@example.com'); assert.deepEqual(await about(newest().id), []); assert.equal((await ab(newest().id, { do: 'forget', note: String(one('SELECT max(id) n FROM people_notes').n) })).status, 400, 'only from the person it belongs to');
  assert.ok(!JSON.stringify(new DatabaseSync(path.join(process.env.DATA_DIR, 'whitmore.db'), { readOnly: true }).prepare('SELECT * FROM people_notes').all()).match(/Prefers|noa@/i), 'stored encrypted');
  await boss(`/admin/tickets/${b.id}/notes`, { note: 'Second note' }); await ab(a.id, { do: 'delete' }); assert.equal((await about(b.id)).length, 2, 'kept while they have another chat');
  await boss(`/admin/tickets/${b.id}/notes`, { drop: String(one('SELECT max(id) n FROM people_notes').n) }); assert.equal((await about(b.id)).length, 1); await ab(b.id, { do: 'delete' }); assert.equal(one('SELECT count(*) n FROM people_notes').n, 0);
});
test('formatting: only known fonts, sizes and colours, and each place shows what it can', async () => {
  const { html } = await import('../src/telegram.js'), { wa } = await import('../src/whatsapp.js'), { plain } = await import('../src/html.js'), x = '{color:red}{i}**Hi**{/i}{/color} {u}you{/u} {font:georgia}there{/font} {s}no{/s}';
  assert.equal(md(x).toString(), '<p><font color="#a3200d"><em><strong>Hi</strong></em></font> <u>you</u> <font face="Georgia,serif">there</font> <s>no</s></p>');
  assert.equal(html(x), '<i><b>Hi</b></i> <u>you</u> there <s>no</s>'); assert.equal(wa(x), '_*Hi*_ you there ~no~'); assert.equal(plain(x), 'Hi you there no');
  assert.equal(md('{font:constructor}<b onclick=x>{/font}{color:"x}').toString(), '<p>&lt;b onclick=x&gt;{color:&quot;x}</p>'); assert.ok(checkClaims('Returns are guar{i}ant{/i}**eed**.').length);
});
test('an AI draft comes back to the page without sending or showing the customer that someone types', async () => {
  const w = outsideWorld(), id = T.openTicket({ subject: 'Fees', category: 'support', channel: 'chat', email: 'dee@example.com', name: 'Dee', body: 'What are the fees?' });
  const real = globalThis.fetch; const typing = []; globalThis.fetch = async (u, o) => { if (String(u).includes('deepseek')) typing.push(T.working.has(id)); return real(u, o); };
  try {
    let r = await boss(`/admin/tickets/${id}/draft`, { x: '1' }); assert.equal(r.status, 400); assert.match(JSON.parse(r.text).error, /switched off/); aiOn(true);
    r = await boss(`/admin/tickets/${id}/draft`, { x: '1' }); assert.deepEqual(JSON.parse(r.text), { text: 'Read [fees](/fees).' }); assert.deepEqual(typing, [false]); assert.ok(!T.history(id).some((m) => m.author === 'ai'));
    assert.equal((await client()(`/admin/tickets/${id}/draft`, { x: '1' })).to, '/admin/login');
  } finally { w.done(); aiOn(false); }
});
test('messaging app icons show on the website only when connected and switched on', async () => {
  const home = async () => (await client()('/')).text, was = ['telegram_bot', 'whatsapp_number'].map((k) => [k, setting(k)]);
  try {
    setSetting('telegram_bot', ''); setSetting('whatsapp_number', ''); assert.doesNotMatch(await home(), /chat-apps/);
    setSetting('telegram_bot', 'WhitmoreTestBot'); setSetting('whatsapp_number', '+1 555 010 0000'); const t = await home(); assert.match(t, /class="chat-apps">.*wa\.me\/15550100000.*t\.me\/WhitmoreTestBot/s); assert.match(t, /class="foot-apps"/);
    setSetting('whatsapp_public', '0'); assert.doesNotMatch(await home(), /wa\.me/);
  } finally { setSetting('whatsapp_public', '1'); for (const [k, x] of was) setSetting(k, x); }
});
let dash; // Registering is rate limited, so a later test closes this account.
test('the customer dashboard shows real figures only', async () => {
  const c = dash = client(); await c('/register', { ...person, email: 'dash@example.com' });
  for (const u of ['', '/invest', '/loans', '/wallet', '/markets', '/messages', '/settings']) { const r = await c(`/account${u}`); assert.equal(r.status, 200, u); assert.doesNotMatch(r.text, /class="status"/); }
  assert.match((await c('/account')).text, /€0\.00/); const w = (await c('/account/wallet')).text; assert.match(w, /takes no deposits/); assert.doesNotMatch(w, /<button[^>]* disabled/, 'no button that does nothing'); assert.equal((await client()('/account/wallet')).to, '/login');
});
test('competitor checks refuse private addresses and keep the last good result', async () => {
  const { isPublic, fetchPage, checkRates, toText } = await import('../src/rates.js');
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', '::ffff:127.0.0.1']) assert.equal(isPublic(ip), false, ip);
  assert.equal(isPublic('8.8.8.8'), true);
  for (const u of ['http://example.com', 'https://127.0.0.1/', 'https://[::1]/', 'https://localhost/', 'https://2130706433/', 'https://example.com:8443/', 'file:///etc/passwd']) await assert.rejects(fetchPage(u), undefined, u);
  assert.equal(toText('<script>x</script><p>Rate&nbsp;5%</p>'), 'Rate 5%');
  const real = globalThis.fetch; let asked;
  globalThis.fetch = async (_u, o) => { asked = JSON.parse(o.body); return new Response(JSON.stringify({ choices: [{ message: { content: '{"rates":"- Loans from 9%","advice":"Keep the fee."}' } }] })); };
  try {
    setSetting('deepseek_on', '1'); setSetting('deepseek_key', 'k'); setSetting('job_research_provider', 'deepseek');
    const id = Number(run("INSERT INTO competitors(name,url) VALUES('Rival','https://rival.example/rates')").lastInsertRowid), get = () => one('SELECT * FROM competitors WHERE id=?', id);
    assert.equal(await checkRates(get(), async () => `<p>Loans from 9%. ${'word '.repeat(80)}</p>`), true);
    assert.match(asked.messages[1].content, /Loans from 9%/); assert.equal(get().rates, '- Loans from 9%');
    assert.equal(await checkRates(get(), async () => { throw new Error('down'); }), false);
    assert.equal(get().rates, '- Loans from 9%'); assert.equal(get().error, 'down');
  } finally { globalThis.fetch = real; }
});
test('backups open and hold the data', async () => {
  const { execFileSync } = await import('node:child_process'); const { DatabaseSync } = await import('node:sqlite');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wdc-b-'));
  fs.writeFileSync(path.join(dir, 'keep-me.db'), 'other');
  for (let i = 0; i < 16; i++) fs.writeFileSync(path.join(dir, `whitmore-2020-01-${String(i + 1).padStart(2, '0')}T00-00-00-000Z.db`), '');
  execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', 'scripts/backup.js', path.join(process.env.DATA_DIR, 'whitmore.db'), dir]);
  const files = fs.readdirSync(dir).filter((f) => f.startsWith('whitmore-')).sort();
  assert.equal(files.length, 14); assert.ok(fs.existsSync(path.join(dir, 'keep-me.db')));
  assert.ok(new DatabaseSync(path.join(dir, files.at(-1))).prepare('SELECT count(*) n FROM plans').get().n >= 8);
});
test('fixed-term rates are recorded but never shown before opening', async () => {
  const boss = await newAdmin('rates@example.com', 'super'), p = one("SELECT * FROM plans WHERE slug='fixed-6'");
  const save = (rate, more = {}) => boss('/admin/plans', { id: p.id, kind: 'fixed', name: p.name, months: '6', minimum: '500', exit: '60', rate, about: 'Half a year.', pos: '2', visible: '1', ...more });
  assert.equal((await save('7.77')).to, '/admin/plans?ok=1'); assert.equal((await save('8.88')).to, '/admin/plans?ok=1'); await save('8.88');
  assert.deepEqual(all('SELECT rate FROM rates ORDER BY id').map((r) => r.rate), ['7.77', '8.88']);
  assert.equal((await save('500')).status, 400); assert.equal((await save('5', { months: '0' })).status, 400); assert.equal((await save('5', { kind: 'loan' })).status, 400);
  for (const u of ['/', '/llms.txt', ...PATHS]) assert.ok(!(await client()(u)).text.includes('8.88'), u);
  assert.match((await boss('/admin/plans')).text, /7\.77% a year/);
});
test('loan levels must make sense', async () => {
  const boss = await newAdmin('levels@example.com', 'super'), save = (b) => boss('/admin/plans/fees', { management_fee: '1.5', loan_fee: '1', ...b });
  assert.equal((await save({ loan_warn: '110', loan_sale: '115' })).status, 400); assert.equal((await save({ loan_warn: '150', loan_sale: '115' })).status, 400);
  assert.equal((await save({ loan_warn: '135', loan_sale: '120', loan_hours: '24' })).to, '/admin/plans?ok=1');
  assert.match((await client()('/loan-health')).text, /135% or less/);
});
test('every link on the public pages works', async () => {
  const c = client(), seen = new Set(['/']);
  for (const u of seen) { const r = await c(u); assert.ok(r.status < 400, `${u} ${r.status}`); if (!/^text|<html/.test(r.text.slice(0, 200)) || /^\/(login|register|forgot)/.test(u)) continue; for (const [, x] of r.text.matchAll(/href="(\/[^"#?]*)/g)) if (!/\.\w+$/.test(x)) seen.add(x); }
  assert.ok(seen.size > 95);
});
test('an update keeps the data of a site already running', async () => {
  const { execFileSync } = await import('node:child_process'); const { DatabaseSync } = await import('node:sqlite');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wdc-u-')), file = path.join(dir, 'whitmore.db'), env = { ...process.env, DATA_DIR: dir, DB_FILE: file };
  const start = () => execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', "import('./src/db.js')"], { env });
  start();
  let d = new DatabaseSync(file); // Put it back to how the first version left it, with edits by the team.
  d.exec(`DELETE FROM plans WHERE kind='fixed'; DROP TABLE rates; UPDATE plans SET data='{"term":"No fixed term","notice":"7 days to withdraw","minimum":150,"about":"Ours"}' WHERE slug='flex'; INSERT INTO plans(kind,slug,name,data,pos) VALUES('fixed','fixed-1','Fixed 1 month','{"months":1,"minimum":250,"exit":0,"rate":"","about":"x"}',9); INSERT INTO blocks VALUES('fixed_exit','You can ask to leave early after the first 7 days. Ours.'); DELETE FROM articles WHERE id>10; DELETE FROM articles WHERE slug='staking-explained'; UPDATE plans SET name='Our name' WHERE slug='core'; INSERT INTO blocks VALUES('home_title','Our headline'); INSERT INTO tickets(subject,category,channel,status,email,name,created,updated) VALUES('Keep','support','web','open','a@b.co','A','x','x'); PRAGMA user_version=0`); d.close();
  start(); start();
  d = new DatabaseSync(file); const n = (q) => Object.values(d.prepare(q).get())[0];
  assert.equal(n("SELECT count(*) FROM plans WHERE kind='fixed' AND visible=1"), 4); assert.equal(n("SELECT visible FROM plans WHERE slug='fixed-1'"), 0); assert.deepEqual(JSON.parse(n("SELECT data FROM plans WHERE slug='flex'")), { term: '3 months', notice: 'At the end of the term', minimum: 150, about: 'Ours' }); assert.match(n("SELECT value FROM blocks WHERE key='fixed_exit'"), /at least .* months.* Ours\.$/); assert.equal(n('SELECT count(*) FROM articles'), 39); assert.equal(n("SELECT name FROM plans WHERE slug='core'"), 'Our name');
  assert.equal(n("SELECT value FROM blocks WHERE key='home_title'"), 'Our headline'); assert.equal(n('SELECT count(*) FROM tickets'), 1); d.close();
});
test('market prices and news: parsed, filtered, and hidden when out of date', async () => {
  const M = await import('../src/market.js'); const c = client(), t = Math.floor(Date.now() / 1000), ago = (h) => new Date(Date.now() - h * 36e5).toUTCString();
  assert.ok((await c('/markets')).text.includes('Prices are being updated'), 'no prices is said plainly');
  const pages = {
    'Ticker?': JSON.stringify({ error: [], result: { XXBTZUSD: { c: ['50000.5', '1'] }, XETHZUSD: { c: ['2000', '1'] }, SOLUSD: { c: ['bad'] } } }),
    'OHLC?pair=XBTUSD': JSON.stringify({ error: [], result: { XXBTZUSD: Array.from({ length: 168 }, (_, i) => [t - (168 - i) * 3600, '1', '1', '1', '40000.4', '1', '1', 1]), last: t } }), 'OHLC?': JSON.stringify({ error: ['EGeneral:Too many requests'] }),
    eurofxref: `<Cube time='${new Date().toISOString().slice(0, 10)}'><Cube currency='USD' rate='1.25'/><Cube currency='GBP' rate='1.0'/></Cube>`,
    cointelegraph: `<rss><item><title><![CDATA[Bitcoin &amp; <b>ether</b> <script>x</script> rise]]></title><link>https://news.example/a?utm_source=rss&amp;id=2</link><pubDate>${ago(1)}</pubDate></item><item><title>Bad link</title><link>javascript:alert(1)</link><pubDate>${ago(1)}</pubDate></item><item><title>Hot PRESALE now</title><link>https://news.example/b</link><pubDate>${ago(2)}</pubDate></item></rss>`,
  };
  const read = async (u) => { const k = Object.keys(pages).find((x) => u.includes(x)); if (!k) throw new Error('down'); return pages[k]; };
  assert.deepEqual([await M.refreshPrices(read), await M.refreshCharts(read, 0), await M.refreshFx(read), await M.refreshNews(read)], [true, true, true, true]);
  const { coins } = M.market(); assert.deepEqual(coins.map((x) => x.sym), ['BTC', 'ETH']); assert.equal(coins[0].change.toFixed(1), '25.0'); assert.equal(coins[1].change, null);
  assert.equal(M.fx().perUsd.GBP, 0.8); assert.equal(M.fx().perUsd.EUR, 0.8); assert.equal(M.newsProblems().length, 2);
  assert.deepEqual(M.news().map((x) => x.url), ['https://news.example/a?id=2']);
  for (const u of ['/', '/news', '/markets']) { const r = await c(u); assert.equal(r.status, 200); assert.ok(!r.text.includes('<script>x') && !r.text.includes('javascript:')); }
  assert.ok((await c('/')).text.includes('$50,000.50')); assert.ok((await c('/')).text.includes('Bitcoin &amp; '));
  assert.equal(await M.refreshPrices(async () => { throw new Error('down'); }), false); assert.equal(M.market().coins.length, 2, 'the last good prices stay');
  run('UPDATE feeds SET fetched=? WHERE key=?', new Date(Date.now() - 25 * 36e5).toISOString(), 'prices'); assert.equal(M.market().coins.length, 0, 'day-old prices are not shown');
  setSetting('news_on', '0'); assert.equal(M.news().length, 0); setSetting('news_on', '1');
});
test('the shine setting changes the public pages, not admin', async () => {
  const c = client(), a = await newAdmin('look@example.com', 'super');
  assert.ok((await c('/')).text.includes('shine s2')); assert.ok(!(await a('/admin/settings')).text.includes('shine s2'));
  assert.equal((await a('/admin/settings', { part: 'look', shine: '3' })).status, 302); assert.ok((await c('/fees')).text.includes('shine s3'));
  await a('/admin/settings', { part: 'look', shine: '"><script>' }); assert.equal(setting('shine'), '3'); setSetting('shine', '2');
});
test('newsletter: nothing is kept until the person confirms, and leaving works', async () => {
  const c = client(), e = 'reader@example.com', saved = () => one('SELECT * FROM contacts WHERE email=?', e);
  assert.equal((await c('/newsletter', { email: e })).status, 400, 'needs agreement');
  assert.equal((await c('/newsletter', { email: 'nope', agree: 'on' })).status, 400);
  assert.equal((await c('/newsletter', { email: e, agree: 'on' })).status, 200); assert.equal(saved(), undefined);
  const u = new URL(one('SELECT text FROM outbox WHERE recipient=?', e).text.match(/http\S+/)[0]);
  assert.equal((await c(u.pathname + u.search)).status, 200); assert.equal(saved(), undefined, 'opening the link is not enough');
  assert.equal((await c(u.pathname + u.search.replace('reader', 'other'), { ok: '1' })).status, 400);
  assert.equal((await c(u.pathname + u.search, { ok: '1' })).status, 200); assert.match(saved().source, /confirmed/);
  await c(`/unsubscribe?e=${encodeURIComponent(e)}&s=${sec.sign(`unsub:${e}`)}`, { ok: '1' }); assert.equal(saved().unsubscribed, 1);
});
test('contact needs agreement, sign-up records it, and no postal address is shown', async () => {
  const c = client(), form = { name: 'A', email: 'ask@example.com', topic: 'support', message: 'Hello' };
  assert.equal((await c('/contact', form)).status, 400); assert.match((await c('/contact', { ...form, agree: 'on' })).text, /WDC-\d+/);
  assert.match(one("SELECT accepted FROM customers WHERE email='person@example.com'").accepted, /version of/);
  setSetting('postal_address', '12 Secret Street'); for (const u of PATHS) assert.ok(!(await c(u)).text.includes('Secret Street'), u); setSetting('postal_address', '');
});
test('search finds pages, guides and questions, and is safe', async () => {
  assert.equal(search('scams')[0].path, '/avoid-scams'); assert.ok(search('margin call').some((r) => r.path.startsWith('/learn/'))); assert.ok(search('forgot password').some((r) => r.kind === 'Question')); assert.deepEqual(search('the'), []);
  const r = await client()('/search?q=' + encodeURIComponent('"><script>x</script>')); assert.equal(r.status, 200); assert.ok(!r.text.includes('<script>x'));
});
test('page text shows the current figures, and links to a section exist', async () => {
  const c = client(); setSetting('loan_warn', '137'); assert.match((await c('/how-borrowing-works')).text, /At 137% security/); setSetting('loan_warn', '130');
  for (const u of PATHS) { const t = (await c(u)).text, main = t.slice(t.indexOf('<main'), t.indexOf('</main>')); assert.ok(!/\{\{|undefined|\[object/.test(main), u); for (const [, id] of main.matchAll(/href="#([^"]+)"/g)) assert.ok(t.includes(`id="${id}"`), `${u}#${id}`); assert.equal(t.match(/<h1/g).length, 1, u); }
});
test('nobody can invest for less than three months, on any page or in admin', async () => {
  const c = client(), boss = await newAdmin('months@example.com', 'super');
  for (const u of [...PATHS, '/invest/flex', '/llms.txt']) assert.ok(!/1 to 24 months|7 days(’|'|&#39;) notice|7 days to withdraw|first 7 days|No fixed term|Fixed 1 month|>1 month</.test((await c(u)).text), u);
  for (const a of all('SELECT * FROM articles')) assert.ok(!/7 days' notice|1 to 24 months/.test(a.body), a.slug);
  const plan = { kind: 'invest', name: 'Quick', notice: 'At the end', minimum: '100', about: 'Short.', pos: '9', visible: '1' };
  assert.equal((await boss('/admin/plans', { ...plan, term: '2 months' })).status, 400); assert.equal((await boss('/admin/plans', { ...plan, term: 'No fixed term' })).status, 400);
  assert.equal((await boss('/admin/plans', { kind: 'fixed', name: 'F', months: '1', minimum: '1', exit: '0', rate: '', about: 'x', pos: '9', visible: '1' })).status, 400);
  assert.equal((await boss('/admin/plans/fees', { min_months: '4' })).status, 400);
});
const FROM = { smtp_host: 'mail.example', smtp_from: 'W <news@example.com>', postal_address: 'PO Box 9, Austin' };
const mailOn = (on) => Object.entries(FROM).forEach(([k, v]) => setSetting(k, on ? v : ''));
const postbox = () => { const sent = []; return { sent, sendMail: async (m) => { sent.push(m); } }; };
test('newsletters: only confirmed people, an address and a way to leave, once', async () => {
  const boss = await newAdmin('news@example.com', 'admin', ['contacts']), add = (e, conf, off) => run('INSERT INTO contacts(email,source,confirmed,unsubscribed,created) VALUES(?,?,?,?,?)', e, 'x', conf, off, now());
  run('UPDATE contacts SET unsubscribed=1'); run("UPDATE outbox SET status='sent' WHERE status='queued'");
  add('in@example.com', '2026-12-23', 0); add('late@example.com', '2026-12-23', 0); add('list@example.com', null, 0); add('gone@example.com', '2026-12-23', 1);
  const text = { subject: 'New guides', body: '## Hello\n\nThree new guides.' };
  assert.equal((await boss('/admin/newsletters/new', { ...text, body: 'Guaranteed returns.' })).status, 400);
  const at = new URL((await boss('/admin/newsletters/new', { ...text, do: 'save' })).to, base).pathname, id = Number(at.split('/').pop()), state = () => one('SELECT * FROM newsletters WHERE id=?', id);
  assert.match((await boss(at, { ...text, do: 'send', sure: 'on' })).text, /postal address is missing/); assert.equal(state().status, 'draft');
  mailOn(true);
  assert.equal((await boss(at, { ...text, do: 'send' })).status, 400, 'the box must be ticked');
  assert.equal((await boss(at, { ...text, do: 'send', sure: 'on', send_at: '2020-01-01T10:00' })).status, 400);
  assert.equal((await boss(at, { ...text, do: 'send', sure: 'on', send_at: '2099-01-01T10:00' })).status, 302); assert.equal(state().status, 'scheduled');
  sendDue(); assert.equal(state().status, 'scheduled');
  run("UPDATE newsletters SET send_at='2020-01-01T00:00:00.000Z' WHERE id=?", id); sendDue(); sendDue(); assert.deepEqual([state().status, state().recipients], ['sent', 2]);
  assert.equal((await boss(at, { ...text, subject: 'Changed', do: 'save' })).status, 400); assert.equal(state().subject, 'New guides');
  await client()(`/unsubscribe?e=late%40example.com&s=${sec.sign('unsub:late@example.com')}`, { 'List-Unsubscribe': 'One-Click' });
  run("INSERT INTO outbox(recipient,subject,html,text,status,created) VALUES('reset@example.com','Reset','h','t','queued',?)", now());
  const b = postbox(); await flushOutbox(b); await flushOutbox(b);
  assert.deepEqual(b.sent.map((m) => m.to), ['reset@example.com', 'in@example.com'], 'password resets go first, and someone who left gets nothing');
  assert.match(b.sent[1].html, /PO Box 9/); assert.match(b.sent[1].headers['List-Unsubscribe'], /unsubscribe\?e=in%40/);
  const u = new URL(b.sent[1].text.match(/Unsubscribe: (\S+)/)[1]); await client()(u.pathname + u.search, { 'List-Unsubscribe': 'One-Click' }); assert.equal(one("SELECT unsubscribed FROM contacts WHERE email='in@example.com'").unsubscribed, 1);
  mailOn(false);
});
test('an email server that is down does not lose email', async () => {
  mailOn(true); run("UPDATE outbox SET status='sent' WHERE status='queued'");
  for (const e of ['a@example.com', 'b@example.com']) run("INSERT INTO outbox(recipient,subject,html,text,status,created) VALUES(?,'S','h','t','queued',?)", e, now());
  let tries = 0; await flushOutbox({ sendMail: async () => { tries++; throw new Error('ECONNREFUSED'); } });
  assert.equal(tries, 1); assert.match(one("SELECT error FROM health WHERE key='mail'").error, /REFUSED/);
  const b = postbox(); await flushOutbox(b); assert.deepEqual(b.sent.map((m) => m.to), ['b@example.com'], 'the first one waits before its next try');
  run('UPDATE outbox SET next_at=0'); await flushOutbox(b); assert.equal(b.sent.length, 2); assert.equal(one("SELECT error FROM health WHERE key='mail'").error, null); mailOn(false);
});
let desk; // One admin for the next two tests, because setting up admins is rate limited.
test('writing first, saved replies and team alerts', async () => {
  const boss = desk = await newAdmin('writer@example.com', 'admin', ['tickets', 'customers']), alert = () => one("SELECT * FROM outbox WHERE recipient='team@example.com'");
  assert.equal((await boss('/admin/newsletters')).status, 403); setSetting('alert_email', 'team@example.com');
  await boss('/admin/replies', { title: 'Opening', body: 'Hello {{name}}, we are not open yet.' });
  const id = Number((await boss('/admin/write', { name: 'Ann Lee', email: 'annlee@example.com', subject: 'Your question', message: 'Thank you for calling.' })).to.match(/tickets\/(\d+)/)[1]);
  assert.match(one("SELECT subject FROM outbox WHERE recipient='annlee@example.com'").subject, new RegExp(`WDC-${id}`)); assert.ok(!alert(), 'no alert for our own message');
  assert.match((await boss(`/admin/tickets/${id}?reply=${one('SELECT id FROM replies').id}`)).text, /Hello Ann, we are not open yet/);
  T.openTicket({ subject: 'Private words', category: 'support', channel: 'form', email: 'x@example.com', name: 'X', body: 'Secret' });
  assert.ok(alert() && !/Private|Secret/.test(alert().subject + alert().text)); setSetting('alert_email', '');
});
test('people can download their information and close their account', async () => {
  const c = client(), n = () => one('SELECT count(*) n FROM tickets').n, before = n(); await c('/register', { ...person, email: 'leaver@example.com' });
  await c('/account/messages', { subject: 'Q', category: 'support', message: 'Mine' }); await c('/account/messages', { subject: 'Bad', category: 'complaint', message: 'Unhappy' });
  const d = JSON.parse((await c('/account/data')).text); assert.equal(d.account.email, 'leaver@example.com'); assert.equal(d.messages.length, 2); assert.ok(!('password' in d.account));
  assert.equal((await client()('/account/data')).to, '/login');
  assert.match((await c('/account/close', { sure: 'on', password: 'wrong' })).text, /Not closed/); assert.match((await c('/account/close', { sure: 'on', password: person.password })).text, /account is closed/);
  assert.ok(!one("SELECT 1 FROM customers WHERE email='leaver@example.com'")); assert.equal((await c('/account')).to, '/login'); assert.equal(n(), before + 1, 'only the complaint is kept');
  const boss = desk, c2 = dash; const id = one("SELECT id FROM customers WHERE email='dash@example.com'").id;
  assert.equal((await boss(`/admin/customers/${id}`, { do: 'close', confirm: 'other@example.com' })).status, 400); assert.equal(JSON.parse((await boss(`/admin/customers/${id}/data`)).text).account.email, 'dash@example.com');
  await boss(`/admin/customers/${id}`, { do: 'close', confirm: 'dash@example.com' }); assert.ok(!one('SELECT 1 FROM customers WHERE id=?', id)); assert.equal((await c2('/account')).to, '/login');
});
test('admin: own password, health page, exports, every page opens', async () => {
  assert.equal((await boss('/admin/me', { old: 'nope', password: 'a brand new phrase' })).status, 400); assert.match((await boss('/admin/me', { old: 'another long phrase', password: 'a brand new phrase' })).text, /Password changed/);
  const home = await boss('/admin'); assert.equal(home.status, 200);
  for (const [, u] of home.text.matchAll(/<a href="(\/admin[^"]*)"/g)) assert.equal((await boss(u)).status, 200, u);
  assert.match((await boss('/admin/health')).text, /No backup found|Newest copy/); assert.match((await boss('/admin/contacts/export')).text, /"email","name"/); assert.match((await boss('/admin/activity/export')).text, /Changed own password/);
  assert.ok(csv([['=1+1', 'a "b"']]).includes(`"'=1+1","a ""b"""`));
});
test('one guide a week, taken from the list', async () => {
  const real = globalThis.fetch, put = (o) => Object.entries(o).forEach(([k, v]) => setSetting(k, v)); let fail = true;
  put({ openai_on: '1', openai_key: 'k', job_marketing_provider: 'openai', job_marketing_mode: 'manual', guide_weekly: '1', guide_topics: 'Halving\nSecond', guide_next: '0' });
  const text = JSON.stringify({ title: 'What a halving is', summary: 'S', topic: 'Odd', body: 'Text' });
  globalThis.fetch = async (u, o) => (String(u).includes('api.openai.com') ? new Response(JSON.stringify(fail ? { error: { message: 'busy' } } : { output: [{ content: [{ type: 'output_text', text }] }] }), { status: fail ? 500 : 200 }) : real(u, o));
  try {
    const t = Date.now(); await assert.rejects(weeklyGuide(t)); assert.equal(setting('guide_topics'), 'Halving\nSecond'); assert.equal(await weeklyGuide(t + 36e5), false);
    fail = false; assert.equal(await weeklyGuide(t + 9e7), true); assert.equal(setting('guide_topics'), 'Second'); assert.equal(await weeklyGuide(t + 2 * 864e5), false);
    const a = one("SELECT * FROM articles WHERE title='What a halving is'"); assert.deepEqual([a.status, a.topic], ['draft', 'Basics']);
  } finally { globalThis.fetch = real; put({ openai_on: '0', guide_weekly: '0', guide_topics: '' }); }
});
test('Microsoft mailbox: only a super admin connects it, mail becomes tickets once, and replies go out through it', async () => {
  const M = await import('../src/microsoft.js'), { pollInbox } = await import('../src/mail.js'), real = globalThis.fetch, log = [], ID = '11111111-2222-3333-4444-555555555555';
  let inbox = [], refused = null, down = false; const mime = (id) => `From: Cara <cara@example.com>\r\nTo: s@x.co\r\nSubject: Help ${id}\r\n\r\nHello from ${id}`;
  const J = (d, status = 200) => new Response(JSON.stringify(d), { status });
  globalThis.fetch = async (u, o = {}) => {
    u = String(u); if (u.startsWith(base)) return real(u, o); log.push({ u, o });
    if (u.includes('/oauth2/v2.0/token')) return refused ? J({ error: 'invalid_grant', error_description: refused }, 400) : J({ access_token: 'pass', refresh_token: `key-${log.length}`, expires_in: 3600, scope: 'Mail.Read Mail.Send User.Read' });
    if (down) return J({ error: { message: 'Busy' } }, 503);
    if (u.includes('/me?')) return J({ mail: 'Help@Example.com' });
    if (u.endsWith('/$value')) return new Response(mime(u.match(/messages\/(.+)\/\$value/)[1]));
    if (u.includes('/messages?')) return J({ value: inbox });
    if (u.endsWith('/sendMail')) return new Response(null, { status: 202 });
  };
  try {
    app.set('trust proxy', 1); // Its own addresses, so it does not use up the other tests' limits.
    const from = (n) => { const c = client(); return (u, b) => c(u, b, { 'x-forwarded-for': `203.0.113.${n}` }); };
    const staff = await newAdmin('ms-staff@example.com', 'admin', ['settings'], from(21)), boss = await newAdmin('ms-boss@example.com', 'super', [], from(22)), other = await newAdmin('ms-other@example.com', 'super', [], from(23));
    for (const u of ['/admin/microsoft/start', '/admin/microsoft/callback?code=x&state=y']) assert.equal((await staff(u)).status, 403, u);
    assert.equal((await staff('/admin/microsoft', { do: 'off' })).status, 403); assert.ok(!(await staff('/admin/settings')).text.includes('Client secret value'));
    const save = (x) => boss('/admin/microsoft', { do: 'save', app: ID, tenant: ID, secret: 'a-secret~value.1234567', ...x });
    assert.match((await save({ secret: ID })).text, /That is the Secret ID/); assert.equal((await save({ app: 'x' })).status, 400); assert.equal((await save()).status, 302);
    const seen = (await boss('/admin/settings')).text; assert.ok(!seen.includes('a-secret~value')); assert.ok(seen.includes(M.CALLBACK)); assert.notEqual(one("SELECT value FROM settings WHERE key='ms_secret'").value, 'a-secret~value.1234567');
    const go = async () => new URL((await boss('/admin/microsoft/start')).to), to = await go(), back = (s) => `/admin/microsoft/callback?code=c&state=${s}`, state = to.searchParams.get('state');
    assert.equal(to.origin + to.pathname, `https://login.microsoftonline.com/${ID}/oauth2/v2.0/authorize`); assert.equal(to.searchParams.get('scope'), 'offline_access User.Read Mail.Read Mail.Send'); assert.equal(to.searchParams.get('redirect_uri'), M.CALLBACK);
    assert.equal((await boss(back('made-up'))).status, 400); assert.equal((await other(back(state))).status, 400, 'someone else cannot finish it'); assert.equal(M.msOn(), false);
    assert.match((await boss(`/admin/microsoft/callback?error=access_denied&state=${(await go()).searchParams.get('state')}`)).text, /cancelled/);
    const s2 = (await go()).searchParams.get('state'); assert.equal((await boss(back(s2))).status, 302); assert.equal(M.msAddress(), 'help@example.com'); assert.equal((await boss(back(s2))).status, 400, 'works once');
    // Reading
    const soon = new Date(Date.now() + 1000).toISOString(), answered = [], hands = { ...T, answer: (id) => answered.push(id) }; inbox = [{ id: 'm1', receivedDateTime: soon }];
    await pollInbox(hands); await pollInbox(hands); assert.equal(answered.length, 1); assert.equal(one("SELECT count(*) n FROM tickets WHERE email='cara@example.com'").n, 1);
    down = true; inbox.push({ id: 'm2', receivedDateTime: soon }); await pollInbox(hands); assert.match(one("SELECT error FROM health WHERE key='inbox'").error, /Busy/);
    down = false; await pollInbox(hands); assert.equal(answered.length, 2, 'nothing is lost after an outage'); assert.equal(one("SELECT error FROM health WHERE key='inbox'").error, null);
    // Sending
    run("UPDATE outbox SET status='sent' WHERE status='queued'"); await boss('/admin/microsoft', { do: 'test' }); await flushOutbox();
    const sent = log.find((x) => x.u.endsWith('/sendMail')), raw = Buffer.from(sent.o.body, 'base64').toString(); assert.match(raw, /From: Whitmore Digital Capital <help@example.com>/); assert.match(raw, /To: ms-boss@example.com/); assert.equal(one('SELECT status FROM outbox ORDER BY id DESC LIMIT 1').status, 'sent');
    assert.equal(await receive('From: help@example.com\r\nSubject: x\r\n\r\ny', T), null, 'our own address is skipped');
    await boss('/admin/microsoft', { do: 'off' }); assert.equal(M.msOn(), false); assert.equal(setting('ms_refresh'), '');
    // Without a secret: none is sent, PKCE still is, and a Web address is explained.
    assert.equal((await save({ secret: '', tenant: 'common', open: '1' })).status, 302); assert.equal(setting('ms_secret'), '');
    const s3 = await go(); assert.equal(s3.pathname, '/common/oauth2/v2.0/authorize'); assert.equal((await boss(back(s3.searchParams.get('state')))).status, 302);
    const last = log.findLast((x) => x.u.includes('/token')).o.body; assert.equal(last.get('client_secret'), null); assert.ok(last.get('code_verifier')); assert.equal(M.msOn(), true);
    refused = 'AADSTS7000218: must contain client_secret'; assert.match((await boss(back((await go()).searchParams.get('state')))).text, /redirect address is saved under Web/);
    assert.equal((await save({ tenant: 'nonsense' })).status, 400); refused = 'AADSTS7000222: expired'; assert.match((await boss(back((await go()).searchParams.get('state')))).text, /client secret has expired/);
  } finally { globalThis.fetch = real; app.set('trust proxy', 0); M.msDisconnect(); }
});
test('database steps that servers already ran are never edited', async () => {
  // A running server does each step once, so a change to an old one never reaches it. Add a new step instead, then update both values.
  const { STEPS } = await import('../src/db.js'), n = 11;
  assert.equal(STEPS.length, n + 15); assert.equal(sec.sha(STEPS.slice(0, n).map(String).join()).slice(0, 16), '64aee830de57773b');
});
test('admin two-step can be switched off and on from the server', async () => {
  app.set('trust proxy', 1); // Own addresses, so the sign-in limits do not clash with other tests.
  try {
    const email = '2fa@example.com', pw = 'another long phrase', far = (n) => { const c = client(); return (u, b) => c(u, b, { 'x-forwarded-for': `198.51.100.${n}` }); };
    await newAdmin(email, 'super', [], far(1));
    const login = (c) => c('/admin/login', { email, password: pw });
    // On by default: the password alone stops at the two-step code.
    let c = far(2); assert.match((await login(c)).text, /Six-digit code/); assert.equal((await c('/admin')).to, '/admin/login');
    // Off: the password alone signs in, and the saved authenticator is cleared.
    setSetting('admin_2fa', '0'); run('UPDATE admins SET totp=NULL, totp_step=0');
    c = far(3); assert.equal((await login(c)).to, '/admin'); assert.match((await c('/admin')).text, /Hello/);
    // Back on: the next sign in asks to set up an authenticator again.
    setSetting('admin_2fa', '1'); run("DELETE FROM sessions WHERE kind='admin'");
    c = far(4); assert.match((await login(c)).text, /Set up two-step login/);
  } finally { setSetting('admin_2fa', '1'); app.set('trust proxy', 0); }
});
test('reset-admin links an existing admin and refuses an unknown one', async () => {
  const { execFileSync } = await import('node:child_process');
  run("INSERT OR IGNORE INTO admins(email,name,role,created) VALUES('reset-me@example.com','R','super',?)", now());
  const runIt = (email) => { try { return { out: execFileSync('node', ['--disable-warning=ExperimentalWarning', 'scripts/reset-admin.js', email], { env: process.env, encoding: 'utf8' }), code: 0 }; } catch (e) { return { out: (e.stdout || '') + (e.stderr || ''), code: e.status }; } };
  const ok = runIt('reset-me@example.com'); assert.equal(ok.code, 0); assert.match(ok.out, /\/admin\/setup\?t=/);
  const before = one('SELECT count(*) n FROM admins').n, no = runIt('nobody-here@example.com');
  assert.equal(no.code, 1); assert.match(no.out, /No admin login/); assert.equal(one('SELECT count(*) n FROM admins').n, before, 'does not create an admin');
});
test('email runs two lanes: conversations via Microsoft, notifications and marketing via SMTP', async () => {
  const real = globalThis.fetch, graph = [];
  globalThis.fetch = async (u, o = {}) => { u = String(u); if (u.startsWith(base)) return real(u, o); if (u.includes('/oauth2/v2.0/token')) return new Response(JSON.stringify({ access_token: 'p', refresh_token: 'r', expires_in: 3600, scope: 'Mail.Read Mail.Send' })); if (u.endsWith('/sendMail')) { graph.push(Buffer.from(o.body, 'base64').toString()); return new Response(null, { status: 202 }); } return new Response('{}'); };
  const box = () => { const sent = []; return { sent, sendMail: async (m) => sent.push(m) }; };
  try {
    run("UPDATE outbox SET status='sent' WHERE status='queued'");
    setSetting('ms_refresh', 'r'); setSetting('ms_address', 'help@example.com'); // Microsoft connected
    Object.entries({ smtp_host: 'mail.example', smtp_from: 'W <news@example.com>' }).forEach(([k, v]) => setSetting(k, v));
    run("INSERT INTO outbox(recipient,subject,html,text,kind,status,created) VALUES('cust@example.com','[WDC-7] Re','h','t','reply','queued',?)", now());
    run("INSERT INTO outbox(recipient,subject,html,text,kind,status,created) VALUES('cust@example.com','Reset your password','h','t','note','queued',?)", now());
    let b = box(); await flushOutbox(b);
    assert.equal(graph.length, 1, 'the conversation reply went through Microsoft'); assert.match(graph[0], /To: cust@example.com/); assert.match(graph[0], /From: .*help@example.com/);
    assert.deepEqual(b.sent.map((m) => m.to), ['cust@example.com'], 'the notification went through SMTP');
    assert.equal(b.sent[0].replyTo, 'help@example.com', 'a reply to the notification comes back into the app');
    // SMTP missing: the notification falls back to Microsoft so sign-in and password emails are never lost.
    setSetting('smtp_host', ''); setSetting('smtp_from', ''); graph.length = 0;
    run("INSERT INTO outbox(recipient,subject,html,text,kind,status,created) VALUES('cust@example.com','Reset your password','h','t','note','queued',?)", now());
    await flushOutbox(); assert.equal(graph.length, 1, 'notification sent through Microsoft when SMTP is missing');
  } finally { globalThis.fetch = real; const M = await import('../src/microsoft.js'); M.msDisconnect(); ['smtp_host', 'smtp_from'].forEach((k) => setSetting(k, '')); }
});
test('replies and notes send without a page reload, and the SMTP test box sends only through SMTP', async () => {
  app.set('trust proxy', 1);
  try {
    const boss = await newAdmin('noreload@example.com', 'super', [], (() => { const c = client(); return (u, b, h = {}) => c(u, b, { 'x-forwarded-for': '203.0.113.77', ...h }); })());
    const id = T.openTicket({ subject: 'Hello', category: 'support', channel: 'email', email: 'c@example.com', name: 'C', body: 'Hi there' });
    // A normal post still redirects; an x-ajax post comes back as JSON with the refreshed thread.
    const plain = await boss(`/admin/tickets/${id}`, { do: 'send', message: 'Thanks for writing.' });
    assert.equal(plain.to, `/admin/tickets/${id}?ok=1`);
    const r = await boss(`/admin/tickets/${id}`, { do: 'send', message: 'A second reply.' }, { 'x-ajax': '1' });
    const d = JSON.parse(r.text); assert.equal(r.status, 200); assert.match(d.ok, /Reply sent/); assert.match(d.thread, /A second reply/);
    const note = JSON.parse((await boss(`/admin/tickets/${id}`, { do: 'note', message: 'Private note.' }, { 'x-ajax': '1' })).text); assert.match(note.ok, /internal note/); assert.match(note.thread, /Private note/);
    const empty = await boss(`/admin/tickets/${id}`, { do: 'send', message: '  ' }, { 'x-ajax': '1' }); assert.equal(empty.status, 400); assert.match(JSON.parse(empty.text).error, /Write a message/);
    // SMTP test: a bad address is refused, and with no SMTP set it says to fill it in (never silently uses Microsoft).
    setSetting('smtp_host', ''); setSetting('smtp_from', '');
    assert.match(JSON.parse((await boss('/admin/settings/test-mail', { to: 'not-an-email' })).text).error, /email address/);
    assert.match(JSON.parse((await boss('/admin/settings/test-mail', { to: 'me@example.com' })).text).error, /Fill in the sending server/);
  } finally { app.set('trust proxy', 0); }
});
test('settings forms save without a page reload', async () => {
  app.set('trust proxy', 1);
  try {
  const boss = await newAdmin('livesave@example.com', 'super', [], (() => { const c = client(); return (u, b, h = {}) => c(u, b, { 'x-forwarded-for': '203.0.113.88', ...h }); })());
  // Without x-ajax the save still redirects (works with JavaScript off).
  assert.equal((await boss('/admin/settings', { part: 'company', support_email: 'help@example.com' })).to, '/admin/settings?ok=1');
  // With x-ajax it comes back as JSON and the value is stored, no redirect.
  const ok = await boss('/admin/settings', { part: 'company', support_email: 'desk@example.com' }, { 'x-ajax': '1' });
  assert.equal(ok.status, 200); assert.match(JSON.parse(ok.text).ok, /Saved/); assert.equal(setting('support_email'), 'desk@example.com');
  // A bad value comes back as a JSON error, not an HTML page.
  const bad = await boss('/admin/settings', { part: 'company', support_email: 'desk@example.com', alert_email: 'nope' }, { 'x-ajax': '1' });
  assert.equal(bad.status, 400); assert.match(JSON.parse(bad.text).error, /team alerts/);
  // A claim the site may not make is refused as JSON too.
  const claim = await boss('/admin/settings', { part: 'company', support_email: 'desk@example.com', legal_name: 'FDIC insured bank' }, { 'x-ajax': '1' });
  assert.equal(claim.status, 400); assert.ok(JSON.parse(claim.text).error.length > 0);
  } finally { app.set('trust proxy', 0); }
});
