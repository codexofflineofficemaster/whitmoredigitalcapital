import { all, one, run, now, setting } from './db.js';
import { draftReply } from './ai.js';
import { sendTemplate, link } from './mail.js';

export const ref = (id) => `WDC-${id}`;
/** Tells the team there is something new. The customer's words stay in admin. At most 20 an hour, so a flood of messages cannot fill an inbox. */
function tellTeam(id, category, channel) {
  const to = setting('alert_email'), hour = new Date(Date.now() - 36e5).toISOString();
  if (to && one('SELECT count(*) n FROM outbox WHERE recipient=? AND created>?', to, hour).n < 20) sendTemplate('alert', to, { ref: ref(id), kind: category, channel, link: link(`/admin/tickets/${id}`) });
}
/** Write to someone first. Their answer comes back to the same ticket. */
export function startConversation({ email, name, subject, body, adminId, signature }) {
  const c = one('SELECT id FROM customers WHERE email=? AND verified=1', email);
  const id = Number(run('INSERT INTO tickets(subject,category,channel,status,customer_id,email,name,created,updated) VALUES(?,?,?,?,?,?,?,?,?)', subject, 'support', 'email', 'waiting', c?.id ?? null, email, name, now(), now()).lastInsertRowid);
  sendReply(one('SELECT * FROM tickets WHERE id=?', id), 'agent', body, adminId, signature);
  return id;
}
export function openTicket({ subject, category, channel, email, name, body, customerId = null, token = null }) {
  const id = Number(run('INSERT INTO tickets(subject,category,channel,status,customer_id,email,name,token,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?)',
    subject, category, channel, 'open', customerId, email, name, token, now(), now()).lastInsertRowid);
  run('INSERT INTO messages(ticket_id,author,body,created) VALUES(?,?,?,?)', id, 'customer', body, now());
  if (channel !== 'chat') sendTemplate('received', email, { name, ref: ref(id) });
  tellTeam(id, category, channel);
  return id;
}
export function addMessage(ticketId, author, body, adminId = null) {
  // A new customer message makes an old draft out of date.
  if (author === 'customer') run("DELETE FROM messages WHERE ticket_id=? AND author='draft'", ticketId);
  run('INSERT INTO messages(ticket_id,author,body,admin_id,created) VALUES(?,?,?,?,?)', ticketId, author, body, adminId, now());
  if (author !== 'note' && author !== 'draft') run('UPDATE tickets SET status=?,updated=? WHERE id=?', author === 'customer' ? 'open' : 'waiting', now(), ticketId);
}
export const history = (id, inside = false) => all(`SELECT * FROM messages WHERE ticket_id=? ${inside ? '' : "AND author IN ('customer','agent','ai')"} ORDER BY id`, id);
export function sendReply(t, author, body, adminId = null, signature = '') {
  run("DELETE FROM messages WHERE ticket_id=? AND author='draft'", t.id);
  addMessage(t.id, author, body, adminId);
  if (t.channel !== 'chat') sendTemplate('reply', t.email, { ref: ref(t.id), subject: t.subject, message: body, signature: signature || 'Whitmore AI assistant\nThis reply was written by AI. Reply "person" to reach our team.' });
}
/** Let AI answer or draft, following the mode set for this kind of ticket. Any failure leaves the ticket for a person. */
export async function answer(id, draftOnly = false) {
  const t = one('SELECT * FROM tickets WHERE id=?', id);
  const job = t.category === 'sales' ? 'sales' : 'support';
  if (setting(`${setting(`job_${job}_provider`)}_on`) !== '1') return 'off';
  const before = history(id);
  // Once a person has replied, AI only drafts, so it never talks over the team.
  const personInvolved = before.some((m) => m.author === 'agent');
  try {
    const r = await draftReply(t, before);
    if (history(id).length !== before.length) return 'stale';
    const send = !draftOnly && !personInvolved && !r.needsHuman && !r.problems.length && (r.mode === 'auto' || (r.mode === 'semi' && r.simple));
    if (send) { sendReply(t, 'ai', r.reply); return 'sent'; }
    run("DELETE FROM messages WHERE ticket_id=? AND author='draft'", id);
    addMessage(id, 'draft', r.reply);
    if (r.problems.length) addMessage(id, 'note', `AI draft held back. ${r.problems.join(' ')}`);
    return 'draft';
  } catch (e) {
    addMessage(id, 'note', `AI could not draft a reply: ${e.message}`.slice(0, 500));
    return 'error';
  }
}
