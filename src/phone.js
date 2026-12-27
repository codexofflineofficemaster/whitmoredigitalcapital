/**
 * Phone calls. A person phones a customer from the customer's record; AI never does. AI may answer calls that come in, says so at once, and passes the caller to a person.
 * An outgoing call is a message like any other: prepare() and attempt() ask every rule, and the approved text is the call script.
 */
import { randomUUID } from 'node:crypto';
import { all, one, run, now, lock, setting, audit, NEXT_TICKET } from './db.js';
import { sign, sha } from './security.js';
import { prepare, attempt, getItem, cancelWaiting } from './outreach.js';
import { mayContact, modeFor, record as logged } from './outreach-gate.js';
import { codeOf, normal, suppressCode } from './suppression.js';
import { getCopy } from './approvals.js';
import * as C from './crm.js';
import { host, onDuty } from './meeting-hosts.js';
import { hosts } from './calls.js';
import * as P from './phone-supplier.js';
import { addMessage, history } from './tickets.js';
import { draftReply } from './ai.js';
import { aiReady } from './chat.js';
import { plug } from './channels.js';
import { active, mayAnswer, needPerson } from './ownership.js';
import { on } from './signals.js';
import { nowText } from './hours.js';
import { tellSales } from './sales.js';
import { alertTeam } from './push.js';
import { unmark } from '../public/format.js';

const wrong = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
export const RESULTS = { talked: 'We talked', no_answer: 'No answer', voicemail: 'Voicemail, no message left', call_back: 'They asked us to call back', wrong_number: 'Wrong number', not_interested: 'Not interested', stop: 'They asked us not to contact them' };
export const CALL_STATES = { calling: 'Calling', active: 'Talking', done: 'Ended', missed: 'Not answered', failed: 'Failed', unknown: 'Not known' };
export const getCall = (id) => one('SELECT * FROM phone_calls WHERE id=?', Number(id) || 0);
export const byItem = (item) => one('SELECT * FROM phone_calls WHERE item_id=?', String(item || ''));
const byRef = (ref) => one('SELECT * FROM phone_calls WHERE ref=?', String(ref || ''));
const set = (id, state, o = {}) => run('UPDATE phone_calls SET state=?,seconds=coalesce(?,seconds),updated=? WHERE id=?', state, o.seconds ?? null, now(), id);
/** Each event of the supplier counts once, however often it is sent. */
export const once = (id) => run('INSERT OR IGNORE INTO phone_events VALUES(?,?)', sha(id), now()).changes === 1;

