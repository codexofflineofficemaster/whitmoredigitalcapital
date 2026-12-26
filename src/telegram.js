/** Telegram, through an official bot. The website asks Telegram for new messages, so nothing has to reach the server from outside. */
import { run, setting, setSetting } from './db.js';
import { esc, unmark } from './html.js';
import { SITE_URL } from './env.js';
import { openStatus } from './opening.js';
import { report } from './health.js';
import { plug, marks, pieces, writer } from './channels.js';
import { incoming, COMMANDS, CHOICE } from './conversation.js';

export const ready = () => !!setting('telegram_token');
async function api(method, body = {}, { token = setting('telegram_token'), ms = 15000, stop } = {}) {
  let r;
  try {
    r = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.any([AbortSignal.timeout(ms), ...(stop ? [stop] : [])]) });
  } catch { throw Object.assign(new Error('Telegram could not be reached.'), { retry: 10e3 }); } // The address holds the bot key, so the original error is not kept.
  const d = await r.json().catch(() => ({}));
  if (d.ok) return d.result;
  const code = d.error_code || r.status;
  throw Object.assign(new Error(code === 401 ? 'Telegram did not accept the bot key.' : code === 403 ? 'The customer has blocked the bot in Telegram.' : `Telegram: ${d.description || code}`), { code, retry: code === 429 ? (d.parameters?.retry_after || 5) * 1000 : code >= 500 ? 10e3 : code === 401 ? 60e3 : 0 });
}
// Telegram shows bold, italic, underline and strike. It has no fonts, sizes or colours, so those are left out.
const inline = (s) => unmark(esc(s).replace(/\{([ius])\}(.+?)\{\/\1\}/g, '<$1>$2</$1>')).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]*)\)/g, (_m, t, u) => `<a href="${u.startsWith('/') ? SITE_URL + u : u}">${t}</a>`);
export const html = (text) => marks(text, { line: inline, head: (s) => `<b>${esc(s)}</b>` });
const post = (chat, body, buttons) => api('sendMessage', { chat_id: chat, text: body, parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...(buttons ? { reply_markup: { inline_keyboard: buttons.map(([t, d]) => [{ text: t, callback_data: d }]) } } : {}) });
plug('telegram', {
  blocked: () => (ready() ? '' : 'Telegram is not connected, so this cannot be sent.'),
  async send(t, m) {
    const who = writer(m), list = pieces(m.body);
    for (const [i, p] of list.entries()) await post(t.peer_box, `${who && !i ? `<b>${esc(who)}</b>\n` : ''}${m.author === 'event' ? `<i>${html(p)}</i>` : html(p)}`, t.stage === 'choice' && m.author === 'bot' && i === list.length - 1 ? CHOICE : null);
  },
});
const app = {
  channel: 'telegram', name: 'Telegram', command: (w) => `/${w}`,
  typing: (t) => api('sendChatAction', { chat_id: t.peer_box, action: 'typing' }).catch(() => {}),
  tell: (chat, text, buttons) => post(chat, html(text), buttons).catch((e) => console.error(e.message)),
};
const KINDS = { photo: 'a photo', document: 'a file', voice: 'a voice message', audio: 'an audio file', video: 'a video', video_note: 'a video message', sticker: 'a sticker', animation: 'an animation', location: 'a location', contact: 'a contact', poll: 'a poll' };
/** One update from Telegram. Only private chats with a person count. */
export function handle(u) {
  const q = u.callback_query, m = q?.message || u.message, from = q?.from || m?.from;
  if (q) api('answerCallbackQuery', { callback_query_id: q.id }).catch(() => {});
  if (!m || m.chat?.type !== 'private' || !from || from.is_bot) return;
  const text = q ? '' : String(m.text || m.caption || '').trim();
  const who = { key: m.chat.id, address: String(m.chat.id), name: [from.first_name, from.last_name].filter(Boolean).join(' ') };
  if (q) incoming(app, who, { command: String(q.data) });
  else { const command = m.text && text.match(/^\/([a-z]+)(?=@|\s|$)/i)?.[1].toLowerCase(); incoming(app, who, command ? { command } : { text, kind: KINDS[Object.keys(KINDS).find((k) => m[k])] || '' }); }
}

// ---- Staying connected
const WEEK = 6 * 864e5; // After a quiet week Telegram may start numbering again, so an old place is not used.
const place = () => { const [n, at] = setting('telegram_offset').split(':').map(Number); return n && Date.now() - at < WEEK ? { offset: n } : {}; };
let round = 0, stopCall = new AbortController();
export const stop = () => { round += 1; stopCall.abort(); };
export async function start() {
  stop(); if (!ready()) return;
  const mine = round; let wait = 2e3; stopCall = new AbortController(); const { signal } = stopCall;
  while (mine === round) {
    try {
      const list = await api('getUpdates', { ...place(), timeout: 25, allowed_updates: ['message', 'callback_query'] }, { ms: 45e3, stop: signal });
      if (mine !== round) return;
      for (const u of list) { try { handle(u); } catch (e) { console.error('Telegram:', e.message); } setSetting('telegram_offset', `${u.update_id + 1}:${Date.now()}`); }
      report('telegram'); wait = 2e3;
    } catch (e) {
      if (mine !== round) return;
      report('telegram', e.code === 409 ? 'This bot is also used by another program. Make a new bot for this website.' : e);
      await new Promise((r) => { const x = setTimeout(r, e.code === 429 ? e.retry : wait); x.unref(); signal.addEventListener('abort', r, { once: true }); }); wait = Math.min(wait * 2, 6e4);
    }
  }
}
/** Checks the key with Telegram before saving it. Returns the bot's username. */
export async function connect(token) {
  if (!/^\d{5,20}:[\w-]{30,100}$/.test(token)) throw new Error('That does not look like a bot key. Copy the whole line that BotFather gave you, such as 123456789:AA...');
  const me = await api('getMe', {}, { token }), hook = await api('getWebhookInfo', {}, { token });
  if (hook.url) throw new Error('This bot is already connected to another service. Make a new bot in BotFather for this website.');
  if (String(me.id) !== setting('telegram_token').split(':')[0]) setSetting('telegram_offset', '');
  setSetting('telegram_token', token); setSetting('telegram_bot', me.username);
  await Promise.all([
    api('setMyCommands', { commands: Object.entries(COMMANDS).map(([command, description]) => ({ command, description })) }),
    api('setMyDescription', { description: `Questions about Whitmore Digital Capital, answered by an AI assistant or by our team. ${openStatus()} We never ask for passwords, codes, recovery phrases or crypto here.` }),
    api('setMyShortDescription', { short_description: 'Official support chat of Whitmore Digital Capital.' }),
  ]).catch((e) => console.error(e.message));
  start();
  return me.username;
}
export function disconnect() { stop(); for (const k of ['token', 'bot', 'offset']) setSetting(`telegram_${k}`, ''); run("DELETE FROM health WHERE key='telegram'"); }
