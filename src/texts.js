/** Texts and WhatsApp messages that we send first, reminders of meetings, and texts that people send us. */
import { all, one, run, now, setting, lock, NEXT_TICKET } from './db.js';
import { sign } from './security.js';
import { prepare, attempt, supplierSays } from './outreach.js';
import { mayContact } from './outreach-gate.js';
import { normal, suppress } from './suppression.js';
import { textForm } from './phone-rules.js';
import { getCopy } from './approvals.js';
import * as C from './crm.js';
import * as P from './phone-supplier.js';
import { once } from './phone.js';
import { plug } from './channels.js';
import { addMessage } from './tickets.js';
import { heard, wantPerson } from './chat.js';
import { cleanName } from './sales.js';
import { speak, office, validZone } from './worktime.js';
import { sendTemplate, link, canSend } from './mail.js';
import { sendApproved, onStatus, onStop } from './whatsapp.js';

const wrong = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const HOUR = 36e5;
// ---- Filling in the approved words
const KEYS = ['name', 'when', 'link'];
const meetingOf = (key) => { const m = String(key).match(/^reminder (call|meeting) (\d+) (\d+) (day|hour)$/); return m && { kind: m[1], id: Number(m[2]), moves: Number(m[3]), row: one(`SELECT * FROM ${m[1] === 'call' ? 'sales_calls' : 'crm_meetings'} WHERE id=?`, Number(m[2])) }; };
export const meetingLink = (kind, id) => (kind === 'call' ? `/call/${id}?s=${sign(`call:${id}`)}` : `/meeting/${id}?s=${sign(`meeting:${id}`)}`);
/** What stands for each word in double braces, for one message. */
function values(x) {
  const p = C.getPerson(x.person_id), m = meetingOf(x.key), zone = validZone(m?.row?.zone) ? m.row.zone : p.zone || office();
  return { name: cleanName(p.name).split(' ')[0] || 'there', when: m?.row ? speak(m.row.starts, zone) : '', link: m?.row ? link(meetingLink(m.kind, m.id)) : '' };
}
const words = (text) => [...text.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]);
/** '' or why these words cannot be sent by this kind of message. */
export const unknownWords = (text, reminder = false) => { const bad = words(text).find((k) => !KEYS.includes(k) || (!reminder && k !== 'name')); return bad ? `The words in double braces, {{${bad}}}, have no meaning here.` : ''; };

// ---- Sending
/** A salesperson sends an approved text. It goes out within a minute if every rule still says yes. */
export function queueText({ deal, channel, copyId, once: key }, admin) {
  const d = C.getDeal(deal), c = getCopy(copyId); if (!d || !['sms', 'whatsapp'].includes(channel) || !c) wrong('Choose the channel and the text.');
  const bad = unknownWords(c.text); if (bad) wrong(bad);
  const r = prepare({ deal: d.id, channel, copyId: c.id, key: key && `text ${key}`, actor: { kind: 'person', id: admin.id } });
  if (!r.item) wrong(r.gate.reasons.map((x) => x.reason).join(' '), 409); return r.item;
}
async function deliver(x, to, text) {
  const v = values(x), full = text.replace(/\{\{(\w+)\}\}/g, (_m, k) => v[k] ?? '');
  if (x.channel === 'sms') { const ref = await P.sendText({ to: normal('phone', to), body: full, id: x.id }); P.charge(ref, 'text', P.parts(full)); return ref; }
  const t = one('SELECT * FROM whatsapp_templates WHERE copy_id=?', x.copy_id); if (!t) throw Object.assign(new Error('This text has no approved WhatsApp template.'), { refused: true });
  return sendApproved(normal('phone', to).slice(1), t.name, t.language, words(text).map((k) => v[k]));
}
const cancel = (x, why) => run("UPDATE outreach_items SET state='cancelled',why=?,updated=? WHERE id=? AND state='waiting'", why, now(), x.id);
let busy = false;
/** Every minute. Each supplier has its own queue: while one has trouble or no budget, its messages wait and the other carries on. */
export async function sendTexts() {
  if (busy) return; busy = true;
  try {
    for (const x of all("SELECT * FROM outreach_items WHERE state='waiting' AND channel IN ('sms','whatsapp') AND send_at<=? ORDER BY purpose='sales',send_at LIMIT 200", now())) {
      const m = meetingOf(x.key);
      if (m && (m.row?.status !== 'booked' || m.row.moves !== m.moves || m.row.starts <= now())) { cancel(x, 'The meeting was moved, cancelled or has started.'); continue; }
      if (x.channel === 'sms' && (P.holding() || P.budget().state === 'stop')) continue;
      await attempt(x.id, ({ to, text }) => deliver(x, to, text));
    }
  } finally { busy = false; }
}
/** What the supplier says about a text. */
export function textStatus({ ref, item, status }) {
  if (!once(`${ref}:text:${status}`)) return; supplierSays(item, `${ref}:${status}`, status);
  if (['undelivered', 'failed'].includes(status)) run("UPDATE outreach_items SET state='failed',why='The supplier could not deliver it.',updated=? WHERE id=? AND state='sent'", now(), item);
}
onStatus((ref, status) => { const x = one("SELECT id FROM outreach_items WHERE channel='whatsapp' AND supplier_ref=?", ref); if (x) textStatus({ ref, item: x.id, status }); });

