/**
 * Who may use money services, and which movements a person has to look at first.
 * Names are compared at sign-up, when identity details change, and again whenever a list changes.
 * Nothing here tells a customer that a list was matched: they only see that a check is still going on.
 */
import { all, one, run, now, setting, setSetting, audit } from './db.js';
import { queue } from './mail.js';
import { SITE_URL } from './env.js';
import { report } from './health.js';
import { searchNames, searchWallet, listsReady, refreshLists, plainName, sources, SOURCES } from './sanctions.js';
import { sign } from './security.js';
import { currentCase, caseDetails, caseValidity, expireCases, legalReviewer } from './verification.js';

const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const reviewer = (id) => { if (!legalReviewer(id)) fail('Designated compliance reviewer with two-step login required.', 403); return one('SELECT id,name FROM admins WHERE id=?', id); };
/** Tells the team that something waits, with no name or reason in the email. */
function alertTeam(what) {
  const to = setting('alert_email');
  if (to) queue(to, 'A compliance check needs a person', `${what}\n\n[Open compliance checks](${SITE_URL}/admin/compliance)`);
}

// ---- People and companies against the lists
/** Every name behind an account: the holder, the company, its directors and its owners. */
export function subjects(customer) {
  const c = one('SELECT * FROM customers WHERE id=?', customer);
  if (!c) return [];
  const k = currentCase(customer), d = k && caseDetails(k.id), year = (x) => Number(String(x || '').slice(0, 4)) || null;
  const out = [{ name: c.name, born: null, kind: 'person' }, ...(c.company ? [{ name: c.company, born: null, kind: 'other' }] : [])];
  if (d) {
    out.push({ name: `${d.first_names} ${d.last_name}`, born: year(d.born), kind: 'person' });
    if (d.other_names) out.push(...d.other_names.split(',').map((name) => ({ name, born: year(d.born), kind: 'person' })));
    if (d.company_name) out.push({ name: d.company_name, born: null, kind: 'other' });
    out.push(...(d.people || []).map((p) => ({ name: p.name, born: year(p.born), kind: 'person' })));
  }
  const seen = new Set();
  // The same name with a birth year says more than without one, so it is compared once, with the year.
  const dated = new Set(out.filter((x) => x.born).map((x) => plainName(x.name)));
  return out.filter((x) => x.born || !dated.has(plainName(x.name))).map((x) => ({ ...x, key: `${plainName(x.name)}|${x.born || ''}` })).filter((x) => !seen.has(x.key) && seen.add(x.key));
}
/** Compares every name with every list. A match someone has already judged is not raised again. */
export function screenCustomer(id) {
  const list = subjects(id); let added = 0;
  if (!list.length) return { complete: false, added };
  // A name with no Latin letters cannot be compared, so it does not count as checked.
  const complete = listsReady() && list.every((s) => plainName(s.name));
  // An undecided match from before the birth year was known is replaced by the comparison below.
  for (const s of list) if (s.born) run("DELETE FROM screen_hits WHERE customer_id=? AND subject_key=? AND status='open'", id, `${plainName(s.name)}|`);
  for (const s of list) for (const x of searchNames(s.name, s)) {
    added += run('INSERT OR IGNORE INTO screen_hits(customer_id,subject,subject_key,source,ref,listed,programme,score,why,created) VALUES(?,?,?,?,?,?,?,?,?,?)', id, s.name, s.key, x.source, x.ref, x.listed, x.programme, x.score,
      x.other ? `Birth year on the list: ${x.years.join(', ')}. The customer gave ${s.born}.` : s.born && x.years.length ? 'The birth year fits as well.' : 'No birth year to compare.', now()).changes;
  }
  run('INSERT INTO screen_runs VALUES(?,?,?,?) ON CONFLICT(customer_id) DO UPDATE SET at=excluded.at,names=excluded.names,complete=excluded.complete', id, now(), list.length, complete ? 1 : 0);
  if (added) alertTeam('A name may match a sanctions list.');
  return { complete, added };
}
/** For the moment after registration, where a problem here must not stop the sign-up. */
export const screenSoon = (id) => setImmediate(() => { try { screenCustomer(id); } catch (e) { report('sanctions', e); } });
export async function screenEveryone() {
  for (const { id } of all('SELECT id FROM customers ORDER BY id')) { screenCustomer(id); await new Promise((r) => setImmediate(r)); }
}
export const hits = (customer) => all("SELECT * FROM screen_hits WHERE customer_id=? ORDER BY status='open' DESC,score DESC,id", customer);
export const openHits = () => all("SELECT h.*,c.name,c.company,c.email FROM screen_hits h JOIN customers c ON c.id=h.customer_id WHERE h.status='open' ORDER BY h.score DESC,h.id LIMIT 200");
const matched = (id, states = "'open','true'") => !!one(`SELECT 1 FROM screen_hits WHERE customer_id=? AND status IN (${states})`, id);
/** Whether the names on this account have been compared with current lists and every match has been judged. */
export function screeningPassed(id) {
  const r = one('SELECT * FROM screen_runs WHERE customer_id=?', id);
  return !!r?.complete && listsReady() && !matched(id);
}
export function decideHit(admin, id, decision, note) {
  const who = reviewer(admin), text = String(note || '').trim().slice(0, 1000), x = one('SELECT * FROM screen_hits WHERE id=?', id);
  if (!x) fail('That match was not found.', 404);
  if (!['false', 'true'].includes(decision)) fail('Choose whether it is the same person.');
  if (text.length < 5) fail('Write how you decided. It is kept as evidence.');
  if (x.status === 'true') fail('This was confirmed as a match. Ask your lawyer before changing it.', 409);
  run('UPDATE screen_hits SET status=?,decided_by=?,note=?,decided=? WHERE id=?', decision, admin, text, now(), id);
  audit(who, decision === 'true' ? 'Confirmed a sanctions match' : 'Ruled out a sanctions match', `Customer ${x.customer_id}, ${SOURCES[x.source]?.name || x.source} ${x.ref}`);
}

