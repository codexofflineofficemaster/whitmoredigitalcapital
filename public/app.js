// Makes the website behave like an app: figures are never shown as new when they are old, taps answer at once, and the app can be installed.
const $ = (s, r = document) => r.querySelector(s), body = document.body, account = body.classList.contains('client'), LIVE = 'live' in body.dataset;
const el = (t, cls, text) => { const e = document.createElement(t); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const drawn = Date.now(), OLD = 30e3;

// ---- Old figures. A phone brings back a page exactly as it was left, even hours later.
const bar = el('p', 'fresh'), said = el('span'), button = el('button'); button.type = 'button'; bar.append(said, button); bar.setAttribute('role', 'status'); bar.hidden = true; body.append(bar);
const clock = () => new Date(drawn).toLocaleString([], { ...(Date.now() - drawn > 72e6 ? { day: 'numeric', month: 'short' } : {}), hour: '2-digit', minute: '2-digit' });
// Loading a page again would lose what is being written, or a photo or a security code someone left the app to fetch.
const writing = () => !!$('#main form :is(input:not([type=hidden]),select,textarea)') || body.classList.contains('chat-on');
const say = (text, action, does) => { said.textContent = text; button.hidden = !action; button.textContent = action || ''; button.onclick = does; bar.hidden = false; };
const dim = (on) => body.classList.toggle('old', on);
const lost = () => { dim(true); say(`You are offline. This page is from ${clock()}.`); };
function refresh(now) {
  // Someone who has already tapped a link goes there, and is not pulled back to this page.
  if (!account || body.classList.contains('going')) return;
  if (!navigator.onLine) return lost();
  // A page that answered a form cannot be loaded again without sending that form again.
  if (LIVE && (now || !writing())) { dim(true); say('Updating…'); location.reload(); return; }
  dim(false); if ($('#main [name=secret]')) return void (bar.hidden = true);
  say(`This page is from ${clock()}.`, LIVE ? 'Refresh' : 'Open overview', () => { if (LIVE) refresh(true); else location.href = $('.rail .brand').href; });
}
const back = () => { if (!document.hidden && Date.now() - drawn > OLD) refresh(); };
document.addEventListener('visibilitychange', back);
if (account) { addEventListener('offline', lost); addEventListener('online', () => refresh()); if (!navigator.onLine) lost(); }

// ---- Going to the next page
let timer; const stop = () => { clearTimeout(timer); body.classList.remove('going'); $('.tapped')?.classList.remove('tapped'); for (const f of document.querySelectorAll('form[data-sent]')) delete f.dataset.sent; };
const going = () => { body.classList.add('going'); clearTimeout(timer); timer = setTimeout(() => { stop(); if (body.classList.contains('old')) refresh(); }, 8000); };
// `persisted` means the page came back from the phone's memory and not from the server.
addEventListener('pageshow', (e) => { if (e.persisted) { stop(); refresh(true); } });
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]'); if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  if (a.origin !== location.origin || a.target || a.hasAttribute('download') || (a.hash && a.pathname === location.pathname)) return;
  going(); if (a.closest('.tabbar')) a.classList.add('tapped');
});
document.addEventListener('submit', (e) => {
  const f = e.target; if (e.defaultPrevented || f.method !== 'post') return;
  if (f.dataset.sent) { e.preventDefault(); return; }
  if (!navigator.onLine) { e.preventDefault(); say('You are offline. Nothing was sent.'); return; }
  f.dataset.sent = '1'; going();
});

// ---- Pull down to refresh. An installed app on an iPhone has no other way to load a page again.
if (navigator.standalone === true && (LIVE || !account)) {
  const ring = el('div', 'pull'); ring.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.500-5.800M20 3.500V8h-4.500"/></svg>'; body.append(ring);
  let from = null, by = 0; const FAR = 80;
  const inner = (t) => { for (let n = t; n && n !== body; n = n.parentElement) if (n.scrollTop > 0 || n.matches('.chat,.rail,input,textarea,select,[contenteditable]')) return true; return false; };
  addEventListener('touchstart', (e) => { from = scrollY <= 0 && e.touches.length === 1 && !inner(e.target) ? [e.touches[0].clientX, e.touches[0].clientY] : null; by = 0; }, { passive: true });
  addEventListener('touchmove', (e) => {
    if (!from) return; const x = Math.abs(e.touches[0].clientX - from[0]), y = e.touches[0].clientY - from[1];
    if (scrollY > 0 || (x > y && by < 10)) { from = null; by = 0; } else by = Math.max(0, y / 2);
    ring.style.opacity = Math.min(1, by / 50); ring.style.transform = `translateY(${Math.min(by, FAR)}px) rotate(${by * 3}deg)`; ring.classList.toggle('ready', by >= FAR);
  }, { passive: true });
  const end = (e) => { if (from && by >= FAR && e.type === 'touchend') { going(); location.reload(); } else { ring.style.opacity = 0; ring.classList.remove('ready'); } from = null; };
  addEventListener('touchend', end); addEventListener('touchcancel', end);
}

// ---- Offer the app once, at the end of the overview.
const store = (v) => { try { if (v) localStorage.setItem('app-note', v); return localStorage.getItem('app-note'); } catch { return '1'; } };
if (account && !installed && $('.tabbar a:first-child[aria-current]') && matchMedia('(max-width:940px)').matches && !store()) {
  const offer = (words, press) => {
    if ($('.keep-app')) return;
    const box = el('section', 'card keep-app'), text = el('div'), no = el('button', 'btn plain', 'Not now'); no.type = 'button'; no.addEventListener('click', () => { store('1'); box.remove(); });
    text.append(el('b', '', 'Keep Whitmore on your phone'), el('p', '', words)); box.append(text);
    if (press) { const yes = el('button', 'btn', 'Install'); yes.type = 'button'; yes.addEventListener('click', async () => { press.prompt(); if ((await press.userChoice).outcome === 'accepted') store('1'); box.remove(); }); box.append(yes); }
    box.append(no); $('#main').append(box);
  };
  addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); offer('It opens from your home screen, in its own window.', e); });
  if (/iPhone|iPad/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1)) offer('In Safari, press Share, then "Add to Home Screen".');
}
