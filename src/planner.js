/**
 * The plan for each working day: what every salesperson does first, and who could take the deals that nobody handles. Plain rules, so it works while every AI is off.
 * It only points at records. A line is done when the record says so, for example when the message is answered.
 */
import { all, one, run, now, setting, setSetting, audit } from './db.js';
import { wall, office, weekday, addDays, moment } from './worktime.js';
import { define, addJob, getJob, forgetJobs } from './jobs.js';
import { modeFor } from './outreach-gate.js';
import { productName } from './approvals.js';
import { roleWaits } from './ai-roles.js';
import { suggest, askSoon } from './sales-ai.js';
import { active } from './ownership.js';
import { saveDay } from './sales-reports.js';
import { on } from './signals.js';
import * as C from './crm.js';

const wrong = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
export const today = () => wall(now(), office()).slice(0, 10);
/** The moment a day begins at the office. Where the clocks skip midnight, it begins an hour later. */
export const startOf = (day) => moment(`${day}T00:00`, office()) || moment(`${day}T01:00`, office());
export const PKINDS = { meeting: 'Meeting', answer: 'Answer', approve: 'Approve an email', task: 'Follow-up', suggestion: 'Decide about a suggestion', stuck: 'Stands still' };
const OPEN = "d.stage NOT IN ('customer','closed')", FREE = 'p.opted_out IS NULL AND p.paused IS NULL', stuckDays = () => Math.max(1, Number(setting('stuck_days')) || 7);
/** Who sells: may use the sales pages, and did not only get them to manage. */
export const sellers = () => all('SELECT id,name,role,perms FROM admins WHERE disabled=0 ORDER BY id').filter((a) => JSON.parse(a.perms).includes('sales')).map((a) => { const h = one('SELECT lines,countries FROM meeting_hosts WHERE admin_id=?', a.id); return { id: a.id, name: a.name, lines: h ? JSON.parse(h.lines) : [], countries: h ? JSON.parse(h.countries) : [] }; });

/** Deals without a next step where nothing happened for some days. */
export const stuck = (where = '1=1', ...a) => all(`SELECT d.*,p.name,p.updated seen FROM crm_deals d JOIN crm_people p ON p.id=d.person_id WHERE ${OPEN} AND ${FREE} AND d.stage_at<? AND p.updated<? AND ${where}
  AND NOT EXISTS(SELECT 1 FROM crm_tasks t WHERE t.person_id=p.id AND t.done IS NULL) AND NOT EXISTS(SELECT 1 FROM crm_meetings m WHERE m.person_id=p.id AND m.status='booked' AND m.starts>?) AND NOT EXISTS(SELECT 1 FROM sales_calls s JOIN crm_refs r ON r.lead_id=s.lead_id WHERE r.person_id=p.id AND s.status='booked' AND s.starts>?)
  AND NOT EXISTS(SELECT 1 FROM campaign_people c WHERE c.person_id=p.id AND c.state='active') AND NOT EXISTS(SELECT 1 FROM ai_proposals x WHERE x.deal_id=d.id AND x.state='open' AND x.action<>'assign') ORDER BY p.updated LIMIT 200`, ...[stuckDays(), stuckDays()].map((n) => new Date(Date.now() - n * 864e5).toISOString()), ...a, now(), now());

