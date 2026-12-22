// Use: node scripts/backup.js <database file> <backup folder>. Keeps the newest 14 copies.
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
const [src, dir] = process.argv.slice(2);
if (!src || !dir || !fs.existsSync(src)) { console.error('Database or backup folder not found.'); process.exit(1); }
const out = path.join(dir, `whitmore-${new Date().toISOString().replace(/[:.]/g, '-')}.db`);
const db = new DatabaseSync(src);
db.exec('PRAGMA busy_timeout=20000');
db.prepare('VACUUM INTO ?').run(out);
db.close();
const copy = new DatabaseSync(out, { readOnly: true });
const ok = copy.prepare('PRAGMA integrity_check').get().integrity_check === 'ok';
copy.close();
if (!ok) { fs.rmSync(out); console.error('The backup was damaged and was removed.'); process.exit(1); }
const mine = fs.readdirSync(dir).filter((f) => /^whitmore-\d{4}-\d\d-\d\dT[\dZ-]+\.db$/.test(f)).sort();
for (const f of mine.slice(0, -14)) fs.rmSync(path.join(dir, f));
console.log(`Backed up to ${out}`);
