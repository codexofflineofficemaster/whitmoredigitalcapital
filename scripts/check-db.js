// Use: node scripts/check-db.js <database file>. Checks a copy of the database and prints how many rows each main table holds.
import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync(process.argv[2], { readOnly: true }), one = (s) => db.prepare(s).get();
const ok = one('PRAGMA integrity_check').integrity_check === 'ok' && !one('PRAGMA foreign_key_check');
const rows = {};
for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()) rows[name] = one(`SELECT count(*) n FROM "${name}"`).n;
db.close();
console.log(JSON.stringify({ ok, rows }));
