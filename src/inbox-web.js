/** Admin pages for sales beside the inbox: the tabs, reviewed answers, and the brief before a meeting. */
import { h, raw, when } from './html.js';
import { area, select, note } from './views.js';
import { audit } from './db.js';
import { need } from './auth.js';
import { card } from './panel.js';
import { office, speak } from './worktime.js';
import { productName, copyBlocks } from './approvals.js';
import { modeFor, MODES } from './outreach-gate.js';
import * as C from './crm.js';
import * as I from './inbox.js';

const fail = (m, status = 400) => { throw Object.assign(new Error(m), { status }); };
/** The tabs over the pages about sales email. The list and the conversations are in src/desk-web.js, and the email pages in src/campaigns-web.js. */
const TABS = [['/admin/inbox/campaigns', 'Campaigns'], ['/admin/inbox/approve', 'Approve emails'], ['/admin/inbox/answers', 'Reviewed answers'], ['/admin/inbox/service', 'Sending', 'sales_manage']];
export const tabs = (on, a) => h`<nav class="seg crm-tabs" aria-label="Email campaigns">${TABS.filter(([, , p]) => !p || a.can(p)).map(([u, t]) => h`<a href="${u}" ${raw(u === on ? 'aria-current="page"' : '')}>${t}</a>`)}</nav>`;
/** Catches a refusal and shows the same page again with the reason. */
export const trying = (page, work) => async (req, res) => { try { res.redirect(303, await work(req, res)); } catch (e) { if (!e.status) throw e; const p = page(req, note('bad', e.message)); res.status(p ? e.status : 404).send(p || 'Not found'); } };

export function inboxAdmin(admin, { show, table }) {
  const may = need('sales'), manager = need('sales_manage');
  // ---- Reviewed answers
  const answers = (req, msg) => {
    const list = I.reviewedAnswers(), used = new Map(list.map((x) => [x.copy_number, x.phrases])), boss = C.isManager(req.admin), texts = copyBlocks().filter((c) => c.state === 'approved');
    return show(req, 'Reviewed answers', h`${tabs('/admin/inbox/answers', req.admin)}<p>These are the only words that AI may send by itself to someone who asks about sales, and only while the mode is AI-run. Each text was approved by a second person under Sales wording. An answer is used when the message contains one of its phrases. When none fits, or two fit equally well, a person answers.</p>
<p class="note">Mode for email now: ${MODES[modeFor({ channel: 'email' })]}.</p>${table(['Text', 'Product', 'Phrases'], list.map((x) => [h`<b>${x.name}</b><br><small class="said">${x.text}</small>`, productName(x.product), x.phrases]), 'No reviewed answers yet.')}
${boss && card('Add or change phrases', texts.length ? h`<form method="post" action="/admin/inbox/answers" class="form">${select('Approved text', 'number', texts.map((c) => [c.number, `${c.name}, ${productName(c.product)}, ${c.language}${used.has(c.number) ? ' (in use)' : ''}`]), '')}${area('Phrases, one on each line', 'phrases', '', { rows: 4, optional: true, hint: 'For example: what are your fees. Leave empty to stop using the text.' })}<button class="btn">Save</button></form>` : h`<p>No text is approved yet. Write one under <a href="/admin/wording">Sales wording</a>.</p>`)}`, msg, h``);
  };
  admin.get('/inbox/answers', may, (req, res) => res.send(answers(req)));
  admin.post('/inbox/answers', may, manager, trying(answers, (req) => { I.saveAnswer(req.body, req.admin); audit(req.admin, 'Changed a reviewed answer', `Text ${Number(req.body.number)}`); return '/admin/inbox/answers?ok=1'; }));

  // ---- The brief before a call or a meeting
  admin.get('/crm/brief/:kind/:id', may, (req, res) => {
    const b = ['call', 'meeting'].includes(req.params.kind) && I.brief(req.params.kind, req.params.id), a = req.admin;
    if (!b || !(C.isManager(a) || b.meeting.host === a.id || (b.person ? C.maySeePerson(a, b.person.id) : !b.meeting.host))) return res.status(404).send(show(req, 'Not found', h`<p>This meeting is gone, or it belongs to a colleague.</p>`, '', h``));
    const list = (l, none) => (l.length ? h`<ul class="trail-log">${l.map((x) => h`<li class="said">${x.text}<small>${[x.who, x.at && when(x.at)].filter(Boolean).join(', ')}</small></li>`)}</ul>` : h`<p>${none}</p>`);
    return res.send(show(req, `Brief: ${b.name}`, h`<p>${speak(b.meeting.starts, office())}, ${b.meeting.minutes} minutes.${b.topic && ` About: ${b.topic}.`} ${b.deal && `${productName(b.deal.line)}, ${C.STAGES[b.deal.stage]}.`} ${b.person && h`<a href="/admin/crm/people/${b.person.id}">Open the record</a>`}</p>
<div class="grid2"><div>${card('Open questions', list(b.open, 'None that we know of.'))}${card('What they asked', list(b.asked, 'Nothing is written down.'))}</div><div>${card('What may not be said', h`<ul>${b.never.map((x) => h`<li>${x}</li>`)}</ul>`)}${card('What they were sent', list(b.sent, 'Nothing yet.'))}${b.handed && card('Handover notes', h`<p class="said">${b.handed}</p>`)}</div></div>`, '', h``));
  });
}
