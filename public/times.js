// Shows times in the visitor's own time zone.
const zone = Intl.DateTimeFormat().resolvedOptions().timeZone, nice = zone?.replace(/_/g, ' ');
for (const i of document.querySelectorAll('input.zone')) i.value = zone || '';
const clock = (d) => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
for (const t of document.querySelectorAll('time[data-local]')) { const d = new Date(t.dateTime); t.textContent = `${d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).replace(',', '')}, ${clock(d)} (${nice})`; }
