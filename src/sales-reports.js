/**
 * The six reports of the sales department, and the totals of each day. Everything is counted from the records themselves.
 * A period begins and ends at midnight of the office, so a day is one day in every report. Practice records and practice adverts are never counted.
 * Four kinds of figures are kept apart and named on the page: recorded, entered by hand, estimates, and not known.
 */
import { all, one, run, now, setting } from './db.js';
import { wall, office, addDays, moment } from './worktime.js';
import { STAGES, FLOW, isManager } from './crm.js';
import { CHANNELS } from './sources.js';
import { isReal } from './ad-networks.js';
import { fromAtomic } from './ledger.js';
import { partnerWaits, partners } from './partners.js';

const wrong = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const startOf = (day) => moment(`${day}T00:00`, office()) || moment(`${day}T01:00`, office());
const dayOf = (iso) => wall(iso, office()).slice(0, 10);
const REAL = "NOT EXISTS(SELECT 1 FROM lead_facts f JOIN data_sources s ON s.id=f.terms_id WHERE f.person_id=p.id AND s.practice=1)";
/** from and to are days, both included. */
export function period(from, to) {
  const good = (d) => /^\d{4}-\d\d-\d\d$/.test(d || '') && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d; if (!good(from) || !good(to) || from > to) wrong('Choose a first and a last day.');
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1; if (days > 400) wrong('Choose at most 400 days.'); return { from, to, days, a: startOf(from), b: startOf(addDays(to, 1)) };
}
const median = (list) => { const l = [...list].sort((a, b) => a - b), m = l.length >> 1; return !l.length ? null : l.length % 2 ? l[m] : (l[m - 1] + l[m]) / 2; };
const inside = (p, t) => t >= p.a && t < p.b, tally = (list, key) => { const m = new Map(); for (const x of list) m.set(key(x), (m.get(key(x)) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1]); };
const QUALIFIED = FLOW.indexOf('qualified');

/** Every deal with when it first came, qualified and brought a customer. owner limits it to one salesperson. */
function deals(owner = null) {
  const list = all(`SELECT d.id,d.person_id,d.line,d.stage,d.owner_kind,d.owner_id,d.closed_why,d.stage_at,d.created,p.source,p.customer_id,p.inbound,(SELECT lead_id FROM crm_refs r WHERE r.deal_id=d.id ORDER BY lead_id LIMIT 1) lead FROM crm_deals d JOIN crm_people p ON p.id=d.person_id WHERE ${REAL} ${owner ? 'AND d.owner_id=?' : ''} ORDER BY d.id`, ...(owner ? [owner] : []));
  const moves = new Map(); for (const m of all('SELECT deal_id,was,stage,created FROM crm_moves ORDER BY created,id')) { if (!moves.has(m.deal_id)) moves.set(m.deal_id, []); moves.get(m.deal_id).push(m); }
  return list.map((d) => { const l = moves.get(d.id) || []; return { ...d, moves: l, qualified: l.find((m) => FLOW.indexOf(m.stage) >= QUALIFIED)?.created || null, won: l.find((m) => m.stage === 'customer')?.created || null, closed: l.findLast((m) => m.stage === 'closed')?.created || null }; });
}
/** One person is one customer, however many products, records or repeats there are. */
const customersIn = (list, p) => { const seen = new Map(); for (const d of list) if (d.won) { const k = d.customer_id ? `c${d.customer_id}` : `p${d.person_id}`; if (!seen.has(k) || seen.get(k).won > d.won) seen.set(k, d); } return [...seen.values()].filter((d) => inside(p, d.won)); };
const meetings = (p, owner) => [...all("SELECT 'meeting' kind,m.id,m.host,m.starts,m.status,m.deal_id,m.person_id FROM crm_meetings m JOIN crm_people p ON p.id=m.person_id WHERE m.starts>=? AND m.starts<? AND " + REAL, p.a, p.b), ...all('SELECT \'call\' kind,s.id,s.host,s.starts,s.status,r.deal_id,r.person_id FROM sales_calls s LEFT JOIN crm_refs r ON r.lead_id=s.lead_id WHERE s.starts>=? AND s.starts<?', p.a, p.b)].filter((m) => !owner || m.host === owner);
const nameOf = (id) => one('SELECT name FROM admins WHERE id=?', id)?.name || 'Someone who left';

