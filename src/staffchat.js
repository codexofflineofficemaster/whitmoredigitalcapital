/** The team's chat app, at /admin/chat. It installs on a phone or computer from the admin panel only. */
import { h, md, plain } from './html.js';
import { all, one, run, audit, setting } from './db.js';
import { need, limit } from './auth.js';
import { checkClaims } from './claims.js';
import { addMessage, answer, history, sendReply, ref, working, mayDelete, deleteTickets } from './tickets.js';
import { ofTicket, notesOn, addNote, dropNote, mayDrop } from './people.js';
import { aiReady } from './chat.js';
import { is, mark, clear } from './live.js';
import { publicKey, subscribe, unsubscribe, alertTeam } from './push.js';
import { LIVE, aiBarred, blocked, channelName, outside } from './channels.js';
import { tellAi } from './conversation.js';
import { icon, mark as logo } from './art.js';
import { asset } from './views.js';

const get = (id) => one(`SELECT * FROM tickets WHERE id=? AND channel IN ${LIVE}`, Number(id) || 0);
const firstName = (id) => (id ? one('SELECT name FROM admins WHERE id=?', id)?.name.split(' ')[0] : null) || null;
const state = (t) => (t.status === 'closed' ? 'closed' : t.handler === 'person' ? 'person' : t.wants ? 'wants' : 'ai');
const row = (t) => {
  const m = one("SELECT author,body,created FROM messages WHERE ticket_id=? AND author IN ('customer','agent','ai','bot') ORDER BY id DESC", t.id);
  return { id: t.id, ref: ref(t.id), app: outside(t.channel) ? channelName(t.channel) : '', name: t.name, email: t.email, state: state(t), who: firstName(t.assigned), mine: t.assigned, online: is('visitor', t.id), typing: is('visitorTyping', t.id), at: m?.created || t.created, last: m ? { from: m.author, text: plain(m.body).replace(/^- /gm, '').replace(/\s+/g, ' ').slice(0, 90) } : null };
};
const full = (t, me) => {
  const list = history(t.id, true), draft = list.find((m) => m.author === 'draft');
  return { ...row(t), aiTyping: working.has(t.id), canDelete: mayDelete(t, me), complaint: t.category === 'complaint', about: notesOn(ofTicket(t)).map((n) => ({ id: n.id, text: n.body, who: n.who?.split(' ')[0] || 'Former admin', at: n.created, drop: mayDrop(n, me) })), draft: draft?.body || '', messages: list.filter((m) => m.author !== 'draft').map((m) => ({ id: m.id, from: m.author, at: m.created, failed: m.sent === -1, name: m.author === 'agent' ? firstName(m.admin_id) || 'Team' : '', ...(m.author === 'customer' ? { text: m.body } : { html: md(m.body).toString() }) })) };
};

