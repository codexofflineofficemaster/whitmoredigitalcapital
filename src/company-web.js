/** Company approvals, for the company's own login and for each approver. */
import { randomUUID } from 'node:crypto';
import { h, when } from './html.js';
import { card } from './panel.js';
import { note, field, select } from './views.js';
import { icon } from './art.js';
import { limit } from './auth.js';
import { withCode, moneyOpen } from './money.js';
import * as co from './company.js';

export const codeField = field('Six-digit code from your authenticator app', 'code', { attrs: 'inputmode="numeric" autocomplete="one-time-code" maxlength="7"' });
/** Said on every form of a company account. */
export const askNote = (c) => c.kind === 'company' && h`<p class="note">Your other approvers must agree before this happens. ${co.needed(c.id)} people in total, counting you.</p>`;
const PERSON = { invited: 'Invited, has not answered', accepted: 'Accepted, our team checks this person next', active: 'Can approve' };
const REQUEST = { waiting: 'Waiting for approvers', done: 'Agreed and carried out', declined: 'Declined', withdrawn: 'Withdrawn', expired: 'Closed after 7 days without enough answers' };
const votes = (r) => h`<small>${r.votes.map((v, i) => h`${i > 0 && ', '}${v.name} ${v.agree ? 'agreed' : 'declined'}`)}</small>`;

export function companyCustomer(account, tabs) {
  const url = '/account/company';
  const page = (req, msg = '') => {
    const c = req.customer, asked = req.query.asked && !msg ? note('good', 'Sent to your approvers. It happens as soon as enough of them agree.') : msg;
    if (c.kind === 'company') {
      const people = co.approvers(c.id).filter((a) => a.status !== 'removed'), list = co.requests(c.id), n = co.needed(c.id), most = people.filter((a) => a.status === 'active').length + 1;
      return tabs(req, 'Company approvals', h`${!co.companyReady(c.id) && h`<p class="note warn"><b>Add an approver to start.</b> Withdrawals, investments and loans of a company need at least two people. You can already deposit.</p>`}<div class="grid2"><div>
${card('Steps your company asked for', list.length ? h`<ul class="list">${list.map((r) => h`<li><div><b>${r.words}</b><br><small>${when(r.created)}</small><br>${votes(r)}</div><span>${REQUEST[r.status]}${r.status === 'waiting' && h`<form method="post" action="${url}/requests/${r.id}/withdraw"><button class="linkish">Withdraw</button></form>`}</span></li>`)}</ul>` : h`<div class="empty-box">${icon('list')}<b>Nothing yet</b><p>When you withdraw, invest or borrow, the step appears here until enough people have agreed.</p></div>`)}</div>
<div>${card('Approvers', h`<ul class="list"><li><div><b>${c.name}</b><br><small>${c.email}</small></div><span>This login. Asking counts as the first agreement</span></li>${people.map((a) => h`<li><div><b>${a.name}</b><br><small>${a.email}</small></div><span>${PERSON[a.status]}${a.status === 'active' && h`<details><summary>Remove</summary><form method="post" action="${url}/approvers/${a.person_id}/remove" class="form"><input type="hidden" name="id" value="${randomUUID()}">${codeField}<button class="btn small plain">Ask to remove</button></form></details>`}</span></li>`)}</ul>
<h3>Add an approver</h3><form method="post" action="${url}/approvers" class="form">${field('Email of their own Whitmore account', 'email', { type: 'email', hint: 'They need a personal account with two-step login.', attrs: 'maxlength="200"' })}<button class="btn">Send invitation</button></form><p class="fine">Our team confirms each approver, for example with a board resolution.</p>`)}
${most > 1 && card('How many people must agree', h`<form method="post" action="${url}/rule" class="form"><input type="hidden" name="id" value="${randomUUID()}">${select('People for each step, counting you', 'needed', Array.from({ length: Math.max(1, most - 1) }, (_, i) => [i + 2, `${i + 2} of ${most}`]), n)}${codeField}<button class="btn">Ask for this change</button></form>`)}</div></div>`, asked);
    }
    const mine = co.invitations(c.id), open = co.waitingFor(c.id);
    return tabs(req, 'Company approvals', h`${card('Waiting for your answer', open.length ? h`<ul class="list">${open.map((r) => h`<li><div><small>${r.company}</small><br><b>${r.words}</b><br><small>${when(r.created)}</small><br>${votes(r)}<form method="post" action="${url}/requests/${r.id}/vote" class="form">${codeField}<div class="row"><button class="btn small" name="agree" value="1">Agree</button><button class="btn small plain" name="agree" value="0">Decline</button></div></form></div></li>`)}</ul>` : h`<p class="empty">Nothing is waiting for you.</p>`)}
${card('Companies you act for', mine.length ? h`<ul class="list">${mine.map((a) => h`<li><div><b>${a.company}</b><br><small>Contact: ${a.name}</small></div><span>${a.status === 'invited' ? h`<form method="post" action="${url}/invitations/${a.company_id}" class="row"><button class="btn small" name="yes" value="1">Accept</button><button class="btn small plain" name="yes" value="0">Decline</button></form>` : a.status === 'accepted' ? 'Our team is checking this' : 'You can approve'}</span></li>`)}</ul>` : h`<p class="empty">No company has added you.</p>`)}`, asked);
  };
  const open = (req, _res, next) => (req.customer.kind === 'company' ? moneyOpen(req.customer) : co.invitations(req.customer.id).length) ? next() : next('route');
  const act = (work) => (req, res) => { try { res.redirect(303, work(req) || url); } catch (e) { if (!e.status) throw e; res.status(e.status).send(page(req, note('bad', e.message))); } };
  const slow = limit('company', 40, 60, (r) => r.customer.id), step = (req, kind, d, words) => withCode(req.customer.id, req.body.code, () => co.ask(req.customer.id, kind, d, words, req.body.id)) && `${url}?asked=1`;
  account.get(url, open, (req, res) => res.send(page(req, req.query.sent ? note('good', 'If that address has a personal account, the invitation is there now. We also sent an email.') : '')));
  account.post(`${url}/approvers`, open, limit('company-invite', 10, 60, (r) => r.customer.id), act((r) => { co.invite(r.customer.id, r.body.email); return `${url}?sent=1`; }));
  account.post(`${url}/approvers/:id/remove`, open, slow, act((r) => { const a = co.approvers(r.customer.id).find((x) => x.person_id === Number(r.params.id)); return step(r, 'approver_remove', { person: Number(r.params.id) }, `Remove ${a?.name} as an approver`); }));
  account.post(`${url}/rule`, open, slow, act((r) => step(r, 'rule', { needed: Number(r.body.needed) }, `Each step needs ${Number(r.body.needed)} people`)));
  account.post(`${url}/invitations/:id`, open, slow, act((r) => { co.respond(r.customer.id, Number(r.params.id), r.body.yes === '1'); }));
  account.post(`${url}/requests/:id/vote`, open, slow, act((r) => { withCode(r.customer.id, r.body.code, () => co.vote(r.customer.id, r.params.id, r.body.agree === '1')); }));
  account.post(`${url}/requests/:id/withdraw`, open, slow, act((r) => { co.withdrawRequest(r.customer.id, r.params.id); }));
}
