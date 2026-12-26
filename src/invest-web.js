/** Investment plans and fixed terms: the customer's pages and the team's list. */
import { randomUUID } from 'node:crypto';
import { h, when, date, money } from './html.js';
import { card } from './panel.js';
import { note, field, select } from './views.js';
import { icon } from './art.js';
import { need, limit } from './auth.js';
import { setting } from './db.js';
import { fromAtomic, holdings } from './ledger.js';
import { STEPS, step } from './company.js';
import { askNote } from './company-web.js';
import { today, months } from './dates.js';
import { convertOn } from './convert.js';
import { links } from './links.js';
import * as m from './money.js';
import * as v from './invest.js';

STEPS.invest = (company, d, id) => v.join(company, { ...d, id });
STEPS.invest_cancel = (company, d) => v.cancelInvestment(company, d.id);
STEPS.invest_leave = (company, d) => v.leaveEarly(company, d.id);

const table = (heads, rows) => h`<div class="scroll"><table class="wide"><thead><tr>${heads.map((x) => h`<th>${x}</th>`)}</tr></thead><tbody>${rows.map((r) => h`<tr>${r.map((c, i) => (i ? h`<td data-name="${heads[i]}">${c}</td>` : h`<td>${c}</td>`))}</tr>`)}</tbody></table></div>`;
export const investState = (x) => (x.status === 'signing' ? 'Waiting for your signature' : x.status === 'cancelled' ? 'Cancelled' : x.status === 'ended' ? 'Ended' : today() < x.start_day ? `Starts ${date(x.start_day)}` : today() < x.end_day ? 'Running' : 'Waiting for the last result');
/** Eight decimals are enough to read. The ledger keeps them all. */
const signed = (asset, n) => `${BigInt(n) > 0n ? '+' : ''}${m.units(asset, n).replace(/(\.\d{8})\d+/, '$1')}`;
const pct = (t) => `${Number(t) > 0 ? '+' : ''}${Number(t).toFixed(2)}%`;
/** What an investment is worth now. A fixed term shows what it has earned so far beside it. */
const nowWorth = (x) => (x.status === 'ended' || x.status === 'cancelled' ? x.paid : x.value);

/** Cards on the investments page and the overview. */
export const investList = (rows) => h`<ul class="list">${rows.map((x) => h`<li><div><a href="/account/invest/${x.id}"><b>${x.plan_name}</b></a><br><small>${investState(x)}${x.status === 'active' && h`, ends ${date(x.end_day)}`}</small></div><span><b>${m.units(x.asset, nowWorth(x))}</b><br><small>${x.kind === 'fixed' ? (x.status === 'active' ? h`${signed(x.asset, v.earned(x))} earned so far` : `${x.rate}% a year`) : x.status === 'cancelled' ? 'Returned' : h`${signed(x.asset, BigInt(nowWorth(x)) - BigInt(x.principal))} since the start`}</small></span></li>`)}</ul>`;

