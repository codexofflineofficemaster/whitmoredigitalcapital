/** The live portfolio, monthly statements and the yearly tax record. */
import { h, when, date } from './html.js';
import { card } from './panel.js';
import { note, field } from './views.js';
import { icon } from './art.js';
import { limit } from './auth.js';
import { one } from './db.js';
import { fromAtomic } from './ledger.js';
import { line } from './marketpages.js';
import { today, addDays, addMonths } from './dates.js';
import { investments } from './invest.js';
import { investList } from './invest-web.js';
import { usd as dollarsText, loans } from './loans.js';
import { loanList } from './loans-web.js';
import { conversion } from './convert.js';
import * as m from './money.js';
import * as s from './statements.js';

const cash = (n, cur) => new Intl.NumberFormat('en-US', { style: 'currency', currency: cur }).format(n);
const table = (heads, rows) => h`<div class="scroll"><table class="wide"><thead><tr>${heads.map((x) => h`<th>${x}</th>`)}</tr></thead><tbody>${rows.map((r) => h`<tr>${r.map((c, i) => (i ? h`<td data-name="${heads[i]}">${c}</td>` : h`<td>${c}</td>`))}</tr>`)}</tbody></table></div>`;
const signed = (asset, n) => `${n > 0n ? '+' : ''}${m.units(asset, n)}`;
const none = 'No price kept';
/** A total of values, which says so when some of them are unknown. */
const sum = (t, cur) => h`${cash(t.value, cur)}${t.missing > 0 && h` <small>plus ${t.missing} without a kept price</small>`}`;

