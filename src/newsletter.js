/** Newsletters. They go only to people who confirmed their address and have not left. */
import { all, one, run, now, setting, audit, db } from './db.js';
import { compose, canSend } from './mail.js';
import { tell } from './signals.js';
import { leftNews } from './suppression.js';

export { compose };
const LIST = "SELECT email FROM contacts WHERE confirmed IS NOT NULL AND unsubscribed=0 ORDER BY id";
export const audience = () => all(LIST).filter((c) => !leftNews(c.email));
/** Everything that has to be put right before a newsletter may leave. United States law requires the postal address. */
export const blocked = () => [
  [!canSend(), 'The email server is not set up.'],
  [!setting('postal_address'), 'A postal address is missing. It appears in the email only, never on the website, and a PO box is allowed.'],
  [!audience().length, 'Nobody has confirmed a subscription yet.'],
].filter(([on]) => on).map(([, t]) => t);

/** Queue one copy per person. The newsletter is locked in the same step, so it cannot be sent twice. */
export function sendNow(id) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const x = one("SELECT * FROM newsletters WHERE id=? AND status IN ('draft','scheduled')", id), people = x ? audience() : [];
    for (const { email } of people) run("INSERT INTO outbox(recipient,subject,html,text,status,created,newsletter_id) VALUES(?,?,'','','queued',?,?)", email, x.subject, now(), id);
    if (x) run("UPDATE newsletters SET status='sent',sent_at=?,recipients=?,error=NULL WHERE id=?", now(), people.length, id);
    db.exec('COMMIT');
    if (x) tell('newsletter', id);
    return people.length;
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
export function sendTest(x, to) {
  const m = compose(x, to);
  run('INSERT INTO outbox(recipient,subject,html,text,headers,status,created) VALUES(?,?,?,?,?,?,?)', to, `Test: ${m.subject}`, m.html, m.text, JSON.stringify(m.headers), 'queued', now());
}
/** Send what is due. If something is missing by then, the newsletter goes back to a draft with the reason. */
export function sendDue() {
  for (const x of all("SELECT * FROM newsletters WHERE status='scheduled' AND send_at<=?", now())) {
    const why = blocked();
    if (why.length) { run("UPDATE newsletters SET status='draft',send_at=NULL,error=? WHERE id=?", `Not sent at the planned time. ${why.join(' ')}`, x.id); tell('newsletter', x.id); audit(null, 'Newsletter not sent', x.subject); } else audit(null, 'Sent scheduled newsletter', `${x.subject}, to ${sendNow(x.id)}`);
  }
}
