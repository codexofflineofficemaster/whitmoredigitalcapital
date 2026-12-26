/**
 * A conversation in a messaging app: the opening questions, the choice between AI and a person, and the commands. The same for every app.
 * People are told before AI answers, because their messages go to an outside AI company. An app can also be set to ask them first.
 */
import { one, all, run, now, lock, NEXT_TICKET } from './db.js';
import { sign } from './security.js';
import { openStatus } from './opening.js';
import { addMessage, deleteTickets, history, ref } from './tickets.js';
import { forgetPerson } from './people.js';
import { asks } from './channels.js';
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
  const last = one('SELECT * FROM tickets WHERE channel=? AND peer=? ORDER BY id DESC LIMIT 1', app.channel, peer), ask = asks(app.channel), known = !!last && !last.stage && (!aiReady() || (ask ? last.ai_ok !== null : last.ai_ok > 0));
  const id = Number(run(`INSERT INTO tickets(id,subject,category,channel,status,email,name,created,updated,handler,stage,peer,peer_box,ai_ok) VALUES(${NEXT_TICKET},?,'support',?,'open',?,?,?,?,'ai',?,?,?,?)`,
    lock(`${app.name} chat`), app.channel, lock(last?.email || ''), lock(String(name || '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Visitor'), now(), now(), known ? null : ask && aiReady() ? 'choice' : 'email', peer, lock(address), ask ? last?.ai_ok ?? null : known && last.ai_ok ? 1 : null).lastInsertRowid);
  return [id, known];
}
const askEmail = (id) => { run("UPDATE tickets SET stage='email',asked=0 WHERE id=?", id); say(id, 'What is your email address? We use it only if we cannot reach you here. Type "skip" to go on without one.'); };
/** Says once in a chat that AI answers and how to reach a person. */
export function tellAi(id) {
  const t = get(id);
  if (!(t.channel in SAY) || t.ai_ok === 1 || !aiReady() || asks(t.channel)) return;
  run('UPDATE tickets SET ai_ok=1 WHERE id=?', id);
  say(id, `Our AI assistant answers here. An outside AI company receives your messages to write the answers. Type ${SAY[t.channel]} at any time for a person from our team. [Privacy notice](/privacy)`);
}
const SAY = { telegram: '/person', whatsapp: '"person"' };
function hello(app, id, reply) {
  const t = get(id), name = t.name === 'Visitor' ? '' : `, ${t.name.split(' ')[0]}`;
  say(id, `Hello${name}. This is Whitmore Digital Capital, and I am an automated assistant.\n\n${openStatus()}\n\nWe will never ask for a password, a code, a recovery phrase or crypto here.`);
  if (t.stage === 'choice') say(id, `Who would you like to chat with? If you choose the AI assistant, an outside AI company receives your messages to write the answers. You can type ${app.command('person')} at any time to stop that. [Privacy notice](/privacy)`);
  else { tellAi(id); next(app, id, reply); }
}
/** Asks for an email address, unless we have it from an earlier chat. */
function next(app, id, reply) { if (!get(id).email) return askEmail(id); finish(id); return settled(app, id, reply); }
/** After the opening questions. */
function settled(app, id, reply) {
  const t = get(id);
  if (t.stage) return;
  if (!asked(id)) { say(id, 'What would you like to ask?'); return; }
  if (t.ai_ok === 2) { wantPerson(id); return; } // They asked for a person, so AI waits until the team or the customer calls it back.
  if (t.ai_ok === null && t.handler !== 'person') tellAi(id);
  if (get(id).ai_ok === 1 && aiReady() && t.handler !== 'person') app.typing(t, reply);
  respond(id).catch((e) => console.error(`${app.name}:`, e.message));
}
function choose(app, t, ok, reply) {
  run('UPDATE tickets SET ai_ok=? WHERE id=?', ok ? 1 : asks(t.channel) ? 0 : 2, t.id);
  if (t.stage === 'choice') return next(app, t.id, reply);
  if (t.stage) return undefined;
  if (!ok) { if (t.handler !== 'person' && !t.wants) wantPerson(t.id); else say(t.id, 'AI will not answer you for now. A person will.'); return undefined; }
  if (t.handler === 'person') { say(t.id, 'A person from our team is answering you now. The AI assistant can continue after that.'); return undefined; }
  if (!aiReady()) { say(t.id, 'The AI assistant is not available just now. A person will answer.'); return undefined; }
  run('UPDATE tickets SET wants=0 WHERE id=?', t.id); say(t.id, 'The AI assistant will answer you.');
  return history(t.id).filter((m) => !m.intake && m.author !== 'event').at(-1)?.author === 'customer' ? settled(app, t.id, reply) : undefined;
}
function erase(app, peer) {
  deleteTickets(all("SELECT * FROM tickets WHERE channel=? AND peer=? AND category<>'complaint'", app.channel, peer), null, `At the customer's request, in ${app.name}: `);
  forgetPerson({ customer: null, mail: null, peer, ticket: null });
}
/**
 * One message from a person. who: { key, address, name }. key finds them again and address is where replies go.
 * It holds text, a command (also from a button), or kind, the words for something other than text. reply is the app's number for this message.
 * app: { channel, name, command(word), typing(ticket, reply), tell(address, text, buttons) }.
 */
export function incoming(app, who, { text = '', command = '', kind = '', reply = null }) {
  const peer = sign(`${app.channel}:${who.key}`), over = tooMany(peer), tell = (s, buttons) => app.tell(who.address, s, buttons), c = app.command;
  if (over) { if (over === 1) tell('You have sent many messages in a short time. Please wait ten minutes and write again.'); return; }
  if (command === 'privacy') { tell(`Your messages and your name in ${app.name} are kept as a support ticket, stored encrypted, so that our team can answer. ${asks(app.channel) ? 'AI reads them only if you choose the AI assistant.' : 'Our AI assistant may read and answer them.'} An outside AI company then receives your messages to write the answer.\n\nType ${c('person')} to stop AI, or ${c('delete')} to delete your chats with us.\n\n[Privacy notice](/privacy)`); return; }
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
    if (fresh && known) finish(t.id); else if (fresh) hello(app, t.id, reply);
    if (command === 'ai' || command === 'person') { if (!fresh || known || aiReady()) choose(app, get(t.id), command === 'ai', reply); } else if (!fresh) say(t.id, `Your ticket number is **${ref(t.id)}**. Write your question here.\n\n${Object.entries(COMMANDS).map(([k, v]) => `- ${c(k)}: ${v}`).join('\n')}`); else if (known) settled(app, t.id, reply);
    return;
  }
  addMessage(t.id, 'customer', `${kind ? `[Sent ${kind}. It can only be seen in ${app.name} and was not saved here.]${text ? '\n' : ''}` : ''}${text.slice(0, 4000)}`, null, !fresh && t.stage === 'email' && (!text || isIntake(t, text)) ? 1 : 0);
  if (kind) say(t.id, 'I can only read text here, so our team will not see what you sent. Please describe it in words, and never send identity documents or account details here.');
  if (fresh && !known) { hello(app, t.id, reply); return; }
  if (t.stage === 'choice' && !asks(app.channel)) { tellAi(t.id); next(app, t.id, reply); return; } // Asked before the setting was changed.
  if (fresh) finish(t.id); else if (t.stage === 'choice') { say(t.id, 'Please press one of the buttons first, so I know who should answer you.'); return; } else if (text) heard(t, text);
  if (text) settled(app, t.id, reply);
}
