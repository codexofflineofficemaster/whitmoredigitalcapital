/**
 * Portfolio, statements and tax records. Everything is added up from ledger entries, with the price and exchange rate kept on the day.
 * Where no price was kept, the value is left out and the page says so.
 */
import { all, one, run } from './db.js';
import { ASSETS, fromAtomic } from './ledger.js';
import { KIND, symbol, network } from './money.js';
import { freshPrice, fx } from './market.js';
import { loans, owed, repayments } from './loans.js';
import { today, addDays } from './dates.js';

const COINS = [...new Set(Object.keys(ASSETS).map(symbol))];
/** Every ten minutes: keeps today's latest prices. The last ones of the day stay. */
export function keepDay() {
  const prices = Object.fromEntries(COINS.map((c) => [c, freshPrice(c)]).filter(([, p]) => p !== null)), rates = fx();
  if (prices.BTC) run('INSERT INTO money_days VALUES(?,?,?) ON CONFLICT(day) DO UPDATE SET prices=excluded.prices,per_usd=excluded.per_usd', today(), JSON.stringify(prices), JSON.stringify(rates?.perUsd || { USD: 1 }));
}
const day = (d) => { const r = one('SELECT * FROM money_days WHERE day=?', d); return r && { prices: JSON.parse(r.prices), rates: JSON.parse(r.per_usd) }; };
/** Every ledger entry of a customer, oldest first. `change` is what it did to everything they own, `moved` is the size of the movement. */
export function entries(customer) {
  const got = new Map();
  for (const e of all(`SELECT j.id,j.kind,j.reference,j.created,a.asset,a.bucket,e.delta,p.usd,f.per_usd FROM money_entries e JOIN money_accounts a ON a.id=e.account_id JOIN money_journal j ON j.id=e.journal_id
    LEFT JOIN money_prices p ON p.journal_id=j.id LEFT JOIN money_fx f ON f.day=p.fx_day WHERE a.owner_id=? ORDER BY j.created,j.rowid`, customer)) {
    const x = got.get(e.id) || { id: e.id, kind: e.kind, name: KIND[e.kind] || e.kind, reference: e.reference, created: e.created, asset: e.asset, usd: e.usd === null ? null : Number(e.usd), rates: e.per_usd ? JSON.parse(e.per_usd) : { USD: 1 }, change: 0n, moved: 0n };
    const d = BigInt(e.delta); x.change += d; if (d > 0n || !x.moved) x.moved = d < 0n ? -d : d; got.set(e.id, x);
  }
  return [...got.values()];
}
/** The value of an entry on the day it was made, or null when the price or the exchange rate was not kept. */
export const valueOf = (x, n, cur) => { const p = symbol(x.asset) === 'USDT' ? 1 : x.usd, r = cur === 'USD' ? 1 : x.rates[cur]; return p === null || !r ? null : Number(fromAtomic(x.asset, n)) * p * r; };
const sums = (rows) => { const m = new Map(); for (const x of rows) m.set(x.asset, (m.get(x.asset) || 0n) + x.change); return m; };
const total = (rows, cur) => rows.reduce((a, x) => { const v = valueOf(x, x.change, cur); return v === null ? { ...a, missing: a.missing + 1 } : { ...a, value: a.value + v }; }, { value: 0, missing: 0 });
/** What was still to pay back at the end of a day, without the interest that had not been charged yet. */
const debtAt = (l, d) => (!l.start_day || l.start_day > d ? 0n : BigInt(l.amount) - repayments(l.id).filter((r) => r.created.slice(0, 10) <= d).reduce((a, r) => a + BigInt(r.principal), 0n));

