import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'wdc-opening-'));
process.env.NODE_ENV = 'test';
const { app } = await import('../src/app.js');
const { db, one, run, now, setSetting, STEPS, block, blockRaw } = await import('../src/db.js');
await (await import('./licence-helper.js')).openEverywhere();
const { sha } = await import('../src/security.js');
const { BLOCKS, STATUS, TEMPLATES } = await import('../src/defaults.js');
const { say, openStatus, siteOpen, servicesIn, UNFINISHED } = await import('../src/opening.js');
const { PAGES, publicPages, planPages, coinList } = await import('../src/pages.js');
const { loadArticles, loadAnswers } = await import('../src/articles.js'), { CODES } = await import('../src/nowpayments.js');

let base, server;
before(async () => { server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`; });
after(async () => { await new Promise((r) => server.close(r)); db.close(); fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true }); });
const get = async (u, cookie = '') => { const r = await fetch(base + u, { headers: { cookie }, redirect: 'manual' }); assert.equal(r.status, 200, u); return r.text(); };
const admin = (role, perms = []) => { const t = randomUUID(), id = run('INSERT INTO admins(email,name,role,perms,totp,created) VALUES(?,?,?,?,?,?)', `${t}@example.test`, 'Boss', role, JSON.stringify(perms), 'x', now()).lastInsertRowid; run('INSERT INTO sessions VALUES(?,?,?,?,?)', sha(t), 'admin', id, 'full', Date.now() + 6e5); return `wdc_admin=${t}`; };
const press = (cookie, open) => fetch(`${base}/admin/go-live`, { method: 'POST', redirect: 'manual', headers: { cookie, origin: base }, body: new URLSearchParams({ do: 'words', open }) });
const plain = (s) => s.replace(/<(script|style|svg)[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
/** Fails with the words around the find, so that the sentence is easy to look up. */
const finished = (name, html) => { const text = plain(html), bad = text.match(UNFINISHED); assert.ok(!bad, `${name}: ${bad && text.slice(Math.max(0, bad.index - 80), bad.index + 80)}`); assert.ok(!/\[\[|\]\]|\{\{\w+\}\}/.test(text), name); };
const everyPage = () => [...PAGES.keys(), ...planPages().map(([p]) => p), ...publicPages().map((p) => p.path), '/countries/china', '/login', '/register', '/forgot', '/contact', '/llms.txt', '/llms-full.txt'];
const customer = () => { const t = randomUUID(), id = run("INSERT INTO customers(email,password,kind,name,country,currency,verified,created,totp) VALUES(?,'x','person','Ana Price','DE','EUR',1,?,'x')", `${t}@example.test`, now()).lastInsertRowid; run('INSERT INTO sessions VALUES(?,?,?,?,?)', sha(t), 'customer', id, 'full', Date.now() + 6e5); return `wdc_customer=${t}`; };
const ACCOUNT = ['', '/invest', '/loans', '/wallet', '/markets', '/messages', '/documents', '/settings', '/verification'];

test('the words follow the switch and the services that are on', () => {
  assert.equal(openStatus(), STATUS); assert.equal(say('a [[b||c]] d'), 'a b d'); assert.equal(say('[[x||]]| t |[[1\n2||3]]', true), '| t |3');
  setSetting('site_open', '1'); assert.equal(siteOpen(), false, 'nothing is on'); assert.equal(openStatus(), STATUS);
  setSetting('money_on', '1'); assert.equal(siteOpen(), false, 'deposits need the key');
  setSetting('nowpayments_key', 'k'.repeat(20)); assert.equal(openStatus(), 'Whitmore Digital Capital is open for deposits. It takes no investments or loan applications today.');
  setSetting('invest_on', '1'); assert.equal(openStatus(), 'Whitmore Digital Capital is open for deposits and investments. It takes no loan applications today.'); assert.equal(servicesIn('DE'), 'deposits and investments'); assert.equal(servicesIn('CN'), '');
  setSetting('loans_on', '1'); assert.equal(openStatus(), 'Whitmore Digital Capital is open for deposits, investments and loans.');
  setSetting('site_open', '0'); assert.equal(openStatus(), STATUS, 'services alone do not open the website'); assert.equal(servicesIn('DE'), '');
});
test('no visitor or customer reads that something is coming soon, whether the services are open or closed', async () => {
  for (const s of ['Coming soon', 'We are not open yet.', 'Published before opening', 'Loans will open in May', 'What we plan to offer: we plan to add more', 'Terms will be published here', 'Planned coins']) assert.match(s, UNFINISHED); for (const s of ['People who plan to keep a coin', 'Repay the loan before the end date']) assert.doesNotMatch(s, UNFINISHED);
  const boss = admin('super'), me = customer();
  for (const open of ['0', '1']) {
    await press(boss, open); assert.equal(siteOpen(), open === '1');
    for (const u of new Set(everyPage())) finished(`${open} ${u}`, await get(u));
    for (const u of ACCOUNT) finished(`${open} /account${u}`, await get(`/account${u}`, me));
    for (const p of publicPages()) finished(`${open} ${p.path}`, `${p.title} ${p.desc}`);
    for (const k of Object.keys(BLOCKS)) finished(`${open} ${k}`, block(k));
  }
  await press(boss, '0'); for (const [k, x] of Object.entries(TEMPLATES)) assert.doesNotMatch(`${x.subject} ${x.body}`, UNFINISHED, k);
  for (const a of [...loadArticles(), ...loadAnswers()]) assert.doesNotMatch(`${a.title || a.question} ${a.summary} ${a.body}`, /coming soon|\bwe plan to\b|Whitmore plans to/i, a.slug);
});
test('only a super admin opens the website, and a rate shows from then on', async () => {
  const rate = (r) => run("UPDATE plans SET data=json_set(data,'$.rate',?) WHERE slug='fixed-6'", r); rate('4.44');
  let p = await get('/fixed-term'); assert.ok(!p.includes('4.44')); assert.doesNotMatch(p, /columnheader">Rate/, 'no column without a rate');
  assert.equal((await press(admin('admin', ['content']), '1')).status, 403); assert.equal(siteOpen(), false);
  const boss = admin('super'); assert.equal((await press(boss, '1')).status, 303); assert.equal(siteOpen(), true);
  assert.equal(one("SELECT detail FROM audit WHERE action='Changed what the website says' ORDER BY id DESC").detail, 'Open');
  assert.match(await get('/admin/go-live', boss), /is open for deposits, investments and loans/);
  p = await get('/fixed-term'); assert.match(p, /4\.44% a year/); assert.match(p, /Closed to new money/); assert.match(await get('/opening'), /is open for deposits, investments and loans/);
  assert.match(await get('/countries/germany'), /Whitmore offers deposits, investments and loans in Germany today/); assert.doesNotMatch(await get('/countries/china'), /Whitmore offers/);
  await press(boss, '0'); rate(''); assert.match(await get('/countries/germany'), /offers no deposits, investments or loans in Germany today/);
});
test('what the company publishes appears by itself, and nothing is claimed before', async () => {
  const put = (kind, data) => run("INSERT INTO proof_items(kind,data,status,created,updated,published) VALUES(?,?,'published',?,?,?)", kind, JSON.stringify(data), now(), now(), now());
  assert.match(await get('/'), /has not published a licence for any country/); assert.match(await get('/custody'), /has not named an outside custodian/); assert.doesNotMatch(await get('/transparency'), /Name of the custodian/); assert.doesNotMatch(await get('/aml-policy'), /compliance officer responsible/);
  put('company', { registered_name: 'Sample Holdings', officer: 'Dana Example' }); put('partner', { role: 'Custodian', firm: 'Sample Custody', url: 'https://custody.example.test' }); (await import('../src/proof-web.js')).syncProof();
  assert.match(await get('/custody'), /Our custodian is named on the/); assert.match(await get('/transparency'), /Name of the custodian/); assert.match(await get('/aml-policy'), /compliance officer responsible/);
  assert.match(await get('/help'), /has not published a licence for any country/, 'a company entry is not a licence'); assert.doesNotMatch(await get('/'), /Company and permissions<\/a><\/dd>/, 'and the home page does not suggest one');
});
test('the list of coins is the one that deposits can be made in', () => { const can = new Set(Object.keys(CODES).map((x) => x.split(':')[0])); for (const c of coinList()) assert.ok(can.has(c.sym), c.sym); assert.equal(coinList().length, can.size); });
test('every pair of words is complete', () => {
  for (const k of Object.keys(BLOCKS)) for (const open of [true, false]) { const t = say(blockRaw(k), open); assert.ok(!/\[\[|\]\]|\|\||^\|\s*#/m.test(t), k); }
});
test('a running website gets the new words in its guides, and keeps the ones its team wrote', () => {
  const old = "[Whitmore's plans](/invest) are in this group, and are not open yet.";
  run("UPDATE articles SET body=? WHERE slug='ways-to-hold-crypto'", `Ours. ${old}`); run("UPDATE articles SET body='Own words.' WHERE slug='check-a-company'");
  STEPS.at(23)();
  assert.equal(one("SELECT body FROM articles WHERE slug='ways-to-hold-crypto'").body, "Ours. [Whitmore's plans](/invest) are in this group."); assert.equal(one("SELECT body FROM articles WHERE slug='check-a-company'").body, 'Own words.');
});