// ---- Reminders of calls and meetings
/** Someone who asked for a text agreed to that alone. It is kept as a consent for reminders, not for selling. */
export function wantsTexts(person, phone, zone, place) {
  if (phone) C.addPoint(person, 'phone', phone, place);
  if (validZone(zone)) run("UPDATE crm_people SET zone=? WHERE id=? AND zone=''", zone, person);
  for (const channel of ['sms', 'whatsapp']) if (!one("SELECT 1 FROM consents WHERE person_id=? AND channel=? AND purpose='service' AND withdrawn IS NULL", person, channel)) run("INSERT INTO consents(person_id,channel,purpose,words,place,proof,given,created) VALUES(?,?,'service',?,?,?,?,?)", person, channel, TEXT_ME, place, 'The booking itself', now(), now());
}
export const TEXT_ME = 'Send me a text message to remind me of this call.';
const queued = (kind, m, person, deal, when) => {
  const c = getCopy(setting('text_reminder')); if (!deal || !c || c.state !== 'approved') return;
  prepare({ deal, channel: 'sms', copyId: c.id, key: `reminder ${kind} ${m.id} ${m.moves} ${when}`, actor: { kind: 'job' }, purpose: 'service' });
};
/** One text, an hour before. The emails keep their own times. */
export function remindByText() {
  if (setting('texts_on') !== '1' || !setting('text_reminder')) return;
  const to = new Date(Date.now() + HOUR).toISOString(), done = (kind, m) => one('SELECT 1 FROM outreach_items WHERE key=?', `reminder ${kind} ${m.id} ${m.moves} hour`);
  if (C.switched()) for (const m of all("SELECT c.*,r.person_id,r.deal_id FROM sales_calls c JOIN crm_refs r ON r.lead_id=c.lead_id WHERE c.status='booked' AND c.text_ok=1 AND c.starts>? AND c.starts<=?", now(), to)) {
    if (done('call', m)) continue; if (m.country) run('UPDATE crm_people SET country=? WHERE id=? AND country IS NULL', m.country, m.person_id);
    if (!m.phone || C.getPerson(m.person_id).opted_out) continue; wantsTexts(m.person_id, m.phone, m.zone, 'Booking page'); queued('call', m, m.person_id, m.deal_id, 'hour');
  }
  for (const m of all("SELECT * FROM crm_meetings WHERE status='booked' AND text_ok=1 AND starts>? AND starts<=?", now(), to)) if (!done('meeting', m)) queued('meeting', m, m.person_id, m.deal_id ?? C.openDeal(m.person_id)?.id, 'hour');
}
export const reminderProblem = (c) => (!c || c.state !== 'approved' ? 'Choose an approved text.' : textForm(c.text) || unknownWords(c.text, true) || (/\{\{when\}\}/.test(c.text) ? '' : 'The reminder must hold {{when}}.'));