// ---- 1. Pipeline
export function pipeline(p, owner = null) {
  const list = deals(owner), met = meetings(p, owner), leads = list.filter((d) => inside(p, d.created)), won = customersIn(list, p), stays = {};
  for (const d of list) for (const [i, m] of d.moves.entries()) { const next = d.moves.slice(i + 1).find((x) => x.stage !== m.stage); if (next && inside(p, next.created)) (stays[m.stage] ||= []).push((Date.parse(next.created) - Date.parse(m.created)) / 864e5); }
  const row = (part) => ({ leads: part.filter((d) => inside(p, d.created)).length, qualified: part.filter((d) => d.qualified && inside(p, d.qualified)).length, meetings: met.filter((m) => m.status === 'done' && part.some((d) => d.id === m.deal_id)).length, customers: customersIn(part, p).length });
  const by = (key) => [...new Set(list.map(key))].map((k) => ({ key: k, ...row(list.filter((d) => key(d) === k)) })).filter((r) => r.leads || r.qualified || r.meetings || r.customers).sort((a, b) => b.customers - a.customers || b.leads - a.leads);
  return {
    totals: { leads: leads.length, qualified: list.filter((d) => d.qualified && inside(p, d.qualified)).length, meetings: met.filter((m) => m.status === 'done').length, customers: won.length, closed: list.filter((d) => d.closed && d.stage === 'closed' && inside(p, d.closed)).length },
    stages: Object.keys(STAGES).map((s) => ({ stage: s, now: list.filter((d) => d.stage === s).length, came: list.filter((d) => d.moves.some((m) => m.stage === s && inside(p, m.created))).length, days: median(stays[s] || []) })),
    sources: by((d) => d.source || 'Not known'), people: by((d) => (d.owner_kind === 'person' ? nameOf(d.owner_id) : d.owner_kind === 'ai' ? 'AI' : 'Nobody yet')),
    reasons: tally(list.filter((d) => d.stage === 'closed' && d.closed && inside(p, d.closed)), (d) => d.closed_why || 'No reason noted').slice(0, 20),
  };
}

// ---- 2. Speed
export function speed(p, owner = null) {
  const first = all(`WITH q AS (SELECT t.id,min(m.id) mid,min(m.created) asked FROM tickets t JOIN inbox i ON i.ticket_id=t.id JOIN messages m ON m.ticket_id=t.id AND m.author='customer' AND m.intake=0 LEFT JOIN crm_deals d ON d.id=i.deal_id WHERE i.sales=1 AND i.label<>'stop' ${owner ? 'AND (t.assigned=? OR d.owner_id=?)' : ''} GROUP BY t.id)
    SELECT q.id,q.asked,a.created said,a.author by_ FROM q LEFT JOIN messages a ON a.id=(SELECT min(x.id) FROM messages x WHERE x.ticket_id=q.id AND x.author IN ('agent','ai') AND x.id>q.mid)`, ...(owner ? [owner, owner] : [])).filter((x) => inside(p, x.asked));
  const took = (l) => l.filter((x) => x.said).map((x) => (Date.parse(x.said) - Date.parse(x.asked)) / 60e3), hours = Number(setting('inbox_hours')) || 4, t = took(first), mine = owner ? ' AND coalesce(t.owner,d.owner_id)=?' : '', who = owner ? [owner] : [], met = meetings(p, owner);
  const due = all(`SELECT t.due,t.done FROM crm_tasks t LEFT JOIN crm_deals d ON d.id=t.deal_id WHERE t.due>=? AND t.due<? AND t.due<=?${mine}`, p.a, p.b, now(), ...who);
  return {
    asked: first.length, answered: t.length, waiting: first.length - t.length, median: median(t), person: median(took(first.filter((x) => x.by_ === 'agent'))), ai: median(took(first.filter((x) => x.by_ === 'ai'))), hours, intime: t.filter((m) => m <= hours * 60).length,
    due: due.length, late: due.filter((x) => !x.done || dayOf(x.done) > dayOf(x.due)).length, overdue: one(`SELECT count(*) n FROM crm_tasks t LEFT JOIN crm_deals d ON d.id=t.deal_id WHERE t.done IS NULL AND t.due<?${mine}`, startOf(dayOf(now())), ...who).n,
    held: met.filter((m) => m.status === 'done').length, missed: met.filter((m) => m.status === 'missed').length, cancelled: met.filter((m) => m.status === 'cancelled').length, unsettled: met.filter((m) => m.status === 'booked' && m.starts < now()).length,
  };
}