// ---- Who may use money services
/** An approved identity check that has not run out, and no possible sanctions match waiting. */
export function cleared(id) {
  const c = one('SELECT verified,totp,disabled FROM customers WHERE id=?', id), k = currentCase(id);
  return !!(c?.verified && c.totp && !c.disabled && k?.status === 'approved' && caseValidity(k.id).valid_until > now() && !matched(id));
}
/** For every step that brings money in, invests it or lends it. Taking your own money out and repaying a loan stay possible without it. */
export const identified = (id) => { if (!cleared(id)) fail('Finish your identity check first. You find it in the menu of your account.', 403); };

// ---- Movements of money
export const limits = () => ({ large: Number(setting('check_large')) || 10000, day: Number(setting('check_day')) || 20000, count: Number(setting('check_count')) || 5 });
export function saveLimits(admin, b) {
  const who = reviewer(admin), v = ['large', 'day', 'count'].map((k) => Math.round(Number(b[k])));
  if (v.some((n) => !(n >= 1 && n <= 1e9))) fail('Enter whole numbers above zero.');
  ['check_large', 'check_day', 'check_count'].forEach((k, i) => setSetting(k, v[i]));
  audit(who, 'Changed transaction check levels', `One: $${v[0]}, one day: $${v[1]}, number a day: ${v[2]}`);
}
// ---- Bank accounts that money is sent to
/** The account number is encrypted elsewhere. Here it is only a fingerprint, which is enough to see that two customers use the same one. */
const accountKey = (p) => `bank:${sign(`account|${String(p.account).replace(/\W/g, '').toUpperCase()}|${String(p.swift || p.code || '').replace(/\W/g, '').toUpperCase().slice(0, 8)}`)}`;
export const isAccountKey = (a) => String(a || '').startsWith('bank:');
const payeeMatches = (p) => [[p.holder, 'account holder'], [p.bank, 'bank']].flatMap(([name, what]) => { const x = searchNames(name)[0]; return x ? [`The ${what} "${name}" may be ${x.listed}, on the ${SOURCES[x.source]?.name || x.source} list (${x.ref}).`] : []; });
/** Whether the holder is the customer, their company or a name they gave us. Word order and missing middle names do not matter. */
function ownAccount(customer, holder) {
  const words = (s) => plainName(s).split(' ').filter(Boolean), h = words(holder);
  return subjects(customer).some((s) => { const w = words(s.name), [few, many] = w.length < h.length ? [w, h] : [h, w]; return few.length > 0 && (few.length > 1 || many.length === 1) && few.every((x) => many.includes(x)); });
}
export const transactionCheck = (ref) => { const x = one('SELECT * FROM tx_checks WHERE ref=?', String(ref)); return x && { ...x, reasons: JSON.parse(x.reasons) }; };
/**
 * Records one check for one movement and says whether it can go on. Asking again with the same ref returns the first answer.
 * It only reads and adds a row, so it can run inside another transaction.
 */
