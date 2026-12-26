/** Loans: applying, pledging and repaying for the customer, and the loan desk for the team. */
import express from 'express';
import { randomUUID } from 'node:crypto';
import { h, when, date, money } from './html.js';
import { card } from './panel.js';
import { note, field, area, select, asset as file } from './views.js';
import { icon } from './art.js';
import { need, limit } from './auth.js';
import { one, setting } from './db.js';
import { fromAtomic, balance } from './ledger.js';
import { PROVIDERS, countryName } from './defaults.js';
import { STEPS, step } from './company.js';
import { askNote } from './company-web.js';
import { links } from './links.js';
import { months, today, addDays } from './dates.js';
import * as m from './money.js';
import * as l from './loans.js';

STEPS.loan_pledge = (company, d, id) => l.pledge(company, d.id, d.amount, id);
STEPS.loan_repay = (company, d, id) => l.repay(company, d.id, d.asset, d.amount, id);

const table = (heads, rows) => h`<div class="scroll"><table class="wide"><thead><tr>${heads.map((x) => h`<th>${x}</th>`)}</tr></thead><tbody>${rows.map((r) => h`<tr>${r.map((c, i) => (i ? h`<td data-name="${heads[i]}">${c}</td>` : h`<td>${c}</td>`))}</tr>`)}</tbody></table></div>`;
const STATE = { draft: 'Not sent yet', submitted: 'Being read by our team', changes: 'We need something more', approved: 'Approved, waiting for you', pledged: 'Being paid out', active: 'Running', repaid: 'Repaid', declined: 'Not approved', withdrawn: 'Closed', written_off: 'Closed' };
const pct = (x) => (x === Infinity ? 'Nothing owed' : `${x.toFixed(0)}%`);
const price = (n) => money(n) === '$0' || n < 100 ? `$${n.toFixed(4)}` : money(n);
const healthText = { good: 'Good', warn: 'Needs attention', sale: 'May be sold now', unknown: 'No fresh price' };
/** The security level as a bar, with the two levels where something happens marked in words. */
function healthCard(x) {
  const g = l.health(x), p = m.symbol(x.pledge_asset);
  if (g.ratio === null) return card('Loan health', h`<p>There is no fresh price at the moment, so we cannot show the health of your loan. It comes back by itself.</p>`);
  return card('Loan health', h`<p class="health ${g.state}"><b>${pct(g.ratio)}</b> <span>${healthText[g.state]}</span></p><meter min="100" max="250" low="${g.sale}" high="${g.warn}" optimum="250" value="${Math.min(250, g.ratio)}">${pct(g.ratio)}</meter>
<dl><dt>Pledged</dt><dd>${m.units(x.pledge_asset, x.pledged)}, worth ${price(g.value)}</dd><dt>${p} price now</dt><dd>${price(g.price)}</dd>${g.ratio !== Infinity && h`<dt>Warning at ${g.warn}%</dt><dd>if ${p} falls to ${price(g.warnPrice)}</dd><dt>May be sold at ${g.sale}%</dt><dd>if ${p} falls to ${price(g.salePrice)}</dd>`}</dl>${x.warned && h`<p class="note bad" role="alert">You were warned on ${when(x.warned)}. Add crypto or repay part of the loan within ${setting('loan_hours')} hours of that.</p>`}`);
}
const schedule = (x) => { const rows = x.schedule ? JSON.parse(x.schedule) : l.plan(x, BigInt(x.amount), today()); return table(['Due', 'Loan', 'Interest', 'Payment'], rows.map((r) => [date(r.due), l.usd(r.principal), l.usd(r.interest), l.usd(BigInt(r.principal) + BigInt(r.interest))])); };
const paid = (x) => { const rows = l.repayments(x.id); return rows.length > 0 && card('Repayments', table(['Date', 'Interest', 'Loan', 'How'], rows.map((r) => [when(r.created), l.usd(r.interest), l.usd(r.principal), r.source === 'sale' ? h`Sale of ${m.units(x.pledge_asset, r.sold)}<br><small>${r.tx_ref}</small>` : 'From your balance']))); };
const terms = (x, sum) => { const rows = l.plan(x, sum, today()), total = rows.reduce((a, r) => a + BigInt(r.principal) + BigInt(r.interest), 0n), fee = l.figures(x).fee; return h`<dl><dt>Loan</dt><dd>${l.usd(sum)}</dd><dt>Arrangement fee</dt><dd>${l.usd(fee)}, taken from the payout</dd><dt>You receive</dt><dd>${l.usd(sum - fee)} in USDT on ${m.network(x.asset)}</dd><dt>Interest</dt><dd>${x.rate}% a year, only for the days you use</dd><dt>Yearly cost with the fee</dt><dd>${l.yearlyCost(x, sum, rows)}%</dd><dt>You repay in total</dt><dd>${l.usd(total)}, ${x.style === 'monthly' ? `in ${x.months} monthly payments` : `on one day after ${months(x.months)}`}</dd><dt>Security</dt><dd>${m.symbol(x.pledge_asset)} worth ${x.security}% of the loan</dd></dl>`; };
export const loanList = (rows) => h`<ul class="list">${rows.map((x) => { const g = x.status === 'active' && l.health(x); return h`<li><div><a href="/account/loans/${x.id}"><b>${x.plan_name}, ${l.usd(x.amount || x.asked)}</b></a><br><small>${STATE[x.status]}${x.status === 'active' && h`, ends ${date(x.end_day)}`}</small></div><span>${g ? h`<b>${l.usd(l.owed(x))}</b> owed<br><small>${g.ratio === null ? healthText.unknown : `Security ${pct(g.ratio)}`}</small>` : ''}</span></li>`; })}</ul>`;

