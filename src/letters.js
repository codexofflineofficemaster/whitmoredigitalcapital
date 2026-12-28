/**
 * One sales email to one person, outside a campaign. An approved text can leave at once. Someone's own words wait until a second person approves them, and then leave by themselves.
 * Nothing here is a way around a rule: outreach-gate.js and the checks of email campaigns are asked when the email is prepared and again just before it leaves.
 *   write({ deal, copy } or { deal, subject, text, language }, admin)   makes a letter
 *   runLetters()                                                          once a minute: prepares what was approved, and sends it
 * A letter for a deal that AI handles is sent in the name of the AI assistant, after a sales manager read it. The email says so.
 */
import { all, one, run, now, audit, setting } from './db.js';
import { on } from './signals.js';
import * as C from './crm.js';
import { getCopy, saveCopy, copyBlocks } from './approvals.js';
import { mayContact, stopped, PASSING } from './outreach-gate.js';
import { prepare, attempt, getItem, STATES } from './outreach.js';
import { problems, isCold } from './sequences.js';
import { post, letterProblem, coldFull } from './sales-mail.js';

const wrong = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
export const getLetter = (id) => one('SELECT * FROM sales_letters WHERE id=?', Number(id) || 0);
/** Who writes: the assistant for its own deals, otherwise the person. */
const actorFor = (d, by) => (d.owner_kind === 'ai' ? { kind: 'ai' } : { kind: 'person', id: by });
/** Approved texts that can be sent as an email about this product. */
export const readyTexts = (line) => copyBlocks().filter((c) => c.state === 'approved' && c.product === line && !letterProblem(c.text) && !/^Email for deal \d+/.test(c.name));
/** Everything that keeps this person from getting an email now, whatever its words are. */
export function lettersWait(d, admin) {
  const p = C.getPerson(d.person_id), g = mayContact(d.id, 'email', null, '', { actor: actorFor(d, admin.id), save: false });
  return [...new Set([...(d.owner_kind === 'ai' && !C.isManager(admin) ? ['AI handles this deal. Take it over first, or ask a sales manager.'] : []), ...g.reasons.filter((r) => r.code !== 'text' && !PASSING.has(r.code)).map((r) => r.reason), ...problems(p, d.line)])];
}
export const pending = (deal) => one("SELECT * FROM sales_letters l WHERE deal_id=? AND (state='review' OR (state='ready' AND EXISTS(SELECT 1 FROM outreach_items i WHERE i.id=l.item_id AND i.state IN ('waiting','sending'))))", deal);
export function write(b, admin, { ai = false } = {}) {
  const d = C.getDeal(b.deal), text = String(b.text || '').replace(/\r/g, '').trim(), subject = String(b.subject || '').replace(/\s+/g, ' ').trim(); if (!d || !C.maySeePerson(admin, d.person_id)) wrong('Deal not found.', 404);
  const no = lettersWait(d, admin); if (no.length) wrong(no.join(' '), 409); if (pending(d.id)) wrong('Another email to this person is already on its way.', 409);
  let copy;
  if (b.copy) { copy = readyTexts(d.line).find((c) => c.number === Number(b.copy)); if (!copy) wrong('Choose an approved text.'); }
  else {
    if (!subject || subject.length > 150) wrong('Write a subject of at most 150 characters.'); if (text.length < 20) wrong('Write the email first.'); const whole = `Subject: ${subject}\n\n${text}`, bad = letterProblem(whole); if (bad) wrong(bad);
    const s = saveCopy({ name: `Email for deal ${d.id}, ${now().slice(0, 16).replace('T', ' ')}`, product: d.line, language: b.language || 'en', text: whole }, admin); if (s.claims) throw Object.assign(new Error(s.claims[0]), { status: 400, claims: s.claims }); copy = s.copy;
  }
  return C.whole(() => {
    const id = Number(run('INSERT INTO sales_letters(person_id,deal_id,copy_id,by_id,ai,created,updated) VALUES(?,?,?,?,?,?,?)', d.person_id, d.id, copy.id, admin.id, ai ? 1 : 0, now(), now()).lastInsertRowid);
    if (copy.state === 'approved') ready(getLetter(id)); else C.event(d.person_id, 'Wrote an email. It waits for a second person.', { deal: d.id, admin: admin.id });
    const l = getLetter(id); if (l.state === 'stopped') wrong(l.why, 409); return l;
  });
}
const end = (l, why, tell = true) => { if (run("UPDATE sales_letters SET state='stopped',why=?,updated=? WHERE id=? AND state IN ('review','ready')", why, now(), l.id).changes && tell) { const d = C.getDeal(l.deal_id); C.addTask(l.person_id, `Your email was not sent. ${why}`.slice(0, 200), now(), { deal: l.deal_id, owner: d?.owner_kind === 'person' ? d.owner_id : null }); } };
/** Someone who wrote to us after the email was written should get an answer instead. */
const answered = (l) => !!one("SELECT 1 FROM messages m JOIN tickets t ON t.id=m.ticket_id JOIN inbox i ON i.ticket_id=t.id WHERE i.person_id=? AND m.author='customer' AND m.intake=0 AND m.created>=?", l.person_id, l.created);
function ready(l) {
  const d = C.getDeal(l.deal_id), p = d && C.getPerson(d.person_id), actor = actorFor(d, l.by_id);
  // The one who wrote it no longer handles this person.
  const bad = answered(l) ? ['They wrote to us in the meantime. Answer them instead.'] : problems(p, d.line, l.copy_id); if (bad.length) return end(l, bad.join(' '));
  const x = prepare({ deal: d.id, channel: 'email', copyId: l.copy_id, key: `letter ${l.id}`, actor }); if (!x.item) return end(l, x.gate.reasons.filter((r) => !PASSING.has(r.code)).map((r) => r.reason).join(' '));
  return run("UPDATE sales_letters SET state='ready',item_id=?,updated=? WHERE id=? AND state='review'", x.item.id, now(), l.id);
}
export function drop(l, admin) { if (!l) wrong('Email not found.', 404); C.whole(() => { if (l.item_id && !run("UPDATE outreach_items SET state='cancelled',why='Taken back',updated=? WHERE id=? AND state='waiting'", now(), l.item_id).changes) wrong('It has already left.', 409); end(l, `${admin.name} took it back.`, false); C.event(l.person_id, 'Took back an email before it left.', { deal: l.deal_id, admin: admin.id }); }); }
/** After a lost connection a person says whether it arrived. Nothing is sent twice by itself. */
export function settle(l, did, admin) {
  const i = getItem(l?.item_id); if (i?.state !== 'unknown') wrong('This was decided already.', 409); audit(admin, did === 'arrived' ? 'Said that an email arrived' : 'Said that an email did not arrive', `Item ${i.id}`);
  if (did === 'arrived') run("UPDATE outreach_items SET state='sent',why=NULL,sent=coalesce(sent,updated),updated=? WHERE id=? AND state='unknown'", now(), i.id); else run("UPDATE outreach_items SET state='failed',why='It did not arrive',updated=? WHERE id=? AND state='unknown'", now(), i.id);
}
on('reply', ({ person }) => { for (const l of all("SELECT * FROM sales_letters WHERE person_id=? AND state IN ('review','ready')", person)) { if (l.item_id && !run("UPDATE outreach_items SET state='cancelled',why='They wrote to us first.',updated=? WHERE id=? AND state='waiting'", now(), l.item_id).changes) continue; end(l, 'They wrote to us first. Answer them instead.', false); } });