export function staffChat(admin) {
  admin.use('/chat', need('tickets'));
  admin.get('/chat', (req, res) => res.send(h`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Whitmore Chat</title><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,interactive-widget=resizes-content"><meta name="robots" content="noindex"><meta name="theme-color" content="#071d20">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-status-bar-style" content="black-translucent"><meta name="apple-mobile-web-app-title" content="Whitmore Chat"><link rel="icon" href="/icons/icon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/icons/chat-180.png"><link rel="manifest" href="/admin/chat/app.webmanifest" crossorigin="use-credentials">
<link rel="stylesheet" href="${asset('chat-app.css')}"></head><body data-me="${req.admin.id}" data-push="${publicKey()}" data-ai="${aiReady() ? 1 : ''}">
<aside class="list"><header><span class="brand">${logo}<b>Chat</b></span><button class="ico" id="bell" aria-label="Alerts on this device">${icon('bell')}</button><a class="ico" href="/admin" aria-label="Back to admin">${icon('grid')}</a></header>
<div class="banner" id="install-bar" hidden><div><b>Install this app</b><p id="install-how">Keep it on your home screen and get alerts for new chats.</p></div><button class="go" id="install">Install</button><button class="ico" id="install-no" aria-label="Not now">${icon('x')}</button></div>
${!aiReady() && h`<p class="banner"><span>No AI is connected, so visitors only get page links and wait for you. ${req.admin.can('ai') ? h`<a href="/admin/ai">Connect one</a>` : 'Ask an admin to connect one.'}</span></p>`}
<nav class="filters" aria-label="Show"><button data-f="open" aria-pressed="true">Open <i></i></button><button data-f="wants" aria-pressed="false">Needs you <i></i></button><button data-f="ai" aria-pressed="false">${aiReady() ? 'With AI' : 'Starting'} <i></i></button><button data-f="closed" aria-pressed="false">Closed</button></nav><div id="rows" role="list"></div></aside>
<main class="talk" hidden><header><button class="ico back" id="back" aria-label="Back to the list">${icon('back')}</button><div class="who"><b id="t-name"></b><small id="t-info"></small></div><button class="go" id="take">Take over</button><button class="soft" id="release" hidden>Give back to AI</button><details class="more"><summary class="ico" aria-label="More">${icon('dots')}</summary><div><a id="t-ticket">Open the ticket</a><button data-do="about">Add a note about this person</button><button data-do="release" hidden>Let AI answer</button><button data-do="close">Close this chat</button><button data-do="delete" class="risk" hidden>Delete this chat</button></div></details></header>
<details id="about"><summary>${icon('me')}<b></b><span></span></summary><ul></ul><form><input maxlength="2000" aria-label="Note about this person" placeholder="Add a note. Only your team sees it."><button class="soft">Save</button></form></details>
<div id="log" role="log" aria-live="polite" tabindex="0"></div><div id="draft" hidden><b>AI suggests</b><p></p><button class="soft">Use this</button></div>
<form id="send"><p id="hint"></p><div><textarea id="text" rows="1" aria-label="Message" placeholder="Write a message" maxlength="8000"></textarea><button class="go round" aria-label="Send">${icon('send')}</button></div><div class="tools"><button type="button" class="soft" id="format" aria-pressed="false">Format</button>${aiReady() && h`<button type="button" class="soft" id="ask">Ask AI for a draft</button>`}<label><input type="checkbox" id="note"> Team-only note</label><select id="saved" aria-label="Saved replies"><option value="">Saved replies</option>${all('SELECT * FROM replies ORDER BY title').map((r) => h`<option value="${r.body}">${r.title}</option>`)}</select></div></form></main>
<section class="none"><div>${logo}<h1>Choose a chat</h1><p>The AI answers customers. You can watch any chat as it happens and take over when you want.</p></div></section><dialog id="sure" aria-labelledby="sure-t"><form method="dialog"><h2 id="sure-t"></h2><p></p><div><button class="soft" value="">Keep it</button><button class="go" value="yes">Delete</button></div></form></dialog><p id="toast" role="status" hidden></p><script src="${asset('chat-app.js')}" type="module"></script></body></html>`.toString()));
  admin.get('/chat/app.webmanifest', (_q, res) => res.type('application/manifest+json').json({ id: '/admin/chat', name: 'Whitmore Chat', short_name: 'Whitmore Chat', description: 'Live chat for the Whitmore team', start_url: '/admin/chat', scope: '/admin/', display: 'standalone', background_color: '#071d20', theme_color: '#071d20', icons: [{ src: '/icons/chat-192.png', sizes: '192x192', type: 'image/png' }, { src: '/icons/chat-512.png', sizes: '512x512', type: 'image/png' }, { src: '/icons/chat-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }] }));
  admin.get('/chat/list', (req, res) => {
    const open = all(`SELECT * FROM tickets WHERE channel IN ${LIVE} AND status<>'closed' ORDER BY wants DESC,updated DESC LIMIT 200`).map(row);
    res.json({ open, closed: req.query.closed === '1' ? all(`SELECT * FROM tickets WHERE channel IN ${LIVE} AND status='closed' ORDER BY updated DESC LIMIT 100`).map(row) : [] });
  });
  admin.post('/chat/device', limit('device', 30, 60), (req, res) => {
    if (req.body.off) { unsubscribe(req.admin.id, req.body.off); return res.json({ ok: true }); }
    if (!subscribe(req.admin.id, req.body.sub)) return res.status(400).json({ error: 'This browser cannot receive alerts.' });
    alertTeam({ title: 'Alerts are on', body: 'You will hear about new chats on this device.', url: '/admin/chat', tag: 'hello' }, req.admin.id);
    res.json({ ok: true });
  });
  admin.get('/chat/:id', (req, res) => {
    const t = get(req.params.id); if (!t) return res.status(404).json({ error: 'That chat no longer exists.' });
    if (t.handler === 'person' && t.assigned === req.admin.id) mark('staff', t.id);
    if (req.query.typing === '1') mark('staffTyping', t.id);
    res.json(full(t, req.admin));
  });
  admin.post('/chat/:id', limit('staffchat', 400, 10), async (req, res) => {
    const t = get(req.params.id), b = req.body, me = req.admin, name = me.name.split(' ')[0], text = String(b.text || '').trim().slice(0, 8000);
    if (!t) return res.status(404).json({ error: 'That chat no longer exists.' });
    const fail = (error) => res.status(400).json({ error });
    const take = () => {
      if (t.handler === 'person' && t.assigned === me.id) return;
      run("UPDATE tickets SET handler='person',wants=0,stage=NULL,assigned=?,status='open' WHERE id=?", me.id, t.id);
      addMessage(t.id, 'event', `${name} from the Whitmore team has joined.`); audit(me, 'Took over chat', ref(t.id));
    };
    if (b.do === 'take') take();
    else if (b.do === 'release') {
      if (!aiReady()) return fail('No AI is connected, so there is nothing to give this chat to.');
      if (aiBarred(t)) return fail(aiBarred(t));
      run("UPDATE tickets SET handler='ai',wants=0,assigned=NULL WHERE id=?", t.id); addMessage(t.id, 'event', 'The Whitmore AI assistant is answering again.'); tellAi(t.id); audit(me, 'Gave chat back to AI', ref(t.id));
      if (history(t.id).filter((m) => !m.intake && ['customer', 'agent', 'ai'].includes(m.author)).at(-1)?.author === 'customer') answer(t.id).catch(() => {});
    } else if (b.do === 'close') { addMessage(t.id, 'event', 'This chat has been closed. You can start a new one at any time.'); run("UPDATE tickets SET status='closed',wants=0 WHERE id=?", t.id); audit(me, 'Closed chat', ref(t.id)); } else if (b.do === 'delete') {
      if (!mayDelete(t, me)) return res.status(403).json({ error: t.category === 'complaint' ? 'Only a super admin can delete a complaint.' : 'Your role does not include deleting chats. Ask a super admin.' });
      deleteTickets([t], me); return res.json({ gone: true });
    } else if (b.do === 'about') { if (!addNote(ofTicket(t), text, me)) return fail('Write a note first.'); } else if (b.do === 'forget') { if (!dropNote(ofTicket(t), b.note, me)) return fail('That note is already gone, or it is not yours to delete.'); } else if (b.do === 'note') { if (!text) return fail('Write a note first.'); addMessage(t.id, 'note', text, me.id); } else if (b.do === 'send') {
      if (!text) return fail('Write a message first.');
      if (t.status === 'closed') return fail(`This chat is closed. Write from the ticket instead, and it goes ${outside(t.channel) ? `to ${channelName(t.channel)}` : 'by email'}.`);
      if (blocked(t)) return fail(blocked(t));
      if (t.handler === 'person' && t.assigned && t.assigned !== me.id) return fail(`${firstName(t.assigned)} is answering this chat. Take over first.`);
      const bad = checkClaims(text); if (bad.length) return fail(bad[0]);
      take(); clear('staffTyping', t.id); sendReply(get(t.id), 'agent', text, me.id, `${me.name}\n${setting('company_name')}`);
    } else return fail('Nothing to do.');
    res.json(full(get(t.id), me));
  });
}