export function investCustomer(account, tabs) {
  const url = '/account/invest', open = (req, _res, next) => (m.moneyOpen(req.customer) && (v.investOpen() || v.investments(req.customer.id).length) ? next() : next('route'));
  const act = (screen, work) => (req, res) => { try { res.redirect(303, work(req)); } catch (e) { if (!e.status) throw e; res.status(e.status).send(screen(req, note('bad', e.message))); } };
  const slow = limit('invest', 20, 60, (r) => r.customer.id), back = h`<a class="btn plain" href="${url}">Back to investments</a>`;
  const RISK = h`<p class="fine">You could lose some or all of your money. Not a bank deposit and not FDIC insured. <a href="/risk">Read the risks</a></p>`;
  const offer = (p, kind) => h`<article class="offer"><h3>${p.name}</h3><div class="term">${months(v.planLength(p))}</div><p>${p.about}</p><dl><div><dt>Smallest amount</dt><dd>${money(p.minimum)}</dd></div>${kind === 'fixed' ? h`<div><dt>Rate</dt><dd>${p.rate}% a year</dd></div>` : h`<div><dt>Return</dt><dd>Changes, can be negative</dd></div>`}</dl><div class="row"><a class="btn" href="${url}/join/${kind}/${p.slug}">Join</a><a href="${kind === 'fixed' ? '/fixed-term' : `/invest/${p.slug}`}">Read about it</a></div></article>`;
  account.get(url, open, (req, res) => {
    const mine = v.investments(req.customer.id), plans = v.offers('invest'), fixed = v.offers('fixed');
    res.send(tabs(req, 'Investments', h`${card('Your investments', mine.length ? investList(mine) : h`<div class="empty-box">${icon('plans')}<b>You have no investments yet</b><p>Each one is listed here with its value, its end date and every monthly result, up or down.</p></div>`)}
${plans.length > 0 && h`<h2 class="heading">Investment plans</h2><div class="offers">${plans.map((p) => offer(p, 'invest'))}</div>`}
${fixed.length > 0 && h`<h2 class="heading">Fixed terms</h2><div class="offers">${fixed.map((p) => offer(p, 'fixed'))}</div>`}
${!plans.length && !fixed.length && h`<p class="note">No plan is open to join today.</p>`}${RISK}`, '', h`<a class="btn plain" href="/plan-finder">Find a plan</a>`));
  });
  const plan = (req) => ['invest', 'fixed'].includes(req.params.kind) && v.offers(req.params.kind).find((p) => p.slug === req.params.slug);
  const form = (req, msg = '') => {
    const { kind } = req.params, p = plan(req), own = holdings(req.customer.id).filter((a) => a.available > 0n), n = v.planLength(p), c = req.customer;
    return tabs(req, `Join ${p.name}`, h`<div class="grid2">${card('How much', h`${!m.accountReady(c) ? h`<p>Confirm your email and turn on two-step login first.</p><p><a class="btn" href="/account/settings">Settings</a></p>` : own.length ? h`${askNote(c)}<form method="post" class="form"><input type="hidden" name="id" value="${randomUUID()}">${select('From your balance', 'asset', own.map((a) => [a.asset, `${m.assetName(a.asset)}, ${fromAtomic(a.asset, a.available)} available`]), req.body?.asset)}${field('Amount', 'amount', { value: req.body?.amount, hint: `At least ${money(p.minimum)} in value. ${kind === 'fixed' ? 'You get back the same currency.' : 'It stays in this currency, and the monthly percentage is applied to it.'}`, attrs: 'inputmode="decimal" maxlength="50" autocomplete="off"' })}<label class="check"><input type="checkbox" name="agree" value="1" required> <span>I can leave this money for ${months(n)}, and I understand that I could lose some or all of it.</span></label><button class="btn">Join ${p.name}</button></form>` : h`<p>You need money in your wallet first.</p><p><a class="btn" href="/account/wallet/deposit">Deposit</a></p>`}${own.length > 0 && convertOn() && h`<p class="fine">Would you rather invest in dollars or another currency? <a href="/account/wallet/convert">Convert first</a></p>`}`)}
${card('What you agree to', h`<dl><dt>Length</dt><dd>${months(n)}</dd><dt>Starts</dt><dd>${kind === 'fixed' ? 'Today, or the day you sign the agreement' : 'The first day of next month, so nobody shares in a result they were not part of'}</dd>${kind === 'fixed' ? h`<dt>Rate</dt><dd>${p.rate}% a year, fixed for your term. Over ${months(n)} that is ${Number((p.rate * n / 12).toFixed(4))}%, paid at the end</dd><dt>Leaving early</dt><dd>${n > Number(setting('min_months')) ? `From month ${Number(setting('min_months')) + 1}, by giving up ${p.exit ? `${p.exit} days of the return` : 'all of the return'}` : 'Not possible'}</dd>` : h`<dt>Return</dt><dd>One percentage each month, the same for everyone in the plan. It can be negative</dd><dt>Fee</dt><dd>${setting('management_fee')}% a year, already taken from each published result</dd><dt>Cancelling</dt><dd>Free until it starts. After that the money stays until the end</dd>`}<dt>Currency</dt><dd>You can invest any currency you hold. If its price falls, your investment is worth less in other currencies, whatever the plan earns</dd><dt>At the end</dt><dd>It goes back to your available balance. It never renews by itself</dd></dl>${RISK}`)}</div>`, msg, back);
  };
  const found = (req, _res, next) => (plan(req) ? next() : next('route'));
  account.get(`${url}/join/:kind/:slug`, open, found, (req, res) => res.send(form(req)));
  account.post(`${url}/join/:kind/:slug`, open, found, slow, act(form, (req) => {
    const b = req.body, p = plan(req), d = { kind: req.params.kind, slug: p.slug, asset: b.asset, amount: b.amount?.trim() };
    if (b.agree !== '1') throw Object.assign(new Error('Please tick the box to confirm that you understand the risk.'), { status: 400 });
    return step(req.customer, 'invest', d, `Invest ${d.amount} ${m.symbol(String(d.asset))} in ${p.name} for ${months(v.planLength(p))}`, b.id, `${url}/${b.id}`);
  }));
  const own = (req) => { const x = v.investment(req.params.id); return x?.customer_id === req.customer.id ? x : null; };
  const detail = (req, msg = '') => {
    const x = own(req), rows = v.results(x.id), last = new Map(rows.map((r) => [r.month, r.id])), l = v.leaving(x), late = v.missing(x), btn = (path, text) => h`<form method="post" action="${url}/${x.id}/${path}" class="form"><input type="hidden" name="step" value="${randomUUID()}">${askNote(req.customer)}<button class="btn plain">${text}</button></form>`;
    return tabs(req, x.plan_name, h`<div class="grid2"><div>${card('', h`<small>${['ended', 'cancelled'].includes(x.status) ? 'Paid back to your balance' : 'Value now'}</small><p class="sum">${m.units(x.asset, nowWorth(x))}</p><dl class="split3"><div><dt>You put in</dt><dd>${m.units(x.asset, x.principal)}</dd></div><div><dt>${x.kind === 'fixed' && x.status === 'active' ? 'Earned so far, paid at the end' : 'Change'}</dt><dd>${signed(x.asset, x.kind === 'fixed' && x.status === 'active' ? v.earned(x) : BigInt(nowWorth(x)) - BigInt(x.principal))}</dd></div><div><dt>State</dt><dd>${investState(x)}</dd></div></dl>`, { cls: 'dark balance' })}
${x.kind === 'invest' && card('Monthly results', h`${rows.length ? table(['Month', 'Result after costs', 'Change', 'Value after'], rows.map((r) => [h`${r.month}${last.get(r.month) !== r.id && h` <small>corrected later</small>`}`, pct(r.net), signed(x.asset, r.delta), m.units(x.asset, r.value)])) : h`<p class="empty">The first result appears after the first full month.</p>`}${late.length > 0 && h`<p class="note">The result for ${late.join(', ')} is not published yet. Your value changes when it is.</p>`}`)}</div>
<div>${card('Details', h`<dl><dt>Length</dt><dd>${months(x.months)}</dd>${x.start_day && h`<dt>Starts</dt><dd>${date(x.start_day)}</dd><dt>Ends</dt><dd>${date(x.end_day)}</dd>`}${x.rate && h`<dt>Rate</dt><dd>${x.rate}% a year</dd>`}${x.kind === 'fixed' && x.status === 'active' && h`<dt>Paid at the end</dt><dd>${m.units(x.asset, BigInt(x.principal) + v.fullReturn(x))}</dd>`}<dt>Joined</dt><dd>${when(x.created)}</dd><dt>Reference</dt><dd><code>${x.id}</code></dd></dl>`)}
${x.status === 'signing' && card('Sign to start', h`<p>Read and sign your agreement. Your investment is set up as soon as you do.</p><p><a class="btn" href="/account/documents">Open the agreement</a></p>`)}
${v.canCancel(x) && card('Changed your mind?', h`<p>You can cancel free of charge until it starts. The full amount goes back to your balance.</p>${btn('cancel', 'Cancel this investment')}`)}
${l.from && card('Leaving early', l.can ? h`<p>If you leave today you receive <b>${m.units(x.asset, BigInt(x.principal) + l.back)}</b>. You give up ${m.units(x.asset, l.lost)} that you have earned so far, and the rest of the term.</p>${btn('leave', 'Leave today')}` : h`<p>You can leave this term from ${date(l.from)}, by giving up part of the return.</p>`)}</div></div>`, msg, back);
  };
  const has = (req, _res, next) => (own(req) ? next() : next('route'));
  account.get(`${url}/:id`, open, has, (req, res) => res.send(detail(req)));
  for (const [path, kind, words] of [['cancel', 'invest_cancel', 'Cancel'], ['leave', 'invest_leave', 'Leave early:']]) account.post(`${url}/:id/${path}`, open, has, slow, act(detail, (req) => { const x = own(req); return step(req.customer, kind, { id: x.id }, `${words} ${x.plan_name}, ${m.units(x.asset, x.principal)}`, req.body.step, `${url}/${x.id}`); }));
}

