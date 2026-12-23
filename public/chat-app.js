// The team's live chat app.
import { editor, askDraft, toHtml } from './editor.js';
const $ = (s, r = document) => r.querySelector(s), body = document.body, me = Number(body.dataset.me);
const el = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; if (text != null) x.textContent = text; return x; };
const text = editor($('#text'));
let filter = 'open', list = [], shut = [], id = Number(location.hash.slice(1)) || 0, now = null, drawn = '', rowsDrawn = '', typedAt = 0, atEnd = true;
const toast = (t) => { const p = $('#toast'); p.textContent = t; p.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { p.hidden = true; }, 6000); };
const ask = async (path, data) => {
  const r = await fetch(`/admin/chat/${path}`, data ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) } : {});
  if (r.redirected) { location.href = '/admin/login'; throw new Error('Logged out'); }
  const d = await r.json().catch(() => ({ error: 'Something went wrong. Please try again.' })); if (!r.ok) throw new Error(d.error); return d;
};
const ago = (at) => { const m = Math.floor((Date.now() - Date.parse(at)) / 6e4); return m < 1 ? 'now' : m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h` : new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' }); };
const clock = (at) => new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
const LABEL = { ai: body.dataset.ai ? 'AI is answering' : 'Answering the first questions', wants: 'Needs a person', closed: 'Closed' };
const label = (t) => (t.state === 'person' ? (t.mine === me ? 'You are answering' : `${t.who || 'The team'} is answering`) : LABEL[t.state]);
const initials = (n) => n.split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase();

function rows() {
  const show = filter === 'closed' ? shut : list.filter((t) => filter === 'open' || t.state === filter);
  for (const f of ['open', 'wants', 'ai']) { const n = f === 'open' ? list.length : list.filter((t) => t.state === f).length; $(`[data-f=${f}] i`).textContent = n || ''; }
  const k = JSON.stringify([show, id, show.map((t) => ago(t.at))]); if (k === rowsDrawn) return; rowsDrawn = k;
  const box = $('#rows'), focus = document.activeElement?.dataset?.id; box.replaceChildren();
  if (!show.length) box.append(el('p', 'empty', { open: 'No open chats. New ones appear here by themselves.', wants: 'Nobody is waiting for a person.', ai: 'The AI is not in any chat now.', closed: 'No closed chats yet.' }[filter]));
  for (const t of show) {
    const wrap = el('div'), b = el('button', `row ${t.state}`); wrap.setAttribute('role', 'listitem'); b.dataset.id = t.id; if (t.id === id) b.setAttribute('aria-current', 'true');
    const av = el('span', `av${t.online ? ' on' : ''}`, initials(t.name)); av.title = t.app ? `Writes by ${t.app}` : t.online ? 'On the website now' : 'Has left the website';
    const mid = el('span', 'mid'), top = el('span', 'top2'); top.append(el('b', '', t.name), el('time', '', ago(t.at)));
    const from = { ai: 'AI: ', bot: 'Assistant: ', agent: 'Team: ' }[t.last?.from] || '';
    mid.append(top, el('span', 'last', t.typing ? 'Typing...' : from + (t.last?.text || '')), el('span', 'st', `${label(t)}, ${t.ref}${t.app ? `, ${t.app}` : ''}`)); b.append(av, mid); b.addEventListener('click', () => open(t.id)); wrap.append(b); box.append(wrap);
    if (focus === String(t.id)) b.focus();
  }
}
/** Notes about the person, on every chat they have. */
let aboutDrawn = '';
function about(t) {
  const k = JSON.stringify([t.id, t.about, t.name]); if (k === aboutDrawn) return; aboutDrawn = k;
  $('#about b').textContent = `Notes about ${t.name}`; $('#about summary span').textContent = t.about.length ? `${t.about.length > 1 ? `${t.about.length} notes. ` : ''}${t.about[0].text}` : 'None yet';
  $('#about').classList.toggle('some', t.about.length > 0);
  $('#about ul').replaceChildren(...t.about.map((n) => {
    const li = el('li'), d = el('div'); d.append(el('p', '', n.text), el('small', '', `${n.who}, ${new Date(n.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`)); li.append(d);
    if (n.drop) { const b = el('button', '', 'Delete'); b.addEventListener('click', async () => { if (await sure('Delete this note?', 'It goes for the whole team and cannot be undone.')) act({ do: 'forget', note: n.id }); }); li.append(b); }
    return li;
  }));
}
/** Asks before something is deleted. */
const sure = (title, words) => new Promise((done) => { const d = $('#sure'); $('h2', d).textContent = title; $('p', d).textContent = words; d.returnValue = ''; d.addEventListener('close', () => done(d.returnValue === 'yes'), { once: true }); d.showModal(); });
// Drafts that were already put in the box, and what the box held right after, to see if anyone has changed it.
const used = new Set(); let placed = '';
const place = (v) => { used.add(v); text.swap(v, 'The AI draft is in the box.'); placed = text.value; if (!$('.rich-said:not([hidden])')) text.say('AI wrote this draft. Check it before you send it.'); };
function draw(t) {
  now = t; body.classList.add('in'); $('.talk').hidden = false; $('.none').hidden = true;
  $('#t-name').textContent = t.name; $('#t-info').textContent = [t.ref, t.email || 'no email given', t.app ? `by ${t.app}` : t.online ? 'on the website now' : 'has left the website'].join(', ');
  const mine = t.state === 'person' && t.mine === me, over = t.state === 'closed';
  $('#take').hidden = mine || over; $('#release').hidden = !body.dataset.ai || t.state !== 'person' || over; $('#t-ticket').href = `/admin/tickets/${t.id}`; $('[data-do=close]').hidden = over; $('[data-do=release]').hidden = !body.dataset.ai || t.state !== 'wants';
  $('[data-do=delete]').hidden = !t.canDelete; about(t);
  const note = $('#note').checked;
  $('#hint').textContent = note ? 'The visitor will not see this note.' : over ? 'This chat is closed.' : mine ? '' : t.state === 'person' && t.mine ? `${t.who || 'Someone'} is answering. Take over to write.` : `${body.dataset.ai && t.state !== 'person' ? 'The AI is answering. ' : ''}Your first message takes over the chat.`;
  text.disabled = !note && (over || (t.state === 'person' && !!t.mine && !mine)); text.channel = note ? '' : { Telegram: 'telegram', WhatsApp: 'whatsapp' }[t.app];
  if ($('#ask')) $('#ask').hidden = over || text.disabled || note;
  // A new draft goes straight into the box, unless someone has written there.
  if (t.draft && !used.has(t.draft) && !note && !text.disabled) { if (placed && text.value === placed) text.set(''); if (!text.value.trim()) place(t.draft); }
  $('#draft').hidden = !t.draft || over || used.has(t.draft); $('#draft p').innerHTML = toHtml(t.draft);
  const k = JSON.stringify([t.messages, t.aiTyping, t.typing]); if (k === drawn) return; drawn = k;
  const log = $('#log'); atEnd = atEnd || log.scrollHeight - log.scrollTop - log.clientHeight < 80; log.replaceChildren(); let last = '';
  for (const m of t.messages) {
    if (m.from === 'event') { const p = el('div', 'event'); p.innerHTML = m.html; log.append(p); last = ''; continue; }
    const side = m.from === 'customer' ? 'them' : m.from, d = el('div', `msg ${side}${last === side ? ' same' : ''}`);
    if (last !== side) d.append(el('small', '', { them: t.name, ai: 'AI assistant', bot: 'Assistant', note: 'Team note' }[side] || m.name));
    const b = el('div', 'bub'); if (m.html != null) b.innerHTML = m.html; else b.textContent = m.text; b.title = new Date(m.at).toLocaleString(); d.append(b, el('time', m.failed ? 'failed' : '', m.failed ? 'Not delivered' : clock(m.at))); log.append(d); last = side;
  }
  if (t.aiTyping || t.typing) { const d = el('div', `msg ${t.aiTyping ? 'ai' : 'them'}`); d.append(el('small', '', t.aiTyping ? 'AI is writing' : `${t.name} is typing`)); const b = el('div', 'bub dots'); b.append(el('i'), el('i'), el('i')); d.append(b); log.append(d); }
  if (atEnd) log.scrollTop = log.scrollHeight; atEnd = false;
}
const load = async () => { if (!id) return; const want = id; try { const t = await ask(`${id}${Date.now() - typedAt < 4000 ? '?typing=1' : ''}`); if (want === id) draw(t); } catch (e) { if (want === id && /no longer/.test(e.message)) { leave(); toast(e.message); } } };
const refresh = async () => { try { const d = await ask(`list${filter === 'closed' ? '?closed=1' : ''}`); list = d.open; shut = d.closed; rows(); document.title = `${list.filter((t) => t.state === 'wants').length ? `(${list.filter((t) => t.state === 'wants').length}) ` : ''}Whitmore Chat`; } catch { /* the next try will show it */ } };
function open(n) { if (n !== id) { text.set(''); used.clear(); placed = ''; $('#note').checked = false; $('#about input').value = ''; $('#about').open = false; } id = n; drawn = ''; atEnd = true; if (location.hash !== `#${n}`) history.pushState(null, '', `#${n}`); $('.more').open = false; load(); rows(); }
function leave() { id = 0; now = null; body.classList.remove('in'); $('.talk').hidden = true; $('.none').hidden = false; if (location.hash) history.replaceState(null, '', location.pathname); rows(); }
addEventListener('popstate', () => { const n = Number(location.hash.slice(1)); if (n) open(n); else leave(); });
$('#back').addEventListener('click', leave);
for (const b of document.querySelectorAll('[data-f]')) b.addEventListener('click', () => { filter = b.dataset.f; for (const x of document.querySelectorAll('[data-f]')) x.setAttribute('aria-pressed', x === b); rows(); refresh(); });

const act = async (data) => { const want = id; try { const t = await ask(id, data); atEnd = true; if (want === id) draw(t); refresh(); return true; } catch (e) { toast(e.message); return false; } };
$('#take').addEventListener('click', async () => { if (await act({ do: 'take' })) text.focus(); });
$('#release').addEventListener('click', () => act({ do: 'release' }));
$('[data-do=release]').addEventListener('click', () => { $('.more').open = false; act({ do: 'release' }); });
$('[data-do=close]').addEventListener('click', () => { $('.more').open = false; act({ do: 'close' }); });
$('[data-do=about]').addEventListener('click', () => { $('.more').open = false; $('#about').open = true; $('#about input').focus(); });
$('#about form').addEventListener('submit', async (e) => { e.preventDefault(); const box = $('#about input'), was = box.value; if (was.trim() && await act({ do: 'about', text: was }) && box.value === was) box.value = ''; });
$('[data-do=delete]').addEventListener('click', async () => {
  $('.more').open = false; const t = now;
  if (!await sure(`Delete ${t.ref}?`, `${t.complaint ? 'This is a complaint, and you may have to show later how it was handled. ' : ''}This removes the chat with ${t.name} for good, with its ticket and messages. ${t.app ? `Messages already in their ${t.app} app stay there.` : 'The visitor will no longer see it.'} It cannot be undone.`)) return;
  try { await ask(t.id, { do: 'delete' }); if (id === t.id) leave(); toast(`${t.ref} is deleted.`); refresh(); } catch (e) { toast(e.message); }
});
$('#note').addEventListener('change', () => now && draw(now));
text.box.addEventListener('input', () => { if (!$('#note').checked && now?.state === 'person') typedAt = Date.now(); });
text.box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !getSelection().anchorNode?.parentElement?.closest('li') && matchMedia('(pointer:fine)').matches) { e.preventDefault(); $('#send').requestSubmit(); } });
let busy = false;
$('#send').addEventListener('submit', async (e) => { e.preventDefault(); if (busy || !text.value.trim()) return; busy = true; const was = text.value; typedAt = 0; if (await act({ do: $('#note').checked ? 'note' : 'send', text: was })) { if (text.value === was) text.set(''); $('#note').checked = false; if (now) draw(now); } busy = false; });
const put = (v, words) => { text.disabled = false; text.swap(v, words); text.focus(); };
const useDraft = (v) => { if (now?.draft) used.add(now.draft); text.disabled = false; place(v); text.focus(); if (now) draw(now); };
$('#draft button').addEventListener('click', () => useDraft(now.draft));
$('#ask')?.addEventListener('click', async (e) => {
  const b = e.currentTarget, want = id; if (b.disabled) return; const was = b.textContent; b.disabled = true; b.textContent = 'AI is writing...';
  try { const v = await askDraft(want); if (id === want) useDraft(v); } catch (x) { toast(x.message); }
  b.disabled = false; b.textContent = was;
});
const bar2 = $('.rich'), format = $('#format'), tools = (on) => { bar2.classList.toggle('open', on); format.setAttribute('aria-pressed', on); };
format.addEventListener('click', () => tools(!bar2.classList.contains('open'))); tools(matchMedia('(min-width:821px)').matches);
$('#saved').addEventListener('change', (e) => { if (e.target.value) put(e.target.value.replaceAll('{{name}}', (now?.name || '').split(' ')[0]), 'The saved reply is in the box.'); e.target.value = ''; });

