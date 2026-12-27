// The board of deals: drag a card to another stage. The server decides whether it may go there. Without a mouse, the form on each card does the same.
const said = document.querySelector('#board-said'); let held = null;
for (const c of document.querySelectorAll('.deal-board [data-deal]')) {
  c.addEventListener('dragstart', (e) => { held = c; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', c.dataset.deal); c.classList.add('held'); });
  c.addEventListener('dragend', () => { c.classList.remove('held'); held = null; });
}
const count = (s) => { s.querySelector('h2 small').textContent = s.querySelectorAll('[data-deal]').length; };
for (const s of document.querySelectorAll('.deal-board [data-stage]')) {
  s.addEventListener('dragover', (e) => { if (held) { e.preventDefault(); s.classList.add('over'); } });
  s.addEventListener('dragleave', (e) => { if (!s.contains(e.relatedTarget)) s.classList.remove('over'); });
  s.addEventListener('drop', async (e) => {
    e.preventDefault(); s.classList.remove('over'); const c = held, from = c?.closest('[data-stage]'); if (!c || from === s) return;
    const why = s.dataset.stage === 'closed' ? 'Closed on the board' : ''; said.hidden = true;
    try {
      const r = await fetch(`/admin/crm/deals/${c.dataset.deal}`, { method: 'POST', headers: { 'x-ajax': '1' }, body: new URLSearchParams({ do: 'move', stage: s.dataset.stage, why }) });
      if (r.redirected) { location.href = '/admin/login'; return; }
      const d = await r.json(); if (!r.ok) throw new Error(d.error);
      s.querySelector('ul').prepend(c); count(s); count(from); const pick = c.querySelector('select'); if ([...pick.options].some((o) => o.value === s.dataset.stage)) pick.value = s.dataset.stage;
    } catch (err) { said.textContent = err.message || 'Could not reach the server.'; said.hidden = false; said.scrollIntoView({ block: 'center' }); }
  });
}