export function investAdmin(admin, show) {
  const url = '/admin/investments', perm = need('money');
  const screen = (req, msg = '') => {
    const q = v.investQueue(), totals = new Map(), who = (r) => h`<b>${r.name}</b><br><small>${r.email}</small>`;
    for (const x of q.open) totals.set(x.asset, (totals.get(x.asset) || 0n) + BigInt(x.value));
    return show(req, 'Investments', h`<p class="note">${v.investOpen() ? 'Investing is on: customers can join every plan shown on the site, and each fixed term that has a rate.' : 'Investing is off. Nobody can join. Investments that already run carry on.'}</p>${!links.resultsOn && h`<p class="note warn">Published plan results are not connected yet, so investment plans stay closed. Fixed terms can open.</p>`}${!links.papersOn && h`<p class="note warn">Signed agreements are not connected yet. Customers would join without signing.</p>`}
${q.missing.length > 0 && card('Results to publish', h`<p>These months are over, but have no published result. Customers wait for them, and a plan cannot pay out without its last month.</p><ul class="list">${q.missing.map(([k, n]) => h`<li><b>${k}</b><span>${n} investment${n === 1 ? '' : 's'}</span></li>`)}</ul>`)}
${card('Invested now', totals.size ? h`<ul class="list">${[...totals].map(([a, n]) => h`<li><b>${m.units(a, n)}</b><span>${m.network(a)}</span></li>`)}</ul>` : h`<p class="empty">Nothing is invested yet.</p>`)}
${card('Open investments', q.open.length ? table(['Customer', 'Plan', 'Value', 'State', 'Ends'], q.open.map((x) => [who(x), h`${x.plan_name}${x.rate && h`<br><small>${x.rate}% a year</small>`}`, m.units(x.asset, x.value), x.status === 'signing' ? 'Waiting for signature' : investState(x), x.end_day ? date(x.end_day) : ''])) : h`<p class="empty">None yet.</p>`)}
${card('Finished', q.ended.length ? table(['Customer', 'Plan', 'Put in', 'Paid back', 'Result'], q.ended.map((x) => [who(x), x.plan_name, m.units(x.asset, x.principal), m.units(x.asset, x.paid), x.status === 'ended' ? 'Ended' : 'Cancelled'])) : h`<p class="empty">None yet.</p>`)}
${req.admin.role === 'super' && card('Open or close', h`<form method="post" class="form">${select('Investing', 'on', [[0, 'Off'], [1, 'On, for every customer']], setting('invest_on'))}<button class="btn">Save</button></form><p class="fine">Plans, minimums and fixed rates are on <a href="/admin/plans">Plans and loans</a>. A fixed term is offered only when it has a rate.</p>`)}`, msg);
  };
  admin.get('/investments', perm, (req, res) => res.send(screen(req)));
  admin.post('/investments', need('super'), (req, res) => { try { v.switchInvesting(req.admin.id, req.body.on); res.redirect(303, `${url}?ok=1`); } catch (e) { if (!e.status) throw e; res.status(e.status).send(screen(req, note('bad', e.message))); } });
}