// ---- Phoning someone
/** The meeting or call this person booked for about now, if there is one. They chose the time, so this is no sales call. */
export function bookedNow(person, at = Date.now()) {
  const a = new Date(at - 60 * 60e3).toISOString(), b = new Date(at + 15 * 60e3).toISOString();
  return one("SELECT 'meeting' kind,id,starts FROM crm_meetings WHERE person_id=? AND status='booked' AND starts>? AND starts<?", person, a, b) || one("SELECT 'call' kind,c.id,c.starts FROM sales_calls c JOIN crm_refs r ON r.lead_id=c.lead_id WHERE r.person_id=? AND c.status='booked' AND c.starts>? AND c.starts<?", person, a, b);
}
/** once: a number from the form, so that pressing twice makes one call. Returns the call. */
export async function dial({ deal, copyId, once: key = randomUUID() }, admin) {
  const d = C.getDeal(deal), staff = host(admin.id).phone; if (!d) wrong('Deal not found.', 404);
  if (!staff) wrong('Add your own phone number under Meeting setup first. We phone you, and then connect you.');
  const old = one('SELECT c.* FROM phone_calls c JOIN outreach_items i ON i.id=c.item_id WHERE i.key=?', `call ${key}`); if (old) return old;
  if (one("SELECT 1 FROM phone_calls WHERE admin_id=? AND direction='out' AND state IN ('calling','active') AND created>?", admin.id, new Date(Date.now() - 2 * 36e5).toISOString())) wrong('You are already in a call. Save its result first.', 409);
  if (P.holding()) wrong('The phone supplier has a problem just now. Try again in a few minutes.', 409); if (setting('phone_on') === '1' && P.budget().state === 'stop') wrong('The monthly budget for calls and texts is used up.', 409);
  const actor = { kind: 'person', id: admin.id }, purpose = bookedNow(d.person_id) ? 'booked' : 'sales', r = prepare({ deal: d.id, channel: 'call', copyId, key: `call ${key}`, actor, purpose });
  if (!r.item) wrong(r.gate.reasons.map((x) => x.reason).join(' '), 409);
  const id = Number(run("INSERT INTO phone_calls(item_id,person_id,deal_id,direction,admin_id,code,state,created,updated) VALUES(?,?,?,'out',?,(SELECT code FROM crm_points WHERE id=?),'calling',?,?)", r.item.id, d.person_id, d.id, admin.id, r.item.point_id, now(), now()).lastInsertRowid);
  const x = await attempt(r.item.id, (o) => P.startCall({ ...o, to: normal('phone', o.to), staff }));
  if (x.state === 'sent') run('UPDATE phone_calls SET ref=? WHERE id=?', x.supplier_ref, id); else {
    set(id, x.state === 'unknown' ? 'unknown' : 'failed');
    // A call that has to wait is not made later by itself.
    if (x.state === 'waiting') { run("UPDATE outreach_items SET state='cancelled',updated=? WHERE id=? AND state='waiting'", now(), x.id); logged({ actor: 'job', action: 'cancel', outcome: 'cancelled', reasons: [{ code: 'cancelled', reason: 'A call is not made later by itself.' }], person: d.person_id, deal: d.id, item: x.id, channel: 'call' }); }
    wrong(x.why || 'The call could not start.', 409);
  }
  C.event(d.person_id, 'Phoned them.', { deal: d.id, admin: admin.id }); return getCall(id);
}
/** The salesperson picked up. The rules are asked once more, because a stop or an opt-out may have come in since. */
export function bridge(item) { const c = byItem(item); return c?.state === 'calling' ? [{ key: `connect?item=${item}`, words: 'This is your Whitmore call. Press any key to connect.' }, { end: true }] : [{ end: true }]; }
export function connect(item) {
  const c = byItem(item), x = c && getItem(item); if (!x || c.state !== 'calling') return [{ end: true }];
  const g = mayContact(x.deal_id, 'call', x.campaign, getCopy(x.copy_id)?.text ?? '', { actor: { kind: x.actor_kind, id: x.actor_id }, item, action: 'connect', purpose: x.purpose });
  if (!g.allowed) { set(c.id, 'failed'); return [{ say: 'This call can no longer be made. The reason is on the customer record.' }, { end: true }]; }
  set(c.id, 'active'); return [{ dial: [normal('phone', one('SELECT value FROM crm_points WHERE id=?', x.point_id).value)], then: `ended?item=${item}` }];
}
const NONE = new Set(['busy', 'no-answer', 'failed', 'canceled']);
/** What the supplier says about a call: when it is over, and how long it took. */
export function callStatus({ ref, item, status, seconds, leg = false }) {
  const c = byItem(item) || byRef(ref); if (!c || !once(`${ref}:${leg ? 'leg' : 'call'}:${status}`)) return;
  if (leg) { if (NONE.has(status)) set(c.id, 'missed'); return; }
  if (status === 'completed') { P.charge(ref, 'call', Math.max(1, Math.ceil(Number(seconds || 0) / 60))); if (c.state !== 'missed') set(c.id, c.state === 'calling' ? 'missed' : 'done', { seconds: Number(seconds) || 0 }); } else if (NONE.has(status)) set(c.id, 'missed');
  if (c.direction === 'in' && c.ticket_id && ['calling', 'active'].includes(c.state)) addMessage(c.ticket_id, 'event', 'The call ended.');
}
/** Saves how a call went, and does what follows from it. */
export function finishCall(c, { result, notes = '', next = '', due = '' }, admin) {
  if (!Object.hasOwn(RESULTS, result)) wrong('Choose how the call went.'); const said = String(notes).trim().slice(0, 4000);
  if (result === 'talked' && !said) wrong('Write short notes about what was said.'); if (result === 'call_back' && !due) wrong('Choose the day to call back.');
  C.whole(() => {
    run("UPDATE phone_calls SET result=?,notes=?,state=CASE WHEN state IN ('calling','active','unknown') THEN 'done' ELSE state END,updated=? WHERE id=?", result, lock(said), now(), c.id);
    if (!c.person_id) return;
    C.event(c.person_id, `Phone call: ${RESULTS[result].toLowerCase()}.${said ? `\n${said}` : ''}`, { deal: c.deal_id, admin: admin.id });
    if (result === 'stop') C.optOut(c.person_id, { reason: 'They said so on the phone', admin });
    if (result === 'wrong_number' && c.code) for (const scope of ['call', 'sms', 'whatsapp']) suppressCode(c.code, 'phone', { scope, reason: 'Wrong number', source: 'Phone call' });
    if (result === 'call_back' || String(next).trim()) C.addTask(c.person_id, String(next).trim() || 'Call back, as they asked', due || now(), { deal: c.deal_id, owner: admin.id });
    const d = c.deal_id && C.getDeal(c.deal_id); if (d && result === 'talked' && ['new', 'allowed'].includes(d.stage) && !C.canMove(d, 'talking')) C.move(d.id, 'talking', { admin });
  });
}

