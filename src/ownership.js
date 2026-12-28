/**
 * Who answers a conversation: one person, or AI, never both. The same model for website chat, messaging apps, email, texts and calls.
 * A deal has one owner for every channel (crm_deals.owner_*). Each conversation also has its own responder (tickets.handler and assigned), so that someone from support can answer one chat.
 * ref is { ticket: number }, { deal: number } or both. rev changes with every change of hands: read it before you write, and pass it back just before you send.
 *
 *   active(ref)                          who answers now: { kind: 'person' | 'ai' | null, id, name, rev, hold, handback }
 *   mayAnswer(ref, actor, rev)           '' or the reason why this actor may not send now
 *   takeOver(ref, admin, rev)            AI goes silent for this person on every channel, and what it had waiting is cancelled
 *   giveBack(ref, admin, { goal, limits, summary, until, rev })
 *   needPerson(ticketId, why)            AI stops until a person has looked
 */
import { all, one, run, now, audit } from './db.js';
import { on } from './signals.js';
import { addMessage, answer, history, ref as refOf } from './tickets.js';
import { getDeal, getPerson, transfer, addTask, isManager, whole, event } from './crm.js';
import { LIVE, CHANNELS, aiBarred, failed } from './channels.js';
import { aiReady, wantPerson } from './chat.js';
import { tellAi } from './conversation.js';