export function statementCustomer(account, tabs) {
  const open = (req, _res, next) => (m.moneyOpen(req.customer) ? next() : next('route'));
  account.get('/account/portfolio', open, (req, res) => {
    const c = req.customer, o = m.overview(c.id, c.currency), cur = o.currency, debt = Number(s.debtNow(c.id)) / 1e6 * o.rate, net = o.total.value - debt, past = s.history(c.id, cur), mine = investments(c.id).filter((x) => ['signing', 'active'].includes(x.status)), owes = loans(c.id).filter((x) => x.status === 'active');
    const places = [['Available', o.available], ['Invested', o.invested], ['Pledged for loans', o.pledged], ['On hold for withdrawals', o.held]].filter(([, x]) => x.value > 0 || x.missing);
    res.send(tabs(req, 'Portfolio', h`${card('', h`<small>What you own, less what you owe</small><p class="sum">${cash(net, cur)}${o.total.missing && h`<i>plus coins with no price today</i>`}</p><dl class="split3"><div><dt>You own</dt><dd>${cash(o.total.value, cur)}</dd></div><div><dt>You owe</dt><dd>${cash(debt, cur)}</dd></div><div><dt>Coins</dt><dd>${o.assets.length}</dd></div></dl>`, { cls: 'dark balance' })}
<div class="grid2"><div>${past.length > 1 && card('Value over time', h`<div class="trend">${line([...past.map((x) => x.value), net], 700, 160)}</div><p class="axis"><span>${date(past[0].day)}: ${cash(past[0].value, cur)}</span><span>Now: ${cash(net, cur)}</span></p><p class="fine">The value at the end of each day, with that day's prices. Deposits and withdrawals change it too, so this is not a return.</p>`)}
${card('Your coins', o.assets.length ? table(['Coin', 'Amount', 'Value', 'Share'], o.assets.map((a) => [h`<b>${m.symbol(a.asset)}</b> <small>${m.network(a.asset)}</small>`, fromAtomic(a.asset, a.all), a.value === null ? 'No price today' : cash(a.value, cur), a.value === null || !o.total.value ? '' : h`<meter min="0" max="100" value="${(a.value / o.total.value * 100).toFixed(1)}"></meter> ${(a.value / o.total.value * 100).toFixed(1)}%`])) : h`<div class="empty-box">${icon('wallet')}<b>Nothing here yet</b><p>Your portfolio starts with your first deposit.</p></div>`)}</div>
<div>${places.length > 0 && card('Where it is', h`<ul class="list">${places.map(([t, x]) => h`<li><b>${t}</b><span>${cash(x.value, cur)}</span></li>`)}</ul>`)}${mine.length > 0 && card('Investments', investList(mine), { more: h`<a href="/account/invest">All</a>` })}${owes.length > 0 && card('Loans', loanList(owes), { more: h`<a href="/account/loans">All</a>` })}</div></div>
<p class="fine">Every amount comes from your recorded transactions. Values use market prices from the last day and can change at any time.</p>`, '', h`<a class="btn plain" href="/account/statements">Statements</a>`));
  });

  const url = '/account/statements', DAY = /^\d{4}-\d\d-\d\d$/, valid = (d) => DAY.test(d || '') && !Number.isNaN(Date.parse(d)) && addDays(d, 0) === d;
  const currency = (c) => m.overview(c.id, c.currency).currency;
  /** Reads ?month=2027-01, ?year=2027 or ?from=...&to=..., and never goes past today. */
  function period(q) {
    const t = today(), end = (d) => (d > t ? t : d);
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(q.month || '')) return { from: `${q.month}-01`, to: end(addDays(addMonths(`${q.month}-01`, 1), -1)), kind: 'month' };
    if (/^20\d\d$/.test(q.year || '')) return { from: `${q.year}-01-01`, to: end(`${q.year}-12-31`), kind: 'year' };
    if (valid(q.from) && valid(q.to) && q.from <= q.to) return { from: q.from, to: end(q.to), kind: 'year' };
    return null;
  }
  const first = (c) => one('SELECT min(j.created) d FROM money_journal j JOIN money_entries e ON e.journal_id=j.id JOIN money_accounts a ON a.id=e.account_id WHERE a.owner_id=?', c.id).d?.slice(0, 10);
  const query = (p) => `from=${p.from}&to=${p.to}`;
  const show = (req, p) => {
    const c = req.customer, x = s.statement(c.id, p.from, p.to, currency(c)), cur = x.cur, rows = (t, name) => t.rows.length > 0 && h`<h3>${name}</h3>${table(['Date', 'Amount', `Value that day, ${cur}`], t.rows.map((r) => { const v = s.valueOf(r, r.change, cur); return [when(r.created), signed(r.asset, r.change), v === null ? none : cash(v, cur)]; }))}`, sales = s.proceedsOf(c.id), year = p.kind === 'year';
    return tabs(req, year ? 'Tax record' : 'Statement', h`${card(`${date(p.from)} to ${date(p.to)}`, h`<dl><dt>Account</dt><dd>${c.company || c.name}, ${c.email}</dd><dt>Made on</dt><dd>${when(new Date().toISOString())}</dd><dt>Currency</dt><dd>${cur}</dd></dl>${year && h`<p class="note">This is a record of what happened, not tax advice. Rules differ by country. Give it to your tax adviser.</p>`}`)}
${card('In short', table(['What', `Value, ${cur}`], [['Returns from investments', x.returns], ['Loan interest paid', x.interest], ['Fees paid', x.fees], ['Pledged crypto sold', x.sold], ['Converted to another currency', x.converted], ['Deposits', x.deposits], ['Withdrawals', x.withdrawals], ['Loans received', x.borrowed], ['Loans repaid', x.repaid]].filter(([, t]) => t.rows.length || !year).map(([n, t]) => [n, sum(t, cur)])))}
${card('Your coins', x.assets.length ? table(['Coin', 'At the start', 'At the end', `Value at the end, ${cur}`], x.assets.map((a) => [h`<b>${m.symbol(a.asset)}</b> <small>${m.network(a.asset)}</small>`, fromAtomic(a.asset, a.open), fromAtomic(a.asset, a.close), a.value === null ? none : cash(a.value, cur)])) : h`<p class="empty">You held nothing in this period.</p>`)}
${x.loans.length > 0 && card('Loans', table(['Loan', 'Paid out', 'Ends', 'Still to repay at the end, without new interest'], x.loans.map((l) => [`${l.plan_name}, ${dollarsText(l.amount)}`, date(l.start_day), date(l.end_day), dollarsText(l.left)])))}
${year && (x.returns.rows.length || x.sold.rows.length || x.converted.rows.length || x.interest.rows.length || x.fees.rows.length ? card('Details that often matter for tax', h`${rows(x.returns, 'Returns from investments, up and down')}${rows(x.interest, 'Loan interest')}${rows(x.fees, 'Fees')}${x.converted.rows.length > 0 && h`<h3>Converted to another currency</h3><p class="fine">Many countries treat this as a sale of the first currency.</p>${table(['Date', 'You gave', 'You received', `Value that day, ${cur}`], x.converted.rows.map((r) => { const y = conversion(r.reference), v = s.valueOf(r, r.moved, cur); return [when(r.created), m.units(y.from_asset, y.gave), m.units(y.to_asset, y.got), v === null ? none : cash(v, cur)]; }))}`}${x.sold.rows.length > 0 && h`<h3>Pledged crypto that was sold</h3>${table(['Date', 'Sold', 'Brought in, USD', 'Reference'], x.sold.rows.map((r) => { const y = sales.get(`${r.reference} ${r.moved}`); return [when(r.created), m.units(r.asset, r.moved), y ? dollarsText(BigInt(y.principal) + BigInt(y.interest)) : '', y?.tx_ref || '']; }))}<p class="fine">The amount shown is what was used for your loan. Anything left over was added to your balance.</p>`}`) : '')}
${card('Every movement', x.rows.length ? table(['Date', 'What', 'Moved', 'Change in what you own'], x.rows.map((r) => [when(r.created), r.name, m.units(r.asset, r.moved), r.change === 0n ? 'None' : signed(r.asset, r.change)])) : h`<p class="empty">Nothing happened in this period.</p>`)}`, '', h`<button class="btn plain" type="button" data-print>Print or save as PDF</button><a class="btn plain" href="${url}/download.csv?${query(p)}">Spreadsheet</a>`);
  };
  const slow = limit('statements', 60, 10, (r) => r.customer.id);
  account.get(url, open, slow, (req, res) => {
    const p = period(req.query); if (p) return res.send(show(req, p));
    const start = first(req.customer), all = []; for (let d = `${today().slice(0, 7)}-01`; start && d >= `${start.slice(0, 7)}-01`; d = addMonths(d, -1)) all.push(d.slice(0, 7));
    const years = [...new Set(all.map((x) => x.slice(0, 4)))], name = (x) => new Date(`${x}-01`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
    return res.send(tabs(req, 'Statements and tax', h`<div class="grid2">${card('Monthly statements', all.length ? h`<ul class="list">${all.map((x) => h`<li><a href="${url}?month=${x}">${name(x)}</a><span>${x === today().slice(0, 7) ? 'So far' : ''}</span></li>`)}</ul>` : h`<div class="empty-box">${icon('list')}<b>No statements yet</b><p>The first one appears with your first deposit.</p></div>`)}
<div>${card('Tax records', h`${years.length > 0 && h`<ul class="list">${years.map((y) => h`<li><a href="${url}?year=${y}">${y}</a><span>1 January to 31 December</span></li>`)}</ul>`}<h3>Another tax year</h3><form method="get" class="form">${field('From', 'from', { type: 'date' })}${field('To', 'to', { type: 'date' })}<button class="btn">Show</button></form><p class="fine">Values use the price and exchange rate that we kept when each thing happened. Ask a tax adviser what counts in your country.</p>`)}</div></div>`, Object.keys(req.query).length ? note('bad', 'Choose a start date that is before the end date.') : ''));
  });
  account.get(`${url}/download.csv`, open, slow, (req, res, next) => { const p = period(req.query); if (!p) return next('route'); return res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="whitmore-${p.from}-to-${p.to}.csv"` }).send(s.csv(s.statement(req.customer.id, p.from, p.to, currency(req.customer)))); });
}
