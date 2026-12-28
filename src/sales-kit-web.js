/** Two small helps for people who sell: the handbook with what may be said about each product, and the goals of the month. The handbook keeps nothing itself. It shows the live plans and the answers of the website. */
import { h, md } from './html.js';
import { field } from './views.js';
import { one, run, now, plans, audit } from './db.js';
import { need } from './auth.js';
import { card } from './panel.js';
import { trying } from './inbox-web.js';
import { PRODUCTS } from './approvals.js';
import { readyTexts } from './letters.js';
import { readLetter } from './sales-mail.js';
import { helpTopics } from './pages.js';
import { today, sellers } from './planner.js';
import { period, pipeline } from './sales-reports.js';
import { isManager } from './crm.js';

export const GOALS = { qualified: 'Good fits', meetings: 'Meetings held', customers: 'New customers' };
export const goalsOf = (id) => one('SELECT * FROM sales_goals WHERE admin_id=?', id);
/** How far someone is this month, from the same figures as the reports. */
export function progressOf(id) { const day = today(), t = pipeline(period(`${day.slice(0, 7)}-01`, day), id).totals; return Object.fromEntries(Object.keys(GOALS).map((k) => [k, t[k]])); }
export function saveGoals(id, b, admin) {
  const fail = (m, status = 400) => { throw Object.assign(new Error(m), { status }); }; if (!isManager(admin)) fail('Only a sales manager sets goals.', 403); if (!sellers().some((x) => x.id === id)) fail('Choose someone who works in sales.', 404);
  const v = Object.keys(GOALS).map((k) => { const n = Number(b[k] || 0); if (!Number.isInteger(n) || n < 0 || n > 1000) fail('Write whole numbers from 0 to 1000.'); return n; });
  run('INSERT INTO sales_goals(admin_id,qualified,meetings,customers,updated) VALUES(?,?,?,?,?) ON CONFLICT(admin_id) DO UPDATE SET qualified=excluded.qualified,meetings=excluded.meetings,customers=excluded.customers,updated=excluded.updated', id, ...v, now()); audit(admin, 'Set sales goals', `Admin ${id}: ${v.join(', ')}`);
}
/** On the Today page. */
export function goalsCard(id) {
  const g = goalsOf(id), mine = g && Object.keys(GOALS).filter((k) => g[k] > 0); if (!mine?.length) return '';
  const done = progressOf(id); return card('Goals this month', h`${mine.map((k) => h`<p>${GOALS[k]}: ${done[k]} of ${g[k]}<br><progress class="progress" max="${g[k]}" value="${Math.min(done[k], g[k])}">${done[k]} of ${g[k]}</progress></p>`)}<p class="fine">Goals are about helping people well. Never press anyone to decide.</p>`);
}