const wrong = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const APART = "category NOT IN ('complaint','security')";
const live = (t) => t.channel in CHANNELS;
function find({ ticket = null, deal = null }) {
  const t = ticket ? one('SELECT * FROM tickets WHERE id=?', Number(ticket) || 0) : null; if (ticket && !t) wrong('That conversation no longer exists.', 404);
  const n = deal ?? (t && one('SELECT deal_id FROM inbox WHERE ticket_id=?', t.id)?.deal_id), d = n ? getDeal(n) : null; if (deal && !d) wrong('Deal not found.', 404);
  // A finished deal no longer decides who answers.
  return { t, d: d && (deal || !['customer', 'closed'].includes(d.stage)) ? d : null };
}
const nameOf = (id) => (id && one('SELECT name FROM admins WHERE id=?', id)?.name) || '';
export const handbackOf = ({ t, d }) => one('SELECT * FROM ai_handbacks WHERE ended IS NULL AND (ticket_id=? OR deal_id=?) ORDER BY id DESC LIMIT 1', t?.id ?? null, d?.id ?? null) || null;
function read(x) {
  const { t, d } = x, person = t?.handler === 'person' ? [t.assigned] : d?.owner_kind === 'person' ? [d.owner_id] : null, kind = person ? 'person' : t ? 'ai' : d?.owner_kind ?? null, id = person?.[0] ?? null;
  return { kind, id, name: kind === 'ai' ? 'Whitmore AI assistant' : nameOf(id), rev: `${d?.owner_rev ?? 0}.${t?.rev ?? 0}`, hold: t?.hold || '', handback: kind === 'ai' ? handbackOf(x) : null };
}
export const active = (ref) => read(find(ref));
/** actor: { kind: 'person', id } or { kind: 'ai' }. Ask again in the same step as sending. */
export function mayAnswer(ref, actor, rev) {
  const x = find(ref), a = read(x);
  if (rev !== undefined && String(rev) !== a.rev) return 'Someone else took over in the meantime. Look again first.';
  if (actor.kind === 'person') return a.kind === 'person' && a.id && a.id !== actor.id ? `${a.name} is answering. Take over first.` : '';
  if (a.kind !== 'ai') return 'A person handles this conversation.';
  if (a.hold) return 'A person has to look at this first.';
  if (a.handback && a.handback.until <= now()) return 'The time that AI was given has ended.';
  const p = x.d && getPerson(x.d.person_id); return p?.paused ? 'A person looks after them, and selling is paused.' : '';
}
const endHandback = ({ t, d }, why) => run('UPDATE ai_handbacks SET ended=?,why=? WHERE ended IS NULL AND (ticket_id=? OR deal_id=?)', now(), why, t?.id ?? null, d?.id ?? null);
/** What AI wrote and is still on its way does not leave any more. */
function cancelReplies(id) {
  for (const m of all("SELECT * FROM messages WHERE ticket_id=? AND author='ai' AND sent=0", id)) failed(m, 'A person took over before it left.');
  run("UPDATE outbox SET status='skipped',error='A person took over before it left.' WHERE ai_ticket=? AND status='queued'", id);
}
function seat(t, id) {
  if (t.handler === 'person' && t.assigned === id && !t.wants && !t.hold) return;
  cancelReplies(t.id);
  if (id === null) { run("UPDATE tickets SET handler='person',assigned=NULL,wants=1 WHERE id=?", t.id); return; }
  run("UPDATE tickets SET handler='person',wants=0,stage=NULL,hold=NULL,assigned=?,status='open' WHERE id=?", id, t.id);
  addMessage(t.id, 'event', `${nameOf(id).split(' ')[0]} from the Whitmore team has joined.`);
}
function seatAi(t) {
  if (t.handler !== 'person' && !t.wants && !t.hold) return;
  run("UPDATE tickets SET handler='ai',wants=0,hold=NULL,assigned=NULL WHERE id=?", t.id); addMessage(t.id, 'event', 'The Whitmore AI assistant is answering again.'); tellAi(t.id);
}
/** Keeps every open conversation of a deal with its owner, however the owner was changed. */
on('owner', ({ deal, to }) => {
  if (to?.kind !== 'ai') endHandback({ d: { id: deal } }, 'A person took over');
  for (const t of all(`SELECT * FROM tickets WHERE status<>'closed' AND ${APART} AND id IN (SELECT ticket_id FROM inbox WHERE deal_id=?)`, deal)) {
    if (to?.kind === 'person') seat(t, to.id); else if (!to) { if (t.handler === 'person') seat(t, null); } else if (!live(t) || (aiReady() && !aiBarred(t))) seatAi(t);
  }
});
const same = (x, rev) => { if (rev !== undefined && String(rev) !== read(x).rev) wrong('Someone else just changed who handles this. Look again first.', 409); };
export function takeOver(ref, admin, rev) {
  return whole(() => {
    const x = find(ref), { t, d } = x, was = read(x); same(x, rev);
    if (d && !['customer', 'closed'].includes(d.stage) && !(d.owner_kind === 'person' && d.owner_id === admin.id)) {
      const colleague = d.owner_kind === 'person' && !isManager(admin);
      // Someone from support, or a colleague, can answer one conversation without getting the whole deal.
      if (admin.can('sales') && !(colleague && t)) transfer(d.id, { kind: 'person', id: admin.id }, d.owner_rev, admin); else if (d.owner_kind === 'ai') transfer(d.id, null, d.owner_rev);
    }
    if (t) { const fresh = one('SELECT * FROM tickets WHERE id=?', t.id); if (fresh.handler !== 'person' || fresh.assigned !== admin.id || fresh.wants || fresh.hold) seat(fresh, admin.id); }
    endHandback(x, 'A person took over'); if (t && !(was.kind === 'person' && was.id === admin.id)) audit(admin, 'Took over chat', refOf(t.id));
    return active(ref);
  });
}
/** Someone from support gives a conversation to a colleague, or to nobody. The deal goes along when the one who gives it may do that. */
export function assign(id, to, admin) {
  return whole(() => {
    const { t, d } = find({ ticket: id }), a = to && one('SELECT id,role,perms FROM admins WHERE id=? AND disabled=0', to); if (to && !a) wrong('Choose someone from the team.');
    const sells = a && (a.role === 'super' || JSON.parse(a.perms).includes('sales')), mayGive = isManager(admin) || (admin.can('sales') && to === admin.id && d?.owner_kind !== 'person');
    if (d && mayGive && (!to || sells) && !(to ? d.owner_kind === 'person' && d.owner_id === to : d.owner_kind === null)) transfer(d.id, to ? { kind: 'person', id: to } : null, d.owner_rev, admin);
    const fresh = one('SELECT * FROM tickets WHERE id=?', t.id); if ((fresh.assigned ?? null) !== (to || null)) seat(fresh, to || null);
    if (to) endHandback({ t }, 'Given to a person');
    return active({ ticket: id });
  });
}
export const LONGEST = 90;
export function giveBack(ref, admin, { goal, limits = '', summary = '', until, rev } = {}) {
  const clip = (s, n) => String(s || '').trim().slice(0, n), end = Date.parse(until || '');
  const r = whole(() => {
    const x = find(ref), { t, d } = x, was = read(x); same(x, rev);
    if (!clip(goal, 500)) wrong('Write what AI should do next.'); if (!(end > Date.now() && end <= Date.now() + LONGEST * 864e5)) wrong(`Choose an end date, at most ${LONGEST} days from now.`);
    if (t && !['support', 'sales'].includes(t.category)) wrong('A person has to finish this one. AI does not answer complaints or reports of fraud.', 409);
    if (t && live(t) && !aiReady()) wrong('No AI is connected, so there is nothing to give this chat to.'); if (t && aiBarred(t)) wrong(aiBarred(t));
    if (was.kind === 'person' && was.id && was.id !== admin.id && !admin.can('tickets') && !isManager(admin)) wrong(`${was.name} is answering. Take over first.`, 403);
    const p = d && getPerson(d.person_id); if (p?.opted_out) wrong('This person asked us not to contact them.', 409); if (p?.paused) wrong('Selling to this person is paused. A person looks after them first.', 409);
    if (d && d.owner_kind !== 'ai' && (d.owner_kind === 'person' || !t || isManager(admin))) transfer(d.id, { kind: 'ai' }, d.owner_rev, admin);
    endHandback(x, 'Given back again');
    run('INSERT INTO ai_handbacks(deal_id,ticket_id,goal,limits,summary,until,admin_id,created) VALUES(?,?,?,?,?,?,?,?)', d?.id ?? null, t?.id ?? null, clip(goal, 500), clip(limits, 1000), clip(summary, 2000), new Date(end).toISOString(), admin.id, now());
    if (t) { seatAi(one('SELECT * FROM tickets WHERE id=?', t.id)); audit(admin, 'Gave chat back to AI', refOf(t.id)); }
    if (d) event(d.person_id, `Given back to AI until ${new Date(end).toISOString().slice(0, 10)}. Goal: ${clip(goal, 500)}${clip(limits, 1000) && ` Limits: ${clip(limits, 1000)}`}`, { deal: d.id, admin: admin.id });
    return t;
  });
  if (r && history(r.id).filter((m) => !m.intake && ['customer', 'agent', 'ai'].includes(m.author)).at(-1)?.author === 'customer') answer(r.id).catch(() => {});
  return active(ref);
}
/** AI stops for this conversation. why: a short code, see RISKS in src/sort.js. The team is told once. */
export function needPerson(id, why) {
  const t = one('SELECT * FROM tickets WHERE id=?', id); if (!t || t.handler === 'person') return;
  run('UPDATE tickets SET hold=coalesce(hold,?) WHERE id=?', why, id); cancelReplies(id);
  // The opening questions come first. finish() asks again after them.
  if (live(t)) { if (!t.stage) wantPerson(id); } else run('UPDATE tickets SET wants=1 WHERE id=?', id);
}
/** When the time that AI was given has passed, the deal goes to the shared queue and a person is asked to look. AI does not go on by itself. */
export function endHandbacks() {
  for (const b of all('SELECT * FROM ai_handbacks WHERE ended IS NULL AND until<=?', now())) whole(() => {
    run("UPDATE ai_handbacks SET ended=?,why='The time ended' WHERE id=?", now(), b.id);
    const d = b.deal_id && getDeal(b.deal_id), t = b.ticket_id && one('SELECT * FROM tickets WHERE id=?', b.ticket_id);
    if (d?.owner_kind === 'ai') { transfer(d.id, null, d.owner_rev); addTask(d.person_id, 'The time given to AI has ended. Decide what happens next', now(), { deal: d.id, owner: b.admin_id }); }
    if (t && t.status !== 'closed' && t.handler !== 'person') seat(t, null);
  });
}
export { LIVE };
