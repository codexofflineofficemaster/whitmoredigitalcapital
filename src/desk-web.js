/**
 * The one inbox of the team: emails, contact forms, chats, messaging apps and booked meetings, for support and for sales.
 * There is one list (/admin/inbox) and one page for a conversation (/admin/tickets/<number>). The old address of the sales inbox, /admin/inbox/<row>, leads to the same page.
 * Someone with the permission for tickets sees every conversation. Someone who only sells sees what src/inbox.js linked to sales, and not the people of a colleague.
 */
import { h, raw, when, date } from './html.js';
import { asset, field, area, select, note } from './views.js';
import { all, one, run, now as nowIso, setting, audit } from './db.js';
import { jobOf } from './ai.js';
import { need, limit } from './auth.js';
import { card } from './panel.js';
import { icon } from './art.js';
import { thread } from './account.js';
import { history, ref, addMessage, answer, mayDelete, deleteTickets, sendReply } from './tickets.js';
import { ofTicket, addNote, dropNote, notesCard } from './people.js';
import { CHANNELS, LIVE, aiBarred, blocked, channelName, outside } from './channels.js';
import { checkClaims } from './claims.js';
import { office, speak, workday, wall } from './worktime.js';
import { productName } from './approvals.js';
import { mayContact } from './outreach-gate.js';
import { STATES } from './outreach.js';
import { nowText } from './hours.js';
import { active, takeOver, giveBack, assign, LONGEST } from './ownership.js';
import { LABELS, RISKS } from './sort.js';
import { isEmail } from './public.js';
import * as C from './crm.js';
import * as I from './inbox.js';

const fail = (m, status = 400) => { throw Object.assign(new Error(m), { status }); };
export const CAT = { support: 'Support', sales: 'Sales', security: 'Security', complaint: 'Complaint' };
export const ST = { open: 'Waiting for us', waiting: 'Answered', closed: 'Closed' };
const SHOW = { '': 'Everything', mine: 'Mine', sales: 'Sales', support: 'Support', chats: 'Live chats and apps', calls: 'Old website bookings' };
const APART = ['complaint', 'security'];
export const worksHere = (a) => a.can('tickets') || a.can('sales');
const channelOf = (t) => (t.channel === 'email' ? 'Email' : t.channel === 'web' ? 'Contact form' : t.channel === 'account' ? 'Customer account' : channelName(t.channel));

/** Which conversations this member of staff may open. t is the ticket and i its row in the sales inbox. */
const MAY = (a) => (a.can('tickets') ? '1=1' : `(i.sales=1 AND t.category IN ('support','sales') AND ${ours(a)})`);
const ours = (a) => (C.isManager(a) ? '1=1' : `(i.deal_id IS NULL OR t.assigned=${Number(a.id)} OR EXISTS(SELECT 1 FROM crm_deals d WHERE d.id=i.deal_id AND ${C.seesDeal(a)}))`);
const FROM = 'FROM tickets t LEFT JOIN inbox i ON i.ticket_id=t.id LEFT JOIN crm_people p ON p.id=i.person_id';
const TALKS = `SELECT t.*,i.id row,i.label,i.risk,i.sales,i.person_id,i.deal_id,p.name pname,EXISTS(SELECT 1 FROM messages m WHERE m.ticket_id=t.id AND m.author='draft') draft ${FROM}`;
const CALLS = 'SELECT i.id row,i.label,i.person_id,i.deal_id,i.call_id,i.created,c.starts,c.status cstatus,c.topic,c.host,p.name pname,l.name lname FROM inbox i JOIN sales_calls c ON c.id=i.call_id AND c.meeting_id IS NULL LEFT JOIN sales_leads l ON l.id=c.lead_id LEFT JOIN crm_people p ON p.id=i.person_id';
const MAYCALL = (a) => (C.isManager(a) ? '1=1' : `(i.deal_id IS NULL OR c.host=${Number(a.id)} OR EXISTS(SELECT 1 FROM crm_deals d WHERE d.id=i.deal_id AND ${C.seesDeal(a)}))`);
/** Waits for a person: an open message, or a chat that AI does not answer. */
const WAITS = `t.status='open' AND (t.channel NOT IN ${LIVE} OR t.wants=1 OR t.handler='person')`;
export const waitingCount = (a) => one(`SELECT count(*) n ${FROM} WHERE ${WAITS} AND ${MAY(a)}`).n;
export const waitingLongest = (a) => all(`${TALKS} WHERE ${WAITS} AND ${MAY(a)} ORDER BY t.updated LIMIT 8`);

