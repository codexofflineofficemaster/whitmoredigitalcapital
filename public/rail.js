// The side menu: groups that open and close, pinned pages and "Find a page". It runs before the page is drawn, so the menu does not jump.
{
  const $ = (s, r = document) => r.querySelector(s), rail = $('#rail'), nav = $('nav', rail), admin = document.body.classList.contains('admin');
  const read = (k, none) => { try { return JSON.parse(localStorage.getItem(k)) || none; } catch { return none; } }; // storage may be off
  const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* the menu still works, it only forgets */ } };
  const el = (t, cls, text) => { const e = document.createElement(t); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const links = [...nav.querySelectorAll('a')], label = (a) => $('span', a).textContent;

  // ---- Groups. What the person opened or closed is remembered, and the group of the page being shown always starts open.
  const key = `menu-${admin ? 'admin' : 'account'}`, kept = read(key, {});
  for (const g of nav.querySelectorAll('details')) {
    const name = g.dataset.group;
    if (name in kept && !$('[aria-current]', g)) g.open = kept[name];
    $('summary', g).addEventListener('click', () => { kept[name] = !g.open; write(key, kept); });
  }

  if (admin) {
    // ---- "How this works". Whoever hid the box of a page keeps it hidden there. The class is set before the box is drawn.
    const page = document.body.dataset.help;
    if (page) {
      let hid = read('help-hidden', []); if (!Array.isArray(hid)) hid = [];
      const draw = () => document.body.classList.toggle('no-how', hid.includes(page)); draw();
      document.addEventListener('DOMContentLoaded', () => {
        const off = $('#how-off'), on = $('#how-on'), turn = (hide) => { hid = hid.filter((x) => x !== page); if (hide) hid.push(page); write('help-hidden', hid); draw(); (hide ? on : off).focus(); };
        off.addEventListener('click', () => turn(true)); on.addEventListener('click', () => turn(false)); on.hidden = false;
      });
    }

    // ---- Pinned pages. A page the person may no longer open has no link in the menu, so it is not shown here either.
    let pins = read('menu-pins', []); if (!Array.isArray(pins)) pins = [];
    const box = el('section', 'pinned'); box.setAttribute('aria-label', 'Pinned pages');
    const drawPins = () => {
      const own = pins.map((u) => links.find((a) => a.getAttribute('href') === u)).filter(Boolean);
      box.replaceChildren(el('h2', '', 'Pinned'), ...own.map((a) => a.cloneNode(true))); box.hidden = !own.length;
    };
    nav.prepend(box); drawPins();
    // The button is further down the page than this script.
    document.addEventListener('DOMContentLoaded', () => {
      const pin = $('#pin'); if (!pin) return;
      const { page, name } = pin.dataset, show = () => { const on = pins.includes(page); pin.setAttribute('aria-pressed', on); pin.setAttribute('aria-label', `Pin ${name} to the menu`); pin.title = on ? `Unpin ${name}` : `Pin ${name} to the top of the menu`; };
      show(); pin.hidden = false;
      pin.addEventListener('click', () => { pins = pins.includes(page) ? pins.filter((u) => u !== page) : [...pins, page]; write('menu-pins', pins); show(); drawPins(); });
    });

    // ---- Find a page, by its name, its group or other words for it.
    const field = $('#find-page'), found = el('div'); found.id = 'found'; found.hidden = true; nav.prepend(found); field.parentElement.hidden = false;
    const pages = links.map((a) => { const g = a.closest('details')?.dataset.group || ''; return { a, g, name: label(a).toLowerCase(), all: `${label(a)} ${g} ${a.dataset.find || ''}`.toLowerCase() }; });
    // People and tickets are looked up on their own pages, for someone who may open those.
    const LOOK = [['/admin/customers', 'Look for a customer'], ['/admin/tickets', 'Look for a ticket']];
    const rank = (p, q) => (p.name.startsWith(q) ? 0 : p.name.includes(q) ? 1 : 2);
    const search = () => {
      const typed = field.value.trim(), q = typed.toLowerCase(), words = q.split(/\s+/);
      rail.classList.toggle('finding', !!q); found.hidden = !q; if (!q) return void found.replaceChildren();
      const hits = pages.filter((p) => words.every((w) => p.all.includes(w))).sort((x, y) => rank(x, q) - rank(y, q)).map((p) => { const a = p.a.cloneNode(true); if (p.g) $('span', a).append(el('small', '', p.g)); return a; });
      const looks = LOOK.map(([u, t]) => { const from = links.find((a) => a.getAttribute('href') === u); if (!from) return null; const a = from.cloneNode(true); a.href = `${u}?q=${encodeURIComponent(typed)}`; a.removeAttribute('aria-current'); $('.count', a)?.remove(); $('span', a).replaceChildren(t, el('small', '', `“${typed}”`)); return a; }).filter(Boolean);
      const status = el('p', '', hits.length ? `${hits.length} ${hits.length === 1 ? 'page' : 'pages'}` : 'No page has that name.'); status.setAttribute('role', 'status');
      found.replaceChildren(status, ...hits, ...looks); $('a', found)?.classList.add('first'); nav.scrollTop = 0;
    };
    const clear = () => { field.value = ''; search(); };
    field.addEventListener('input', search);
    field.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); $('a', found)?.click(); }
      if (e.key === 'ArrowDown') { e.preventDefault(); $('a', found)?.focus(); }
      if (e.key === 'Escape' && field.value) { e.stopPropagation(); e.preventDefault(); clear(); }
    });
    found.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); clear(); field.focus(); return; }
      const by = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (!by) return;
      e.preventDefault(); const all = [...found.querySelectorAll('a')], i = all.indexOf(document.activeElement) + by; (i < 0 ? field : all[Math.min(i, all.length - 1)]).focus();
    });
    // "/" or Ctrl+K goes to the box from anywhere, but never while someone is writing.
    document.addEventListener('keydown', (e) => {
      const slash = e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target.closest('input,textarea,select,[contenteditable]'), k = (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'k' && !e.target.closest('[contenteditable]');
      if (!slash && !k) return;
      e.preventDefault(); if (getComputedStyle(rail).visibility === 'hidden') $('#rail-open').click(); field.focus(); field.select();
    });
    // The browser can put back what was typed when someone returns to a page.
    addEventListener('pageshow', () => { if (field.value) clear(); });
  }
}
