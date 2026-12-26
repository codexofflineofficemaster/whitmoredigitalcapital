/**
 * Investment plans and fixed terms on the real ledger.
 * A plan's return is only ever its published monthly result after costs, up or down. A month without a result stays open: it is never treated as zero.
 * A fixed term pays the rate that was published on the day the customer joined.
 */
import { all, one, run, now, plans, setting, setSetting, audit } from './db.js';
import { fail, atomic, move, balance, toAtomic } from './ledger.js';
import { ready, superAdmin, log, tell, symbol, units, network, UUID, dollars } from './money.js';
import { links } from './links.js';
import { today, addDays, addMonths, nextMonth, daysBetween, months } from './dates.js';
import { date } from './html.js';
import { report } from './health.js';

/** Plan results are counted in US dollars, so plans hold dollar coins. Otherwise a price change would be counted twice. Fixed terms take any coin. */
export const fits = (kind, asset) => kind === 'fixed' || symbol(asset) === 'USDT';
export const investOpen = () => setting('invest_on') === '1';
export const planLength = (p) => p.months ?? (parseInt(p.term, 10) || 0);
/** What a customer can join today. A fixed term needs a published rate. */
export const offers = (kind) => (investOpen() && (kind === 'fixed' || links.resultsOn) ? plans(kind).filter((p) => planLength(p) > 0 && (kind !== 'fixed' || Number(p.rate) > 0)) : []);
export const investment = (id) => one('SELECT * FROM money_investments WHERE id=?', id);
export const investments = (customer) => all("SELECT * FROM money_investments WHERE customer_id=? ORDER BY status IN ('ended','cancelled'),created DESC", customer);
export const results = (id) => all('SELECT * FROM money_results WHERE investment_id=? ORDER BY month,id', id);

const MICRO = 1000000n;
/** A decimal such as "-1.25" in millionths. */
export function micro(text) {
  const m = String(text).match(/^(-?)(\d{1,9})(?:\.(\d{1,6}))?$/);
  if (!m) fail('That is not a number we can use.', 500);
  return (BigInt(m[2]) * MICRO + BigInt((m[3] || '').padEnd(6, '0'))) * (m[1] ? -1n : 1n);
}
/** The return of a fixed term over its full length: rate a year, in twelfths, without compounding. */
export const fullReturn = (x) => (BigInt(x.principal) * micro(x.rate) * BigInt(x.months)) / (100n * MICRO * 12n);
/** What a fixed term has earned so far. */
export function earned(x, day = today()) {
  const total = daysBetween(x.start_day, x.end_day), held = Math.min(total, Math.max(0, daysBetween(x.start_day, day)));
  return (fullReturn(x) * BigInt(held)) / BigInt(total);
}
/** What leaving today would pay, or why it is not possible yet. */
export function leaving(x, day = today()) {
  if (x.kind !== 'fixed' || x.status !== 'active') return { can: false };
  const from = addMonths(x.start_day, Number(setting('min_months')) || 3);
  if (from >= x.end_day || day >= x.end_day) return { can: false };
  if (day < from) return { can: false, from };
  const total = daysBetween(x.start_day, x.end_day), kept = x.exit_days ? Math.max(0, daysBetween(x.start_day, day) - x.exit_days) : 0;
  const back = (fullReturn(x) * BigInt(kept)) / BigInt(total);
  return { can: true, from, back, lost: earned(x, day) - back };
}