// ---- Sharing out
/** Gives each free deal to someone who sells that product in that country, first to whoever has the fewest. In the mode AI-run it happens by itself. Otherwise a manager decides. */
export function shareOut() {
  // Nobody gets a deal while they are away.
  const team = sellers().filter((a) => !one('SELECT 1 FROM staff_away WHERE admin_id=? AND starts<=?', a.id, today())), aiFree = setting('ai_takes_free') === '1' && !roleWaits('writer'), load = new Map(team.map((a) => [a.id, one(`SELECT count(*) n FROM crm_deals d WHERE d.owner_id=? AND ${OPEN}`, a.id).n])); let given = 0, asked = 0, none = 0;
  const waiting = all("SELECT data FROM ai_proposals WHERE state='open' AND action='assign'"); for (const x of waiting) { const to = JSON.parse(x.data).to; if (load.has(to)) load.set(to, load.get(to) + 1); }
  for (const d of all(`SELECT d.*,p.country FROM crm_deals d JOIN crm_people p ON p.id=d.person_id WHERE d.owner_kind IS NULL AND ${OPEN} AND ${FREE} AND NOT EXISTS(SELECT 1 FROM ai_proposals x WHERE x.deal_id=d.id AND x.action='assign' AND x.rev=d.owner_rev) ORDER BY d.created,d.id LIMIT 500`)) {
    const fit = team.filter((a) => (!a.lines.length || a.lines.includes(d.line)) && (!a.countries.length || !d.country || a.countries.includes(d.country))).sort((a, b) => load.get(a.id) - load.get(b.id) || a.id - b.id)[0]; if (!fit && aiFree && modeFor({ channel: 'email', lead: d.id }) === 'ai') { C.transfer(d.id, { kind: 'ai' }, d.owner_rev); given++; continue; }
    if (!fit) { none++; continue; }
    const mode = modeFor({ employee: fit.id, lead: d.id }); load.set(fit.id, load.get(fit.id) + 1);
    if (mode === 'ai') { C.transfer(d.id, { kind: 'person', id: fit.id }, d.owner_rev); given++; } else if (suggest({ key: `assign deal ${d.id}, change ${d.owner_rev}`, role: 'rules', mode, deal: d, action: 'assign', data: { to: fit.id }, why: `${fit.name} sells ${productName(d.line).toLowerCase()} and has the fewest open deals.` })) asked++;
  }
  return { given, asked, none };
}

