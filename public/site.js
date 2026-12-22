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
    $('.fine', lt).textContent = ok ? 'The interest rate is an example you can change, not an offer. Assumes one repayment at the end, a warning at 130% security and a sale at 115%.' : `${p.name} loans run from ${usd(p.min)} to ${usd(p.max)}.`;
    put('security', usd(a * p.security / 100)); put('fall', `${Math.round((1 - 115 / p.security) * 100)}%`);
    put('interest', usd(a * Math.max(0, num(lt.rate.value)) / 100 * p.months / 12)); put('fee', usd(a * Number(lt.dataset.fee) / 100));
    $('.owed', lt).style.width = `${10000 / p.security}%`;
  };
  lt.addEventListener('input', draw); draw();
}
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
