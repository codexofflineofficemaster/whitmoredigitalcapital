/** Admin pages for the shared inbox: the list, one conversation, taking over and giving back, reviewed answers, and the brief before a meeting. */
import { h, raw, when, date } from './html.js';
import { field, area, select, note } from './views.js';
import { all, one, setting, audit } from './db.js';
import { jobOf } from './ai.js';
import { need } from './auth.js';
import { card } from './panel.js';
import { thread } from './account.js';
import { history, ref, addMessage } from './tickets.js';
import { CHANNELS } from './channels.js';
import { office, speak, workday, wall } from './worktime.js';
import { productName, copyBlocks } from './approvals.js';
import { modeFor, MODES, mayContact } from './outreach-gate.js';
import { STATES } from './outreach.js';
import { nowText } from './hours.js';
import { active, takeOver, giveBack, LONGEST } from './ownership.js';
import { LABELS, RISKS } from './sort.js';
import * as C from './crm.js';
import * as I from './inbox.js';

const fail = (m, status = 400) => { throw Object.assign(new Error(m), { status }); };
export const channelOf = (t) => CHANNELS[t.channel]?.name || { email: 'Email', web: 'Contact form', account: 'Customer account', sms: 'Text message', call: 'Phone call' }[t.channel] || t.channel;
/** The tabs over every page of the inbox. The email pages are in src/campaigns-web.js. */
const TABS = [['/admin/inbox', 'Conversations'], ['/admin/inbox/approve', 'Approve emails'], ['/admin/inbox/campaigns', 'Email campaigns'], ['/admin/inbox/answers', 'Reviewed answers'], ['/admin/inbox/service', 'Email service']];
export const tabs = (on) => h`<nav class="seg crm-tabs" aria-label="Inbox">${TABS.map(([u, t]) => h`<a href="${u}" ${raw(u === on ? 'aria-current="page"' : '')}>${t}</a>`)}</nav>`;
/** Catches a refusal and shows the same page again with the reason. */
export const trying = (page, work) => async (req, res) => { try { res.redirect(303, await work(req, res)); } catch (e) { if (!e.status) throw e; const p = page(req, note('bad', e.message)); res.status(p ? e.status : 404).send(p || 'Not found'); } };

/** Which rows this member of staff may open: their own deals, the shared queue, what AI handles, and what was given to them. */
const MAY = (a) => `(${a.can('tickets') ? '1=1' : 'i.sales=1'} AND ${C.isManager(a) ? '1=1' : `(i.deal_id IS NULL OR t.assigned=${Number(a.id)} OR EXISTS(SELECT 1 FROM crm_deals d WHERE d.id=i.deal_id AND ${C.seesDeal(a)}))`})`;
const ROWS = 'SELECT i.*,t.subject,t.status,t.channel,t.category,t.name tname,t.handler,t.assigned,t.wants,t.updated said,p.name pname,c.starts,c.status cstatus,l.name lname,c.topic FROM inbox i LEFT JOIN tickets t ON t.id=i.ticket_id LEFT JOIN crm_people p ON p.id=i.person_id LEFT JOIN sales_calls c ON c.id=i.call_id LEFT JOIN sales_leads l ON l.id=c.lead_id';
const HERE = "(t.id IS NULL OR t.category IN ('support','sales'))";
/** While no AI is connected, or a person was asked for, nobody answers yet, whatever the record says. */
const responder = (a, t) => (a.hold && a.kind === 'ai' ? 'AI has stopped. It waits for a person' : a.kind === 'person' && !a.id ? 'It waits for a person' : a.kind === 'ai' && (t.wants || setting(`${setting(`job_${jobOf(t)}_provider`)}_on`) !== '1') ? 'Nobody yet' : a.name);
const tag = (x) => (['stop', 'complaint'].includes(x.label) ? h`<span class="tag">${LABELS[x.label]}</span>` : LABELS[x.label]);

