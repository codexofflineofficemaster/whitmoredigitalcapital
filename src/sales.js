/** People who asked about plans or loans, what was agreed with them, and what to do next. */
import { all, one, run, now, setting, audit, db } from './db.js';
import { sendTemplate, link, canSend } from './mail.js';
import { touch } from './sources.js';
import { workday } from './worktime.js';
import { crmData, forgetPeople, linkAccount } from './crm.js';

export const STAGES = { new: 'New', talking: 'Talking', call: 'Meeting planned', account: 'Opened an account', customer: 'Customer', closed: 'Closed' };
export const LEAD_KINDS = { person: 'Person', company: 'Company', adviser: 'Adviser or partner' };
const ORDER = ['new', 'talking', 'call', 'account', 'customer'];
export const getLead = (id) => one('SELECT * FROM sales_leads WHERE id=?', Number(id) || 0);
export const log = (leadId, body, { note = 0, adminId = null, ticketId = null } = {}) => { run('INSERT INTO sales_events(lead_id,body,note,admin_id,ticket_id,created) VALUES(?,?,?,?,?,?)', leadId, String(body).slice(0, 4000), note, adminId, ticketId, now()); run('UPDATE sales_leads SET updated=? WHERE id=?', now(), leadId); };
export const addTask = (leadId, title, due, owner = null) => run('INSERT INTO sales_tasks(lead_id,title,due,owner,created) VALUES(?,?,?,?,?)', leadId, title.slice(0, 200), due, owner, now());

/** Names go into emails to addresses nobody has confirmed yet, so nothing in one may work as a link or a style. */
export const cleanName = (s) => String(s || '').replace(/\S*:\/\/\S*|\bwww\.\S*/gi, ' ').replace(/[[\](){}<>*|\\/@]/g, ' ').replace(/(\p{L})\.(?=\p{L}{2,})/gu, '$1. ').replace(/\s+/g, ' ').trim().slice(0, 80);

/** Adds someone, or finds them again by email address. What we already know is kept; only gaps are filled. */
export function leadFrom({ email, name, company = null, phone = null, kind = 'person', interest = null, customerId = null, src = { channel: 'direct', campaign: '' }, heard = null, event, adminId = null, ticketId = null, task = 'Reply to the first question' }) {
  const mail = email.toLowerCase().trim(), old = one('SELECT * FROM sales_leads WHERE email=?', mail), c = customerId || one('SELECT id FROM customers WHERE email=? AND verified=1', mail)?.id || null;
  let id = old?.id;
  if (old) {
    run('UPDATE sales_leads SET company=coalesce(company,?),phone=coalesce(?,phone),interest=coalesce(?,interest),heard=coalesce(heard,?),customer_id=coalesce(customer_id,?) WHERE id=?', company, phone, interest, heard, c, id);
    if (old.stage === 'closed') { run("UPDATE sales_leads SET stage='new' WHERE id=?", id); log(id, 'Opened again, because they got in touch.'); addTask(id, task, workday(Number(setting('sales_follow_days')) || 1), old.owner); }
  } else {
    id = Number(run('INSERT INTO sales_leads(email,name,company,phone,kind,interest,stage,channel,campaign,heard,customer_id,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)', mail, name.trim().slice(0, 80), company, phone, kind in LEAD_KINDS ? kind : 'person', interest, c ? 'account' : 'new', src.channel, src.campaign || '', heard, c, now(), now()).lastInsertRowid);
    if (task) addTask(id, task, workday(Number(setting('sales_follow_days')) || 1));
  }
  if (event) log(id, event, { adminId, ticketId });
  return { id, fresh: !old };
}
/** Moves someone forward, never back, when something happens by itself. */
export function advance(id, stage) {
  const l = getLead(id);
  if (l && (l.stage === 'closed' || ORDER.indexOf(stage) > ORDER.indexOf(l.stage))) { run('UPDATE sales_leads SET stage=? WHERE id=?', stage, id); log(id, `Stage: ${STAGES[stage]}.`); }
}
/**
 * For somebody who has really put money in or taken a loan. The channel report counts each customer once,
 * under the channel that first brought them. Calling it again does nothing.
 */
