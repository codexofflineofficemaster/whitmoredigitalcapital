/**
 * The public status page: what works now, problems the team has written about, and a 90-day record.
 * The record is measured by the website itself every five minutes. A gap means that the website was not running.
 */
import { all, one, run, now, setting, setSetting, audit } from './db.js';
import { status as feed } from './market.js';
import { canSend } from './mail.js';
import { checkClaims } from './claims.js';
import { depositsOpen } from './money.js';
import { offers } from './invest.js';

const SLOT = 5 * 60e3, PER_DAY = 288;
export const HISTORY = 90;
const fresh = (key, hours) => { const s = feed(key); return !!s.fetched && Date.now() - Date.parse(s.fetched) < hours * 36e5; };
const healthy = (key) => !one('SELECT error FROM health WHERE key=?', key)?.error;
// Open to new customers, or still running for someone who joined earlier.
const investing = (kind) => offers(kind).length > 0 || !!one("SELECT 1 FROM money_investments WHERE kind=? AND status IN ('signing','active')", kind);
// Reads the setting itself: importing loans.js here would make it load before the ledger that it needs.
const lending = () => setting('loans_on') === '1' || !!one("SELECT 1 FROM money_loans WHERE status IN ('submitted','approved','pledged','active')");
/** Each part: name, whether the public page shows it now, and whether it works. */
export const PARTS = {
  website: ['Website and accounts', () => true, () => true],
  chat: ['Messages and chat', () => true, () => { one('SELECT 1 FROM tickets LIMIT 1'); return true; }],
  email: ['Email from us', () => canSend(), () => healthy('mail')],
  deposits: ['Deposits and withdrawals', () => depositsOpen(), () => healthy('payments')],
  invest: ['Investment plans', () => investing('invest'), () => healthy('investments')],
  fixed: ['Fixed-term plan', () => investing('fixed'), () => healthy('investments')],
  loans: ['Loans', lending, () => healthy('loans')],
  prices: ['Market prices', () => setting('market_on') === '1', () => fresh('prices', 0.5)],
  news: ['News headlines', () => setting('news_on') === '1', () => fresh('news', 3)],
};
/** Not open yet, so not measured. */
export const closed = () => ['deposits', 'invest', 'fixed', 'loans'].filter((k) => !PARTS[k][1]()).map((k) => PARTS[k][0]);

const dayOf = (slot) => new Date(slot * SLOT).toISOString().slice(0, 10);
/** Records one measurement in each five-minute slot, however often it is called. */
export function tick(at = Date.now()) {
  const slot = Math.floor(at / SLOT);
  if (Number(setting('status_slot')) >= slot) return;
  setSetting('status_slot', slot);
  if (!setting('status_since')) setSetting('status_since', slot);
  for (const [key, [, shown, works]] of Object.entries(PARTS)) {
    if (!shown()) continue;
    let ok = false; try { ok = works(); } catch { /* counts as not working */ }
    run(`INSERT INTO status_days(part,day,good,bad) VALUES(?,?,?,?) ON CONFLICT(part,day) DO UPDATE SET good=good+excluded.good,bad=bad+excluded.bad`, key, dayOf(slot), ok ? 1 : 0, ok ? 0 : 1);
  }
  run('DELETE FROM status_days WHERE day<?', new Date(at - (HISTORY + 5) * 864e5).toISOString().slice(0, 10));
}
/** The last 90 days of one part, oldest first. share is null for a day that was not measured. */
export function record(key, at = Date.now()) {
  const got = new Map(all('SELECT * FROM status_days WHERE part=?', key).map((r) => [r.day, r])), since = Number(setting('status_since')) || Infinity, end = Math.floor(at / SLOT), days = [];
  for (let i = HISTORY - 1; i >= 0; i--) {
    const day = new Date(at - i * 864e5).toISOString().slice(0, 10), first = Math.floor(Date.parse(`${day}T00:00:00Z`) / SLOT), r = got.get(day);
    // Slots in which the website should have been running that day. Only the website itself is judged by its gaps.
    const due = Math.min(first + PER_DAY, end) - Math.max(first, since), seen = (r?.good || 0) + (r?.bad || 0), all = key === 'website' ? Math.max(due, seen) : seen;
    days.push({ day, share: all > 0 ? (r?.good || 0) / all : null, good: r?.good || 0, all: Math.max(0, all) });
  }
  const sum = days.reduce((a, d) => [a[0] + d.good, a[1] + d.all], [0, 0]);
  return { days, share: sum[1] ? sum[0] / sum[1] : null, measured: days.filter((d) => d.share !== null).length };
}

