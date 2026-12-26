/**
 * Fraud monitoring. Looks at logins, account changes, deposits and withdrawals, and raises alerts for a person to decide.
 * Nothing here blocks a customer by itself. A withdrawal with a serious open alert cannot be paid until someone clears it: see withdrawalHold.
 * A network address is never stored, only a code made from it, so that two events can be matched.
 */
import { all, one, run, now, setting, setSetting, audit, db } from './db.js';
import { sign } from './security.js';
import { fromAtomic, isCash, ASSETS } from './ledger.js';
import { bankOf, validIban } from './bank.js';
import { usdPrice } from './market.js';
import { queue, link } from './mail.js';
import { alertTeam } from './push.js';
import { endAll } from './auth.js';

export const EVENTS = { register: 'Opened the account', login: 'Logged in', fail: 'Wrong password or code', reset: 'Reset the password by email', password: 'Changed the password', twofa_on: 'Turned on two-step login', twofa_off: 'Turned off two-step login', twofa_removed: 'Team removed two-step login' };
/** The same home or office for IPv4, and the same network for IPv6, where each device gets many addresses. */
const network = (ip) => { const s = String(ip || '').replace(/^::ffff:/, ''); if (!s.includes(':')) return s; const [a, b = ''] = s.split('::'), left = a.split(':').filter(Boolean), right = b.split(':').filter(Boolean); return (s.includes('::') ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right] : left).slice(0, 4).map((x) => x.replace(/^0+(?=.)/, '')).join(':'); };
export const netCode = (ip) => (ip ? sign(`net:${network(ip)}`).slice(0, 16) : null);
/** Never throws: a problem here must not stop someone logging in. */
export function noteEvent(kind, customer, req = null) {
  try { run('INSERT INTO account_events(customer_id,kind,net,created) VALUES(?,?,?,?)', customer ?? null, kind, netCode(req?.ip), now()); } catch (e) { console.error('Account event:', e.message); }
}
export const eventsOf = (customer, max = 30) => all('SELECT * FROM account_events WHERE customer_id=? ORDER BY id DESC LIMIT ?', customer, max);

/** What the team can change. Each has a lowest and a highest value. */
export const RULE_SETTINGS = {
  fraud_large_usd: ['A withdrawal is large from (US dollars)', 1, 1e8], fraud_per_day: ['Withdrawals one customer can ask for in a day before we look', 1, 100],
  fraud_small_usd: ['Ignore a new account, or money that leaves quickly, below (US dollars)', 0, 1e6], fraud_new_days: ['An account is new for (days)', 0, 365], fraud_quiet_hours: ['Hours to watch after a password reset or two-step login is removed', 1, 720],
};
const num = (k) => Number(setting(k));
export const RULES = {
  shared_address: ['high', 'Same withdrawal address or bank account as another customer'], known_fraud: ['high', 'Linked to confirmed fraud'], after_change: ['high', 'Withdrawal soon after a password reset or two-step login was removed'],
  guessed_login: ['high', 'Withdrawal after many wrong passwords and a login from a new place'], large: ['high', 'Large withdrawal'], no_price: ['watch', 'Withdrawal whose value could not be worked out'],
  in_and_out: ['watch', 'Money leaves within a day of arriving'], many_out: ['watch', 'Many withdrawals in one day'], new_account: ['watch', 'Withdrawal from a new account'],
  many_in: ['watch', 'Many small deposits in one day'], many_accounts: ['watch', 'Several accounts opened from one place'], guessing: ['watch', 'Someone may be trying stolen passwords'],
};
const ago = (ms, from = Date.now()) => new Date(from - ms).toISOString();

