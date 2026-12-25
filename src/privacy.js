/** Giving people a copy of their information, and closing accounts. */
import { all, one, run, db } from './db.js';
import { unmark } from './html.js';
import { ref } from './tickets.js';
import { forgetPerson, ofCustomer } from './people.js';
import { countryName } from './defaults.js';
import { verificationExport } from './verification.js';
import { hasRetainedRecords } from './retention.js';
export { hasRetainedRecords } from './retention.js';

export function personalData(id, { includeVerification = false } = {}) {
  const c = one('SELECT * FROM customers WHERE id=?', id);
  const n = one('SELECT confirmed,unsubscribed,source,created FROM contacts WHERE email=?', c.email);
  return {
    account: { name: c.name, email: c.email, type: c.kind, company: c.company, country: countryName(c.country), home_currency: c.currency, email_confirmed: !!c.verified, two_step_login: !!c.totp, created: c.created, accepted_terms: c.accepted },
    newsletter: n ? { ...n, unsubscribed: !!n.unsubscribed } : null,
    messages: all('SELECT * FROM tickets WHERE customer_id=? OR (email=? AND ?=1) ORDER BY id', id, c.email, c.verified).map((t) => ({ reference: ref(t.id), subject: t.subject, created: t.created, messages: all("SELECT author,body,created FROM messages WHERE ticket_id=? AND author IN ('customer','agent','ai') ORDER BY id", t.id).map((m) => ({ ...m, body: unmark(m.body) })) })),
    ...(includeVerification ? { verification: verificationExport(id), sandbox_requests: all('SELECT id,kind,asset,atomic_amount,status,created,updated FROM sandbox_requests WHERE customer_id=? ORDER BY created',id), sandbox_investments: all('SELECT id,asset,principal,maturity,term_months,status,result,created,updated FROM sandbox_positions WHERE customer_id=? ORDER BY created',id), sandbox_loans: all('SELECT id,asset,principal,collateral,repaid,status,created,updated FROM sandbox_loans WHERE customer_id=? ORDER BY created',id), sandbox_signatures: all('SELECT s.id,s.digest,s.typed_name,s.signed_at,d.title,d.slug,d.version,d.body FROM sandbox_signatures s JOIN sandbox_documents d ON d.id=s.document_id WHERE s.customer_id=? ORDER BY s.signed_at',id) } : {}),
    emails_sent: all('SELECT subject,created,sent FROM outbox WHERE recipient=? ORDER BY id', c.email),
  };
}

/** Complaints are kept, because we may have to show how one was handled. Everything else about the account goes. */
export function closeAccount(id) {
  const c = one('SELECT * FROM customers WHERE id=?', id);
  if (!c) return;
  db.exec('BEGIN IMMEDIATE');
  try {
    if (hasRetainedRecords(id)) { const e = new Error('Formal retention review required'); e.status = 409; throw e; }
    const gone = "SELECT id FROM tickets WHERE customer_id=? AND category<>'complaint'";
    run(`DELETE FROM messages WHERE ticket_id IN (${gone})`, id); run(`DELETE FROM tickets WHERE id IN (${gone})`, id);
    run('UPDATE tickets SET customer_id=NULL WHERE customer_id=?', id);
    run("DELETE FROM sessions WHERE kind='customer' AND user_id=?", id); run("DELETE FROM tokens WHERE purpose IN ('verify','reset') AND user_id=?", id);
    run('DELETE FROM outbox WHERE recipient=? AND newsletter_id IS NULL', c.email); run('UPDATE contacts SET unsubscribed=1,name=NULL,company=NULL WHERE email=?', c.email);
    forgetPerson(ofCustomer(c)); run('DELETE FROM customers WHERE id=?', id);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