// ---- Problems and planned work, written by the team
export const STATES = { investigating: 'We are looking into it', identified: 'We know the cause', monitoring: 'Fixed, and we are watching it', resolved: 'Over' };
export const PLANNED = { scheduled: 'Planned', progress: 'Under way', resolved: 'Finished' };
export const IMPACT = { minor: 'Partly working', major: 'Not working' };
export const stateName = (i, s = i.state) => (i.planned ? PLANNED : STATES)[s];
const full = (i) => ({ ...i, parts: i.parts.split(','), updates: all('SELECT u.*,a.name who FROM incident_updates u LEFT JOIN admins a ON a.id=u.admin_id WHERE incident_id=? ORDER BY u.id DESC', i.id) });
export const incident = (id) => { const i = one('SELECT * FROM incidents WHERE id=?', Number(id) || 0); return i && full(i); };
export const current = () => all("SELECT * FROM incidents WHERE state<>'resolved' AND (planned=0 OR starts<=?) ORDER BY starts DESC", now()).map(full);
export const coming = () => all("SELECT * FROM incidents WHERE state<>'resolved' AND planned=1 AND starts>? ORDER BY starts", now()).map(full);
export const past = (days = HISTORY) => all("SELECT * FROM incidents WHERE state='resolved' AND starts>? ORDER BY starts DESC LIMIT 50", new Date(Date.now() - days * 864e5).toISOString()).map(full);
/** What the page shows for each part: [key, name, ok, words]. */
export function parts() {
  const now_ = current();
  return Object.entries(PARTS).filter(([, [, shown]]) => shown()).map(([key, [name, , works]]) => {
    const on = now_.filter((i) => i.parts.includes(key) && i.state !== 'monitoring');
    if (on.length) return [key, name, false, on.some((i) => i.planned) ? 'Planned work' : IMPACT[on.some((i) => i.impact === 'major') ? 'major' : 'minor']];
    let ok = false; try { ok = works(); } catch { /* not working */ }
    return [key, name, ok, ok ? 'Working' : 'Not available right now'];
  });
}
/** Returns what is wrong, or the number of the new incident. */
export function openIncident(admin, b) {
  const planned = b.planned === '1', title = String(b.title || '').trim().slice(0, 120), body = String(b.body || '').trim().slice(0, 4000), on = [b.parts || []].flat().filter((p) => p in PARTS);
  const time = (s) => { const d = new Date(`${s}Z`); return s && !Number.isNaN(d.getTime()) ? d.toISOString() : null; }, starts = planned ? time(b.starts) : now(), ends = planned ? time(b.ends) : null;
  if (!title || !body) return 'Write a title and a first message.';
  if (!on.length) return 'Tick what is affected.';
  if (!IMPACT[b.impact]) return 'Choose how bad it is.';
  if (planned && (!starts || !ends || ends <= starts || ends <= now())) return 'Give a start and a later end for planned work.';
  const bad = checkClaims(title, body); if (bad.length) return bad[0];
  const state = planned ? 'scheduled' : 'investigating', id = Number(run('INSERT INTO incidents(title,planned,impact,parts,state,starts,ends,created) VALUES(?,?,?,?,?,?,?,?)', title, planned ? 1 : 0, b.impact, on.join(','), state, starts, ends, now()).lastInsertRowid);
  run('INSERT INTO incident_updates(incident_id,state,body,admin_id,created) VALUES(?,?,?,?,?)', id, state, body, admin.id, now());
  audit(admin, planned ? 'Announced planned work' : 'Reported a problem on the status page', title);
  return id;
}
export function updateIncident(admin, id, b) {
  const i = incident(id), body = String(b.body || '').trim().slice(0, 4000);
  if (!i) return 'That entry was not found.';
  if (i.state === 'resolved') return 'That entry is closed.';
  if (!(b.state in (i.planned ? PLANNED : STATES))) return 'Choose how it stands.';
  if (!body) return 'Write a short message for customers.';
  const bad = checkClaims(body); if (bad.length) return bad[0];
  run('INSERT INTO incident_updates(incident_id,state,body,admin_id,created) VALUES(?,?,?,?,?)', i.id, b.state, body, admin.id, now());
  run('UPDATE incidents SET state=?,ends=CASE WHEN ?=\'resolved\' THEN ? ELSE ends END WHERE id=?', b.state, b.state, now(), i.id);
  audit(admin, 'Updated the status page', `${i.title}: ${stateName(i, b.state)}`);
  return '';
}
export const summary = () => { const p = parts(), work = current(); return { updated: now(), ok: p.every((x) => x[2]) && !work.some((i) => i.state !== 'monitoring' && !i.planned), parts: Object.fromEntries(p.map(([k, n, ok, words]) => [k, { name: n, ok, state: words }])), incidents: work.map((i) => ({ title: i.title, state: stateName(i), started: i.starts, planned: !!i.planned })) }; };
