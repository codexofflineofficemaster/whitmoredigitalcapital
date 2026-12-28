/** Pages for the daily plan, suggestions, the queue, the AI roles, the six reports, the record of one message, and the private page of a partner. */
import { Router } from 'express';
import { h, raw, when, date } from './html.js';
import { page as sitePage, hero, field, area, select, note } from './views.js';
import { all, one, now, setting, setSetting, audit } from './db.js';
import { need, limit } from './auth.js';
import { card, bars } from './panel.js';
import { csv, download } from './admin-more.js';
import { SITE_URL } from './env.js';
import { PROVIDERS } from './defaults.js';
import { sign } from './security.js';
import { trying } from './inbox-web.js';
import { office, addDays, wall } from './worktime.js';
import { CHANNELS, getCopy, productName } from './approvals.js';
import { getLicence } from './markets.js';
import { modeFor, MODES } from './outreach-gate.js';
import { getItem, STATES } from './outreach.js';
import { getPartner, partnerWaits, came } from './partners.js';
import { dayCards } from './crm-web.js';
import * as C from './crm.js';
import * as R from './sales-reports.js';
import * as P from './planner.js';
import * as J from './jobs.js';
import * as A from './ai-roles.js';
import * as S from './sales-ai.js';

const fail = (m, status = 400) => { throw Object.assign(new Error(m), { status }); };
const cents = (n) => `$${((n || 0) / 100).toFixed(2)}`, usd = (n) => (n === null || n === undefined ? '' : `$${n.toFixed(2)}`), some = (n) => (n || '');
const time = (m) => (m === null ? 'No answer yet' : m < 60 ? `${Math.round(m)} minutes` : m < 2880 ? `${(m / 60).toFixed(1)} hours` : `${(m / 1440).toFixed(1)} days`);
/** What the plan calls the roles of the team, and the ticks that give each one. A partner gets no login. */
export const TEAM_ROLES = [['Salesperson', 'Enquiries', 'Their own deals and the shared queue, calls and meetings'], ['Sales manager', 'Enquiries, and Sales manager', 'Every deal, assigning, budgets, exports with a reason'], ['Marketing', 'Pages and articles, and Adverts', 'Content, adverts, landing pages and reports. No private conversations'], ['Compliance', 'Licences, legal approvals and wording', 'Every rule and the full log, and may stop anything'], ['Partner', 'No login. A private link under Lead sources, Partners', 'Their own referrals and a simple state'], ['Owner', 'Super admin', 'Everything']];

// ---- A partner's own page. The address holds a signature, and works only while the partnership is in order.
const code = (p) => sign(`partner page ${p.id} ${p.code} ${p.agreement} ${p.agreed_on}`);
export const partnerPage = (p) => (partnerWaits(p) ? '' : `${SITE_URL}/partner/${p.id}/${code(p)}`);
/** The people a partner sent, each once, with the day and a simple state. No name and no detail. */
export function sentBy(p) {
  const list = all(`SELECT person_id id,min(at) at FROM (SELECT r.person_id,t.created at FROM sales_touches t JOIN crm_refs r ON r.lead_id=t.lead_id WHERE t.campaign=? AND t.kind<>'customer' UNION ALL SELECT c.id,t.created FROM sales_touches t JOIN crm_people c ON c.customer_id=t.customer_id WHERE t.campaign=? AND t.kind<>'customer'
    UNION ALL SELECT f.person_id,f.got FROM lead_facts f JOIN lead_batches b ON b.id=f.batch_id WHERE b.partner_id=? AND f.person_id IS NOT NULL) GROUP BY person_id ORDER BY at DESC LIMIT 500`, p.code, p.code, p.id);
  return list.map((x) => { const d = all('SELECT stage FROM crm_deals WHERE person_id=?', x.id).map((y) => y.stage); return { day: x.at.slice(0, 10), state: d.includes('customer') ? 'Became a customer' : d.some((s) => s !== 'closed') ? 'In contact' : 'Finished' }; });
}
export const partnerPages = Router();
partnerPages.get('/partner/:id/:code', limit('partner', 60, 15), (req, res) => {
  const p = getPartner(req.params.id), ok = p && !partnerWaits(p) && req.params.code === code(p); res.set('Cache-Control', 'no-store'); res.set('Referrer-Policy', 'no-referrer');
  if (!ok) return res.status(404).send(sitePage(req, { title: 'Page not found', index: false, chat: false, body: hero('This page is closed', 'Ask your contact at Whitmore for a new link.') }));
  const n = came(p.code), list = sentBy(p); return res.send(sitePage(req, { title: 'Your referrals', index: false, chat: false, body: h`${hero('Your referrals', `For ${p.name}. We show how many people came through you and how far they are. We cannot show who they are.`)}<section><div class="wrap"><p>${n.visits} visits through your link. ${list.length} people. ${list.filter((x) => x.state === 'Became a customer').length} became customers.</p>${list.length > 0 && h`<div class="scroll"><table><thead><tr><th>Came on</th><th>State</th></tr></thead><tbody>${list.map((x) => h`<tr><td>${date(x.day)}</td><td>${x.state}</td></tr>`)}</tbody></table></div>`}<p>Nothing is paid for a referral.</p></div></section>` }));
});