export function inboxAdmin(admin, { show, table }) {
  const may = need('sales'), manager = need('sales_manage'), text = (req, k, n = 200) => String(req.body[k] || '').trim().slice(0, n);
  const FILTERS = { open: 'Needs an answer', mine: 'Mine', all: 'Everything' };
  admin.get('/inbox', may, (req, res) => {
    I.gather();
    const f = Object.hasOwn(FILTERS, req.query.show) ? req.query.show : 'open', label = Object.hasOwn(LABELS, req.query.label) ? req.query.label : '', a = req.admin;
    const list = all(`${ROWS} WHERE ${HERE} AND ${MAY(a)} ${f === 'open' ? "AND (t.status='open' OR (c.status='booked' AND c.starts>strftime('%Y-%m-%dT%H:%M:%fZ','now')))" : f === 'mine' ? `AND (t.assigned=${a.id} OR c.host=${a.id} OR EXISTS(SELECT 1 FROM crm_deals d WHERE d.id=i.deal_id AND d.owner_id=${a.id}))` : ''} ${label ? 'AND i.label=?' : ''} ORDER BY (i.risk IS NOT NULL AND t.status='open') DESC,coalesce(t.updated,i.created) DESC LIMIT 300`, ...(label ? [label] : []));
    res.send(show(req, 'Inbox', h`${tabs('/admin/inbox')}<p>Contact forms, chats, emails and booked calls about sales, in one place. ${a.can('tickets') ? 'Other questions are under Tickets.' : ''}</p>
<form class="bar crm-find">${select('Show', 'show', Object.entries(FILTERS), f)}${select('Kind', 'label', [['', 'All'], ...Object.entries(LABELS)], label)}<button class="btn small">Show</button></form>
${table(['From', 'About', 'Kind', 'Through', 'Who answers', 'Last message'], list.map((x) => [h`<a href="/admin/inbox/${x.id}">${x.pname || x.tname || x.lname || 'Not given'}</a>`, x.subject || x.topic || 'A call', h`${tag(x)}${x.risk && h`<br><small class="late tag">${RISKS[x.risk]?.name}</small>`}`, x.call_id ? 'Booked call' : channelOf(x), x.call_id ? speak(x.starts, office()) : responder(active({ ticket: x.ticket_id }), x), when(x.said || x.created)]), 'Nothing waits here.')}`, '', h``));
  });

  // ---- Reviewed answers
  const answers = (req, msg) => {
    const list = I.reviewedAnswers(), used = new Map(list.map((x) => [x.copy_number, x.phrases])), boss = C.isManager(req.admin), texts = copyBlocks().filter((c) => c.state === 'approved');
    return show(req, 'Reviewed answers', h`${tabs('/admin/inbox/answers')}<p>These are the only words that AI may send by itself to someone who asks about sales, and only while the mode is AI-run. Each text was approved by a second person under Sales wording. An answer is used when the message contains one of its phrases. When none fits, or two fit equally well, a person answers.</p>
<p class="note">Mode for email now: ${MODES[modeFor({ channel: 'email' })]}.</p>${table(['Text', 'Product', 'Phrases'], list.map((x) => [h`<b>${x.name}</b><br><small class="said">${x.text}</small>`, productName(x.product), x.phrases]), 'No reviewed answers yet.')}
${boss && card('Add or change phrases', texts.length ? h`<form method="post" action="/admin/inbox/answers" class="form">${select('Approved text', 'number', texts.map((c) => [c.number, `${c.name}, ${productName(c.product)}, ${c.language}${used.has(c.number) ? ' (in use)' : ''}`]), '')}${area('Phrases, one on each line', 'phrases', '', { rows: 4, optional: true, hint: 'For example: what are your fees. Leave empty to stop using the text.' })}<button class="btn">Save</button></form>` : h`<p>No text is approved yet. Write one under <a href="/admin/wording">Sales wording</a>.</p>`)}`, msg, h``);
  };
  admin.get('/inbox/answers', may, (req, res) => res.send(answers(req)));
  admin.post('/inbox/answers', may, manager, trying(answers, (req) => { I.saveAnswer(req.body, req.admin); audit(req.admin, 'Changed a reviewed answer', `Text ${Number(req.body.number)}`); return '/admin/inbox/answers?ok=1'; }));

  // ---- One conversation, or one booked call
  const find = (req) => one(`${ROWS} WHERE i.id=? AND ${HERE} AND ${MAY(req.admin)}`, Number(req.params.id) || 0);
  const missing = (req) => show(req, 'Not found', h`${tabs('')}<p>This conversation is gone, moved to complaints or security, or belongs to a colleague.</p>`, '', h``);
  const conversation = (req, msg) => {
    const x = find(req); if (!x) return missing(req);
    const a = req.admin, p = x.person_id && C.getPerson(x.person_id), d = x.deal_id && C.getDeal(x.deal_id), url = `/admin/inbox/${x.id}`, who = p && C.maySeePerson(a, p.id) ? h`<a href="/admin/crm/people/${p.id}">${p.name}</a>` : x.pname || x.tname || x.lname;
    const facts = (more) => card('About them', h`<dl class="facts"><div><dt>Name</dt><dd>${who}</dd></div>${d && h`<div><dt>Deal</dt><dd>${productName(d.line)}, ${C.STAGES[d.stage]}</dd></div>`}${p && h`<div><dt>Contact</dt><dd>${p.opted_out ? 'They asked us to stop, on every channel' : p.paused ? 'Selling is paused' : 'Allowed when the rules allow it'}</dd></div>`}${more || ''}</dl>`);
    if (x.call_id) return show(req, 'Booked call', h`${tabs('')}<div class="grid2"><div>${card('Call', h`<p>${speak(x.starts, office())}. ${{ booked: 'It is booked.', done: 'It took place.', missed: 'It was missed.', cancelled: 'It was cancelled.' }[x.cstatus]}</p><p>${x.topic}</p><p><a class="btn" href="/admin/crm/brief/call/${x.call_id}">Read the brief</a></p>`)}</div><div>${facts()}</div></div>`, msg, h``);
    const t = one('SELECT * FROM tickets WHERE id=?', x.ticket_id), now = active({ ticket: t.id }), said = history(t.id, true), draft = said.findLast((m) => m.author === 'draft'), open = I.openQuestions(null, t.id), last = said.findLast((m) => m.author === 'customer' && !m.intake), hit = last && I.suggest(last.body, d?.line), mine = now.kind === 'person' && now.id === a.id, free = !now.id || mine;
    const gate = d && !p.opted_out ? mayContact(d.id, 'email', null, undefined, { actor: { kind: 'person', id: a.id }, save: false }) : null, items = p ? all("SELECT * FROM outreach_items WHERE person_id=? AND state IN ('sent','unknown') ORDER BY created DESC LIMIT 20", p.id) : [], others = p ? all(`${ROWS} WHERE i.person_id=? AND i.id<>? AND ${HERE} AND ${MAY(a)} ORDER BY i.id DESC LIMIT 20`, p.id, x.id) : [];
    const h_ = now.handback, day = wall(workday(7), office()).slice(0, 10), rev = h`<input type="hidden" name="rev" value="${now.rev}">`;
    return show(req, t.subject || ref(t.id), h`${tabs('')}${x.risk && h`<p class="note warn"><b>${RISKS[x.risk]?.name}.</b> AI has stopped here.${RISKS[x.risk]?.pause ? ' Selling to this person is paused on every channel. Look after the person first.' : ''}</p>`}
<div class="grid2"><div>${card('Conversation', h`${thread(said.filter((m) => m.author !== 'draft'))}${said.some((m) => m.author === 'ai') && h`<details class="edit"><summary>An answer by AI was wrong</summary><form method="post" action="${url}/wrong" class="form">${select('Which one', 'message', said.filter((m) => m.author === 'ai').slice(-10).reverse().map((m) => [m.id, `${when(m.created)}: ${String(m.body).slice(0, 60)}`]))}${field('What was wrong?', 'why', { attrs: 'maxlength="500"' })}<button class="btn small">Save</button></form><p class="fine">This counts in the report. To correct it for the customer, take over and write to them.</p></details>`}`)}
${free ? card('Answer', h`<form method="post" action="${url}" class="form"><input type="hidden" name="do" value="reply">${rev}${draft ? h`<p class="note">AI or a reviewed text suggested these words. Read them before you send.</p>` : hit ? h`<p class="note">This reviewed text fits: ${hit.name}.</p>` : ''}${area('Your message', 'body', draft?.body || (hit ? I.fillName(hit.text, t.name) : ''), { rows: 8 })}
${open.length > 0 && h`<fieldset><legend>Which questions does this answer?</legend>${open.map((q) => h`<label class="check"><input type="checkbox" name="done" value="${q.id}" checked> <span>${q.text}</span></label>`)}</fieldset>`}<button class="btn">Send</button>${!mine && h`<p class="fine">When you send, you take over and AI stops.</p>`}</form>
${gate && !gate.allowed && h`<details class="edit"><summary>You can answer their question. We may not start new sales messages now</summary><ul>${gate.reasons.map((r) => h`<li>${r.reason}</li>`)}</ul></details>`}<form method="post" action="${url}" class="bar">${rev}<button class="btn small plain" name="do" value="draft">Ask AI for a draft</button></form>`) : card('Answer', h`<p>${now.name} is answering. Take over first, if you need to.</p>`)}</div>
<div>${card('Who answers', h`<p><b>${responder(now, t)}</b></p>${h_ && h`<p>Until ${date(h_.until)}. Goal: ${h_.goal}${h_.limits && h`<br>Limits: ${h_.limits}`}</p>`}<p class="fine">${nowText()}</p>${!mine && h`<form method="post" action="${url}">${rev}<button class="btn" name="do" value="take">Take over</button></form>`}
${now.kind === 'person' || now.hold ? h`<details class="edit"><summary>Return to AI</summary><form method="post" action="${url}" class="form"><input type="hidden" name="do" value="back">${rev}${field('What should AI do next?', 'goal', { attrs: 'maxlength="500"' })}${area('What it may not do', 'limits', '', { rows: 2, optional: true })}${area('What was agreed so far', 'summary', '', { rows: 3, hint: 'AI reads this, so that it does not ask again.' })}${field('Until', 'until', { type: 'date', value: day, hint: `At most ${LONGEST} days` })}<button class="btn">Return to AI</button></form></details>` : ''}`)}
${card('Kind', h`<p>${tag(x)}${x.label_by && h` <small>Set by ${x.label_by}</small>`}</p><form method="post" action="${url}" class="bar"><input type="hidden" name="do" value="label">${select('Correct it', 'label', Object.entries(LABELS).filter(([k]) => k !== 'booking'), x.label)}<button class="btn small">Save</button></form><p class="fine">Stop closes every channel for this person. Complaint moves this to complaints.</p>`)}
${facts(h`<div><dt>Through</dt><dd>${channelOf(t)}, ${ref(t.id)}</dd></div>`)}${!p && t.email && h`<form method="post" action="${url}"><button class="btn small" name="do" value="person">Add to customer records</button></form>`}
${card('Open questions', open.length ? h`<ul>${open.map((q) => h`<li>${q.text}</li>`)}</ul>` : h`<p>None.</p>`)}${items.length > 0 && card('Messages we sent', h`<ul class="trail-log">${items.map((m) => h`<li class="said">${I.fillName(m.text, p.name)}<small>${STATES[m.state]}, ${when(m.sent || m.updated)}. <a href="/admin/outreach/message/${m.id}">Everything about it</a></small></li>`)}</ul>`)}${others.length > 0 && card('Other conversations', h`<ul>${others.map((o) => h`<li><a href="/admin/inbox/${o.id}">${o.subject || 'A booked call'}</a> ${tag(o)}</li>`)}</ul>`)}</div></div>`, msg, h``);
  };
  admin.get('/inbox/:id', may, (req, res) => { const ok = find(req); res.status(ok ? 200 : 404).send(ok ? conversation(req) : missing(req)); });
  admin.post('/inbox/:id', may, trying(conversation, async (req) => {
    const x = find(req), a = req.admin, b = req.body, at = `/admin/inbox/${x?.id}`; if (!x?.ticket_id) fail('This cannot be changed here.', 404); const t = { ticket: x.ticket_id };
    if (b.do === 'reply') I.reply(I.getRow(x.id), a, b.body, { rev: b.rev, done: [b.done || []].flat().map(Number) });
    else if (b.do === 'take') takeOver(t, a, b.rev);
    else if (b.do === 'back') { giveBack(t, a, { ...b, until: b.until && `${b.until}T23:59:59Z` }); addMessage(x.ticket_id, 'note', `Returned to AI by ${a.name}. Goal: ${text(req, 'goal', 500)}`); }
    else if (b.do === 'label') { I.relabel(I.getRow(x.id), b.label, a); if (b.label === 'complaint') return '/admin/inbox?ok=1'; }
    else if (b.do === 'draft') await I.draftFor(I.getRow(x.id));
    else if (b.do === 'person') I.addToRecords(I.getRow(x.id), a);
    else fail('Nothing was changed.');
    return `${at}?ok=1`;
  }));

  // ---- The brief before a call or a meeting
  admin.get('/crm/brief/:kind/:id', may, (req, res) => {
    const b = ['call', 'meeting'].includes(req.params.kind) && I.brief(req.params.kind, req.params.id), a = req.admin;
    if (!b || !(C.isManager(a) || b.meeting.host === a.id || (b.person ? C.maySeePerson(a, b.person.id) : !b.meeting.host))) return res.status(404).send(show(req, 'Not found', h`<p>This meeting is gone, or it belongs to a colleague.</p>`, '', h``));
    const list = (l, none) => (l.length ? h`<ul class="trail-log">${l.map((x) => h`<li class="said">${x.text}<small>${[x.who, x.at && when(x.at)].filter(Boolean).join(', ')}</small></li>`)}</ul>` : h`<p>${none}</p>`);
    return res.send(show(req, `Brief: ${b.name}`, h`<p>${speak(b.meeting.starts, office())}, ${b.meeting.minutes} minutes.${b.topic && ` About: ${b.topic}.`} ${b.deal && `${productName(b.deal.line)}, ${C.STAGES[b.deal.stage]}.`} ${b.person && h`<a href="/admin/crm/people/${b.person.id}">Open the record</a>`}</p>
<div class="grid2"><div>${card('Open questions', list(b.open, 'None that we know of.'))}${card('What they asked', list(b.asked, 'Nothing is written down.'))}</div><div>${card('What may not be said', h`<ul>${b.never.map((x) => h`<li>${x}</li>`)}</ul>`)}${card('What they were sent', list(b.sent, 'Nothing yet.'))}${b.handed && card('Handover notes', h`<p class="said">${b.handed}</p>`)}</div></div>`, '', h``));
  });
}
