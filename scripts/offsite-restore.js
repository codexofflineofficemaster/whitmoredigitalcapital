// Use: node scripts/offsite-restore.js <new database file>. Asks for the storage details and the recovery code, then downloads, opens and checks a copy.
// It needs no settings, so it also works on a new, empty server. Normally started by deploy/restore-offsite.sh.
import fs from 'node:fs';
import readline from 'node:readline';
import { execFileSync } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { s3 } from '../src/s3.js';
import { cleanCode, openFile } from '../src/backup-file.js';

const out = process.argv[2];
if (!out || fs.existsSync(out)) { console.error(out ? `${out} already exists. Nothing was changed.` : 'Name the file to write.'); process.exit(1); }
const rl = readline.createInterface({ input: process.stdin }), lines = rl[Symbol.asyncIterator]();
const ask = async (q) => { process.stdout.write(`${q}: `); const { value, done } = await lines.next(); if (done) throw new Error('Stopped.'); return value.trim(); };
const locked = `${out}.wdc`;
try {
  const store = { endpoint: (await ask('Storage address, starting with https://')).replace(/\/+$/, ''), region: (await ask('Region (press Enter if you left it empty)')) || 'auto', bucket: await ask('Bucket name'), id: await ask('Key ID'), secret: await ask('Secret key') };
  const c = s3(store), list = (await c.list('whitmore/')).filter((x) => x.key.endsWith('.wdc'));
  if (!list.length) throw new Error('There are no backups in that bucket.');
  console.log(`\nNewest backups:\n${list.slice(-15).map((x) => `  ${x.key}`).join('\n')}\n`);
  const name = (await ask('Name of the backup (press Enter for the newest)')) || list.at(-1).key;
  if (!list.some((x) => x.key === name)) throw new Error('There is no backup with that name.');
  const code = cleanCode(await ask('Recovery code'));
  if (!code) throw new Error('That is not a whole recovery code. It has 8 groups of 5.');
  console.log('\nDownloading...');
  await pipeline(await c.get(name), fs.createWriteStream(locked, { mode: 0o600 }));
  await openFile(locked, out, code);
  const seen = JSON.parse(execFileSync(process.execPath, ['--disable-warning=ExperimentalWarning', new URL('./check-db.js', import.meta.url).pathname, out], { maxBuffer: 1e7 }));
  if (!seen.ok) throw new Error('The database in this backup is damaged. Try an older one.');
  console.log(`${name} is whole: ${seen.rows.customers} customers and ${seen.rows.tickets} tickets.`);
} catch (e) { fs.rmSync(out, { force: true }); console.error(`\nNot restored. ${e.message}`); process.exitCode = 1; } finally { fs.rmSync(locked, { force: true }); rl.close(); }
