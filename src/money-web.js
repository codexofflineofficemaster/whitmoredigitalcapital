/** The customer's wallet, the team's deposit and withdrawal queue, and the payment provider's webhook. */
import express from 'express';
import QRCode from 'qrcode';
import { randomUUID } from 'node:crypto';
import { h, when } from './html.js';
import { card } from './panel.js';
import { note, field, area, select } from './views.js';
import { icon } from './art.js';
import { need, limit } from './auth.js';
import { one, run, setting } from './db.js';
import { checkTotp, unseal } from './security.js';
import { PROD } from './env.js';
import { sandboxEnabled, fromAtomic } from './platform-ledger.js';
import * as m from './money.js';

export const cash = (n, cur) => new Intl.NumberFormat('en-US', { style: 'currency', currency: cur, maximumFractionDigits: n > 0 && n < 10 ? 4 : 2, minimumFractionDigits: 2 }).format(n);
const worth = (x, cur) => h`${cash(x.value, cur)}${x.missing && h`<i>plus coins with no price today</i>`}`;
const TEST = h`<p class="note" role="note"><b>Test money.</b> Nothing here is real. Never send real crypto to an address on this page.</p>`;
const table = (heads, rows) => h`<div class="scroll"><table class="wide"><thead><tr>${heads.map((x) => h`<th>${x}</th>`)}</tr></thead><tbody>${rows.map((r) => h`<tr>${r.map((c, i) => (i ? h`<td data-name="${heads[i]}">${c}</td>` : h`<td>${c}</td>`))}</tr>`)}</tbody></table></div>`;
const DEP = { creating: 'Starting', unverified: 'Could not be started', waiting: 'Waiting for your payment', confirming: 'Payment seen, being confirmed', confirmed: 'Confirmed, being finished', sending: 'Confirmed, being finished', partially_paid: 'Less arrived than expected', finished: 'Finished', failed: 'Failed', refunded: 'Refunded', expired: 'Expired' };
const depState = (d) => (d.credit === 'credited' ? 'Added to your account' : d.credit === 'review' ? 'Being checked by our team' : d.credit === 'closed' ? 'Closed, nothing was added' : DEP[d.status]);
const outState = (r) => ({ held: 'Waiting for approval', approved: 'Approved, being sent', settled: 'Sent', rejected: r.outcome === 'cancelled' ? 'Cancelled by you' : 'Not approved' })[r.status];
const signedUnits = (x) => `${x.delta.startsWith('-') ? '' : '+'}${m.units(x.asset, x.delta)}`;

/** The dark balance card, shared by the overview and the wallet. */
export function balanceCard(c) {
  const o = m.overview(c.id, c.currency);
  return card('', h`<small>Total balance, test money</small><p class="sum">${worth(o.total, o.currency)}</p>
<dl class="split3"><div><dt>Available</dt><dd>${worth(o.available, o.currency)}</dd></div><div><dt>Invested</dt><dd>${worth(o.invested, o.currency)}</dd></div><div><dt>Loans to repay</dt><dd>${worth(o.owed, o.currency)}</dd></div></dl>
${o.assets.length > 0 && h`<p>${o.assets.map((a, i) => h`${i > 0 && ' · '}<strong>${m.units(a.asset, (BigInt(a.available) + BigInt(a.held)).toString())}</strong> <small>${m.network(a.asset)}</small>`)}</p>`}
<div class="row"><a class="btn" href="/account/wallet/deposit">${icon('down')}Deposit</a><a class="btn" href="/account/invest">${icon('plans')}Invest</a><a class="btn" href="/account/loans">${icon('loan')}Borrow</a><a class="btn" href="/account/wallet/withdraw">${icon('up')}Withdraw</a></div>
<p class="fine">${o.currency !== c.currency && `Shown in US dollars, because there is no ${c.currency} rate today. `}The total includes crypto on hold for withdrawals, investments and loans.</p>`, { cls: 'dark balance' });
}

