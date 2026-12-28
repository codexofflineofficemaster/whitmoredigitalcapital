/**
 * What lets a few people and AI do the work of a sales team: AI looks after the deals of someone who is away, and saved searches bring new companies every working day.
 * Nothing here passes a rule. AI takes deals only in the mode AI-run, every email still needs a person to approve it, and a search still counts toward the monthly limit of its source.
 */
import { all, one, run, now, setting, audit } from './db.js';
import { whole, getDeal, getPerson, transfer, matchKey, addPart, isManager } from './crm.js';
import { modeFor } from './outreach-gate.js';
import { giveBack } from './ownership.js';
import { today, startOf } from './planner.js';
import { wall, office, weekday, addDays } from './worktime.js';
import { define, addJob, getJob } from './jobs.js';
import { on } from './signals.js';
import { connector } from './connectors/index.js';
import { termsOf } from './lead-facts.js';
import * as L from './lead-sources.js';

const wrong = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const isDay = (d) => /^\d{4}-\d\d-\d\d$/.test(d || '') && !Number.isNaN(Date.parse(d));
const OPEN = "stage NOT IN ('customer','closed')";

// ---- Someone is away
export const LONGEST = 60;
export const awayOf = (id) => one('SELECT * FROM staff_away WHERE admin_id=?', id);
const staffOf = (id) => { const a = one('SELECT id,name,role,perms FROM admins WHERE id=? AND disabled=0', id); if (!a) return null; const perms = JSON.parse(a.perms); return { ...a, perms, can: (p) => a.role === 'super' || perms.includes(p) }; };
/** from: the first day away. back: the first day at work again. */
export function setAway(id, { from, back }, admin) {
  if (id !== admin.id && !isManager(admin)) wrong('Only a sales manager can do this for someone else.', 403); if (!staffOf(id)?.can('sales')) wrong('Choose someone who works in sales.', 404);
  const first = from || today(); if (!isDay(first) || !isDay(back)) wrong('Choose the day you leave and the day you are back.'); if (back <= first || back <= today()) wrong('The day you are back has to be later.'); if (back > addDays(today(), LONGEST)) wrong(`Choose a day within the next ${LONGEST} days. For longer, a sales manager gives the deals to someone else.`);
  run('INSERT INTO staff_away(admin_id,starts,back,created) VALUES(?,?,?,?) ON CONFLICT(admin_id) DO UPDATE SET starts=excluded.starts,back=excluded.back', id, first, back, now()); audit(admin, 'Noted that someone is away', `Admin ${id}, ${first} to ${back}`); coverDue();
}
export function comeBack(id, admin = null) {
  if (admin && id !== admin.id && !isManager(admin)) wrong('Only a sales manager can do this for someone else.', 403); const a = awayOf(id); if (!a) return 0; let n = 0;
  whole(() => {
    // What a colleague took in the meantime stays with them.
    for (const x of all('SELECT * FROM away_deals WHERE admin_id=?', id)) { const d = getDeal(x.deal_id); if (d?.owner_kind === 'ai' && d.owner_rev === x.rev && staffOf(id)) { transfer(d.id, { kind: 'person', id }, d.owner_rev); n++; } }
    run('DELETE FROM away_deals WHERE admin_id=?', id); run('DELETE FROM staff_away WHERE admin_id=?', id);
  }); audit(admin, 'Someone is back at work', `Admin ${id}, ${n} deals`); return n;
}
/** Whether AI may act by itself for this deal once it has it. */
const aiMay = (d) => modeFor({ channel: 'email', lead: d.id }) === 'ai';
function cover(a) {
  const who = staffOf(a.admin_id); if (!who) return;
  for (const d of all(`SELECT * FROM crm_deals WHERE owner_kind='person' AND owner_id=? AND ${OPEN} AND NOT EXISTS(SELECT 1 FROM away_deals x WHERE x.admin_id=owner_id AND x.deal_id=crm_deals.id)`, who.id)) {
    const p = getPerson(d.person_id); if (!aiMay(d) || p.paused || p.opted_out) continue;
    try {
      whole(() => {
        // Two days longer than planned, so that the deals go back to the person first, and not to the shared queue.
        giveBack({ deal: d.id }, who, { goal: `Look after them until ${who.name} is back on ${a.back}.`, limits: 'A person approves every email. Give no advice about money.', summary: d.next_step, until: startOf(addDays(a.back, 2)) });
        run('INSERT INTO away_deals(admin_id,deal_id,rev) VALUES(?,?,?)', who.id, d.id, getDeal(d.id).owner_rev);
      });
    } catch (e) { if (!e.status) throw e; }
  }
}
on('merged', ({ kind, from }) => { if (kind === 'deal') run('DELETE FROM away_deals WHERE deal_id=?', from); });

