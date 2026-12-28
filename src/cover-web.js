/** AI and the team: who is away, what AI looks after, what waits for a person, the daily searches, and what is still missing. */
import { h, raw, date, when } from './html.js';
import { field, select } from './views.js';
import { one, setting, setSetting, audit } from './db.js';
import { need, limit } from './auth.js';
import { card } from './panel.js';
import { icon } from './art.js';
import { plainName } from './countries.js';
import { countrySelect } from './rules-web.js';
import { trying } from './inbox-web.js';
import { productName } from './approvals.js';
import { modeFor, MODES } from './outreach-gate.js';
import { ROLES, roleWaits } from './ai-roles.js';
import { TRADES, tradeName } from './connectors/trades.js';
import { freeSources, TARGETS } from './lead-sources.js';
import { openProposals } from './sales-ai.js';
import { waitingFor } from './sequences.js';
import { sellers, today } from './planner.js';
import { addDays } from './worktime.js';
import { isManager, seesDeal, STAGES } from './crm.js';
import * as K from './cover.js';

export function coverAdmin(admin, { show, table }) {
  const may = need('sales'), manager = need('sales_manage');
  const page = (req, msg, v = {}) => {
    const a = req.admin, boss = isManager(a), top = a.role === 'super', mode = modeFor({ channel: 'email' }), n = K.lately(), deals = K.aiDeals(), team = sellers(), list = boss ? team : team.filter((x) => x.id === a.id);
    const ideas = openProposals(a).filter((x) => x.role !== 'rules').length, mails = waitingFor(a).length, texts = one(`SELECT count(*) n FROM sales_letters l JOIN crm_deals d ON d.id=l.deal_id WHERE l.state='review' AND ${seesDeal(a)}`).n;
    const step = (ok, title, why, url) => h`<li class="${ok ? 'done' : ''}"><span class="tick">${icon('check')}</span><div><b>${ok || !url ? title : h`<a href="${url}">${title}</a>`}</b><small>${why}</small></div></li>`;
    const roles = ['writer', 'qualifier', 'manager', 'researcher'].map((k) => [k, ROLES[k], roleWaits(k)]), jobs = K.watches(), src = freeSources().filter((s) => s.c.can.includes('companies') && s.agreed), wait = [[ideas, 'suggestions to decide about', '/admin/today/suggestions'], [mails, 'campaign emails to approve', '/admin/inbox/approve'], [texts, 'emails whose words a second person has to approve', a.can('rules') ? '/admin/wording' : '']].filter((x) => x[0]);
    return show(req, 'AI and the team', h`<p class="intro">AI does the preparing. People decide. Take over any conversation or deal whenever you like, and AI stops at once.</p>
<div class="grid2"><div>${card('In the last 7 days, AI', h`<div class="big">${[[n.answers, 'questions answered'], [n.emails, 'emails sent after approval'], [n.ideas, 'next steps suggested'], [n.used, 'suggestions used'], [n.companies, 'new companies found']].map(([x, t]) => h`<div><b>${x}</b><small>${t}</small></div>`)}</div>`)}
${card('Waits for a person', wait.length ? h`<ul class="list">${wait.map(([x, t, u]) => h`<li>${u ? h`<a href="${u}">${x} ${t}</a>` : `${x} ${t}`}</li>`)}</ul>` : h`<p>Nothing.</p>`)}
${card(`Deals that AI looks after (${deals.length})`, table(['Name', 'About', 'Stage'], deals.slice(0, 30).map((d) => [h`<a href="/admin/crm/people/${d.person_id}">${d.name}</a>`, productName(d.line), STAGES[d.stage]]), 'None. AI takes deals when someone is away, or when you choose "AI" on a deal.'))}
${card('Daily searches for new companies', h`<p>Each one runs on working days, and saves new companies for the team with the email address of their office. Saving someone gives no permission to write to them.</p>${jobs.length > 0 && table(['Search', 'Last time', ''], jobs.map((w) => [h`${w.name}<br><small>${[tradeName(w.asked.trade), w.asked.city, w.asked.company, w.asked.words, plainName(w.asked.country)].filter(Boolean).join(', ')}. At most ${w.most} a day</small>`, h`${w.said || 'Not yet'}${w.last && h`<br><small>${when(w.last)}</small>`}`, boss && h`<form method="post" action="/admin/ai-team"><input type="hidden" name="do" value="unwatch"><input type="hidden" name="id" value="${w.id}"><button class="btn small plain">Remove</button></form>`]), '')}
${boss && (src.length ? src.map((s) => { const f = s.c.fields, m = s.c.needs || [], at = Number(v.source) === s.source ? v : {}; return h`<details class="edit" ${raw(at.source ? 'open' : '')}><summary>Add a daily search in ${s.c.name}</summary><form method="post" action="/admin/ai-team" class="form"><input type="hidden" name="do" value="watch"><input type="hidden" name="source" value="${s.source}"><div class="form cols">${countrySelect('Country', 'country', at.country)}${f.includes('trade') && select('Kind of business', 'trade', [...(m.includes('trade') ? [] : [['', 'Any']]), ...Object.entries(TRADES).map(([k, t]) => [k, t[0]])], at.trade)}${f.includes('city') && field('City', 'city', { value: at.city, optional: !m.includes('city'), attrs: 'maxlength="80"' })}${f.includes('company') && field('Name', 'company', { value: at.company, optional: true, hint: 'The name, or a part of it', attrs: 'maxlength="200"' })}${f.includes('words') && field('What are you looking for?', 'words', { value: at.words, optional: true, attrs: 'maxlength="200"' })}${select('What for', 'line', Object.entries(TARGETS).map(([k, t]) => [k, t.name]), at.line || 'company')}${field('New companies a day, at most', 'most', { type: 'number', value: at.most || 5, attrs: `min="1" max="${K.WATCH_MOST}"` })}</div><button class="btn small">Save</button></form></details>`; }) : h`<p class="fine">Set up the <a href="/admin/leads/services">free sources</a> first.</p>`)}`)}</div>
<div>${card('Who is away', h`<p>${mode === 'ai' ? 'While someone is away, AI looks after their open deals. They get them back on the day they return.' : 'Note it here. AI cannot take over their deals yet, because it may not work by itself. See below.'}</p><ul class="todo-tasks">${list.map((x) => { const w = K.awayOf(x.id); return h`<li><div><b>${x.name}</b><small>${w ? `${w.starts <= today() ? 'Away' : `Leaves on ${date(w.starts)}`}, back on ${date(w.back)}` : 'At work'}</small>${!w && h`<details><summary>${x.id === a.id ? 'I will be away' : 'Will be away'}</summary><form method="post" action="/admin/ai-team" class="form"><input type="hidden" name="do" value="away"><input type="hidden" name="who" value="${x.id}">${field('First day away', 'from', { type: 'date', value: today(), attrs: `min="${today()}"` })}${field('Back at work on', 'back', { type: 'date', attrs: `min="${addDays(today(), 1)}"` })}<button class="btn small">Save</button></form></details>`}</div>${w && h`<form method="post" action="/admin/ai-team"><input type="hidden" name="do" value="back"><input type="hidden" name="who" value="${x.id}"><button class="btn small plain">Back at work</button></form>`}</li>`; })}</ul>`)}
${card('What AI may do now', h`<ul class="ready">${step(mode === 'ai', 'Work by itself within the rules', mode === 'ai' ? 'On. A person still approves every sales email before it leaves.' : `Now: ${MODES[mode]}. A super admin chooses "AI-run" under Stop sending.`, '/admin/outreach')}${roles.map(([k, r, no]) => step(!no, r.name, no || `${r.does}`, boss ? '/admin/today/roles' : ''))}${step(setting('mail_on') === '1', 'Send approved emails', setting('mail_on') === '1' ? 'On.' : 'Email follow-up is not live yet. A super admin turns it on under Go live.', top ? '/admin/go-live' : '')}</ul>${boss && h`<form method="post" action="/admin/ai-team" class="form"><input type="hidden" name="do" value="free"><label class="check"><input type="checkbox" name="on" value="1" ${raw(K.takesFree() ? 'checked' : '')}> <span>AI also takes new deals when nobody on the team is free for them. This works only while it may work by itself</span></label><button class="btn small plain">Save</button></form>`}`)}
${card('What always stays with people', h`<ul><li>Approving every sales email</li><li>Advice, complaints, and questions about law or tax</li><li>Anyone who is worried, confused or under pressure</li><li>Meetings, and every decision about money</li></ul><p class="fine">AI may answer common questions by itself, only with the <a href="/admin/inbox/answers">answers your team approved</a>. Emails for the deals it looks after say that AI prepared them, and how to reach a person.</p>`)}</div></div>`, msg, h``);
  };
  admin.get('/ai-team', may, (req, res) => res.send(page(req)));
  admin.post('/ai-team', may, limit('aiteam', 60, 10), trying((req, m) => page(req, m, req.body), (req) => {
    const b = req.body, a = req.admin, boss = () => { if (!isManager(a)) throw Object.assign(new Error('Only a sales manager can change this.'), { status: 403 }); };
    if (b.do === 'away') K.setAway(Number(b.who), b, a); else if (b.do === 'back') K.comeBack(Number(b.who), a);
    else if (b.do === 'watch') { boss(); K.saveWatch(b, a); } else if (b.do === 'unwatch') { boss(); K.dropWatch(b.id, a); }
    else if (b.do === 'free') { boss(); setSetting('ai_takes_free', b.on === '1' ? '1' : '0'); audit(a, 'Changed whether AI takes new deals', b.on === '1' ? 'yes' : 'no'); }
    else throw Object.assign(new Error('Nothing was changed.'), { status: 400 });
    return '/admin/ai-team?ok=1';
  }));
}
