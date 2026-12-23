import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'wdc-'));
const { app } = await import('../src/app.js');
const { one, all, run, setSetting, setting, now } = await import('../src/db.js');
const { BLOCKS, TEMPLATES, REGIONS } = await import('../src/defaults.js');
const { checkClaims } = await import('../src/claims.js');
const sec = await import('../src/security.js');
const { invite, parseCsv } = await import('../src/admin.js');
const { receive, flushOutbox } = await import('../src/mail.js');
const { sendDue } = await import('../src/newsletter.js');
const { weeklyGuide } = await import('../src/guides.js');
const { csv } = await import('../src/admin-more.js');
const { PAGES, search } = await import('../src/pages.js');
const PATHS = [...PAGES.keys()];
const T = await import('../src/tickets.js');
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
async function newAdmin(email, role, perms = []) {
  const id = Number(run('INSERT INTO admins(email,name,role,perms,created) VALUES(?,?,?,?,?)', email, 'Admin', role, JSON.stringify(perms), now()).lastInsertRowid);
  const c = client();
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
test('public pages load, say the service is not open, and list no African country', async () => {
  const c = client();
  for (const u of ['/', '/invest', '/loans', '/how-returns-are-earned', ...PATHS, '/learn', '/learn/staking-explained', '/learn/laddering-terms', '/help', '/risk', '/security', '/terms', '/privacy', '/contact', '/register']) { const r = await c(u); assert.equal(r.status, 200, u); assert.match(r.text, /not open for investments, deposits or loans yet/, u); }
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
  for (const p of ['tickets', 'customers', 'plans', 'rates', 'pages', 'articles', 'contacts', 'email', 'ai', 'settings', 'team', 'activity']) {
    assert.equal((await boss(`/admin/${p}`)).status, 200, p);
    assert.equal((await helper(`/admin/${p}`)).status, p === 'tickets' ? 200 : 403, p);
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
  await boss('/admin/contacts', { source: 'event', agree: 'on', csv: 'email,name\nc1@example.com,"Lee, Sam"\nbad\nc1@example.com,x' });
  assert.equal(all('SELECT * FROM contacts').length, 1); assert.equal(one('SELECT name FROM contacts').name, 'Lee, Sam');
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
test('chat: the AI answers, a person takes over at any time, and can give it back', async () => {
  const real = globalThis.fetch, sent = []; let reply = { reply: 'Read [fees](/fees).', simple: true, needs_human: false }, hold = null;
  globalThis.fetch = async (u, o) => { if (!String(u).includes('api.deepseek.com')) return real(u, o); sent.push(o.body); if (hold) await hold; return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(reply) } }] })); };
  for (const [k, x] of [['deepseek_on', '1'], ['deepseek_key', 'k'], ['job_chat_provider', 'deepseek'], ['job_chat_mode', 'auto']]) setSetting(k, x);
  try {
    const boss = await newAdmin('chatter@example.com', 'admin', ['tickets']), post = (id, b) => boss(`/admin/chat/${id}`, b), v = talk();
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
test('phone alerts go only to real push services, to people who answer chats, and carry no customer words', async () => {
  const P = await import('../src/push.js'), a = one("SELECT id FROM admins WHERE email='chatter@example.com'").id, sub = (endpoint) => ({ endpoint, keys: { p256dh: 'p', auth: 'a' } });
  for (const e of ['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://evil.com/fcm.googleapis.com', 'https://fcm.googleapis.com.evil.com/x', 'https://notfcm.googleapis.com.co/']) assert.equal(P.subscribe(a, sub(e)), false, e);
  assert.ok(P.subscribe(a, sub('https://fcm.googleapis.com/fcm/send/1'))); const got = [], send = async (s, body) => { got.push(body); };
  await P.alertTeam({ title: 'New chat WDC-1', body: 'x', url: '/admin/chat#1' }, null, send); assert.equal(got.length, 1);
  run("UPDATE admins SET perms='[]' WHERE id=?", a); await P.alertTeam({ title: 't' }, null, send); assert.equal(got.length, 1); run(`UPDATE admins SET perms='["tickets"]' WHERE id=?`, a);
  await P.alertTeam({ title: 't' }, null, async () => { throw Object.assign(new Error('gone'), { statusCode: 410 }); }); assert.equal(P.devices(a), 0, 'a removed app is forgotten');
  assert.ok(!one("SELECT value FROM settings WHERE key='push_private'").value.includes(setting('push_private')));
});
let dash; // Registering is rate limited, so a later test closes this account.
test('the customer dashboard shows real figures only', async () => {
  const c = dash = client(); await c('/register', { ...person, email: 'dash@example.com' });
  for (const u of ['', '/invest', '/loans', '/wallet', '/markets', '/messages', '/settings']) { const r = await c(`/account${u}`); assert.equal(r.status, 200, u); assert.match(r.text, /not open for investments, deposits or loans yet/); }
  assert.match((await c('/account')).text, /€0\.00/); assert.match((await c('/account/wallet')).text, /<button class="btn" disabled>.*Deposit/); assert.equal((await client()('/account/wallet')).to, '/login');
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
  assert.ok((await c('/markets')).text.includes('not available right now'), 'no prices is said plainly');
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
  const boss = await newAdmin('self@example.com', 'super');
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
