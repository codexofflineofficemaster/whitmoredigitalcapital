/**
 * WhatsApp, through Meta's official Cloud API. Meta sends new messages to /hooks/whatsapp, signed with the app secret.
 * Meta allows free replies only within 24 hours of the person's last message. This never writes to anyone first.
 */
import crypto from 'node:crypto';
import express, { Router } from 'express';
import { one, run, now, setting, setSetting } from './db.js';
import { unmark } from '../public/format.js';
import { sha, token as random } from './security.js';
import { SITE_URL } from './env.js';
import { report } from './health.js';
import { plug, failed, marks, pieces, writer } from './channels.js';
import { incoming, CHOICE } from './conversation.js';

const GRAPH = 'https://graph.facebook.com/v26.0';
const DAY = 864e5;
export const ready = () => !!setting('whatsapp_token') && !!setting('whatsapp_phone');
export const hookUrl = `${SITE_URL}/hooks/whatsapp`;
/** The word Meta must repeat to prove that it was you who gave it this address. */
export const verifyToken = () => { if (!setting('whatsapp_verify')) setSetting('whatsapp_verify', random(24)); return setting('whatsapp_verify'); };

/** Problems with the whole account. They show in admin until a message goes through again. */
const ACCOUNT = {
  0: 'The access token no longer works. Make a new one.', 10: 'The access token is missing a permission.', 190: 'The access token no longer works. Make a new one.', 200: 'The access token is missing a permission.',
  368: 'Meta has blocked or limited this account for breaking its rules.', 131005: 'The access token is missing a permission.', 131031: 'Meta has locked or limited this account.', 131042: 'Meta has a problem with the payment method on the account.', 133010: 'The phone number is not registered yet. Enter a six-digit PIN and connect again.',
};
const PERSON = { 131026: 'This person cannot receive the message on WhatsApp.', 131047: 'More than 24 hours have passed since the customer last wrote, so WhatsApp does not allow a reply.', 130497: 'WhatsApp does not allow this account to write to people in that country.' };
const LATER = new Set([1, 2, 4, 80007, 130429, 131000, 131016, 131056, 131057]);
const words = (code, fallback) => ACCOUNT[code] || PERSON[code] || `WhatsApp: ${fallback || code}`;
async function api(path, { body, method = body ? 'POST' : 'GET', token = setting('whatsapp_token') } = {}) {
  let r;
  try { r = await fetch(`${GRAPH}/${path}`, { method, signal: AbortSignal.timeout(15000), headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) }); } catch { throw Object.assign(new Error('WhatsApp could not be reached.'), { retry: 15e3 }); }
  const d = await r.json().catch(() => ({}));
  if (r.ok && !d.error) return d;
  const code = d.error?.code ?? r.status, text = words(code, d.error?.error_data?.details || d.error?.message);
  throw Object.assign(new Error(text), { code, account: code in ACCOUNT, retry: LATER.has(code) || r.status >= 500 ? 30e3 : 0 });
}
const link = (u) => (u.startsWith('/') ? SITE_URL + u : u);
// WhatsApp shows bold, italic and strike only.
const inline = (s) => unmark(s.replace(/\{i\}(.+?)\{\/i\}/g, '_$1_').replace(/\{s\}(.+?)\{\/s\}/g, '~$1~')).replace(/\*\*(.+?)\*\*/g, '*$1*').replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]*)\)/g, (_m, t, u) => `${t}: ${link(u)}`);
export const wa = (text) => marks(text, { line: inline, head: (s) => `*${s}*` });
/** address is JSON: { to } with a phone number, or { recipient } with the ID WhatsApp gives for people who hide their number. */
async function post(address, text, buttons) {
  const d = await api(`${setting('whatsapp_phone')}/messages`, { body: { messaging_product: 'whatsapp', recipient_type: 'individual', ...JSON.parse(address), ...(buttons
    ? { type: 'interactive', interactive: { type: 'button', body: { text: text.slice(0, 1024) }, action: { buttons: buttons.map(([title, id]) => ({ type: 'reply', reply: { id, title } })) } } }
    : { type: 'text', text: { body: text, preview_url: false } }) } });
  return d.messages?.[0]?.id;
}
/** Writes first, with a template that Meta approved. values fill {{1}}, {{2}} and so on. Whether we may is decided in outreach-gate.js. */
export async function sendApproved(to, name, language, values) {
  if (!ready()) throw Object.assign(new Error('WhatsApp is not connected.'), { refused: true });
  try { return (await api(`${setting('whatsapp_phone')}/messages`, { body: { messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'template', template: { name, language: { code: language }, ...(values.length ? { components: [{ type: 'body', parameters: values.map((text) => ({ type: 'text', text })) }] } : {}) } } })).messages?.[0]?.id; } catch (e) {
    // With a code, Meta answered and sent nothing. Without one, the message may have left.
    if (e.code) { if (e.retry) e.later = 60e3; else e.refused = true; } if (e.account) report('whatsapp', e); throw e;
  }
}
/** Later parts hear what happened to a message, and that someone wrote only STOP. */
const listeners = { status: [], stop: [] };
export const onStatus = (f) => { listeners.status.push(f); };
export const onStop = (f) => { listeners.stop.push(f); };
plug('whatsapp', {
  blocked: (t) => (!ready() ? 'WhatsApp is not connected, so this cannot be sent.' : Date.now() - Date.parse(t.heard || t.created) > DAY ? `WhatsApp only allows replies within 24 hours of the customer's last message.${t.email ? ' Write to them by email instead, under Tickets, Write to someone.' : ' Wait until they write again.'}` : ''),
  async send(t, m) {
    const who = writer(m), list = pieces(m.body); let id;
    try { for (const [i, p] of list.entries()) id = await post(t.peer_box, `${who && !i ? `*${who}*\n` : ''}${m.author === 'event' ? `_${wa(p)}_` : wa(p)}`, t.stage === 'choice' && m.author === 'bot' && i === list.length - 1 ? CHOICE : null); } catch (e) { if (e.account || e.retry) report('whatsapp', e); throw e; }
    report('whatsapp');
    return id;
  },
});
const app = {
  channel: 'whatsapp', name: 'WhatsApp', command: (w) => `"${w}"`,
  typing: (_t, id) => id && api(`${setting('whatsapp_phone')}/messages`, { body: { messaging_product: 'whatsapp', status: 'read', message_id: id, typing_indicator: { type: 'text' } } }).catch(() => {}),
  tell: (address, text, buttons) => post(address, wa(text), buttons).catch((e) => console.error(e.message)),
};
const KINDS = { image: 'a photo', document: 'a file', audio: 'a voice message', video: 'a video', sticker: 'a sticker', location: 'a location', contacts: 'a contact' };
/** Words that work as commands when they are the whole message. */
const WORD = { person: 'person', human: 'person', agent: 'person', ai: 'ai', end: 'end', stop: 'end', privacy: 'privacy', delete: 'delete', help: 'help', start: 'help' };
function message(m, contacts) {
  // Meta repeats a message until it gets an answer. Each one counts once.
  if (!m.id || !run('INSERT OR IGNORE INTO seen(id,at) VALUES(?,?)', sha(m.id), now()).changes) return;
  const phone = m.from, user = m.from_user_id, c = contacts?.find((x) => (user && x.user_id === user) || (phone && x.wa_id === phone)) || contacts?.[0], key = user || c?.user_id || phone;
  if (!key) return;
  const who = { key, address: JSON.stringify(phone ? { to: phone } : { recipient: key }), name: c?.profile?.name };
  const pressed = m.type === 'interactive' && m.interactive?.button_reply?.id, media = KINDS[m.type];
  const text = String((m.type === 'text' ? m.text?.body : media && m[m.type]?.caption) || '').trim();
  const command = pressed || (m.type === 'text' && WORD[text.toLowerCase().replace(/^\/|["'.!]/g, '')]) || '';
  if (phone && m.type === 'text' && /^\W*stop\W*$/i.test(text)) for (const f of listeners.stop) f(phone);
  if (command) incoming(app, who, { command, reply: m.id }); else if (text || media) incoming(app, who, { text, kind: media || '', reply: m.id });
}
function status(s) {
  for (const f of listeners.status) f(String(s.id), String(s.status));
  if (s.status !== 'failed') return;
  const m = one('SELECT * FROM messages WHERE ext=? AND sent=1', String(s.id)), e = s.errors?.[0] || {}, text = words(e.code, e.error_data?.details || e.title);
  if (e.code in ACCOUNT) report('whatsapp', text);
  if (m) failed(m, text);
}
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
export const hooks = Router();
hooks.get('/whatsapp', (req, res) => {
  const q = req.query;
  if (q['hub.mode'] !== 'subscribe' || !setting('whatsapp_verify') || !same(q['hub.verify_token'], setting('whatsapp_verify'))) return res.sendStatus(403);
  setSetting('whatsapp_hook', now());
  return res.type('text/plain').send(String(q['hub.challenge'] || ''));
});
hooks.post('/whatsapp', express.raw({ type: () => true, limit: '3mb' }), (req, res) => {
  const secret = setting('whatsapp_secret'), body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!secret || !same(req.get('x-hub-signature-256') || '', `sha256=${crypto.createHmac('sha256', secret).update(body).digest('hex')}`)) return res.sendStatus(403);
  let d; try { d = JSON.parse(body); } catch { return res.sendStatus(400); }
  for (const entry of d?.entry || []) for (const { field, value: v } of entry.changes || []) {
    if (field !== 'messages' || v?.metadata?.phone_number_id !== setting('whatsapp_phone')) continue;
    for (const [list, f] of [[v.messages, (m) => message(m, v.contacts)], [v.statuses, status]]) for (const x of list || []) { try { f(x); } catch (e) { console.error('WhatsApp:', e.message); } }
  }
  setSetting('whatsapp_hook', now());
  return res.sendStatus(200);
});
/** Meta stops repeating a message after seven days. */
export const forget = () => run('DELETE FROM seen WHERE at<?', new Date(Date.now() - 9 * DAY).toISOString());

/** Checks everything with Meta before saving it. Returns the phone number as Meta shows it. */
export async function connect({ phone, account, token, secret, pin }) {
  token ||= setting('whatsapp_token'); secret ||= setting('whatsapp_secret');
  if (!/^\d{5,25}$/.test(phone) || !/^\d{5,25}$/.test(account)) throw new Error('The phone number ID and the WhatsApp Business Account ID are long numbers from Meta. They are not your phone number.');
  if (!token || !/^[0-9a-f]{32}$/i.test(secret)) throw new Error('Enter the access token, and the app secret of 32 letters and numbers.');
  if (pin && !/^\d{6}$/.test(pin)) throw new Error('The PIN must be six digits.');
  // The proof only works when the token and the secret belong to the same app.
  const proof = crypto.createHmac('sha256', secret).update(token).digest('hex');
  const d = await api(`${phone}?fields=display_phone_number,verified_name&appsecret_proof=${proof}`, { token });
  if (pin) await api(`${phone}/register`, { token, body: { messaging_product: 'whatsapp', pin } });
  await api(`${account}/subscribed_apps`, { token, method: 'POST' });
  for (const [k, v] of Object.entries({ phone, account, token, secret, number: d.display_phone_number || '' })) setSetting(`whatsapp_${k}`, v);
  report('whatsapp');
  return `${d.display_phone_number}${d.verified_name ? ` (${d.verified_name})` : ''}`;
}
export function disconnect() { for (const k of ['phone', 'account', 'token', 'secret', 'number', 'hook', 'verify']) setSetting(`whatsapp_${k}`, ''); run("DELETE FROM health WHERE key='whatsapp'"); }