// ---- 3. Channels
const AD = { google: 'google_ads', meta: 'meta_ads' };
/** The part of a month's amount that falls into the period. Whole days, because nobody types in more than a month. */
function typedIn(p) {
  const out = {}; for (const x of all('SELECT * FROM sales_spend WHERE month BETWEEN ? AND ?', p.from.slice(0, 7), p.to.slice(0, 7))) { const first = `${x.month}-01`, next = new Date(Date.UTC(+x.month.slice(0, 4), +x.month.slice(5), 1)).toISOString().slice(0, 10), size = (Date.parse(next) - Date.parse(first)) / 864e5, a = p.from > first ? p.from : first, b = addDays(p.to, 1) < next ? addDays(p.to, 1) : next; out[x.channel] = (out[x.channel] || 0) + x.amount * Math.max(0, (Date.parse(b) - Date.parse(a)) / 864e5) / size; }
  return out;
}
export function channels(p) {
  const list = deals(), typed = typedIn(p), ads = {}, touches = new Map(), at = (k, t) => { if (!touches.has(k)) touches.set(k, []); touches.get(k).push(t); };
  for (const x of all('SELECT c.network,s.spent FROM ad_spend s JOIN ad_campaigns c ON c.id=s.campaign_id WHERE s.day BETWEEN ? AND ?', p.from, p.to)) if (isReal(x.network)) ads[AD[x.network] || 'ads'] = (ads[AD[x.network] || 'ads'] || 0) + x.spent / 100;
  // The touch of a new customer repeats an earlier channel, so it is no contact of its own.
  for (const t of all("SELECT channel,customer_id,lead_id,created FROM sales_touches WHERE kind<>'customer' ORDER BY created,id")) { if (t.lead_id) at(`l${t.lead_id}`, t); if (t.customer_id) at(`c${t.customer_id}`, t); }
  const leadChannel = new Map(all('SELECT id,channel FROM sales_leads').map((l) => [l.id, l.channel]));
  const reach = (d, last) => { const l = [...(touches.get(`l${d.lead}`) || []), ...(d.customer_id ? touches.get(`c${d.customer_id}`) || [] : [])].filter((t) => !d.won || t.created <= d.won).sort((a, b) => (a.created < b.created ? -1 : 1)); return (last ? l.at(-1)?.channel : l[0]?.channel) || leadChannel.get(d.lead) || (/partner/i.test(d.source || '') ? 'partner' : 'ours'); };
  const held = meetings(p).filter((m) => m.status === 'done'), won = customersIn(list, p), rows = [...Object.keys(CHANNELS), 'ours'].map((c) => {
    const side = (last) => { const mine = list.filter((d) => reach(d, last) === c), ids = new Set(mine.map((d) => d.id)); return { leads: mine.filter((d) => inside(p, d.created)).length, qualified: mine.filter((d) => d.qualified && inside(p, d.qualified)).length, meetings: held.filter((m) => ids.has(m.deal_id)).length, customers: won.filter((d) => ids.has(d.id)).length }; };
    // What a network reported counts before what somebody typed in for the same channel, so nothing counts twice.
    const cost = ads[c] ?? typed[c] ?? null, basis = c in ads ? 'reported' : c in typed ? 'typed' : ''; const first = side(false), last = side(true), per = (n) => (cost === null || !n ? null : cost / n);
    return { channel: c, name: CHANNELS[c] || 'Not known, or added by us', cost, basis, first, last, per: Object.fromEntries(Object.keys(first).map((k) => [k, { first: per(first[k]), last: per(last[k]) }])) };
  }).filter((r) => r.cost !== null || Object.values(r.first).some(Boolean) || Object.values(r.last).some(Boolean));
  const sum = (sql, ...a) => one(sql, ...a).n || 0, simulated = setting('phone_supplier') === 'simulated';
  return { rows, other: { phone: simulated ? null : sum('SELECT sum(amount) n FROM phone_costs WHERE created>=? AND created<?', p.a, p.b), ai: sum('SELECT sum(cost)/100 n FROM ai_usage WHERE role IS NOT NULL AND created>=? AND created<?', p.a, p.b), credits: sum("SELECT sum(l.credits) n FROM lead_calls l JOIN data_sources s ON s.id=l.terms_id WHERE s.practice=0 AND l.state<>'failed' AND l.at>=? AND l.at<?", p.a, p.b) } };
}

