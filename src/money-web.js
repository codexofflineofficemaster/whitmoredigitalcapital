/** The customer's wallet, the team's deposit and withdrawal queue, and the payment provider's webhook. */
import express from 'express';
import QRCode from 'qrcode';
import { randomUUID } from 'node:crypto';
import { h, when } from './html.js';
import { card } from './panel.js';
import { note, field, select } from './views.js';
import { icon } from './art.js';
import { need, limit } from './auth.js';
import { one, setting } from './db.js';
import { fromAtomic, checkBooks } from './ledger.js';
import { CODES } from './nowpayments.js';
import * as m from './money.js';
import { cleared } from './compliance.js';
import { STEPS, step as take, request, approverQueue, confirmApprover, companyReady } from './company.js';
import { codeField, askNote } from './company-web.js';
import { investOpen } from './invest.js';

STEPS.withdraw = (company, d, id) => m.requestWithdrawal(company, d.asset, d.amount, d.address, id);

export const cash = (n, cur) => new Intl.NumberFormat('en-US', { style: 'currency', currency: cur, maximumFractionDigits: n > 0 && n < 0.1 ? 4 : 2, minimumFractionDigits: 2 }).format(n);
const usd = (n) => cash(Math.ceil(n * 100) / 100, 'USD').replace(/(\.\d\d)\d+$/, '$1');
const worth = (x, cur) => h`${cash(x.value, cur)}${x.missing && h`<i>plus coins with no price today</i>`}`;
const REAL = h`<p class="note" role="note"><b>This is real crypto.</b> Check the coin and the network every time. A payment cannot be undone.</p>`;
const table = (heads, rows) => h`<div class="scroll"><table class="wide"><thead><tr>${heads.map((x) => h`<th>${x}</th>`)}</tr></thead><tbody>${rows.map((r) => h`<tr>${r.map((c, i) => (i ? h`<td data-name="${heads[i]}">${c}</td>` : h`<td>${c}</td>`))}</tr>`)}</tbody></table></div>`;
const DEP = { creating: 'Starting', unverified: 'Could not be started', waiting: 'Waiting for your payment', confirming: 'Payment seen, being confirmed', confirmed: 'Confirmed, being finished', sending: 'Confirmed, being finished', partially_paid: 'Less arrived than expected', finished: 'Finished', failed: 'Failed', refunded: 'Refunded', expired: 'Expired' };
const depState = (d) => (d.credit === 'credited' ? 'Added to your account' : d.credit === 'review' ? 'Being checked by our team' : d.credit === 'closed' ? 'Closed, nothing was added' : DEP[d.status]);
const outState = (r) => ({ held: 'Waiting for approval', approved: 'Approved, being sent', sent: 'Sent', rejected: 'Not approved', cancelled: 'Cancelled by you' })[r.status];
const signedUnits = (x) => `${x.delta.startsWith('-') ? '' : '+'}${m.units(x.asset, x.delta)}`;

/** The dark balance card, shared by the overview and the wallet. */
export function balanceCard(c) {
  const o = m.overview(c.id, c.currency);
  return card('', h`<small>Total balance</small><p class="sum">${worth(o.total, o.currency)}</p>
<dl class="split3"><div><dt>Available</dt><dd>${worth(o.available, o.currency)}</dd></div><div><dt>Invested</dt><dd>${worth(o.invested, o.currency)}</dd></div><div><dt>${o.pledged.value > 0 ? 'Pledged for loans' : 'On hold for withdrawals'}</dt><dd>${worth(o.pledged.value > 0 ? o.pledged : o.held, o.currency)}</dd></div></dl>
${o.assets.length > 0 && h`<p>${o.assets.map((a, i) => h`${i > 0 && ' · '}<strong>${m.units(a.asset, a.all)}</strong> <small>${m.network(a.asset)}</small>`)}</p>`}
<div class="row"><a class="btn" href="/account/wallet/deposit">${icon('down')}Deposit</a>${investOpen() && h`<a class="btn" href="/account/invest">${icon('plans')}Invest</a>`}<a class="btn" href="/account/wallet/withdraw">${icon('up')}Withdraw</a></div>
${o.currency !== c.currency && h`<p class="fine">Shown in US dollars, because there is no ${c.currency} rate today.</p>`}`, { cls: 'dark balance' });
}