// ---- Recording: only after everyone agreed. One no ends it for the whole call.
export const recordDays = () => Number(setting('phone_record_days')) || 0;
export async function agree(c, yes, admin) {
  if (c.state !== 'active') wrong('Ask this while you are talking.', 409); if (c.consent === 'refused') wrong('Someone said no, so this call is not recorded. Write notes instead.', 409);
  if (!yes) { run("UPDATE phone_calls SET consent='refused',consent_by=?,consent_at=?,updated=? WHERE id=?", admin.id, now(), now(), c.id); await stopRecording(c); for (const r of recordings(c.id)) run("UPDATE phone_recordings SET until='2000-01-01' WHERE ref=?", r.ref); return; }
  if (!recordDays()) wrong('Recording is off, because the lawyer has not set how long recordings are kept.', 409); if (c.consent === 'agreed') return;
  run("UPDATE phone_calls SET consent='agreed',consent_by=?,consent_at=?,updated=? WHERE id=?", admin.id, now(), now(), c.id);
  const rec = await P.record(c.ref, true); run('INSERT INTO phone_recordings(ref,call_id,until,created) VALUES(?,?,?,?)', rec, c.id, new Date(Date.now() + recordDays() * 864e5).toISOString(), now());
  // Someone may have said no while the recording was starting.
  if (getCall(c.id).consent === 'refused') await agree({ ...getCall(c.id), consent: 'agreed' }, false, admin);
}
export const recordings = (call) => all('SELECT * FROM phone_recordings WHERE call_id=? AND deleted IS NULL', call);
async function stopRecording(c) { for (const r of recordings(c.id)) await P.record(c.ref, false, r.ref); }
/** Deletes at the supplier what is past its time. One that fails is tried again in the next round. */
export async function forgetRecordings() { for (const r of all('SELECT * FROM phone_recordings WHERE deleted IS NULL AND until<?', now())) { try { await P.forgetRecording(r.ref); run('UPDATE phone_recordings SET deleted=? WHERE ref=?', now(), r.ref); } catch (e) { console.error('Recording:', e.message); } } }