// ---- The plan
/** Everything one person should do on a day, most urgent first. */
export function gatherFor(admin, day) {
  const from = startOf(day), to = startOf(addDays(day, 1)), out = [], add = (kind, ref, person, deal, why) => out.push({ kind, ref_id: ref, person_id: person ?? null, deal_id: deal ?? null, why });
  for (const m of all("SELECT * FROM crm_meetings WHERE host=? AND status='booked' AND starts>=? AND starts<? ORDER BY starts", admin.id, from, to)) add('meeting', m.id, m.person_id, m.deal_id, m.topic || 'Read the brief first.');
  for (const m of all("SELECT s.*,r.person_id,r.deal_id FROM sales_calls s LEFT JOIN crm_refs r ON r.lead_id=s.lead_id WHERE s.host=? AND s.status='booked' AND s.starts>=? AND s.starts<? ORDER BY s.starts", admin.id, from, to)) add('meeting', -m.id, m.person_id, m.deal_id, m.topic || 'A meeting. Read the brief first.');
  for (const x of all("SELECT i.*,t.updated said FROM inbox i JOIN tickets t ON t.id=i.ticket_id WHERE i.sales=1 AND t.status='open' AND t.category IN ('support','sales') AND i.label<>'stop' ORDER BY t.updated LIMIT 500")) { const a = active({ ticket: x.ticket_id }), who = a.kind === 'person' && a.id ? a.id : x.deal_id && C.getDeal(x.deal_id)?.owner_id; if (who === admin.id) add('answer', x.id, x.person_id, x.deal_id, 'They wrote, and wait for an answer.'); }
  for (const v of all("SELECT v.id,r.person_id,r.deal_id,c.name FROM mail_reviews v JOIN campaign_people r ON r.id=v.run_id JOIN campaigns c ON c.id=r.campaign_id JOIN crm_deals d ON d.id=r.deal_id WHERE v.state='waiting' AND r.state='active' AND c.state='running' AND d.owner_id=? ORDER BY v.id", admin.id)) add('approve', v.id, v.person_id, v.deal_id, `Campaign "${v.name}".`);
  for (const t of all('SELECT t.* FROM crm_tasks t LEFT JOIN crm_deals d ON d.id=t.deal_id WHERE t.done IS NULL AND t.due<? AND coalesce(t.owner,d.owner_id)=? ORDER BY t.due', to, admin.id)) add('task', t.id, t.person_id, t.deal_id, t.title);
  for (const x of all("SELECT x.* FROM ai_proposals x JOIN crm_deals d ON d.id=x.deal_id WHERE x.state='open' AND x.action<>'assign' AND x.rev=d.owner_rev AND d.owner_id=? ORDER BY x.id", admin.id)) add('suggestion', x.id, x.person_id, x.deal_id, x.why);
  for (const d of stuck('d.owner_id=?', admin.id)) add('stuck', d.id, d.person_id, d.id, `Nothing happened since ${d.seen.slice(0, 10)}, and there is no next step.`);
  return out;
}
/** Makes the plan of a day. Making it again adds what is new and moves nothing that people already see. */
export function planDay(day = today()) {
  const most = Math.max(5, Number(setting('plan_max')) || 25), shared = C.whole(shareOut); let lines = 0;
  for (const a of sellers()) {
    const list = gatherFor(a, day), old = one('SELECT count(*) n,coalesce(max(pos),0) last FROM day_plans WHERE day=? AND admin_id=?', day, a.id), room = Math.max(0, most - old.n); let pos = old.last;
    // Meetings and people who wait for an answer are always in it. The rest fills the day up to the limit.
    const musts = list.filter((x) => ['meeting', 'answer'].includes(x.kind)), rest = list.filter((x) => !musts.includes(x)).slice(0, Math.max(0, room - musts.length));
    C.whole(() => { for (const x of [...musts, ...rest]) lines += run('INSERT INTO day_plans(day,admin_id,pos,kind,ref_id,person_id,deal_id,why) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING', day, a.id, ++pos, x.kind, x.ref_id, x.person_id, x.deal_id, x.why.slice(0, 300)).changes; });
  }
  return { ...shared, lines, asked_ai: askAi(day) };
}
const DONE = { // Whether the record says that a line is done.
  meeting: (n) => (n < 0 ? one("SELECT status<>'booked' ok FROM sales_calls WHERE id=?", -n) : one("SELECT status<>'booked' ok FROM crm_meetings WHERE id=?", n)), answer: (n) => one("SELECT t.status<>'open' ok FROM inbox i JOIN tickets t ON t.id=i.ticket_id WHERE i.id=?", n),
  approve: (n) => one("SELECT state<>'waiting' ok FROM mail_reviews WHERE id=?", n), task: (n) => one('SELECT done IS NOT NULL ok FROM crm_tasks WHERE id=?', n), suggestion: (n) => one("SELECT state<>'open' ok FROM ai_proposals WHERE id=?", n), stuck: (n, day) => one(`SELECT (d.stage_at>=? OR p.updated>=? OR d.stage IN ('customer','closed') OR EXISTS(SELECT 1 FROM crm_tasks t WHERE t.person_id=p.id AND t.done IS NULL)) ok FROM crm_deals d JOIN crm_people p ON p.id=d.person_id WHERE d.id=?`, startOf(day), startOf(day), n),
};
const LINK = { meeting: (x) => `/admin/crm/brief/${x.ref_id < 0 ? 'call' : 'meeting'}/${Math.abs(x.ref_id)}`, answer: (x) => `/admin/inbox/${x.ref_id}`, approve: () => '/admin/inbox/approve', suggestion: () => '/admin/today/suggestions' };
export const planOf = (admin, day = today()) => all('SELECT x.*,p.name FROM day_plans x LEFT JOIN crm_people p ON p.id=x.person_id WHERE x.day=? AND x.admin_id=? ORDER BY x.pos', day, admin).map((x) => { const r = DONE[x.kind](x.ref_id, day); return { ...x, done: !r || !!r.ok, link: LINK[x.kind]?.(x) || `/admin/crm/people/${x.person_id}` }; });
/** For managers: how far everyone is. */
export const teamPlan = (day = today()) => sellers().map((a) => { const l = planOf(a.id, day); return { ...a, lines: l.length, done: l.filter((x) => x.done).length, waits: l.filter((x) => !x.done && x.kind === 'answer').length }; });

