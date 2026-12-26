/**
 * Copies of the database on another company's storage, locked before they leave this server, and a weekly test that one can really be restored.
 * The recovery code opens them. It is shown to a super admin once and must be typed back before the first copy is made.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { pipeline } from 'node:stream/promises';
import { backup } from 'node:sqlite';
import { db, all, one, run, now, setting, setSetting, audit } from './db.js';
import { DATA_DIR, PROD } from './env.js';
import { report } from './health.js';
import { queue, link } from './mail.js';
import { s3 } from './s3.js';
import { newCode, cleanCode, lockFile, openFile } from './backup-file.js';

const PREFIX = 'whitmore/', NAME = /^whitmore\/(\d{4}-\d\d)-\d\dT[\d-]+Z\.wdc$/;
const DAY = 864e5;
const store = () => ({ endpoint: setting('offsite_endpoint'), region: setting('offsite_region'), bucket: setting('offsite_bucket'), id: setting('offsite_id'), secret: setting('offsite_secret') });
export const connected = () => !!(setting('offsite_bucket') && setting('offsite_secret'));
export const codeSaved = () => !!setting('offsite_code_ok');
export const offsiteOn = () => connected() && codeSaved() && setting('offsite_on') === '1';
/** Shown only until someone has typed it back. */
export const codeToSave = () => (connected() && !codeSaved() ? setting('offsite_code') : '');
export const runs = (n = 20) => all('SELECT * FROM backup_runs ORDER BY id DESC LIMIT ?', n);
export const last = (kind, status = 'ok') => one('SELECT * FROM backup_runs WHERE kind=? AND status=? ORDER BY id DESC', kind, status);
export const busy = () => !!one("SELECT 1 FROM backup_runs WHERE status='running'");

/** Tries the storage with a small file before saving. Returns what is wrong, or ''. */
export async function connect(admin, b) {
  const w = (k) => String(b[k] || '').trim(), same = w('id') === setting('offsite_id');
  const s = { endpoint: w('endpoint').replace(/\/+$/, ''), region: w('region') || 'auto', bucket: w('bucket'), id: w('id'), secret: w('secret') || (same ? setting('offsite_secret') : '') };
  let u; try { u = new URL(s.endpoint); } catch { return 'The storage address must start with https://'; }
  if (u.protocol !== 'https:' && (PROD || u.protocol !== 'http:')) return 'The storage address must start with https://';
  if (u.pathname !== '/' || u.search || u.username) return 'Use only the first part of the storage address, without the bucket name after it.';
  if (!/^[\w.-]{3,63}$/.test(s.bucket) || !/^[\w-]{2,40}$/.test(s.region) || !/^[\w./+=-]{8,200}$/.test(s.id) || !/^[\w./+=-]{8,300}$/.test(s.secret)) return 'Fill in the bucket, region, key ID and secret key. Copy them again if they look right.';
  const file = `${PREFIX}connection-test.txt`, c = s3(s);
  try { await c.put(file, 'whitmore'); if (await c.read(file) !== 'whitmore') throw new Error('The storage gave back something else.'); await c.list(PREFIX); await c.remove(file); } catch (e) { return `The storage did not accept the test file. ${e.message}`; }
  for (const k of ['endpoint', 'region', 'bucket', 'id', 'secret']) setSetting(`offsite_${k}`, s[k]);
  if (!setting('offsite_code')) setSetting('offsite_code', newCode());
  audit(admin, 'Connected off-site backup storage', `${u.host}, ${s.bucket}`);
  return '';
}
/** Proves that the person has the code. The first time, this also turns the copies on. */
export function confirmCode(admin, typed) {
  if (!connected() || cleanCode(typed) !== setting('offsite_code')) return 'That is not the recovery code. Check it letter by letter.';
  if (!codeSaved()) setSetting('offsite_on', '1');
  setSetting('offsite_code_ok', now()); audit(admin, 'Checked the backup recovery code');
  return '';
}
/** For a lost code. Older copies still need the older code. */
export function replaceCode(admin) { setSetting('offsite_code', newCode()); setSetting('offsite_code_ok', ''); audit(admin, 'Made a new backup recovery code'); }
export function turn(admin, on) { setSetting('offsite_on', on ? '1' : '0'); audit(admin, on ? 'Turned on off-site backups' : 'Turned off off-site backups'); }

