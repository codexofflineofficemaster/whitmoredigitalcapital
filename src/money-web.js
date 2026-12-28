/** The customer's wallet, the team's deposit and withdrawal queue, and the payment provider's webhook. */
import express from 'express';
import QRCode from 'qrcode';
import { randomUUID } from 'node:crypto';
import { h, when } from './html.js';
import { card } from './panel.js';
import { note, field, select, asset as file } from './views.js';
import { icon } from './art.js';
import { need, limit } from './auth.js';
import { one, setting } from './db.js';
import { ASSETS, isCash, fromAtomic, balance, checkBooks } from './ledger.js';
import { seal, unseal } from './security.js';
import { readBank, bankLabel, bankOf, hasReceipt, MAX_RECEIPT } from './bank.js';
import { validAddress } from './addresses.js';
import { countryName } from './defaults.js';
import { sendFile } from './files.js';
import { CODES } from './nowpayments.js';
import { withdrawalHold } from './fraud.js';
import * as m from './money.js';
import { cleared } from './compliance.js';
import { STEPS, step as take, request, approverQueue, confirmApprover, companyReady } from './company.js';
import { codeField, askNote } from './company-web.js';
import { investOpen } from './invest.js';
import * as x from './convert.js';

STEPS.convert = (company, d, id) => x.convertLater(company, d, id);
/** A company request waits in the database, so its bank details are kept encrypted there. */
STEPS.withdraw = (company, d, id) => m.requestWithdrawal(company, d.asset, d.amount, d.address, id, { shown: d.shown, bank: d.bank && JSON.parse(unseal(d.bank)) });

export const cash = (n, cur) => new Intl.NumberFormat('en-US', { style: 'currency', currency: cur, maximumFractionDigits: n > 0 && n < 0.1 ? 4 : 2, minimumFractionDigits: 2 }).format(n);
const usd = (n) => cash(Math.ceil(n * 100) / 100, 'USD').replace(/(\.\d\d)\d+$/, '$1');
const worth = (x, cur) => h`${cash(x.value, cur)}${x.missing && h`<i>plus coins with no price today</i>`}`;
const REAL = h`<p class="note" role="note"><b>This is real crypto.</b> Check the coin and the network every time. A payment cannot be undone.</p>`;
const table = (heads, rows) => h`<div class="scroll"><table class="wide"><thead><tr>${heads.map((x) => h`<th>${x}</th>`)}</tr></thead><tbody>${rows.map((r) => h`<tr>${r.map((c, i) => (i ? h`<td data-name="${heads[i]}">${c}</td>` : h`<td>${c}</td>`))}</tr>`)}</tbody></table></div>`;
const DEP = { creating: 'Starting', unverified: 'Could not be started', waiting: 'Waiting for your payment', confirming: 'Payment seen, being confirmed', confirmed: 'Confirmed, being finished', sending: 'Confirmed, being finished', partially_paid: 'Less arrived than expected', finished: 'Finished', failed: 'Failed', refunded: 'Refunded', expired: 'Expired' };
/** The same in the words of the team. */
export const DEPOSIT_STATE = (d) => (d.credit === 'credited' ? 'Added' : d.credit === 'review' ? 'Needs a person' : d.credit === 'closed' ? 'Closed' : d.status === 'waiting' ? 'Waiting for payment' : DEP[d.status]);
const depState = (d) => (d.credit === 'credited' ? 'Added to your account' : d.credit === 'review' ? 'Being checked by our team' : d.credit === 'closed' ? 'Closed, nothing was added' : DEP[d.status]);
const outState = (r) => ({ held: 'Waiting for approval', approved: 'Approved, being sent', sent: 'Sent', rejected: 'Not approved', cancelled: 'Cancelled by you' })[r.status];
const signedUnits = (x) => `${x.delta.startsWith('-') ? '' : '+'}${m.units(x.asset, x.delta)}`;

