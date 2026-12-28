/** Admin pages for sales and marketing: enquiries, calls, webinars, reviews, channels and email series. */
import { h, raw, when, date } from './html.js';
import { field, area, select, note } from './views.js';
import { all, one, run, now, setting, setSetting, audit } from './db.js';
import { need, limit } from './auth.js';
import { card, bars } from './panel.js';
import { checkClaims } from './claims.js';
import { compose, fill } from './mail.js';
import { isEmail } from './public.js';
import { csv, download } from './admin-more.js';
import { SITE_URL } from './env.js';
import { ref } from './tickets.js';
import { switched, syncLeads } from './crm.js';
import { STAGES, LEAD_KINDS, getLead, leadFrom, log, addTask, becameCustomer, deleteLead, cleanName } from './sales.js';
import { CHANNELS, HEARD, KINDS, channelReport, touch } from './sources.js';
import { office, speak, wall, moment, workday, ZONES } from './worktime.js';
import { hosts, hours, callsOn, getCall, cancelCall, callOutcome, freeTimes } from './calls.js';
import { SERIES, steps, isLive, seriesBlocked, vars, hello } from './series.js';
import * as W from './webinars.js';
import { tell } from './signals.js';
import { calendarNote } from './content-web.js';
import { HOLD, score } from './reviews.js';