export function loanCustomer(account, tabs) {
  const url = '/account/loans', open = (req, _res, next) => (m.moneyOpen(req.customer) && (l.loansOpen() || l.loans(req.customer.id).length) ? next() : next('route')), back = h`<a class="btn plain" href="${url}">Back to loans</a>`;
  const act = (screen, work) => (req, res) => { try { res.redirect(303, work(req)); } catch (e) { if (!e.status) throw e; res.status(e.status).send(screen(req, note('bad', e.message))); } };
  const slow = limit('loans', 40, 60, (r) => r.customer.id), PROMISE = h`<p class="fine">You never pay or pledge anything before a person has approved your loan. If anyone asks you to, it is not us.</p>`;
  account.get(url, open, (req, res) => {
    const mine = l.loans(req.customer.id), offers = l.loanOffers();
    res.send(tabs(req, 'Loans', h`${card('Your loans', mine.length ? loanList(mine) : h`<div class="empty-box">${icon('loan')}<b>You have no loans</b><p>A loan shows here with what you owe, the next payment, and the health of the crypto you pledged.</p></div>`)}
${offers.length ? h`<h2 class="heading">Loan options</h2><div class="offers">${offers.map((p) => h`<article class="offer"><h3>${p.name}</h3><div class="term">${months(p.months)}</div><p>${p.about}</p><dl><div><dt>Amount</dt><dd>${money(p.min)} to ${money(p.max)}</dd></div><div><dt>Interest</dt><dd>${p.rate}% a year</dd></div><div><dt>Crypto to pledge</dt><dd>${p.security}% of the loan</dd></div><div><dt>Arrangement fee</dt><dd>${setting('loan_fee')}%</dd></div></dl><div class="row">${p.slug === 'business' && req.customer.kind !== 'company' ? h`<span>For company accounts</span>` : h`<a class="btn" href="${url}/apply/${p.slug}">Apply</a>`}<a href="/loans/${p.slug}">Read about it</a></div></article>`)}</div>` : h`<p class="note">New applications are closed at the moment.</p>`}${PROMISE}`, '', h`<a class="btn plain" href="/loan-health">Test a price fall</a>`));
  });
  const micros = (v) => (v ? fromAtomic('USDT:tron', v) : '');
  const form = (req, msg = '') => {
    const old = req.loan, b = req.body, a = old ? l.answers(old) : {}, slug = old?.plan_slug || req.params.slug, p = l.loanOffers().find((x) => x.slug === slug);
    return tabs(req, old ? 'Change your application' : `Apply: ${p.name}`, h`<div class="grid2">${card('Your application', !m.accountReady(req.customer) ? h`<p>Confirm your email and turn on two-step login first.</p><p><a class="btn" href="/account/settings">Settings</a></p>` : h`<form method="post" class="form"><input type="hidden" name="id" value="${old?.id || randomUUID()}"><input type="hidden" name="plan" value="${slug}">
${field('Amount, in US dollars', 'amount', { value: b.amount ?? micros(old?.asked), hint: `From ${money(p.min)} to ${money(p.max)}`, attrs: 'inputmode="decimal" maxlength="14"' })}${select('How you want to repay', 'style', [['end', 'All at the end'], ['monthly', 'In equal parts each month']], b.style ?? old?.style)}${select('Pay the loan out in', 'asset', l.PAYOUTS.map((x) => [x, m.assetName(x)]), b.asset ?? old?.asset)}${select('Crypto you would pledge', 'pledge', l.PLEDGES.map((x) => [x, m.assetName(x)]), b.pledge ?? old?.pledge_asset)}
${area('What is the loan for?', 'purpose', b.purpose ?? a.purpose ?? '', { rows: 3 })}${area('How will you repay it?', 'repay', b.repay ?? a.repay ?? '', { rows: 3, hint: 'Your plan must work even if crypto prices fall.' })}${field('Income a month, after tax, in US dollars', 'income', { value: b.income ?? micros(a.income), attrs: 'inputmode="decimal" maxlength="14"' })}${field('Fixed costs and other debts a month, in US dollars', 'costs', { value: b.costs ?? micros(a.costs), attrs: 'inputmode="decimal" maxlength="14"' })}${area('Anything else we should know', 'other', b.other ?? a.other ?? '', { rows: 2, optional: true })}
<label class="check"><input type="checkbox" name="ai_ok" value="1" ${(b.ai_ok ?? String(old?.ai_ok ?? '')) === '1' ? h`checked` : ''}> <span>AI may read my application and documents and write a summary for our team. A person decides either way.</span></label><button class="btn">Save and add documents</button></form>`)}
${card('What happens next', h`<ol><li>You add your documents and send the application.</li><li>A person reads it and decides. AI cannot approve or decline.</li><li>If it is approved, you read the terms and pledge your crypto.</li><li>The loan is paid into your Whitmore balance in USDT.</li></ol>${PROMISE}`)}</div>`, msg, back);
  };
  const offer = (req, _res, next) => (l.loanOffers().some((p) => p.slug === req.params.slug) ? next() : next('route'));
  const own = (req, _res, next) => { const x = l.loan(req.params.id); if (x?.customer_id !== req.customer.id) return next('route'); req.loan = x; next(); };
  const save = (req) => `${url}/${l.saveApplication(req.customer.id, req.body, req.loan?.id || req.body.id).id}`;
  account.get(`${url}/apply/:slug`, open, offer, (req, res) => res.send(form(req)));
  account.post(`${url}/apply/:slug`, open, offer, slow, act(form, save));
  account.get(`${url}/file/:file`, open, slow, (req, res) => sendFile(res, () => l.readFile(req.params.file, { customer: req.customer.id })));
  account.get(`${url}/:id/change`, open, own, (req, res) => res.send(form(req)));
  account.post(`${url}/:id/change`, open, own, slow, act(form, save));

  const post = (x, path, body, cls = '') => h`<form method="post" action="${url}/${x.id}/${path}" class="form ${cls}"><input type="hidden" name="key" value="${randomUUID()}">${body}</form>`;
  const papers = (x, edit) => { const kinds = l.papersFor(x.customer_id), have = l.files(x.id); return h`${have.length ? h`<ul class="list">${have.map((f) => h`<li><div><a href="${url}/file/${f.id}">${kinds[f.kind]}</a><br><small>${when(f.created)}, ${Math.ceil(f.bytes / 1024)} KB</small></div>${edit && h`<form method="post" action="${url}/${x.id}/files/${f.id}/remove"><button class="linkish">Remove</button></form>`}</li>`)}</ul>` : h`<p class="empty">No documents yet.</p>`}${edit && h`<form action="${url}/${x.id}/files" class="form" data-upload="${l.MAX_FILE}">${select('Document', 'kind', Object.entries(kinds))}<label>File<small>PDF, JPEG or PNG, up to 8 MB</small><input type="file" accept="application/pdf,image/jpeg,image/png" required></label><button class="btn">Upload</button><p role="status"></p></form><script type="module" src="${file('upload.js')}"></script>`}`; };
  const pledgeForm = (x, label, first) => { const have = balance(x.customer_id, x.pledge_asset), least = first ? l.pledgeNeeded(x) : null; return h`${askNote(one('SELECT * FROM customers WHERE id=?', x.customer_id))}${post(x, 'pledge', h`${field(`Amount of ${m.symbol(x.pledge_asset)}`, 'amount', { value: least !== null ? fromAtomic(x.pledge_asset, least) : '', hint: `${m.units(x.pledge_asset, have)} available on ${m.network(x.pledge_asset)}`, attrs: 'inputmode="decimal" maxlength="50" autocomplete="off"' })}<button class="btn">${label}</button>`)}${have === 0n && h`<p><a href="/account/wallet/deposit">Deposit ${m.symbol(x.pledge_asset)} first</a></p>`}`; };
  const detail = (req, msg = '') => {
    const x = l.loan(req.params.id), edit = ['draft', 'changes'].includes(x.status), c = req.customer, a = l.answers(x), sum = BigInt(x.amount || x.asked), top = (body) => tabs(req, `${x.plan_name} loan`, body, msg, back);
    const facts = card('Your application', h`<dl><dt>Amount</dt><dd>${l.usd(x.asked)}</dd><dt>Length</dt><dd>${months(x.months)}</dd><dt>Repaying</dt><dd>${x.style === 'monthly' ? 'In equal parts each month' : 'All at the end'}</dd><dt>Pledge</dt><dd>${m.assetName(x.pledge_asset)}</dd><dt>For</dt><dd>${a.purpose}</dd><dt>How you will repay</dt><dd>${a.repay}</dd></dl>${edit && h`<p><a href="${url}/${x.id}/change">Change the application</a></p>`}`);
    if (x.status === 'active') {
      const o = l.overdue(x), n = l.nextPayment(x), own = l.PAYOUTS.filter((k) => balance(c.id, k) > 0n), debt = l.owed(x);
      return top(h`${o.sum > 0n && h`<p class="note bad" role="alert"><b>${l.usd(o.sum)} is late.</b> It was due on ${date(o.due)}. Repay it below, or <a href="/account/messages">write to us</a> if you cannot.</p>`}<div class="grid2"><div>
${card('', h`<small>You owe today</small><p class="sum">${l.usd(debt)}</p><dl class="split3"><div><dt>Loan</dt><dd>${l.usd(x.principal)}</dd></div><div><dt>Interest so far</dt><dd>${l.usd(l.interestAt(x))}</dd></div><div><dt>Next payment</dt><dd>${n ? h`${date(n.due)}` : 'None'}</dd></div></dl>`, { cls: 'dark balance' })}
${card('Repay', own.length ? h`${askNote(c)}${post(x, 'repay', h`${select('From your balance', 'asset', own.map((k) => [k, `${m.assetName(k)}, ${fromAtomic(k, balance(c.id, k))} available`]))}${field('Amount in USDT', 'amount', { value: n ? micros(BigInt(n.principal) + l.interestAt(x)) : '', attrs: 'inputmode="decimal" maxlength="20" autocomplete="off"', hint: 'Interest is paid first, then the loan.' })}<div class="row"><button class="btn">Repay this amount</button><button class="btn plain" name="all" value="1" formnovalidate>Repay everything</button></div>`)}` : h`<p>Repay in USDT. You have none available.</p><p><a class="btn" href="/account/wallet/deposit">Deposit USDT</a></p>`)}
${card('Repayment plan', h`${schedule(x)}<p class="fine">These are the planned amounts. If you pay earlier, you pay less interest.</p>`)}${paid(x)}</div>
<div>${healthCard(x)}${card('Add more security', h`<p>More pledged crypto gives a price fall more room.</p>${pledgeForm(x, 'Pledge more')}`)}${card('Details', h`<dl><dt>Interest</dt><dd>${x.rate}% a year</dd><dt>Paid out</dt><dd>${date(x.start_day)}</dd><dt>Ends</dt><dd>${date(x.end_day)}</dd><dt>Reference</dt><dd><code>${x.id}</code></dd></dl>`)}</div></div>`);
    }
    const sign = x.status === 'approved' && !links.signed('loan', x.id), gaps = edit ? l.missingPapers(x) : [];
    return top(h`<div class="grid2"><div>
${card(STATE[x.status], h`${x.message && h`<p class="note">${x.message}</p>`}${edit ? h`${gaps.length ? h`<p>Still needed: ${gaps.join('; ')}.</p>` : h`<p>Everything is here. Send it when you are ready.</p>`}${post(x, 'submit', h`<button class="btn" ${gaps.length ? h`disabled` : ''}>Send the application</button>`)}`
      : x.status === 'submitted' ? h`<p>We write to you as soon as a person has decided. You do not need to pay or send any crypto.</p>`
        : x.status === 'approved' ? (sign ? h`<p>Read and sign your agreement first. Then you can pledge your ${m.symbol(x.pledge_asset)}.</p><p><a class="btn" href="/account/documents">Open the agreement</a></p>` : h`<p>Pledge your ${m.symbol(x.pledge_asset)} by ${date(addDays(x.decided.slice(0, 10), 14))} to receive the loan. It is locked until you have repaid.</p>${pledgeForm(x, 'Accept the terms and pledge', true)}`)
          : x.status === 'pledged' ? h`<p>You pledged ${m.units(x.pledge_asset, x.pledged)}. Our team makes one last check and pays the loan into your balance.</p>`
            : x.status === 'repaid' ? h`<p>Nothing is owed any more, and your pledged crypto is back in your balance.</p>`
              : x.status === 'declined' && !x.second ? h`<p>You can ask for a different person to read your application again.</p>${post(x, 'again', h`<button class="btn plain">Ask for a second look</button>`)}` : h`<p><a href="${url}">See the loans you can apply for</a></p>`}
${['draft', 'submitted', 'changes', 'approved', 'pledged'].includes(x.status) && h`<details><summary>Withdraw this application</summary>${post(x, 'withdraw', h`<button class="btn small plain">Withdraw</button>`)}</details>`}`)}
${['approved', 'pledged'].includes(x.status) ? card('Your terms', h`${terms(x, sum)}<h3>Repayment plan</h3>${schedule(x)}<p class="fine">The dates count from the day of the payout.</p>`) : ''}${paid(x)}${facts}</div>
<div>${x.status === 'pledged' && healthCard({ ...x, principal: x.amount })}${card('Documents', papers(x, edit))}</div></div>`);
  };
  account.get(`${url}/:id`, open, own, (req, res) => res.send(detail(req)));
  const here = (req) => `${url}/${req.loan.id}`, name = (req) => `${req.loan.plan_name} loan of ${l.usd(req.loan.amount || req.loan.asked)}`;
  account.post(`${url}/:id/files/:kind`, open, own, limit('loan-files', 60, 60, (r) => r.customer.id), express.raw({ type: 'application/octet-stream', limit: l.MAX_FILE }), (req, res) => { try { l.addFile(req.customer.id, req.loan.id, req.params.kind, req.body); res.json({ ok: true }); } catch (e) { if (!e.status) throw e; res.status(e.status).json({ error: e.message }); } });
  account.post(`${url}/:id/files/:file/remove`, open, own, slow, act(detail, (r) => { l.removeFile(r.customer.id, r.loan.id, r.params.file); return here(r); }));
  account.post(`${url}/:id/submit`, open, own, slow, act(detail, (r) => { l.submitApplication(r.customer.id, r.loan.id); return here(r); }));
  account.post(`${url}/:id/withdraw`, open, own, slow, act(detail, (r) => { l.withdrawApplication(r.customer.id, r.loan.id); return here(r); }));
  account.post(`${url}/:id/again`, open, own, slow, act(detail, (r) => { l.askAgain(r.customer.id, r.loan.id); return here(r); }));
  account.post(`${url}/:id/pledge`, open, own, slow, act(detail, (r) => { const amount = String(r.body.amount || '').trim(); return step(r.customer, 'loan_pledge', { id: r.loan.id, amount }, `Pledge ${amount} ${m.symbol(r.loan.pledge_asset)} for the ${name(r)}`, r.body.key, here(r)); }));
  account.post(`${url}/:id/repay`, open, own, slow, act(detail, (r) => { const amount = r.body.all === '1' ? 'all' : String(r.body.amount || '').trim(); return step(r.customer, 'loan_repay', { id: r.loan.id, asset: r.body.asset, amount }, `Repay ${amount === 'all' ? 'everything' : `${amount} USDT`} of the ${name(r)}`, r.body.key, here(r)); }));
}
/** Always a download with a fixed name, so a file can never run as a page of ours. */
function sendFile(res, read) {
  try { const f = read(); res.set({ 'Content-Type': f.mime, 'Content-Disposition': `attachment; filename="loan-${f.kind}.${{ 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' }[f.mime]}"`, 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; sandbox" }).send(f.body); } catch (e) { if (!e.status) throw e; res.status(e.status).send(e.message); }
}

export function loanAdmin(admin, show) {
  const url = '/admin/loans', perm = need('loans'), who = (r) => h`<b>${r.company || r.name}</b><br><small>${r.email}</small>`, slow = limit('loan-desk', 200, 60, (r) => r.admin.id);
  const rows = (list, last, empty) => (list.length ? h`<ul class="list">${list.map((x) => h`<li><div><a href="${url}/${x.id}"><b>${l.usd(x.amount || x.asked)}</b>, ${x.plan_name}</a><br><small>${x.company || x.name}, ${x.email}</small></div><span>${last(x)}</span></li>`)}</ul>` : h`<p class="empty">${empty}</p>`);
  const screen = (req, msg = '') => {
    const q = l.loanQueue(), lent = q.active.reduce((a, x) => a + BigInt(x.principal), 0n);
    return show(req, 'Loans', h`<p class="note">${l.loansOpen() ? 'Applications are open for every loan that has an interest rate.' : 'Applications are closed. Running loans carry on.'}</p>${!links.papersOn && h`<p class="note warn">Signed agreements are not connected yet. Customers would borrow without signing.</p>`}
${q.sell.length > 0 && card('Pledged crypto may be sold', rows(q.sell, (x) => x.sell, ''))}
${card('1. Applications to decide', rows(q.submitted, (x) => h`Sent ${when(x.updated)}${x.second === 1 && h`<br><b>Second look</b>`}`, 'Nothing is waiting for a decision.'))}
${card('2. Loans to pay out', rows(q.pay, (x) => `Pledged ${m.units(x.pledge_asset, x.pledged)}`, 'Nothing is waiting to be paid out.'))}
${card('Running loans', q.active.length ? h`<p>${l.usd(lent)} is lent out. The weakest security is first.</p>${table(['Customer', 'Owed', 'Security', 'Late', 'Ends'], q.active.map((x) => [h`<a href="${url}/${x.id}">${who(x)}</a>`, l.usd(x.owes), x.health.ratio === null ? healthText.unknown : `${pct(x.health.ratio)}, ${healthText[x.health.state].toLowerCase()}`, x.late.sum > 0n ? `${l.usd(x.late.sum)}, ${x.late.days} days` : 'No', date(x.end_day)]))}` : h`<p class="empty">No loans are running.</p>`)}
${card('Waiting for the customer', rows(q.waiting, (x) => (x.status === 'changes' ? 'Asked for more' : 'Approved, no pledge yet'), 'Nothing.'))}
${card('Closed', rows(q.closed, (x) => ({ repaid: 'Repaid', declined: 'Declined', withdrawn: 'Withdrawn', written_off: 'Written off' })[x.status], 'None yet.'))}
${req.admin.role === 'super' && card('Rules', h`<form method="post" action="${url}/rules" class="form">${select('New applications', 'on', [[0, 'Closed'], [1, 'Open, for every customer']], setting('loans_on'))}${select('AI summary of each file', 'ai', [['', 'Off'], ...Object.entries(PROVIDERS)], setting('loan_ai'), 'Only when the customer agreed. Anthropic can read the documents too. The others see the application form only.')}<button class="btn">Save</button></form><p class="fine">Interest rates, amounts and security are on <a href="/admin/plans">Plans and loans</a>. A loan is offered only when it has an interest rate.</p>`)}`, msg);
  };
  const detail = (req, msg = '') => {
    const x = l.loan(req.params.id), c = one('SELECT * FROM customers WHERE id=?', x.customer_id), a = l.answers(x), f = l.figures(x), ai = x.ai && JSON.parse(x.ai), kinds = l.papersFor(c.id), g = x.status === 'active' && l.health(x), sell = l.maySell(x), late = l.overdue(x), post = (path, body) => h`<form method="post" action="${url}/${x.id}/${path}" class="form"><input type="hidden" name="key" value="${randomUUID()}">${body}</form>`;
    return show(req, `${x.plan_name} loan, ${l.usd(x.amount || x.asked)}`, h`<div class="grid2"><div>
${x.status === 'submitted' && card('Decide', h`${x.second === 1 && h`<p class="note">The customer asked for a second person. ${x.decided_by === req.admin.id ? 'You decided the first time, so someone else must do this.' : `First reason: ${x.message}`}</p>`}${post('decide', h`${field('Amount to lend, in US dollars', 'amount', { value: fromAtomic('USDT:tron', x.asked), attrs: 'inputmode="decimal"', hint: 'You can approve less than was asked for.' })}${area('Message to the customer', 'message', '', { rows: 3, optional: true, hint: 'Needed when you decline or ask for more. Say what would change the answer.' })}<div class="row"><button class="btn" name="action" value="approve">Approve</button><button class="btn plain" name="action" value="changes">Ask for more</button><button class="btn plain" name="action" value="decline">Decline</button></div>`)}`)}
${x.status === 'pledged' && card('Pay out', h`<p>${m.units(x.pledge_asset, x.pledged)} is pledged. Paying out adds ${l.usd(f.sum - f.fee)} in USDT to the customer's balance. They can then withdraw it like any other balance.</p>${m.twoPerson() && x.decided_by === req.admin.id ? h`<p class="note">You approved this loan, so another team member must pay it out.</p>` : post('payout', h`<button class="btn">Pay out the loan</button>`)}`)}
${g && card('Health', h`<p class="health ${g.state}"><b>${g.ratio === null ? '' : pct(g.ratio)}</b> <span>${healthText[g.state]}</span></p><dl><dt>Owed</dt><dd>${l.usd(l.owed(x))}</dd><dt>Pledged</dt><dd>${m.units(x.pledge_asset, x.pledged)}${g.price && h`, worth ${price(g.value)}`}</dd>${late.sum > 0n && h`<dt>Late</dt><dd>${l.usd(late.sum)}, ${late.days} days</dd>`}${x.warned && h`<dt>Warned</dt><dd>${when(x.warned)}</dd>`}</dl>`)}
${sell && card('Record a sale', h`<p>${sell} Sell only what is needed, outside this software, then record it here.</p>${post('sale', h`${field(`Amount of ${m.symbol(x.pledge_asset)} sold`, 'amount', { attrs: 'inputmode="decimal" autocomplete="off"' })}${field('What it brought in, in US dollars', 'proceeds', { attrs: 'inputmode="decimal" autocomplete="off"' })}${field('Order number or transaction ID', 'ref', { attrs: 'maxlength="200" autocomplete="off"' })}<button class="btn">Record this sale</button>`)}`)}
${x.status === 'active' && BigInt(x.pledged) === 0n && req.admin.role === 'super' && card('Write off', post('writeoff', h`${field('Reason', 'reason', { attrs: 'maxlength="300"' })}<button class="btn plain">Stop asking for the remaining ${l.usd(l.owed(x))}</button>`))}
${card('Application', h`<dl><dt>Customer</dt><dd><a href="/admin/customers/${c.id}">${c.company || c.name}</a>, ${countryName(c.country)}, account since ${date(c.created)}</dd><dt>Asked for</dt><dd>${l.usd(x.asked)} for ${months(x.months)}, ${x.style === 'monthly' ? 'monthly payments' : 'one payment at the end'}</dd><dt>For</dt><dd>${a.purpose}</dd><dt>How they will repay</dt><dd>${a.repay}</dd>${a.other && h`<dt>Notes</dt><dd>${a.other}</dd>`}<dt>State</dt><dd>${STATE[x.status]}</dd></dl>`)}${x.schedule && card('Repayment plan', schedule(x))}${paid(x)}</div>
<div>${card('The numbers', h`<dl><dt>Income a month</dt><dd>${l.usd(a.income)}</dd><dt>Costs and debts a month</dt><dd>${l.usd(a.costs)}</dd><dt>Left over</dt><dd>${l.usd(f.free)}</dd><dt>This loan a month</dt><dd>${l.usd(f.monthly)}${f.share === null ? '. Nothing is left over to pay it' : `, ${f.share}% of what is left`}</dd><dt>Total to repay</dt><dd>${l.usd(f.total)}, ${f.cost}% a year with the fee</dd><dt>Security needed</dt><dd>${f.needs === null ? 'No fresh price' : m.units(x.pledge_asset, f.needs)}</dd><dt>Available in their wallet</dt><dd>${m.units(x.pledge_asset, f.has)}</dd></dl><p class="fine">Income and costs are what the customer wrote. Compare them with the documents.</p>`)}
${card('AI summary', ai ? (ai.error ? h`<p>The AI could not write a summary: ${ai.error}</p>` : h`<p>${ai.summary}</p><dl><dt>Confirmed by documents</dt><dd>${ai.agree}</dd><dt>Problems</dt><dd>${ai.problems}</dd><dt>Suggestion</dt><dd><b>${ai.advice}</b>. ${ai.why}</dd></dl><p class="fine">${ai.provider}, ${when(ai.at)}. ${ai.read ? `It read ${ai.read} document${ai.read === 1 ? '' : 's'}.` : 'It did not see the documents.'} It can be wrong. You decide.</p>`) : h`<p>${!setting('loan_ai') ? 'Switched off.' : !x.ai_ok ? 'The customer did not agree to AI reading this application.' : x.status === 'submitted' ? 'Being written. Load the page again in a minute.' : 'None.'}</p>`, { more: setting('loan_ai') && x.ai_ok && x.status === 'submitted' && h`<form method="post" action="${url}/${x.id}/summary"><button class="linkish">Write again</button></form>` })}
${card('Documents', l.files(x.id).length ? h`<ul class="list">${l.files(x.id).map((d) => h`<li><a href="${url}/file/${d.id}">${kinds[d.kind]}</a><span>${Math.ceil(d.bytes / 1024)} KB</span></li>`)}</ul><p class="fine">Each time a document is opened, it is recorded.</p>` : h`<p class="empty">None.</p>`)}
${card('What happened', h`<ul class="list">${m.events(x.id).map((e) => h`<li><div>${e.action}<br><small>${when(e.created)}, ${e.actor.startsWith('admin:') ? one('SELECT name FROM admins WHERE id=?', Number(e.actor.slice(6)))?.name : e.actor.split(':')[0]}</small></div></li>`)}</ul>`)}</div></div>`, msg, h`<a class="btn plain" href="${url}">All loans</a>`);
  };
  const act = (view, work) => async (req, res) => { try { await work(req); res.redirect(303, `${req.params.id ? `${url}/${req.params.id}` : url}?ok=1`); } catch (e) { if (!e.status) throw e; res.status(e.status).send(view(req, note('bad', e.message))); } };
  const found = (req, _res, next) => (l.loan(req.params.id) && l.loan(req.params.id).status !== 'draft' ? next() : next('route'));
  admin.get('/loans', perm, (req, res) => res.send(screen(req)));
  admin.post('/loans/rules', need('super'), slow, act(screen, (r) => l.saveLoanRules(r.admin.id, r.body)));
  admin.get('/loans/file/:file', perm, slow, (req, res) => sendFile(res, () => l.readFile(req.params.file, { admin: req.admin.id })));
  admin.get('/loans/:id', perm, found, (req, res) => res.send(detail(req)));
  admin.post('/loans/:id/decide', perm, found, slow, act(detail, (r) => l.decide(r.admin.id, r.params.id, r.body.action, r.body)));
  admin.post('/loans/:id/summary', perm, found, limit('loan-ai', 20, 60, (r) => r.admin.id), act(detail, (r) => l.summarise(r.params.id)));
  admin.post('/loans/:id/payout', perm, found, slow, act(detail, (r) => l.payOut(r.admin.id, r.params.id)));
  admin.post('/loans/:id/sale', perm, found, slow, act(detail, (r) => l.recordSale(r.admin.id, r.params.id, r.body, r.body.key)));
  admin.post('/loans/:id/writeoff', need('super'), found, slow, act(detail, (r) => l.writeOff(r.admin.id, r.params.id, r.body.reason)));
}