// ---- 4. AI and people
export function aiAndPeople(p) {
  const drafts = all('SELECT source,mode,state,count(*) n FROM ai_drafts WHERE created>=? AND created<? GROUP BY source,mode,state', p.a, p.b), ideas = all("SELECT role,mode,state,count(*) n FROM ai_proposals WHERE run_id IS NOT NULL AND created>=? AND created<? GROUP BY role,mode,state", p.a, p.b), n = (l, f) => l.filter(f).reduce((a, x) => a + x.n, 0);
  const modes = ['assisted', 'ai', 'manual'].map((mode) => { const d = drafts.filter((x) => x.mode === mode), i = ideas.filter((x) => x.mode === mode); return { mode, unchanged: n(d, (x) => x.state === 'unchanged') + n(i, (x) => x.state === 'accepted'), edited: n(d, (x) => x.state === 'edited') + n(i, (x) => x.state === 'edited'), refused: n(d, (x) => x.state === 'unused') + n(i, (x) => x.state === 'refused'), open: n(d, (x) => ['open', 'stale'].includes(x.state)) + n(i, (x) => ['open', 'expired'].includes(x.state)), alone: n(i, (x) => x.state === 'done') + (mode === 'ai' ? one("SELECT count(*) n FROM outreach_items WHERE actor_kind='ai' AND state='sent' AND sent>=? AND sent<?", p.a, p.b).n : 0) }; });
  const hand = (k) => one('SELECT count(*) n FROM ai_handovers WHERE kind=? AND created>=? AND created<?', k, p.a, p.b).n, cost = all("SELECT u.role,count(*) asked,sum(u.cost) cents,sum(u.cost IS NULL) unpriced FROM ai_usage u WHERE u.role IS NOT NULL AND u.created>=? AND u.created<? GROUP BY u.role", p.a, p.b);
  const roles = cost.map((c) => { const good = n(ideas, (x) => x.role === c.role && ['accepted', 'edited', 'done'].includes(x.state)); return { ...c, good, per: good && !c.unpriced ? c.cents / good : null }; });
  return { modes, roles, wrong: one('SELECT count(*) n FROM ai_wrong WHERE created>=? AND created<?', p.a, p.b).n, conversations: hand('conversation'), deals: hand('deal'), refusedByCode: one("SELECT count(*) n FROM ai_runs WHERE result='refused' AND mode<>'test' AND created>=? AND created<?", p.a, p.b).n, failed: one("SELECT count(*) n FROM ai_runs WHERE result='failed' AND created>=? AND created<?", p.a, p.b).n };
}