const SAY = {
  investments: ['Managed crypto plans, where the customer shares in what the plan earned or lost after costs, and fixed terms, where one rate counts for the whole term.', ['What is the money for, and when do you need it back?', 'Have you held crypto before?', 'Could you live with losing a part of it, or all of it?'], ['Getting started', 'Investing', 'Fixed-term plan'], ['invest', 'fixed']],
  loans: ['Cash without selling crypto. The customer pledges crypto, and gets it back after repaying.', ['How much do you need, and for how long?', 'Which crypto do you hold?', 'What happens to your plan if the price falls by half?'], ['Loans'], ['loan']],
  company: ['One account for a company, with its own users, and records for the accountant.', ['What would the company use the account for?', 'Who decides, and who signs?', 'Which papers does your accountant need?'], ['Companies', 'Deposits and withdrawals'], []],
  partners: ['Licensed advisers who want to introduce their clients. Nothing is paid for a referral.', ['Which licence do you hold, and in which countries?', 'What do your clients ask you about crypto?'], ['Companies', 'Safety and trust'], []],
  education: ['Explaining how crypto works, without selling anything.', ['What have you read or heard so far?', 'What would you like to understand first?'], ['Getting started', 'Safety and trust'], []],
};
const NEVER = ['Promise or predict a return, or say that something is safe.', 'Say what someone should choose, or how much they should put in.', 'Press someone with a deadline, or write again after they said no.', 'Say that we hold a licence, unless it is on the public licence page.', 'Ask for a password, a code, a recovery phrase or a payment by email.'];
export function kitAdmin(admin, { show, table }) {
  const may = need('sales'), manager = need('sales_manage');
  const book = (req) => {
    const line = Object.hasOwn(SAY, req.query.about || '') ? req.query.about : 'investments', [what, ask, topics, kinds] = SAY[line], offers = kinds.flatMap((k) => plans(k)), faq = helpTopics().filter(([t]) => topics.includes(t)), texts = readyTexts(line);
    return show(req, 'What to say', h`<nav class="seg crm-tabs" aria-label="Product">${Object.keys(SAY).map((k) => h`<a href="/admin/handbook?about=${k}" ${k === line ? h`aria-current="page"` : ''}>${PRODUCTS[k].name}</a>`)}</nav><div class="grid2"><div>
${card('In one sentence', h`<p>${what}</p>`)}${card('Good questions to ask', h`<ul>${ask.map((x) => h`<li>${x}</li>`)}</ul>`)}
${offers.length > 0 && card('Our plans', table(['Name', 'Length', 'From', 'For whom'], offers.map((p) => [p.name, p.term || (p.months ? `${p.months} months` : ''), `$${Number(p.minimum ?? p.min ?? 0).toLocaleString('en-US')}`, p.about || '']), ''))}
${faq.length > 0 && card('What people ask, and our answer', h`${faq.map(([, , q]) => q.map(([t, a]) => h`<details class="edit"><summary>${t}</summary>${md(a)}</details>`))}<p class="fine">These are the answers of the public help page, so you can use them as they are.</p>`)}</div>
<div>${card('Never', h`<ul>${NEVER.map((x) => h`<li>${x}</li>`)}</ul>`)}${card('Approved emails', texts.length ? texts.map((c) => { const l = readLetter(c.text); return h`<details class="edit"><summary>${l.subject}</summary><p class="said">${l.body}</p></details>`; }) : h`<p>None about this product yet. ${isManager(req.admin) ? h`<a href="/admin/inbox/campaigns/ready">Add ready-made ones</a>` : 'A sales manager can add ready-made ones.'}</p>`)}
${card('How a sale usually goes', h`<ol><li>Find someone, or answer someone who wrote.</li><li>Ask what they need. Listen more than you write.</li><li>Answer their questions, also about what can go wrong.</li><li>Offer a meeting, if they want one.</li><li>Leave them time. Write once more after a few days.</li><li>They open the account themselves. You never do it for them.</li></ol>`)}</div></div>`, '', h``);
  };
  admin.get('/handbook', may, (req, res) => res.send(book(req)));
  const goals = (req, msg) => show(req, 'Goals', h`<p class="intro">What each person should reach in a month. Everyone sees their own goals under Today. 0 means no goal.</p>${sellers().map((x) => { const g = goalsOf(x.id), p = progressOf(x.id); return card(x.name, h`<form method="post" action="/admin/goals" class="form"><input type="hidden" name="who" value="${x.id}"><div class="form cols">${Object.entries(GOALS).map(([k, t]) => field(t, k, { type: 'number', value: g?.[k] ?? 0, hint: `${p[k]} so far this month`, attrs: 'min="0" max="1000"' }))}</div><button class="btn small">Save</button></form>`); })}`, msg, h``);
  admin.get('/goals', may, manager, (req, res) => res.send(goals(req)));
  admin.post('/goals', may, manager, trying(goals, (req) => { saveGoals(Number(req.body.who), req.body, req.admin); return '/admin/goals?ok=1'; }));
}
