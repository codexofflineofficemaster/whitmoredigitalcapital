import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'wdc-opening-'));
process.env.NODE_ENV = 'test';
const { app } = await import('../src/app.js');
const { db, one, run, now, setSetting, STEPS, blockRaw } = await import('../src/db.js');
await (await import('./licence-helper.js')).openEverywhere();
const { sha } = await import('../src/security.js');
const { BLOCKS, STATUS } = await import('../src/defaults.js');
const { say, openStatus, siteOpen } = await import('../src/opening.js');
const { PAGES, publicPages } = await import('../src/pages.js');

let base, server;
before(async () => { server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`; });
after(async () => { await new Promise((r) => server.close(r)); db.close(); fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true }); });
const get = async (u, cookie = '') => { const r = await fetch(base + u, { headers: { cookie }, redirect: 'manual' }); assert.equal(r.status, 200, u); return r.text(); };
const admin = (role, perms = []) => { const t = randomUUID(), id = run('INSERT INTO admins(email,name,role,perms,totp,created) VALUES(?,?,?,?,?,?)', `${t}@example.test`, 'Boss', role, JSON.stringify(perms), 'x', now()).lastInsertRowid; run('INSERT INTO sessions VALUES(?,?,?,?,?)', sha(t), 'admin', id, 'full', Date.now() + 6e5); return `wdc_admin=${t}`; };
const press = (cookie, open) => fetch(`${base}/admin/platform-status`, { method: 'POST', redirect: 'manual', headers: { cookie, origin: base }, body: new URLSearchParams({ open }) });
const CLOSED = /not open for|before opening|when the service opens|before we open|when we open|when it opens|nothing can be (sent|deposited|invested)|no money can move|not yet\. you can|before (plans|loans) open|(plans|loans) open\b|we take no money|service is not open|will open country/i;

test('the words follow the switch and the services that are on', () => {
  assert.equal(openStatus(), STATUS); assert.equal(say('a [[b||c]] d'), 'a b d'); assert.equal(say('[[x||]]| t |[[1\n2||3]]', true), '| t |3');
  setSetting('site_open', '1'); assert.equal(siteOpen(), false, 'nothing is on'); assert.equal(openStatus(), STATUS);
  setSetting('money_on', '1'); assert.equal(siteOpen(), false, 'deposits need the key');
  setSetting('nowpayments_key', 'k'.repeat(20)); assert.equal(openStatus(), 'Whitmore Digital Capital is open for deposits. Investments and loans are not open yet.');
  setSetting('invest_on', '1'); assert.equal(openStatus(), 'Whitmore Digital Capital is open for deposits and investments. Loans are not open yet.');
  setSetting('loans_on', '1'); assert.equal(openStatus(), 'Whitmore Digital Capital is open for deposits, investments and loans.');
  setSetting('site_open', '0'); assert.equal(openStatus(), STATUS, 'services alone do not open the website');
});
test('only a super admin opens the website, and then no public page says that it is closed', async () => {
  assert.match(await get('/terms'), /The service is not open for money/); assert.match(await get('/opening'), /Full opening/); assert.match(await get('/fixed-term'), /Published before opening/);
  assert.equal((await press(admin('admin', ['content']), '1')).status, 403); assert.equal(siteOpen(), false);
  const boss = admin('super'); assert.equal((await press(boss, '1')).status, 302); assert.equal(siteOpen(), true);
  assert.equal(one("SELECT detail FROM audit WHERE action='Changed what the website says'").detail, 'Open');
  assert.match(await get('/admin/platform-status', boss), /is open for deposits, investments and loans/);
  const plain = (s) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  for (const u of [...PAGES.keys(), '/invest/flex', '/loans/standard', '/countries/japan', '/countries/china', '/answers/is-whitmore-genuine', '/learn/check-a-company', '/learn/ways-to-hold-crypto', '/llms.txt', '/llms-full.txt']) {
    const text = await get(u), bad = plain(text).match(CLOSED); assert.ok(!bad, `${u}: ${bad && plain(text).slice(Math.max(0, bad.index - 80), bad.index + 80)}`); assert.ok(!/\[\[|\]\]|\{\{status/.test(text), u);
  }
  for (const p of publicPages()) assert.ok(!/\[\[|\{\{/.test(p.title + p.desc + p.text), p.path);
  assert.match(await get('/opening'), /<h2[^>]*>What you can use today<\/h2>/);
  await press(boss, '0'); assert.match(await get('/opening'), /<td data-name="Today">Not started<\/td><\/tr><\/tbody>/); assert.match(await get('/terms'), /The service is not open for money/);
  for (const u of PAGES.keys()) assert.ok(!/\[\[|\]\]|\{\{status/.test(await get(u)), u);
});
test('every pair of words is complete', () => {
  for (const k of Object.keys(BLOCKS)) for (const open of [true, false]) { const t = say(blockRaw(k), open); assert.ok(!/\[\[|\]\]|\|\||^\|\s*#/m.test(t), k); }
});
test('a running website gets the new words in its guides, and keeps the ones its team wrote', () => {
  const old = "[Whitmore's plans](/invest) are in this group, and are not open yet.";
  run("UPDATE articles SET body=? WHERE slug='ways-to-hold-crypto'", `Ours. ${old}`); run("UPDATE articles SET body='Own words.' WHERE slug='check-a-company'");
  STEPS.at(23)();
  assert.equal(one("SELECT body FROM articles WHERE slug='ways-to-hold-crypto'").body, "Ours. [Whitmore's plans](/invest) are in this group."); assert.equal(one("SELECT body FROM articles WHERE slug='check-a-company'").body, 'Own words.');
});