// ---- 5. Safety
export function ending(days = 30, at = now()) {
  const today = at.slice(0, 10), last = addDays(today, days), out = [], add = (kind, name, when, link) => { if (when && when.slice(0, 10) >= today && when.slice(0, 10) <= last) out.push({ kind, name, when: when.slice(0, 10), link }); };
  for (const x of all("SELECT * FROM licences WHERE state='active'")) add('Licence', `${x.country}, ${x.regulator} ${x.number}`, x.expires, '/admin/licences'); for (const x of all("SELECT * FROM legal_approvals WHERE state='confirmed' AND effect='allow'")) add('Legal approval', `Rule ${x.rule}, version ${x.version}`, x.valid_to, '/admin/approvals');
  for (const x of all("SELECT * FROM data_sources WHERE state='confirmed' AND practice=0")) add('Supplier terms', x.name, x.valid_to, '/admin/supplier-terms'); for (const x of all("SELECT * FROM channel_permits WHERE state='confirmed'")) add('Supplier permission', x.supplier, x.valid_to, '/admin/phone/settings');
  for (const x of all("SELECT * FROM network_rules WHERE state='confirmed'")) add('Network rule', x.network, x.valid_to, '/admin/adverts'); for (const x of partners()) if (!partnerWaits(x)) { add('Partner licence', x.name, x.expires, '/admin/leads/partners'); add('Partner check', x.name, new Date(Date.parse(x.checked) + 365 * 864e5).toISOString(), '/admin/leads/partners'); }
  return out.sort((a, b) => (a.when < b.when ? -1 : 1));
}
export function safety(p) {
  const log = all("SELECT reasons,item_id,deal_id,channel FROM outreach_log WHERE outcome='blocked' AND action IN ('prepare','send') AND at>=? AND at<? ORDER BY id", p.a, p.b), by = new Map(), seen = new Set();
  // A message that is tried again and again counts once for each reason.
  for (const l of log) for (const r of JSON.parse(l.reasons)) { const k = `${r.code} ${l.item_id || `${l.deal_id} ${l.channel}`}`; if (seen.has(k)) continue; seen.add(k); const x = by.get(r.code) || { code: r.code, reason: r.reason, n: 0 }; x.n++; by.set(r.code, x); }
  const marks = Object.fromEntries(all('SELECT kind,count(*) n FROM campaign_marks WHERE created>=? AND created<? GROUP BY kind', p.a, p.b).map((x) => [x.kind, x.n])), n = (sql, ...a) => one(sql, ...a).n;
  return {
    blocked: new Set(log.map((l) => l.item_id || `${l.deal_id} ${l.channel}`)).size, reasons: [...by.values()].sort((a, b) => b.n - a.n), optouts: n("SELECT count(DISTINCT person_id) n FROM outreach_log WHERE action='opt-out' AND at>=? AND at<?", p.a, p.b), complaints: n("SELECT count(*) n FROM tickets WHERE category='complaint' AND created>=? AND created<?", p.a, p.b), bounces: marks.bounced || 0, spam: marks.complained || 0, sent: n("SELECT count(*) n FROM outreach_items WHERE state='sent' AND sent>=? AND sent<?", p.a, p.b), unsure: n("SELECT count(*) n FROM outreach_items WHERE state='unknown'"),
    noconsent: n(`SELECT count(*) n FROM crm_deals d JOIN crm_people p ON p.id=d.person_id WHERE d.stage NOT IN ('customer','closed') AND p.opted_out IS NULL AND NOT EXISTS(SELECT 1 FROM consents c WHERE c.person_id=p.id AND c.withdrawn IS NULL AND c.purpose=d.line) AND ${REAL}`), ending: ending(),
  };
}

// ---- 6. Money. Only from the ledger, beside what customers ask for and complain about.
export function money(p) {
  const list = (rows) => { const m = new Map(); for (const x of rows) { const y = m.get(x.asset) || { asset: x.asset, n: 0, atomic: 0n, usd: 0, unpriced: 0 }; y.n++; y.atomic += BigInt(x.atomic); if (x.usd == null) y.unpriced++; else y.usd += Number(fromAtomic(x.asset, x.atomic)) * Number(x.usd); m.set(x.asset, y); } return [...m.values()].map((y) => ({ ...y, amount: fromAtomic(y.asset, y.atomic), atomic: String(y.atomic) })); };
  const entries = (kinds, bucket) => all(`SELECT j.kind,a.asset,e.delta atomic,q.usd FROM money_journal j JOIN money_entries e ON e.journal_id=j.id JOIN money_accounts a ON a.id=e.account_id LEFT JOIN money_prices q ON q.journal_id=j.id WHERE j.posted=1 AND j.created>=? AND j.created<? AND j.kind IN (${kinds.map(() => '?').join(',')}) AND a.owner_id IS NULL AND a.bucket=?`, p.a, p.b, ...kinds, bucket).map((x) => ({ ...x, atomic: x.atomic.replace('-', '') }));
  const real = new Set(all("SELECT customer_id id FROM money_deposits WHERE credit='credited' UNION SELECT customer_id FROM money_loans WHERE start_day IS NOT NULL").map((x) => x.id)), counted = all("SELECT customer_id,lead_id,created FROM sales_touches WHERE kind='customer'"), fresh = counted.filter((t) => inside(p, t.created)), ids = new Set(counted.map((t) => t.customer_id));
  return {
    deposits: list(entries(['deposit'], 'outside')), withdrawals: list(entries(['withdrawal'], 'outside')), loans: list(entries(['loan'], 'loans')),
    asked: list(all('SELECT asset,atomic_amount atomic,NULL usd FROM money_payouts WHERE created>=? AND created<?', p.a, p.b)), people: one('SELECT count(DISTINCT customer_id) n FROM money_payouts WHERE created>=? AND created<?', p.a, p.b).n,
    customers: fresh.length, recorded: fresh.filter((t) => real.has(t.customer_id)).length, byHand: fresh.filter((t) => !real.has(t.customer_id)).length,
    complaints: one("SELECT count(*) n FROM tickets WHERE category='complaint' AND created>=? AND created<?", p.a, p.b).n,
    // Everyone with a credited deposit or a loan is counted once, and nobody else unless a person said so.
    check: { ledger: real.size, counted: [...real].filter((x) => ids.has(x)).length, missing: [...real].filter((x) => !ids.has(x)), byHand: counted.filter((t) => !real.has(t.customer_id)).length },
  };
}
/** What usually came of deals that got as far, over the last half year. An estimate, never shown to customers, and nothing at all while there is too little to go on. */
export const ENOUGH = 20;
export function forecast() {
  const list = deals(), since = new Date(Date.now() - 180 * 864e5).toISOString(), over = list.filter((d) => ['customer', 'closed'].includes(d.stage) && (d.won || d.closed || d.stage_at) >= since), open = list.filter((d) => !['customer', 'closed'].includes(d.stage)); if (over.length < ENOUGH) return { finished: over.length, enough: false };
  const got = (d) => Math.max(0, ...d.moves.map((m) => FLOW.indexOf(m.stage)));
  const rows = FLOW.filter((s) => s !== 'customer').map((s) => { const i = FLOW.indexOf(s), l = over.filter((d) => got(d) >= i), share = l.length ? l.filter((d) => d.won).length / l.length : 0, n = open.filter((d) => d.stage === s).length; return { stage: s, open: n, share, expected: n * share }; });
  return { finished: over.length, enough: true, rows, expected: rows.reduce((a, r) => a + r.expected, 0) };
}

