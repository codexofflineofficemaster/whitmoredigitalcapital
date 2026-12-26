/** The website in other languages: addresses, what is translated, what must stay in English, and the page in admin. */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'wdc-languages-'));
Object.assign(process.env, { NODE_ENV: 'test', SITE_URL: 'https://words.example.test', APP_SECRET: 'test-only-secret-not-for-use-outside-unit-tests-123456', WHITMORE_KYC_KEY: 'b'.repeat(64) });
const { app } = await import('../src/app.js');
const { db, all, one, run, now, setting, setSetting } = await import('../src/db.js');
const { sha } = await import('../src/security.js');
const { translate, fromFile, languages, refresh, LEGAL } = await import('../src/i18n/index.js');
const { fill, job, missing, problem } = await import('../src/i18n/fill.js');
const { dictionary } = await import('../public/words.js');
const { PAGES, planPages } = await import('../src/pages.js');
const { sendTemplate } = await import('../src/mail.js');
const D = await import('../src/documents.js');

let server, base;
before(async () => { server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`; });
after(async () => { await new Promise((r) => server.close(r)); db.close(); fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true }); });
const session = (kind, id) => { const t = randomUUID(); run('INSERT INTO sessions VALUES(?,?,?,?,?)', sha(t), kind, id, 'full', Date.now() + 6e5); return `wdc_${kind}=${t}`; };
const customer = (name, more = {}) => Number(run('INSERT INTO customers(email,password,kind,name,country,currency,verified,created,lang) VALUES(?,?,?,?,?,?,1,?,?)', more.email || `${randomUUID()}@example.test`, 'x', 'person', name, 'ES', 'EUR', now(), more.lang || '').lastInsertRowid);
const go = (u, cookie = '', o = {}) => fetch(base + u, { redirect: 'manual', ...o, headers: { cookie, accept: 'text/html', origin: base, ...o.headers } });
const read = async (u, cookie) => { const r = await go(u, cookie); assert.equal(r.status, 200, u); return r.text(); };
const main = (t) => t.slice(t.indexOf('<main'), t.indexOf('</main>'));

test('a page in another language has its own address, and its links stay in that language', async () => {
  const es = await read('/es/fees'); assert.match(es, /<html lang="es">/); assert.match(es, /<h1>Todas las comisiones/); assert.match(es, /href="\/es\/transparency"/); assert.match(es, /rel="canonical" href="https:\/\/words\.example\.test\/es\/fees"/);
  assert.doesNotMatch(main(es), /href="\/(?!es[/"])[a-z]/, 'no link in the page leaves the language');
  assert.match(await read('/pt/fees'), /<html lang="pt-BR">/); assert.match(await read('/fees'), /<html lang="en">/);
  const r = await go('/fr/account'); assert.equal(r.status, 302); assert.equal(r.headers.get('location'), '/fr/login');
  assert.equal((await go('/es/site.css')).status, 301); assert.equal((await go('/it/fees')).status, 404, 'a language that is off has no pages'); assert.equal((await go('/es//evil.example')).headers.get('location'), '/');
  assert.equal((await go('/es/admin')).headers.get('location'), '/admin');
});
test('search engines learn about every ready language, and are kept off pages that are still in English', async () => {
  const en = await read('/fees'); for (const l of ['en', 'es', 'pt-BR', 'fr', 'de', 'x-default']) assert.match(en, new RegExp(`hreflang="${l}" href="https`));
  const terms = await read('/de/terms'); assert.match(terms, /name="robots" content="noindex"/); assert.match(terms, /Maßgeblich ist der englische Text/); assert.match(main(terms), /These terms cover your use/);
  const map = await read('/sitemap.xml'); assert.match(map, /\/de\/fees<\/loc>/); assert.doesNotMatch(map, /\/de\/terms<\/loc>/);
});
test('every page of the website is complete in the four languages, apart from the legal ones', async () => {
  const left = [];
  for (const u of ['/', ...PAGES.keys(), ...planPages().map(([p]) => p), '/login', '/register', '/forgot', '/contact', '/app']) {
    if (LEGAL.includes(u)) continue; const html = await read(u);
    for (const l of ['es', 'pt', 'fr', 'de']) translate(l, html, (s) => left.push(`${l} ${u}: ${s.slice(0, 90)}`));
  }
  assert.deepEqual(left, []);
});
test('the files hold sound translations: same figures, same links, no empty ones', () => {
  const keys = Object.keys(fromFile('es'));
  for (const l of ['es', 'pt', 'fr', 'de']) for (const [e, t] of Object.entries(fromFile(l))) assert.equal(problem(e, t), '', `${l}: ${e.slice(0, 100)}`);
  for (const l of ['pt', 'fr', 'de']) { const has = fromFile(l), not = keys.filter((k) => !(k in has)); assert.ok(not.length < 10, `${l} misses ${not.length}: ${not.slice(0, 3)}`); }
});
test('looking up: figures, dates, names and several sentences', () => {
  const look = dictionary({ '3 months': '3 meses', 'Signed on 1 Jan 2026': 'Firmado el 1 Jan 2026', 'Hello {name}': 'Hola {name}', 'It rained.': 'Llovió.', 'See <a>this</a>.': 'Vea <a>esto</a>.' }, 'es');
  assert.equal(look('12 months'), '12 meses'); assert.match(look('Signed on 26 Dec 2026'), /^Firmado el 26 dic 2026$/); assert.equal(look('Hello Ana'), 'Hola Ana');
  assert.equal(look('It rained. See <a>this</a>.'), 'Llovió. Vea <a>esto</a>.'); assert.equal(look('It rained. It snowed.'), undefined); assert.equal(look('See <a>this</a>. See <a>this</a>.'), undefined, 'links could be mixed up');
});
test('nothing that a visitor types can turn into code', async () => {
  const t = await read(`/es/search?q=${encodeURIComponent('<img src=x onerror=alert(1)> {a} <a>')}`); assert.doesNotMatch(t, /<img src=x/);
});
test('a customer keeps their language, gets emails in it, and can go back to English', async () => {
  const id = customer('Ana Price', { email: 'ana@example.test' }), c = session('customer', id);
  const es = await go('/es/account', c); assert.equal(es.status, 200); assert.match(es.headers.get('cache-control'), /no-store/); assert.equal(one('SELECT lang FROM customers WHERE id=?', id).lang, 'es');
  assert.equal((await go('/account/wallet', c)).headers.get('location'), '/es/account/wallet');
  assert.match(await read('/es/account/settings', c), /Su idioma/);
  sendTemplate('reset', 'ana@example.test', { name: 'Ana', link: 'https://words.example.test/reset?t=1' }); const mail = one("SELECT * FROM outbox WHERE recipient='ana@example.test' ORDER BY id DESC"); assert.match(mail.subject + mail.text, /contraseña/); assert.doesNotMatch(mail.text, /password/);
  assert.equal((await go('/account?lang=en', c)).status, 200); assert.equal(one('SELECT lang FROM customers WHERE id=?', id).lang, ''); assert.equal((await go('/account/wallet', c)).status, 200);
});
test('what people wrote and what they sign is never translated', async () => {
  const id = customer('Bea Sol', { lang: 'es' }), c = session('customer', id);
  const t = Number(run("INSERT INTO tickets(subject,category,channel,email,name,customer_id,status,created,updated) VALUES('Mine','support','account','b@example.test','Bea',?,'open',?,?)", id, now(), now()).lastInsertRowid); run("INSERT INTO messages(ticket_id,author,body,created) VALUES(?,'customer','Withdraw',?)", t, now());
  assert.match(await read(`/es/account/messages/${t}`, c), /<div translate="no"><p>Withdraw<\/p>/);
  const [d] = D.issueFor('signup', id), page = await read(`/es/account/documents/${d.id}`, c);
  assert.match(page, /lo que firma es el texto en inglés/); assert.match(page, /class="doc-paper" lang="en" translate="no"/);
  const paper = (s) => s.slice(s.indexOf('<article class="doc-paper"'), s.indexOf('</article>')); run("UPDATE customers SET lang='' WHERE id=?", id);
  assert.equal(paper(page).replaceAll('/es/', '/'), paper(await read(`/account/documents/${d.id}`, c)), 'the text to sign is the English one, word for word');
});
const admin = (perms) => session('admin', Number(run('INSERT INTO admins(email,name,role,perms,totp,created) VALUES(?,?,?,?,?,?)', `${randomUUID()}@example.test`, 'Tess', perms ? 'admin' : 'super', JSON.stringify(perms || []), 'x', now()).lastInsertRowid));
const send = (u, cookie, body) => go(u, cookie, { method: 'POST', body: new URLSearchParams(body) });
test('admin: corrections, switching off, and marking as checked', async () => {
  assert.equal((await go('/admin/languages', admin(['tickets']))).status, 403); const c = admin(['content']);
  assert.match(await read('/admin/languages', c), /Spanish[\s\S]*On the website[\s\S]*All of them/);
  const e = 'Every fee, on one page', save = (text) => send('/admin/languages/es', c, { do: 'save', english: e, text });
  assert.equal((await save('Todo en 1 página')).status, 400, 'a figure that is not in the English'); assert.equal((await save('Todo <script>')).status, 400);
  assert.equal((await save('Las comisiones, juntas')).status, 302); assert.match(await read('/es/fees'), /<h1>Las comisiones, juntas/); assert.match(await read('/admin/languages/es?q=juntas', c), /Written by Tess/);
  await save(''); assert.match(await read('/es/fees'), /<h1>Todas las comisiones/);
  assert.equal((await send('/admin/languages/es', c, { do: 'save', english: 'Not a sentence of ours', text: 'x' })).status, 400);
  assert.match(await read('/es/fees'), /class="lang-note"/); await send('/admin/languages/es', c, { do: 'state', on: '1', checked: '1' }); assert.doesNotMatch(await read('/es/fees'), /class="lang-note"/); assert.match(await read('/de/fees'), /class="lang-note"/);
  await send('/admin/languages/es', c, { do: 'state' }); assert.deepEqual(languages(), ['pt', 'fr', 'de']); assert.equal((await go('/es/fees')).status, 404); assert.doesNotMatch(await read('/fees'), /Español/);
  await send('/admin/languages/es', c, { do: 'state', on: '1' }); assert.equal(setting('languages'), 'es,pt,fr,de');
  assert.equal((await send('/admin/languages/it', c, { do: 'state', on: '1' })).status, 400, 'an empty language cannot go on the website'); assert.equal((await go('/admin/languages/xx', c)).status, 404);
  assert.ok(all("SELECT action FROM audit WHERE action IN ('Corrected a translation','Changed a language')").length >= 4);
});
test('AI fills what is missing, keeps corrections, and a reply that changes a figure is not used', async () => {
  const real = globalThis.fetch, asked = []; setSetting('deepseek_on', '1'); setSetting('deepseek_key', 'k');
  const e = 'Every fee, on one page'; run("INSERT INTO translations VALUES('it',?,'Tutte le spese','Tess',1,?)", e, now()); run("INSERT INTO untranslated VALUES('it','A legal sentence.','/terms')"); refresh('it');
  globalThis.fetch = async (u, o) => {
    if (!String(u).includes('api.deepseek.com')) return real(u, o);
    const q = JSON.parse(JSON.parse(o.body).messages[1].content); asked.push(...Object.values(q));
    return Response.json({ choices: [{ message: { content: JSON.stringify(Object.fromEntries(Object.entries(q).map(([n, s]) => [n, s === '3 months' ? '4 mesi' : `IT ${s}`]))) } }] });
  };
  try {
    const before = missing('it').length; assert.ok(before > 3000); await fill('it', 'deepseek');
    assert.equal(job.error, ''); assert.equal(job.running, false); assert.ok(job.done > 3000); assert.ok(missing('it').length <= job.refused + 5);
    assert.ok(!asked.includes(e) && !asked.includes('A legal sentence.')); assert.equal(one("SELECT text FROM translations WHERE lang='it' AND english=?", e).text, 'Tutte le spese');
    assert.equal(one("SELECT checked FROM translations WHERE lang='it' AND by='AI'").checked, 0);
    globalThis.fetch = async (u, o) => (String(u).includes('api.deepseek.com') ? new Response('{"error":{"message":"No credit"}}', { status: 402 }) : real(u, o));
    await fill('nl', 'deepseek'); assert.match(job.error, /No credit/); assert.match(await read('/admin/languages/nl', admin()), /No credit/);
  } finally { globalThis.fetch = real; }
  assert.equal((await send('/admin/languages/it', admin(), { do: 'state', on: '1' })).status, 302); assert.match(await read('/it/fees'), /<h1>Tutte le spese/);
});