// ---- Where money movements are read from. Only these know the money system's tables. Practice money is not watched.
const OUT = 'SELECT id,customer_id,asset,atomic_amount amount,address,status,created FROM money_payouts';
const withdrawal = (id) => one(`${OUT} WHERE id=?`, id);
const withdrawals = (since) => all(`${OUT} WHERE created>? ORDER BY created`, since);
const deposits = (since) => all("SELECT d.id,d.customer_id,d.asset,d.credited_atomic amount,j.created at FROM money_deposits d JOIN money_journal j ON j.id=d.journal_id WHERE d.credit='credited' AND j.created>? ORDER BY j.created", since);

const convertedInto = (customer, asset, from, to) => !!one('SELECT 1 FROM money_conversions WHERE customer_id=? AND to_asset=? AND created BETWEEN ? AND ?', customer, asset, from, to);

/** A rough value in US dollars, or null when there is no price today. */
function dollars(asset, amount) {
  const price = usdPrice(asset.split(':')[0]);
  return price && asset in ASSETS ? Number(fromAtomic(asset, amount)) * price : null;
}
const usd = (n) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: n < 10 ? 2 : 0 }).format(n);
const plain = (a) => (/^0x/i.test(a) ? a.toLowerCase() : a);
// Bank details never change once saved, so each is opened once. Only a code of the account number stays in memory.
const banks = new Map();
function bank(id) {
  if (!banks.has(id)) { const d = bankOf(id); if (!d) return null; banks.set(id, { account: sign(`bank:${d.account}`), iban: validIban(d.account), swift: d.swift.slice(0, 8), code: d.code.replace(/\W/g, '').toUpperCase() }); }
  return banks.get(id);
}
/** Whether two withdrawals go to the same place. A bank withdrawal shows only the last digits, so its real account number is compared. */
function samePlace(a, b) {
  if (isCash(a.asset) !== isCash(b.asset)) return false;
  if (!isCash(a.asset)) return plain(a.address) === plain(b.address);
  const x = bank(a.id), y = bank(b.id);
  if (!x || !y || x.account !== y.account) return false;
  // An IBAN is unique in the world. Another number can exist at two banks, so it counts unless the banks are known to differ.
  return x.iban || (x.swift && y.swift ? x.swift === y.swift : !(x.code && y.code) || x.code === y.code);
}