// ---- The totals of each day, kept also when a record is deleted later
export function dayTotals(day) {
  const p = period(day, day), a = pipeline(p).totals, s = speed(p), z = safety(p), x = aiAndPeople(p);
  return { leads: a.leads, qualified: a.qualified, meetings: a.meetings, customers: a.customers, closed: a.closed, asked: s.asked, sent: z.sent, blocked: z.blocked, optouts: z.optouts, complaints: z.complaints, bounces: z.bounces, assisted: x.modes[0].unchanged + x.modes[0].edited, alone: x.modes[1].alone, ai_cents: Math.round(x.roles.reduce((n, r) => n + (r.cents || 0), 0) * 100) / 100 };
}
export const DAY_NAMES = { leads: 'New leads', qualified: 'Qualified', meetings: 'Meetings held', customers: 'New customers', closed: 'Closed', asked: 'Conversations started', sent: 'Messages sent', blocked: 'Messages blocked', optouts: 'Opt-outs', complaints: 'Complaints', bounces: 'Bounces', assisted: 'AI drafts used', alone: 'Done by AI', ai_cents: 'AI cost, US cents' };
export function saveDay(day) { if (startOf(addDays(day, 1)) > now()) wrong('That day is not over yet.', 409); run('INSERT INTO sales_days VALUES(?,?,?) ON CONFLICT DO NOTHING', day, JSON.stringify(dayTotals(day)), now()); }
export const daysIn = (p) => all('SELECT * FROM sales_days WHERE day BETWEEN ? AND ? ORDER BY day', p.from, p.to).map((x) => ({ day: x.day, ...JSON.parse(x.data) }));

/** Who may see which report. Salespeople see their own figures. Amounts of money are for managers. */
export const REPORTS = { pipeline: 'Pipeline', speed: 'Speed', channels: 'Channels', ai: 'AI and people', safety: 'Safety', money: 'Money', days: 'Day by day' };
export const maySee = (a, r) => isManager(a) || ({ pipeline: ['sales', 'content', 'ads'], speed: ['sales'], channels: ['content', 'ads'], ai: [], safety: ['rules'], money: [], days: ['rules'] }[r] || []).some((x) => a.can(x));
/** The salesperson whose figures alone they see, or null for all. Marketing sees totals, and never a name. */
export const only = (a) => (isManager(a) || !a.can('sales') ? null : a.id);