/** Everything between two days, both included. */
export function statement(customer, from, to, cur) {
  const list = entries(customer), on = (x) => x.created.slice(0, 10), before = sums(list.filter((x) => on(x) < from)), rows = list.filter((x) => on(x) >= from && on(x) <= to), after = sums(list.filter((x) => on(x) <= to));
  const last = to >= today() ? { prices: Object.fromEntries(COINS.map((c) => [c, freshPrice(c)])), rates: fx()?.perUsd || { USD: 1 } } : day(to), rate = cur === 'USD' ? 1 : last?.rates[cur];
  const assets = [...new Set([...before.keys(), ...after.keys()])].sort().map((asset) => { const n = after.get(asset) || 0n, p = symbol(asset) === 'USDT' ? 1 : last?.prices[symbol(asset)]; return { asset, open: before.get(asset) || 0n, close: n, value: n === 0n ? 0 : p && rate ? Number(fromAtomic(asset, n)) * p * rate : null }; }).filter((a) => a.open || a.close || rows.some((r) => r.asset === a.asset));
  const pick = (...k) => { const r = rows.filter((x) => k.includes(x.kind)); return { rows: r, ...total(r, cur) }; };
  return {
    from, to, cur, assets, rows, loans: loans(customer).filter((l) => l.start_day && l.start_day <= to).map((l) => ({ ...l, left: debtAt(l, to) })).filter((l) => l.left > 0n || l.updated.slice(0, 10) >= from),
    returns: pick('return', 'correction'), interest: pick('interest'), fees: pick('loan_fee', 'withdrawal_fee'), deposits: pick('deposit'), withdrawals: pick('withdrawal'), borrowed: pick('loan'), repaid: pick('repay'), sold: pick('pledge_sold'), converted: pick('convert_out'),
  };
}
/** The dollar proceeds of a sale of pledged crypto, from the repayment it made. */
export const proceedsOf = (customer) => new Map(loans(customer).flatMap((l) => repayments(l.id).filter((r) => r.source === 'sale').map((r) => [`${l.id} ${r.sold}`, r])));
export function csv(s) {
  const n = (v) => (v === null ? '' : v.toFixed(2)), lines = [['Date (UTC)', 'What', 'Coin', 'Network', 'Amount moved', 'Change in what you own', 'Price in USD that day', `Value of the change in ${s.cur}`, 'Reference'], ...s.rows.map((x) => [x.created, x.name, symbol(x.asset), network(x.asset), fromAtomic(x.asset, x.moved), fromAtomic(x.asset, x.change), symbol(x.asset) === 'USDT' ? '1' : x.usd ?? '', n(x.change === 0n ? 0 : valueOf(x, x.change, s.cur)), x.reference])];
  // A cell that starts like a formula would run in a spreadsheet, so only plain numbers may start with a minus.
  return lines.map((r) => r.map((v) => { const t = String(v); return `"${(/^[=+@\t\r]|^-(?!\d)/.test(t) ? `'${t}` : t).replace(/"/g, '""')}"`; }).join(',')).join('\r\n');
}

/** What the customer owned at the end of each day, less what they owed, for the days whose prices were kept. */
export function history(customer, cur, days = 90) {
  const list = entries(customer); if (!list.length) return [];
  const from = [addDays(today(), -days), list[0].created.slice(0, 10)].sort().at(-1), debts = loans(customer).filter((l) => l.start_day), out = [], held = new Map(); let i = 0;
  for (const r of all('SELECT * FROM money_days WHERE day>=? AND day<? ORDER BY day', from, today())) {
    for (; i < list.length && list[i].created.slice(0, 10) <= r.day; i++) held.set(list[i].asset, (held.get(list[i].asset) || 0n) + list[i].change);
    const prices = JSON.parse(r.prices), rate = cur === 'USD' ? 1 : JSON.parse(r.per_usd)[cur]; let v = 0;
    for (const [a, n] of held) if (n > 0n) { const p = symbol(a) === 'USDT' ? 1 : prices[symbol(a)]; v = p ? v + Number(fromAtomic(a, n)) * p : NaN; }
    v -= debts.reduce((a, l) => a + Number(debtAt(l, r.day)) / 1e6, 0);
    if (rate && Number.isFinite(v)) out.push({ day: r.day, value: v * rate });
  }
  return out;
}
export const debtNow = (customer) => loans(customer).filter((l) => l.status === 'active').reduce((a, l) => a + owed(l), 0n);