function raise(rule, ref, customer, detail) {
  const [level, title] = RULES[rule];
  if (!run('INSERT OR IGNORE INTO fraud_alerts(key,rule,level,customer_id,ref,detail,created) VALUES(?,?,?,?,?,?,?)', `${rule}:${ref}`, rule, level, customer ?? null, ref, detail, now()).changes) return;
  if (level !== 'high') return;
  // The email names no customer and no amount.
  const to = setting('alert_email');
  if (to && one("SELECT count(*) n FROM outbox WHERE recipient=? AND subject LIKE 'Fraud alert:%' AND created>?", to, ago(36e5)).n < 20) queue(to, `Fraud alert: ${title}`, `A withdrawal needs a person to look at it before it is paid.\n\n[Open fraud monitoring](${link('/admin/fraud')})`);
  alertTeam({ title: 'Fraud alert', body: title, url: '/admin/fraud', tag: 'fraud' }).catch(() => {});
}
/** Every rule about one withdrawal. Safe to repeat: an alert that was already decided is not raised again. */
function checkWithdrawal(w) {
  const c = one('SELECT * FROM customers WHERE id=?', w.customer_id), at = Date.parse(w.created);
  if (!c) return;
  const others = all(`${OUT} WHERE customer_id<>?`, c.id).filter((x) => samePlace(x, w));
  if (others.length) raise('shared_address', w.id, c.id, `Also used by customer ${[...new Set(others.map((x) => x.customer_id))].slice(0, 5).join(', ')}.`);
  if (one("SELECT 1 FROM fraud_alerts WHERE status='confirmed' AND customer_id=? AND ref<>?", c.id, w.id) || others.some((x) => one("SELECT 1 FROM fraud_alerts WHERE status='confirmed' AND customer_id=?", x.customer_id))) raise('known_fraud', w.id, c.id, 'This customer, or someone using the same address or bank account, has a confirmed fraud alert.');
  const change = one("SELECT kind,created FROM account_events WHERE customer_id=? AND kind IN ('reset','twofa_off','twofa_removed') AND created BETWEEN ? AND ? ORDER BY id DESC", c.id, ago(num('fraud_quiet_hours') * 36e5, at), w.created);
  if (change) raise('after_change', w.id, c.id, `${EVENTS[change.kind]} ${Math.max(1, Math.round((at - Date.parse(change.created)) / 36e5))} hour(s) before asking for the money.`);
  const wrong = one("SELECT count(*) n,min(created) first FROM account_events WHERE customer_id=? AND kind='fail' AND created BETWEEN ? AND ?", c.id, ago(864e5, at), w.created);
  if (wrong.n >= 5 && one("SELECT 1 FROM account_events e WHERE customer_id=? AND kind='login' AND created BETWEEN ? AND ? AND NOT EXISTS(SELECT 1 FROM account_events o WHERE o.customer_id=e.customer_id AND o.kind IN ('login','register') AND o.net=e.net AND o.created<?)", c.id, wrong.first, w.created, wrong.first)) raise('guessed_login', w.id, c.id, `${wrong.n} wrong passwords or codes in the day before, then a login from a place not seen before.`);
  const value = dollars(w.asset, w.amount);
  if (value === null) raise('no_price', w.id, c.id, `There is no price for ${w.asset.split(':')[0]} today.`);
  else if (value >= num('fraud_large_usd')) raise('large', w.id, c.id, `About ${usd(value)}.`);
  const arrived = deposits(ago(864e5, at)).filter((d) => d.customer_id === c.id && d.at <= w.created), came = arrived.filter((d) => d.asset === w.asset).reduce((a, d) => a + BigInt(d.amount), 0n);
  // Money that was converted on the way is compared by its value.
  const worth = convertedInto(c.id, w.asset, ago(864e5, at), w.created) ? arrived.reduce((a, d) => a + (dollars(d.asset, d.amount) || 0), 0) : 0;
  const small = value !== null && value < num('fraud_small_usd');
  if (!small && ((came > 0n && BigInt(w.amount) * 10n >= came * 8n) || (worth > 0 && value !== null && value >= worth * 0.8))) raise('in_and_out', w.id, c.id, 'It takes out most of what arrived in the day before.');
  const count = withdrawals(ago(864e5, at)).filter((x) => x.customer_id === c.id && x.created <= w.created).length;
  if (count > num('fraud_per_day')) raise('many_out', w.id, c.id, `${count} withdrawals in 24 hours.`);
  const age = (at - Date.parse(c.created)) / 864e5;
  if (!small && age < num('fraud_new_days')) raise('new_account', w.id, c.id, `The account was opened ${age < 1 ? 'less than a day' : `${Math.floor(age)} day(s)`} earlier.`);
}
/** Runs every minute. */
export function scan() {
  for (const w of withdrawals(ago(3 * 864e5))) checkWithdrawal(w);
  const today = now().slice(0, 10), day = ago(864e5), sums = new Map();
  for (const d of deposits(day)) sums.set(d.customer_id, (sums.get(d.customer_id) || 0) + 1);
  for (const [id, n] of sums) if (n >= 5) raise('many_in', `day:${today}:${id}`, id, `${n} deposits in 24 hours.`);
  for (const g of all("SELECT net,count(DISTINCT customer_id) n,group_concat(DISTINCT customer_id) ids,max(customer_id) last FROM account_events WHERE kind='register' AND net IS NOT NULL AND created>? GROUP BY net HAVING n>=3", day)) raise('many_accounts', `net:${today}:${g.net}`, g.last, `${g.n} accounts in 24 hours: customers ${g.ids.split(',').slice(0, 12).join(', ')}.`);
  for (const g of all("SELECT net,count(*) n,count(DISTINCT customer_id) people FROM account_events WHERE kind='fail' AND net IS NOT NULL AND created>? GROUP BY net HAVING n>=20", ago(36e5))) raise('guessing', `net:${today}:${g.net}`, null, `${g.n} wrong passwords in an hour from one place, on ${g.people} known account(s).`);
}
/** Login records are only useful while they are recent. */
export const forgetEvents = () => run('DELETE FROM account_events WHERE created<?', ago(90 * 864e5));

