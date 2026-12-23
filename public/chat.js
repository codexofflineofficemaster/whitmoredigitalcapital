// The chat window. The conversation is kept on the server and found again with a cookie.
import { check } from './turnstile.js';
const $ = (s, r = document) => r.querySelector(s), open = $('#chat-open'), chat = $('#chat');
if (open && chat) {
  const log = $('#chat-log'), form = $('#chat-form'), text = $('textarea', form), oops = $('.oops', form), badge = $('i', open);
  const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { /* storage is off */ } return null; };
  // New visitors are checked once, when they start a chat.
  const box = $('#chat-human'), gate = box && check(box), proof = async () => { if (!gate || (state.messages.length && !state.closed)) return {}; box.hidden = false; return { 'cf-turnstile-response': await gate.token() }; };
  let drawn = '', timer, busy = false, typed = 0, shown = 0, state = { messages: [] };
  const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; };
  const waves = () => { const d = el('div', 'b dots'); d.append(el('i'), el('i'), el('i')); return d; };
  const hello = (ai) => {
    const d = el('div', 'hello'); d.append(el('h2', '', 'How can we help?'), el('p', '', ai ? 'Our AI assistant answers straight away, and a person can join at any time.' : 'Leave a message and a person will answer here or by email.'));
    const l = el('div', 'asks'); for (const q of ['How do the investment plans work?', 'How do crypto loans work?', 'When will Whitmore open?', 'How is my account protected?']) { const b = el('button', '', q); b.type = 'button'; b.addEventListener('click', () => post({ message: q })); l.append(b); }
    d.append(l); return d;
  };
  const draw = (d) => {
    state = d; const person = d.person, n = d.messages.length;
    $('#chat-title').textContent = person || 'Whitmore';
    $('#chat-sub').textContent = d.closed ? `${d.ref}, closed` : !n ? (d.ai ? 'AI assistant and support team' : 'Support team') : `${d.ref}, ${person ? 'Whitmore team' : d.waiting ? 'a person will join' : d.ai ? 'AI assistant' : 'automated assistant'}`;
    if (person) $('#chat-face').textContent = person[0].toUpperCase(); else $('#chat-face').innerHTML = $('#chat-mark').innerHTML;
    $('#chat-person').hidden = !n || d.closed || !!person || d.waiting || !!d.stage; $('#chat-end').hidden = !n || d.closed; $('.chat-menu').hidden = $('#chat-person').hidden && $('#chat-end').hidden;
    $('#chat-new').hidden = !d.closed; $('div', form).hidden = d.closed; text.placeholder = { name: 'Your name', email: 'Your email address' }[d.stage] || 'Write a message';
    const replies = d.messages.filter((m) => m.from !== 'you').length, seen = Number(store('chat-seen')) || 0;
    if (!chat.hidden) store('chat-seen', replies); badge.hidden = !chat.hidden || replies <= seen; badge.textContent = Math.min(9, replies - seen);
    const k = JSON.stringify([d.messages, d.typing, d.closed]); if (k === drawn) return; const old = shown; drawn = k; shown = n;
    const low = log.scrollHeight - log.scrollTop - log.clientHeight < 90 || n > old; log.replaceChildren(); let last = '';
    if (!n) log.append(hello(d.ai));
    d.messages.forEach((m, i) => {
      if (m.from === 'event') { const e = el('div', 'ev'); e.innerHTML = m.html; log.append(e); last = ''; return; }
      const who = m.from === 'team' ? `team ${m.name}` : m.from, e = el('div', `m ${m.from}${last === who ? ' same' : ''}${old && i >= old ? ' new' : ''}`), b = el('div', 'b');
      if (last !== who && m.from !== 'you') e.append(el('small', '', m.from === 'team' ? `${m.name}, Whitmore team` : m.from === 'ai' || d.ai ? 'AI assistant' : 'Automated assistant'));
      if (m.html != null) b.innerHTML = m.html; else b.textContent = m.text; e.append(b); log.append(e); last = who;
    });
    if (d.typing) { const e = el('div', 'm'); e.append(el('small', '', d.typing === 'ai' ? 'AI assistant is writing' : `${person || 'Our team'} is writing`), waves()); log.append(e); }
    if (low) log.scrollTop = n ? log.scrollHeight : 0;
  };
  const load = async () => { try { const r = await fetch(`/chat?on=${chat.hidden || document.hidden ? 0 : 1}${Date.now() - typed < 4000 ? '&typing=1' : ''}`); if (r.ok && !busy) draw(await r.json()); } catch { /* the next try will do */ } };
  const loop = () => { clearTimeout(timer); const go = async () => { if (!document.hidden) await load(); if (!chat.hidden || (state.messages.length && !state.closed)) timer = setTimeout(go, chat.hidden ? 15000 : 1800); }; go(); };
  const post = async (data) => {
    if (busy) return; busy = true; oops.hidden = true; typed = 0;
    if (data.message) { const e = el('div', 'm you new'); e.append(el('div', 'b', data.message)); $('.hello', log)?.remove(); log.append(e); log.scrollTop = log.scrollHeight; text.value = ''; size(); }
    try {
      const sent = { ...data, ...(await proof()) }, r = await fetch('/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(sent) }), d = await r.json().catch(() => ({ error: r.status === 429 ? 'That is a lot of messages. Please wait a few minutes.' : 'That did not send. Please try again.' }));
      if (!r.ok) throw new Error(d.error); store('chat-on', '1'); drawn = ''; draw(d);
    } catch (e) { oops.textContent = e.message === 'Failed to fetch' ? 'You seem to be offline. Please try again.' : e.message; oops.hidden = false; if (data.message) text.value = data.message; drawn = ''; draw(state); }
    if (box && !box.hidden) { box.hidden = true; gate.reset(); }
    busy = false; if (!text.closest('[hidden]') && matchMedia('(pointer:fine)').matches) text.focus(); loop();
  };
  const size = () => { text.style.height = 'auto'; text.style.height = `${Math.min(130, text.scrollHeight)}px`; };
  const set = (on) => { chat.hidden = !on; open.setAttribute('aria-expanded', on); document.body.classList.toggle('chat-on', on); loop(); if (on) { if (matchMedia('(pointer:fine)').matches) text.focus(); log.scrollTop = log.scrollHeight; } else open.focus(); };
  open.addEventListener('click', () => set(chat.hidden)); $('#chat-close').addEventListener('click', () => set(false));
  chat.addEventListener('keydown', (e) => { if (e.key === 'Escape') set(false); });
  text.addEventListener('input', () => { size(); if (state.person) typed = Date.now(); });
  text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } });
  form.addEventListener('submit', (e) => { e.preventDefault(); const v = text.value.trim(); if (v) post({ message: v }); });
  const menu = $('.chat-menu'); $('#chat-person').addEventListener('click', () => { menu.open = false; post({ do: 'person' }); }); $('#chat-end').addEventListener('click', () => { menu.open = false; post({ do: 'end' }); });
  $('#chat-new').addEventListener('click', () => { store('chat-seen', 0); drawn = ''; draw({ messages: [], ai: state.ai }); text.focus(); clearTimeout(timer); });
  for (const b of document.querySelectorAll('[data-chat]')) b.addEventListener('click', () => set(true));
  if (store('chat-on')) loop();
}
