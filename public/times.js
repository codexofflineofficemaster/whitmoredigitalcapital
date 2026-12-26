// Shows times in the visitor's own time zone, and turns the list of free times into a day picker.
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone, nice = zone?.replace(/_/g, ' ');
for (const i of document.querySelectorAll('input.zone')) i.value = zone || '';
const clock = (d) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
for (const t of document.querySelectorAll('time[data-local]')) { const d = new Date(t.dateTime); t.textContent = `${d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).replace(',', '')}, ${clock(d)} (${nice})`; }
const box = document.querySelector('#times');
if (box) {
  const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const days = new Map();
  for (const label of box.querySelectorAll('.slots label')) {
    const d = new Date(label.firstElementChild.value), key = d.toDateString();
    label.lastElementChild.textContent = clock(d);
    if (!days.has(key)) days.set(key, { d, labels: [] });
    days.get(key).labels.push(label);
  }
  const strip = make('div', 'days'), slots = make('div', 'slots');
  strip.setAttribute('role', 'group'); strip.setAttribute('aria-label', 'Day');
  const show = (day, but) => { for (const b of strip.children) b.setAttribute('aria-pressed', b === but); slots.replaceChildren(...day.labels); };
  let open = null;
  for (const day of days.values()) {
    const b = make('button'); b.type = 'button';
    b.append(make('small', '', day.d.toLocaleDateString('en-GB', { weekday: 'short' })), make('b', '', String(day.d.getDate())), make('small', '', day.d.toLocaleDateString('en-GB', { month: 'short' })));
    b.setAttribute('aria-label', day.d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }));
    // Going to another day drops the time chosen on this one, so a hidden choice is never sent.
    b.addEventListener('click', () => { for (const i of slots.querySelectorAll('input:checked')) i.checked = false; show(day, b); });
    strip.append(b);
    if (!open || day.labels.some((l) => l.firstElementChild.checked)) open = [day, b];
  }
  box.querySelector('.zone-note').textContent = `Times are shown in your time zone: ${nice}.`;
  for (const d of box.querySelectorAll('details')) d.remove();
  box.append(strip, slots); show(...open);
}