// ---- Joining
export function join(customer, { kind, slug, asset, amount, id }) {
  ready(customer);
  if (!investOpen()) fail('Investing is not switched on yet.', 503);
  links.cleared(customer);
  if (!UUID.test(String(id))) fail('Please start again.');
  const p = ['invest', 'fixed'].includes(kind) && offers(kind).find((x) => x.slug === slug);
  if (!p) fail('That plan is not open. Choose another one.');
  const n = toAtomic(asset, String(amount || '').trim());
  if (!fits(kind, asset)) fail('Investment plans take USDT, because their results are counted in US dollars.');
  const usd = dollars(asset, n);
  if (usd === null) fail(`There is no current price for ${symbol(asset)}, so we cannot check the smallest amount. Try again in a few minutes.`, 503);
  if (usd < p.minimum) fail(`The smallest amount for ${p.name} is $${p.minimum.toLocaleString('en-US')}. This is worth about $${usd.toFixed(2)}.`);
  return atomic(() => {
    const old = investment(id);
    if (old) return old.customer_id === customer && old.plan_slug === slug && old.principal === String(n) ? old : fail('Please start again.', 409);
    if (balance(customer, asset) < n) fail(`You do not have ${units(asset, n)} available.`);
    move('invest', id, `${id}:join`, asset, n, [customer, 'available'], [customer, 'invested']);
    run("INSERT INTO money_investments(id,customer_id,kind,plan_slug,plan_name,months,rate,exit_days,asset,principal,usd,value,status,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,'signing',?,?)",
      id, customer, kind, p.slug, p.name, planLength(p), kind === 'fixed' ? String(p.rate) : null, kind === 'fixed' ? p.exit : null, asset, String(n), usd.toFixed(2), String(n), now(), now());
    log(id, `customer:${customer}`, 'joined');
    const words = {
      plan: p.name, amount: `${units(asset, n)} on ${network(asset)}`, term: months(planLength(p)),
      start: kind === 'fixed' ? 'The day you sign' : 'The first day of the month after you sign', end: `${months(planLength(p))} after the start`,
      fee: kind === 'fixed' ? 'None. Leaving early costs part of the return' : `${setting('management_fee')}% a year, taken before each monthly result is published`,
      result: kind === 'fixed' ? `${p.rate}% a year, paid at the end` : 'The published monthly result after costs, which can be negative',
    };
    if (links.paper('investment', customer, words, id)) tell(customer, 'One step left: sign your agreement', `You chose **${p.name}** with **${units(asset, n)}**. Open your account and sign the agreement to start. If you do not sign within 14 days, the money goes back to your available balance.`, '/account/invest');
    else begin(investment(id));
    return investment(id);
  });
}
/** Runs inside a transaction, once nothing is left to sign. */
function begin(x) {
  const start = x.kind === 'fixed' ? today() : nextMonth(today()), end = addMonths(start, x.months);
  run("UPDATE money_investments SET status='active',start_day=?,end_day=?,updated=? WHERE id=?", start, end, now(), x.id);
  log(x.id, 'system', `starts ${start}, ends ${end}`);
  tell(x.customer_id, 'Your investment is set up', `**${x.plan_name}** with **${units(x.asset, x.principal)}** starts on ${date(start)} and ends on ${date(end)}.${x.kind === 'fixed' ? '' : ' You can cancel it until it starts. After each month we publish the result, up or down.'}`, `/account/invest/${x.id}`);
}
/** Called when an agreement has been signed. Safe to call more than once. */
export const signedInvestment = (id) => atomic(() => { const x = investment(id); if (x?.status === 'signing' && links.signed('investment', id)) begin(x); });
const canCancel = (x) => x.status === 'signing' || (x.status === 'active' && x.kind === 'invest' && today() < x.start_day);
export { canCancel };
function giveBack(x, actor, why) {
  move('invest_back', x.id, `${x.id}:back`, x.asset, x.value, [x.customer_id, 'invested'], [x.customer_id, 'available']);
  run("UPDATE money_investments SET status='cancelled',value='0',paid=?,ended=?,updated=? WHERE id=?", x.value, today(), now(), x.id); log(x.id, actor, why); links.dropPaper('investment', x.id, 'The investment was cancelled');
}
export const cancelInvestment = (customer, id) => atomic(() => {
  ready(customer);
  const x = investment(id);
  if (!x || x.customer_id !== customer) fail('Investment not found.', 404);
  if (!canCancel(x)) fail('This investment has started, so it can no longer be cancelled.', 409);
  giveBack(x, `customer:${customer}`, 'cancelled'); return investment(id);
});

