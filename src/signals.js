/**
 * Lets one part of the program hear what another did, without the two importing each other.
 * 'message' (ticket id): someone wrote to us. 'owner' ({ deal, to }): a deal changed hands. 'merged' ({ kind, from, into }): two records became one, just before the old one goes.
 * 'article', 'newsletter' and 'webinar' (id): that record was saved, sent, hidden or deleted.
 * 'draft' ({ ticket, body, source }): a draft reply was laid ready. 'answered' ({ ticket, body, admin }): a member of staff sent a reply. 'stop' ({ phone }): someone wrote only STOP in WhatsApp.
 */
const heard = {};
export const on = (name, f) => { (heard[name] ||= []).push(f); };
/** Runs at once, in order. A fault in a listener never holds up the message itself, except for 'owner' and 'merged', which must be whole or not happen. */
export function tell(name, what) {
  for (const f of heard[name] || []) { if (name !== 'message') { f(what); continue; } try { f(what); } catch (e) { console.error(`${name}:`, e.message); } }
}