/** Puts questions for AI in the queue, where a role is on and the mode allows it. */
function askAi(day) {
  const most = Math.max(0, Number(setting('ai_day_max')) || 0), pick = {
    manager: () => stuck('d.owner_kind IS NOT NULL'),
    qualifier: () => all(`SELECT d.* FROM crm_deals d JOIN crm_people p ON p.id=d.person_id WHERE d.stage IN ('new','allowed','talking') AND ${FREE} AND EXISTS(SELECT 1 FROM inbox i WHERE i.deal_id=d.id AND i.risk IS NULL AND i.label IN ('question','interested') AND i.updated>?) ORDER BY d.id LIMIT 200`, new Date(Date.now() - 3 * 864e5).toISOString()),
    writer: () => all(`SELECT d.* FROM crm_deals d JOIN crm_people p ON p.id=d.person_id WHERE (d.stage IN ('allowed','talking','qualified') OR (d.stage='new' AND d.owner_kind='ai')) AND d.owner_kind IS NOT NULL AND ${FREE} AND (d.owner_kind='ai' OR EXISTS(SELECT 1 FROM campaigns c WHERE c.state='running' AND c.cold=0 AND c.line=d.line AND c.audience=p.audience)) AND NOT EXISTS(SELECT 1 FROM sales_letters l WHERE l.deal_id=d.id AND l.state='review') AND NOT EXISTS(SELECT 1 FROM campaign_people c WHERE c.person_id=p.id AND (c.state='active' OR c.rest_until>?)) ORDER BY d.id LIMIT 200`, now()),
  }; let n = 0; const taken = new Set();
  for (const [role, f] of Object.entries(pick)) {
    if (roleWaits(role)) continue; let left = most;
    for (const d of f()) {
      if (!left) break; if (taken.has(d.id) || modeFor({ employee: d.owner_id, lead: d.id }) === 'manual' || one("SELECT 1 FROM ai_proposals WHERE deal_id=? AND role=? AND (state='open' OR created>?)", d.id, role, new Date(Date.now() - 7 * 864e5).toISOString())) continue;
      if (askSoon(role, d.id, day)) { n++; left--; taken.add(d.id); }
    }
  }
  return n;
}

// ---- When it runs
define('plan', ({ day }) => { const r = planDay(day); return `${r.lines} lines. ${r.given} deals given out, ${r.asked} suggested, ${r.none} fit nobody. ${r.asked_ai} questions for AI.`; }, { name: 'Plan of the day' });
define('totals', ({ day }) => { saveDay(day); return ''; }, { name: 'Totals of a day', acts: false });
define('tidy', () => { forgetJobs(); run('DELETE FROM day_plans WHERE day<?', addDays(today(), -90)); return ''; }, { name: 'Tidying up', acts: false });
/** Once a minute: today's plan from the set time on working days, and the totals of the last 35 days that are missing. A day that was missed while the server was off is caught up. */
export function planDue() {
  const at = wall(now(), office()), day = at.slice(0, 10);
  if (weekday(day) < 6 && at.slice(11) >= setting('plan_time') && !getJob(`plan ${day}`)) addJob('plan', `plan ${day}`, { day });
  for (let i = 35; i > 0; i--) { const d = addDays(day, -i); if (!one('SELECT 1 FROM sales_days WHERE day=?', d) && !getJob(`totals ${d}`)) addJob('totals', `totals ${d}`, { day: d }); }
  if (!getJob(`tidy ${day}`)) addJob('tidy', `tidy ${day}`);
}
export function savePlanning(b, admin) {
  const n = (k, lo, hi, what) => { const x = Number(b[k]); if (b[k] === '' || !Number.isInteger(x) || x < lo || x > hi) wrong(`${what}: choose a number from ${lo} to ${hi}.`); return x; };
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(b.time || '')) wrong('Write the time as 07:30.'); const v = [n('most', 5, 100, 'Lines for one person'), n('stuck', 1, 60, 'Days without a move'), n('ai', 0, 200, 'Questions for AI')];
  setSetting('plan_time', b.time); setSetting('plan_max', v[0]); setSetting('stuck_days', v[1]); setSetting('ai_day_max', v[2]); audit(admin, 'Changed the daily planning', `${b.time}, ${v.join(', ')}`);
}
// A deal that changes hands leaves the plan of the one who had it.
on('owner', ({ deal, to }) => { run('DELETE FROM day_plans WHERE day>=? AND deal_id=? AND admin_id IS NOT ?', today(), deal, to?.kind === 'person' ? to.id : null); });
