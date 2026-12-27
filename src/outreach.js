/**
 * Messages that wait to be sent. Nothing here sends by itself: a later phase passes in a `send` for each channel.
 * Each message has one number for life. A restart, a second worker or a repeated answer from a supplier never makes a second message.
 */
import { randomUUID } from 'node:crypto';
import { all, one, run, now, lock } from './db.js';
import { mayContact, record, PASSING, POINT } from './outreach-gate.js';
import { getCopy } from './approvals.js';

export const STATES = { waiting: 'Waiting', sending: 'Being sent', sent: 'Sent', blocked: 'Not sent', cancelled: 'Cancelled', failed: 'Failed', unknown: 'Not known whether it arrived' };
export const getItem = (id) => one('SELECT * FROM outreach_items WHERE id=?', id);
const reasonsOf = (g) => g.reasons.map((r) => r.reason).join(' ');
/** key: your own name for this message, such as "campaign 7, step 2, deal 31". The same key gives back the same message. */
export function prepare({ deal, channel, campaign = null, copyId, key = randomUUID(), sendAt = now(), actor, purpose = 'sales' }) {
  const old = one('SELECT * FROM outreach_items WHERE key=?', key); if (old) return { item: old, fresh: false };
  const c = getCopy(copyId), g = mayContact(deal, channel, campaign, c?.text ?? '', { actor, action: 'prepare', purpose });
  // Quiet hours only matter at the moment of sending.
  if (g.reasons.some((r) => !PASSING.has(r.code))) return { item: null, gate: g };
  const d = one('SELECT person_id FROM crm_deals WHERE id=?', deal), p = one('SELECT * FROM crm_points WHERE person_id=? AND kind=? ORDER BY id LIMIT 1', d.person_id, POINT[channel]), id = randomUUID();
  run("INSERT INTO outreach_items(id,key,person_id,deal_id,point_id,channel,campaign,copy_id,text,actor_kind,actor_id,state,send_at,purpose,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,'waiting',?,?,?,?)", id, key, d.person_id, deal, p.id, channel, campaign === null ? null : String(campaign), copyId, lock(c.text), actor.kind, actor.id ?? null, sendAt, purpose, now(), now());
  return { item: getItem(id), fresh: true, gate: g };
}
/** send({ to, text, id }) returns the supplier's own number for the message. */
export async function attempt(id, send) {
  if (!run("UPDATE outreach_items SET state='sending',tries=tries+1,updated=? WHERE id=? AND state='waiting' AND send_at<=?", now(), id, now()).changes) return getItem(id);
  const x = getItem(id), c = getCopy(x.copy_id), set = (state, why = null, ref = null) => run('UPDATE outreach_items SET state=?,why=?,supplier_ref=coalesce(?,supplier_ref),sent=CASE WHEN ?=\'sent\' THEN ? ELSE sent END,updated=? WHERE id=? AND state=\'sending\'', state, why, ref, state, now(), now(), id);
  const g = mayContact(x.deal_id, x.channel, x.campaign, c.text, { actor: { kind: x.actor_kind, id: x.actor_id }, item: id, action: 'send', purpose: x.purpose });
  if (!g.allowed) { set(g.reasons.every((r) => PASSING.has(r.code)) ? 'waiting' : 'blocked', reasonsOf(g)); return getItem(id); }
  const to = one('SELECT value FROM crm_points WHERE id=?', x.point_id)?.value;
  const said = { actor: 'job', action: 'delivery', person: x.person_id, deal: x.deal_id, item: id, channel: x.channel, campaign: x.campaign, rule: g.rule, licences: g.licences, copy: x.copy_id };
  try { const ref = await send({ to, text: c.text, id }); set('sent', null, ref == null ? null : String(ref)); record({ ...said, outcome: 'sent' }); } catch (e) {
    // `later` means that the supplier surely did not take it now, for example because it is too busy. It waits that many milliseconds.
    if (e.later) { set('waiting', String(e.message).slice(0, 300)); run('UPDATE outreach_items SET send_at=? WHERE id=?', new Date(Date.now() + e.later).toISOString(), id); return getItem(id); }
    // `refused` means that the supplier surely did not send it. Anything else is not tried again by itself, because it may have arrived.
    set(e.refused ? 'failed' : 'unknown', String(e.message).slice(0, 300)); record({ ...said, outcome: e.refused ? 'failed' : 'unknown' });
  }
  return getItem(id);
}
/** At a start: what was being sent when the server stopped may have arrived, so a person decides about it. */
export const afterRestart = () => run("UPDATE outreach_items SET state='unknown',why='The server stopped while this was being sent.',updated=? WHERE state='sending'", now()).changes;
/** An answer from a supplier. The same event counts once. */
export function supplierSays(id, event, status) {
  if (!getItem(id) || !run('INSERT INTO outreach_answers(event,item_id,status,created) VALUES(?,?,?,?) ON CONFLICT DO NOTHING', event, id, status, now()).changes) return false;
  run('UPDATE outreach_items SET supplier_status=?,updated=? WHERE id=?', status, now(), id); return true;
}
/** Cancels what still waits for a person or a deal, and says why in the log. */
export function cancelWaiting({ person = null, deal = null, onlyAi = false }, why, actor = 'job') {
  const list = all(`SELECT * FROM outreach_items WHERE state='waiting' AND (person_id=? OR deal_id=?) ${onlyAi ? "AND actor_kind='ai'" : ''}`, person, deal);
  for (const x of list) if (run("UPDATE outreach_items SET state='cancelled',why=?,updated=? WHERE id=? AND state='waiting'", why, now(), x.id).changes) record({ actor, action: 'cancel', outcome: 'cancelled', reasons: [{ code: 'cancelled', reason: why }], person: x.person_id, deal: x.deal_id, item: x.id, channel: x.channel, campaign: x.campaign, copy: x.copy_id });
  return list.length;
}
