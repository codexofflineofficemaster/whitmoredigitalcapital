/** Call booking. People choose from the office hours set in admin, and can move or cancel with the link in their email. */
import { all, one, run, now, setting, db } from './db.js';
import { sendTemplate, link, canSend } from './mail.js';
import { sign } from './security.js';
import { office, wall, addDays, weekday, speak, validZone, calendar } from './worktime.js';
import { leadFrom, log, advance, tellSales, getLead } from './sales.js';
import { touch } from './sources.js';
import { hostFree } from './crm.js';
import { fits, full, hostSlots, slotsOn } from './meeting-hosts.js';

export const callsOn = () => setting('calls_on') === '1';
export const hours = () => { try { return JSON.parse(setting('calls_hours')) || {}; } catch { return {}; } };
const num = (k, low, high, usual) => { const n = Number(setting(k)); return Number.isFinite(n) && n >= low && n <= high ? n : usual; };
export const callMinutes = () => num('calls_minutes', 10, 180, 30);
/** Who holds calls. Without anyone chosen, the team shares one calendar and a call has no host. */
export const hosts = () => { const ids = setting('calls_hosts').split(',').map(Number).filter(Boolean); return ids.length ? all('SELECT id FROM admins WHERE disabled=0 ORDER BY id').map((a) => a.id).filter((x) => ids.includes(x)) : []; };
/** Whether one salesperson can hold a call then: it is in their own hours, they are free and their day is not full. */
const canHold = (x, starts, except) => hostSlots(x, span()).includes(starts) && hostFree(x, starts, callMinutes(), { call: except }) && !full(x, starts, except);
/** The host for a new call: the one who already handles this person if they fit and are free, otherwise the free one with the fewest calls and meetings ahead. */
function hostFor(starts, first = null, except = 0, want = {}) {
  const free = hosts().filter((x) => fits(x, want) && canHold(x, starts, except));
  return free.includes(first) ? first : free.sort((a, b) => ahead(a) - ahead(b))[0] ?? null;
}
const ahead = (host) => one("SELECT (SELECT count(*) FROM sales_calls WHERE host=? AND status='booked' AND starts>?)+(SELECT count(*) FROM crm_meetings WHERE host=? AND status='booked' AND starts>?) n", host, now(), host, now()).n;
const span = () => ({ days: num('calls_ahead', 1, 90, 21), step: callMinutes(), off: new Set(setting('calls_off').split(/[\s,]+/)) });
/** Every free start time, soonest first. except: a call being moved, which does not block its own time. want: { line, language, country }, to offer only times of people who handle those. */
export function freeTimes(except = 0, want = {}) {
  if (!callsOn()) return [];
  const step = callMinutes(), soonest = Date.now() + num('calls_notice', 0, 720, 24) * 36e5, since = new Date(Date.now() - 864e5).toISOString(), team = hosts();
  const times = (list) => list.map((c) => [Date.parse(c.starts), Date.parse(c.ends ?? c.starts) + (c.minutes ?? 0) * 60e3]), clash = (busy, t) => busy.some(([a, b]) => t < b && t + step * 60e3 > a);
  const calls = all("SELECT starts,minutes,host FROM sales_calls WHERE status='booked' AND id<>? AND starts>?", except, since);
  // Without anyone chosen, the team shares one calendar.
  if (!team.length) { const { days, off } = span(), today = wall(Date.now(), office()).slice(0, 10), busy = times(calls), out = []; for (let d = 0; d <= days; d++) { const day = addDays(today, d); if (!off.has(day)) out.push(...slotsOn(day, hours()[weekday(day)], office(), step)); } return out.filter((t) => Date.parse(t) >= soonest && !clash(busy, Date.parse(t))); }
  const out = new Set();
  for (const x of team) {
    if (!fits(x, want)) continue;
    const busy = times([...calls.filter((c) => !c.host || c.host === x), ...all("SELECT starts,minutes FROM crm_meetings WHERE status='booked' AND host=? AND starts>?", x, since), ...all('SELECT starts,ends FROM meeting_busy WHERE admin_id=? AND ends>?', x, now())]);
    for (const t of hostSlots(x, span())) if (!out.has(t) && Date.parse(t) >= soonest && !clash(busy, Date.parse(t)) && !full(x, t, except)) out.add(t);
  }
  return [...out].sort();
}
export const callLink = (id) => `/call/${id}?s=${sign(`call:${id}`)}`;
export const getCall = (id) => one('SELECT c.*,l.name,l.email,l.owner FROM sales_calls c JOIN sales_leads l ON l.id=c.lead_id WHERE c.id=?', Number(id) || 0);
export const how = (c) => (setting('calls_link') ? `Join here at that time: ${setting('calls_link')}` : `We will call you on ${c.phone || 'the number you gave us'}.`);
const tell = (key, c) => sendTemplate(key, c.email, { name: c.name, when: speak(c.starts, c.zone), minutes: c.minutes, how: how(c), link: link(key === 'call_cancelled' ? '/book-a-call' : callLink(c.id)) });
/** A reminder that would arrive with the booking itself is left out. */
const near = (starts) => [Date.parse(starts) - Date.now() < 26 * 36e5 ? 1 : 0, Date.parse(starts) - Date.now() < 2 * 36e5 ? 1 : 0];
const whole = (f) => { db.exec('BEGIN IMMEDIATE'); try { const r = f(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };

/** Returns { call } or { error }. */
export function bookCall({ email, name, company, phone, topic, starts, zone, src, heard, customerId = null, want = {}, textOk = false }) {
  const mail = email.toLowerCase().trim(), tz = validZone(zone) ? zone : office();
  const r = whole(() => {
    if (!freeTimes(0, want).includes(starts)) return { error: 'That time has just been taken, or is no longer open. Please choose another.' };
    if (one("SELECT count(*) n FROM sales_calls c JOIN sales_leads l ON l.id=c.lead_id WHERE l.email=? AND c.status='booked' AND c.starts>?", mail, now()).n >= 2) return { error: 'You already have two calls booked with this address. Use the link in your email to move or cancel one.' };
    const lead = leadFrom({ email: mail, name, company, phone, interest: topic, customerId, src, heard, task: null });
    const id = Number(run('INSERT INTO sales_calls(lead_id,host,starts,minutes,zone,phone,topic,line,language,country,text_ok,day_sent,hour_sent,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)', lead.id, hostFor(starts, getLead(lead.id).owner, 0, want), starts, callMinutes(), tz, phone || null, topic || null, want.line || null, want.language || null, want.country || null, textOk && phone ? 1 : 0, ...near(starts), now()).lastInsertRowid);
    log(lead.id, `Booked a call for ${speak(starts, office())}.${topic ? ` About: ${topic}` : ''}`); advance(lead.id, 'call');
    touch('call', src, { leadId: lead.id, customerId, heard });
    return { call: getCall(id) };
  });
  if (r.call) { tell('call_booked', r.call); tellSales(r.call.host || r.call.owner, 'A call was booked', `It is on ${speak(r.call.starts, office())}.`, '/admin/calls'); }
  return r;
}
export function moveCall(c, starts, zone) {
  const tz = validZone(zone) ? zone : c.zone;
  const want = { line: c.line, language: c.language, country: c.country }, ok = whole(() => freeTimes(c.id, want).includes(starts) && run("UPDATE sales_calls SET starts=?,host=?,minutes=?,zone=?,moves=moves+1,day_sent=?,hour_sent=? WHERE id=? AND status='booked'", starts, hostFor(starts, c.host, c.id, want), callMinutes(), tz, ...near(starts), c.id).changes === 1);
  if (!ok) return false;
  log(c.lead_id, `Moved the call to ${speak(starts, office())}.`); tell('call_booked', getCall(c.id));
  tellSales(c.host || c.owner, 'A call was moved', `It is now on ${speak(starts, office())}. It was on ${speak(c.starts, office())}.`, '/admin/calls');
  return true;
}
/** admin is null when the person cancelled it themselves. */
export function cancelCall(c, admin = null) {
  if (!run("UPDATE sales_calls SET status='cancelled',moves=moves+1 WHERE id=? AND status='booked'", c.id).changes) return false;
  log(c.lead_id, `${admin ? 'We' : 'They'} cancelled the call on ${speak(c.starts, office())}.`, { adminId: admin?.id ?? null });
  const l = getLead(c.lead_id);
  if (l.stage === 'call' && !one("SELECT 1 FROM sales_calls WHERE lead_id=? AND status='booked'", l.id)) run('UPDATE sales_leads SET stage=? WHERE id=?', l.customer_id ? 'account' : 'talking', l.id);
  tell('call_cancelled', c);
  if (!admin) tellSales(c.host || c.owner, 'A call was cancelled', `It was on ${speak(c.starts, office())}.`, '/admin/calls');
  return true;
}
export function callOutcome(c, status, admin) {
  if (!['done', 'missed'].includes(status) || Date.parse(c.starts) > Date.now() || !run("UPDATE sales_calls SET status=? WHERE id=? AND status='booked'", status, c.id).changes) return false;
  log(c.lead_id, status === 'done' ? 'The call took place.' : 'The call did not take place.', { adminId: admin.id });
  const l = getLead(c.lead_id);
  if (l.stage === 'call' && !one("SELECT 1 FROM sales_calls WHERE lead_id=? AND status='booked'", l.id)) run('UPDATE sales_leads SET stage=? WHERE id=?', l.customer_id ? 'account' : 'talking', l.id);
  return true;
}
export const callFile = (c) => calendar({ id: `call-${c.id}@${new URL(link('/')).hostname}`, version: c.moves, starts: c.starts, minutes: c.minutes, title: 'Call with Whitmore Digital Capital', text: how(c), url: link(callLink(c.id)), cancelled: c.status === 'cancelled' });
/** The day before and the hour before. A call that already started gets nothing. */
export function remindCalls() {
  if (!canSend()) return;
  const before = (h) => new Date(Date.now() + h * 36e5).toISOString();
  for (const [col, h] of [['hour_sent', 1], ['day_sent', 24]]) for (const { id } of all(`SELECT id FROM sales_calls WHERE status='booked' AND ${col}=0 AND starts>? AND starts<=?`, now(), before(h))) {
    // The later reminder replaces the earlier one when both are due together.
    run(`UPDATE sales_calls SET day_sent=1${col === 'hour_sent' ? ',hour_sent=1' : ''} WHERE id=?`, id); tell('call_reminder', getCall(id));
  }
}