/** The dark balance card, shared by the overview and the wallet. */
export function balanceCard(c) {
  const o = m.overview(c.id, c.currency);
  return card('', h`<small>Total balance</small><p class="sum">${worth(o.total, o.currency)}</p>
<dl class="split3"><div><dt>Available</dt><dd>${worth(o.available, o.currency)}</dd></div><div><dt>Invested</dt><dd>${worth(o.invested, o.currency)}</dd></div><div><dt>${o.pledged.value > 0 ? 'Pledged for loans' : 'On hold for withdrawals'}</dt><dd>${worth(o.pledged.value > 0 ? o.pledged : o.held, o.currency)}</dd></div></dl>
${o.assets.length > 0 && h`<p>${o.assets.map((a, i) => h`${i > 0 && ' · '}<strong>${m.units(a.asset, a.all)}</strong> <small>${m.network(a.asset)}</small>`)}</p>`}
<div class="row"><a class="btn" href="/account/wallet/deposit">${icon('down')}Deposit</a>${x.convertOn() && h`<a class="btn" href="/account/wallet/convert">${icon('scale')}Convert</a>`}${investOpen() && h`<a class="btn" href="/account/invest">${icon('plans')}Invest</a>`}<a class="btn" href="/account/wallet/withdraw">${icon('up')}Withdraw</a></div>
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
<div class="grid2"><div>${card('Your money', o.assets.length ? table(['Currency', 'Available', 'In use', 'Value'], o.assets.map((a) => [h`<b>${m.symbol(a.asset)}</b> <small>${m.network(a.asset)}</small>`, fromAtomic(a.asset, a.available), a.all === a.available ? '0' : h`${[['held', 'on hold'], ['invested', 'invested'], ['pledged', 'pledged']].filter(([k]) => a[k] > 0n).map(([k, t]) => h`<span class="use">${fromAtomic(a.asset, a[k])} <small>${t}</small></span>`)}`, a.value === null ? 'No price today' : cash(a.value, o.currency)])) : h`<div class="empty-box">${icon('wallet')}<b>Your wallet is empty</b><p>A deposit appears here as soon as it is confirmed.</p></div>`)}
${card('History', log.length ? h`<ul class="list">${log.map((x) => h`<li><div><b>${x.name}</b><br><small>${when(x.created)}</small></div><span>${signedUnits(x)}</span></li>`)}</ul>` : h`<div class="empty-box">${icon('list')}<b>Nothing yet</b><p>Every movement of your money is listed here.</p></div>`, { more: log.length > 0 && h`<a href="${url}/history.csv">Download</a>` })}</div>
<div>${card('Withdrawals', outs.length ? h`<ul class="list">${outs.map((r) => h`<li><div><b>${m.units(r.asset, m.getsOf(r))}</b><br><small>${when(r.created)}<br>To ${r.address}${r.fee !== '0' && h`<br>Fee ${m.units(r.asset, r.fee)}`}${r.tx_ref && h`<br>${m.isBank(r) ? 'Reference' : 'Transaction'} ${r.tx_ref}`}${r.status === 'sent' && m.isBank(r) && h`<br><a href="${url}/withdraw/${r.id}/receipt">Transfer receipt</a>`}${r.reason && h`<br>Reason: ${r.reason}`}</small></div><span>${outState(r)}${r.status === 'held' && h`<form method="post" action="${url}/withdraw/${r.id}/cancel"><button class="linkish">Cancel</button></form>`}</span></li>`)}</ul>` : h`<p>No withdrawals yet.</p>`)}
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
  const depositForm = (req, msg = '') => tabs(req, 'Deposit', h`${REAL}${blocked(req) || unchecked(req) || (!m.mayDeposit(req.customer.id) ? card('Deposits are not open in your country', h`<p>You cannot add crypto right now. You can still withdraw.</p>`) : !m.depositsOpen() ? card('Deposits are switched off', h`<p>You cannot add crypto right now. You can still withdraw.</p>`)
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

  // ---- Converting
  const choices = () => [...Object.keys(ASSETS).filter(isCash), ...Object.keys(CODES).sort()].map((a) => [a, m.assetName(a)]);
  const convertForm = (req, msg = '') => {
    const own = m.overview(req.customer.id, 'USD').assets.filter((a) => a.available > 0n), b = { ...req.query, ...req.body };
    return tabs(req, 'Convert', h`${blocked(req) || (!x.convertOn() ? card('Converting is switched off', h`<p>You can still deposit, withdraw and invest.</p>`) : !own.length ? card('Nothing to convert', h`<p>Deposit first. Then you can change your balance into any currency on the list.</p>`)
      : h`<div class="grid2">${card('Change one currency into another', h`${askNote(req.customer)}<form method="post" class="form">${select('From', 'from', own.map((a) => [a.asset, `${m.assetName(a.asset)}, ${fromAtomic(a.asset, a.available)} available`]), b.from)}${field('Amount', 'amount', { value: b.amount, hint: 'Write "all" to convert everything.', attrs: 'maxlength="50" autocomplete="off"' })}${select('To', 'to', choices(), b.to || `${req.customer.currency}:cash`)}<button class="btn">Show me the rate</button></form>`)}
${card('Good to know', h`<ul><li>You see the exact amount before you confirm.</li><li>Rates come from the market, and from the European Central Bank for currencies such as USD and EUR.${x.convertFee() > 0 && ` Our fee of ${x.convertFee()}% is already in the rate.`}</li><li>A USD or EUR balance is an amount that Whitmore owes you. It is not a bank account and is not insured.</li><li>You can withdraw coins to your own wallet, and currencies such as USD and EUR to your bank.</li><li>In many countries, converting crypto counts as selling it for tax.</li></ul>`)}</div>`)}`, msg, back);
  };
  const confirm = (req, q, msg = '') => tabs(req, 'Convert', card('Check the rate', h`<p>You give</p><h2>${m.units(q.from, q.amount)}</h2><p>You receive</p><h2>${m.units(q.to, q.gets)}</h2><dl><dt>Rate</dt><dd>1 ${m.symbol(q.from)} = ${new Intl.NumberFormat('en-US', { maximumSignificantDigits: 8 }).format(x.rateOf(q))} ${m.symbol(q.to)}</dd><dt>Fee</dt><dd>${q.fee > 0 ? `${q.fee}%, already in the rate` : 'None'}</dd></dl>${askNote(req.customer)}<form method="post" action="${url}/convert/confirm" class="form"><input type="hidden" name="id" value="${randomUUID()}">${['from', 'to', 'amount', 'gets', 'at', 'sig'].map((k) => h`<input type="hidden" name="${k}" value="${q[k]}">`)}<div class="row"><button class="btn">Convert now</button><a class="btn plain" href="${url}/convert">Cancel</a></div></form><p class="fine">${req.customer.kind === 'company' ? 'The rate counts from the moment your last approver agrees. If it is more than 2% worse than this, nothing is converted.' : `This rate is good for ${x.QUOTE_SECONDS} seconds. A conversion cannot be undone.`}</p>`), msg, back);
  const often = limit('convert', 60, 60, (r) => r.customer.id);
  account.get(`${url}/convert`, open, (req, res) => res.send(convertForm(req)));
  account.post(`${url}/convert`, open, often, (req, res) => { try { res.send(confirm(req, x.quote(req.customer.id, req.body))); } catch (e) { if (!e.status) throw e; res.status(e.status).send(convertForm(req, note('bad', e.message))); } });
  account.post(`${url}/convert/confirm`, open, often, (req, res) => {
    const c = req.customer, b = req.body;
    try {
      if (c.kind !== 'company') { x.accept(c.id, b, b.id); return res.redirect(303, url); }
      const q = x.checked(c.id, b);
      return res.redirect(303, take(c, 'convert', { from: q.from, to: q.to, amount: q.amount, least: String(BigInt(q.gets) * 98n / 100n) }, `Convert ${m.units(q.from, q.amount)} to about ${m.units(q.to, q.gets)}`, b.id, url));
    } catch (e) {
      if (!e.status) throw e;
      // A changed rate shows the new offer straight away.
      try { if (e.status === 409) return res.status(409).send(confirm(req, x.quote(c.id, { from: b.from, to: b.to, amount: fromAtomic(b.from, b.amount) }), note('bad', e.message))); } catch (again) { if (!again.status) throw again; }
      return res.status(e.status).send(convertForm(Object.assign(req, { body: {} }), note('bad', e.message)));
    }
  });

  // ---- Withdrawing: a form, then a page with the fee, then the code
  const own = (req, bank) => m.overview(req.customer.id, 'USD').assets.filter((a) => a.available > 0n && isCash(a.asset) === bank), LOCAL = 'Such as a routing number, sort code, IFSC or branch code.';
  const usd2 = (n) => `$${Number(n).toFixed(2)}`;
  const feeText = (k) => { const p = Number(setting(`${k}_fee`)), f = Number(setting(`${k}_fee_usd`)), list = [p && `${p}%`, f && usd2(f), k === 'crypto' && 'the cost of the network'].filter(Boolean); return list.length ? `The fee is ${list.join(' plus ')}.${k === 'crypto' && f ? ' On small amounts it is less.' : ''}` : 'There is no fee.'; };
  const feeParts = (asset, n) => { const { part, fixed, net } = m.feeParts(asset, n), bank = isCash(asset); return [part && `${part}% ${bank ? 'for changing crypto to bank money' : 'fee'}`, fixed && `${usd2(fixed)} ${bank ? 'for the transfer' : 'for sending'}`, net && `${usd2(net)} for the network`].filter(Boolean).join(', plus '); };
  const stop = (req) => blocked(req) || (req.customer.kind === 'company' && !companyReady(req.customer.id) && card('Add an approver first', h`<p>A company needs at least two people for each withdrawal.</p><p><a class="btn" href="/account/company">Company approvals</a></p>`));
  const convertFirst = (t) => x.convertOn() && h`<p class="fine">${t} <a href="${url}/convert">Convert first</a>, then withdraw.</p>`;
  const withdrawForm = (req, msg = '') => {
    const coins = own(req, false), cashes = own(req, true), b = req.body || {}, bankOpen = setting('bank_on') === '1', isBankForm = isCash(String(b.asset || ''));
    return tabs(req, 'Withdraw', h`${REAL}${stop(req) || h`<div class="grid2">
${card('To your own crypto wallet', coins.length ? h`${askNote(req.customer)}<form method="post" class="form">${select('Coin and network', 'asset', coins.map((a) => [a.asset, `${m.assetName(a.asset)}, ${fromAtomic(a.asset, a.available)} available`]), b.asset)}${field('Amount of crypto', 'amount', { value: isBankForm ? '' : b.amount, attrs: 'inputmode="decimal" maxlength="50" autocomplete="off"' })}${field('Your wallet address', 'address', { value: isBankForm ? '' : b.address, hint: 'It must be an address on the same network. A payment cannot be undone.', attrs: 'maxlength="130" autocomplete="off" spellcheck="false"' })}<button class="btn">Continue</button></form><p class="fine">${feeText('crypto')} You see the exact amount next.</p>${convertFirst('Would you like a different coin?')}` : h`<p>You have no crypto available to withdraw.</p>${convertFirst('Do you have a balance such as USD or EUR?')}`)}
${card('To your bank account', !bankOpen ? h`<p>Bank withdrawals are switched off at the moment.</p>` : cashes.length ? h`${askNote(req.customer)}<form method="post" class="form">${select('From your balance', 'asset', cashes.map((a) => [a.asset, `${m.symbol(a.asset)}, ${fromAtomic(a.asset, a.available)} available`]), b.asset)}${field('Amount', 'amount', { value: isBankForm ? b.amount : '', attrs: 'inputmode="decimal" maxlength="20" autocomplete="off"' })}${field('Account holder', 'holder', { value: b.holder ?? (req.customer.company || req.customer.name), hint: 'It must be an account in your own name.', attrs: 'maxlength="120"' })}${field('Your address', 'home', { value: b.home, attrs: 'maxlength="200" autocomplete="street-address"' })}${field('Bank', 'bank', { value: b.bank, attrs: 'maxlength="120"' })}${field('Country of the bank', 'country', { value: b.country ?? countryName(req.customer.country), attrs: 'maxlength="60"' })}${field('IBAN or account number', 'account', { value: b.account, attrs: 'maxlength="42" autocomplete="off" spellcheck="false"' })}${field('SWIFT or BIC code', 'swift', { value: b.swift, optional: true, attrs: 'maxlength="14" autocomplete="off" spellcheck="false"' })}${field('Local bank code', 'local', { value: b.local, optional: true, hint: LOCAL, attrs: 'maxlength="30" autocomplete="off"' })}${field('Note for the transfer', 'note', { value: b.note, optional: true, attrs: 'maxlength="140"' })}<button class="btn">Continue</button></form><p class="fine">${feeText('bank')} Your own bank may charge a fee too.</p>${convertFirst('Would you like another currency?')}` : h`<p>To withdraw to a bank, first change your crypto into a currency such as USD or EUR.</p>${x.convertOn() && h`<p><a class="btn" href="${url}/convert">Convert</a></p>`}`)}</div><p class="fine">A person checks and sends every withdrawal. The amount is on hold until then, and you can cancel until it is approved.</p>`}`, msg, back);
  };
  const bankOfForm = (b) => ({ holder: b.holder, address: b.home, bank: b.bank, country: b.country, account: b.account, swift: b.swift, code: b.local, note: b.note });
  const KEEP = ['asset', 'amount', 'address', 'holder', 'home', 'bank', 'country', 'account', 'swift', 'local', 'note'];
  const review = (req, msg = '') => {
    const b = req.body, p = m.previewWithdrawal(b.asset, b.amount), bank = isCash(b.asset) ? readBank(bankOfForm(b)) : null;
    if (!bank && !validAddress(b.asset.split(':')[1], String(b.address || '').trim())) throw Object.assign(new Error(`That is not a valid ${m.network(b.asset)} address. Copy it again from your wallet.`), { status: 400 });
    if (balance(req.customer.id, b.asset) < p.n) throw Object.assign(new Error(`You do not have ${m.units(b.asset, p.n)} available.`), { status: 400 });
    return tabs(req, 'Withdraw', card('Check and confirm', h`<p>You receive</p><h2>${m.units(b.asset, p.gets)}</h2><dl><dt>Taken from your balance</dt><dd>${m.units(b.asset, p.n)}</dd><dt>Fee</dt><dd>${p.fee > 0n ? h`${m.units(b.asset, p.fee)}<br><small>${feeParts(b.asset, p.n)}</small>` : 'None'}</dd>${bank ? h`<dt>Account holder</dt><dd>${bank.holder}</dd><dt>Bank</dt><dd>${bank.bank}, ${bank.country}</dd><dt>IBAN or account number</dt><dd><code>${bank.account}</code></dd>${bank.swift && h`<dt>SWIFT or BIC</dt><dd>${bank.swift}</dd>`}${bank.code && h`<dt>Local bank code</dt><dd>${bank.code}</dd>`}` : h`<dt>Network</dt><dd>${m.network(b.asset)}</dd><dt>To</dt><dd><code>${b.address.trim()}</code></dd>`}</dl>${askNote(req.customer)}<form method="post" class="form"><input type="hidden" name="id" value="${/^[0-9a-f-]{36}$/i.test(b.id || '') ? b.id : randomUUID()}"><input type="hidden" name="shown" value="${p.fee}">${KEEP.filter((k) => b[k]).map((k) => h`<input type="hidden" name="${k}" value="${b[k]}">`)}${codeField}<div class="row"><button class="btn">Ask for this withdrawal</button><a class="btn plain" href="${url}/withdraw">Start again</a></div></form>`), msg, back);
  };
  account.get(`${url}/withdraw`, open, (req, res) => res.send(withdrawForm(req)));
  account.post(`${url}/withdraw`, open, limit('withdraw', 30, 60, (r) => r.customer.id), (req, res) => {
    const c = req.customer, b = req.body;
    // Sending the same form twice shows the first request instead of asking for another code.
    if (m.payout(String(b.id))?.customer_id === c.id) return res.redirect(303, url);
    if (request(String(b.id))?.company_id === c.id) return res.redirect(303, '/account/company');
    try {
      if (b.code === undefined) return res.send(review(req));
      const cashOut = isCash(String(b.asset)), d = { asset: b.asset, amount: b.amount?.trim(), address: cashOut ? '' : b.address?.trim(), ...(cashOut ? { bank: seal(JSON.stringify(readBank(bankOfForm(b)))) } : {}), shown: /^\d{1,40}$/.test(b.shown || '') ? b.shown : undefined };
      const to = cashOut ? bankLabel(readBank(bankOfForm(b))) : d.address;
      return res.redirect(303, m.withCode(c.id, b.code, () => take(c, 'withdraw', d, `Send ${d.amount} ${m.symbol(String(d.asset))} to ${to}`, b.id, url)));
    } catch (e) {
      if (!e.status) throw e;
      try { if (b.code !== undefined) return res.status(e.status).send(review(req, note('bad', e.message))); } catch (again) { if (!again.status) throw again; }
      return res.status(e.status).send(withdrawForm(req, note('bad', e.message)));
    }
  });
  account.get(`${url}/withdraw/:id/receipt`, open, limit('receipt', 40, 60, (r) => r.customer.id), (req, res) => sendFile(res, () => 'whitmore-transfer-receipt', () => m.readReceipt(req.params.id, { customer: req.customer.id })));
  account.post(`${url}/withdraw/:id/cancel`, open, limit('withdraw-cancel', 20, 60, (r) => r.customer.id), act(home, (req) => { m.cancelWithdrawal(req.customer.id, req.params.id); return url; }));
}

const HOLD = h`<p class="note warn">Do not send this yet. <a href="/admin/compliance">A compliance reviewer</a> has to look at it first.</p>`;
export function moneyAdmin(admin, show) {
  const url = '/admin/money', perm = need('money');
  const who = (r) => h`<a href="/admin/customers/${r.customer_id}"><b>${r.name}</b></a><br><small>${r.email}</small>`;
  const trail = (id) => h`<details><summary>What happened</summary><ul>${m.events(id).map((e) => h`<li>${when(e.created)}: ${e.actor.startsWith('admin:') ? one('SELECT name FROM admins WHERE id=?', Number(e.actor.slice(6)))?.name : e.actor.split(':')[0]}, ${e.action}</li>`)}</ul></details>`;
  const step = (id, action, label, extra = '', cls = '') => h`<form class="form" method="post" action="${url}/withdrawals/${id}/${action}">${extra}<button class="btn small ${cls}">${label}</button></form>`;
  const reject = (id) => h`<details><summary>Reject</summary>${step(id, 'reject', 'Reject and return the money', field('Reason, shown to the customer', 'detail', { attrs: 'maxlength="300"' }), 'plain')}</details>`;
  const screen = (req, msg = '') => {
    const q = m.queues(), bad = checkBooks(), min = m.smallest(), saved = !!setting('nowpayments_ipn'), boss = req.admin.role === 'super', me = req.admin.id, people = approverQueue(), place = x.position(), made = x.earnings();
    const list = (rows, one, empty) => (rows.length ? h`<ul class="list">${rows.map((r) => h`<li><div>${one(r)}</div></li>`)}</ul>` : h`<p class="empty">${empty}</p>`);
    const bankCard = (r) => { const d = bankOf(r.id); return h`<dl><dt>Account holder</dt><dd>${d.holder}${d.holder.toLowerCase() !== (one('SELECT coalesce(company,name) n FROM customers WHERE id=?', r.customer_id).n || '').toLowerCase() && h` <b>Not the name on the account</b>`}</dd><dt>Their address</dt><dd>${d.address}</dd><dt>Bank</dt><dd>${d.bank}, ${d.country}</dd><dt>IBAN or account number</dt><dd><code>${d.account}</code></dd>${d.swift && h`<dt>SWIFT or BIC</dt><dd><code>${d.swift}</code></dd>`}${d.code && h`<dt>Local bank code</dt><dd><code>${d.code}</code></dd>`}${d.note && h`<dt>Note</dt><dd>${d.note}</dd>`}</dl>`; };
    const held = (r) => { const hold = withdrawalHold(r.id); return hold && h`<p class="note bad">${hold} ${req.admin.can('fraud') && h`<a href="/admin/fraud">Open fraud monitoring</a>`}</p>`; };
    const head = (r) => h`${held(r)}<p>Send <strong>${m.units(r.asset, m.getsOf(r))}</strong>${r.fee !== '0' && ` (our fee of ${m.units(r.asset, r.fee)} is already taken off)`} ${m.isBank(r) ? 'by bank transfer' : h`on ${m.network(r.asset)}<br>To <code>${r.address}</code>`}</p>${m.isBank(r) && bankCard(r)}<p>${who(r)}<br><small>Asked ${when(r.created)}</small></p>`;
    return show(req, 'Deposits and withdrawals', h`<p class="note"><b>This is real money.</b> ${m.depositsOpen() ? 'Deposits are on: anyone who registers can send crypto.' : 'Deposits are off.'}</p>
${bad.length > 0 && h`<div class="note bad" role="alert"><p>The books do not match. Stop paying withdrawals until this is explained.</p><ul>${bad.map((x) => h`<li>${x}</li>`)}</ul></div>`}
${card('1. Withdrawals to approve', list(q.approve, (r) => h`${head(r)}${m.payable(r) ? step(r.id, 'approve', 'Approve') : HOLD}${reject(r.id)}${trail(r.id)}`, 'Nothing is waiting for approval.'))}
${card('2. Withdrawals to pay', h`<p>Send each one outside this software, from the company wallet or bank. For crypto, paste the transaction ID. For a bank transfer, upload the receipt and enter the reference. Then press Completed.</p>${list(q.pay, (r) => h`${head(r)}${!m.payable(r) ? HOLD : m.twoPerson() && r.approved_by === me ? h`<p class="note">You approved this one, so another team member must mark it completed.</p>` : h`${m.isBank(r) && h`<form action="${url}/withdrawals/${r.id}/receipt" class="form" data-upload="${MAX_RECEIPT}"><label>Transfer slip or receipt<small>${hasReceipt(r.id) ? h`Uploaded. <a href="${url}/withdrawals/${r.id}/receipt">Open it</a>. You can replace it.` : 'PDF, JPEG or PNG, up to 8 MB. The customer can see it when you press Completed.'}</small><input type="file" accept="application/pdf,image/jpeg,image/png" required></label><button class="btn small plain">Upload</button><p role="status"></p></form>`}${(!m.isBank(r) || hasReceipt(r.id)) && step(r.id, 'complete', 'Completed', field(m.isBank(r) ? 'Reference of the transfer' : 'Transaction ID', 'detail', { attrs: 'maxlength="128" autocomplete="off" spellcheck="false"' }))}`}${reject(r.id)}${trail(r.id)}`, 'Nothing is waiting to be paid.')}`)}
${q.review.length > 0 && card('Deposits that need a person', list(q.review, (d) => h`<p><strong>$${d.price_usd} in ${m.assetName(d.asset)}</strong><br>${d.alert || d.reason || 'The provider did not confirm this request. Look for the order number in the NOWPayments dashboard.'}</p><p>Order <code>${d.id}</code>${d.provider_id && h`<br>NOWPayments payment <code>${d.provider_id}</code>`}${d.paid_atomic && h`<br>Arrived: ${m.units(d.asset, d.paid_atomic)}`}</p><p>${who(d)}</p><form method="post" action="${url}/deposits/${d.id}" class="row">${d.alert ? h`<button class="btn small" name="action" value="seen">I have dealt with this</button>` : h`${d.credit === 'review' && d.paid_atomic && d.paid_atomic !== '0' && h`<button class="btn small" name="action" value="credit">Add ${m.units(d.asset, d.paid_atomic)} to the account</button>`}<button class="btn small plain" name="action" value="close">Close without adding money</button>`}</form>${trail(d.id)}`, ''))}
${card('Latest deposits', q.deposits.length ? table(['Customer', 'Amount', 'State', 'Started'], q.deposits.map((d) => [who(d), d.credited_atomic ? m.units(d.asset, d.credited_atomic) : `$${d.price_usd} in ${m.symbol(d.asset)}`, DEPOSIT_STATE(d), when(d.created)])) : h`<p class="empty">No deposits yet.</p>`, { more: h`<small>${bad.length ? 'Books do not match' : 'Books match'}</small>` })}
${card('Finished withdrawals', q.finished.length ? table(['Customer', 'Amount', 'Result', 'Transaction or reason'], q.finished.map((r) => [who(r), m.units(r.asset, m.getsOf(r)), { sent: 'Completed', rejected: 'Rejected', cancelled: 'Cancelled by customer' }[r.status], h`${r.tx_ref || r.reason || ''}${r.status === 'sent' && m.isBank(r) && h` <a href="${url}/withdrawals/${r.id}/receipt">Receipt</a>`}`])) : h`<p class="empty">None yet.</p>`)}
${place.length > 0 && card('What we owe and what came in', h`${table(['Currency', 'Owed to customers', 'Came in, less sent out', 'Difference', 'In US dollars'], place.map((p) => [p.name, fromAtomic(p.asset, p.owed), fromAtomic(p.asset, p.got), p.gap === 0n ? '0' : fromAtomic(p.asset, p.gap), p.usd === null ? 'No price' : cash(p.usd, 'USD')]))}<p class="fine">A minus means customers are owed more of that currency than came in, because they converted, earned a return or received a loan. Buy or hold enough of it to be able to pay. Total: <b>${cash(place.reduce((a, p) => a + (p.usd ?? 0), 0), 'USD')}</b></p>`)}
${boss && card('What the company earned on fees', h`<dl><dt>Bank withdrawals, margin and transfer fee</dt><dd>${cash(made.bank, 'USD')}</dd><dt>Crypto withdrawals</dt><dd>${cash(made.crypto, 'USD')}</dd><dt>Loan fees and interest</dt><dd>${cash(made.loans, 'USD')}</dd><dt>NOWPayments, about ${made.cost}% of ${cash(made.deposits, 'USD')} in deposits</dt><dd>${cash(-made.spent, 'USD')}</dd><dt>Left</dt><dd><b>${cash(made.net, 'USD')}</b></dd></dl><p class="fine">Each amount uses the price of its own moment. What your bank and the networks charge you for sending is not in here, and neither are price moves on converted money.${made.unpriced > 0 && ` ${made.unpriced} entries had no price and are left out.`}</p>`)}
${boss && card('Withdrawal fees', h`<form method="post" action="${url}/fees" class="form">${select('Bank withdrawals', 'bank_on', [[1, 'On'], [0, 'Off']], setting('bank_on'))}${[['crypto_fee', 'Crypto withdrawal, %'], ['crypto_fee_usd', 'Crypto withdrawal, plus a fixed amount in US dollars'], ['bank_fee', 'Bank withdrawal: our margin, %'], ['bank_fee_usd', 'Bank withdrawal: transfer fee in US dollars']].map(([k, t]) => field(t, k, { value: setting(k), attrs: 'inputmode="decimal" maxlength="6"' }))}${field('What NOWPayments charges you on a deposit, %', 'provider_cost', { value: setting('provider_cost'), hint: 'Their help page lists 1%, or 1.5% for some kinds of payment. Customers do not pay this. It is used in the earnings above.', attrs: 'inputmode="decimal" maxlength="4"' })}<details><summary>What a payment costs on each network, in US dollars</summary><p class="fine">Starting values from December 2026, a little above what was published. Networks change, so compare them with what your wallet really charges. USDT on Tron costs about twice as much when the address has never held USDT.</p>${m.NETWORK_COSTS.map((n) => field(m.costName(n), `net_${n}`, { value: m.costOf(n), attrs: 'inputmode="decimal" maxlength="6"' }))}</details><button class="btn">Save</button></form><p class="fine">The margin is taken when money leaves for a bank, once, however the customer converted it before. Network costs are added to the crypto fee. The fixed crypto fee is never more than 10% of a small withdrawal. Customers see the exact fee before they confirm. It also shows on the public fees page.</p>`)}
${boss && card('Converting', h`<form method="post" action="${url}/convert" class="form">${select('Customers can convert', 'on', [[1, 'Yes'], [0, 'No']], setting('convert_on'))}${field('Your fee, in %', 'fee', { value: setting('convert_fee'), attrs: 'inputmode="decimal" maxlength="5"', hint: 'It covers price moves before you can buy the other currency.' })}<button class="btn">Save</button></form>`)}
${people.length > 0 && card('Company approvers', h`<p>Confirm a person only after you have checked that the company gave them this power, for example with a board resolution.</p><ul class="list">${people.map((a) => h`<li><div><b>${a.name}</b> for <b>${a.company}</b><br><small>${a.email}, invited by ${a.company_email}</small></div><form method="post" action="${url}/approvers/${a.company_id}/${a.person_id}" class="row">${a.status === 'accepted' && h`<button class="btn small" name="yes" value="1">Confirm</button>`}<button class="btn small plain" name="yes" value="0">${a.status === 'accepted' ? 'Refuse' : 'Remove'}</button></form></li>`)}</ul>`)}
${boss && card('NOWPayments connection', h`<p>API key: <b>${m.connected() ? 'saved and accepted' : 'not entered'}</b><br>IPN secret: <b>${saved ? 'saved' : 'not entered'}</b>. ${m.ipnReady() ? 'NOWPayments tells us at once when a payment arrives.' : 'Without it, payments are found by checking every two minutes.'}</p><form method="post" action="${url}/connection" class="form">${field('API key', 'key', { type: 'password', optional: true, hint: 'From your NOWPayments dashboard. It is stored encrypted and never shown again.', attrs: 'autocomplete="new-password" maxlength="256" spellcheck="false"' })}${field('IPN secret', 'ipn', { type: 'password', optional: true, hint: 'Shown once by NOWPayments when you create it.', attrs: 'autocomplete="new-password" maxlength="256" spellcheck="false"' })}<button class="btn">Check and save</button></form>${m.connected() && h`<details><summary>Remove the connection</summary><form method="post" action="${url}/disconnect" class="form"><button class="btn small plain">Remove key and switch deposits off</button></form></details>`}`)}
${boss && card('Rules', h`<form method="post" action="${url}/rules" class="form">${select('Each withdrawal needs', 'two_person', [[1, 'Two people: one approves, another marks it completed'], [0, 'One person can do both']], setting('money_two_person'))}<button class="btn">Save</button></form><p class="fine">Deposits start and stop under <a href="/admin/go-live">Go live</a>.</p>`)}
${m.connected() && card('Smallest deposit for each coin', h`${table(['Coin', 'Smallest amount', 'In US dollars', 'Works for a $1 test'], Object.keys(CODES).map((a) => [m.assetName(a), min.list[a]?.coin || 'Not available', min.list[a]?.usd ? usd(min.list[a].usd) : '', !min.list[a]?.usd ? '' : min.list[a].usd <= 0.95 ? h`<b>Yes</b>` : 'No']))}<p class="fine">From NOWPayments${min.at && `, ${when(min.at)}`}. These change during the day. Leave a little room above the smallest amount.</p>${boss && h`<form method="post" action="${url}/minimums"><button class="btn small plain">Check again now</button></form>`}`)}<script type="module" src="${file('upload.js')}"></script>`, msg);
  };
  const act = (work) => async (req, res) => { try { await work(req); res.redirect(303, `${url}?ok=1`); } catch (e) { if (!e.status) throw e; res.status(e.status).send(screen(req, note('bad', e.message))); } };
  const slow = limit('money-staff', 120, 60, (r) => r.admin.id);
  admin.get('/money', perm, (req, res) => res.send(screen(req)));
  admin.get('/money/withdrawals/:id/receipt', perm, slow, (req, res) => sendFile(res, () => 'transfer-receipt', () => m.readReceipt(req.params.id, { admin: req.admin.id })));
  admin.post('/money/withdrawals/:id/receipt', perm, slow, express.raw({ type: 'application/octet-stream', limit: MAX_RECEIPT }), (req, res) => { try { m.addReceipt(req.admin.id, req.params.id, req.body); res.json({ ok: true }); } catch (e) { if (!e.status) throw e; res.status(e.status).json({ error: e.message }); } });
  admin.post('/money/fees', need('super'), slow, act((r) => m.saveFees(r.admin.id, r.body)));
  admin.post('/money/withdrawals/:id/:action', perm, slow, act((r) => m.reviewWithdrawal(r.admin.id, r.params.id, r.params.action, r.body.detail)));
  admin.post('/money/deposits/:id', perm, slow, act((r) => m.settleReview(r.admin.id, r.params.id, r.body.action)));
  admin.post('/money/approvers/:company/:person', perm, slow, act((r) => confirmApprover(r.admin.id, Number(r.params.company), Number(r.params.person), r.body.yes === '1')));
  admin.post('/money/convert', need('super'), slow, act((r) => x.saveConvert(r.admin.id, r.body)));
  admin.post('/money/connection', need('super'), limit('money-connect', 12, 60, (r) => r.admin.id), act((r) => m.connect(r.admin.id, r.body)));
  admin.post('/money/disconnect', need('super'), slow, act((r) => m.disconnect(r.admin.id)));
  admin.post('/money/minimums', need('super'), limit('money-min', 12, 60, (r) => r.admin.id), act(() => m.refreshMinimums()));
  admin.post('/money/rules', need('super'), slow, act((r) => m.saveRules(r.admin.id, r.body)));
}

/** Signed by the provider, so it is read before anything else touches the body. */
export const moneyHook = express.Router();
moneyHook.post('/nowpayments', express.raw({ type: () => true, limit: '64kb' }), async (req, res) => res.sendStatus(await m.hook(Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0), req.get('x-nowpayments-sig'))));
