const $ = (s, r = document) => r.querySelector(s);
const num = (v) => Number(String(v).replace(/[^0-9.\-−]/g, '').replace('−', '-')) || 0;
const usd = (n) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(n);

const menu = $('.menu');
menu?.addEventListener('click', () => { const o = document.body.classList.toggle('nav-open'); menu.setAttribute('aria-expanded', o); menu.textContent = o ? 'Close' : 'Menu'; });

for (const f of document.querySelectorAll('.tool')) f.addEventListener('submit', (e) => e.preventDefault());
const rt = $('#return-tool');
if (rt) {
  const draw = () => {
    const v = num($('#rt-value').value), net = num($('#rt-result').value) - Math.abs(num($('#rt-cost').value)), mine = Math.max(0, num($('#rt-mine').value));
    const [b, s] = $('#rt-out').children;
    if (v <= 0) { b.textContent = 'No result'; s.textContent = 'Enter a plan value above zero.'; return; }
    const r = Math.max(-1, net / v);
    b.textContent = `${r < 0 ? '−' : ''}${Math.abs(r * 100).toFixed(2)}%`;
    s.textContent = `for everyone in the plan. A ${usd(mine)} balance becomes ${usd(mine * (1 + r))}.`;
    $('#rt-out').classList.toggle('loss', r < 0);
  };
  rt.addEventListener('input', draw); draw();
}
const lt = $('#loan-tool');
if (lt) {
  const loans = JSON.parse(lt.dataset.loans);
  const put = (k, t) => { $(`[data-o="${k}"]`, lt).textContent = t; };
  const draw = () => {
    const p = loans[lt.plan.value]; if (!p) return;
    const a = num(lt.amount.value), ok = a >= p.min && a <= p.max;
    lt.amount.setCustomValidity(ok ? '' : `Choose between ${usd(p.min)} and ${usd(p.max)}`);
    lt.classList.toggle('out', !ok);
    $('.fine', lt).textContent = ok ? `The interest rate is an example you can change, not an offer. Assumes one repayment at the end, a warning at ${lt.dataset.warn}% security and a sale at ${lt.dataset.sale}%.` : `${p.name} loans run from ${usd(p.min)} to ${usd(p.max)}.`;
    put('security', usd(a * p.security / 100)); put('fall', `${Math.round((1 - Number(lt.dataset.sale) / p.security) * 100)}%`);
    put('interest', usd(a * Math.max(0, num(lt.rate.value)) / 100 * p.months / 12)); put('fee', usd(a * Number(lt.dataset.fee) / 100));
    $('.owed', lt).style.width = `${10000 / p.security}%`;
  };
  lt.addEventListener('input', draw); draw();
}
const pct = (n) => `${n < 0 ? '−' : ''}${Math.abs(n).toFixed(1).replace(/\.0$/, '')}%`;
const ft = $('#fixed-tool');
if (ft) {
  const draw = () => {
    const a = Math.max(0, num($('#ft-amount').value)), r = Math.max(0, num($('#ft-rate').value)), m = Number($('#ft-term').value), p = Math.max(-100, num($('#ft-price').value));
    const more = r * m / 12, end = a * (1 + more / 100) * (1 + p / 100), [b, s] = $('#ft-out').children;
    b.textContent = usd(end); $('#ft-out').classList.toggle('loss', end < a);
    s.textContent = `at the end of the term. You would hold ${pct(more)} more of the coin, and be ${end < a ? `${usd(a - end)} worse off` : `${usd(end - a)} better off`} in dollars.`;
  };
  ft.addEventListener('input', draw); draw();
}
const ld = $('#ladder-tool');
if (ld) {
  const terms = JSON.parse(ld.dataset.terms);
  const draw = () => {
    const on = terms.filter((t) => $(`input[value="${t.months}"]`, ld).checked), total = Math.max(0, num($('#ld-amount').value)), each = on.length ? total / on.length : 0, out = $('#ld-out'), top = Math.max(...on.map((t) => t.months), 1);
    out.replaceChildren(...on.map((t) => {
      const d = new Date(), day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + t.months); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
      const li = document.createElement('li'), bar = document.createElement('i'), b = document.createElement('b'), s = document.createElement('span');
      bar.style.width = `${Math.max(4, t.months / top * 100)}%`; b.textContent = usd(each);
      s.textContent = each < t.minimum ? `below the ${usd(t.minimum)} minimum for this term` : `free around ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`;
      li.classList.toggle('low', each < t.minimum); li.append(b, s, bar); return li;
    }));
    if (!on.length) { const li = document.createElement('li'); li.textContent = 'Choose at least one term.'; out.append(li); }
  };
  ld.addEventListener('input', draw); draw();
}
const ht = $('#health-tool');
if (ht) {
  const warn = Number(ht.dataset.warn), sale = Number(ht.dataset.sale);
  const draw = () => {
    const owe = num($('#ht-owe').value), worth = num($('#ht-worth').value), fall = Number($('#ht-fall').value), [b, s] = $('#ht-out').children;
    $('#ht-pct').textContent = `${fall}%`;
    if (owe <= 0 || worth <= 0) { b.textContent = 'No result'; s.textContent = 'Enter both amounts above zero.'; return; }
    const now = worth * (1 - fall / 100), level = now / owe * 100, state = level <= sale ? 'sale' : level <= warn ? 'warn' : 'fine';
    b.textContent = `${Math.round(level)}%`; ht.dataset.state = state;
    const room = (1 - sale * owe / 100 / now) * 100;
    s.textContent = { fine: `Healthy. A further fall of ${pct(room)} would reach the sale level.`, warn: `Warning. You would have ${ht.dataset.hours} hours to add crypto or repay part of the loan.`, sale: 'Crypto may be sold to repay the loan.' }[state];
    $('#ht-pin').style.left = `${Math.min(100, Math.max(0, (level - 80) / 1.2))}%`; $('.scale', ht).style.setProperty('--sale', `${(sale - 80) / 1.2}%`); $('.scale', ht).style.setProperty('--warn', `${(warn - 80) / 1.2}%`);
  };
  ht.addEventListener('input', draw); draw();
}
const pf = $('#finder');
if (pf) {
  const list = JSON.parse(pf.dataset.plans), el = (t, x) => { const e = document.createElement(t); e.textContent = x; return e; };
  pf.addEventListener('change', () => {
    const v = Object.fromEntries(new FormData(pf)), out = $('#found');
    if (v.loss === 'no') return out.replaceChildren(el('h2', 'None of these plans'), el('p', 'Money you need for bills or debts should not be invested in crypto. Keeping it in an insured bank account, or paying off debt, is usually the safer choice.'));
    if (!v.when || !v.loss || !v.way) return out.replaceChildren(el('h2', 'Keep going'), el('p', 'Answer all three questions to see plans.'));
    const hit = list.filter((p) => p.months <= Number(v.when) && (v.way === 'any' || p.fixed === (v.way === 'fixed'))).sort((a, b) => b.months - a.months);
    if (!hit.length) return out.replaceChildren(el('h2', 'No plan matches'), el('p', 'Every plan of this kind locks money for longer than you can leave it. A shorter time, or keeping the money in a bank, may suit you better.'));
    const ul = document.createElement('ul'); ul.className = 'list';
    for (const p of hit) { const li = document.createElement('li'); li.append(el('b', p.name), el('span', `Minimum ${usd(p.minimum)}`)); ul.append(li); }
    out.replaceChildren(el('h2', hit.length === 1 ? 'One plan fits your timing' : `${hit.length} plans fit your timing`), ul, el('p', v.loss === 'some' ? 'You said a large fall would hurt. Consider a smaller amount than you first had in mind. All of these can lose money.' : 'All of these can lose money. Read the risks before choosing.'));
  });
}
$('#gl-find')?.addEventListener('input', (e) => {
  const q = e.target.value.trim().toLowerCase(); let n = 0;
  for (const d of document.querySelectorAll('#gl > div')) { d.hidden = !d.textContent.toLowerCase().includes(q); n += !d.hidden; }
  $('#gl-none').hidden = n > 0;
});
const cv = $('#convert');
let recount;
if (cv) {
  const fx = JSON.parse(cv.dataset.fx); recount = () => {
    const c = $('#cv-coin').value, m = $('#cv-money').value, n = Math.max(0, num($('#cv-amount').value)), v = n * JSON.parse(cv.dataset.prices)[c] * fx[m], [b, s] = $('#cv-out').children;
    b.textContent = new Intl.NumberFormat('en-US', { maximumFractionDigits: v < 10 ? 4 : v < 1e4 ? 2 : 0 }).format(v); s.textContent = `${m} for ${n} ${c}`;
  };
  cv.addEventListener('input', recount); recount();
}
if ($('[data-live]')) {
  const show = (n) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: n < 10 ? 4 : 2 }).format(n);
  const pull = async () => {
    if (document.hidden) return;
    try {
      const d = await (await fetch('/market.json')).json(); if (!d.coins.length) return;
      for (const c of d.coins) for (const row of document.querySelectorAll(`[data-coin="${c.sym}"]`)) {
        const p = $('[data-price]', row), t = show(c.price), mv = $('[data-move]', row);
        if (p.textContent !== t) { const up = num(t) > num(p.textContent); p.textContent = t; p.classList.remove('rose', 'fell'); void p.offsetWidth; p.classList.add(up ? 'rose' : 'fell'); }
        if (c.change != null) { mv.className = `move ${c.change < 0 ? 'down' : 'up'}`; mv.textContent = `${c.change < 0 ? '▼' : '▲'} ${Math.abs(c.change).toFixed(2)}%`; }
      }
      for (const e of document.querySelectorAll('[data-at]')) { e.dateTime = d.at; e.textContent = new Date(d.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); }
      if (cv) { cv.dataset.prices = JSON.stringify(Object.fromEntries(d.coins.map((c) => [c.sym, c.price]))); recount(); }
    } catch { /* keep the prices already shown */ }
  };
  setInterval(pull, 60000); document.addEventListener('visibilitychange', pull);
}
const bar = $('#cookie');
if (bar) {
  let seen = true; try { seen = localStorage.getItem('cookie-note') === '1'; } catch { /* storage is off, so do not ask on every page */ }
  bar.hidden = seen;
  $('button', bar).addEventListener('click', () => { bar.hidden = true; try { localStorage.setItem('cookie-note', '1'); } catch { /* fine */ } });
}
const toc = $('.toc');
if (toc) {
  if (matchMedia('(max-width:999px)').matches) toc.open = false;
  const links = [...toc.querySelectorAll('a')], parts = links.map((a) => document.getElementById(a.hash.slice(1)));
  const mark = () => { let i = parts.findLastIndex((p) => p && p.getBoundingClientRect().top < 140); if (i < 0) i = 0; links.forEach((a, k) => a.classList.toggle('now', k === i)); };
  addEventListener('scroll', mark, { passive: true }); mark();
}
const drops = document.querySelectorAll('.top details');
const shut = (but) => { if (matchMedia('(min-width:941px)').matches) for (const d of drops) if (d !== but) d.open = false; };
document.addEventListener('click', (e) => shut(e.target.closest('.top details')));
document.addEventListener('keydown', (e) => { if (e.key !== 'Escape') return; const d = $('.top details[open]'); if (d) { d.open = false; $('summary', d).focus(); } });
const kind = document.querySelectorAll('input[type=radio][name=kind]');
if (kind.length) { const c = $('.only-company'); const f = () => { const on = $('input[name=kind]:checked').value === 'company'; c.hidden = !on; $('input', c).required = on; }; kind.forEach((k) => k.addEventListener('change', f)); f(); }
$('#csv-file')?.addEventListener('change', async (e) => { const f = e.target.files[0]; if (f) $('textarea[name=csv]').value = await f.text(); });