export function moneyCustomer(account, tabs) {
  const url = '/account/wallet';
  // Anyone else carries on to the ordinary page, which shows that the service is not open.
  const open = (req, _res, next) => (m.moneyOpen(req.customer) ? next() : next('route'));
  const act = (screen, work) => async (req, res) => {
    try { res.redirect(303, await work(req)); } catch (e) { if (!e.status) throw e; res.status(e.status).send(await screen(req, note('bad', e.message))); }
  };
  const unchecked = (req) => !cleared(req.customer.id) && card('Finish your identity check', h`<p>We check who every customer is before they add money. It takes about 10 minutes.</p><p><a class="btn" href="/account/verification">Go to the identity check</a></p>`);
  const blocked = (req) => !m.accountReady(req.customer) && card('Finish your account first', h`<p>Confirm your email and turn on two-step login. Then you can deposit and withdraw.</p><p><a class="btn" href="/account/settings">Settings</a></p>`);
  const back = h`<a class="btn plain" href="${url}">Back to wallet</a>`;

  const home = (req, msg = '') => {
    const c = req.customer, o = m.overview(c.id, c.currency), ins = m.deposits(c.id), outs = m.payouts(c.id), log = m.activity(c.id, 30);
    return tabs(req, 'Wallet', h`${REAL}${balanceCard(c)}
<div class="grid2"><div>${card('Your crypto', o.assets.length ? table(['Coin', 'Available', 'In use', 'Value'], o.assets.map((a) => [h`<b>${m.symbol(a.asset)}</b> <small>${m.network(a.asset)}</small>`, fromAtomic(a.asset, a.available), a.all === a.available ? '0' : h`${[['held', 'on hold'], ['invested', 'invested'], ['pledged', 'pledged']].filter(([k]) => a[k] > 0n).map(([k, t]) => h`<span class="use">${fromAtomic(a.asset, a[k])} <small>${t}</small></span>`)}`, a.value === null ? 'No price today' : cash(a.value, o.currency)])) : h`<div class="empty-box">${icon('wallet')}<b>Your wallet is empty</b><p>A deposit appears here as soon as it is confirmed.</p></div>`)}
${card('History', log.length ? h`<ul class="list">${log.map((x) => h`<li><div><b>${x.name}</b><br><small>${when(x.created)}</small></div><span>${signedUnits(x)}</span></li>`)}</ul>` : h`<div class="empty-box">${icon('list')}<b>Nothing yet</b><p>Every movement of your money is listed here.</p></div>`, { more: log.length > 0 && h`<a href="${url}/history.csv">Download</a>` })}</div>
<div>${card('Withdrawals', outs.length ? h`<ul class="list">${outs.map((r) => h`<li><div><b>${m.units(r.asset, r.atomic_amount)}</b><br><small>${when(r.created)}<br>To ${r.address}${r.tx_ref && h`<br>Transaction ${r.tx_ref}`}${r.reason && h`<br>Reason: ${r.reason}`}</small></div><span>${outState(r)}${r.status === 'held' && h`<form method="post" action="${url}/withdraw/${r.id}/cancel"><button class="linkish">Cancel</button></form>`}</span></li>`)}</ul>` : h`<p>No withdrawals yet.</p>`)}
${card('Deposits', ins.length ? h`<ul class="list">${ins.map((d) => h`<li><div><a href="${url}/deposit/${d.id}">${d.credited_atomic ? m.units(d.asset, d.credited_atomic) : `$${d.price_usd} in ${m.symbol(d.asset)}`}</a><br><small>${when(d.created)}</small></div><span>${depState(d)}</span></li>`)}</ul>` : h`<p>No deposits yet.</p>`)}
${card('Stay safe', h`<p>We never ask for a recovery phrase or a private key. <a href="/avoid-scams">How to tell if it is us</a></p>`)}</div></div>`, msg);
  };
  account.get(url, open, (req, res) => res.send(home(req)));
  account.get(`${url}/history.csv`, open, limit('history', 20, 60, (r) => r.customer.id), (req, res) => {
    const rows = m.activity(req.customer.id, 1e5).map((x) => [x.created, x.name, m.symbol(x.asset), m.network(x.asset), fromAtomic(x.asset, x.delta), x.reference]);
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="whitmore-history.csv"' }).send([['Date (UTC)', 'What', 'Coin', 'Network', 'Amount', 'Reference'], ...rows].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n'));
  });

  // The cheapest first. A coin NOWPayments does not offer on this account is left out.
  const coins = () => { const { list } = m.smallest(), got = Object.keys(CODES).filter((a) => list[a] || !Object.keys(list).length); return got.map((a) => [a, list[a]?.usd]).sort((a, b) => (a[1] ?? 1e9) - (b[1] ?? 1e9)); };
  const depositForm = (req, msg = '') => tabs(req, 'Deposit', h`${REAL}${blocked(req) || unchecked(req) || (!m.depositsOpen() ? card('Deposits are switched off', h`<p>You cannot add crypto right now. You can still withdraw.</p>`)
    : card('Add crypto to your account', h`<form method="post" class="form"><input type="hidden" name="id" value="${randomUUID()}">${select('Coin and network', 'asset', coins().map(([a, least]) => [a, `${m.assetName(a)}${least ? `, from about ${usd(least)}` : ''}`]), req.body?.asset, 'Your wallet must send on the same network.')}${field('Amount in US dollars', 'usd', { value: req.body?.usd, attrs: 'inputmode="decimal" maxlength="10"', hint: 'We show you the exact amount of crypto next.' })}<button class="btn">Continue</button></form>`))}`, msg, back);
  account.get(`${url}/deposit`, open, (req, res) => res.send(depositForm(req)));
  account.post(`${url}/deposit`, open, limit('deposit', 12, 60, (r) => r.customer.id), act(depositForm, async ({ customer, body: b }) => `${url}/deposit/${(await m.createDeposit(customer.id, b.asset, b.usd?.trim(), b.id)).id}`));
  const mine = (req) => { const d = m.deposit(req.params.id); return d?.customer_id === req.customer.id ? d : null; };
  const checkout = async (req, msg = '') => {
    const d = mine(req), paying = d.status === 'waiting' && d.address && d.credit === 'none';
    return tabs(req, 'Deposit', h`${REAL}<div class="grid2">${card(depState(d), h`${paying ? h`<p>Send exactly</p><h2>${d.pay_amount} ${m.symbol(d.asset)}</h2><p>on the <b>${m.network(d.asset)}</b> network, to this address:</p><img class="qr" width="200" height="200" alt="QR code of the address" src="${await QRCode.toDataURL(d.address, { width: 200 })}"><p><code>${d.address}</code></p><p class="fine">Your wallet may take its own network fee. Make sure the full amount above arrives.</p>${d.memo && h`<p>You must also enter this memo: <code>${d.memo}</code></p>`}<p class="fine">Coins sent on another network can be lost for good.</p>`
      : d.credit === 'credited' ? h`<p>We added <b>${m.units(d.asset, d.credited_atomic)}</b> to your account.</p>`
        : d.credit === 'review' ? h`<p>The payment did not arrive as expected, so a person is checking it. You do not need to send anything else.</p>`
          : d.status === 'unverified' ? h`<p>The payment provider did not confirm this deposit. Do not send anything for it. Please start a new one.</p>`
            : ['failed', 'refunded', 'expired'].includes(d.status) || d.credit === 'closed' ? h`<p>Nothing was added to your account. You can start a new deposit.</p>` : h`<p>We add it to your account by itself when the network has confirmed it. This can take from a few minutes to an hour.</p>`}
${d.provider_id && d.credit === 'none' && !['failed', 'refunded', 'expired'].includes(d.status) && h`<form method="post" action="${url}/deposit/${d.id}/check"><button class="btn">Check again</button></form>`}`)}
${card('Details', h`<dl><dt>Amount</dt><dd>$${d.price_usd} in ${m.assetName(d.asset)}</dd><dt>Started</dt><dd>${when(d.created)}</dd><dt>Reference</dt><dd><code>${d.id}</code></dd></dl>`)}</div>`, msg, back);
  };
  const owned = (req, _res, next) => (mine(req) ? next() : next('route'));
  account.get(`${url}/deposit/:id`, open, owned, async (req, res) => res.send(await checkout(req)));
  account.post(`${url}/deposit/:id/check`, open, owned, limit('deposit-check', 40, 60, (r) => r.customer.id), act(checkout, async (req) => { await m.refreshDeposit(req.params.id); return `${url}/deposit/${req.params.id}`; }));

  const withdrawForm = (req, msg = '') => {
    const own = m.overview(req.customer.id, 'USD').assets.filter((a) => a.available > 0n);
    return tabs(req, 'Withdraw', h`${REAL}${blocked(req) || (req.customer.kind === 'company' && !companyReady(req.customer.id) ? card('Add an approver first', h`<p>A company needs at least two people for each withdrawal.</p><p><a class="btn" href="/account/company">Company approvals</a></p>`) : !own.length ? card('Nothing to withdraw', h`<p>You have no crypto available to withdraw.</p>`)
      : card('Send crypto to your own wallet', h`${askNote(req.customer)}<form method="post" class="form"><input type="hidden" name="id" value="${randomUUID()}">${select('Coin and network', 'asset', own.map((a) => [a.asset, `${m.assetName(a.asset)}, ${fromAtomic(a.asset, a.available)} available`]), req.body?.asset)}${field('Amount of crypto', 'amount', { value: req.body?.amount, attrs: 'inputmode="decimal" maxlength="50" autocomplete="off"' })}${field('Your wallet address', 'address', { value: req.body?.address, hint: 'It must be an address on the same network. A payment cannot be undone.', attrs: 'maxlength="100" autocomplete="off" spellcheck="false"' })}${codeField}<button class="btn">Ask for this withdrawal</button></form><p class="fine">A person checks and sends every withdrawal. The amount is on hold until then, and you can cancel until it is approved.</p>`))}`, msg, back);
  };
  account.get(`${url}/withdraw`, open, (req, res) => res.send(withdrawForm(req)));
  account.post(`${url}/withdraw`, open, limit('withdraw', 10, 60, (r) => r.customer.id), act(withdrawForm, ({ customer, body: b }) => {
    // Sending the same form twice shows the first request instead of asking for another code.
    if (m.payout(String(b.id))?.customer_id === customer.id) return url;
    if (request(String(b.id))?.company_id === customer.id) return '/account/company';
    const d = { asset: b.asset, amount: b.amount?.trim(), address: b.address?.trim() };
    return m.withCode(customer.id, b.code, () => take(customer, 'withdraw', d, `Send ${d.amount} ${m.symbol(String(d.asset))} to ${d.address}`, b.id, url));
  }));
  account.post(`${url}/withdraw/:id/cancel`, open, limit('withdraw-cancel', 20, 60, (r) => r.customer.id), act(home, (req) => { m.cancelWithdrawal(req.customer.id, req.params.id); return url; }));
}

