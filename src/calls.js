/** Call booking. People choose from the office hours set in admin, and can move or cancel with the link in their email. */
import { all, one, run, now, setting, db } from './db.js';
import { sendTemplate, link, canSend } from './mail.js';
import { sign } from './security.js';
import { office, moment, wall, addDays, weekday, speak, validZone, calendar } from './worktime.js';
import { leadFrom, log, advance, tellSales, getLead } from './sales.js';
import { touch } from './sources.js';
import { hostFree } from './crm.js';

export const callsOn = () => setting('calls_on') === '1';
export const hours = () => { try { return JSON.parse(setting('calls_hours')) || {}; } catch { return {}; } };
const num = (k, low, high, usual) => { const n = Number(setting(k)); return Number.isFinite(n) && n >= low && n <= high ? n : usual; };
export const callMinutes = () => num('calls_minutes', 10, 180, 30);
const mins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
/** Who holds calls. Without anyone chosen, the team shares one calendar and a call has no host. */
export const hosts = () => { const ids = setting('calls_hosts').split(',').map(Number).filter(Boolean); return ids.length ? all('SELECT id FROM admins WHERE disabled=0 ORDER BY id').map((a) => a.id).filter((x) => ids.includes(x)) : []; };
/** The host for a new call: the one who already handles this person if they are free, otherwise the free one with the fewest calls ahead. */
function hostFor(starts, first = null, except = 0) {
  const free = hosts().filter((x) => hostFree(x, starts, callMinutes(), { call: except }));
  return free.includes(first) ? first : free.sort((a, b) => ahead(a) - ahead(b))[0] ?? null;
}
const ahead = (host) => one("SELECT count(*) n FROM sales_calls WHERE host=? AND status='booked' AND starts>?", host, now()).n;
/** Every free start time, soonest first. except: a call being moved, which does not block its own time. */
export function freeTimes(except = 0) {
  if (!callsOn()) return [];
  const zone = office(), step = callMinutes(), soonest = Date.now() + num('calls_notice', 0, 720, 24) * 36e5, week = hours(), off = new Set(setting('calls_off').split(/[\s,]+/));
  const since = new Date(Date.now() - 864e5).toISOString(), team = hosts(), busy = [...all("SELECT starts,minutes,host FROM sales_calls WHERE status='booked' AND id<>? AND starts>?", except, since), ...(team.length ? all("SELECT starts,minutes,host FROM crm_meetings WHERE status='booked' AND starts>?", since) : [])].map((c) => [Date.parse(c.starts), Date.parse(c.starts) + c.minutes * 60e3, c.host]);
  const taken = (t) => { const now = busy.filter(([a, b]) => t < b && t + step * 60e3 > a); return !team.length || now.some(([, , x]) => !x) ? now.length > 0 : team.every((x) => now.some(([, , y]) => x === y)); };
  const today = wall(Date.now(), zone).slice(0, 10), out = [];
  for (let d = 0; d <= num('calls_ahead', 1, 90, 21); d++) {
    const day = addDays(today, d), [from, to] = (week[weekday(day)] || '').split('-');
    if (!to || off.has(day)) continue;
    for (let m = mins(from); m + step <= mins(to); m += step) {
      const iso = moment(`${day}T${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`, zone), t = Date.parse(iso);
      if (iso && t >= soonest && !taken(t)) out.push(iso);
    }
  }
  return out;
}
export const callLink = (id) => `/call/${id}?s=${sign(`call:${id}`)}`;
export const getCall = (id) => one('SELECT c.*,l.name,l.email,l.owner FROM sales_calls c JOIN sales_leads l ON l.id=c.lead_id WHERE c.id=?', Number(id) || 0);
export const how = (c) => (setting('calls_link') ? `Join here at that time: ${setting('calls_link')}` : `We will call you on ${c.phone || 'the number you gave us'}.`);
const tell = (key, c) => sendTemplate(key, c.email, { name: c.name, when: speak(c.starts, c.zone), minutes: c.minutes, how: how(c), link: link(key === 'call_cancelled' ? '/book-a-call' : callLink(c.id)) });
/** A reminder that would arrive with the booking itself is left out. */
const near = (starts) => [Date.parse(starts) - Date.now() < 26 * 36e5 ? 1 : 0, Date.parse(starts) - Date.now() < 2 * 36e5 ? 1 : 0];
const whole = (f) => { db.exec('BEGIN IMMEDIATE'); try { const r = f(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };

/** Returns { call } or { error }. */
export function bookCall({ email, name, company, phone, topic, starts, zone, src, heard, customerId = null }) {
  const mail = email.toLowerCase().trim(), tz = validZone(zone) ? zone : office();
  const r = whole(() => {
    if (!freeTimes().includes(starts)) return { error: 'That time has just been taken, or is no longer open. Please choose another.' };
    if (one("SELECT count(*) n FROM sales_calls c JOIN sales_leads l ON l.id=c.lead_id WHERE l.email=? AND c.status='booked' AND c.starts>?", mail, now()).n >= 2) return { error: 'You already have two calls booked with this address. Use the link in your email to move or cancel one.' };
    const lead = leadFrom({ email: mail, name, company, phone, interest: topic, customerId, src, heard, task: null });
    const id = Number(run('INSERT INTO sales_calls(lead_id,host,starts,minutes,zone,phone,topic,day_sent,hour_sent,created) VALUES(?,?,?,?,?,?,?,?,?,?)', lead.id, hostFor(starts, getLead(lead.id).owner), starts, callMinutes(), tz, phone || null, topic || null, ...near(starts), now()).lastInsertRowid);
    log(lead.id, `Booked a call for ${speak(starts, office())}.${topic ? ` About: ${topic}` : ''}`); advance(lead.id, 'call');
    touch('call', src, { leadId: lead.id, customerId, heard });
    return { call: getCall(id) };
  });
  if (r.call) { tell('call_booked', r.call); tellSales(r.call.host || r.call.owner, 'A call was booked', `It is on ${speak(r.call.starts, office())}.`, '/admin/calls'); }
  return r;
}
export function moveCall(c, starts, zone) {
  const tz = validZone(zone) ? zone : c.zone;
  const ok = whole(() => freeTimes(c.id).includes(starts) && run("UPDATE sales_calls SET starts=?,host=?,minutes=?,zone=?,moves=moves+1,day_sent=?,hour_sent=? WHERE id=? AND status='booked'", starts, hostFor(starts, c.host, c.id), callMinutes(), tz, ...near(starts), c.id).changes === 1);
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
