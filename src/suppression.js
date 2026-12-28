/**
 * The do-not-contact list. It holds a keyed code of each address or number, never the address itself, so it can outlive the record it came from:
 * someone who opted out stays opted out after they are deleted and added again.
 */
import { all, one, run, now } from './db.js';
import { sign } from './security.js';

export const POINTS = { email: 'Email', phone: 'Phone', profile: 'Profile link' };
/** The same address always gives the same text, however it was typed. */
export function normal(kind, value) {
  const s = String(value || '').trim().toLowerCase();
  if (kind === 'phone') { const d = s.replace(/^\s*00/, '+').replace(/[^\d+]/g, ''); return d.startsWith('+') ? d : d && `+${d}`; }
  return kind === 'profile' ? s.replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/+$/, '') : s;
}
export const codeOf = (kind, value) => sign(`point:${kind}:${normal(kind, value)}`);
/** scope: 'all' for every channel of the company, or one channel. */
export const suppressCode = (code, kind, { scope = 'all', reason, source }) => run('INSERT INTO suppressions(code,kind,scope,reason,source,created) VALUES(?,?,?,?,?,?) ON CONFLICT DO NOTHING', code, kind, scope, reason, source, now()).changes;
export const suppress = (kind, value, o) => suppressCode(codeOf(kind, value), kind, o);
export const suppressedCode = (code, channel) => one("SELECT * FROM suppressions WHERE code=? AND lifted IS NULL AND (scope='all' OR scope=?) LIMIT 1", code, channel || 'all');
export const suppressed = (kind, value, channel) => suppressedCode(codeOf(kind, value), channel) || (kind === 'email' && one('SELECT 1 FROM contacts WHERE email=? AND unsubscribed=1', normal('email', value)) ? { reason: 'Unsubscribed from marketing emails', scope: 'all' } : undefined);
/** For the newsletter: also asks whether they came back. Someone who confirms the newsletter again after leaving gets it, but nothing else opens for them. */
export const leftNews = (email) => { const x = suppressed('email', email, 'email'); return !!x && !(x.created && one('SELECT confirmed FROM contacts WHERE email=? AND unsubscribed=0', normal('email', email))?.confirmed > x.created); };
export const liftCode = (code) => run('UPDATE suppressions SET lifted=? WHERE code=? AND lifted IS NULL', now(), code);
/** Everyone who left the newsletter before this list existed. Safe to repeat. */
export function copyUnsubscribed() { let n = 0; for (const { email } of all('SELECT email FROM contacts WHERE unsubscribed=1')) n += suppress('email', email, { reason: 'Unsubscribed from marketing emails', source: 'Newsletter list' }); return n; }
/** For a public link or button to leave: marketing by email stops, and so does every other channel. */
export function leave(email, source) {
  const e = normal('email', email);
  run("INSERT INTO contacts(email,source,unsubscribed,created) VALUES(?,'unsubscribe',1,?) ON CONFLICT(email) DO UPDATE SET unsubscribed=1", e, now());
  suppress('email', e, { reason: 'Unsubscribed from marketing emails', source });
}