const HOLD = h`<p class="note warn">Do not send this yet. <a href="/admin/compliance">A compliance reviewer</a> has to look at it first.</p>`;
export function moneyAdmin(admin, show) {
  const url = '/admin/money', perm = need('money');
  const who = (r) => h`<b>${r.name}</b><br><small>${r.email}</small>`;
  const trail = (id) => h`<details><summary>What happened</summary><ul>${m.events(id).map((e) => h`<li>${when(e.created)}: ${e.actor.startsWith('admin:') ? one('SELECT name FROM admins WHERE id=?', Number(e.actor.slice(6)))?.name : e.actor.split(':')[0]}, ${e.action}</li>`)}</ul></details>`;
  const step = (id, action, label, extra = '', cls = '') => h`<form class="form" method="post" action="${url}/withdrawals/${id}/${action}">${extra}<button class="btn small ${cls}">${label}</button></form>`;
  const reject = (id) => h`<details><summary>Reject</summary>${step(id, 'reject', 'Reject and return the money', field('Reason, shown to the customer', 'detail', { attrs: 'maxlength="300"' }), 'plain')}</details>`;
  const screen = (req, msg = '') => {
    const q = m.queues(), bad = checkBooks(), min = m.smallest(), saved = !!setting('nowpayments_ipn'), boss = req.admin.role === 'super', me = req.admin.id, people = approverQueue();
    const list = (rows, one, empty) => (rows.length ? h`<ul class="list">${rows.map((r) => h`<li><div>${one(r)}</div></li>`)}</ul>` : h`<p class="empty">${empty}</p>`);
    const head = (r) => h`<p><strong>${m.units(r.asset, r.atomic_amount)}</strong> on ${m.network(r.asset)}<br>To <code>${r.address}</code></p><p>${who(r)}<br><small>Asked ${when(r.created)}</small></p>`;
    return show(req, 'Deposits and withdrawals', h`<p class="note"><b>This is real money.</b> ${m.depositsOpen() ? 'Deposits are on: anyone who registers can send crypto.' : 'Deposits are off.'}</p>
${bad.length > 0 && h`<div class="note bad" role="alert"><p>The books do not match. Stop paying withdrawals until this is explained.</p><ul>${bad.map((x) => h`<li>${x}</li>`)}</ul></div>`}
${card('1. Withdrawals to approve', list(q.approve, (r) => h`${head(r)}${m.payable(r) ? step(r.id, 'approve', 'Approve') : HOLD}${reject(r.id)}${trail(r.id)}`, 'Nothing is waiting for approval.'))}
${card('2. Withdrawals to pay', h`<p>Send each one from the company wallet, outside this software. Then paste the transaction ID and press Completed.</p>${list(q.pay, (r) => h`${head(r)}${!m.payable(r) ? HOLD : m.twoPerson() && r.approved_by === me ? h`<p class="note">You approved this one, so another team member must mark it completed.</p>` : step(r.id, 'complete', 'Completed', field('Transaction ID', 'detail', { attrs: 'maxlength="128" autocomplete="off" spellcheck="false"' }))}${reject(r.id)}${trail(r.id)}`, 'Nothing is waiting to be paid.')}`)}
${q.review.length > 0 && card('Deposits that need a person', list(q.review, (d) => h`<p><strong>$${d.price_usd} in ${m.assetName(d.asset)}</strong><br>${d.alert || d.reason || 'The provider did not confirm this request. Look for the order number in the NOWPayments dashboard.'}</p><p>Order <code>${d.id}</code>${d.provider_id && h`<br>NOWPayments payment <code>${d.provider_id}</code>`}${d.paid_atomic && h`<br>Arrived: ${m.units(d.asset, d.paid_atomic)}`}</p><p>${who(d)}</p><form method="post" action="${url}/deposits/${d.id}" class="row">${d.alert ? h`<button class="btn small" name="action" value="seen">I have dealt with this</button>` : h`${d.credit === 'review' && d.paid_atomic && d.paid_atomic !== '0' && h`<button class="btn small" name="action" value="credit">Add ${m.units(d.asset, d.paid_atomic)} to the account</button>`}<button class="btn small plain" name="action" value="close">Close without adding money</button>`}</form>${trail(d.id)}`, ''))}
${card('Latest deposits', q.deposits.length ? table(['Customer', 'Amount', 'State', 'Started'], q.deposits.map((d) => [who(d), d.credited_atomic ? m.units(d.asset, d.credited_atomic) : `$${d.price_usd} in ${m.symbol(d.asset)}`, d.credit === 'credited' ? 'Added' : d.credit === 'review' ? 'Needs a person' : d.credit === 'closed' ? 'Closed' : d.status === 'waiting' ? 'Waiting for payment' : DEP[d.status], when(d.created)])) : h`<p class="empty">No deposits yet.</p>`, { more: h`<small>${bad.length ? 'Books do not match' : 'Books match'}</small>` })}
${card('Finished withdrawals', q.finished.length ? table(['Customer', 'Amount', 'Result', 'Transaction or reason'], q.finished.map((r) => [who(r), m.units(r.asset, r.atomic_amount), { sent: 'Completed', rejected: 'Rejected', cancelled: 'Cancelled by customer' }[r.status], r.tx_ref || r.reason || ''])) : h`<p class="empty">None yet.</p>`)}
${people.length > 0 && card('Company approvers', h`<p>Confirm a person only after you have checked that the company gave them this power, for example with a board resolution.</p><ul class="list">${people.map((a) => h`<li><div><b>${a.name}</b> for <b>${a.company}</b><br><small>${a.email}, invited by ${a.company_email}</small></div><form method="post" action="${url}/approvers/${a.company_id}/${a.person_id}" class="row">${a.status === 'accepted' && h`<button class="btn small" name="yes" value="1">Confirm</button>`}<button class="btn small plain" name="yes" value="0">${a.status === 'accepted' ? 'Refuse' : 'Remove'}</button></form></li>`)}</ul>`)}
${boss && card('NOWPayments connection', h`<p>API key: <b>${m.connected() ? 'saved and accepted' : 'not entered'}</b><br>IPN secret: <b>${saved ? 'saved' : 'not entered'}</b>. ${m.ipnReady() ? 'NOWPayments tells us at once when a payment arrives.' : 'Without it, payments are found by checking every two minutes.'}</p><form method="post" action="${url}/connection" class="form">${field('API key', 'key', { type: 'password', optional: true, hint: 'From your NOWPayments dashboard. It is stored encrypted and never shown again.', attrs: 'autocomplete="new-password" maxlength="256" spellcheck="false"' })}${field('IPN secret', 'ipn', { type: 'password', optional: true, hint: 'Shown once by NOWPayments when you create it.', attrs: 'autocomplete="new-password" maxlength="256" spellcheck="false"' })}<button class="btn">Check and save</button></form>${m.connected() && h`<details><summary>Remove the connection</summary><form method="post" action="${url}/disconnect" class="form"><button class="btn small plain">Remove key and switch deposits off</button></form></details>`}`)}
${boss && card('Rules', h`<form method="post" action="${url}/rules" class="form">${select('Deposits', 'on', [[0, 'Off'], [1, 'On, for every customer']], setting('money_on'))}${select('Each withdrawal needs', 'two_person', [[1, 'Two people: one approves, another marks it completed'], [0, 'One person can do both']], setting('money_two_person'))}<button class="btn">Save</button></form>`)}
${m.connected() && card('Smallest deposit for each coin', h`${table(['Coin', 'Smallest amount', 'In US dollars', 'Works for a $1 test'], Object.keys(CODES).map((a) => [m.assetName(a), min.list[a]?.coin || 'Not available', min.list[a]?.usd ? usd(min.list[a].usd) : '', !min.list[a]?.usd ? '' : min.list[a].usd <= 0.95 ? h`<b>Yes</b>` : 'No']))}<p class="fine">From NOWPayments${min.at && `, ${when(min.at)}`}. These change during the day. Leave a little room above the smallest amount.</p>${boss && h`<form method="post" action="${url}/minimums"><button class="btn small plain">Check again now</button></form>`}`)}`, msg);
  };
  const act = (work) => async (req, res) => { try { await work(req); res.redirect(303, `${url}?ok=1`); } catch (e) { if (!e.status) throw e; res.status(e.status).send(screen(req, note('bad', e.message))); } };
  const slow = limit('money-staff', 120, 60, (r) => r.admin.id);
  admin.get('/money', perm, (req, res) => res.send(screen(req)));
  admin.post('/money/withdrawals/:id/:action', perm, slow, act((r) => m.reviewWithdrawal(r.admin.id, r.params.id, r.params.action, r.body.detail)));
  admin.post('/money/deposits/:id', perm, slow, act((r) => m.settleReview(r.admin.id, r.params.id, r.body.action)));
  admin.post('/money/approvers/:company/:person', perm, slow, act((r) => confirmApprover(r.admin.id, Number(r.params.company), Number(r.params.person), r.body.yes === '1')));
  admin.post('/money/connection', need('super'), limit('money-connect', 12, 60, (r) => r.admin.id), act((r) => m.connect(r.admin.id, r.body)));
  admin.post('/money/disconnect', need('super'), slow, act((r) => m.disconnect(r.admin.id)));
  admin.post('/money/minimums', need('super'), limit('money-min', 12, 60, (r) => r.admin.id), act(() => m.refreshMinimums()));
  admin.post('/money/rules', need('super'), slow, act((r) => m.saveRules(r.admin.id, r.body)));
}

/** Signed by the provider, so it is read before anything else touches the body. */
export const moneyHook = express.Router();
moneyHook.post('/nowpayments', express.raw({ type: () => true, limit: '64kb' }), async (req, res) => res.sendStatus(await m.hook(Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), req.get('x-nowpayments-sig'))));