// ---- Searches that repeat
export const watches = () => all('SELECT w.*,a.name who,(SELECT count(*) FROM watch_found f WHERE f.watch_id=w.id) found FROM lead_watches w LEFT JOIN admins a ON a.id=w.admin_id ORDER BY w.id').map((w) => ({ ...w, asked: JSON.parse(w.asked), name: termsOf(w.source)?.name || 'A source that is gone' }));
export const WATCH_MOST = 10;
export function saveWatch(b, admin) {
  const s = L.freeSources().find((x) => x.source === Number(b.source)), c = s?.c, most = Number(b.most); if (!c?.can.includes('companies')) wrong('Choose a source.');
  if (!b.country) wrong('Choose a country.'); if (!Object.hasOwn(L.TARGETS, b.line || '')) wrong('Choose what you want to talk to them about.'); if (!Number.isInteger(most) || most < 1 || most > WATCH_MOST) wrong(`Choose a number from 1 to ${WATCH_MOST}.`); if (watches().length >= 20) wrong('Twenty daily searches are the most. Remove one first.');
  const asked = Object.fromEntries(['country', 'trade', 'city', 'company', 'words'].map((k) => [k, String(b[k] || '').trim().slice(0, 200)])), lacks = c.lacks?.(asked); if (lacks) wrong(lacks);
  run('INSERT INTO lead_watches(source,asked,line,most,admin_id,created) VALUES(?,?,?,?,?,?)', Number(b.source), JSON.stringify(asked), b.line, most, admin.id, now()); audit(admin, 'Saved a daily search', `${c.name}, ${asked.country}`);
}
export function dropWatch(id, admin) { if (run('DELETE FROM lead_watches WHERE id=?', Number(id) || 0).changes) audit(admin, 'Removed a daily search', `Search ${Number(id)}`); }
/** One search, and the first few companies that we do not have yet. They go to the shared queue. */
export async function runWatch(id, day) {
  const w = one('SELECT * FROM lead_watches WHERE id=?', id); if (!w) return 'It was removed.'; const admin = staffOf(w.admin_id), said = (t) => { run('UPDATE lead_watches SET said=?,last=? WHERE id=?', t, now(), id); return t; };
  if (!admin?.can('sales')) return said('The person who saved it no longer works in sales. Save it again.');
  try {
    const call = await L.search({ ...JSON.parse(w.asked), source: w.source, kind: 'companies', page: w.page, key: `watch ${w.id}, ${day}, page ${w.page}` }, admin), list = L.results(call.id), pages = connector(termsOf(w.source)?.connector)?.pages;
    const fresh = list.filter((r) => !r.company_id && !L.rowChecks(r, { line: w.line, people: false }).never.length && !one('SELECT 1 FROM crm_companies WHERE match=?', matchKey(r.name, true))), pick = fresh.slice(0, w.most);
    // The next page follows once everything on this one is known. After the last page it starts again.
    if (pages) run('UPDATE lead_watches SET page=? WHERE id=?', !list.length ? 1 : fresh.length <= w.most ? w.page + 1 : w.page, id);
    if (!pick.length) return said('Nothing new today.');
    const out = await L.takeResults(call.id, pick.map((r) => r.id), { line: w.line, want: ['office'] }, admin); for (const o of out) if (o.saved && o.company) run('INSERT INTO watch_found VALUES(?,?,?,?) ON CONFLICT DO NOTHING', w.id, o.company, o.person ?? null, now());
    return said(`${out.filter((o) => o.saved).length} new companies, ${out.filter((o) => o.person).length} with an email address.`);
  } catch (e) { if (!e.status) throw e; return said(e.message.slice(0, 300)); }
}
define('watch', ({ id, day }) => runWatch(id, day), { name: 'Daily search for companies', place: 'worker', most: 1 });

// ---- When it runs
/** Once a minute. */
export function coverDue() {
  const day = today();
  for (const a of all('SELECT * FROM staff_away')) { if (a.back <= day) comeBack(a.admin_id); else if (a.starts <= day) cover(a); }
  const at = wall(now(), office()); if (weekday(day) >= 6 || at.slice(11) < '05:00') return;
  for (const { id } of all('SELECT id FROM lead_watches')) if (!getJob(`watch ${id}, ${day}`)) addJob('watch', `watch ${id}, ${day}`, { id, day });
}
addPart({ data: () => ({}), forget: (p) => { run('DELETE FROM watch_found WHERE person_id=?', p.id); } });
/** What AI did in the last days, in numbers. */
export function lately(days = 7) {
  const from = new Date(Date.now() - days * 864e5).toISOString(), n = (q, ...a) => one(q, ...a).n;
  return { answers: n("SELECT count(*) n FROM messages m JOIN tickets t ON t.id=m.ticket_id JOIN inbox i ON i.ticket_id=t.id WHERE m.author='ai' AND i.sales=1 AND m.created>=?", from), emails: n("SELECT count(*) n FROM outreach_items WHERE actor_kind='ai' AND state='sent' AND sent>=?", from), ideas: n("SELECT count(*) n FROM ai_proposals WHERE role<>'rules' AND created>=?", from), used: n("SELECT count(*) n FROM ai_proposals WHERE role<>'rules' AND state IN ('accepted','edited','done') AND decided>=?", from), companies: n('SELECT count(*) n FROM watch_found WHERE at>=?', from) };
}
export const aiDeals = () => all(`SELECT d.*,p.name FROM crm_deals d JOIN crm_people p ON p.id=d.person_id WHERE d.owner_kind='ai' AND ${OPEN} ORDER BY d.updated DESC LIMIT 200`);
export const takesFree = () => setting('ai_takes_free') === '1';
