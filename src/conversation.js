/**
 * A conversation in a messaging app: the opening questions, the choice between AI and a person, and the commands. The same for every app.
 * People choose first whether AI may read their messages, because those go to an outside AI company.
 */
import { one, all, run, now, lock, audit, db } from './db.js';
import { sign } from './security.js';
import { STATUS } from './defaults.js';
import { addMessage, history, ref } from './tickets.js';
import { aiReady, finish, heard, isIntake, respond, wantPerson } from './chat.js';

const get = (id) => one('SELECT * FROM tickets WHERE id=?', id);
const say = (id, body, author = 'bot') => addMessage(id, author, body, null, 1);
const asked = (id) => history(id).some((m) => m.author === 'customer' && !m.intake);
export const COMMANDS = { person: 'Talk to a person', ai: 'Use the AI assistant', end: 'End this chat', privacy: 'How your information is used', delete: 'Delete your chats' };
export const CHOICE = [['AI assistant', 'ai'], ['A person', 'person']];

const counts = new Map();
setInterval(() => { for (const [k, c] of counts) if (c.until < Date.now()) counts.delete(k); }, 6e5).unref();
/** At most 40 messages in ten minutes from one person. */
function tooMany(peer) {
  const c = counts.get(peer);
  if (!c || c.until < Date.now()) { counts.set(peer, { n: 1, until: Date.now() + 6e5 }); return 0; }
  c.n += 1; return c.n > 40 ? c.n - 40 : 0;
}
function begin(app, peer, { address, name }) {
  const last = one('SELECT * FROM tickets WHERE channel=? AND peer=? ORDER BY id DESC LIMIT 1', app.channel, peer), known = !!last && !last.stage && (last.ai_ok !== null || !aiReady());
  const id = Number(run("INSERT INTO tickets(subject,category,channel,status,email,name,created,updated,handler,stage,peer,peer_box,ai_ok) VALUES(?,'support',?,'open',?,?,?,?,'ai',?,?,?,?)",
    lock(`${app.name} chat`), app.channel, lock(last?.email || ''), lock(String(name || '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Visitor'), now(), now(), known ? null : aiReady() ? 'choice' : 'email', peer, lock(address), last?.ai_ok ?? null).lastInsertRowid);
  return [id, known];
}
const askEmail = (id) => { run("UPDATE tickets SET stage='email',asked=0 WHERE id=?", id); say(id, 'What is your email address? We use it only if we cannot reach you here. Type "skip" to go on without one.'); };
function hello(app, id) {
  const t = get(id), name = t.name === 'Visitor' ? '' : `, ${t.name.split(' ')[0]}`;
  say(id, `Hello${name}. This is Whitmore Digital Capital, and I am an automated assistant.\n\n${STATUS}\n\nWe will never ask for a password, a code, a recovery phrase or crypto here.`);
  if (t.stage === 'choice') say(id, `Who would you like to chat with? If you choose the AI assistant, an outside AI company receives your messages to write the answers. You can type ${app.command('person')} at any time to stop that. [Privacy notice](/privacy)`);
  else askEmail(id);
}
/** After the opening questions. */
function settled(app, id, reply) {
  const t = get(id);
  if (t.stage) return;
  if (!asked(id)) { say(id, 'What would you like to ask?'); return; }
  if (t.ai_ok === 1 && aiReady() && t.handler !== 'person') app.typing(t, reply);
  respond(id).catch((e) => console.error(`${app.name}:`, e.message));
}
function choose(app, t, ok, reply) {
  run('UPDATE tickets SET ai_ok=? WHERE id=?', ok ? 1 : 0, t.id);
  if (t.stage === 'choice') { if (!t.email) return askEmail(t.id); finish(t.id); return settled(app, t.id, reply); }
  if (t.stage) return undefined;
  if (!ok) { if (t.handler !== 'person' && !t.wants) wantPerson(t.id); else say(t.id, 'AI will not answer you in this chat. A person will.'); return undefined; }
  if (t.handler === 'person') { say(t.id, 'A person from our team is answering you now. The AI assistant can continue after that.'); return undefined; }
  if (!aiReady()) { say(t.id, 'The AI assistant is not available just now. A person will answer.'); return undefined; }
  run('UPDATE tickets SET wants=0 WHERE id=?', t.id); say(t.id, 'The AI assistant will answer you.');
  return history(t.id).filter((m) => !m.intake && m.author !== 'event').at(-1)?.author === 'customer' ? settled(app, t.id, reply) : undefined;
}
function erase(app, peer) {
  const list = all("SELECT id FROM tickets WHERE channel=? AND peer=? AND category<>'complaint'", app.channel, peer);
  db.exec('BEGIN IMMEDIATE');
  try { for (const { id } of list) { run('DELETE FROM messages WHERE ticket_id=?', id); run('DELETE FROM tickets WHERE id=?', id); } db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
  if (list.length) audit(null, `Deleted ${app.name} chats`, `At the customer's request: ${list.map((t) => ref(t.id)).join(', ')}`);
}
/**
 * One message from a person. who: { key, address, name }. key finds them again and address is where replies go.
 * It holds text, a command (also from a button), or kind, the words for something other than text. reply is the app's number for this message.
 * app: { channel, name, command(word), typing(ticket, reply), tell(address, text, buttons) }.
 */
export function incoming(app, who, { text = '', command = '', kind = '', reply = null }) {
  const peer = sign(`${app.channel}:${who.key}`), over = tooMany(peer), tell = (s, buttons) => app.tell(who.address, s, buttons), c = app.command;
  if (over) { if (over === 1) tell('You have sent many messages in a short time. Please wait ten minutes and write again.'); return; }
  if (command === 'privacy') { tell(`Your messages and your name in ${app.name} are kept as a support ticket, stored encrypted, so that our team can answer. AI reads them only if you choose the AI assistant. An outside AI company then receives your messages to write the answer.\n\nType ${c('person')} to stop AI, or ${c('delete')} to delete your chats with us.\n\n[Privacy notice](/privacy)`); return; }
  if (command === 'delete') { tell(`This deletes your chats with us on our side, and it cannot be undone. Complaints are kept, because we may have to show how we handled them. To remove the chat from your phone as well, delete it in ${app.name}.`, [['Delete my chats', 'erase']]); return; }
  if (command === 'erase') { erase(app, peer); tell('Your chats have been deleted. You can write again at any time.'); return; }
  let t = one("SELECT * FROM tickets WHERE channel=? AND peer=? AND status<>'closed' ORDER BY id DESC LIMIT 1", app.channel, peer);
  if (command === 'end') { if (t) { addMessage(t.id, 'event', 'You ended this chat. Write again at any time to start a new one.'); run("UPDATE tickets SET status='closed',wants=0 WHERE id=?", t.id); } else tell('You have no open chat.'); return; }
  if (!text && !command && !kind) return;
  const fresh = !t; let known = false;
  if (!t) { let id; [id, known] = begin(app, peer, who); t = get(id); } else if (t.peer_box !== who.address) run('UPDATE tickets SET peer_box=? WHERE id=?', lock(who.address), t.id);
  // WhatsApp counts 24 hours from the last thing a person sent, whatever it was.
  run('UPDATE tickets SET heard=? WHERE id=?', now(), t.id);
  if (command) {
    if (fresh && known) finish(t.id); else if (fresh) hello(app, t.id);
    if (command === 'ai' || command === 'person') { if (!fresh || known || aiReady()) choose(app, get(t.id), command === 'ai', reply); } else if (!fresh) say(t.id, `Your ticket number is **${ref(t.id)}**. Write your question here.\n\n${Object.entries(COMMANDS).map(([k, v]) => `- ${c(k)}: ${v}`).join('\n')}`); else if (known) settled(app, t.id, reply);
    return;
  }
  addMessage(t.id, 'customer', `${kind ? `[Sent ${kind}. It can only be seen in ${app.name} and was not saved here.]${text ? '\n' : ''}` : ''}${text.slice(0, 4000)}`, null, !fresh && t.stage === 'email' && (!text || isIntake(t, text)) ? 1 : 0);
  if (kind) say(t.id, 'I can only read text here, so our team will not see what you sent. Please describe it in words, and never send identity documents or account details here.');
  if (fresh && !known) { hello(app, t.id); return; }
  if (fresh) finish(t.id); else if (t.stage === 'choice') { say(t.id, 'Please press one of the buttons first, so I know who should answer you.'); return; } else if (text) heard(t, text);
  if (text) settled(app, t.id, reply);
}