/** While no AI is connected, or a person was asked for, nobody answers yet, whatever the record says. */
const responder = (a, t) => (a.hold && a.kind === 'ai' ? 'AI has stopped. It waits for a person' : a.kind === 'person' && !a.id ? 'It waits for a person' : a.kind === 'ai' && (t.wants || setting(`${setting(`job_${jobOf(t)}_provider`)}_on`) !== '1') ? 'Nobody yet' : a.name);
const tag = (x) => (['stop', 'complaint'].includes(x.label) ? h`<span class="tag">${LABELS[x.label]}</span>` : LABELS[x.label]);
const person = (t) => (String(t.name || '').split(' ')[0]);

export function deskAdmin(admin, { show, table, stopped }) {
  const staff = (req, res, next) => (req.admin && worksHere(req.admin) ? next() : need('tickets')(req, res, next));

  // ---- The list
  admin.get('/inbox', staff, (req, res) => {
    const a = req.admin, sells = a.can('sales'), support = a.can('tickets'), q = String(req.query.q || '').trim(); if (sells) I.gather();
    const s = ST[req.query.status] ? req.query.status : 'open', f = Object.hasOwn(SHOW, req.query.show) ? req.query.show : '', label = Object.hasOwn(LABELS, req.query.label) ? req.query.label : '', can = support && a.can('remove'), like = `%${q}%`;
    const kind = { mine: `AND (t.assigned=${Number(a.id)} OR EXISTS(SELECT 1 FROM crm_deals d WHERE d.id=i.deal_id AND d.owner_id=${Number(a.id)}))`, sales: "AND (t.category='sales' OR i.sales=1)", support: "AND t.category<>'sales' AND coalesce(i.sales,0)=0", chats: `AND t.channel IN ${LIVE}` }[f] || '';
    const talks = f === 'calls' || label === 'booking' ? [] : all(`${TALKS} WHERE ${MAY(a)} ${kind} ${q ? "AND (plain(t.subject) LIKE ? OR plain(t.email) LIKE ? OR plain(t.name) LIKE ? OR plain(coalesce(p.name,'')) LIKE ? OR ('WDC-'||t.id)=?)" : 'AND t.status=?'} ${label ? 'AND i.label=?' : ''} ORDER BY (t.status='open' AND (t.wants=1 OR i.risk IS NOT NULL)) DESC,t.updated DESC LIMIT 300`, ...(q ? [like, like, like, like, q.toUpperCase()] : [s]), ...(label ? [label] : []));
    const calls = !sells || q || !['', 'mine', 'sales', 'calls'].includes(f) || (label && label !== 'booking') || s === 'waiting' ? [] : all(`${CALLS} WHERE ${MAYCALL(a)} ${f === 'mine' ? `AND (c.host=${Number(a.id)} OR EXISTS(SELECT 1 FROM crm_deals d WHERE d.id=i.deal_id AND d.owner_id=${Number(a.id)}))` : ''} AND ${s === 'open' ? "c.status='booked' AND c.starts>?" : "(c.status<>'booked' OR c.starts<=?)"} ORDER BY c.starts ${s === 'open' ? '' : 'DESC'} LIMIT 100`, nowIso());
    const link = (k) => `?${new URLSearchParams({ status: k, ...(f && { show: f }), ...(label && { label }) })}`, pick = (x) => (can ? [x] : []);
    const rows = [
      ...calls.map((x) => [...pick(''), h`<a href="/admin/inbox/${x.row}">${x.pname || x.lname || 'Not given'}</a>`, x.topic || 'A meeting', LABELS.booking, 'Booked meeting', x.host ? one('SELECT name FROM admins WHERE id=?', x.host)?.name || '' : 'The team', speak(x.starts, office())]),
      ...talks.map((t) => [...pick(h`<input type="checkbox" name="ids" value="${t.id}" form="pick" aria-label="Tick ${ref(t.id)}">`), h`<a href="/admin/tickets/${t.id}">${t.pname || t.name || 'Not given'}</a>${t.email && h`<br><small>${t.email}</small>`}`, h`<a href="/admin/tickets/${t.id}">${t.subject || ref(t.id)}</a>${!!t.draft && h` <span class="tag">AI draft</span>`}<br><small>${ref(t.id)}</small>`, h`${CAT[t.category]}${!!t.sales && t.label && h`<br><small>${tag(t)}</small>`}${t.risk && t.status === 'open' && h`<br><small class="late tag">${RISKS[t.risk]?.name}</small>`}`, channelOf(t), APART.includes(t.category) ? one('SELECT name FROM admins WHERE id=?', t.assigned)?.name || 'Nobody yet' : responder(active({ ticket: t.id }), t), when(t.updated)])];
    res.send(show(req, 'Inbox', h`<div class="bar"><nav class="seg" aria-label="Status">${Object.entries(ST).map(([k, t]) => h`<a href="${link(k)}" ${raw(!q && s === k ? 'aria-current="page"' : '')}>${t}</a>`)}</nav><form class="find"><input name="q" aria-label="Search the inbox" placeholder="Name, email, subject or reference" value="${q}"><button class="btn small">Search</button></form></div>
<form class="bar crm-find"><input type="hidden" name="status" value="${s}">${select('Show', 'show', Object.entries(SHOW).filter(([k]) => (k !== 'support' || support) && (k !== 'calls' || (sells && one('SELECT 1 FROM sales_calls WHERE meeting_id IS NULL')))), f)}${sells && select('Kind', 'label', [['', 'All'], ...Object.entries(LABELS)], label)}<button class="btn small">Show</button></form>
${table([...pick(raw('<input type="checkbox" id="pick-all" aria-label="Tick all">')), 'From', 'About', 'Type', 'Through', 'Who answers', 'Last message or time'], rows, q ? 'Nothing matches that search.' : 'Nothing here.')}${talks.length === 300 && h`<p class="fine">These are the newest 300. Search to find older ones.</p>`}${can && talks.length > 0 && h`<form method="post" action="/admin/tickets/delete" id="pick" class="row"><button class="btn small danger">Delete ticked tickets</button></form>`}`, '', support ? h`<a class="btn plain" href="/admin/write">Write to someone</a><a class="btn" href="/admin/chat">${icon('chat')}Live chat</a>` : h``));
  });
  // The list of tickets is the inbox now. Old links and bookmarks keep working.
  admin.get('/tickets', staff, (req, res) => res.redirect(303, `/admin/inbox${req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''}`));

  // ---- One conversation
  const see = (id, a) => one(`${TALKS} WHERE t.id=? AND ${MAY(a)}`, Number(id) || 0);
  const missing = (req) => show(req, 'Not found', h`<p>This conversation is gone, moved to complaints or security, or belongs to a colleague. <a href="/admin/inbox">Back to the inbox</a></p>`, '', h``);
  const getTicket = (req, res, next) => { req.ticket = see(req.params.id, req.admin); return req.ticket ? next() : res.status(404).send(missing(req)); };
  const conversation = (req, msg, text) => {
    const t = see(req.ticket.id, req.admin); if (!t) return missing(req);
    const a = req.admin, sells = a.can('sales'), support = a.can('tickets'), url = `/admin/tickets/${t.id}`, apart = APART.includes(t.category), selling = !!t.sales && !apart;
    const c = t.customer_id && one('SELECT * FROM customers WHERE id=?', t.customer_id), p = sells && t.person_id ? C.getPerson(t.person_id) : null, mayPerson = p && C.maySeePerson(a, p.id), d = mayPerson && t.deal_id ? C.getDeal(t.deal_id) : null;
    const now = apart ? null : active({ ticket: t.id }), mine = now?.kind === 'person' && now.id === a.id, free = !now?.id || mine;
    const said = history(t.id, true), draft = said.findLast((m) => m.author === 'draft'), open = apart ? [] : I.openQuestions(null, t.id), last = said.findLast((m) => m.author === 'customer' && !m.intake), hit = selling && sells && !draft && t.status === 'open' && last ? I.suggest(last.body, d?.line) : null;
    const saved = all('SELECT * FROM replies ORDER BY title'), pick = saved.find((r) => r.id === Number(req.query.reply)), named = (s) => s.replaceAll('{{name}}', person(t)); if (pick && text === undefined) text = named(pick.body);
    const gate = d && !p.opted_out ? mayContact(d.id, 'email', null, undefined, { actor: { kind: 'person', id: a.id }, save: false }) : null, items = mayPerson ? all("SELECT * FROM outreach_items WHERE person_id=? AND state IN ('sent','unknown') ORDER BY created DESC LIMIT 20", p.id) : [];
    const same = [t.customer_id && ['t.customer_id=?', t.customer_id], t.email && ['lower(t.email)=?', t.email.toLowerCase()], t.person_id && ['i.person_id=?', t.person_id]].filter(Boolean), others = same.length ? all(`${TALKS} WHERE t.id<>? AND (${same.map(([w]) => w).join(' OR ')}) AND ${MAY(a)} ORDER BY t.id DESC LIMIT 20`, t.id, ...same.map(([, v]) => v)) : [];
    const told = mayPerson ? all("SELECT e.*,a.name who FROM crm_events e LEFT JOIN admins a ON a.id=e.admin_id WHERE e.person_id=? AND e.kind='note' ORDER BY e.id DESC LIMIT 10", p.id) : [];
    const rev = now ? h`<input type="hidden" name="rev" value="${now.rev}">` : '', back = now?.handback, byAi = selling && sells ? said.filter((m) => m.author === 'ai') : [], team = all('SELECT id,name FROM admins WHERE disabled=0 ORDER BY name');
    return show(req, t.subject || ref(t.id), h`<p>${ref(t.id)}, from ${t.name}${t.email && ` (${t.email})`}, through ${channelOf(t).toLowerCase()}. ${support && t.channel in CHANNELS && t.status !== 'closed' && h`<a href="/admin/chat#${t.id}">Open in live chat</a>`} ${support && t.category === 'complaint' && h`<a href="/admin/complaints/${t.id}">Complaint record and deadlines</a>`}</p>
${t.risk && !apart && h`<p class="note warn"><b>${RISKS[t.risk]?.name}.</b> AI has stopped here.${RISKS[t.risk]?.pause ? ' Selling to this person is paused on every channel. Look after the person first.' : ''}</p>`}
<div class="grid2"><div>${card('Conversation', h`<div id="thread">${thread(said.filter((m) => m.author !== 'draft'))}</div>${byAi.length > 0 && h`<details class="edit"><summary>An answer by AI was wrong</summary><form method="post" action="/admin/inbox/${t.row}/wrong" class="form">${select('Which one', 'message', byAi.slice(-10).reverse().map((m) => [m.id, `${when(m.created)}: ${String(m.body).slice(0, 60)}`]))}${field('What was wrong?', 'why', { attrs: 'maxlength="500"' })}<button class="btn small">Save</button></form><p class="fine">This counts in the report. To correct it for the customer, take over and write to them.</p></details>`}`)}
${card('Answer', h`${!free && h`<p class="note">${now.name} is answering. Take over first, if you need to send something. You can save an internal note at any time.</p>`}${saved.length > 0 && free && h`<form class="bar" id="use-reply"><label>Saved reply<select name="reply">${saved.map((r) => h`<option value="${r.id}" data-body="${named(r.body)}">${r.title}</option>`)}</select></label><button class="btn small plain">Use it</button></form>`}
<form method="post" action="${url}" class="form reply" data-ticket="${t.id}">${rev}${text === undefined && (draft ? h`<p class="note">AI or a reviewed text suggested these words. Read and change them before you send.</p>` : hit ? h`<p class="note">This reviewed text fits: ${hit.name}.</p>` : '')}${area('Reply', 'message', text ?? draft?.body ?? (hit ? I.fillName(hit.text, t.name) : ''), { rows: 9, rich: outside(t.channel) ? t.channel : '' })}
${open.length > 0 && free && h`<fieldset><legend>Which questions does this answer?</legend><input type="hidden" name="asked" value="1">${open.map((q) => h`<label class="check"><input type="checkbox" name="done" value="${q.id}" checked> <span>${q.text}</span></label>`)}</fieldset>`}<div class="row">${free && h`<button class="btn" name="do" value="send">Send reply</button>`}<button class="btn plain" name="do" value="note">Save as internal note</button><button class="btn plain" name="do" value="draft" formnovalidate>Ask AI for a draft</button></div>${free && now && !mine && h`<p class="fine">When you send, you take over and AI stops.</p>`}</form>
${gate && !gate.allowed && h`<details class="edit"><summary>You can answer their question. We may not start new sales messages now</summary><ul>${gate.reasons.map((r) => h`<li>${r.reason}</li>`)}</ul></details>`}`)}
${support && card(`Notes about ${t.name}`, notesCard(ofTicket(t), `${url}/notes`, a))}${told.length > 0 && card('Notes from sales', h`<ul class="trail-log">${told.map((n) => h`<li class="said">${n.body}<small>${n.who || 'By itself'}, ${when(n.created)}</small></li>`)}</ul>`)}</div>
<div>${now && card('Who answers', h`<p><b>${responder(now, t)}</b></p>${back && h`<p>Until ${date(back.until)}. Goal: ${back.goal}${back.limits && h`<br>Limits: ${back.limits}`}</p>`}<p class="fine">${nowText()}</p>${!mine && h`<form method="post" action="${url}">${rev}<button class="btn" name="do" value="take">Take over</button></form>`}
${now.kind === 'person' || now.hold ? h`<details class="edit"><summary>Return to AI</summary><form method="post" action="${url}" class="form"><input type="hidden" name="do" value="back">${rev}${field('What should AI do next?', 'goal', { attrs: 'maxlength="500"' })}${area('What it may not do', 'limits', '', { rows: 2, optional: true })}${area('What was agreed so far', 'summary', '', { rows: 3, optional: true, hint: 'AI reads this, so that it does not ask again.' })}${field('Until', 'until', { type: 'date', value: wall(workday(7), office()).slice(0, 10), hint: `At most ${LONGEST} days` })}<button class="btn">Return to AI</button></form></details>` : ''}`)}
${support && card('Type and status', h`<form method="post" action="${url}/set" class="form">${select('Type', 'category', Object.entries(CAT), t.category)}${select('Status', 'status', Object.entries(ST), t.status)}${select('Handled by', 'assigned', [['', 'Nobody yet'], ...team.map((x) => [x.id, x.name])], t.assigned ?? '')}<button class="btn small">Update</button></form>`)}
${card('About them', h`<dl class="facts"><div><dt>Name</dt><dd>${mayPerson ? h`<a href="/admin/crm/people/${p.id}">${p.name}</a>` : t.pname || t.name}</dd></div>${c && h`<div><dt>Account</dt><dd>${a.can('customers') ? h`<a href="/admin/customers/${c.id}">Open customer</a>` : 'Has an account'}</dd></div>`}${d && h`<div><dt>Deal</dt><dd>${productName(d.line)}, ${C.STAGES[d.stage]}</dd></div>`}${mayPerson && h`<div><dt>Contact</dt><dd>${p.opted_out ? 'They asked us to stop, on every channel' : p.paused ? 'Selling is paused' : 'Allowed when the rules allow it'}</dd></div>`}</dl>${sells && !apart && !t.person_id && isEmail(t.email) && h`<form method="post" action="${url}"><button class="btn small plain" name="do" value="person">Add to people and deals</button></form>`}`)}
${selling && sells && card('What they want', h`<p>${tag(t)}${one('SELECT label_by FROM inbox WHERE id=?', t.row)?.label_by && h` <small>Set by ${one('SELECT label_by FROM inbox WHERE id=?', t.row).label_by}</small>`}</p><form method="post" action="${url}" class="bar"><input type="hidden" name="do" value="label">${select('Correct it', 'label', Object.entries(LABELS).filter(([k]) => k !== 'booking'), t.label)}<button class="btn small">Save</button></form><p class="fine">Stop closes every channel for this person. Complaint moves this to complaints.</p>`)}
${selling && card('Open questions', open.length ? h`<ul>${open.map((q) => h`<li>${q.text}</li>`)}</ul>` : h`<p>None.</p>`)}${items.length > 0 && card('Sales messages we sent', h`<ul class="trail-log">${items.map((m) => h`<li class="said">${I.fillName(m.text, p.name)}<small>${STATES[m.state]}, ${when(m.sent || m.updated)}. <a href="/admin/outreach/message/${m.id}">Everything about it</a></small></li>`)}</ul>`)}
${others.length > 0 && card('Other conversations with them', h`<ul class="list">${others.map((o) => h`<li><a href="/admin/tickets/${o.id}">${o.subject || ref(o.id)}</a><span>${ST[o.status]}</span></li>`)}</ul>`)}
${support && mayDelete(t, a) && h`<form method="post" action="/admin/tickets/delete" class="row"><input type="hidden" name="ids" value="${t.id}"><button class="btn small danger">Delete this ticket</button></form>`}</div></div><script src="${asset('editor.js')}" type="module"></script>`, msg, h`<a class="btn plain" href="/admin/inbox">Back to the inbox</a>`);
  };

  // ---- Deleting takes two steps: the first shows what would go.
  admin.post('/tickets/delete', need('tickets'), need('remove'), (req, res) => {
    const picked = [req.body.ids || []].flat().slice(0, 300).map((x) => one('SELECT * FROM tickets WHERE id=?', Number(x) || 0)).filter(Boolean), list = picked.filter((t) => mayDelete(t, req.admin)), kept = picked.length - list.length;
    const apps = [...new Set(list.map((t) => t.channel).filter(outside))].map(channelName).join(' and '), many = list.length > 1;
    if (!list.length) return res.status(400).send(show(req, 'Nothing to delete', h`<p>${kept ? 'Only a super admin can delete a complaint.' : 'Tick at least one ticket first.'} <a href="/admin/inbox">Back to the inbox</a></p>`));
    if (req.body.sure === '1') { deleteTickets(list, req.admin); return res.redirect('/admin/inbox?gone=1'); }
    return res.send(show(req, many ? `Delete ${list.length} tickets?` : `Delete ${ref(list[0].id)}?`, card('', h`<ul class="list">${list.map((t) => h`<li><b>${ref(t.id)}, ${t.name}</b><span>${t.subject}${t.category === 'complaint' && ' (complaint)'}</span></li>`)}</ul><p>This removes ${many ? 'them' : 'it'} for good, with all messages and any emails about ${many ? 'them' : 'it'}, including emails still waiting to be sent. The customer will not see ${many ? 'them' : 'it'} on the website any more.${apps && ` Messages already in their ${apps} app stay there.`} It cannot be undone.</p>${list.some((t) => t.category === 'complaint') && note('bad', 'This includes a complaint. You may have to show later how it was handled.')}${kept > 0 && h`<p>${kept} complaint${kept > 1 ? 's' : ''} will be kept. Only a super admin can delete those.</p>`}
<form method="post" class="row">${list.map((t) => h`<input type="hidden" name="ids" value="${t.id}">`)}<button class="btn danger" name="sure" value="1">Delete for good</button><a class="btn plain" href="${many ? '/admin/inbox' : `/admin/tickets/${list[0].id}`}">Keep ${many ? 'them' : 'it'}</a></form>`)));
  });

  // ---- What the page can do
  /** Asks the AI for a draft and gives back [text, or why there is none]. Drafting by hand never sends. For a sales conversation the mode under Outreach control counts too. */
  async function draftNow(t) {
    const r = t.sales && t.category === 'sales' && I.draftBarred(t.deal_id) ? 'mode' : await answer(t.id, true);
    if (r === 'draft') return [one("SELECT body FROM messages WHERE ticket_id=? AND author='draft' ORDER BY id DESC", t.id)?.body || '', 'The draft is gone. Please ask again.'];
    return ['', { mode: I.draftBarred(t.deal_id), off: 'The AI provider for this kind of ticket is switched off. Turn it on under AI.', error: 'AI could not write a draft. The reason is in the notes.', refused: aiBarred(t), stale: 'The conversation changed while AI was writing. Please ask again.' }[r]];
  }
  /** One way to answer, whatever kind of conversation it is. Complaints and security keep their own team, so nobody has to take over there. */
  function send(t, a, text, b) {
    if (!text) fail('Write a message first.');
    if (!APART.includes(t.category)) { I.reply(t.row ? I.getRow(t.row) : { ticket_id: t.id }, a, text, { rev: b.rev, done: b.asked || b.done ? [b.done || []].flat().map(Number) : 'all' }); audit(a, 'Replied to ticket', ref(t.id)); return; }
    if (t.channel === 'chat' && t.status === 'closed' && !t.email) fail('This visitor left no email address and the chat is closed, so a reply cannot reach them.');
    if (blocked(t)) fail(blocked(t)); const bad = checkClaims(text); if (bad.length) throw Object.assign(new Error(bad[0]), { status: 400, claims: bad });
    sendReply(t, 'agent', text, a.id, `${a.name}\n${setting('company_name')}`); audit(a, 'Replied to ticket', ref(t.id));
  }
  const act = async (req, res) => {
    const t = req.ticket, a = req.admin, b = req.body, text = String(b.message ?? b.body ?? '').trim(), at = `/admin/tickets/${t.id}`, it = { ticket: t.id }, sells = () => a.can('sales') || fail('Your role does not include sales.', 403), linked = () => (t.row ? I.getRow(t.row) : fail('This conversation is not about sales. Change its type first.', 409));
    // The page sends replies and notes without reloading. It marks the request and takes back JSON.
    const ajax = req.get('x-ajax') === '1', was = APART.includes(t.category) ? '' : active(it).rev;
    try {
      if (b.do === 'send' || b.do === 'reply') send(t, a, text, b);
      else if (b.do === 'note') { if (!text) fail('Write a message first.'); addMessage(t.id, 'note', text, a.id); }
      else if (b.do === 'draft') {
        const [body, why] = await draftNow(t); if (!one('SELECT 1 FROM tickets WHERE id=?', t.id)) return res.redirect('/admin/inbox');
        return res.status(body ? 200 : 409).send(conversation(req, body ? '' : note('bad', why)));
      }
      else if (APART.includes(t.category)) fail('This one is handled as a complaint or by security. Change its type first.', 409);
      else if (b.do === 'take') takeOver(it, a, b.rev);
      else if (b.do === 'back') { giveBack(it, a, { ...b, until: b.until && `${b.until}T23:59:59Z` }); addMessage(t.id, 'note', `Returned to AI by ${a.name}. Goal: ${String(b.goal || '').trim().slice(0, 500)}`); }
      else if (b.do === 'label') { sells(); I.relabel(linked(), b.label, a); }
      else if (b.do === 'person') { sells(); I.addToRecords(t.row ? I.getRow(t.row) : { ticket_id: t.id }, a); }
      else fail('Nothing was changed.');
    } catch (e) {
      if (!e.status) throw e;
      return ajax ? res.status(e.status).json({ error: e.message }) : res.status(e.status).send(conversation(req, e.claims ? stopped(e.claims) : note('bad', e.message), text || undefined));
    }
    const still = see(t.id, a);
    if (ajax) return res.json({ ok: b.do === 'note' ? 'Saved as an internal note.' : 'Reply sent.', thread: thread(history(t.id, true).filter((m) => m.author !== 'draft')).toString(), ...(was && { rev: active(it).rev, reload: !still || (b.do !== 'note' && (active(it).rev !== was || !!b.asked)) }) });
    return res.redirect(303, still ? `${at}?ok=1` : '/admin/inbox?ok=1');
  };
  admin.get('/tickets/:id', staff, getTicket, (req, res) => res.send(conversation(req)));
  admin.post('/tickets/:id', staff, getTicket, act);
  admin.post('/tickets/:id/notes', need('tickets'), getTicket, (req, res) => { const p = ofTicket(req.ticket); if (req.body.drop) dropNote(p, req.body.drop, req.admin); else addNote(p, req.body.note, req.admin); res.redirect(`/admin/tickets/${req.ticket.id}?ok=1`); });
  admin.post('/tickets/:id/draft', staff, limit('draft', 60, 10), getTicket, async (req, res) => { const [text, error] = await draftNow(req.ticket); return text ? res.json({ text }) : res.status(400).json({ error }); });
  admin.post('/tickets/:id/set', need('tickets'), getTicket, (req, res) => {
    const b = req.body, t = req.ticket, to = Number(b.assigned) || null, at = `/admin/tickets/${t.id}`;
    if (!CAT[b.category] || !ST[b.status] || (to && !one('SELECT 1 FROM admins WHERE id=? AND disabled=0', to))) return res.redirect(303, at);
    try {
      C.whole(() => {
        run('UPDATE tickets SET category=? WHERE id=?', b.category, t.id);
        if (to !== (t.assigned ?? null)) { if (APART.includes(b.category)) run('UPDATE tickets SET assigned=? WHERE id=?', to, t.id); else assign(t.id, to, req.admin); }
        run('UPDATE tickets SET status=? WHERE id=?', b.status, t.id);
        // Sales gets a deal and a person. Support no longer counts as sales.
        if (b.category !== t.category) { if (b.category === 'sales') I.take(t.id); else if (b.category === 'support') run('UPDATE inbox SET sales=0 WHERE ticket_id=?', t.id); }
        audit(req.admin, 'Updated ticket', `${ref(t.id)}: ${CAT[b.category]}, ${ST[b.status]}`);
      });
    } catch (e) { if (!e.status) throw e; return res.status(e.status).send(conversation(req, note('bad', e.message))); }
    return res.redirect(303, `${at}?ok=1`);
  });

  // ---- The old address of a sales conversation, and the page of a booked meeting
  const rowed = (req, res, next) => { const x = I.getRow(req.params.id); if (!x?.ticket_id) return next(); req.ticket = see(x.ticket_id, req.admin); return req.ticket ? next() : res.status(404).send(missing(req)); };
  admin.get('/inbox/:id', staff, rowed, (req, res) => {
    if (req.ticket) return res.redirect(303, `/admin/tickets/${req.ticket.id}${req.query.ok ? '?ok=1' : ''}`);
    const x = req.admin.can('sales') && one(`${CALLS} WHERE i.id=? AND ${MAYCALL(req.admin)}`, Number(req.params.id) || 0); if (!x) return res.status(404).send(missing(req));
    const p = x.person_id && C.getPerson(x.person_id), d = x.deal_id && C.getDeal(x.deal_id);
    return res.send(show(req, 'Booked meeting', h`<div class="grid2"><div>${card('Meeting', h`<p>${speak(x.starts, office())}. ${{ booked: 'It is booked.', done: 'It took place.', missed: 'It was missed.', cancelled: 'It was cancelled.' }[x.cstatus]}</p><p>${x.topic}</p><p><a class="btn" href="/admin/crm/brief/call/${x.call_id}">Read the brief</a></p>`, { more: h`<a href="/admin/crm/calendar">Calendar of meetings</a>` })}</div><div>${card('About them', h`<dl class="facts"><div><dt>Name</dt><dd>${p && C.maySeePerson(req.admin, p.id) ? h`<a href="/admin/crm/people/${p.id}">${p.name}</a>` : x.pname || x.lname}</dd></div>${d && h`<div><dt>Deal</dt><dd>${productName(d.line)}, ${C.STAGES[d.stage]}</dd></div>`}</dl>`)}</div></div>`, '', h`<a class="btn plain" href="/admin/inbox">Back to the inbox</a>`));
  });
  admin.post('/inbox/:id', staff, rowed, (req, res, next) => (req.ticket ? act(req, res, next) : res.status(404).send(missing(req))));
}
