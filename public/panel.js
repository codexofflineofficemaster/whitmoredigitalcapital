// The side menu on phones, small labels on charts, the price chart, and automatic updates of the overview.
const $ = (s, r = document) => r.querySelector(s), rail = $('#rail'), btn = $('#rail-open');
const set = (on) => { document.body.classList.toggle('rail-on', on); btn.setAttribute('aria-expanded', on); if (on) $('a', rail).focus(); };
btn?.addEventListener('click', (e) => { e.stopPropagation(); set(!document.body.classList.contains('rail-on')); });
document.addEventListener('click', (e) => { if (document.body.classList.contains('rail-on') && !rail.contains(e.target)) set(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && document.body.classList.contains('rail-on')) { set(false); btn.focus(); } });
$('[data-print]')?.addEventListener('click', () => print());
$('nav [aria-current]', rail || document)?.scrollIntoView({ block: 'nearest' });

const tip = document.createElement('p'); tip.className = 'tip'; tip.hidden = true; document.body.append(tip);
const tell = (t, x, y) => { tip.textContent = t; tip.hidden = false; const w = tip.offsetWidth; tip.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, x - w / 2))}px`; tip.style.top = `${Math.max(8, y - 44)}px`; };
for (const f of document.querySelectorAll('.bars')) { f.addEventListener('pointermove', (e) => { const g = e.target.closest('[data-tip]'); if (g) tell(g.dataset.tip, e.clientX, e.clientY); else tip.hidden = true; }); f.addEventListener('pointerleave', () => { tip.hidden = true; }); }

const box = $('#price-chart');
if (box) {
  const d = JSON.parse(box.dataset.coins), cur = box.dataset.currency, rate = Number(box.dataset.rate), end = Date.parse(box.dataset.at), W = 800, H = 260;
  const money = (n) => new Intl.NumberFormat(undefined, { style: 'currency', currency: cur, maximumFractionDigits: n < 10 ? 4 : 2 }).format(n);
  let pts = [];
  const draw = (sym) => {
    const c = d.find((x) => x.sym === sym), v = c.line.map((x) => x * rate), low = Math.min(...v), high = Math.max(...v), span = Math.max(high - low, high * 0.01), lo = (low + high - span) / 2;
    pts = v.map((x, i) => ({ x: (i / Math.max(1, v.length - 1)) * W, y: H - 14 - ((x - lo) / span) * (H - 34), v: x, at: end - (v.length - 1 - i) * 4 * 36e5 }));
    const path = pts.map((p) => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('L');
    $('.area', box).setAttribute('d', pts.length > 1 ? `M0 ${H}L${path}L${W} ${H}Z` : ''); $('.ln', box).setAttribute('d', pts.length > 1 ? `M${path}` : '');
    $('#pc-price').textContent = money(c.price * rate); $('#pc-name').textContent = c.name; $('#pc-low').textContent = v.length ? money(low) : 'Not available'; $('#pc-high').textContent = v.length ? money(high) : 'Not available';
    const m = $('#pc-move'); m.className = `move ${c.change < 0 ? 'down' : 'up'}`; m.textContent = c.change == null ? '' : `${c.change < 0 ? '▼' : '▲'} ${Math.abs(c.change).toFixed(2)}% in 24 hours`;
    $('#pc-empty').hidden = v.length > 1; $('.cross', box).setAttribute('visibility', 'hidden');
    for (const b of document.querySelectorAll('[data-sym]')) b.setAttribute('aria-pressed', b.dataset.sym === sym);
  };
  for (const b of document.querySelectorAll('[data-sym]')) b.addEventListener('click', () => draw(b.dataset.sym));
  const at = (e) => { if (pts.length < 2) return; const r = $('svg', box).getBoundingClientRect(), i = Math.max(0, Math.min(pts.length - 1, Math.round(((e.clientX - r.left) / r.width) * (pts.length - 1)))), p = pts[i], l = $('.cross', box); l.setAttribute('x1', p.x); l.setAttribute('x2', p.x); l.setAttribute('visibility', 'visible'); tell(`${money(p.v)}, ${new Date(p.at).toLocaleString(undefined, { weekday: 'short', hour: '2-digit', minute: '2-digit' })}`, r.left + (p.x / W) * r.width, r.top + (p.y / H) * r.height); };
  box.addEventListener('pointermove', at); box.addEventListener('pointerdown', at); box.addEventListener('pointerleave', () => { tip.hidden = true; $('.cross', box).setAttribute('visibility', 'hidden'); });
  draw(d[0].sym);
}
// The live chat numbers in admin.
const liveBox = $('#live-chats');
if (liveBox) setInterval(async () => { if (document.hidden) return; try { const r = await fetch('/admin?live=1'); if (r.ok && !r.redirected) liveBox.innerHTML = await r.text(); } catch { /* the next try will do */ } }, 8000);
const every = document.querySelector('#pick-all'); if (every) every.addEventListener('change', () => { for (const b of document.querySelectorAll('[form=pick]')) b.checked = every.checked; });

// The "Send a test" box in the email-server settings: posts and shows the result with no reload.
const smtpTest = document.querySelector('#smtp-test');
if (smtpTest) {
  const said = document.querySelector('#smtp-said'), btn = smtpTest.querySelector('button'), input = smtpTest.querySelector('input');
  const tell = (text, bad) => { said.textContent = text; said.className = `note ${bad ? 'bad' : 'good'}`; said.hidden = false; };
  smtpTest.addEventListener('submit', async (e) => {
    e.preventDefault(); const to = input.value.trim(); if (!to) { tell('Enter an email address to send the test to.', true); return; }
    const was = btn.textContent; btn.disabled = true; btn.textContent = 'Sending...'; said.hidden = true;
    try {
      const r = await fetch('/admin/settings/test-mail', { method: 'POST', headers: { 'x-ajax': '1' }, body: new URLSearchParams({ to }) });
      if (r.redirected) { location.href = '/admin/login'; return; }
      const d = await r.json().catch(() => ({ error: 'Something went wrong. Please try again.' }));
      tell(d.ok || d.error || 'Could not send.', !r.ok || !!d.error);
    } catch { tell('Could not reach the server. Please try again.', true); }
    btn.disabled = false; btn.textContent = was;
  });
}

// Settings forms marked "live" save in place, with no page reload. Each shows a short result under it.
for (const form of document.querySelectorAll('form.live')) {
  const said = document.createElement('p'); said.className = 'note'; said.setAttribute('role', 'status'); said.hidden = true; form.after(said);
  let last = null;
  form.addEventListener('click', (e) => { last = e.target.closest('button'); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const data = new FormData(form); if (last && last.name) data.append(last.name, last.value);
    const btns = form.querySelectorAll('button'); for (const b of btns) b.disabled = true; said.hidden = true;
    try {
      const r = await fetch(form.getAttribute('action') || location.pathname, { method: 'POST', headers: { 'x-ajax': '1' }, body: new URLSearchParams(data) });
      if (r.redirected) { location.href = '/admin/login'; return; }
      const d = await r.json().catch(() => ({ error: 'Something went wrong. Please try again.' }));
      said.textContent = d.ok || d.error || 'Saved.'; said.className = `note ${r.ok && !d.error ? 'good' : 'bad'}`; said.hidden = false;
    } catch { said.textContent = 'Could not reach the server. Please try again.'; said.className = 'note bad'; said.hidden = false; }
    for (const b of btns) b.disabled = false;
  });
}

// A chosen spreadsheet file goes into the text box beside it, so the person sees the rows before sending them.
for (const f of document.querySelectorAll('input[type=file][data-into]')) f.addEventListener('change', async () => { const box = f.form.elements[f.dataset.into]; if (f.files[0]) { const s = await f.files[0].text(); box.value = s.startsWith('PK') ? '' : s; box.setCustomValidity(s.startsWith('PK') ? 'This is an Excel workbook. In Excel, choose Save as, then CSV.' : ''); box.reportValidity(); } });
for (const f of document.querySelectorAll('input[type=file][data-into]')) f.form.elements[f.dataset.into].addEventListener('input', (e) => e.target.setCustomValidity(''));