export function moneyCustomer(account, tabs) {
  const url = '/account/wallet';
  // Anyone else carries on to the ordinary page, which shows that the service is not open.
  const open = (req, _res, next) => (m.moneyOpen(req.customer) ? next() : next('route'));
  const act = (screen, work) => async (req, res) => {
    try { res.redirect(303, await work(req)); } catch (e) { if (!e.status) throw e; res.status(e.status).send(await screen(req, note('bad', e.message))); }
  };
  const blocked = (req) => (req.customer.kind !== 'person' ? card('Company account', h`<p>Company accounts need two approvers for every payment. <a href="/account/sandbox/company">Open the company area</a></p>`)
    : !m.accountReady(req.customer.id) && card('Finish your account first', h`<p>Confirm your email, turn on two-step login and complete the identity check. Then you can deposit and withdraw.</p><p><a class="btn" href="/account/verification">Identity check</a> <a class="btn plain" href="/account/settings">Settings</a></p>`));
  const back = h`<a class="btn plain" href="${url}">Back to wallet</a>`;

  const home = (req, msg = '') => {
    const c = req.customer, o = m.overview(c.id, c.currency), ins = m.deposits(c.id), outs = m.payouts(c.id), log = m.activity(c.id, 30);
    return tabs(req, 'Wallet', h`${TEST}${balanceCard(c)}
<div class="grid2"><div>${card('Your crypto', o.assets.length ? table(['Coin', 'Available', 'On hold', 'Value'], o.assets.map((a) => [h`<b>${m.symbol(a.asset)}</b> <small>${m.network(a.asset)}</small>`, fromAtomic(a.asset, a.available), fromAtomic(a.asset, a.held), a.value === null ? 'No price today' : cash(a.value, o.currency)])) : h`<div class="empty-box">${icon('wallet')}<b>Your wallet is empty</b><p>A deposit appears here as soon as it is confirmed.</p></div>`)}
${card('History', log.length ? h`<ul class="list">${log.map((x) => h`<li><div><b>${x.name}</b><br><small>${when(x.created)}</small></div><span>${signedUnits(x)}</span></li>`)}</ul>` : h`<div class="empty-box">${icon('list')}<b>Nothing yet</b><p>Every movement of your money is listed here.</p></div>`, { more: log.length > 0 && h`<a href="${url}/history.csv">Download</a>` })}</div>
<div>${card('Withdrawals', outs.length ? h`<ul class="list">${outs.map((r) => h`<li><div><b>${m.units(r.asset, r.atomic_amount)}</b><br><small>${when(r.created)}<br>To ${r.address}${r.tx_ref && h`<br>Transaction ${r.tx_ref}`}${r.reason && h`<br>Reason: ${r.reason}`}</small></div><span>${outState(r)}${r.status === 'held' && h`<form method="post" action="${url}/withdraw/${r.id}/cancel"><button class="linkish">Cancel</button></form>`}</span></li>`)}</ul>` : h`<p>No withdrawals yet.</p>`)}
${card('Deposits', ins.length ? h`<ul class="list">${ins.map((d) => h`<li><div><a href="${url}/deposit/${d.id}">${d.credited_atomic ? m.units(d.asset, d.credited_atomic) : `$${d.price_usd} in ${m.symbol(d.asset)}`}</a><br><small>${when(d.created)}</small></div><span>${depState(d)}</span></li>`)}</ul>` : h`<p>No deposits yet.</p>`)}
${card('Stay safe', h`<p>We never ask for a recovery phrase or a private key. <a href="/avoid-scams">How to tell if it is us</a></p>`)}</div></div>`, msg);
  };
  account.get(url, open, (req, res) => res.send(home(req)));
  account.get(`${url}/history.csv`, open, limit('history', 20, 60, (r) => r.customer.id), (req, res) => {
    const rows = m.activity(req.customer.id, 1e5).map((x) => [x.created, x.name, m.symbol(x.asset), m.network(x.asset), fromAtomic(x.asset, x.delta), x.reference]);
    res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="whitmore-test-money-history.csv"' }).send([['Date (UTC)', 'What', 'Coin', 'Network', 'Amount', 'Reference'], ...rows].map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n'));
  });

  const depositForm = (req, msg = '') => tabs(req, 'Deposit', h`${TEST}${blocked(req) || (!m.depositsOpen() ? card('Deposits are not switched on yet', h`<p>Our team has not connected the payment provider yet. Please come back later.</p>`)
    : card('Add crypto to your account', h`<form method="post" class="form"><input type="hidden" name="id" value="${randomUUID()}">${select('Coin and network', 'asset', Object.keys(m.DEPOSIT_ASSETS).map((a) => [a, m.assetName(a)]), req.body?.asset, 'Your wallet must send on the same network.')}${field('Amount in US dollars', 'usd', { value: req.body?.usd, attrs: 'inputmode="decimal" maxlength="10"', hint: 'We show you the exact amount of crypto next.' })}${select('What should happen in this test', 'test', Object.entries(m.CASES), req.body?.test)}<button class="btn">Continue</button></form>`))}`, msg, back);
  account.get(`${url}/deposit`, open, (req, res) => res.send(depositForm(req)));
  account.post(`${url}/deposit`, open, limit('deposit', 12, 60, (r) => r.customer.id), act(depositForm, async ({ customer, body: b }) => `${url}/deposit/${(await m.createDeposit(customer.id, b.asset, b.usd?.trim(), b.id, b.test)).id}`));
  const mine = (req) => { const d = m.deposit(req.params.id); return d?.customer_id === req.customer.id ? d : null; };
  const checkout = async (req, msg = '') => {
    const d = mine(req), paying = d.status === 'waiting' && d.address && d.credit === 'none';
    return tabs(req, 'Deposit', h`${TEST}<div class="grid2">${card(depState(d), h`${paying ? h`<p>Send exactly</p><h2>${d.pay_amount} ${m.symbol(d.asset)}</h2><p>on the <b>${m.network(d.asset)}</b> network, to this address:</p><img class="qr" width="200" height="200" alt="QR code of the test address" src="${await QRCode.toDataURL(d.address, { width: 200 })}"><p><code>${d.address}</code></p>${d.memo && h`<p>You must also enter this memo: <code>${d.memo}</code></p>`}<p class="fine">Coins sent on another network can be lost for good.</p>`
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
    const own = m.overview(req.customer.id, 'USD').assets.filter((a) => a.available !== '0' && m.PAYOUT_ASSETS.includes(a.asset));
    return tabs(req, 'Withdraw', h`${TEST}${blocked(req) || (!own.length ? card('Nothing to withdraw', h`<p>You have no crypto available to withdraw.</p>`)
      : card('Send crypto to your own wallet', h`<form method="post" class="form"><input type="hidden" name="id" value="${randomUUID()}">${select('Coin and network', 'asset', own.map((a) => [a.asset, `${m.assetName(a.asset)}, ${fromAtomic(a.asset, a.available)} available`]), req.body?.asset)}${field('Amount of crypto', 'amount', { value: req.body?.amount, attrs: 'inputmode="decimal" maxlength="50" autocomplete="off"' })}${field('Your wallet address', 'address', { value: req.body?.address, hint: 'It must be an address on the same network. A payment cannot be undone.', attrs: 'maxlength="100" autocomplete="off" spellcheck="false"' })}${field('Six-digit code from your authenticator app', 'code', { attrs: 'inputmode="numeric" autocomplete="one-time-code" maxlength="7"' })}<button class="btn">Ask for this withdrawal</button></form><p class="fine">A person checks and sends every withdrawal. The amount is on hold until then, and you can cancel until it is approved.</p>`))}`, msg, back);
  };
  account.get(`${url}/withdraw`, open, (req, res) => res.send(withdrawForm(req)));
  account.post(`${url}/withdraw`, open, limit('withdraw', 10, 60, (r) => r.customer.id), act(withdrawForm, ({ customer, body: b }) => {
    const c = one('SELECT totp,totp_step FROM customers WHERE id=?', customer.id);
    if (!c.totp) throw Object.assign(new Error('Turn on two-step login first.'), { status: 400 });
    // Sending the same form twice shows the first request instead of asking for another code.
    if (m.payout(b.id)?.customer_id === customer.id) return url;
    const step = checkTotp(unseal(c.totp), b.code, c.totp_step);
    if (!step) throw Object.assign(new Error('That code is not right or has been used. Wait for the next one.'), { status: 400 });
    m.requestWithdrawal(customer.id, b.asset, b.amount, b.address, b.id);
    run('UPDATE customers SET totp_step=? WHERE id=?', step, customer.id);
    return url;
  }));
  account.post(`${url}/withdraw/:id/cancel`, open, limit('withdraw-cancel', 20, 60, (r) => r.customer.id), act(home, (req) => { m.cancelWithdrawal(req.customer.id, req.params.id); return url; }));
}

export function moneyAdmin(admin, show) {
  const url = '/admin/money', perm = need('sandbox_money');
  const open = (_req, res, next) => (sandboxEnabled() ? next() : res.sendStatus(404));
  const who = (r) => h`<b>${r.name}</b><br><small>${r.email}</small>`;
  const trail = (id) => h`<details><summary>What happened</summary><ul>${m.events(id).map((e) => h`<li>${when(e.created)}: ${e.actor.startsWith('admin:') ? one('SELECT name FROM admins WHERE id=?', Number(e.actor.slice(6)))?.name : e.actor.split(':')[0]}, ${e.action}</li>`)}</ul></details>`;
  const step = (id, action, label, extra = '', cls = '') => h`<form class="form" method="post" action="${url}/withdrawals/${id}/${action}">${extra}<button class="btn small ${cls}">${label}</button></form>`;
  const reject = (id) => h`<details><summary>Reject</summary>${step(id, 'reject', 'Reject and return the money', field('Reason, shown to the customer', 'detail', { attrs: 'maxlength="300"' }), 'plain')}</details>`;
  const screen = (req, msg = '') => {
    const q = m.queues(), boss = req.admin.role === 'super', me = req.admin.id;
    const list = (rows, one, empty) => (rows.length ? h`<ul class="list">${rows.map((r) => h`<li><div>${one(r)}</div></li>`)}</ul>` : h`<p class="empty">${empty}</p>`);
    const head = (r) => h`<p><strong>${m.units(r.asset, r.atomic_amount)}</strong> on ${m.network(r.asset)}<br>To <code>${r.address}</code></p><p>${who(r)}<br><small>Asked ${when(r.created)}</small></p>`;
    return show(req, 'Deposits and withdrawals', h`${TEST}
${card('1. Withdrawals to approve', list(q.approve, (r) => h`${head(r)}${step(r.id, 'approve', 'Approve')}${reject(r.id)}${trail(r.id)}`, 'Nothing is waiting for approval.'))}
${card('2. Withdrawals to pay', h`<p>Send each one from the company wallet, outside this software. Then paste the transaction ID and press Completed.</p>${list(q.pay, (r) => h`${head(r)}${m.twoPerson() && r.first_reviewer === me ? h`<p class="note">You approved this one, so another team member must mark it completed.</p>` : step(r.id, 'complete', 'Completed', field('Transaction ID', 'detail', { attrs: 'maxlength="128" autocomplete="off" spellcheck="false"' }))}${reject(r.id)}${trail(r.id)}`, 'Nothing is waiting to be paid.')}`)}
${q.review.length > 0 && card('Deposits that need a person', list(q.review, (d) => h`<p><strong>$${d.price_usd} in ${m.assetName(d.asset)}</strong><br>${d.alert || d.reason || 'The provider did not confirm this request. Look for the order number in the NOWPayments dashboard.'}</p><p>Order <code>${d.id}</code>${d.provider_id && h`<br>NOWPayments payment <code>${d.provider_id}</code>`}${d.paid_atomic && h`<br>Arrived: ${m.units(d.asset, d.paid_atomic)}`}</p><p>${who(d)}</p><form method="post" action="${url}/deposits/${d.id}" class="row">${d.alert ? h`<button class="btn small" name="action" value="seen">I have dealt with this</button>` : h`${d.credit === 'review' && d.paid_atomic && d.paid_atomic !== '0' && h`<button class="btn small" name="action" value="credit">Add ${m.units(d.asset, d.paid_atomic)} to the account</button>`}<button class="btn small plain" name="action" value="close">Close without adding money</button>`}</form>${trail(d.id)}`, ''))}
${card('Latest deposits', q.deposits.length ? table(['Customer', 'Amount', 'State', 'Started'], q.deposits.map((d) => [who(d), d.credited_atomic ? m.units(d.asset, d.credited_atomic) : `$${d.price_usd} in ${m.symbol(d.asset)}`, d.credit === 'credited' ? 'Added' : d.credit === 'review' ? 'Needs a person' : d.credit === 'closed' ? 'Closed' : d.status === 'waiting' ? 'Waiting for payment' : DEP[d.status], when(d.created)])) : h`<p class="empty">No deposits yet.</p>`, { more: h`<a href="/admin/sandbox/reconciliation">Check the books</a>` })}
${card('Finished withdrawals', q.finished.length ? table(['Customer', 'Amount', 'Result', 'Transaction or reason'], q.finished.map((r) => [who(r), m.units(r.asset, r.atomic_amount), { paid: 'Completed', rejected: 'Rejected', cancelled: 'Cancelled by customer' }[r.outcome], r.tx_ref || r.reason || ''])) : h`<p class="empty">None yet.</p>`)}
${boss && card('Rules and connection', h`<p>NOWPayments sandbox: <b>${m.depositsOpen() ? 'connected' : 'not connected'}</b>. <a href="/admin/sandbox/nowpayments">Enter the API key</a><br>Instant messages from NOWPayments: <b>${m.ipnReady() ? 'on' : 'off'}</b>. ${!m.ipnReady() && 'Deposits are still found by checking every two minutes.'}</p><form method="post" action="${url}/rules" class="form">${select('Each withdrawal needs', 'two_person', [[1, 'Two people: one approves, another marks it completed'], [0, 'One person can do both']], setting('money_two_person'))}${area('Test accounts, one email on each line', 'testers', setting('money_testers'), { rows: 4, optional: true, hint: PROD ? 'Only these customers see test money on this website. Everyone else sees that it is not open.' : 'Used on the live website. Here, every account can use test money.' })}${field('NOWPayments sandbox IPN secret', 'ipn', { type: 'password', optional: true, hint: setting('nowpayments_sandbox_ipn') ? 'Saved. Leave empty to keep it.' : `From your NOWPayments sandbox store settings. Our address is ${m.ipnUrl}`, attrs: 'autocomplete="new-password" maxlength="256"' })}<button class="btn">Save</button></form>`)}`, msg);
  };
  const act = (work) => (req, res) => { try { work(req); res.redirect(303, `${url}?ok=1`); } catch (e) { if (!e.status) throw e; res.status(e.status).send(screen(req, note('bad', e.message))); } };
  const slow = limit('money-staff', 120, 60, (r) => r.admin.id);
  admin.get('/money', open, perm, (req, res) => res.send(screen(req)));
  admin.post('/money/withdrawals/:id/:action', open, perm, slow, act((r) => m.reviewWithdrawal(r.admin.id, r.params.id, r.params.action, r.body.detail)));
  admin.post('/money/deposits/:id', open, perm, slow, act((r) => m.settleReview(r.admin.id, r.params.id, r.body.action)));
  admin.post('/money/rules', open, need('super'), slow, act((r) => m.saveRules(r.admin.id, r.body)));
}

/** Signed by the provider, so it is read before anything else touches the body. */
export const moneyHook = express.Router();
moneyHook.post('/nowpayments', express.raw({ type: () => true, limit: '64kb' }), async (req, res) => res.sendStatus(await m.hook(Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), req.get('x-nowpayments-sig'))));
