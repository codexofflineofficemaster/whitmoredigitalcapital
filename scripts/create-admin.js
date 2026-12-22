import { one, run, now, audit } from '../src/db.js';
import { invite } from '../src/admin.js';
const [email, name] = process.argv.slice(2);
if (!/^\S+@\S+\.\S+$/.test(email || '') || !name) { console.error('Use: npm run create-admin -- you@example.com "Your Name"'); process.exit(1); }
let a = one('SELECT id FROM admins WHERE email=?', email.toLowerCase());
if (!a) a = { id: Number(run("INSERT INTO admins(email,name,role,created) VALUES(?,?,'super',?)", email.toLowerCase(), name, now()).lastInsertRowid) };
audit(null, 'Created setup link from the server', email);
console.log(`Open this link within 48 hours to set a password and two-step login:\n${invite(a.id)}`);
process.exit(0);