const DUE = "due<=strftime('%Y-%m-%dT%H:%M:%fZ','now')";
/** Numbers beside the menu. */
export const SALES_COUNT = {
  '/admin/sales': `SELECT count(*) n FROM sales_tasks WHERE done IS NULL AND ${DUE}`,
  '/admin/calls': "SELECT count(*) n FROM sales_calls WHERE status='booked' AND starts<strftime('%Y-%m-%dT%H:%M:%fZ','now')",
  '/admin/reviews': "SELECT count(*) n FROM sales_reviews WHERE status='waiting'",
};
const team = () => all('SELECT id,name FROM admins WHERE disabled=0 ORDER BY name');
const nameOf = (id) => (id && one('SELECT name FROM admins WHERE id=?', id)?.name) || '';
const tasks = (where, ...a) => all(`SELECT t.*,l.name lead FROM sales_tasks t JOIN sales_leads l ON l.id=t.lead_id WHERE t.done IS NULL AND ${where} ORDER BY t.due LIMIT 50`, ...a);
const day = (iso) => wall(iso, office()).slice(0, 10);
const taskList = (list, back) => h`<ul class="todo-tasks">${list.map((t) => h`<li class="${t.due <= now() ? 'late' : ''}"><div><a href="/admin/sales/${t.lead_id}">${t.lead}</a> ${t.title}<small>${day(t.due) < day(now()) ? 'Was due' : 'Due'} ${date(t.due)}${(t.owner || '') && `, ${nameOf(t.owner)}`}</small></div><form method="post" action="/admin/sales/tasks/${t.id}"><input type="hidden" name="back" value="${back}"><button class="btn small plain">Done</button></form></li>`)}</ul>`;
/** For the overview: what this person should do today. */
export function salesToday(admin) {
  const due = tasks("t.due<=? AND (t.owner IS NULL OR t.owner=?)", now(), admin.id), calls = all("SELECT c.*,l.name FROM sales_calls c JOIN sales_leads l ON l.id=c.lead_id WHERE c.status='booked' AND c.starts>? ORDER BY c.starts LIMIT 3", now());
  return card('Sales', h`${due.length ? taskList(due.slice(0, 5), '/admin') : h`<p>No follow-ups are due.</p>`}${calls.length > 0 && h`<ul class="list">${calls.map((c) => h`<li><a href="/admin/sales/${c.lead_id}">${c.name}</a><span>${speak(c.starts, office())}</span></li>`)}</ul>`}`, { more: h`<a href="/admin/sales">Enquiries</a>` });
}
const httpsOnly = (s) => !s || /^https:\/\/[^\s<>"']+$/.test(s);

export function adminSales(admin, { show, table, stopped }) {
  const may = need('sales'), text = (req, k, n = 200) => String(req.body[k] || '').trim().slice(0, n);

  // ---- Enquiries
  const enquiries = (req, msg, v = {}) => {
    const s = req.query.stage in STAGES ? req.query.stage : '', q = String(req.query.q || '').trim(), n = Object.fromEntries(all('SELECT stage,count(*) n FROM sales_leads GROUP BY stage').map((x) => [x.stage, x.n]));
    const where = q ? 'l.name LIKE ? OR l.email LIKE ? OR l.company LIKE ?' : s ? 'l.stage=?' : "l.stage<>'closed'", list = all(`SELECT l.*,(SELECT min(due) FROM sales_tasks WHERE lead_id=l.id AND done IS NULL) due FROM sales_leads l WHERE ${where} ORDER BY due IS NULL,due,l.updated DESC LIMIT 300`, ...(q ? [`%${q}%`, `%${q}%`, `%${q}%`] : s ? [s] : [])), due = tasks('t.due<=?', now());
    return show(req, 'Enquiries', h`<p class="intro">Everyone who asks about plans or loans, or books a call, is added here by itself.</p>${due.length > 0 && card(`Follow-ups due (${due.length})`, taskList(due, '/admin/sales'))}
<div class="bar"><nav class="seg" aria-label="Stage"><a href="/admin/sales" ${raw(!s && !q ? 'aria-current="page"' : '')}>All open</a>${Object.entries(STAGES).map(([k, t]) => h`<a href="?stage=${k}" ${raw(s === k && !q ? 'aria-current="page"' : '')}>${t} ${n[k] || 0}</a>`)}</nav><form class="find"><input name="q" aria-label="Search enquiries" placeholder="Name, email or company" value="${q}"><button class="btn small">Search</button></form></div>
${table(['Name', 'Stage', 'About', 'Came from', 'Next follow-up', 'Handled by'], list.map((l) => [h`<a href="/admin/sales/${l.id}">${l.name}</a><br><small>${l.company || l.email}</small>`, STAGES[l.stage], l.interest || '', CHANNELS[l.channel], l.due ? h`<span class="${l.due <= now() ? 'late tag' : ''}">${date(l.due)}</span>` : 'None', nameOf(l.owner)]), q ? 'Nobody matches that search.' : 'Nobody here yet.')}
<details class="edit" data-new ${raw(msg ? 'open' : '')}><summary>Add someone by hand</summary><form method="post" action="/admin/sales" class="form"><p>For people who called or met you and asked to be contacted. They are not added to the newsletter.</p><div class="form cols">${field('Name', 'name', { value: v.name, attrs: 'maxlength="80"' })}${field('Email', 'email', { type: 'email', value: v.email })}${field('Phone', 'phone', { value: v.phone, optional: true, attrs: 'maxlength="24"' })}${field('Company', 'company', { value: v.company, optional: true, attrs: 'maxlength="120"' })}${select('Who they are', 'kind', Object.entries(LEAD_KINDS), v.kind)}${select('Came from', 'channel', Object.entries(CHANNELS), v.channel || 'direct')}</div>${field('What they want', 'interest', { value: v.interest, optional: true, attrs: 'maxlength="120"' })}<button class="btn">Add</button></form></details>`, msg, h`<a class="btn plain" href="/admin/sales/export">Download as a spreadsheet</a>`);
  };
  // After the switch, the customer records are the only working list. Old links still lead to the right person.
  admin.use('/sales', (req, res, next) => {
    if (!switched() || !req.admin.can('sales')) return next();
    const id = req.path.match(/^\/(\d+)$/)?.[1], from = req.path.startsWith('/from-ticket/');
    if (id) { syncLeads(); const r = one('SELECT person_id FROM crm_refs WHERE lead_id=?', Number(id)); return res.redirect(303, r ? `/admin/crm/people/${r.person_id}` : '/admin/crm'); }
    return from ? next() : res.redirect(303, '/admin/crm/deals');
  });
  admin.get('/sales', may, (req, res) => res.send(enquiries(req)));
  admin.get('/sales/export', may, (req, res) => { audit(req.admin, 'Exported enquiries'); download(res, `whitmore-enquiries-${now().slice(0, 10)}.csv`, 'text/csv; charset=utf-8', csv([['name', 'email', 'phone', 'company', 'type', 'about', 'stage', 'came from', 'campaign', 'said they heard of us through', 'handled by', 'first contact', 'last change'], ...all('SELECT * FROM sales_leads ORDER BY id').map((l) => [l.name, l.email, l.phone, l.company, LEAD_KINDS[l.kind], l.interest, STAGES[l.stage], CHANNELS[l.channel], l.campaign, HEARD[l.heard] || '', nameOf(l.owner), l.created, l.updated])])); });
  admin.post('/sales', may, (req, res) => {
    const b = req.body, name = cleanName(b.name);
    if (!name || !isEmail(b.email)) return res.status(400).send(enquiries(req, note('bad', 'Give a name and a valid email address.'), b));
    const src = { channel: Object.hasOwn(CHANNELS, b.channel) ? b.channel : 'direct', campaign: '' };
    const r = leadFrom({ email: b.email, name, company: text(req, 'company', 120) || null, phone: text(req, 'phone', 24) || null, kind: b.kind, interest: text(req, 'interest', 120) || null, src, event: 'Added by hand.', adminId: req.admin.id, task: 'Get in touch' });
    if (r.fresh) { touch('enquiry', src, { leadId: r.id }); audit(req.admin, 'Added an enquiry', `Enquiry ${r.id}`); }
    return res.redirect(`/admin/sales/${r.id}`);
  });
  admin.post('/sales/from-ticket/:id', may, need('tickets'), (req, res) => {
    const t = one('SELECT * FROM tickets WHERE id=?', Number(req.params.id) || 0);
    if (!t || !isEmail(t.email) || t.category === 'complaint') return res.redirect('/admin/tickets');
    const old = one('SELECT id FROM sales_leads WHERE email=?', t.email.toLowerCase());
    if (old) return res.redirect(`/admin/sales/${old.id}`);
    const src = { channel: 'direct', campaign: '' }, r = leadFrom({ email: t.email, name: cleanName(t.name) || 'Not given', interest: null, customerId: t.customer_id, src, event: 'Added from a conversation.', adminId: req.admin.id, ticketId: t.id, task: 'Follow up the conversation' });
    touch('enquiry', src, { leadId: r.id, customerId: t.customer_id }); audit(req.admin, 'Added an enquiry', `From ${ref(t.id)}`);
    return res.redirect(`/admin/sales/${r.id}`);
  });
  admin.post('/sales/tasks/:id', may, (req, res) => {
    const t = one('SELECT * FROM sales_tasks WHERE id=? AND done IS NULL', Number(req.params.id) || 0);
    if (t) { run('UPDATE sales_tasks SET done=? WHERE id=?', now(), t.id); log(t.lead_id, `Follow-up done: ${t.title}`, { adminId: req.admin.id }); }
    res.redirect(/^\/admin(\/sales(\/\d+)?)?$/.test(req.body.back || '') ? req.body.back : '/admin/sales');
  });
  const leadPage = (req, l, msg) => {
    const events = all('SELECT e.*,a.name who FROM sales_events e LEFT JOIN admins a ON a.id=e.admin_id WHERE e.lead_id=? ORDER BY e.id DESC LIMIT 300', l.id), open = tasks('t.lead_id=?', l.id), calls = all('SELECT * FROM sales_calls WHERE lead_id=? ORDER BY starts DESC', l.id), talks = req.admin.can('tickets') ? all("SELECT * FROM tickets WHERE lower(email)=? AND category<>'complaint' ORDER BY id DESC LIMIT 20", l.email) : [], CS = { booked: 'Booked', cancelled: 'Cancelled', done: 'Took place', missed: 'Missed' };
    return show(req, l.name, h`<div class="grid2"><div>${card('Follow-ups', h`${open.length ? taskList(open, `/admin/sales/${l.id}`) : h`<p>Nothing is planned.</p>`}<form method="post" action="/admin/sales/${l.id}" class="bar"><input type="hidden" name="do" value="task">${field('What to do', 'title', { attrs: 'maxlength="200"' })}${field('On', 'due', { type: 'date', value: day(workday(1)) })}${select('Who', 'owner', [['', 'Whoever handles this'], ...team().map((a) => [a.id, a.name])], '')}<button class="btn small">Add</button></form>`)}
${card('History', h`<form method="post" action="/admin/sales/${l.id}" class="form"><input type="hidden" name="do" value="note">${area('Add a note', 'body', '', { rows: 2, hint: 'Only your team can see it.' })}<button class="btn small">Save note</button></form><ul class="trail-log">${events.map((e) => h`<li class="${e.note ? 'said' : ''}">${e.body} ${e.ticket_id && req.admin.can('tickets') && h`<a href="/admin/tickets/${e.ticket_id}">${ref(e.ticket_id)}</a>`}<small>${e.who || 'By itself'}, ${when(e.created)}</small></li>`)}</ul>`)}</div>
<div>${card('Details', h`<dl class="facts"><div><dt>Email</dt><dd>${l.email}</dd></div><div><dt>Phone</dt><dd>${l.phone || 'Not given'}</dd></div><div><dt>About</dt><dd>${l.interest || 'Not given'}</dd></div><div><dt>Came from</dt><dd>${CHANNELS[l.channel]}${l.campaign && `, ${l.campaign}`}</dd></div>${l.heard && h`<div><dt>Heard of us through</dt><dd>${HEARD[l.heard]}</dd></div>`}<div><dt>First contact</dt><dd>${when(l.created)}</dd></div></dl>
<form method="post" action="/admin/sales/${l.id}" class="form"><input type="hidden" name="do" value="save">${select('Stage', 'stage', Object.entries(STAGES), l.stage)}${select('Handled by', 'owner', [['', 'Nobody yet'], ...team().map((a) => [a.id, a.name])], l.owner ?? '')}${select('Who they are', 'kind', Object.entries(LEAD_KINDS), l.kind)}${field('Company', 'company', { value: l.company, optional: true, attrs: 'maxlength="120"' })}${field('Phone', 'phone', { value: l.phone, optional: true, attrs: 'maxlength="24"' })}<button class="btn">Save</button></form>`)}
${calls.length > 0 && card('Calls', h`<ul class="list">${calls.map((c) => h`<li>${speak(c.starts, office())}<span>${CS[c.status]}</span></li>`)}</ul>`, { more: h`<a href="/admin/calls">All calls</a>` })}
${talks.length > 0 && card('Conversations', h`<ul class="list">${talks.map((t) => h`<li><a href="/admin/tickets/${t.id}">${t.subject}</a><span>${ref(t.id)}</span></li>`)}</ul>`)}
${card('Delete', h`<p>Removes this person from enquiries, with their calls, notes, webinar places and email series. Conversations and any account stay.</p><form method="post" action="/admin/sales/${l.id}" class="form"><input type="hidden" name="do" value="delete"><label class="check"><input type="checkbox" name="sure" required> <span>I understand that this cannot be undone.</span></label><button class="btn small danger">Delete</button></form>`)}</div></div>`, msg, h`${l.customer_id && req.admin.can('customers') && h`<a class="btn plain" href="/admin/customers/${l.customer_id}">Open customer</a>`}${req.admin.can('tickets') && h`<a class="btn" href="/admin/write?lead=${l.id}">Write to them</a>`}`);
  };
  const lead = (req, res, next) => { req.lead = getLead(req.params.id); return req.lead ? next() : res.status(404).send(show(req, 'Enquiry not found', h`<p><a href="/admin/sales">All enquiries</a></p>`)); };
  admin.get('/sales/:id', may, lead, (req, res) => res.send(leadPage(req, req.lead)));
  admin.post('/sales/:id', may, lead, (req, res) => {
    const l = req.lead, b = req.body, back = `/admin/sales/${l.id}?ok=1`, bad = (t) => res.status(400).send(leadPage(req, l, note('bad', t))), person = (v) => (team().some((a) => a.id === Number(v)) ? Number(v) : null);
    if (b.do === 'note') { if (!text(req, 'body')) return bad('Write a note first.'); log(l.id, text(req, 'body', 4000), { note: 1, adminId: req.admin.id }); return res.redirect(back); }
    if (b.do === 'task') { const due = moment(`${b.due}T09:00`, office()); if (!text(req, 'title') || !due) return bad('Say what to do, and choose a day.'); addTask(l.id, text(req, 'title'), due, person(b.owner)); return res.redirect(back); }
    if (b.do === 'delete') { if (!b.sure) return bad('Tick the box first.'); deleteLead(l, req.admin); return res.redirect('/admin/sales?gone=1'); }
    if (b.do !== 'save' || !(b.stage in STAGES) || !(b.kind in LEAD_KINDS)) return bad('Nothing was changed.');
    run('UPDATE sales_leads SET owner=?,kind=?,company=?,phone=? WHERE id=?', person(b.owner), b.kind, text(req, 'company', 120) || null, text(req, 'phone', 24) || null, l.id);
    if (b.stage !== l.stage) {
      run('UPDATE sales_leads SET stage=? WHERE id=?', b.stage, l.id); log(l.id, `Stage: ${STAGES[b.stage]}.`, { adminId: req.admin.id });
      if (b.stage === 'customer') becameCustomer({ leadId: l.id, customerId: l.customer_id });
      if (b.stage === 'closed') run('UPDATE sales_tasks SET done=? WHERE lead_id=? AND done IS NULL', now(), l.id);
    }
    if (person(b.owner) !== l.owner) log(l.id, person(b.owner) ? `Handled by ${nameOf(person(b.owner))}.` : 'Handled by nobody.', { adminId: req.admin.id });
    audit(req.admin, 'Changed an enquiry', `Enquiry ${l.id}: ${STAGES[b.stage]}`);
    return res.redirect(back);
  });

  // ---- Calls
  const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const callsPage = (req, msg) => {
    const get = (w) => all(`SELECT c.*,l.name FROM sales_calls c JOIN sales_leads l ON l.id=c.lead_id WHERE ${w}`), before = get(`c.status='booked' AND c.starts<='${now()}' ORDER BY c.starts`), next = get(`c.status='booked' AND c.starts>'${now()}' ORDER BY c.starts LIMIT 200`), week = hours(), free = freeTimes().length;
    const who = (c) => h`<a href="/admin/sales/${c.lead_id}">${c.name}</a><br><small>${c.topic || ''}${c.host && ` With ${nameOf(c.host)}`}</small>`;
    return show(req, 'Calls', h`<p><span class="state ${free ? 'on' : 'off'}">${!callsOn() ? 'Off' : free ? 'Open' : 'No free times'}</span> ${callsOn() ? `People can choose from ${free} free times.` : 'Nobody can book a call right now.'}</p>
${before.length > 0 && card('How did these go?', table(['Time', 'Who', 'Phone', ''], before.map((c) => [speak(c.starts, office()), who(c), c.phone || '', h`<form method="post" action="/admin/calls/${c.id}" class="row"><button class="btn small" name="do" value="done">It took place</button><button class="btn small plain" name="do" value="missed">It did not</button></form>`]), ''))}
${card('Coming up', table(['Time', 'Who', 'Phone', 'Their time zone', ''], next.map((c) => [speak(c.starts, office()), who(c), c.phone || '', c.zone.replace(/_/g, ' '), h`<form method="post" action="/admin/calls/${c.id}"><button class="btn small plain" name="do" value="cancel">Cancel and tell them</button></form>`]), 'No calls are booked.'))}
${card('When people can book', h`<form method="post" action="/admin/calls" class="form">${select('Call booking', 'calls_on', [[1, 'Open'], [0, 'Closed']], setting('calls_on'))}${select('Your time zone', 'calls_zone', ZONES.includes(office()) ? ZONES.map((z) => [z, z.replace(/_/g, ' ')]) : [[office(), office()], ...ZONES.map((z) => [z, z.replace(/_/g, ' ')])], office(), 'Follow-ups and webinars use it too')}<fieldset><legend>Hours for calls</legend><small>Leave both boxes empty on a day without calls.</small><div class="week">${DAYS.map((d, i) => { const [a = '', z = ''] = (week[i + 1] || '').split('-'); return h`<div><span>${d}</span><input type="time" name="from${i + 1}" value="${a}" aria-label="${d}, from"><input type="time" name="to${i + 1}" value="${z}" aria-label="${d}, to"></div>`; })}</div></fieldset>
<div class="form cols">${field('Length of a call, in minutes', 'calls_minutes', { type: 'number', value: setting('calls_minutes'), attrs: 'min="10" max="180"' })}${field('Shortest notice, in hours', 'calls_notice', { type: 'number', value: setting('calls_notice'), attrs: 'min="0" max="720"' })}${field('How many days ahead', 'calls_ahead', { type: 'number', value: setting('calls_ahead'), attrs: 'min="1" max="90"' })}</div>
${area('Days without calls', 'calls_off', setting('calls_off'), { rows: 2, optional: true, hint: 'Holidays, as 2027-01-01, one per line' })}${team().length > 1 && h`<fieldset><legend>Who holds calls</legend><small>Two people can each have a call at the same time. With nobody ticked, the team shares one calendar.</small><div class="checks">${team().map((a) => h`<label class="check"><input type="checkbox" name="calls_host" value="${a.id}" ${raw(hosts().includes(a.id) ? 'checked' : '')}> <span>${a.name}</span></label>`)}</div></fieldset>`}${field('Link to your video room', 'calls_link', { value: setting('calls_link'), optional: true, hint: 'For example from Zoom, Google Meet or Teams. Leave empty to phone people instead.' })}${field('First follow-up after a new question, in working days', 'sales_follow_days', { type: 'number', value: setting('sales_follow_days'), attrs: 'min="1" max="30"' })}<button class="btn">Save</button></form>`)}`, msg, h`<a class="btn plain" href="/book-a-call" target="_blank">See the booking page</a>`);
  };
  admin.get('/calls', may, (req, res) => res.send(callsPage(req)));
  admin.post('/calls', may, (req, res) => {
    const b = req.body, bad = (t) => res.status(400).send(callsPage(req, note('bad', `Not saved. ${t}`))), week = {};
    for (let i = 1; i <= 7; i++) { const a = text(req, `from${i}`, 5), z = text(req, `to${i}`, 5); if (!a && !z) continue; if (![a, z].every((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)) || a >= z) return bad(`Check the hours for ${DAYS[i - 1]}.`); week[i] = `${a}-${z}`; }
    if (!ZONES.includes(b.calls_zone) && b.calls_zone !== office()) return bad('Choose a time zone.');
    const off = text(req, 'calls_off', 4000).split(/[\s,]+/).filter(Boolean);
    if (off.some((d) => !/^\d{4}-\d\d-\d\d$/.test(d) || Number.isNaN(Date.parse(d)))) return bad('Write each day off as 2027-01-01.');
    if (!httpsOnly(text(req, 'calls_link', 400))) return bad('The video link must start with https://');
    for (const [k, low, high] of [['calls_minutes', 10, 180], ['calls_notice', 0, 720], ['calls_ahead', 1, 90], ['sales_follow_days', 1, 30]]) if (!/^\d+$/.test(b[k] || '') || Number(b[k]) < low || Number(b[k]) > high) return bad('One of the numbers is too low or too high.');
    for (const k of ['calls_zone', 'calls_minutes', 'calls_notice', 'calls_ahead', 'calls_link', 'sales_follow_days']) setSetting(k, text(req, k, 400));
    setSetting('calls_hosts', [b.calls_host || []].flat().filter((x) => team().some((a) => a.id === Number(x))).join(',')); setSetting('calls_on', b.calls_on === '0' ? '0' : '1'); setSetting('calls_hours', JSON.stringify(week)); setSetting('calls_off', off.join('\n'));
    audit(req.admin, 'Changed settings', 'call booking'); return res.redirect('/admin/calls?ok=1');
  });
  admin.post('/calls/:id', may, (req, res) => {
    const c = getCall(req.params.id);
    if (c && req.body.do === 'cancel' && c.starts > now()) { if (cancelCall(c, req.admin)) audit(req.admin, 'Cancelled a call', `Call ${c.id}`); } else if (c) callOutcome(c, req.body.do, req.admin);
    res.redirect('/admin/calls?ok=1');
  });

  // ---- Webinars
  admin.get('/webinars', may, (req, res) => res.send(show(req, 'Webinars', h`<p class="intro">Run the session in your own video service. The website shows it, saves places, and sends the link, two reminders and the recording.</p>${table(['Title', 'When', 'State', 'Places'], all('SELECT * FROM sales_webinars ORDER BY starts DESC LIMIT 200').map((w) => [h`<a href="/admin/webinars/${w.id}">${w.title}</a>${w.status === 'open' && !w.join_url && !W.over(w) && h`<br><small>The link to join is missing</small>`}`, speak(w.starts, office()), w.status === 'draft' ? 'Draft' : w.status === 'cancelled' ? 'Cancelled' : W.over(w) ? 'Over' : 'On the website', W.places(w.id).length]), 'No webinars yet.')}`, '', h`<a class="btn" href="/admin/webinars/new">New webinar</a>`)));
  const webinarPage = (req, w, msg) => {
    const list = w.id ? W.places(w.id) : [], live = w.status === 'open', over = w.id && live && W.over(w);
    return show(req, w.id ? w.title : 'New webinar', h`${w.id && w.status !== 'draft' && h`<p>Its page: <a href="/webinars/${w.slug}" target="_blank">${SITE_URL}/webinars/${w.slug}</a></p>`}${w.id && calendarNote(req, 'webinar', w.id)}${w.status === 'cancelled' ? h`<p>This webinar is cancelled. Everyone with a place was told.</p>` : h`<form method="post" action="/admin/webinars/${w.id || 'new'}" class="form">${field('Title', 'title', { value: w.title, attrs: 'maxlength="120"' })}${field('Speaker', 'speaker', { value: w.speaker, attrs: 'maxlength="120"', hint: 'The real name and role of the person who will speak' })}<div class="form cols">${field(`Starts, in the ${office().replace(/_/g, ' ')} time zone`, 'starts', { type: 'datetime-local', value: w.local ?? (w.starts ? wall(w.starts, office()) : '') })}${field('Length in minutes', 'minutes', { type: 'number', value: w.minutes ?? 45, attrs: 'min="10" max="480"' })}</div>${area('What it is about', 'about', w.about || '', { rows: 8, hint: 'Use ## for a heading and - for a list.' })}${field('Link to join', 'join_url', { value: w.join_url, optional: true, hint: 'Sent only to people with a place. It never shows on the website.' })}${field('Link to the recording', 'video_url', { value: w.video_url, optional: true, hint: 'Shows on the page once the session is over.' })}
<div class="row"><button class="btn" name="do" value="${live ? 'save' : 'open'}">${live ? 'Save' : 'Save and put on the website'}</button>${!live && h`<button class="btn plain" name="do" value="save">Save as a draft</button>`}</div>${live && !over && list.length > 0 && h`<p class="fine">If you change the time or the link, everyone with a place gets an email.</p>`}</form>`}
${over && w.video_url && card('Recording', w.video_sent ? h`<p>Sent on ${when(w.video_sent)}.</p>` : h`<form method="post" action="/admin/webinars/${w.id}/do" class="row"><button class="btn" name="do" value="video">Send the recording to ${list.length} ${list.length === 1 ? 'person' : 'people'}</button></form>`)}
${w.id && card(`People with a place (${list.length})`, table(['Name', 'Email', 'Saved'], list.map((s) => [s.name, s.email, when(s.created)]), 'Nobody yet.'))}
${w.id && live && !over && card('Cancel it', h`<form method="post" action="/admin/webinars/${w.id}/do" class="form"><label class="check"><input type="checkbox" name="sure" required> <span>Take it off the website and tell everyone with a place.</span></label><button class="btn small danger" name="do" value="cancel">Cancel the webinar</button></form>`)}
${w.id && w.status === 'draft' && h`<form method="post" action="/admin/webinars/${w.id}/do" class="row"><button class="btn small danger" name="do" value="delete">Delete this draft</button></form>`}`, msg);
  };
  admin.get('/webinars/:id', may, (req, res) => { const w = req.params.id === 'new' ? {} : W.getWebinar(req.params.id); return w ? res.send(webinarPage(req, w)) : res.redirect('/admin/webinars'); });
  admin.post('/webinars/:id', may, (req, res) => {
    const old = req.params.id === 'new' ? null : W.getWebinar(req.params.id), b = req.body;
    if (req.params.id !== 'new' && (!old || old.status === 'cancelled')) return res.redirect('/admin/webinars');
    const w = { title: text(req, 'title', 120), speaker: text(req, 'speaker', 120), about: text(req, 'about', 20000), minutes: Number(b.minutes), starts: moment(String(b.starts || '').slice(0, 16), office()), join_url: text(req, 'join_url', 400), video_url: text(req, 'video_url', 400) };
    const fail = (m) => res.status(400).send(webinarPage(req, { ...old, ...w, starts: old?.starts || now(), local: String(b.starts || '') }, m));
    if (!w.title || !w.speaker || !w.about || !w.starts || !(w.minutes >= 10 && w.minutes <= 480)) return fail(note('bad', 'Fill in the title, speaker, start, length and description.'));
    if (!httpsOnly(w.join_url) || !httpsOnly(w.video_url)) return fail(note('bad', 'Links must start with https://'));
    const wrong = checkClaims(w.title, w.speaker, w.about); if (wrong.length) return fail(stopped(wrong));
    const going = old?.status === 'open' || b.do === 'open', moved = old && old.status === 'open' && old.starts !== w.starts;
    if (going && (moved || old?.status !== 'open') && w.starts < now()) return fail(note('bad', 'Choose a start in the future.'));
    let id = old?.id;
    if (old) run('UPDATE sales_webinars SET title=?,speaker=?,about=?,minutes=?,starts=?,join_url=?,video_url=?,status=? WHERE id=?', w.title, w.speaker, w.about, w.minutes, w.starts, w.join_url, w.video_url, going ? 'open' : 'draft', id);
    else id = Number(run('INSERT INTO sales_webinars(slug,title,speaker,about,minutes,starts,join_url,video_url,status,created) VALUES(?,?,?,?,?,?,?,?,?,?)', W.webinarSlug(w.title), w.title, w.speaker, w.about, w.minutes, w.starts, w.join_url, w.video_url, going ? 'open' : 'draft', now()).lastInsertRowid);
    tell('webinar', id);
    const x = W.getWebinar(id);
    if (moved) { run('UPDATE sales_seats SET day_sent=?,hour_sent=0 WHERE webinar_id=?', Date.parse(x.starts) - Date.now() < 26 * 36e5 ? 1 : 0, id); W.tellEveryone(x, `New time: ${x.title}`, (s) => `**${x.title}** has moved. It now starts on **${speak(x.starts, s.zone)}**.\n\n${W.how(x)}`); }
    else if (old?.status === 'open' && !W.over(x) && old.join_url !== x.join_url && x.join_url) W.tellEveryone(x, `The link to join: ${x.title}`, (s) => `**${x.title}** starts on **${speak(x.starts, s.zone)}**.\n\n${W.how(x)}`);
    audit(req.admin, old ? 'Changed a webinar' : 'Added a webinar', x.title); return res.redirect(`/admin/webinars/${id}?ok=1`);
  });
  admin.post('/webinars/:id/do', may, (req, res) => {
    const w = W.getWebinar(req.params.id), act = req.body.do;
    if (!w) return res.redirect('/admin/webinars');
    if (act === 'delete' && w.status === 'draft') { run("DELETE FROM sales_webinars WHERE id=? AND status='draft'", w.id); tell('webinar', w.id); audit(req.admin, 'Deleted a webinar draft', w.title); return res.redirect('/admin/webinars?gone=1'); }
    if (act === 'cancel' && w.status === 'open' && !W.over(w) && req.body.sure) { run("UPDATE sales_webinars SET status='cancelled' WHERE id=?", w.id); tell('webinar', w.id); W.tellEveryone(w, `Cancelled: ${w.title}`, (s) => `**${w.title}**, planned for ${speak(w.starts, s.zone)}, is cancelled. We are sorry for the change.`); audit(req.admin, 'Cancelled a webinar', w.title); }
    if (act === 'video' && w.status === 'open' && W.over(w) && w.video_url && run('UPDATE sales_webinars SET video_sent=? WHERE id=? AND video_sent IS NULL', now(), w.id).changes) { W.tellEveryone(w, `The recording: ${w.title}`, () => `The recording of **${w.title}** is ready.\n\n[Watch it](${w.video_url})`); audit(req.admin, 'Sent a webinar recording', w.title); }
    return res.redirect(`/admin/webinars/${w.id}?ok=1`);
  });

  // ---- Reviews
  const reviewsPage = (req, msg) => {
    const s = score(), list = all("SELECT r.*,c.email,c.name who FROM sales_reviews r JOIN customers c ON c.id=r.customer_id ORDER BY r.status='waiting' DESC,r.updated DESC LIMIT 200"), RS = { waiting: 'Waiting for you', published: 'On the website', held: 'Held back' };
    return show(req, 'Reviews', h`<p class="intro">Customers write these from their account. Nobody here can write or change one. Publish bad reviews as well as good ones: hiding a review because it is bad is against the law in many countries, and the page shows how many are held back.</p><p>${s.n ? `${s.mean.toFixed(1)} out of 5, from ${s.n} published.` : 'None published yet.'} ${s.held} held back.</p>
${list.map((r) => { const flags = r.status === 'published' ? [] : checkClaims(r.body); return card(`${r.rating} out of 5, ${r.name}`, h`<p>${r.body}</p><p><small>${r.who}, ${r.email}. ${when(r.updated)}</small></p>${flags.length > 0 && h`<div class="note warn"><p>Read this one with care:</p><ul>${flags.map((f) => h`<li>${f}</li>`)}</ul></div>`}${r.status === 'held' && h`<p>Reason: ${HOLD[r.reason]}</p>`}
<form method="post" action="/admin/reviews/${r.id}" class="form"><input type="hidden" name="seen" value="${r.updated}">${area('Public reply', 'reply', r.reply || '', { rows: 2, optional: true })}<div class="bar">${select('Reason, if you hold it back', 'reason', [['', 'Choose'], ...Object.entries(HOLD)], r.reason || '')}<button class="btn small" name="do" value="publish">${r.status === 'published' ? 'Save the reply' : 'Publish'}</button><button class="btn small plain" name="do" value="hold">Hold back</button></div></form>`, { more: h`<small>${RS[r.status]}</small>` }); })}${!list.length && h`<p class="empty">No reviews yet.</p>`}
${card('Asking for reviews', h`<form method="post" action="/admin/reviews" class="form">${select('Customers can write reviews', 'reviews_on', [[1, 'Yes'], [0, 'No']], setting('reviews_on'))}${field('Ask each account holder once, this many days after they join', 'reviews_ask_days', { type: 'number', value: setting('reviews_ask_days'), hint: 'Use 0 to never ask', attrs: 'min="0" max="730"' })}<button class="btn">Save</button></form>`)}`, msg, h`<a class="btn plain" href="/reviews" target="_blank">See the page</a>`);
  };
  admin.get('/reviews', may, (req, res) => res.send(reviewsPage(req)));
  admin.post('/reviews', may, (req, res) => {
    const d = req.body.reviews_ask_days; if (!/^\d{1,3}$/.test(d || '') || Number(d) > 730) return res.status(400).send(reviewsPage(req, note('bad', 'Use a number of days from 0 to 730.')));
    setSetting('reviews_on', req.body.reviews_on === '0' ? '0' : '1'); setSetting('reviews_ask_days', d); audit(req.admin, 'Changed settings', 'reviews'); return res.redirect('/admin/reviews?ok=1');
  });
  admin.post('/reviews/:id', may, (req, res) => {
    const r = one('SELECT * FROM sales_reviews WHERE id=?', Number(req.params.id) || 0), reply = text(req, 'reply', 2000), bad = (m) => res.status(400).send(reviewsPage(req, m));
    if (!r) return res.redirect('/admin/reviews');
    // The customer may have changed it while this page was open.
    if (r.updated !== req.body.seen) return bad(note('bad', 'The customer has changed this review. Please read it again.'));
    if (req.body.do === 'hold') {
      if (!Object.hasOwn(HOLD, req.body.reason)) return bad(note('bad', 'Choose the reason for holding it back. A low rating is not one.'));
      run("UPDATE sales_reviews SET status='held',reason=? WHERE id=?", req.body.reason, r.id); audit(req.admin, 'Held back a review', `${r.rating} out of 5. ${HOLD[req.body.reason]}`); return res.redirect('/admin/reviews?ok=1');
    }
    if (req.body.do !== 'publish') return res.redirect('/admin/reviews');
    const wrong = checkClaims(reply); if (wrong.length) return bad(stopped(wrong));
    run("UPDATE sales_reviews SET status='published',reason=NULL,reply=? WHERE id=?", reply || null, r.id); audit(req.admin, 'Published a review', `${r.rating} out of 5`); return res.redirect('/admin/reviews?ok=1');
  });

  // ---- Channels
  const TAGS = { google_ads: ['Google ad', 'google', 'cpc'], meta_ads: ['Facebook or Instagram ad', 'facebook', 'paid_social'], ads: ['Another advert', 'advert', 'paid'], social: ['Social media post', 'social', 'social'], email: ['Email', 'newsletter', 'email'], partner: ['Partner or adviser', 'partner', 'partner'] };
  const PERIODS = { now: 'This month', last: 'Last month', quarter: 'Last 3 months', year: 'Last 12 months' }, LENGTH = { now: 1, quarter: 3, year: 12 };
  const monthsOf = (p) => { const m = (n) => { const d = new Date(); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - n, 1)).toISOString().slice(0, 7); }; return p === 'last' ? [m(1)] : Array.from({ length: LENGTH[p] }, (_, i) => m(LENGTH[p] - 1 - i)); };
  const dollars = (n) => (n ? new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n) : '');
  const HEAD = { newsletter: 'Newsletter', enquiry: 'Questions', call: 'Calls', webinar: 'Webinars', account: 'Accounts', customer: 'Customers' };
  const channelsPage = (req, msg) => {
    const p = Object.hasOwn(PERIODS, req.query.for || '') ? req.query.for : 'quarter', months = monthsOf(p), r = channelReport(months), sum = (k) => r.rows.reduce((a, x) => a + x[k], 0), q = req.query, tag = TAGS[q.kind];
    let made = ''; if (tag) { const path = /^\/[\w/-]*$/.test(q.page || '') ? q.page : '/', u = new URL(path, SITE_URL); u.search = new URLSearchParams({ utm_source: tag[1], utm_medium: tag[2], ...(q.name ? { utm_campaign: String(q.name).replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 60) } : {}) }); made = u.href; }
    const got = new Map(all('SELECT day,sum(n) n FROM sales_visits WHERE day>? GROUP BY day', new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10)).map((x) => [x.day, x.n])), visits = Array.from({ length: 30 }, (_, i) => { const d = new Date(Date.now() - (29 - i) * 864e5).toISOString().slice(0, 10); return { day: date(d).replace(/ \d{4}$/, ''), n: got.get(d) || 0 }; });
    const rows = r.rows.filter((x) => x.visits || x.spend || KINDS.some((k) => x[k]));
    return show(req, 'Channels', h`<p class="intro">Which websites, adverts and partners bring people. It is counted without cookies, so someone who comes back on another day or device starts again.</p>
<div class="bar"><nav class="seg" aria-label="Period">${Object.entries(PERIODS).map(([k, t]) => h`<a href="?for=${k}" ${raw(p === k ? 'aria-current="page"' : '')}>${t}</a>`)}</nav><a class="btn small plain" href="/admin/channels/export?for=${p}">Download as a spreadsheet</a></div>
${card('Where people came from', h`<div class="num">${table(['Channel', 'Visits', ...KINDS.map((k) => HEAD[k]), 'Spent', 'Cost per account'], [...rows.map((x) => [CHANNELS[x.channel], x.visits, ...KINDS.map((k) => x[k]), dollars(x.spend), x.spend && x.account ? dollars(x.spend / x.account) : '']), ...(rows.length > 1 ? [[h`<b>All</b>`, sum('visits'), ...KINDS.map(sum), dollars(sum('spend')), '']] : [])], 'Nothing in this period yet.')}</div><p class="fine">Customers are counted from their first deposit or loan that was paid out. What an advert network reports as spent counts before an amount typed in here. <a href="/admin/reports?r=channels">The sales reports</a> compare the first and the last contact.</p>`)}
<div class="grid2"><div>${card('Campaigns', h`<div class="num">${table(['Name', 'Visits', 'Questions', 'Accounts', 'Customers'], r.campaigns.map((c) => [h`${c.campaign}<br><small>${CHANNELS[c.channel]}</small>`, c.visits, c.enquiry, c.account, c.customer]), 'Links made with the tool on this page show here.')}</div>`)}${card('Make a link you can follow', h`<form class="form" action="/admin/channels"><div class="form cols">${select('Where you will use it', 'kind', Object.entries(TAGS).map(([k, [t]]) => [k, t]), q.kind)}${field('Page', 'page', { value: q.page || '/' })}</div>${field('Name', 'name', { value: q.name, optional: true, hint: 'The advert, post or partner. For example: january loans', attrs: 'maxlength="60"' })}<button class="btn small">Make the link</button></form>${made && h`<p>Use this address:</p><p><code>${made}</code></p>`}`)}</div>
<div>${card('Visits, last 30 days', bars(visits, 'First visits each day'))}${card('What people tell us', table(['They heard of us through', 'People'], r.heard.map((x) => [HEARD[x.heard] || x.heard, x.n]), 'Nobody has answered yet.'))}${card('What you spent', h`<form method="post" action="/admin/channels" class="form">${field('Month', 'month', { type: 'month', value: months.at(-1), attrs: 'pattern="\\d{4}-\\d{2}"' })}${select('Channel', 'channel', Object.entries(CHANNELS).filter(([k]) => k !== 'direct'), 'google_ads')}${field('Amount in US dollars', 'amount', { attrs: 'inputmode="decimal"', hint: 'Only for channels that are not connected under Adverts. Replaces what you entered before. Use 0 to remove it.' })}<button class="btn small">Save</button></form>`)}</div></div>`, msg);
  };
  admin.get('/channels', may, (req, res) => res.send(channelsPage(req)));
  admin.get('/channels/export', may, (req, res) => { const p = Object.hasOwn(PERIODS, req.query.for || '') ? req.query.for : 'quarter', m = monthsOf(p); audit(req.admin, 'Exported the channel report'); download(res, `whitmore-channels-${m[0]}-to-${m.at(-1)}.csv`, 'text/csv; charset=utf-8', csv([['channel', 'visits', ...KINDS.map((k) => HEAD[k].toLowerCase()), 'spent in US dollars'], ...channelReport(m).rows.map((x) => [CHANNELS[x.channel], x.visits, ...KINDS.map((k) => x[k]), x.spend])])); });
  admin.post('/channels', may, (req, res) => {
    const b = req.body, n = Number(String(b.amount || '').replace(/[$,\s]/g, ''));
    if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(b.month || '') || !Object.hasOwn(CHANNELS, b.channel) || !String(b.amount || '').trim() || !(n >= 0 && n < 1e9)) return res.status(400).send(channelsPage(req, note('bad', 'Choose a month and a channel, and give an amount.')));
    if (n) run('INSERT INTO sales_spend VALUES(?,?,?) ON CONFLICT(month,channel) DO UPDATE SET amount=excluded.amount', b.month, b.channel, n); else run('DELETE FROM sales_spend WHERE month=? AND channel=?', b.month, b.channel);
    audit(req.admin, 'Entered advertising spend', `${CHANNELS[b.channel]}, ${b.month}: ${dollars(n) || '0'}`); return res.redirect('/admin/channels?ok=1');
  });

  // ---- Email series
  const mail = need('contacts');
  const seriesPage = (req, msg) => {
    const why = seriesBlocked();
    return show(req, 'Email series', h`<p class="intro">Short sets of emails that go out by themselves. Every email has a link to stop them, and nobody gets the same series twice.</p>${why.length > 0 && h`<div class="note warn"><p>Nothing goes out yet. People who join are kept in line for two weeks.</p><ul>${why.map((x) => h`<li>${x}</li>`)}</ul><p><a href="/admin/settings">Open Settings</a></p></div>`}
<p>Words you can use: <code>{{name}}</code> is the first name, <code>{{site}}</code> is the address of the website, and <code>{{status}}</code> is the notice about what is open.</p>
${Object.entries(SERIES).map(([k, s]) => { const list = steps(k), n = Object.fromEntries(all('SELECT status,count(*) n FROM sales_runs WHERE series=? GROUP BY status', k).map((x) => [x.status, x.n])); return card(s.name, h`<p>${s.when}</p><p><small>${n.active || 0} going through it, ${n.done || 0} finished, ${n.stopped || 0} stopped early</small></p>${list.map((x, i) => h`<details class="edit"><summary><b>${x.subject}</b> ${x.wait ? `${x.wait} ${x.wait === 1 ? 'day' : 'days'} ${i ? 'after the one before' : 'after the start'}` : i ? 'at the same time' : 'straight away'}</summary>${stepForm(k, x)}</details>`)}<details class="edit" data-new><summary>Add an email</summary>${stepForm(k, {})}</details>
<form method="post" action="/admin/series" class="row"><input type="hidden" name="series" value="${k}"><button class="btn small ${isLive(k) ? 'plain' : ''}" name="do" value="${isLive(k) ? 'off' : 'on'}">${isLive(k) ? 'Switch off' : 'Switch on'}</button></form>`, { more: h`<span class="state ${isLive(k) ? 'on' : 'off'}">${isLive(k) ? 'On' : 'Off'}</span>` }); })}`, msg);
  };
  const stepForm = (k, x) => h`<form method="post" action="/admin/series" class="form"><input type="hidden" name="series" value="${k}"><input type="hidden" name="id" value="${x.id || ''}">${field('Days to wait before it', 'wait', { type: 'number', value: x.wait ?? 3, attrs: 'min="0" max="90"' })}${field('Subject', 'subject', { value: x.subject, attrs: 'maxlength="150"' })}${area('Message', 'body', x.body || '', { rows: 9 })}<div class="row"><button class="btn" name="do" value="save">Save</button>${x.id && h`<a href="/admin/series/${x.id}/preview" target="_blank">Preview the saved version</a><button class="btn plain" name="do" value="delete" formnovalidate>Delete</button>`}</div></form>`;
  admin.get('/series', mail, (req, res) => res.send(seriesPage(req)));
  admin.get('/series/:id/preview', mail, (req, res) => { const x = one('SELECT * FROM sales_steps WHERE id=?', Number(req.params.id) || 0); if (!x) return res.redirect('/admin/series'); const v = vars('Alex'); return res.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'").send(compose({ subject: fill(x.subject, v), body: hello(fill(x.body, v)), why: SERIES[x.series].why }, 'reader@example.com').html); });
  admin.post('/series', mail, limit('series', 100, 10), (req, res) => {
    const b = req.body, k = b.series, bad = (m) => res.status(400).send(seriesPage(req, m)), done = (what) => { audit(req.admin, what, SERIES[k].name); return res.redirect('/admin/series?ok=1'); };
    if (!Object.hasOwn(SERIES, k)) return res.redirect('/admin/series');
    if (b.do === 'on' || b.do === 'off') { run('UPDATE sales_series SET live=? WHERE key=?', b.do === 'on' ? 1 : 0, k); return done(b.do === 'on' ? 'Switched on an email series' : 'Switched off an email series'); }
    const x = one('SELECT * FROM sales_steps WHERE id=? AND series=?', Number(b.id) || 0, k), wait = Number(b.wait), subject = text(req, 'subject', 150), body = text(req, 'body', 20000);
    if (b.do === 'delete') { if (x) run('DELETE FROM sales_steps WHERE id=?', x.id); return done('Deleted an email from a series'); }
    if (!subject || !body || !Number.isInteger(wait) || wait < 0 || wait > 90) return bad(note('bad', 'Add a subject and a message, and wait from 0 to 90 days.'));
    const wrong = checkClaims(subject, body); if (wrong.length) return bad(stopped(wrong));
    if (x) run('UPDATE sales_steps SET wait=?,subject=?,body=? WHERE id=?', wait, subject, body, x.id); else run('INSERT INTO sales_steps(series,wait,subject,body,pos) VALUES(?,?,?,?,(SELECT coalesce(max(pos),-1)+1 FROM sales_steps WHERE series=?))', k, wait, subject, body, k);
    return done('Saved an email in a series');
  });
}
