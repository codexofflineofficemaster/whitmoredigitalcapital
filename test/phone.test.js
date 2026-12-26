/** The installed app: what a phone may keep, and what it must always ask the server for. */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'wdc-phone-'));
Object.assign(process.env, { NODE_ENV: 'test', SITE_URL: 'https://phone.example.test', APP_SECRET: 'test-only-secret-not-for-use-outside-unit-tests-123456' });
const { app } = await import('../src/app.js');
const { db, run, now } = await import('../src/db.js');
const { sha } = await import('../src/security.js');
const { TABS } = await import('../src/app-shell.js');
const id = Number(run('INSERT INTO customers(email,password,kind,name,country,currency,verified,created) VALUES(?,?,?,?,?,?,?,?)', 'pia@example.test', 'x', 'person', 'Pia', 'US', 'USD', 1, now()).lastInsertRowid);
const t = randomUUID(); run('INSERT INTO sessions VALUES(?,?,?,?,?)', sha(t), 'customer', id, 'full', Date.now() + 6e5);
let server, base;
const go = (url, o = {}) => fetch(base + url, { redirect: 'manual', ...o, headers: { cookie: o.out ? '' : `wdc_customer=${t}`, ...o.headers } });
before(async () => { server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`; });
after(async () => { await new Promise((r) => server.close(r)); db.close(); fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true }); });

/** Runs the real worker with a stand-in browser. `net` answers its requests, or throws when there is no connection. */
async function worker(net) {
  const on = {}, stores = new Map([['wdc-old', new Map()]]), key = (k) => (typeof k === 'string' ? k : new URL(k.url).pathname + new URL(k.url).search);
  const cache = (m) => ({ match: async (k) => m.get(key(k))?.clone(), put: async (k, r) => { m.set(key(k), r); }, addAll: async (l) => { for (const q of l) m.set(key(q), await net(q)); } });
  const caches = { open: async (n) => { if (!stores.has(n)) stores.set(n, new Map()); return cache(stores.get(n)); }, keys: async () => [...stores.keys()], delete: async (n) => stores.delete(n), match: async (k) => { for (const m of stores.values()) if (m.has(key(k))) return m.get(key(k)).clone(); } };
  const location = new URL('https://phone.example.test/');
  class Req extends Request { constructor(u, o) { super(new URL(u, location), o); } }
  vm.runInNewContext(await (await go('/sw.js')).text(), { addEventListener: (k, f) => { on[k] = f; }, caches, location, registration: { navigationPreload: { enable: async () => {} } }, clients: { claim: async () => {} }, skipWaiting() {}, fetch: net, Request: Req, Response, URL, Promise });
  const send = async (kind, more = {}) => { const wait = []; let answer = null; on[kind]({ waitUntil: (p) => wait.push(p), respondWith: (p) => { answer = p; }, ...more }); const r = await answer; await Promise.all(wait); return r; };
  await send('install'); await send('activate');
  const open = (url, o = {}) => send('fetch', { request: { url: new URL(url, location).href, method: 'GET', mode: 'no-cors', ...o } });
  return { open, stores, stored: () => [...stores.values()].flatMap((m) => [...m.keys()]) };
}

test('the phone keeps design files only, and never a page or anything from an account', async () => {
  const w = await worker(async (q) => new Response(`from the server: ${q.url}`)), html = await (await go('/account')).text();
  assert.deepEqual([...w.stores.keys()].filter((k) => k === 'wdc-old'), [], 'the set of an earlier version is removed');
  const styles = [...html.matchAll(/(?:href|src)="(\/[\w-]+\.(?:css|js)\?v=\w+)"/g)].map((m) => m[1]); assert.ok(styles.length >= 6);
  for (const u of styles) assert.ok(await w.open(u), `${u} is kept, so its address must match the page exactly`);
  for (const u of ['/account', '/account/wallet', '/es/account/wallet', '/']) assert.match(await (await w.open(u, { mode: 'navigate' })).text(), /from the server/);
  for (const u of ['/account/wallet/history.csv', '/market.json', '/account/verification/evidence/1', '/chat/state', '/site.css?v=another']) assert.equal(await w.open(u), null, `${u} is left to the browser`);
  assert.deepEqual(w.stored().filter((u) => !/^\/[\w-]+\.(css|js)\?v=\w+$|^\/offline\.(html|css|js)$/.test(u)), []);
});
test('without a connection there is a plain message, never an old balance', async () => {
  let on = true; const w = await worker(async (q) => { if (!on) throw new TypeError('Failed to fetch'); return new Response(q.url.endsWith('/offline.html') ? fs.readFileSync(new URL('../public/offline.html', import.meta.url)) : 'Balance 1,250'); });
  await w.open('/account', { mode: 'navigate' }); on = false;
  const page = await (await w.open('/account', { mode: 'navigate' })).text(); assert.match(page, /You are offline/); assert.doesNotMatch(page, /1,250|class="sent"/);
  const sent = await w.open('/account/wallet/withdraw', { mode: 'navigate', method: 'POST' }); assert.equal(sent.status, 503); assert.match(await sent.text(), /<body class="sent">/);
});
test('account pages are never stored, and stamped files are kept for good', async () => {
  for (const [u] of TABS) { const r = await go(u); assert.equal(r.status, 200); assert.equal(r.headers.get('cache-control'), 'no-store', u); assert.match(await r.text(), /<body class="app client" data-live>/); }
  const css = (await (await go('/')).text()).match(/\/site\.css\?v=\w+/)[0], kept = (u) => go(u).then((r) => r.headers.get('cache-control'));
  assert.match(await kept(css), /max-age=31536000, immutable/);
  assert.equal(await kept('/site.css?v=older'), 'no-cache'); assert.equal(await kept('/turnstile.js'), 'no-cache'); assert.equal(await kept('/sw.js'), 'no-cache'); assert.equal(await kept('/offline.html'), 'no-cache');
});
test('a page that answers a form is not marked as safe to load again, and deeper pages have a way back', async () => {
  const r = await go('/account/settings', { method: 'POST', headers: { origin: base }, body: new URLSearchParams({ name: 'Pia', currency: 'EUR' }) }), text = await r.text();
  assert.equal(r.status, 200); assert.doesNotMatch(text, /data-live/); assert.doesNotMatch(text, /class="back"/);
  run("INSERT INTO tickets(subject,category,channel,email,name,status,customer_id,created,updated) VALUES('Hello','support','account','pia@example.test','Pia','open',?,?,?)", id, now(), now());
  assert.match(await (await go('/account/messages/1')).text(), /<a class="back" href="\/account\/messages"/);
});
test('the bar at the bottom is on public pages only for someone who is logged in', async () => {
  assert.match(await (await go('/learn')).text(), /site-tabs/); const out = await (await go('/learn', { out: true })).text(); assert.doesNotMatch(out, /site-tabs/); assert.match(out, /apple-touch-startup-image/);
  const m = await (await go('/manifest.webmanifest')).json(); for (const i of m.icons) assert.equal((await go(i.src)).status, 200);
  for (const [, u] of out.matchAll(/href="(\/icons\/start\/[^"]+)"/g)) assert.equal((await go(u)).status, 200);
});