export function checkTransaction({ customer, kind, ref, asset = '', usd = null, address = null, payee = null }) {
  const old = transactionCheck(ref);
  if (payee) address = accountKey(payee);
  if (old) {
    // A bank or its customer can be listed after the first look, so a payment that is not decided yet is compared again.
    const late = payee && old.state === 'clear' ? payeeMatches(payee) : [];
    if (late.length) { run("UPDATE tx_checks SET state='review',reasons=? WHERE ref=?", JSON.stringify(late), old.ref); alertTeam('A payment needs to be looked at.'); }
    return late.length ? transactionCheck(ref) : old;
  }
  const why = [], l = limits(), day = new Date(Date.now() - 864e5).toISOString(), k = currentCase(customer);
  const same = one("SELECT count(*) n,coalesce(sum(usd),0) usd FROM tx_checks WHERE customer_id=? AND kind=? AND created>? AND state<>'refused'", customer, kind, day);
  const cash = (n) => `$${Math.round(n).toLocaleString('en-US')}`;
  let state = 'clear';
  if (!cleared(customer)) why.push('The customer has no current approved identity check, or a possible sanctions match is waiting.');
  if (!listsReady()) why.push('The sanctions lists have not been read in the last seven days.');
  if (usd === null || !Number.isFinite(usd)) why.push('There was no market price, so the value is not known.');
  else {
    if (usd >= l.large) why.push(`A single amount of ${cash(l.large)} or more.`);
    else if (same.usd + usd >= l.day) why.push(`${cash(l.day)} or more in 24 hours.`);
  }
  if (same.n + 1 > l.count) why.push(`More than ${l.count} in 24 hours.`);
  if (one("SELECT 1 FROM tx_checks WHERE customer_id=? AND state='refused'", customer)) why.push('An earlier payment by this customer was refused or kept as a concern.');
  if (k && caseValidity(k.id).risk === 'high') why.push('The customer is rated high risk.');
  if (kind === 'withdrawal') {
    const paidIn = one("SELECT coalesce(sum(usd),0) usd FROM tx_checks WHERE customer_id=? AND kind='deposit' AND created>?", customer, day).usd;
    if (usd >= 1000 && paidIn > 0 && usd >= paidIn * 0.8) why.push('Most of what was paid in during the last 24 hours is leaving again.');
    if (address && one('SELECT 1 FROM tx_checks WHERE address=? AND customer_id<>?', address, customer)) why.push(`Another customer has used the same ${payee ? 'bank account' : 'address'}.`);
    if (payee) why.push(...payeeMatches(payee), ...(ownAccount(customer, payee.holder) ? [] : [`The bank account belongs to ${payee.holder}, which is not a name on this customer account.`]));
  }
  if (why.length) state = 'review';
  if (matched(customer, "'true'")) { state = 'blocked'; why.unshift('A sanctions match on this customer was confirmed.'); }
  for (const x of address ? searchWallet(address) : []) { state = 'blocked'; why.unshift(`The address belongs to ${x.listed}, on the ${SOURCES[x.source]?.name || x.source} list (${x.ref}).`); }
  run('INSERT INTO tx_checks(ref,customer_id,kind,asset,usd,address,state,reasons,created) VALUES(?,?,?,?,?,?,?,?,?)', String(ref), customer, kind, asset, Number.isFinite(usd) ? usd : null, address, state, JSON.stringify(why), now());
  if (state !== 'clear') alertTeam('A payment needs to be looked at.');
  return transactionCheck(ref);
}
/** Whether a movement can go ahead now. The lists and the customer are looked at again, because days may have passed. */
export function transactionClear(ref) {
  const x = transactionCheck(ref);
  return !!x && ['clear', 'released'].includes(x.state) && !matched(x.customer_id) && !(x.address && searchWallet(x.address).length);
}
export function decideTransaction(admin, ref, decision, note) {
  const who = reviewer(admin), x = transactionCheck(ref), text = String(note || '').trim().slice(0, 1000);
  if (!x) fail('That check was not found.', 404);
  if (!['released', 'refused'].includes(decision)) fail('Choose what to do.');
  if (!['review', 'blocked'].includes(x.state)) fail('That check has already been dealt with.', 409);
  if (decision === 'released' && (x.state === 'blocked' || (x.address && searchWallet(x.address).length))) fail('A payment to or for someone on a sanctions list cannot be released. Refuse it and ask your lawyer what to report.', 409);
  if (decision === 'released' && matched(x.customer_id)) fail('Decide the possible sanctions match on this customer first.', 409);
  if (text.length < 5) fail('Write how you decided. It is kept as evidence.');
  run('UPDATE tx_checks SET state=?,decided_by=?,note=?,decided=? WHERE ref=?', decision, admin, text, now(), x.ref);
  audit(who, decision === 'released' ? 'Released a payment after review' : 'Refused a payment after review', `${x.kind} ${x.ref}`);
}
const TX = 'SELECT t.*,c.name,c.company,c.email FROM tx_checks t JOIN customers c ON c.id=t.customer_id';
const parsed = (l) => l.map((x) => ({ ...x, reasons: JSON.parse(x.reasons) }));
export const openTransactions = () => parsed(all(`${TX} WHERE t.state IN ('review','blocked') ORDER BY t.created LIMIT 200`));
export const decidedTransactions = () => parsed(all(`${TX} WHERE t.state IN ('released','refused') ORDER BY t.decided DESC LIMIT 50`));
export const WAITING = "SELECT (SELECT count(*) FROM screen_hits WHERE status='open')+(SELECT count(*) FROM tx_checks WHERE state IN ('review','blocked')) n";

// ---- Every hour
let busy = false;
/** Reads the lists once a day, or every hour after a failure, and looks at every customer again when a list changed. */
export async function complianceDue(read) {
  if (busy) return;
  busy = true;
  try {
    expireCases();
    const due = sources().some((s) => !s.fetched || Date.now() - Date.parse(s.fetched) > 20 * 36e5), was = listsReady();
    const changed = due && await refreshLists(...(read ? [read] : []));
    if (changed || (listsReady() && (!was || one('SELECT 1 FROM customers c LEFT JOIN screen_runs r ON r.customer_id=c.id WHERE r.complete IS NULL OR r.complete=0')))) await screenEveryone();
  } finally { busy = false; }
}
