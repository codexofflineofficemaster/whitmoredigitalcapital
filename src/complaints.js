/**
 * Complaint handling. Every ticket marked "Complaint" gets a record with the deadlines the public complaints page promises.
 * A person does each step. AI never answers a complaint.
 */
import { all, one, run, now, setting, audit } from './db.js';
import { workdaysAfter } from './hours.js';
import { ref, sendReply } from './tickets.js';
import { blocked } from './channels.js';
import { queue, link } from './mail.js';
import { alertTeam } from './push.js';

/** Working days, as written on /complaints. Change both together. */
export const LIMITS = { ack: 2, answer: 15, final: 35 };
export const OUTCOMES = { upheld: 'We agreed', partly: 'We agreed in part', not_upheld: 'We did not agree', withdrawn: 'Withdrawn by the customer' };
export const CAUSES = { service: 'Slow or poor service', information: 'Unclear information', website: 'Website or app problem', money: 'Deposit, withdrawal or balance', product: 'Investment or loan terms', account: 'Account or identity check', other: 'Something else' };

/** Gives every complaint ticket a record, and drops records whose ticket a super admin deleted. */
export function sync() {
  for (const t of all("SELECT id,created FROM tickets WHERE category='complaint' AND id NOT IN (SELECT ticket_id FROM complaints)")) {
    run('INSERT OR IGNORE INTO complaints(ticket_id,opened,ack_due,answer_due,final_due) VALUES(?,?,?,?,?)', t.id, t.created, workdaysAfter(t.created, LIMITS.ack), workdaysAfter(t.created, LIMITS.answer), workdaysAfter(t.created, LIMITS.final));
  }
  run('DELETE FROM complaints WHERE ticket_id NOT IN (SELECT id FROM tickets)');
}
const ROWS = "SELECT c.*,t.subject,t.name,t.email,t.channel,t.status,t.customer_id,a.name who FROM complaints c JOIN tickets t ON t.id=c.ticket_id LEFT JOIN admins a ON a.id=c.handler WHERE t.category='complaint'";
/** What has to happen next, and by when. */
export const step = (c) => (c.answered ? null : !c.acked ? { key: 'ack', text: 'Tell them who is handling it', due: c.ack_due } : !c.held ? { key: 'answer', text: 'Send the full answer', due: c.answer_due } : { key: 'final', text: 'Send the final answer', due: c.final_due });
const dress = (c) => { const next = step(c); return { ...c, next, late: !!next && next.due < now() }; };
export const complaint = (id) => { sync(); const c = one(`${ROWS} AND c.ticket_id=?`, id); return c ? dress(c) : null; };
export function register() {
  sync();
  const list = all(`${ROWS} ORDER BY c.opened DESC`).map(dress);
  return { open: list.filter((c) => c.next).sort((a, b) => a.next.due.localeCompare(b.next.due)), done: list.filter((c) => !c.next) };
}
export const openCount = () => one("SELECT count(*) n FROM tickets t LEFT JOIN complaints c ON c.ticket_id=t.id WHERE t.category='complaint' AND c.answered IS NULL").n;

export const DRAFTS = {
  ack: (c, who) => `Hello ${c.name},\n\nThank you for telling us about this. Your complaint has the reference **${ref(c.ticket_id)}**, and ${who} is handling it.\n\nYou will have a full written answer from us by ${day(c.answer_due)}. If we need more time, we will write before then and say why.`,
  hold: (c) => `Hello ${c.name},\n\nWe are still looking into your complaint, ${ref(c.ticket_id)}.\n\nWhat we are still checking:\n\n\nYou will have our final answer by ${day(c.final_due)}.`,
  final: (c) => `Hello ${c.name},\n\nThis is our final answer to your complaint, ${ref(c.ticket_id)}.\n\nWhat you told us:\n\n\nWhat we found:\n\n\nWhat we will do:\n\n\nIf you are not satisfied, you may be able to go to a regulator, ombudsman or court where you live.`,
};
export const day = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/**
 * One step. action: ack, hold or final. told: the team already told the customer another way, so nothing is sent.
 * Returns what is wrong, or ''.
 */
export function act(admin, id, action, { handler, text = '', told = false, outcome, cause, lesson = '' }) {
  const c = complaint(id), body = String(text).trim();
  if (!c) return 'That complaint was not found.';
  if (c.answered) return 'This complaint already has its final answer.';
  if (action === 'ack' ? c.acked : action === 'hold' ? c.held : false) return 'That step is already done.';
  if (action !== 'ack' && !c.acked) return 'Tell the customer who is handling it first.';
  const who = action === 'ack' ? one('SELECT id,name FROM admins WHERE id=? AND disabled=0', Number(handler) || 0) : null;
  if (action === 'ack' && !who) return 'Choose who is handling it.';
  if (action === 'final' && (!OUTCOMES[outcome] || !CAUSES[cause])) return 'Choose the outcome and the cause.';
  if (!['ack', 'hold', 'final'].includes(action)) return 'Unknown step.';
  if (!told) {
    const t = one('SELECT * FROM tickets WHERE id=?', id);
    if (!body) return 'Write the message to the customer first.';
    if (t.channel === 'chat' && !t.email) return 'This person left no email address. Tell them another way, then tick "I have already told them".';
    if (blocked(t)) return blocked(t);
    sendReply(t, 'agent', body, admin.id, `${admin.name}\nWhitmore Digital Capital`);
  }
  if (action === 'ack') { run('UPDATE complaints SET acked=?,handler=? WHERE ticket_id=?', now(), who.id, id); run('UPDATE tickets SET assigned=? WHERE id=?', who.id, id); }
  if (action === 'hold') run('UPDATE complaints SET held=? WHERE ticket_id=?', now(), id);
  if (action === 'final') run('UPDATE complaints SET answered=?,outcome=?,cause=?,lesson=? WHERE ticket_id=?', now(), outcome, cause, String(lesson).trim().slice(0, 2000) || null, id);
  audit(admin, { ack: 'Acknowledged complaint', hold: 'Sent a progress update on complaint', final: 'Answered complaint' }[action], `${ref(id)}${action === 'final' ? `: ${OUTCOMES[outcome]}` : ''}${told ? ' (told another way)' : ''}`);
  return '';
}
/** Runs every hour. Warns the team once when a step is due within a day, and once more when it is late. */
export function warnDue() {
  const soon = new Date(Date.now() + 864e5).toISOString();
  for (const c of register().open) {
    const mark = `${c.next.key}:${c.late ? 'late' : 'soon'}`;
    if (c.next.due > soon || c.warned === mark) continue;
    run('UPDATE complaints SET warned=? WHERE ticket_id=?', mark, c.ticket_id);
    const title = `Complaint ${ref(c.ticket_id)} ${c.late ? 'is late' : 'is due within a day'}`, url = `/admin/complaints/${c.ticket_id}`;
    if (setting('alert_email')) queue(setting('alert_email'), title, `${c.next.text}. The deadline is ${day(c.next.due)}.\n\n[Open the complaint](${link(url)})`);
    alertTeam({ title, body: c.next.text, url, tag: `complaint-${c.ticket_id}` }, c.handler).catch(() => {});
  }
}