const open = $('#chat-open'), chat = $('#chat');
if (open) {
  const log = $('#chat-log'), form = $('#chat-form'); let timer, seen = '';
  const line = (cls, who, body) => { const p = document.createElement('p'); p.className = cls; const s = document.createElement('small'); s.textContent = who; p.append(s, body); log.append(p); };
  const show = (d) => {
    const k = JSON.stringify(d); if (k === seen) return; seen = k; log.replaceChildren();
    if (!d.messages.length) line('team', 'Whitmore', 'Hello. Ask us anything about plans, loans or your account.');
    for (const m of d.messages) line(m.from, { you: 'You', ai: 'AI assistant', team: 'Whitmore team' }[m.from], m.body);
    if (d.messages.at(-1)?.from === 'you') line('wait', '', 'We have your message. A reply will appear here.');
    $('#chat-who').hidden = d.messages.length > 0 && !d.closed; log.scrollTop = log.scrollHeight;
  };
  const load = () => fetch('/chat').then((r) => r.json()).then(show).catch(() => {});
  const set = (on) => { chat.hidden = !on; open.setAttribute('aria-expanded', on); clearInterval(timer); if (on) { load(); timer = setInterval(load, 4000); form.message.focus(); } else open.focus(); };
  open.addEventListener('click', () => set(chat.hidden)); $('#chat-close').addEventListener('click', () => set(false));
  chat.addEventListener('keydown', (e) => { if (e.key === 'Escape') set(false); });
  form.message.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
  form.addEventListener('submit', async (e) => {
    e.preventDefault(); const b = $('button', form); b.disabled = true;
    try {
      const r = await fetch('/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message: form.message.value, name: $('[name=name]', form).value, email: form.email.value }) });
      const d = r.headers.get('content-type')?.includes('json') ? await r.json() : { error: await r.text() };
      if (r.ok) { form.message.value = ''; show(d); } else line('wait bad', '', d.error);
    } catch { line('wait bad', '', 'Your message was not sent. Check your connection and try again.'); }
    log.scrollTop = log.scrollHeight; b.disabled = false;
  });
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
let ask; const inst = $('#install');
addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); ask = e; if (inst) inst.hidden = false; });
inst?.addEventListener('click', () => ask?.prompt());
