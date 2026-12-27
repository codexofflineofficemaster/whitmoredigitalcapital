/**
 * Where a live conversation takes place. A messaging app plugs in with plug(); its messages then join the same tickets, team app and AI.
 * outside: replies leave through another company's service. What people write there is stored encrypted.
 */
import { all, one, run, now, lock, setting } from './db.js';

export const CHANNELS = { chat: { name: 'Website chat' }, telegram: { name: 'Telegram', outside: true }, whatsapp: { name: 'WhatsApp', outside: true }, sms: { name: 'Text message', outside: true }, call: { name: 'Phone call', outside: true } };
export const LIVE = `(${Object.keys(CHANNELS).map((k) => `'${k}'`).join(',')})`;
export const outside = (channel) => !!CHANNELS[channel]?.outside;
export const channelName = (channel) => CHANNELS[channel]?.name || channel;

/** Some apps ask the customer before AI may answer. The others say at the start that AI answers. It is set under Messaging apps. */
export const asks = (channel) => outside(channel) && setting(`${channel}_ask`) === '1';
/** ai_ok: 1 told or agreed, 0 chose a person when asked, 2 asked for a person where we do not ask first, empty not told yet. Returns why AI may not read this chat, or ''. */
export const aiBarred = (t) => (!outside(t.channel) || t.ai_ok === 1 ? '' : t.ai_ok === 0 ? 'This customer was asked and chose a person instead of AI. They can type "AI" in the chat to change that.' : asks(t.channel) ? `This customer has not agreed to AI yet. ${channelName(t.channel)} is set to ask first, under Messaging apps.` : '');

const plugs = {}, state = {};
/**
 * send(ticket, message) returns the app's own message number, if it has one. It throws with `retry` (milliseconds) when trying again later makes sense.
 * blocked(ticket) says in words why nothing can be sent now, or returns ''.
 */
export const plug = (channel, { send, blocked }) => { plugs[channel] = { send, blocked }; state[channel] = { busy: false, again: false, timer: null }; };
export const blocked = (t) => (outside(t.channel) ? plugs[t.channel] ? plugs[t.channel].blocked(t) : `${channelName(t.channel)} is not connected, so this cannot be sent.` : '');

/** The team sees that a message did not arrive, and why. */
export function failed(m, why) {
  if (!one('SELECT 1 FROM messages WHERE id=?', m.id)) return; // Deleted while we were sending.
  run('UPDATE messages SET sent=-1 WHERE id=?', m.id);
  if (['agent', 'ai'].includes(m.author)) run("INSERT INTO messages(ticket_id,author,body,created) VALUES(?,'note',?,?)", m.ticket_id, lock(`Not delivered. ${why}`), now());
}
/** Messages with sent=0 wait here, in order for each person. 1 is sent, -1 could not be. Each app has its own queue, so one that is down does not hold up the others. */
export async function deliver(channel) {
  const s = state[channel]; if (!s) return;
  if (s.busy) { s.again = true; return; }
  s.busy = true; clearTimeout(s.timer);
  let next = 0;
  try {
    do {
      s.again = false; next = 0;
      const held = new Set();
      for (const m of all('SELECT m.* FROM messages m JOIN tickets t ON t.id=m.ticket_id WHERE m.sent=0 AND t.channel=? ORDER BY m.id', channel)) {
        if (held.has(m.ticket_id)) continue;
        const t = one('SELECT * FROM tickets WHERE id=?', m.ticket_id);
        if (!t || !one('SELECT 1 FROM messages WHERE id=? AND sent=0', m.id)) continue; // Deleted while we were sending.
        try {
          const why = blocked(t); if (why) throw new Error(why);
          run('UPDATE messages SET sent=1,ext=? WHERE id=?', await plugs[channel].send(t, m) ?? null, m.id);
        } catch (e) {
          if (e.retry && Date.now() - Date.parse(m.created) < 864e5) { held.add(m.ticket_id); next = Math.max(next, e.retry); } else failed(m, e.message);
        }
      }
    } while (s.again);
  } finally { s.busy = false; }
  if (next) { s.timer = setTimeout(() => go(channel), next); s.timer.unref(); }
}
const go = (channel) => deliver(channel).catch((e) => console.error('Delivery:', e.message));
export const soon = (channel) => setImmediate(() => go(channel));
/** After a restart, whatever was still waiting is sent. */
export const resume = () => Object.keys(plugs).forEach(go);

/** Our Markdown, line by line, in the marks an app understands. */
export const marks = (text, { line, head }) => String(text).split('\n').map((l) => { const t = l.match(/^#{1,4} (.+)/); return t ? head(t[1].replace(/\*\*/g, '')) : line(l.replace(/^- /, '• ')); }).join('\n');
/** Splits a long message, between lines where it can. */
export function pieces(text, max = 3500) {
  const out = [''];
  for (const l of String(text).split('\n')) for (const part of l.match(new RegExp(`[^]{1,${max}}`, 'g')) || ['']) { if (out.at(-1) && out.at(-1).length + part.length + 1 > max) out.push(part); else out[out.length - 1] += (out.at(-1) ? '\n' : '') + part; }
  return out;
}
/** Who wrote it. Every message comes from the same account, so people must be able to tell AI from a person. */
export const writer = (m) => (m.author === 'agent' ? `${one('SELECT name FROM admins WHERE id=?', m.admin_id)?.name.split(' ')[0] || 'A person'}, Whitmore team` : m.author === 'ai' ? 'AI assistant' : '');
