/** Welcome and follow-up emails that go out by themselves, a few days apart. Every one has a link to stop them. */
import { all, one, run, now, setting } from './db.js';
import { canSend, fill, queueMarketing } from './mail.js';
import { suppressed, leftNews } from './suppression.js';
import { openStatus } from './opening.js';
import { SITE_URL } from './env.js';
import { SERIES } from './series-copy.js';
export { SERIES };

export const steps = (key) => all('SELECT * FROM sales_steps WHERE series=? ORDER BY pos,id', key);
export const isLive = (key) => one('SELECT live FROM sales_series WHERE key=?', key)?.live === 1;
export const vars = (name) => ({ name: name.split(' ')[0], site: SITE_URL, status: openStatus() });
const stopped = (key, email) => (key === 'newsletter' ? leftNews(email) : !!suppressed('email', email, 'email'));
const later = (days) => new Date(Date.now() + days * 864e5).toISOString();
/** What stops every series, whoever is on it. */
export const seriesBlocked = () => [[!canSend(), 'The email server is not set up.'], [!setting('postal_address'), 'A postal address is missing. It appears in the email only, never on the website.']].filter(([on]) => on).map(([, t]) => t);

/** Puts someone at the start. Nobody goes through the same series twice, or gets two welcomes within a month. */
export function startSeries(key, email, name = '') {
  const first = steps(key)[0], mail = email.toLowerCase();
  if (!first || !isLive(key) || stopped(key, mail)) return false;
  if (key !== 'enquiry' && one("SELECT 1 FROM sales_runs WHERE email=? AND series<>'enquiry' AND created>?", mail, later(-30))) return false;
  return run('INSERT OR IGNORE INTO sales_runs(series,email,name,next_at,created) VALUES(?,?,?,?,?)', key, mail, name.trim().slice(0, 80), later(first.wait), now()).changes === 1;
}
/** Why this person should get no more of it, or ''. Checked again before every email. */
function ended(r) {
  const contact = one('SELECT * FROM contacts WHERE email=?', r.email);
  if (stopped(r.series, r.email)) return 'They unsubscribed';
  if (r.series === 'newsletter' && !contact?.confirmed) return 'They are not on the newsletter list';
  if (r.series === 'account' && !one('SELECT 1 FROM customers WHERE email=? AND verified=1 AND disabled=0', r.email)) return 'The account is closed or blocked';
  if (r.series === 'enquiry' && !one("SELECT 1 FROM sales_leads WHERE email=? AND stage IN ('new','talking','account') AND NOT EXISTS(SELECT 1 FROM crm_meetings m JOIN crm_refs r ON r.person_id=m.person_id WHERE r.lead_id=sales_leads.id AND m.status<>'cancelled') AND NOT EXISTS(SELECT 1 FROM sales_calls c WHERE c.lead_id=sales_leads.id AND c.status<>'cancelled')", r.email)) return 'A meeting was planned, or they became a customer or were closed';
  // Emails held up for a long time, for example with no email server, would no longer make sense.
  if (Date.parse(r.next_at) < Date.now() - 14 * 864e5) return 'It waited too long to be sent';
  return '';
}
export function sendSeries() {
  if (seriesBlocked().length) return;
  for (const r of all("SELECT r.* FROM sales_runs r JOIN sales_series s ON s.key=r.series WHERE r.status='active' AND s.live=1 AND r.next_at<=? ORDER BY r.next_at LIMIT 200", now())) {
    const why = ended(r), list = steps(r.series), step = list[r.sent], next = list[r.sent + 1];
    if (why || !step) { run('UPDATE sales_runs SET status=?,why=?,next_at=NULL WHERE id=?', why ? 'stopped' : 'done', why || null, r.id); continue; }
    const v = vars(r.name);
    // The row moves on first, so an error can skip an email but never send one twice.
    run('UPDATE sales_runs SET sent=sent+1,status=?,next_at=? WHERE id=?', next ? 'active' : 'done', next ? later(next.wait) : null, r.id);
    queueMarketing(r.email, fill(step.subject, v), hello(fill(step.body, v)), SERIES[r.series].why);
  }
}
/** "Hello ," reads badly when we have no name. */
export const hello = (s) => s.replace(/^Hello ,/, 'Hello,');