// ---- Results and the end of the term
/** Pays the whole value, with any fixed return, back to the available balance. */
function finish(x, extra, why) {
  if (extra > 0n) move('return', x.id, `${x.id}:return`, x.asset, extra, [null, 'results'], [x.customer_id, 'invested']);
  const total = BigInt(x.value) + extra;
  if (total > 0n) move('invest_paid', x.id, `${x.id}:paid`, x.asset, total, [x.customer_id, 'invested'], [x.customer_id, 'available']);
  run("UPDATE money_investments SET status='ended',value='0',paid=?,ended=?,updated=? WHERE id=?", String(total), today(), now(), x.id); log(x.id, 'system', why);
  tell(x.customer_id, 'Your investment has ended', `**${x.plan_name}** has ended. You put in ${units(x.asset, x.principal)} and **${units(x.asset, total)}** is now in your available balance. Nothing renews by itself.`, `/account/invest/${x.id}`);
}
export const leaveEarly = (customer, id) => atomic(() => {
  ready(customer);
  const x = investment(id);
  if (!x || x.customer_id !== customer) fail('Investment not found.', 404);
  const l = leaving(x);
  if (!l.can) fail(l.from ? `You can leave this term from ${date(l.from)}.` : 'This cannot be left early.', 409);
  finish(x, l.back, 'left early'); return investment(id);
});
/** The months an investment takes part in. */
const monthsOf = (x) => Array.from({ length: x.months }, (_, i) => addMonths(x.start_day, i).slice(0, 7));
/** One month's gain or loss. Nobody can lose more than they have in the plan. */
const change = (value, net) => { const d = (value * micro(net)) / (100n * MICRO); return d < -value ? -value : d; };
const latest = (id) => new Map(results(id).map((r) => [r.month, r]));
/** The months that wait for a published result, although they are over. */
export function missing(x) { const have = latest(x.id), current = today().slice(0, 7); return x.kind === 'invest' && x.status === 'active' ? monthsOf(x).filter((m) => m < current && !have.has(m)) : []; }
/** Adds new monthly results in order, and puts right any month whose figure was corrected later. Runs inside a transaction. */
function applyResults(id, published) {
  let x = investment(id); const have = latest(id), by = new Map(published.map((r) => [r.month, r])), current = today().slice(0, 7);
  // A corrected month changes every month after it, so the whole chain is worked out again and the difference is posted once.
  const changed = [...have.values()].filter((r) => by.has(r.month) && by.get(r.month).id !== r.result_id);
  if (changed.length) {
    let v = BigInt(x.principal);
    for (const m of [...have.keys()].sort()) v += change(v, by.get(m)?.net ?? have.get(m).net);
    const before = x.status === 'active' ? BigInt(x.value) : lastValue(id), diff = v - before, key = `${id}:fix:${changed.map((r) => by.get(r.month).id).join(',')}`;
    // Once an investment has been paid out, a mistake against the customer is put right. One in their favour is not taken back.
    const open = x.status === 'active', post = open || diff > 0n ? diff : 0n, to = open ? 'invested' : 'available';
    if (post > 0n) move('correction', id, key, x.asset, post, [null, 'results'], [x.customer_id, to]); else if (post < 0n) move('correction', id, key, x.asset, -post, [x.customer_id, to], [null, 'results']);
    changed.forEach((r, i) => { const n = by.get(r.month); run('INSERT INTO money_results(investment_id,month,result_id,net,delta,value,created) VALUES(?,?,?,?,?,?,?)', id, r.month, n.id, n.net, String(i ? 0n : post), String(v), now()); });
    if (open) run('UPDATE money_investments SET value=?,updated=? WHERE id=?', String(v), now(), id);
    log(id, 'system', `corrected ${changed.map((r) => r.month).join(', ')} by ${units(x.asset, post)}`);
    if (post) tell(x.customer_id, 'A published result was corrected', `The result of ${x.plan_name} for ${changed.map((r) => r.month).join(', ')} was corrected. Your investment changed by **${units(x.asset, post)}**. The first figure stays on record.`, `/account/invest/${id}`);
    x = investment(id);
  }
  if (x.status !== 'active') return;
  for (const m of monthsOf(x)) {
    if (have.has(m)) continue;
    const r = by.get(m);
    if (!r || m >= current) return; // Months are added strictly in order, and only after they are over.
    const d = change(BigInt(x.value), r.net), v = BigInt(x.value) + d;
    if (d > 0n) move('return', id, `${id}:${m}`, x.asset, d, [null, 'results'], [x.customer_id, 'invested']); else if (d < 0n) move('return', id, `${id}:${m}`, x.asset, -d, [x.customer_id, 'invested'], [null, 'results']);
    run('INSERT INTO money_results(investment_id,month,result_id,net,delta,value,created) VALUES(?,?,?,?,?,?,?)', id, m, r.id, r.net, String(d), String(v), now());
    run('UPDATE money_investments SET value=?,updated=? WHERE id=?', String(v), now(), id); log(id, 'system', `result for ${m}: ${r.net}%`);
    x = investment(id);
  }
  if (today() >= x.end_day) finish(x, 0n, 'ended');
}
const lastValue = (id) => { const r = results(id); return r.length ? BigInt(r.reduce((a, b) => (b.id > a.id ? b : a)).value) : 0n; };
/** Sends a message once. Runs inside a transaction. */
export function once(key, send) { if (run('INSERT OR IGNORE INTO money_notices VALUES(?,?)', key, now()).changes) send(); }
/** Every minute: starts signed investments, posts new results, warns before the end, and pays out what has ended. */
export function investDue() {
  const published = new Map(), read = (slug) => { if (!published.has(slug)) published.set(slug, links.results(slug).map((r) => ({ ...r, id: String(r.id) }))); return published.get(slug); };
  let bad = null;
  for (const { id } of all("SELECT id FROM money_investments WHERE status IN ('signing','active') OR (status='ended' AND kind='invest')")) {
    try {
      atomic(() => {
        const x = investment(id);
        if (x.status === 'signing') {
          if (links.signed('investment', id)) begin(x);
          else if (addDays(x.created.slice(0, 10), 14) < today()) { giveBack(x, 'system', 'not signed within 14 days'); tell(x.customer_id, 'Your money is back in your balance', `You did not sign the agreement for ${x.plan_name}, so nothing was invested. **${units(x.asset, x.principal)}** is available again.`, '/account/invest'); }
          return;
        }
        if (x.kind === 'invest') applyResults(id, read(x.plan_slug));
        else if (today() >= x.end_day) finish(x, fullReturn(x), 'ended');
        if (x.status === 'active' && today() < x.end_day && today() >= addDays(x.end_day, -14)) once(`${id}:ends`, () => tell(x.customer_id, `${x.plan_name} ends on ${date(x.end_day)}`, `Your money goes back to your available balance when the term ends${x.kind === 'invest' ? ' and the last month has been published' : ''}. You can then withdraw it or choose a new term. It never renews by itself.`, `/account/invest/${id}`));
      });
    } catch (e) { bad = e; }
  }
  report('investments', bad);
}

// ---- For staff
export const investQueue = () => {
  const open = all("SELECT i.*,c.name,c.email FROM money_investments i JOIN customers c ON c.id=i.customer_id WHERE i.status IN ('signing','active') ORDER BY i.end_day,i.created");
  const need = new Map();
  for (const x of open) for (const m of missing(x)) { const k = `${x.plan_name}, ${m}`; need.set(k, (need.get(k) || 0) + 1); }
  return { open, missing: [...need], ended: all("SELECT i.*,c.name,c.email FROM money_investments i JOIN customers c ON c.id=i.customer_id WHERE i.status IN ('ended','cancelled') ORDER BY i.updated DESC LIMIT 50") };
};
export function switchInvesting(admin, on) {
  const who = superAdmin(admin);
  setSetting('invest_on', on === '1' ? '1' : '0'); audit(who, 'Changed investing', on === '1' ? 'On' : 'Off');
}