// ---- Emails about meetings that staff plan
const how = (m) => (m.place ? `Where: ${m.place}` : 'We will call you at that time.');
/** Tells the person about a meeting. The country, the stop button and an opt-out count here too. Returns '' or why not. */
export function mailMeeting(id, key) {
  const m = one('SELECT * FROM crm_meetings WHERE id=?', id), p = m && C.getPerson(m.person_id), deal = m?.deal_id ?? (p && C.openDeal(p.id)?.id), to = p && C.pointsOf(p.id).find((x) => x.kind === 'email')?.value;
  if (!canSend()) return 'Email is not set up yet.'; if (!deal) return 'This person has no open deal.'; if (!to) return 'There is no email address for this person.';
  const g = mayContact(deal, 'email', null, undefined, { actor: { kind: 'job' }, purpose: 'service', action: 'meeting email' }); if (!g.allowed) return g.reasons.map((r) => r.reason).join(' ');
  const zone = validZone(m.zone) ? m.zone : p.zone || office();
  sendTemplate(key, to, { name: cleanName(p.name), when: speak(m.starts, zone), minutes: m.minutes, how: how(m), link: link(key === 'call_cancelled' ? '/book-a-call' : meetingLink('meeting', id)) }); return '';
}
/** The day before and the hour before, for meetings where the person got the invitation. */
export function remindMeetings() {
  if (!canSend()) return;
  for (const [col, h] of [['hour_sent', 1], ['day_sent', 24]]) for (const { id } of all(`SELECT id FROM crm_meetings WHERE status='booked' AND invited=1 AND ${col}=0 AND starts>? AND starts<=?`, now(), new Date(Date.now() + h * HOUR).toISOString())) { run(`UPDATE crm_meetings SET day_sent=1${col === 'hour_sent' ? ',hour_sent=1' : ''} WHERE id=?`, id); mailMeeting(id, 'call_reminder'); }
}

// ---- Texts that people send us
/** The words that phone companies treat as a stop, alone in a message. */
export const isStop = (s) => /^\W*(stop|stop all|stopall|unsubscribe|cancel|end|quit|optout|opt out|revoke|remove me|no more)\W*$/i.test(s);
/** One word is enough. It counts for every channel, and also for a number we do not know. */
export function stopNumber(number, source) { const n = normal('phone', number); if (!n) return; suppress('phone', n, { reason: 'They asked us to stop', source }); C.optOutAddress('phone', n, `They wrote STOP. ${source}.`); }
onStop((phone) => stopNumber(`+${phone}`, 'WhatsApp'));
export function incomingText({ ref, from, text }) {
  if (!ref || !once(`${ref}:in`)) return; const number = normal('phone', from); if (!/^\+\d{4,15}$/.test(number)) return;
  // A stop counts even while texts are switched off.
  if (isStop(text)) { stopNumber(number, 'Text message'); return; }
  const peer = sign(`sms:${number}`), words_ = String(text || '').trim().slice(0, 1600) || '[Sent something other than text.]'; let t = one("SELECT * FROM tickets WHERE channel='sms' AND peer=? AND status<>'closed' ORDER BY id DESC LIMIT 1", peer);
  const found = all("SELECT DISTINCT person_id FROM crm_points WHERE kind='phone' AND code=?", C.pointCode('phone', number)), person = found.length === 1 ? C.getPerson(found[0].person_id) : null, fresh = !t;
  // A ticket by text goes to a person. AI does not answer texts.
  if (fresh) t = one('SELECT * FROM tickets WHERE id=?', Number(run(`INSERT INTO tickets(id,subject,category,channel,status,email,name,created,updated,handler,peer,peer_box,ai_ok) VALUES(${NEXT_TICKET},?,'support','sms','open',?,?,?,?,'ai',?,?,0)`, lock('Text message'), lock(''), lock(person?.name || 'Visitor'), now(), now(), peer, lock(number)).lastInsertRowid));
  addMessage(t.id, 'customer', words_); run('UPDATE tickets SET heard=? WHERE id=?', now(), t.id);
  if (fresh) { if (person) C.event(person.id, 'Sent us a text.', { deal: C.openDeal(person.id)?.id ?? null, ticket: t.id }); wantPerson(t.id); } else heard(t, words_);
}
plug('sms', {
  blocked: (t) => (setting('texts_on') !== '1' ? 'Texts are not live yet. A super admin turns them on under Go live.' : P.budget().state === 'stop' ? 'The monthly budget for calls and texts is used up.' : one("SELECT 1 FROM suppressions WHERE code=? AND lifted IS NULL AND scope IN ('all','sms')", C.pointCode('phone', t.peer_box)) ? 'This person asked us not to contact them.' : ''),
  async send(t, m) { const who = m.author === 'agent' ? `${one('SELECT name FROM admins WHERE id=?', m.admin_id)?.name.split(' ')[0] || 'A person'}, Whitmore: ` : 'Whitmore: ', body = who + m.body.replace(/\*\*/g, ''); try { const ref = await P.sendText({ to: t.peer_box, body, id: '' }); P.charge(ref, 'text', P.parts(body)); return ref; } catch (e) { if (e.later) e.retry = e.later; throw e; } },
});