let busy = false;
/** Once a minute. send(item, person) is replaced in tests. */
export async function runLetters(send = post) {
  if (busy) return; busy = true;
  try {
    for (const l of all("SELECT l.* FROM sales_letters l JOIN copy_blocks c ON c.id=l.copy_id WHERE l.state='review' AND c.state<>'review' ORDER BY l.id LIMIT 100")) C.whole(() => (getCopy(l.copy_id).state === 'approved' ? ready(l) : end(l, 'The second person did not approve these words.')));
    if (setting('mail_on') !== '1') return;
    for (const l of all("SELECT l.* FROM sales_letters l JOIN outreach_items i ON i.id=l.item_id WHERE l.state='ready' AND i.state='waiting' AND i.send_at<=? ORDER BY i.send_at LIMIT 20", now())) {
      const p = C.getPerson(l.person_id), d = C.getDeal(l.deal_id); if (!p || !d || stopped(['all', 'channel:email']) || (isCold(p, d.line) && coldFull())) continue;
      const x = await attempt(l.item_id, () => { const no = answered(l) ? 'They wrote to us in the meantime.' : problems(C.getPerson(p.id), d.line, l.copy_id).join(' '); if (no) throw Object.assign(new Error(no), { refused: true }); return send(getItem(l.item_id), C.getPerson(p.id)); });
      if (x.state === 'waiting') run('UPDATE outreach_items SET send_at=max(send_at,?) WHERE id=?', new Date(Date.now() + 36e5).toISOString(), x.id);
      else if (x.state === 'sent') { C.event(p.id, 'Email sent.', { deal: d.id }); if (d.stage === 'new' && !C.canMove(d, 'allowed')) C.move(d.id, 'allowed', { why: 'A first approved message was sent.' }); }
      else if (x.state === 'unknown') C.addTask(p.id, 'Nobody knows whether an email arrived. Decide on this page', now(), { deal: d.id, owner: d.owner_kind === 'person' ? d.owner_id : null });
      else end(l, x.why || STATES[x.state]);
    }
  } finally { busy = false; }
}
/** In words, for the page of a person. */
export const lettersOf = (person) => all('SELECT l.*,a.name who FROM sales_letters l LEFT JOIN admins a ON a.id=l.by_id WHERE l.person_id=? ORDER BY l.id DESC LIMIT 20', person).map((l) => { const i = l.item_id && getItem(l.item_id); return { ...l, text: getCopy(l.copy_id)?.text || '', item: i, said: l.state === 'review' ? 'Waits for a second person' : l.state === 'stopped' ? `Not sent. ${l.why}` : i ? `${i.state === 'waiting' ? 'Leaves in the next minutes' : STATES[i.state]}${i.why ? `. ${i.why}` : ''}` : '' }; });
export const goingOut = (l) => l.state === 'review' || l.item?.state === 'waiting';
on('merged', ({ kind, from, into }) => run(`UPDATE sales_letters SET ${kind === 'deal' ? 'deal_id' : 'person_id'}=? WHERE ${kind === 'deal' ? 'deal_id' : 'person_id'}=?`, into, from));