// ---- Someone phones us
const PERSON = /\b(human|person|someone|somebody|agent|representative|operator|adviser|advisor|colleague|transfer me|put me through)\b/i;
const STOP = /\b(stop (calling|contacting|phoning)|(do not|don't|never) (call|contact|phone) me|take me off|remove me from)\b/i;
/** Selling stops at these words, and a person takes over. */
const CARE = [[/\b(complain|complaint|complaining)\b/i, 'complaint'], [/\b(fraud|scam|scammed|stolen|hacked|already (sent|paid)|sent (the |my |some )?(money|crypto|bitcoin|coins))\b/i, 'fraud'], [/\b(lawyer|solicitor|attorney|sue|court|legal|police|tax|taxes)\b/i, 'legal'], [/\b(suicide|suicidal|kill myself|end my life|desperate|can't cope|lost everything|scared|crying)\b/i, 'distress']];
export const careOf = (s) => CARE.find(([re]) => re.test(s))?.[1] || null;
const NOTICE = 'Hello, this is Whitmore Digital Capital. You are talking to the Whitmore AI assistant. It is an automated voice, and what you say is written down so that our team can help you. Say person at any time to talk to a person. We never ask for a password, a code or a recovery phrase. How can I help?';
/** The words of an answer without marks and web addresses, because nobody can hear a link. */
const speech = (s) => unmark(s).replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/https?:\/\/\S+/g, '').replace(/[*#_`]/g, '').replace(/\s+/g, ' ').trim();
const answer = (c, list) => { run('UPDATE phone_calls SET last=?,updated=? WHERE id=?', lock(JSON.stringify(list)), now(), c.id); return list; };
const ticketOf = (c) => one('SELECT * FROM tickets WHERE id=?', c.ticket_id);

export function incomingCall({ ref, from }) {
  if (setting('phone_on') !== '1') return [{ say: 'Thank you for calling Whitmore Digital Capital. We do not take calls on this number yet. Please write to us on our website.' }, { end: true }];
  const old = byRef(ref); if (old) return JSON.parse(old.last);
  const number = /^\+\d{7,15}$/.test(from || '') ? from : '', code = number && codeOf('phone', number), found = code ? all('SELECT DISTINCT person_id FROM crm_points WHERE code=?', code) : [];
  // Two people can share a number. Then nobody is assumed.
  const person = found.length === 1 ? C.getPerson(found[0].person_id) : null, deal = person && C.openDeal(person.id);
  const byAi = setting('phone_ai') === '1' && aiReady() && deal?.owner_kind !== 'person' && !person?.paused && modeFor({ channel: 'call', lead: deal?.id }) === 'ai';
  const ticket = Number(run(`INSERT INTO tickets(id,subject,category,channel,status,email,name,created,updated,handler,peer,peer_box,ai_ok,wants) VALUES(${NEXT_TICKET},?,'support','call','open',?,?,?,?,'ai',?,?,1,0)`, lock('Phone call'), lock(''), lock(person?.name || 'Caller'), now(), now(), code ? sign(`call:${normal('phone', number)}`) : null, lock(number)).lastInsertRowid);
  const id = Number(run("INSERT INTO phone_calls(ref,person_id,deal_id,direction,code,ticket_id,state,created,updated) VALUES(?,?,?,'in',?,?,'active',?,?)", ref, person?.id ?? null, deal?.id ?? null, code || null, ticket, now(), now()).lastInsertRowid), c = getCall(id);
  if (person) C.event(person.id, 'Phoned us.', { deal: deal?.id, ticket });
  if (!byAi) return answer(c, ring(c, 'Thank you for calling Whitmore Digital Capital.'));
  addMessage(ticket, 'ai', NOTICE); return answer(c, [{ listen: `turn?n=1`, words: NOTICE }]);
}
/** Finds a person: whoever handles the deal, otherwise the salespeople at work now. AI is silent from here on. */
function ring(c, words) {
  needPerson(c.ticket_id, 'human');
  const d = c.deal_id && C.getDeal(c.deal_id), all_ = hosts(), own = d?.owner_kind === 'person' && onDuty(d.owner_id) ? host(d.owner_id).phone : '', phones = own ? [own] : all_.filter((x) => onDuty(x)).map((x) => host(x).phone).filter(Boolean).slice(0, 5);
  if (!phones.length || P.holding()) return nobody(c, words);
  tellTeam(c, 'A caller is waiting for a person', 'Your phone is ringing now.');
  return [{ say: `${words} I am connecting you with a person.` }, { dial: phones, then: `ended?in=${c.id}` }];
}
const tellTeam = (c, title, message) => { const d = c.deal_id && C.getDeal(c.deal_id); alertTeam({ title, body: message, url: `/admin/chat#${c.ticket_id}`, tag: `call-${c.id}` }, d?.owner_id ?? null).catch(() => {}); };
/** Nobody can answer: says when a person will, and makes sure that someone calls back. */
function nobody(c, words = '') {
  const d = c.deal_id && C.getDeal(c.deal_id); set(c.id, 'missed');
  if (c.person_id && !C.getPerson(c.person_id)?.opted_out) C.addTask(c.person_id, 'Call back. They phoned and nobody could answer.', now(), { deal: c.deal_id, owner: d?.owner_id ?? null });
  tellSales(d?.owner_id ?? null, 'A call was missed', 'Someone phoned and nobody could answer. Please call back.', '/admin/phone');
  addMessage(c.ticket_id, 'event', 'Nobody could answer the call. The team was asked to call back.');
  return [{ say: `${words} Nobody can take your call right now. ${nowText()} We will call you back. Goodbye.`.replace(/\s+/g, ' ').trim() }, { end: true }];
}
/** What the caller said, one step at a time. n: the number of the step, so a step that is sent twice gets the same answer. */
export async function heard({ ref, n, said }, wait = 9000) {
  const c = byRef(ref); if (!c || c.direction !== 'in' || ['done', 'missed'].includes(c.state)) return [{ end: true }];
  if (!run('UPDATE phone_calls SET turn=? WHERE id=? AND turn<?', Number(n) || 0, c.id, Number(n) || 0).changes) return JSON.parse(getCall(c.id).last);
  const text = String(said || '').trim().slice(0, 1000), t = ticketOf(c), next = `turn?n=${Number(n) + 1}`; if (!t) return [{ end: true }];
  if (text) addMessage(t.id, 'customer', text);
  const before = active({ ticket: t.id }).rev; if (mayAnswer({ ticket: t.id }, { kind: 'ai' })) return answer(c, ring(c, 'Thank you for waiting.'));
  if (!text) return answer(c, Number(n) > 1 ? ring(c, 'I could not hear you.') : [{ listen: next, words: 'I could not hear you. Please say that again.' }]);
  if (STOP.test(text)) {
    if (c.person_id) C.optOut(c.person_id, { reason: 'They said so on the phone' }); else if (c.code) suppressCode(c.code, 'phone', { reason: 'They asked us to stop', source: 'Phone call' });
    set(c.id, 'done'); addMessage(t.id, 'event', 'The caller asked us not to contact them. Every channel is closed.'); return answer(c, [{ say: 'We will not contact you again. Goodbye.' }, { end: true }]);
  }
  const care = careOf(text);
  if (care) {
    if (c.person_id && !C.getPerson(c.person_id).paused) C.pause(c.person_id, true, null);
    if (care === 'complaint') run("UPDATE tickets SET category='complaint' WHERE id=?", t.id); else addMessage(t.id, 'note', { fraud: 'Possible fraud, or money already sent. Pass this to the fraud team.', legal: 'A legal or tax question. AI did not answer it.', distress: 'The caller may be in distress. Look after them first.' }[care]);
    return answer(c, ring(c, 'Thank you for telling me. A person should help you with this.'));
  }
  if (PERSON.test(text)) return answer(c, ring(c, 'Of course.'));
  if (Number(n) >= 12) return answer(c, ring(c, 'A person can help you better from here.'));
  let r = null, timer; const late = new Promise((ok) => { timer = setTimeout(ok, wait, null); });
  try { r = await Promise.race([draftReply(t, history(t.id).filter((m) => m.author !== 'event' && !m.intake)), late]); } catch (e) { addMessage(t.id, 'note', `AI could not answer the caller: ${e.message}`.slice(0, 300)); } finally { clearTimeout(timer); }
  // Someone may have taken over, or the caller hung up, while AI was thinking.
  const cur = ticketOf(c); if (!cur || getCall(c.id).state !== 'active') return answer(c, [{ end: true }]);
  if (mayAnswer({ ticket: t.id }, { kind: 'ai' }, before) || !r || r.needsHuman || r.problems.length || !(r.mode === 'auto' || (r.mode === 'semi' && r.simple))) return answer(c, ring(c, 'A person can help you better with this.'));
  const words = speech(r.reply).slice(0, 900); addMessage(t.id, 'ai', words); return answer(c, [{ listen: next, words }]);
}
/** After trying to connect a caller with a person. */
export function afterRing(id, status) {
  const c = getCall(id); if (!c || c.direction !== 'in') return [{ end: true }];
  if (status === 'completed' || status === 'answered') { set(c.id, 'done'); run("UPDATE tickets SET wants=0,status='closed' WHERE id=?", c.ticket_id); return [{ end: true }]; }
  return c.state === 'missed' ? [{ end: true }] : nobody(c);
}
on('merged', ({ kind, from, into }) => { for (const t of kind === 'person' ? ['phone_calls', 'meeting_notes'] : ['phone_calls']) run(`UPDATE ${t} SET ${kind}_id=? WHERE ${kind}_id=?`, into, from); });
// What AI said was spoken during the call. Nothing can be written into a phone call afterwards.
plug('call', { blocked: () => '', send: async (_t, m) => { if (m.author === 'agent') throw new Error('This was a phone call, so a written reply cannot reach them. Phone them from their customer record.'); return null; } });

/** At a start: a call that was starting when the server stopped may have taken place. */
export const callsAfterRestart = () => run("UPDATE phone_calls SET state='unknown',updated=? WHERE state='calling' AND ref IS NULL", now()).changes;
/** A call the supplier never closed. Nobody talks for four hours. */
export const closeOldCalls = () => run("UPDATE phone_calls SET state='unknown',updated=? WHERE state IN ('calling','active') AND updated<?", now(), new Date(Date.now() - 4 * 36e5).toISOString()).changes;
export const forgetEvents = () => run('DELETE FROM phone_events WHERE at<?', new Date(Date.now() - 14 * 864e5).toISOString());
/** Tickets from texts and calls carry a code made from the number. */
const peers = (p) => C.pointsOf(p.id).filter((x) => x.kind === 'phone').flatMap((x) => ['sms', 'call'].map((k) => sign(`${k}:${normal('phone', x.value)}`)));
C.addPart({
  data: (p) => ({ phone_calls: all('SELECT direction,state,result,notes,consent recording,seconds,created FROM phone_calls WHERE person_id=? ORDER BY id', p.id), conversations_by_phone: peers(p).flatMap((k) => all("SELECT id,channel,created FROM tickets WHERE peer=? AND channel IN ('sms','call')", k)).map((t) => ({ channel: t.channel, created: t.created, messages: history(t.id).map((m) => ({ author: m.author, body: m.body, created: m.created })) })), meeting_notes: all('SELECT summary,open,next_step,updated FROM meeting_notes WHERE person_id=?', p.id) }),
  forget: (p) => { cancelWaiting({ person: p.id }, 'The record was deleted.'); for (const k of peers(p)) for (const { id } of all("SELECT id FROM tickets WHERE peer=? AND channel IN ('sms','call') AND category<>'complaint'", k)) { run('DELETE FROM messages WHERE ticket_id=?', id); run('DELETE FROM tickets WHERE id=?', id); } for (const x of C.pointsOf(p.id)) run('DELETE FROM phone_checks WHERE code=?', x.code); },
});
export const auditCall = (admin, what, id) => audit(admin, what, `Phone call ${id}`);
