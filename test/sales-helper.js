/** A server with a throwaway database, staff and customers for the tests of the sales department. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
/** gate: true keeps the rule that every step to go live is finished first. Most tests are about something else, so they start without it. */
export async function start(name, { gate = false } = {}) {
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), `wdc-${name}-`));
  Object.assign(process.env, { NODE_ENV: 'test', SITE_URL: `https://${name}.example.test`, APP_SECRET: 'test-only-secret-not-for-use-outside-unit-tests-123456' });
  const { app } = await import('../src/app.js'), d = await import('../src/db.js'), { sha } = await import('../src/security.js');
  if (!gate) (await import('../src/go-live.js')).setGate(() => []);
  const server = app.listen(0, '127.0.0.1'); await new Promise((r) => server.once('listening', r)); const base = `http://127.0.0.1:${server.address().port}`;
  const session = (kind, id) => { const t = randomUUID(); d.run('INSERT INTO sessions VALUES(?,?,?,?,?)', sha(t), kind, id, 'full', Date.now() + 6e8); return `wdc_${kind}=${t}`; };
  /** A person on the team: what the code sees, and go(url, body) as their browser. */
  const staff = (who, perms = [], role = 'admin') => {
    const id = Number(d.run('INSERT INTO admins(email,name,role,perms,totp,created) VALUES(?,?,?,?,?,?)', `${who.toLowerCase()}@example.test`, who, role, JSON.stringify(perms), 'x', d.now()).lastInsertRowid), cookie = session('admin', id);
    const go = async (url, body, headers = {}) => { const r = await fetch(base + url, { method: body ? 'POST' : 'GET', redirect: 'manual', headers: { cookie, ...(body ? { origin: base } : {}), ...headers }, body: body && new URLSearchParams(Object.entries(body).flatMap(([k, v]) => [v].flat().map((x) => [k, x]))) }); return { status: r.status, to: r.headers.get('location'), text: await r.text() }; };
    return { id, name: who, role, can: (p) => role === 'super' || perms.includes(p), go };
  };
  const customer = (o = {}) => Number(d.run('INSERT INTO customers(email,password,kind,name,country,currency,verified,created) VALUES(?,?,?,?,?,?,?,?)', o.email || `${randomUUID()}@example.test`, 'x', 'person', o.name || 'Cara Customer', o.country || 'DE', 'EUR', 1, d.now()).lastInsertRowid);
  const stop = async () => { await new Promise((r) => server.close(r)); d.db.close(); fs.rmSync(process.env.DATA_DIR, { recursive: true, force: true }); };
  return { ...d, base, staff, customer, stop };
}
/** Sample licence details. They are invented. */
export const licence = (country, services = ['deposits', 'investments', 'loans', 'outreach'], o = {}) => ({ country, regulator: 'Sample Regulator', licence_number: `SAMPLE-${country}`, services, valid_from: '2026-01-01', expires: '2099-12-31', evidence: 'https://register.example.test/1', ...o });
