/** Who can hold a call or meeting: the products, languages and countries each salesperson handles, their own hours in their own time zone, and how many they take in a day. */
import { all, one, run, now, setting, lock } from './db.js';
import { office, moment, wall, addDays, weekday, validZone } from './worktime.js';
import { PRODUCTS } from './approvals.js';
import { COUNTRIES } from './markets.js';

export const LANGUAGES = { en: 'English', es: 'Spanish', pt: 'Portuguese', fr: 'French', de: 'German' };
const list = (s) => { try { const x = JSON.parse(s); return Array.isArray(x) ? x : []; } catch { return []; } };
export const officeWeek = () => { try { return JSON.parse(setting('calls_hours')) || {}; } catch { return {}; } };
export function host(id) {
  const x = one('SELECT * FROM meeting_hosts WHERE admin_id=?', id); let week = null; try { week = x?.hours ? JSON.parse(x.hours) : null; } catch { /* The office hours count then. */ }
  return { admin_id: id, phone: x?.phone || '', lines: list(x?.lines), languages: list(x?.languages), countries: list(x?.countries), zone: validZone(x?.zone) ? x.zone : office(), own: week, week: week || officeWeek(), most: x?.most || 0 };
}
/** Nothing ticked means everything. want: { line, language, country }, each optional. */
export const fits = (id, want = {}) => { const x = host(id); return (!want.line || !x.lines.length || x.lines.includes(want.line)) && (!want.language || !x.languages.length || x.languages.includes(want.language)) && (!want.country || !x.countries.length || x.countries.includes(want.country)); };
/** Whether the booking page has to ask, because not everyone handles everything. */
export const routed = (ids) => ids.map(host).some((x) => x.lines.length || x.languages.length || x.countries.length);
const mins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
/** Start times on one day as the clock shows it there. A time that the clocks skip in spring does not exist, so it is left out. */
export function slotsOn(day, hours, zone, step) {
  const [from, to] = (hours || '').split('-'), out = []; if (!to) return out;
  for (let m = mins(from); m + step <= mins(to); m += step) { const iso = moment(`${day}T${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`, zone); if (iso) out.push(iso); }
  return out;
}
/** Every start time of one salesperson in the coming days, before looking at what is already planned. */
export function hostSlots(id, { days, step, off = new Set() }) {
  const x = host(id), today = wall(Date.now(), x.zone).slice(0, 10), out = [];
  for (let d = 0; d <= days; d++) { const day = addDays(today, d); if (!off.has(day)) out.push(...slotsOn(day, x.week[weekday(day)], x.zone, step)); }
  return out;
}
/** Whether this salesperson already has as many calls and meetings on that day as they take. */
export function full(id, starts, except = 0) {
  const x = host(id); if (!x.most) return false;
  const day = wall(starts, x.zone).slice(0, 10), a = new Date(Date.parse(starts) - 864e5).toISOString(), b = new Date(Date.parse(starts) + 864e5).toISOString();
  return [...all("SELECT starts FROM sales_calls WHERE status='booked' AND host=? AND id<>? AND starts>? AND starts<?", id, except, a, b), ...all("SELECT starts FROM crm_meetings WHERE status='booked' AND host=? AND starts>? AND starts<?", id, a, b)].filter((y) => wall(y.starts, x.zone).slice(0, 10) === day).length >= x.most;
}
/** At work now, by their own hours. */
export const onDuty = (id, at = Date.now()) => { const x = host(id), w = wall(at, x.zone), [from, to] = (x.week[weekday(w.slice(0, 10))] || '').split('-'); return !!to && w.slice(11) >= from && w.slice(11) < to; };
export function saveHost(id, b) {
  const wrong = (m) => { throw Object.assign(new Error(m), { status: 400 }); }, pick = (v, from) => JSON.stringify([...new Set([v || []].flat())].filter((x) => (Array.isArray(from) ? from.includes(x) : Object.hasOwn(from, x)))), phone = String(b.phone || '').replace(/[\s().-]/g, ''), week = {};
  if (phone && !/^\+\d{7,15}$/.test(phone)) wrong('Write your phone number with the country code, like +44 20 7946 0000.');
  if (b.zone && !validZone(b.zone)) wrong('Choose a time zone.');
  for (let i = 1; i <= 7; i++) { const a = b[`from${i}`], z = b[`to${i}`]; if (!a && !z) continue; if (![a, z].every((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t || '')) || a >= z) wrong('Each day needs a start, and an end that is later.'); week[i] = `${a}-${z}`; }
  const most = Number(b.most) || 0; if (most < 0 || most > 40) wrong('Give a number up to 40.');
  run('INSERT INTO meeting_hosts VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(admin_id) DO UPDATE SET phone=excluded.phone,lines=excluded.lines,languages=excluded.languages,countries=excluded.countries,zone=excluded.zone,hours=excluded.hours,most=excluded.most,updated=excluded.updated', id, phone ? lock(phone) : '', pick(b.lines, PRODUCTS), pick(b.languages, LANGUAGES), pick(b.countries, COUNTRIES), b.zone || '', Object.keys(week).length ? JSON.stringify(week) : '', most, now());
}
