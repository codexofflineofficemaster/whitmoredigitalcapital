/**
 * Private notes about a person. Only the team sees them, and AI never does.
 * They follow the person: a note written in one chat also shows on their other tickets with the same account, email address or messaging app.
 */
import { all, one, run, now, lock, audit } from './db.js';
import { sign } from './security.js';
import { h, date } from './html.js';
import { area } from './views.js';

// The address itself is not stored with a note, only a code made from it.
const mailKey = (email) => (email ? sign(`email:${email.trim().toLowerCase()}`) : null);
/** From a ticket or a customer to what their notes are found by. */
export const ofTicket = (t) => ({ customer: t.customer_id ?? null, mail: mailKey(t.email), peer: t.peer ?? null, ticket: t.id });
export const ofCustomer = (c) => ({ customer: c.id, mail: mailKey(c.email), peer: null, ticket: null });
const SAME = '(customer_id=? OR mail=? OR peer=? OR ticket_id=?)';
const keys = (p) => [p.customer, p.mail, p.peer, p.ticket];

export const notesOn = (p) => all(`SELECT n.*,a.name who FROM people_notes n LEFT JOIN admins a ON a.id=n.admin_id WHERE ${SAME} ORDER BY n.id DESC`, ...keys(p));
/** The same notes for a customer record of the sales team, which can have more than one address. */
export const notesOfRecord = (p, emails) => [...new Map((emails.length ? emails : [null]).flatMap((mail) => notesOn({ customer: p.customer_id ?? null, mail: mailKey(mail), peer: null, ticket: null })).map((n) => [n.id, n])).values()];
export function addNote(p, text, admin) {
  const body = String(text || '').trim().slice(0, 2000);
  if (!body) return false;
  run('INSERT INTO people_notes(customer_id,mail,peer,ticket_id,body,admin_id,created) VALUES(?,?,?,?,?,?,?)', ...keys(p), lock(body), admin.id, now());
  audit(admin, 'Added a note about a person', p.ticket ? `WDC-${p.ticket}` : `Customer ${p.customer}`);
  return true;
}
export const mayDrop = (n, admin) => n.admin_id === admin.id || admin.can('remove');
export function dropNote(p, id, admin) {
  const n = notesOn(p).find((x) => x.id === Number(id));
  if (!n || !mayDrop(n, admin)) return false;
  run('DELETE FROM people_notes WHERE id=?', n.id);
  audit(admin, 'Deleted a note about a person', p.ticket ? `WDC-${p.ticket}` : `Customer ${p.customer}`);
  return true;
}
/** Someone gave their address after a note was written. */
export const gaveEmail = (ticketId, email) => run('UPDATE people_notes SET mail=? WHERE ticket_id=? AND mail IS NULL', mailKey(email), ticketId);
/** The person has asked for their information to go. */
export const forgetPerson = (p) => run(`DELETE FROM people_notes WHERE ${SAME}`, ...keys(p));
/** After a ticket is deleted, notes go too when nothing else of that person is left here. */
export function tidyNotes(t) {
  const email = (t.email || '').toLowerCase();
  const left = t.customer_id || (t.peer && one('SELECT 1 FROM tickets WHERE peer=?', t.peer)) || (email && (one('SELECT 1 FROM tickets WHERE lower(plain(email))=?', email) || one('SELECT 1 FROM customers WHERE email=?', email)));
  if (!left) forgetPerson(ofTicket(t));
}
/** The notes and a box to add one, for the admin pages. */
export const notesCard = (p, action, admin) => h`<div class="person-notes">${notesOn(p).map((n) => h`<article><p>${n.body}</p><div><small>${n.who || 'Former admin'}, ${date(n.created)}</small>${mayDrop(n, admin) && h`<details><summary>Delete</summary><form method="post" action="${action}"><input type="hidden" name="drop" value="${n.id}"><button class="linkish">Yes, delete this note</button></form></details>`}</div></article>`)}<form method="post" action="${action}" class="form">${area('Add a note', 'note', '', { rows: 2, hint: 'Only your team can see it. The customer and the AI never do.' })}<button class="btn small">Save note</button></form></div>`;
