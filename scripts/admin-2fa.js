// Turns the admin two-step login off or on from the server. Use: node scripts/admin-2fa.js off|on
import { run, setSetting, audit } from '../src/db.js';
const mode = process.argv[2];
if (mode !== 'off' && mode !== 'on') { console.error('Use: node scripts/admin-2fa.js off|on'); process.exit(1); }
if (mode === 'off') {
  setSetting('admin_2fa', '0');
  run('UPDATE admins SET totp=NULL, totp_step=0'); // Reset, so a fresh app is set up when it goes back on.
  run("DELETE FROM sessions WHERE kind='admin'"); // Everyone signs in again, now with the password only.
  audit(null, 'Turned off admin two-step login from the server');
  console.log('Two-step login is OFF. Admins sign in with the password only.\nTurn it back on with: sudo bash deploy/admin-2fa.sh on');
} else {
  setSetting('admin_2fa', '1');
  run("DELETE FROM sessions WHERE kind='admin'"); // Everyone sets up an authenticator again on next sign in.
  audit(null, 'Turned on admin two-step login from the server');
  console.log('Two-step login is ON. Each admin sets up an authenticator app at the next sign in.');
}
process.exit(0);
