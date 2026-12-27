/**
 * Live chat on the website. Every chat is a support ticket with a number.
 * The assistant asks for a name and an email in the conversation, then answers. A person can take over at any time.
 */
import { Router } from 'express';
import { all, one, run, now, setting, lock, NEXT_TICKET } from './db.js';
import { md } from './html.js';
import { token, sha } from './security.js';
import { setCookie, readCookie, limit } from './auth.js';
import { addMessage, answer, history, ref, tellTeam, working } from './tickets.js';
import { is, mark, clear } from './live.js';
import { alertTeam } from './push.js';
import { search } from './pages.js';
import { LIVE, channelName, outside } from './channels.js';
import { gaveEmail } from './people.js';
import { isHuman } from './human.js';
import { nowText, state } from './hours.js';
import { tell } from './signals.js';

export const chat = Router();
const get = (id) => one('SELECT * FROM tickets WHERE id=?', id);
const say = (id, author, body, intake = 0) => addMessage(id, author, body, null, intake);
export const aiReady = () => setting(`${setting('job_chat_provider')}_on`) === '1' && !!setting(`${setting('job_chat_provider')}_key`);

const NAME = { name: 'Before I answer, what is your name?', email: 'And your email address? We use it only to send you our answer if you leave this page.' };
const looksLikeName = (s) => s.length <= 60 && !/[?@\d/:]/.test(s) && s.split(/\s+/).length <= 5 && !/^(no|nope|why|hi|hello|hey|yes|ok|okay|skip|help|person|human)[.!]*$/i.test(s);
const cleanName = (s) => s.replace(/^(hi|hello|hey)[,!. ]+/i, '').replace(/^(my name is|my name's|i am|i'm|im|it is|it's|its|this is|call me)\s+/i, '').replace(/[.!,]+$/, '').trim();
const findEmail = (s) => s.match(/[^\s@<>()[\],;:"]+@[^\s@<>()[\],;:"]+\.[a-z]{2,}/i)?.[0].toLowerCase().replace(/\.$/, '').slice(0, 200);
const first = (t) => t.name.split(' ')[0];

/** Asked for by the visitor, or decided by the assistant. It stays with the assistant's name until someone takes over. */
export function wantPerson(id, words) {
  const t = get(id);
  if (t.wants || t.handler === 'person') return;
  run('UPDATE tickets SET wants=1 WHERE id=?', id);
  const away = state()?.open === false;
  say(id, 'event', words || `${away ? `${nowText()} A person will answer then.` : 'A person will join here as soon as they can.'}${outside(t.channel) ? '' : t.email ? ' If you leave, we will reply by email.' : ''}`);
  alertTeam({ title: `${ref(id)} needs a person`, body: `Someone is waiting. ${channelName(t.channel)}.`, url: `/admin/chat#${id}`, tag: `chat-${id}` });
}
/** When no AI is connected, point to the closest pages on this website and call a person. */
function helpWithoutAi(id) {
  const q = history(id).filter((m) => m.author === 'customer' && !m.intake).at(-1)?.body || '', found = search(q.slice(0, 200), true).slice(0, 3);
  if (found.length && !get(id).wants) say(id, 'bot', `These pages may help:\n\n${found.map((r) => `- [${r.title.replace(/[[\]]/g, '')}](${r.path})`).join('\n')}`);
  wantPerson(id);
}
export async function respond(id) {
  const t = get(id);
  if (t.stage || t.handler === 'person' || t.status === 'closed') return;
  if (!aiReady()) return helpWithoutAi(id);
  const r = await answer(id);
  if (r === 'refused') wantPerson(id);
  if (r === 'draft' && get(id).handler !== 'person') wantPerson(id);
  if (r === 'error') wantPerson(id, `I cannot answer just now, so I have asked a person to help.${t.email && !outside(t.channel) ? ' If you leave, we will reply by email.' : ''}`);
}
/** One step of the opening questions. Returns true while there is still something to ask. */
function intake(t, text) {
  const email = findEmail(text), rest = cleanName(text.replace(email || '\0', '').replace(/[,;]+\s*$/, '').replace(/\b(and )?(my )?e-?mail( address)?( is)?:?\s*$/i, '').trim());
  if (email && !t.email) { run('UPDATE tickets SET email=? WHERE id=?', outside(t.channel) ? lock(email) : email, t.id); gaveEmail(t.id, email); }
  if (t.stage === 'name') {
    if (rest && looksLikeName(rest)) run('UPDATE tickets SET name=? WHERE id=?', rest.slice(0, 80), t.id);
    else if (!email && t.asked < 1) { run('UPDATE tickets SET asked=asked+1 WHERE id=?', t.id); say(t.id, 'bot', 'I will answer that in a moment. What name should I use for you?', 1); return true; }
  } else if (!email && t.asked < 1 && !/^(no|skip|no thanks)\b/i.test(text)) { run('UPDATE tickets SET asked=asked+1 WHERE id=?', t.id); say(t.id, 'bot', 'That does not look like an email address. Please check it, or type "skip" to go on without one.', 1); return true; }
  const n = get(t.id);
  if (!n.email && t.stage === 'name') { run("UPDATE tickets SET stage='email',asked=0 WHERE id=?", t.id); say(t.id, 'bot', `${n.name === 'Visitor' ? 'No problem.' : `Nice to meet you, ${first(n)}.`} ${NAME.email}`, 1); return true; }
  return finish(t.id);
}
export function finish(id) {
  run('UPDATE tickets SET stage=NULL WHERE id=?', id);
  const t = get(id);
  say(id, 'bot', `Thank you${t.name === 'Visitor' ? '' : `, ${first(t)}`}. Your ticket number is **${ref(id)}**.`, 1);
  tellTeam(id, t.category, t.channel); tell('message', id);
  if (aiReady()) alertTeam({ title: `New chat ${ref(id)}`, body: `${channelName(t.channel)}. Open it to watch or take over.`, url: `/admin/chat#${id}`, tag: `chat-${id}` });
  return false;
}

/** Names and addresses given to the opening questions are kept out of what the AI reads. */
export const isIntake = (t, text) => !!t.stage && (!!findEmail(text) || (!text.includes('?') && text.split(/\s+/).length <= 6));
/** What a new customer message sets off, apart from the AI's answer. */
export function heard(t, text) {
  const url = `/admin/chat#${t.id}`, tag = `chat-${t.id}`;
  if (t.stage) intake(t, text);
  else if (t.handler === 'person' && !is('staff', t.id)) alertTeam({ title: `New message in ${ref(t.id)}`, body: 'The customer has replied.', url, tag }, t.assigned);
  else if (/\b(human|real person|speak to (a |some)|talk to (a |some)|a person|an agent)\b/i.test(text) && !t.wants) wantPerson(t.id);
  else if (t.wants && outside(t.channel)) alertTeam({ title: `New message in ${ref(t.id)}`, body: 'The customer is still waiting for a person.', url, tag });
}

/** The visitor's cookie is the only way back into their conversation. */
const mine = (req) => { const t = readCookie(req, 'chat'); return t && one("SELECT * FROM tickets WHERE token=? AND channel='chat'", sha(t)); };
const FROM = { customer: 'you', ai: 'ai', agent: 'team', bot: 'bot', event: 'event' };
export function view(t) {
  const who = t.handler === 'person' && t.assigned ? one('SELECT name FROM admins WHERE id=?', t.assigned)?.name.split(' ')[0] : null;
  return { ref: ref(t.id), closed: t.status === 'closed', stage: t.stage || '', person: who, waiting: !!t.wants && t.handler !== 'person', ai: aiReady(), typing: working.has(t.id) ? 'ai' : is('staffTyping', t.id) ? 'team' : '',
    messages: history(t.id).map((m) => ({ id: m.id, from: FROM[m.author], at: m.created, name: m.author === 'agent' ? (one('SELECT name FROM admins WHERE id=?', m.admin_id)?.name.split(' ')[0] || 'Whitmore') : '', ...(m.author === 'customer' ? { text: m.body } : { html: md(m.body).toString() }) })) };
}
chat.get('/chat', (req, res) => {
  const t = mine(req);
  if (!t) return res.json({ messages: [], ai: aiReady() });
  if (req.query.on === '1') mark('visitor', t.id);
  if (req.query.typing === '1') mark('visitorTyping', t.id);
  res.json(view(t));
});
const opening = limit('chat-new', 12, 60);
chat.post('/chat', limit('chat', 60, 10), (req, res, next) => (mine(req) && mine(req).status !== 'closed' ? next() : opening(req, res, next)), async (req, res) => {
  const b = req.body, text = String(b.message || '').trim().slice(0, 4000);
  let t = mine(req);
  if (b.do === 'end') { if (t && t.status !== 'closed') { say(t.id, 'event', 'You ended this chat.'); run("UPDATE tickets SET status='closed' WHERE id=?", t.id); } return res.json(t ? view(get(t.id)) : { messages: [] }); }
  if (b.do === 'person' && t && t.status !== 'closed' && !t.stage) { wantPerson(t.id); return res.json(view(get(t.id))); }
  if (!text) return res.status(400).json({ error: 'Write a message first.' });
  if (!t || t.status === 'closed') {
    if (!(await isHuman(req))) return res.status(400).json({ error: 'We could not confirm that you are a person. Please try again.' });
    const k = token(), c = req.customer;
    setCookie(res, 'chat', k, 7 * 864e5);
    const id = Number(run(`INSERT INTO tickets(id,subject,category,channel,status,customer_id,email,name,token,created,updated,handler,stage) VALUES(${NEXT_TICKET},?,'support','chat','open',?,?,?,?,?,?,'ai',?)`, text.slice(0, 80), c?.id ?? null, c?.email || '', c?.name || 'Visitor', sha(k), now(), now(), c ? null : 'name').lastInsertRowid);
    mark('visitor', id);
    say(id, 'customer', text);
    // Some people give their address in the first message.
    if (!c && findEmail(text)) run('UPDATE tickets SET email=? WHERE id=?', findEmail(text), id);
    if (c) finish(id); else say(id, 'bot', `Hello, and thank you for writing. ${aiReady() ? 'I am the Whitmore AI assistant.' : 'I am the Whitmore automated assistant.'} ${NAME.name}`, 1);
    t = get(id);
  } else {
    clear('visitorTyping', t.id);
    say(t.id, 'customer', text, isIntake(t, text) ? 1 : 0);
    heard(t, text);
  }
  respond(t.id).catch((e) => console.error('Chat:', e.message));
  res.json(view(get(t.id)));
});
/** Chats that went quiet two days ago are closed. A new message by email opens the ticket again. */
export function closeQuiet() {
  for (const t of all(`SELECT id FROM tickets WHERE channel IN ${LIVE} AND status<>'closed' AND wants=0 AND handler='ai' AND updated<?`, new Date(Date.now() - 2 * 864e5).toISOString())) run("UPDATE tickets SET status='closed' WHERE id=?", t.id);
}