/**
 * Why this withdrawal must not be approved or paid now, or ''. The checks run again first, so a request seconds old is covered.
 * One serious alert holds it, and so do two lesser ones together. Call it outside a transaction, so that the alerts stay when the payment is refused.
 */
export function withdrawalHold(id) {
  const w = withdrawal(id);
  if (!w) return '';
  checkWithdrawal(w);
  const list = all("SELECT level,status FROM fraud_alerts WHERE ref=? AND status<>'cleared'", id);
  if (list.some((a) => a.status === 'confirmed')) return 'This withdrawal was confirmed as fraud. Reject it.';
  return list.some((a) => a.level === 'high') || list.length > 1 ? 'Fraud monitoring is holding this withdrawal. Someone must look at its alerts first, under Fraud monitoring.' : '';
}

const LIST = 'SELECT f.*,c.name,c.email,c.disabled,a.name who FROM fraud_alerts f LEFT JOIN customers c ON c.id=f.customer_id LEFT JOIN admins a ON a.id=f.admin_id';
export const openAlerts = () => all(`${LIST} WHERE f.status='open' ORDER BY f.level='high' DESC,f.id DESC LIMIT 200`);
export const decidedAlerts = () => all(`${LIST} WHERE f.status<>'open' ORDER BY f.decided DESC LIMIT 100`);
export const alertsOf = (customer) => all(`${LIST} WHERE f.customer_id=? ORDER BY f.id DESC LIMIT 50`, customer);
/** decision: 'cleared' or 'confirmed'. Returns what is wrong, or ''. */
export function decide(admin, id, decision, note, block = false) {
  const a = one('SELECT * FROM fraud_alerts WHERE id=?', Number(id) || 0), why = String(note || '').trim().slice(0, 1000);
  if (!a) return 'That alert was not found.';
  if (a.status !== 'open') return 'Someone has already decided that alert.';
  if (!['cleared', 'confirmed'].includes(decision)) return 'Choose what you decided.';
  if (why.length < 5) return 'Write what you checked. It is kept with the alert.';
  db.exec('SAVEPOINT fraud_decision');
  try {
    run('UPDATE fraud_alerts SET status=?,note=?,admin_id=?,decided=? WHERE id=?', decision, why, admin.id, now(), a.id);
    audit(admin, decision === 'cleared' ? 'Cleared a fraud alert' : 'Confirmed a fraud alert', `${a.id}: ${RULES[a.rule]?.[1] || a.rule}${a.customer_id ? `, customer ${a.customer_id}` : ''}`);
    if (decision === 'confirmed' && block && a.customer_id) { run('UPDATE customers SET disabled=1 WHERE id=?', a.customer_id); endAll('customer', a.customer_id); audit(admin, 'Blocked customer', `Customer ${a.customer_id}, fraud alert ${a.id}`); }
    db.exec('RELEASE fraud_decision');
  } catch (e) { db.exec('ROLLBACK TO fraud_decision; RELEASE fraud_decision'); throw e; }
  return '';
}
export function saveRules(admin, b) {
  const next = Object.entries(RULE_SETTINGS).map(([k, [label, min, max]]) => [k, label, Number(b[k]), min, max]);
  const bad = next.find(([k, , n, min, max]) => !String(b[k] ?? '').trim() || !Number.isInteger(n) || n < min || n > max);
  if (bad) return `${bad[1]}: enter a whole number from ${bad[3]} to ${bad[4]}.`;
  for (const [k, , n] of next) setSetting(k, n);
  audit(admin, 'Changed the fraud rules', next.map(([k, , n]) => `${k}=${n}`).join(', '));
  return '';
}