const check = async (file) => JSON.parse((await promisify(execFile)(process.execPath, ['--disable-warning=ExperimentalWarning', new URL('../scripts/check-db.js', import.meta.url).pathname, file], { maxBuffer: 1e7, timeout: 20 * 60e3 })).stdout);
/** Keeps the newest 30 copies and the last one of each of the past 12 months. */
export function toDelete(keys, today = new Date()) {
  const mine = keys.filter((k) => NAME.test(k)).sort(), keep = new Set(mine.slice(-30)), from = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 12, 1)).toISOString().slice(0, 7), months = new Map();
  for (const k of mine) months.set(k.match(NAME)[1], k);
  for (const [m, k] of months) if (m >= from) keep.add(k);
  return mine.filter((k) => !keep.has(k));
}
let working = false;
async function job(kind, work) {
  if (working) return null;
  working = true;
  const id = Number(run("INSERT INTO backup_runs(kind,status,started) VALUES(?,'running',?)", kind, now()).lastInsertRowid), dir = path.join(DATA_DIR, 'offsite-work');
  try {
    fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { mode: 0o700 });
    const r = await work(dir);
    run("UPDATE backup_runs SET status='ok',name=?,bytes=?,sha=?,detail=?,ended=? WHERE id=?", r.name, r.bytes ?? null, r.sha ?? null, r.detail, now(), id); report(`offsite_${kind}`);
  } catch (e) {
    run("UPDATE backup_runs SET status='failed',detail=?,ended=? WHERE id=?", String(e.message).slice(0, 500), now(), id); report(`offsite_${kind}`, e);
    const to = setting('alert_email'), title = kind === 'copy' ? 'The off-site backup failed' : 'The backup restore test failed';
    if (to && !one('SELECT 1 FROM outbox WHERE recipient=? AND subject=? AND created>?', to, title, new Date(Date.now() - DAY).toISOString())) queue(to, title, `${e.message}\n\n[Open backups](${link('/admin/backups')})`);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); working = false; }
  return one('SELECT * FROM backup_runs WHERE id=?', id);
}
function room(dir, bytes) { const d = fs.statfsSync(dir); if (d.bavail * d.bsize < bytes) throw new Error('There is not enough free disk space on this server.'); }
const size = () => one('SELECT page_count*page_size n FROM pragma_page_count(),pragma_page_size()').n;

export const copyNow = () => job('copy', async (dir) => {
  const plain = path.join(dir, 'copy.db'), locked = path.join(dir, 'copy.wdc'), name = `${PREFIX}${now().replace(/[:.]/g, '-')}.wdc`, c = s3(store());
  room(dir, size() * 2 + 1e8);
  await backup(db, plain);
  const seen = await check(plain);
  if (!seen.ok) throw new Error('The database failed its own check, so this copy was not sent. Ask for help before anything else.');
  const f = await lockFile(plain, locked, setting('offsite_code'));
  await c.put(name, { file: locked, bytes: f.bytes, sha: f.sha });
  const there = await c.list(PREFIX);
  if (there.find((x) => x.key === name)?.bytes !== f.bytes) throw new Error('The storage does not show the whole copy.');
  for (const k of toDelete(there.map((x) => x.key))) await c.remove(k);
  return { name, bytes: f.bytes, sha: f.plainSha, detail: JSON.stringify(seen.rows) };
});
/** Downloads the newest copy, opens it and compares it with what was sent. The live database is not touched. */
export const testNow = () => job('test', async (dir) => {
  const c = s3(store()), sent = last('copy'), locked = path.join(dir, 'test.wdc'), plain = path.join(dir, 'test.db');
  if (!sent) throw new Error('There is no copy to test yet.');
  room(dir, size() * 2 + 1e8);
  await pipeline(await c.get(sent.name), fs.createWriteStream(locked, { mode: 0o600 }));
  const { sha } = await openFile(locked, plain, setting('offsite_code'));
  if (sha !== sent.sha) throw new Error('The restored copy is not the same as the one that was sent.');
  const seen = await check(plain);
  if (!seen.ok || JSON.stringify(seen.rows) !== sent.detail) throw new Error('The restored database failed its check.');
  return { name: sent.name, bytes: fs.statSync(plain).size, detail: `${Object.keys(seen.rows).length} tables and ${Object.values(seen.rows).reduce((a, n) => a + n, 0)} records restored and checked.` };
});
/** Runs every ten minutes: a copy each day and a restore test each week. After a failure it waits an hour. */
export async function offsiteDue() {
  if (!offsiteOn() || working) return;
  const old = (r, ms) => !r || Date.now() - Date.parse(r.started) > ms;
  if (old(last('copy'), DAY) && old(last('copy', 'failed'), 36e5)) await copyNow();
  else if (last('copy') && old(last('test'), 7 * DAY) && old(last('test', 'failed'), 36e5)) await testNow();
}
/** A job cut off by a restart must not look as if it is still going. */
export const tidyRuns = () => run("UPDATE backup_runs SET status='failed',detail='Stopped by a restart.',ended=? WHERE status='running'", now());
