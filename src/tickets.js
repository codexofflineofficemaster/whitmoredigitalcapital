import { all, one, run, now, setting, lock, db, audit, NEXT_TICKET } from './db.js';
import { draftReply, jobOf } from './ai.js';
import { is } from './live.js';
import { aiBarred, outside, soon } from './channels.js';
import { sendTemplate, link } from './mail.js';
import { tidyNotes } from './people.js';
import { tell } from './signals.js';

export const ref = (id) => `WDC-${id}`;
/** Tells the team there is something new. The customer's words stay in admin. At most 20 an hour, so a flood of messages cannot fill an inbox. */
export function tellTeam(id, category, channel) {
  const to = setting('alert_email'), hour = new Date(Date.now() - 36e5).toISOString();
  if (to && one('SELECT count(*) n FROM outbox WHERE recipient=? AND created>?', to, hour).n < 20) sendTemplate('alert', to, { ref: ref(id), kind: category, channel, link: link(`/admin/tickets/${id}`) });
}
/** Write to someone first. Their answer comes back to the same ticket. */
export function startConversation({ email, name, subject, body, adminId, signature }) {
  const c = one('SELECT id FROM customers WHERE email=? AND verified=1', email);
  const id = Number(run(`INSERT INTO tickets(id,subject,category,channel,status,customer_id,email,name,created,updated) VALUES(${NEXT_TICKET},?,?,?,?,?,?,?,?,?)`, subject, 'support', 'email', 'waiting', c?.id ?? null, email, name, now(), now()).lastInsertRowid);
  sendReply(one('SELECT * FROM tickets WHERE id=?', id), 'agent', body, adminId, signature);
  return id;
}
export function openTicket({ subject, category, channel, email, name, body, customerId = null, token = null, quiet = false }) {
  const id = Number(run(`INSERT INTO tickets(id,subject,category,channel,status,customer_id,email,name,token,created,updated) VALUES(${NEXT_TICKET},?,?,?,?,?,?,?,?,?,?)`,
    subject, category, channel, 'open', customerId, email, name, token, now(), now()).lastInsertRowid);
  run('INSERT INTO messages(ticket_id,author,body,created) VALUES(?,?,?,?)', id, 'customer', body, now());
  if (channel !== 'chat' && !quiet) sendTemplate('received', email, { name, ref: ref(id) });
  tellTeam(id, category, channel); tell('message', id);
  return id;
}
export function addMessage(ticketId, author, body, adminId = null, intake = 0) {
  // A new customer message makes an old draft out of date.
  if (author === 'customer') run("DELETE FROM messages WHERE ticket_id=? AND author='draft'", ticketId);
  const { channel } = one('SELECT channel FROM tickets WHERE id=?', ticketId), away = outside(channel), goes = away && ['agent', 'ai', 'bot', 'event'].includes(author);
  run('INSERT INTO messages(ticket_id,author,body,admin_id,created,intake,sent) VALUES(?,?,?,?,?,?,?)', ticketId, author, away ? lock(body) : body, adminId, now(), intake, goes ? 0 : null);
  if (goes) soon(channel);
  if (author === 'agent') run("UPDATE tickets SET handler='person',wants=0,stage=NULL WHERE id=?", ticketId);
  if (['customer', 'agent', 'ai'].includes(author)) run('UPDATE tickets SET status=?,updated=? WHERE id=?', author === 'customer' ? 'open' : 'waiting', now(), ticketId);
  if (author === 'customer') tell('message', ticketId);
}
export const history = (id, inside = false) => all(`SELECT * FROM messages WHERE ticket_id=? ${inside ? '' : "AND author IN ('customer','agent','ai','bot','event')"} ORDER BY id`, id);
export function sendReply(t, author, body, adminId = null, signature = '') {
  if (author === 'agent') tell('answered', { ticket: t.id, body, admin: adminId });
  run("DELETE FROM messages WHERE ticket_id=? AND author='draft'", t.id);
  addMessage(t.id, author, body, adminId);
  // A chat reply also goes by email when the person has left the website.
  if (outside(t.channel) || t.channel === 'social') return; // Already on its way there. A comment on a social network is answered there by hand.
  if (t.channel !== 'chat' || (t.email && !is('visitor', t.id))) { const mail = sendTemplate('reply', t.email, { ref: ref(t.id), subject: t.channel === 'chat' ? 'Your chat with Whitmore' : t.subject, message: body, signature: signature || 'Whitmore AI assistant\nThis reply was written by AI. Reply "person" to reach our team.' }); if (author === 'ai') run('UPDATE outbox SET ai_ticket=? WHERE id=?', t.id, mail); }
}
/** Complaints are kept as a record of how they were handled, so only a super admin may delete one. */
export const mayDelete = (t, admin) => admin.can('remove') && (t.category !== 'complaint' || admin.role === 'super');
/** Deletes tickets for good, with their messages and the emails sent about them. admin is null when the customer asked. */
export function deleteTickets(list, admin, why = '') {
  if (!list.length) return;
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const t of list) {
      run('DELETE FROM messages WHERE ticket_id=?', t.id); run('DELETE FROM tickets WHERE id=?', t.id);
      if (t.email) run('DELETE FROM outbox WHERE recipient=? AND instr(subject,?)>0', t.email, `[${ref(t.id)}]`);
      tidyNotes(t);
    }
    audit(admin, list.length === 1 ? 'Deleted ticket' : 'Deleted tickets', why + list.map((t) => ref(t.id)).join(', '));
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
/** Tickets the AI is working on now, so the chat can show that it is typing. */
export const working = new Set();
/** Let AI answer or draft, following the mode set for this kind of ticket. Any failure leaves the ticket for a person. */
export async function answer(id, draftOnly = false) {
  const t = one('SELECT * FROM tickets WHERE id=?', id);
  const job = jobOf(t);
  if (setting(`${setting(`job_${job}_provider`)}_on`) !== '1') return 'off';
  if (aiBarred(t)) return 'refused';
  const talk = () => history(id).filter((m) => m.author !== 'event' && !m.intake), before = talk(), gone = () => !one('SELECT 1 FROM tickets WHERE id=?', id);
  if (!before.length) return 'stale';
  // When a person gave this back, AI gets their goal, limits and summary. In a sales deal it writes only drafts: src/inbox.js sends reviewed answers.
  const deal = one('SELECT deal_id FROM inbox WHERE ticket_id=?', id)?.deal_id ?? null, back = one('SELECT goal,limits,summary,until FROM ai_handbacks WHERE ended IS NULL AND (ticket_id=? OR deal_id=?) ORDER BY id DESC LIMIT 1', id, deal);
  const sendable = !t.hold && !(job === 'sales' && deal) && !(back && back.until <= now());
  // Once a person has replied, AI only drafts, so it never talks over the team.
  const personInvolved = t.handler === 'person';
  if (!draftOnly) working.add(id); // A draft for the team must not show the customer that someone is typing.
  try {
    const r = await draftReply(t, before, back);
    if (gone() || talk().length !== before.length) return 'stale';
    const at = one('SELECT handler,rev,hold FROM tickets WHERE id=?', id);
    const send = !draftOnly && !personInvolved && sendable && at.handler !== 'person' && at.rev === t.rev && !at.hold && !r.needsHuman && !r.problems.length && (r.mode === 'auto' || (r.mode === 'semi' && r.simple));
    if (send) { sendReply(t, 'ai', r.reply); return 'sent'; }
    run("DELETE FROM messages WHERE ticket_id=? AND author='draft'", id);
    addMessage(id, 'draft', r.reply); tell('draft', { ticket: id, body: r.reply, source: 'ai' });
    if (r.problems.length) addMessage(id, 'note', `AI draft held back. ${r.problems.join(' ')}`);
    return 'draft';
  } catch (e) {
    if (gone()) return 'stale';
    addMessage(id, 'note', `AI could not draft a reply: ${e.message}`.slice(0, 500));
    return 'error';
  } finally { working.delete(id); }
}