export function becameCustomer({ customerId = null, leadId = null }) {
  const l = leadId ? getLead(leadId) : customerId && one('SELECT * FROM sales_leads WHERE customer_id=?', customerId), c = customerId || l?.customer_id || null;
  if ((c && one("SELECT 1 FROM sales_touches WHERE kind='customer' AND customer_id=?", c)) || (l && one("SELECT 1 FROM sales_touches WHERE kind='customer' AND lead_id=?", l.id))) return false;
  const first = (c && one('SELECT channel,campaign FROM sales_touches WHERE customer_id=? ORDER BY id LIMIT 1', c)) || l || { channel: 'direct', campaign: '' };
  touch('customer', first, { customerId: c, leadId: l?.id ?? null });
  if (l) advance(l.id, 'customer');
  return true;
}
/** Reads the real money records, so nothing here can hold up a deposit or a loan. */
export function countCustomers() {
  for (const { id } of all(`SELECT customer_id id FROM (SELECT customer_id FROM money_deposits WHERE credit='credited' UNION SELECT customer_id FROM money_loans WHERE start_day IS NOT NULL)
    WHERE customer_id NOT IN (SELECT customer_id FROM sales_touches WHERE kind='customer' AND customer_id IS NOT NULL)`)) becameCustomer({ customerId: id });
}
/** A new account. Someone who asked a question first keeps the channel that brought them then. */
export function openedAccount(c, src, heard) {
  const l = one('SELECT * FROM sales_leads WHERE email=?', c.email);
  touch('account', l && l.channel !== 'direct' ? l : src, { customerId: c.id, heard });
}
/** Only after the email address is confirmed do we know that the account and the enquiry belong to the same person. */
export function confirmedAccount(c) {
  const l = one('SELECT * FROM sales_leads WHERE email=?', c.email);
  if (l) { run('UPDATE sales_leads SET customer_id=? WHERE id=?', c.id, l.id); advance(l.id, 'account'); }
  linkAccount(c);
}
export const ownerEmail = (owner) => (owner && one('SELECT email FROM admins WHERE id=? AND disabled=0', owner)?.email) || setting('alert_email');
export function tellSales(owner, title, message, path) { const to = ownerEmail(owner); if (to) sendTemplate('sales_alert', to, { title, message, link: link(path) }); }

/** One email per person with the follow-ups that have come due. It never carries names or notes. */
export function remindTeam() {
  if (!canSend()) return;
  const due = all('SELECT t.*,coalesce(t.owner,l.owner) who FROM sales_tasks t JOIN sales_leads l ON l.id=t.lead_id WHERE t.done IS NULL AND t.reminded IS NULL AND t.due<=?', now()), by = new Map();
  for (const t of due) { const to = ownerEmail(t.who); if (to) by.set(to, [...(by.get(to) || []), t]); }
  for (const [to, list] of by) {
    sendTemplate('sales_alert', to, { title: list.length === 1 ? 'A follow-up is due' : `${list.length} follow-ups are due`, message: 'They are waiting for you in the sales area.', link: link('/admin/sales') });
    for (const t of list) run('UPDATE sales_tasks SET reminded=? WHERE id=?', now(), t.id);
  }
}
/** Everything this area holds about one person, for a copy of their information. */
export const salesData = (email, customerId) => {
  const l = one('SELECT * FROM sales_leads WHERE email=?', email);
  return {
    enquiry: l ? { name: l.name, company: l.company, phone: l.phone, about: l.interest, came_from: l.channel, campaign: l.campaign, heard_of_us: l.heard, created: l.created } : null,
    calls: l ? all('SELECT starts,minutes,phone,topic,status,created FROM sales_calls WHERE lead_id=? ORDER BY id', l.id) : [],
    webinars: all('SELECT w.title,w.starts,s.created FROM sales_seats s JOIN sales_webinars w ON w.id=s.webinar_id WHERE s.email=?', email),
    email_series: all('SELECT series,sent AS emails_sent,status,created FROM sales_runs WHERE email=?', email),
    records: crmData(email, customerId),
    review: one('SELECT name,rating,body,status,reason,reply,created FROM sales_reviews WHERE customer_id=?', customerId) || null,
  };
};
/** Part of closing an account or deleting an enquiry. Runs inside the caller's transaction. Totals stay, without the person. */
export function forgetSales({ email, customerId = null }) {
  forgetPeople({ email, customer: customerId });
  const l = one('SELECT id FROM sales_leads WHERE email=?', email);
  if (l) { run('UPDATE sales_touches SET lead_id=NULL WHERE lead_id=?', l.id); run('DELETE FROM sales_leads WHERE id=?', l.id); }
  run('DELETE FROM sales_seats WHERE email=?', email); run('DELETE FROM sales_runs WHERE email=?', email);
  if (customerId) { run('DELETE FROM sales_reviews WHERE customer_id=?', customerId); run('DELETE FROM sales_asked WHERE customer_id=?', customerId); run('UPDATE sales_touches SET customer_id=NULL WHERE customer_id=?', customerId); }
}
export function deleteLead(l, admin) {
  db.exec('BEGIN IMMEDIATE');
  try { forgetSales({ email: l.email }); audit(admin, 'Deleted an enquiry', `Enquiry ${l.id}`); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
}
