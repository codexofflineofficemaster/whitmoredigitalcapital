/** Giving people a copy of their information, and closing accounts. */
import { all, one, run, db } from './db.js';
import { unmark } from './html.js';
import { ref } from './tickets.js';
import { forgetPerson, ofCustomer } from './people.js';
import { bankOf } from './bank.js';
import { countryName } from './defaults.js';
import { verificationExport } from './verification.js';
import { hasRetainedRecords } from './retention.js';
import { documentsExport, releaseDocuments } from './documents.js';
import { salesData, forgetSales } from './sales.js';
import { suppress } from './suppression.js';
export { hasRetainedRecords } from './retention.js';

export function personalData(id, { includeVerification = false } = {}) {
  const c = one('SELECT * FROM customers WHERE id=?', id);
  const n = one('SELECT confirmed,unsubscribed,source,created FROM contacts WHERE email=?', c.email);
  return {
    account: { name: c.name, email: c.email, type: c.kind, company: c.company, country: countryName(c.country), home_currency: c.currency, email_confirmed: !!c.verified, two_step_login: !!c.totp, created: c.created, accepted_terms: c.accepted },
    newsletter: n ? { ...n, unsubscribed: !!n.unsubscribed } : null,
    // Someone could register another person's address, so these need a confirmed one.
    ...(c.verified ? { sales: salesData(c.email, id) } : {}),
    messages: all('SELECT * FROM tickets WHERE customer_id=? OR (email=? AND ?=1) ORDER BY id', id, c.email, c.verified).map((t) => ({ reference: ref(t.id), subject: t.subject, created: t.created, messages: all("SELECT author,body,created FROM messages WHERE ticket_id=? AND author IN ('customer','agent','ai') ORDER BY id", t.id).map((m) => ({ ...m, body: unmark(m.body) })) })),
    documents: documentsExport(id),
    ...(includeVerification ? { verification: verificationExport(id) } : {}),
    deposits: all('SELECT id,asset,price_usd,address,pay_amount,status,credit,credited_atomic,created,updated FROM money_deposits WHERE customer_id=? ORDER BY created', id),
    withdrawals: all('SELECT id,asset,atomic_amount,fee,status,address,tx_ref,reason,created,updated FROM money_payouts WHERE customer_id=? ORDER BY created', id).map((p) => ({ ...p, bank: bankOf(p.id) || null })),
    conversions: all('SELECT id,from_asset,to_asset,gave,got,fee,created FROM money_conversions WHERE customer_id=? ORDER BY created', id),
    investments: all('SELECT id,plan_name,months,rate,asset,principal,value,status,start_day,end_day,paid,created FROM money_investments WHERE customer_id=? ORDER BY created', id),
    loans: all('SELECT id,plan_name,months,rate,fee,security,asked,amount,asset,style,pledge_asset,answers,status,message,pledged,principal,interest,start_day,end_day,schedule,created FROM money_loans WHERE customer_id=? ORDER BY created', id).map((l) => ({ ...l, answers: JSON.parse(l.answers), schedule: l.schedule && JSON.parse(l.schedule), documents: all('SELECT kind,mime,bytes,created FROM money_loan_files WHERE loan_id=?', l.id), repayments: all('SELECT source,principal,interest,sold,tx_ref,created FROM money_repayments WHERE loan_id=? ORDER BY created', l.id) })),
    company_approvals: all('SELECT company_id,person_id,status,created FROM company_approvers WHERE company_id=? OR person_id=?', id, id),
    emails_sent: all('SELECT subject,created,sent FROM outbox WHERE recipient=? ORDER BY id', c.email),
  };
}

/** Complaints and signed documents are kept, because we may have to show how one was handled or what was agreed. Everything else about the account goes. */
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
    run('DELETE FROM outbox WHERE recipient=? AND newsletter_id IS NULL', c.email); run('UPDATE contacts SET unsubscribed=1,name=NULL,company=NULL WHERE email=?', c.email); suppress('email', c.email, { reason: 'Closed their account', source: 'Account' });
    run('DELETE FROM account_events WHERE customer_id=?', id); run("DELETE FROM fraud_alerts WHERE customer_id=? AND status<>'confirmed'", id);
    // An address that was never confirmed may belong to somebody else, whose enquiry stays.
    forgetSales({ email: c.verified ? c.email : '', customerId: id });
    forgetPerson(ofCustomer(c)); releaseDocuments(id); run('DELETE FROM screen_hits WHERE customer_id=?', id); run('DELETE FROM screen_runs WHERE customer_id=?', id); 
    // Records from before the money system may still name this customer. Then a person looks first.
    try { run('DELETE FROM customers WHERE id=?', id); } catch (e) { if (/FOREIGN KEY/.test(e.message)) throw Object.assign(new Error('Formal retention review required'), { status: 409 }); throw e; }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