// Installing, and alerts on this device.
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { /* storage is off */ } return null; };
const installed = matchMedia('(display-mode:standalone)').matches || navigator.standalone === true, ios = /iphone|ipad/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let prompt; const bar = $('#install-bar');
const offer = () => { bar.hidden = installed || store('chat-install') === 'no'; };
if (!installed) { if (ios) { $('#install').hidden = true; $('#install-how').textContent = 'In Safari, press the Share button, then "Add to Home Screen". Open it from there to turn on alerts.'; } else { $('#install').hidden = true; $('#install-how').textContent = 'Open your browser menu and choose "Install app" or "Add to Home screen".'; } offer(); }
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); prompt = e; $('#install').hidden = false; $('#install-how').textContent = 'Keep it on your home screen and get alerts for new chats.'; offer(); });
addEventListener('appinstalled', () => { bar.hidden = true; });
$('#install').addEventListener('click', async () => { prompt?.prompt(); });
$('#install-no').addEventListener('click', () => { store('chat-install', 'no'); bar.hidden = true; });
const bell = $('#bell'), key = () => Uint8Array.from(atob(body.dataset.push.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const sub = async () => (await navigator.serviceWorker?.ready)?.pushManager?.getSubscription();
const ring = async () => { const on = !!(await sub()) && Notification.permission === 'granted'; bell.classList.toggle('on', on); bell.setAttribute('aria-pressed', on); bell.title = on ? 'Alerts are on. Press to turn them off.' : 'Turn on alerts'; return on; };
if ('serviceWorker' in navigator) { navigator.serviceWorker.register('/sw.js').then(ring).catch(() => {}); navigator.serviceWorker.addEventListener('message', (e) => { const n = Number(e.data?.open); if (n) open(n); }); }
bell.addEventListener('click', async () => {
  if (!('PushManager' in window)) return toast(ios ? 'On iPhone, add this app to your home screen first, then open it from there.' : 'This browser cannot show alerts.');
  try {
    if (await ring()) { const s = await sub(); await ask('device', { off: s.endpoint }); await s.unsubscribe(); toast('Alerts are off on this device.'); } else {
      if (await Notification.requestPermission() !== 'granted') return toast('Alerts are blocked. Allow notifications for this website in your phone or browser settings.');
      const r = await navigator.serviceWorker.ready, old = await sub(); if (old) await old.unsubscribe();
      await ask('device', { sub: (await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key() })).toJSON() }); toast('Alerts are on. A test alert is on its way.');
    }
  } catch (e) { toast(`Alerts could not be changed. ${e.message}`); }
  ring();
});
const every = (f, ms) => { const go = async () => { if (!document.hidden) await f(); setTimeout(go, ms); }; go(); };
every(refresh, 3000); every(load, 1800); document.addEventListener('visibilitychange', () => { if (!document.hidden) { refresh(); load(); } });
