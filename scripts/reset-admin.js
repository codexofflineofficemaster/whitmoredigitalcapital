// Prints a private link to set a new password for an admin that already exists. Use: node scripts/reset-admin.js you@example.com
import { one } from '../src/db.js';
import { invite } from '../src/admin.js';
const email = (process.argv[2] || '').toLowerCase().trim();
if (!/^\S+@\S+\.\S+$/.test(email)) { console.error('Use: node scripts/reset-admin.js you@example.com'); process.exit(1); }
const a = one('SELECT id, disabled FROM admins WHERE email=?', email);
if (!a) { console.error(`No admin login for ${email}. Nothing was changed. To add one, use create-admin instead.`); process.exit(1); }
if (a.disabled) { console.error('This admin is blocked. Enable the account before requesting a link.'); process.exit(1); }
console.log(`Open this link within 48 hours to set a new password:\n${invite(a.id)}`);
process.exit(0);