export function automationAdmin(admin, { show, table }) {
  const may = need('sales'), manager = need('sales_manage');
  const tabs = (a, on) => h`<nav class="seg crm-tabs" aria-label="Today">${[['/admin/today', 'Plan'], ['/admin/today/suggestions', 'Suggestions'], ...(C.isManager(a) ? [['/admin/today/queue', 'Queue'], ['/admin/today/roles', 'AI roles']] : [])].map(([u, t]) => h`<a href="${u}" ${raw(u === on ? 'aria-current="page"' : '')}>${t}</a>`)}</nav>`;

  // ---- The plan of the day
  const plan = (req, msg) => {
    const a = req.admin, boss = C.isManager(a), who = boss && Number(req.query.who) ? one('SELECT id,name FROM admins WHERE id=?', Number(req.query.who)) || a : a, list = P.planOf(who.id), left = list.filter((x) => !x.done), day = P.today(), rest = who.id === a.id ? dayCards(req, left.filter((x) => x.kind === 'task').map((x) => x.ref_id)) : null, done = (x) => x.kind === 'task' && h`<form method="post" action="/admin/crm/tasks/${x.ref_id}"><input type="hidden" name="back" value="/admin/today"><button class="btn small plain">Done</button></form>`;
    return show(req, who.id === a.id ? 'Today' : `Today, ${who.name}`, h`${tabs(a, '/admin/today')}${rest?.note}<p>${date(day)}. ${list.length ? `${list.length - left.length} of ${list.length} done.` : ''} Most urgent first. A line is done when the record says so. Mode now: ${MODES[modeFor({ employee: who.id })]}.</p>
<div class="${rest ? 'grid2' : ''}"><div>${card('To do', table(['What', 'Who', 'Why', ''], left.map((x) => [h`<a href="${x.link}">${P.PKINDS[x.kind]}</a>`, x.name || 'Not in the records', x.why, done(x)]), list.length ? 'Everything on the list is done.' : `No plan yet. It is made on working days at ${setting('plan_time')}.`))}
${list.length > left.length && h`<details class="edit"><summary>Done (${list.length - left.length})</summary><ul>${list.filter((x) => x.done).map((x) => h`<li>${P.PKINDS[x.kind]}: ${x.name}</li>`)}</ul></details>`}${rest?.left}</div>${rest && h`<div>${rest.right}</div>`}</div>${rest?.below}
${boss && card('The team', h`${table(['Who', 'Done', 'People who wait for an answer'], P.teamPlan().map((x) => [h`<a href="/admin/today?who=${x.id}">${x.name}</a>`, `${x.done} of ${x.lines}`, x.waits]), 'Nobody has the permission for sales yet.')}<form method="post" action="/admin/today" class="bar"><button class="btn small">Bring the plan up to date</button></form><p class="fine">This also looks for deals that nobody handles. It adds lines and moves none.</p>`)}`, msg, h``);
  };
  admin.get('/today', may, (req, res) => res.send(plan(req)));
  admin.post('/today', may, manager, trying(plan, (req) => { P.planDay(); audit(req.admin, 'Brought the daily plan up to date'); return '/admin/today?ok=1'; }));

  // ---- Suggestions
  const suggestions = (req, msg) => {
    const a = req.admin, list = S.openProposals(a), give = list.filter((x) => x.action === 'assign'), rest = list.filter((x) => x.action !== 'assign');
    const row = (x) => h`<li><div><a href="/admin/crm/people/${x.person_id}">${x.name}</a>, ${productName(x.line)}<br><b>${S.inWords(x)}</b><small>${x.role === 'rules' ? 'By plain rules' : `AI, ${A.ROLES[x.role]?.name}`}. ${x.why}</small></div><form method="post" action="/admin/today/suggestions/${x.id}" class="bar">${x.action === 'task' && field('Other words', 'title', { optional: true, attrs: 'maxlength="200"' })}<button class="btn small" name="do" value="yes">Use it</button><button class="btn small plain" name="do" value="no">Do not use</button></form></li>`;
    return show(req, 'Suggestions', h`${tabs(a, '/admin/today/suggestions')}<p>Nothing here happens before a person decides. A campaign that you accept still needs approval for each email.</p>
${C.isManager(a) && card(`Deals that nobody handles (${give.length})`, give.length ? h`<ul class="trail-log">${give.slice(0, 50).map(row)}</ul><form method="post" action="/admin/today/suggestions" class="bar">${give.map((x) => h`<input type="hidden" name="id" value="${x.id}">`)}<button class="btn small">Use all ${give.length}</button></form>` : h`<p>None.</p>`)}
${card('Next steps', rest.length ? h`<ul class="trail-log">${rest.map(row)}</ul>` : h`<p>None. AI suggests steps only where its role is on and the mode is Assisted or AI-run. You can do every step without it.</p>`)}`, msg, h``);
  };
  admin.get('/today/suggestions', may, (req, res) => res.send(suggestions(req)));
  admin.post('/today/suggestions', may, manager, trying(suggestions, (req) => { let n = 0; for (const id of [req.body.id || []].flat().slice(0, 200)) { if (S.getProposal(id)?.action !== 'assign') continue; try { S.decide(id, true, req.admin); n++; } catch (e) { if (!e.status) throw e; } } if (!n) fail('None of them could be used any more.', 409); return '/admin/today/suggestions?ok=1'; }));
  admin.post('/today/suggestions/:id', may, trying(suggestions, (req) => { S.decide(req.params.id, req.body.do === 'yes', req.admin, { title: req.body.title }); return '/admin/today/suggestions?ok=1'; }));

  // ---- The queue
  const queue = (req, msg) => {
    const n = J.counts(), wait = all("SELECT channel,count(*) n,min(send_at) next FROM outreach_items WHERE state='waiting' GROUP BY channel"), unsure = one("SELECT count(*) n FROM outreach_items WHERE state='unknown'").n, stop = one("SELECT reason FROM sales_stops WHERE scope='all' AND restarted IS NULL");
    return show(req, 'Queue', h`${tabs(req.admin, '/admin/today/queue')}${stop && h`<p class="note warn">Everything is stopped: ${stop.reason} Jobs wait too.</p>`}
${card('Messages that wait', h`${table(['Channel', 'Waiting', 'Next one from'], wait.map((x) => [CHANNELS[x.channel], x.n, when(x.next)]), 'No message waits.')}${unsure > 0 && h`<p class="late">${unsure} messages may or may not have arrived. A person has to look, under Approve emails or Calls and texts.</p>`}<p class="fine">Every rule is checked again just before a message leaves. The stop button is under <a href="/admin/outreach">Outreach control</a>.</p>`)}
${card('Jobs', h`<p>${Object.entries(J.JSTATES).map(([k, t]) => `${t}: ${n[k] || 0}`).join('. ')}.</p>${table(['Job', 'State', 'Tried', 'Last change', ''], J.jobs().map((x) => [h`${J.kindName(x.kind)}<br><small>${x.key}</small>`, h`${J.JSTATES[x.state]}${x.why && h`<br><small>${x.why}</small>`}`, x.tries, when(x.updated), h`<form method="post" action="/admin/today/queue/${x.id}" class="row">${['failed', 'cancelled'].includes(x.state) ? h`<button class="btn small" name="do" value="again">Try again</button>` : ''}${x.state === 'waiting' ? h`<button class="btn small plain" name="do" value="drop">Cancel</button>` : ''}</form>`]), 'No jobs yet.')}`)}
${card('Daily planning', h`<form method="post" action="/admin/today/queue" class="form"><div class="form cols">${field('Make the plan at', 'time', { type: 'time', value: setting('plan_time'), hint: `Working days, ${office().replace(/_/g, ' ')}` })}${field('Lines for one person', 'most', { type: 'number', value: setting('plan_max'), attrs: 'min="5" max="100"' })}${field('A deal stands still after, in days', 'stuck', { type: 'number', value: setting('stuck_days'), attrs: 'min="1" max="60"' })}${field('Questions for each AI role, a day', 'ai', { type: 'number', value: setting('ai_day_max'), attrs: 'min="0" max="200"' })}</div><button class="btn small">Save</button></form>`)}`, msg, h``);
  };
  admin.get('/today/queue', may, manager, (req, res) => res.send(queue(req)));
  admin.post('/today/queue', may, manager, trying(queue, (req) => { P.savePlanning(req.body, req.admin); return '/admin/today/queue?ok=1'; }));
  admin.post('/today/queue/:id', may, manager, trying(queue, (req) => { (req.body.do === 'again' ? J.again : J.drop)(req.params.id, req.admin); return '/admin/today/queue?ok=1'; }));

  // ---- The AI roles
  const roles = (req, msg) => {
    const top = req.admin.role === 'super';
    const one_ = (k) => {
      const r = A.roleOf(k), no = A.roleWaits(k), used = A.spent(k);
      return card(r.name, h`<p><span class="state ${no ? 'off' : 'on'}">${no ? 'Off' : 'On'}</span> ${no}</p><p>${r.does}</p><p class="fine">Stays with people: ${r.person}.</p><p>Used this month: ${cents(used)} of ${cents(r.budget)}. ${PROVIDERS[r.provider]}, ${r.model || 'no model chosen'}.</p>
${top && h`<form method="post" action="/admin/today/roles/${k}" class="form cols"><input type="hidden" name="do" value="save">${select('Switch', 'live', [[0, 'Off'], [1, 'On']], r.live ? 1 : 0)}${select('Provider', 'provider', [['', 'As under AI'], ...Object.entries(PROVIDERS)], r.own)}${field('Limit a month, in US dollars', 'dollars', { value: (r.budget / 100).toFixed(2), attrs: 'inputmode="decimal"' })}<button class="btn small">Save</button></form>`}
${r.prompt && h`<details class="edit"><summary>Instructions and test conversations</summary><p>The program adds fixed rules to every version. A version works only after it passed all ${S.CASES.length} test conversations with the model in use. A test asks the provider, and counts toward the limit.</p>${S.prompts(k).map((p) => h`<div><p><b>Version ${p.version}</b>, ${{ draft: 'not in use', live: 'in use', replaced: 'replaced' }[p.state]}. ${p.tested ? `Passed with ${p.tested}.` : p.results ? 'Did not pass.' : 'Not tested yet.'}</p><p class="said">${p.text}</p>${p.results && h`<ul>${p.results.map((x) => h`<li>${x.ok ? 'Passed' : 'Failed'}: ${x.name}</li>`)}</ul>`}${top && p.state !== 'replaced' && h`<form method="post" action="/admin/today/roles/${k}" class="row"><input type="hidden" name="id" value="${p.id}"><button class="btn small" name="do" value="test">Test now</button>${p.state === 'draft' && h`<button class="btn small plain" name="do" value="use">Use this version</button>`}</form>`}</div>`)}
${top && h`<form method="post" action="/admin/today/roles/${k}" class="form"><input type="hidden" name="do" value="write">${area('New version', 'text', A.livePrompt(k)?.text || '', { rows: 4 })}<button class="btn small">Save as a new version</button></form>`}</details>`}`);
    };
    return show(req, 'AI roles', h`${tabs(req.admin, '/admin/today/roles')}<p>Every role starts off, with a limit of zero. The whole sales department works without any of them. No role may send a message or publish by itself.${!top && ' A super admin can change them.'}</p>${Object.keys(A.ROLES).filter((k) => A.ROLES[k].ai).map(one_)}
${card('Roles that need no AI', table(['Role', 'What it does', 'Stays with people'], Object.values(A.ROLES).filter((r) => !r.ai).map((r) => [h`<a href="${r.link}">${r.name}</a>`, r.does, r.person])))}
${top && card('What the providers charge', h`<p>US dollars for a million tokens, from the price list of the provider. Without a price a limit cannot be counted, so a role stays off.</p><form method="post" action="/admin/today/roles" class="form"><div class="form cols">${Object.entries(PROVIDERS).flatMap(([k, t]) => [['in', 'read'], ['out', 'written']].map(([d, w]) => field(`${t}, ${w}`, `${k}_price_${d}`, { value: setting(`${k}_price_${d}`), optional: true, attrs: 'inputmode="decimal"' })))}</div><button class="btn small">Save prices</button></form>`)}
${card('Last questions to AI', table(['When', 'Role', 'About', 'Result', 'Cost'], A.runs(40).map((x) => [when(x.created), A.ROLES[x.role]?.name || x.role, h`${JSON.parse(x.refs).join(', ')}${x.mode === 'test' && ' (test)'}`, h`${{ asking: 'Asking', done: 'Answered', refused: 'Not usable', failed: 'Failed' }[x.result]}${x.why && h`<br><small>${x.why}</small>`}`, x.cost === null ? '' : `${x.cost.toFixed(3)} cents`]), 'No role has asked anything yet.'))}`, msg, h``);
  };
  admin.get('/today/roles', may, manager, (req, res) => res.send(roles(req)));
  admin.post('/today/roles', need('super'), trying(roles, (req) => {
    const keys = Object.keys(PROVIDERS).flatMap((k) => [`${k}_price_in`, `${k}_price_out`]), v = keys.map((k) => String(req.body[k] ?? '').trim()); if (v.some((x) => x !== '' && !(/^\d+(\.\d+)?$/.test(x) && Number(x) <= 10000))) fail('Write each price as a number, such as 3 or 0.25.');
    keys.forEach((k, i) => setSetting(k, v[i])); audit(req.admin, 'Changed the prices of AI providers'); return '/admin/today/roles?ok=1';
  }));
  admin.post('/today/roles/:role', need('super'), limit('airole', 40, 15), trying(roles, async (req) => {
    const b = req.body, k = req.params.role; if (!Object.hasOwn(A.ROLES, k)) fail('That role does not exist.', 404);
    if (b.do === 'save') A.saveRole(k, b, req.admin); else if (b.do === 'write') S.writePrompt(k, b.text, req.admin); else if (b.do === 'use') S.usePrompt(b.id, req.admin); else if (b.do === 'test') await S.testPrompt(b.id, req.admin); else fail('Nothing was changed.'); return '/admin/today/roles?ok=1';
  }));

  // ---- Reports
  const SPANS = { 7: '7 days', 28: '28 days', 90: '90 days' }, anyReport = (req, res, next) => (Object.keys(R.REPORTS).some((r) => R.maySee(req.admin, r)) ? next() : need('sales')(req, res, next));
  const chosen = (q) => { const y = addDays(P.today(), -1); try { return R.period(q.from || addDays(q.to || y, -27), q.to || y); } catch { return R.period(addDays(y, -27), y); } };
  const NAME = { source: 'Source', person: 'Salesperson' }, percent = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '');
  const num = (x) => h`<div class="num">${x}</div>`, tiles = (l) => h`<div class="big">${l.map(([n, t]) => h`<div><b>${n}</b><small>${t}</small></div>`)}</div>`, list = (l) => l.map((x) => `${x.amount} ${x.asset}`).join(', ') || 'None';
  /** Each report gives what the page shows and the rows of the spreadsheet, from the same figures. */
  const MAKE = {
    pipeline(p, a) {
      const who = R.only(a), names = a.can('sales'), r = R.pipeline(p, who), f = C.isManager(a) ? R.forecast() : null, t = r.totals, cols = ['leads', 'qualified', 'meetings', 'customers'], by = (l, title) => table([title, 'New leads', 'Qualified', 'Meetings held', 'Customers'], l.map((x) => [x.key, ...cols.map((c) => some(x[c]))]), 'Nothing in this period.');
      return { rows: [['part', 'name', ...cols, 'open now', 'days in stage'], ...['sources', ...(names ? ['people'] : [])].flatMap((k) => r[k].map((x) => [k === 'sources' ? 'source' : 'salesperson', x.key, ...cols.map((c) => x[c]), '', ''])), ...r.stages.map((s) => ['stage', C.STAGES[s.stage], s.came, '', '', '', s.now, s.days === null ? '' : s.days.toFixed(1)]), ...r.reasons.map(([k, n]) => ['closed because', names ? k : 'Reason', n])],
        body: h`${card('In this period', tiles([[t.leads, 'new leads'], [t.qualified, 'qualified'], [t.meetings, 'meetings held'], [t.customers, 'new customers'], [t.closed, 'closed']]))}${card('Stages', num(table(['Stage', 'Open now', 'Came here in this period', 'Usual time in this stage'], r.stages.map((s) => [C.STAGES[s.stage], s.now, some(s.came), s.days === null ? '' : `${s.days.toFixed(1)} days`]))))}${card('Sources', num(by(r.sources, NAME.source)))}${names && card('Salespeople', num(by(r.people, NAME.person)))}${names && card('Why deals closed', r.reasons.length ? table(['Reason', 'Deals'], r.reasons) : h`<p>None closed in this period.</p>`)}
${f && card('Estimate', f.enough ? h`<p class="note warn">This is an estimate, not a promise. It takes how often deals of the last half year became customers, and applies it to the open ones. Never show it to a customer.</p>${num(table(['Stage', 'Open now', 'Usually become customers', 'Estimated customers'], f.rows.map((x) => [C.STAGES[x.stage], x.open, `${Math.round(x.share * 100)}%`, x.expected.toFixed(1)])))}` : h`<p>No estimate yet. ${f.finished} deals have finished in the last half year. It needs at least ${R.ENOUGH}.</p>`)}<p class="fine">Each person counts once as a customer. Practice records are left out.</p>` };
    },
    speed(p, a) {
      const r = R.speed(p, R.only(a)), l = [['Conversations started', r.asked], ['Answered', r.answered], ['Still without an answer', r.waiting], ['Usual time to the first reply', time(r.median)], ['The same, by a person', r.person === null ? 'None' : time(r.person)], ['The same, by AI', r.ai === null ? 'None' : time(r.ai)], [`Answered within ${r.hours} hours`, `${r.intime} ${percent(r.intime, r.answered)}`], ['Follow-ups that were due', r.due], ['Done late, or still open', r.late], ['Follow-ups overdue now', r.overdue], ['Meetings held', r.held], ['Meetings missed', r.missed], ['Meetings cancelled', r.cancelled], ['Meetings without a result noted', r.unsettled]];
      return { rows: [['figure', 'value'], ...l], body: h`${card('Speed', table(['Figure', ''], l))}<p class="fine">The usual time is the middle one: half were faster. Time at night and on days off counts too.</p>` };
    },
    channels(p) {
      const r = R.channels(p), steps = { leads: 'lead', qualified: 'qualified lead', meetings: 'meeting', customers: 'customer' }, two = (x) => (x.first === null && x.last === null ? '' : `${usd(x.first) || 'none'} / ${usd(x.last) || 'none'}`);
      return { rows: [['channel', 'cost in US dollars', 'where the cost comes from', ...Object.keys(steps).flatMap((k) => [`${k}, first contact`, `${k}, last contact`, `cost per ${steps[k]}, first contact`, `cost per ${steps[k]}, last contact`])], ...r.rows.map((x) => [x.name, x.cost === null ? '' : x.cost.toFixed(2), { reported: 'reported by the network', typed: 'entered by hand, spread over the days of the month', '': '' }[x.basis], ...Object.keys(steps).flatMap((k) => [x.first[k], x.last[k], x.per[k].first?.toFixed(2) ?? '', x.per[k].last?.toFixed(2) ?? ''])])],
        body: h`${card('Channels', num(table(['Channel', 'Cost', 'Leads', 'Qualified', 'Meetings', 'Customers'], r.rows.map((x) => [x.name, h`${usd(x.cost)}${x.basis && h`<br><small>${x.basis === 'typed' ? 'Entered by hand, estimate' : 'Reported'}</small>`}`, ...Object.keys(steps).map((k) => h`${x.first[k]} / ${x.last[k]}${two(x.per[k]) && h`<br><small>${two(x.per[k])} each</small>`}`)]), 'Nothing in this period.')))}<p class="fine">The first number counts the first contact, the second the last contact before they became a customer. An amount entered for a month is spread over its days, so a part of a month is an estimate. How often an email was opened is not used, because programs open emails too.</p>${card('Other costs', table(['', ''], [['Phone and texts', r.other.phone === null ? 'Only simulated so far' : usd(r.other.phone)], ['AI, sales roles', usd(r.other.ai)], ['Credits at lead suppliers', r.other.credits]]))}` };
    },
    ai(p) {
      const r = R.aiAndPeople(p), head = { assisted: 'Assisted: AI suggests, a person decides', ai: 'AI-run', manual: 'Manual: reviewed texts and what AI was asked for by hand' }, cols = ['unchanged', 'edited', 'refused', 'open', 'alone'];
      return { rows: [['part', 'name', 'approved without change', 'edited first', 'refused', 'not decided', 'done by AI alone', 'questions asked', 'cost in US cents', 'cost per used result, US cents'], ...r.modes.map((m) => ['mode', m.mode, ...cols.map((c) => m[c])]), ...r.roles.map((x) => ['role', x.role, '', '', '', '', '', x.asked, x.unpriced ? 'not known' : x.cents.toFixed(3), x.per === null ? '' : x.per.toFixed(3)]), ['wrong answers', '', r.wrong], ['conversations handed to a person', '', r.conversations], ['deals handed to a person', '', r.deals]],
        body: h`${card('Drafts and suggestions', h`${num(table(['Mode at that moment', 'Approved without change', 'Edited first', 'Refused', 'Not decided', 'Done by AI alone'], r.modes.map((m) => [head[m.mode], ...cols.map((c) => m[c])])))}<p class="fine">The line Assisted shows what really happened in that mode, apart from the others. Edited means that at least half of the words stayed.</p>`)}${card('Problems and handovers', table(['', ''], [['Answers that the team marked as wrong', r.wrong], ['Conversations handed to a person', r.conversations], ['Deals handed to a person', r.deals], ['Suggestions that the program refused', r.refusedByCode], ['Questions that failed', r.failed]]))}${card('Cost', num(table(['Role', 'Questions', 'Cost', 'Cost per used result'], r.roles.map((x) => [A.ROLES[x.role]?.name || x.role, x.asked, x.unpriced ? 'Not known, no price entered' : cents(x.cents), x.per === null ? '' : `${x.per.toFixed(2)} cents`]), 'No role has asked anything in this period.')))}` };
    },
    safety(p) {
      const r = R.safety(p), l = [['Messages sent', r.sent], ['Messages stopped by a rule', r.blocked], ['Opt-outs', r.optouts], ['Complaints', r.complaints], ['Emails that bounced', r.bounces], ['Marked as spam', r.spam], ['Not known whether they arrived, now', r.unsure], ['Open deals without a recorded consent, now', r.noconsent]];
      return { rows: [['figure', 'value'], ...l, ...r.reasons.map((x) => [`blocked: ${x.reason}`, x.n]), ...r.ending.map((x) => [`ends soon: ${x.kind}, ${x.name}`, x.when])], body: h`${card('Safety', table(['', ''], l))}${card('Why messages were stopped', num(table(['Reason', 'Messages'], r.reasons.map((x) => [x.reason, x.n]), 'None in this period.')))}${card('Ends in the next 30 days', table(['What', '', 'Ends on'], r.ending.map((x) => [x.kind, h`<a href="${x.link}">${x.name}</a>`, date(x.when)]), 'Nothing.'))}` };
    },
    money(p) {
      const r = R.money(p), line = (t, l) => [t, l.reduce((a, x) => a + x.n, 0), list(l), l.length ? h`${usd(l.reduce((a, x) => a + x.usd, 0))}${l.some((x) => x.unpriced) && h`<br><small>${l.reduce((a, x) => a + x.unpriced, 0)} without a price</small>`}` : ''], k = r.check;
      const flat = (t, l) => (l.length ? l : [{ n: 0, asset: '', amount: '', usd: 0 }]).map((x) => [t, x.n, x.amount, x.asset, x.usd.toFixed(2), x.unpriced || 0]);
      return { rows: [['line', 'number', 'amount', 'asset', 'US dollars at that moment', 'without a price'], ...flat('Deposits credited', r.deposits), ...flat('Withdrawals sent', r.withdrawals), ...flat('Loans paid out', r.loans), ...flat('Withdrawals requested', r.asked), ['New customers, recorded in the ledger', r.recorded], ['New customers, entered by hand', r.byHand], ['Complaints', r.complaints], ['All customers in the ledger', k.ledger], ['Of these counted by sales', k.counted], ['Entered by hand, not in the ledger, all time', k.byHand]],
        body: h`${card('From the ledger', num(table(['', 'Number', 'Amount', 'US dollars at that moment'], [line('Deposits credited', r.deposits), line('Withdrawals sent', r.withdrawals), line('Loans paid out', r.loans)])))}${card('Beside each other', table(['', ''], [['New customers, recorded in the ledger', r.recorded], ['New customers, entered by hand', r.byHand], ['Withdrawals requested', `${r.asked.reduce((a, x) => a + x.n, 0)}, by ${r.people} customers`], ['Complaints', r.complaints]]))}
${card('Do the totals agree?', h`<p><span class="state ${k.missing.length ? 'off' : 'on'}">${k.missing.length ? 'No' : 'Yes'}</span> The ledger knows ${k.ledger} customers with a credited deposit or a loan. Sales counted ${k.counted} of them.${k.missing.length > 0 && ` Missing: customer ${k.missing.slice(0, 20).join(', ')}. The count runs once a minute, so look again shortly.`}</p><p>${k.byHand} more were marked as customers by hand. The ledger does not confirm these, so they are never added to the first number.</p>`)}` };
    },
    days(p) {
      const l = R.daysIn(p), keys = Object.keys(R.DAY_NAMES), kept = new Set(l.map((x) => x.day)), gone = Array.from({ length: p.days }, (_, i) => addDays(p.from, i)).filter((d) => !kept.has(d));
      return { rows: [['day', ...keys], ...l.map((x) => [x.day, ...keys.map((k) => x[k] ?? '')])], body: h`${l.length > 1 && h`<div class="trio">${bars(l.map((x) => ({ day: date(x.day), n: x.leads })), 'New leads')}${bars(l.map((x) => ({ day: date(x.day), n: x.customers })), 'New customers')}</div>`}${card('Totals of each day', num(table(['Day', ...Object.values(R.DAY_NAMES)], l.map((x) => [date(x.day).replace(/ /g, '\u00a0'), ...keys.map((k) => some(x[k]))]), 'No day is kept yet.')))}${gone.length > 0 && h`<p>${gone.length} days of this period have no totals, because the program was not running or the day is not over.</p>`}<p class="fine">The totals of a day are kept when it is over. They stay the same when a record is deleted later, so they can differ a little from the other reports.</p>` };
    },
  };
  const report = (req, msg) => {
    const a = req.admin, seen = Object.keys(R.REPORTS).filter((r) => R.maySee(a, r)), on = seen.includes(req.params.name) ? req.params.name : req.params.name ? '' : seen[0]; if (!on) return null;
    const p = chosen(req.method === 'POST' ? req.body : req.query), q = `from=${p.from}&to=${p.to}`, y = addDays(P.today(), -1), out = MAKE[on](p, a);
    return show(req, 'Sales reports', h`<nav class="seg crm-tabs" aria-label="Report">${seen.map((r) => h`<a href="/admin/reports/${r}?${q}" ${raw(r === on ? 'aria-current="page"' : '')}>${R.REPORTS[r]}</a>`)}</nav>
<form class="bar" action="/admin/reports/${on}">${field('From', 'from', { type: 'date', value: p.from })}${field('Up to and with', 'to', { type: 'date', value: p.to })}<button class="btn small">Show</button><span class="seg">${Object.entries(SPANS).map(([n, t]) => h`<a href="/admin/reports/${on}?from=${addDays(y, 1 - n)}&to=${y}">${t}</a>`)}</span></form>
<p>${date(p.from)} to ${date(p.to)}, ${p.days} days, ${office().replace(/_/g, ' ')}.${R.only(a) && ' You see your own deals.'}</p>${out.body}
${(C.isManager(a) || (on === 'safety' && a.can('rules'))) && h`<details class="edit"><summary>Download as a spreadsheet</summary><form method="post" action="/admin/reports/${on}" class="form"><input type="hidden" name="from" value="${p.from}"><input type="hidden" name="to" value="${p.to}">${field('Why do you need it?', 'why', { attrs: 'maxlength="300"', hint: 'The reason is kept in the activity log.' })}<button class="btn small">Download</button></form></details>`}`, msg, h``);
  };
  const gone = (req, res) => res.status(404).send(show(req, 'Not found', h`<p>This report does not exist, or is not open to you.</p>`, '', h``));
  admin.get(['/reports', '/reports/:name'], anyReport, (req, res) => { const p = report(req); return p ? res.send(p) : gone(req, res); });
  admin.post('/reports/:name', anyReport, (req, res) => {
    const a = req.admin, k = req.params.name, why = String(req.body.why || '').trim().slice(0, 300); if (!Object.hasOwn(R.REPORTS, k) || !R.maySee(a, k) || !(C.isManager(a) || (k === 'safety' && a.can('rules')))) return gone(req, res);
    if (why.length < 5) return res.status(400).send(report(req, note('bad', 'Write why you need the file.'))); const p = chosen(req.body);
    audit(a, 'Exported a sales report', `${R.REPORTS[k]}, ${p.from} to ${p.to}. ${why}`); return download(res, `whitmore-${k}-${p.from}-to-${p.to}.csv`, 'text/csv; charset=utf-8', csv([[`${R.REPORTS[k]}, ${p.from} to ${p.to}, ${office()}, made ${now()}`], ...MAKE[k](p, a).rows]));
  });

  // ---- Everything about one message on one page
  admin.get('/outreach/message/:id', (req, res) => {
    const a = req.admin, x = getItem(String(req.params.id)); if (!x || !(a.can('rules') || (a.can('sales') && C.maySeePerson(a, x.person_id)))) return res.status(404).send(show(req, 'Not found', h`<p>This message is gone, or it belongs to a colleague.</p>`, '', h``));
    const p = C.getPerson(x.person_id), d = C.getDeal(x.deal_id), at = x.sent || x.updated, point = one('SELECT * FROM crm_points WHERE id=?', x.point_id), who = (n) => (n && one('SELECT name FROM admins WHERE id=?', n)?.name) || 'someone who left', c = getCopy(x.copy_id), v = one("SELECT * FROM mail_reviews WHERE item_id=? AND state<>'waiting'", x.id);
    const log = all('SELECT l.*,a.name who FROM outreach_log l LEFT JOIN admins a ON l.actor=\'admin:\'||a.id WHERE l.item_id=? ORDER BY l.id', x.id).map((l) => ({ ...l, reasons: JSON.parse(l.reasons), licences: JSON.parse(l.licences) })), last = log.findLast((l) => l.rule), rule = last && one('SELECT * FROM legal_approvals WHERE rule=? AND version=?', last.rule, last.rule_version), lic = [...new Set(log.flatMap((l) => l.licences))].map(getLicence).filter(Boolean);
    const agreed = all('SELECT * FROM consents WHERE person_id=? AND channel=? ORDER BY given', p.id, x.channel), said = all('SELECT * FROM outreach_answers WHERE item_id=? ORDER BY created', x.id), f = (l) => h`<dl class="facts">${l.filter(Boolean).map(([t, y]) => h`<div><dt>${t}</dt><dd>${y}</dd></div>`)}</dl>`;
    return res.send(show(req, 'One message', h`<p><b>${STATES[x.state]}</b>${x.why && `. ${x.why}`}</p><div class="grid2"><div>
${card('Wording', h`<p class="said">${x.text}</p>${f([['Text', c ? `${c.name}, number ${c.number}, version ${c.version}` : 'Gone'], c && ['Written by', `${who(c.written_by)}, ${when(c.written)}`], c?.approved_by && ['Approved by', `${who(c.approved_by)}, ${when(c.approved)}`]])}`)}
${card('Checks', h`<ul class="trail-log">${log.map((l) => h`<li>${{ prepare: 'Checked when it was prepared', send: 'Checked just before sending', delivery: 'Handed to the service', cancel: 'Cancelled' }[l.action] || l.action}: ${l.outcome}${l.reasons.map((r) => h`<div>${r.reason}</div>`)}<small>${when(l.at)}, ${l.who || (l.actor === 'ai' ? 'AI' : 'by itself')}</small></li>`)}</ul>`)}
${card('Result', f([['Tried', x.tries === 1 ? 'Once' : `${x.tries} times`], ['Sent', x.sent ? when(x.sent) : 'No'], ['Number at the service', x.supplier_ref || 'None'], ['What the service says', x.supplier_status || 'Nothing yet'], ...said.map((s) => [when(s.created), s.status])]))}</div><div>
${card('To', f([['Person', C.maySeePerson(a, p.id) && a.can('sales') ? h`<a href="/admin/crm/people/${p.id}">${p.name}</a>` : `Person ${p.id}`], ['About', d && productName(d.line)], ['Channel', CHANNELS[x.channel]], ['Came from', p.source || 'Not known'], ['The address came from', point?.source || 'Not known'], ['They contacted us first', p.inbound ? 'Yes' : 'No'], p.opted_out && ['Asked us to stop', when(p.opted_out)]]))}
${card('Consent', agreed.length ? h`<ul class="trail-log">${agreed.map((y) => h`<li>${y.given <= at && (!y.withdrawn || y.withdrawn > at) ? 'In force at that time' : 'Not in force at that time'}, for ${productName(y.purpose).toLowerCase()}<p class="said">${y.words}</p><small>${y.place}, ${date(y.given)}. Proof: ${y.proof}${y.withdrawn && `. Withdrawn ${when(y.withdrawn)}`}</small></li>`)}</ul>` : h`<p>None recorded for this channel.</p>`)}
${card('Who approved it', f([['This message', x.actor_kind === 'ai' ? 'AI, with a reviewed text' : v ? `${who(v.by_id ?? x.actor_id)}, ${when(v.updated)}` : `${who(x.actor_id)}, ${when(x.created)}`], ['Legal approval', rule ? `Rule ${rule.rule}, version ${rule.version}, by ${rule.lawyer}. ${rule.document}. ${date(rule.valid_from)} to ${rule.valid_to ? date(rule.valid_to) : 'no end'}` : 'None was found'], ...lic.map((l) => ['Licence', `${l.country}, ${l.regulator} ${l.number}, version ${l.version}`])]))}</div></div>`, '', h``));
  });

  admin.post('/inbox/:id/wrong', may, (req, res) => {
    const x = one('SELECT i.* FROM inbox i WHERE i.id=? AND i.sales=1', Number(req.params.id) || 0), url = `/admin/inbox/${Number(req.params.id) || 0}`; if (!x?.ticket_id || (x.person_id && !C.maySeePerson(req.admin, x.person_id))) return res.redirect(303, '/admin/inbox');
    try { S.markWrong(x.ticket_id, req.body.message, req.body.why, req.admin); return res.redirect(303, `${url}?ok=1`); } catch (e) { if (!e.status) throw e; return res.status(e.status).send(show(req, 'Not saved', h`<p>${e.message}</p><p><a href="${url}">Back to the conversation</a></p>`, '', h``)); }
  });
}
