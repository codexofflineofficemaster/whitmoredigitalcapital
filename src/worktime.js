/** Dates and times in the office's time zone and in the visitor's. Everything is stored in UTC. */
import { setting } from './db.js';

export const ZONES = Intl.supportedValuesOf('timeZone');
export const validZone = (z) => { try { return typeof z === 'string' && z.length < 60 && !!z && !!new Intl.DateTimeFormat('en-GB', { timeZone: z }); } catch { return false; } };
export const office = () => (validZone(setting('calls_zone')) ? setting('calls_zone') : 'UTC');
const makers = new Map();
const maker = (zone) => { if (!makers.has(zone)) makers.set(zone, new Intl.DateTimeFormat('en-GB', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })); return makers.get(zone); };
const parts = (ms, zone) => Object.fromEntries(maker(zone).formatToParts(ms).map((p) => [p.type, p.value]));
/** For example "2027-01-05T14:30", as the clock on the wall shows it there. */
export const wall = (at, zone) => { const p = parts(new Date(at).getTime(), zone); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`; };
/** From a wall clock time to the moment itself, or null for a time the clocks skip in spring. */
export function moment(local, zone) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(local || '')) return null;
  const want = Date.parse(`${local}:00Z`);
  if (Number.isNaN(want)) return null;
  let t = want;
  for (let i = 0; i < 3; i++) t += want - Date.parse(`${wall(t, zone)}:00Z`);
  return wall(t, zone) === local ? new Date(t).toISOString() : null;
}
/** For example "Tuesday 5 January 2027, 14:30 (Europe/London)". */
export const speak = (iso, zone) => `${new Date(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: zone }).replace(',', '')}, ${wall(iso, zone).slice(11)} (${zone.replace(/_/g, ' ')})`;
export const clock = (iso, zone) => wall(iso, zone).slice(11);
export const dayName = (iso, zone) => new Date(iso).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: zone });
export const addDays = (day, n) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const weekday = (day) => new Date(`${day}T12:00:00Z`).getUTCDay() || 7; // 1 is Monday, 7 is Sunday.
export { weekday };
/** Nine in the morning, office time, a number of working days from now. */
export function workday(n) {
  let day = wall(Date.now(), office()).slice(0, 10);
  for (let left = n; left > 0;) { day = addDays(day, 1); if (weekday(day) < 6) left--; }
  return moment(`${day}T09:00`, office());
}
/** A calendar file. Phones and mail programs update the same entry when `version` goes up. */
export function calendar({ id, version = 0, starts, minutes, title, text, url, cancelled }) {
  const stamp = (d) => new Date(d).toISOString().replace(/[-:]|\.\d{3}/g, ''), e = (s) => String(s).replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, '\\n');
  const fold = (l) => { const out = []; for (let s = [...l]; s.length;) out.push(s.splice(0, out.length ? 36 : 37).join('')); return out.join('\r\n '); }; // At most 75 bytes, even when every letter takes two.
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Whitmore Digital Capital//EN', 'METHOD:PUBLISH', 'BEGIN:VEVENT', `UID:${id}`, `SEQUENCE:${version}`, `DTSTAMP:${stamp(Date.now())}`, `DTSTART:${stamp(starts)}`, `DTEND:${stamp(Date.parse(starts) + minutes * 60e3)}`, `SUMMARY:${e(title)}`, `DESCRIPTION:${e(text)}`, `URL:${url}`, `STATUS:${cancelled ? 'CANCELLED' : 'CONFIRMED'}`, 'END:VEVENT', 'END:VCALENDAR', ''].map(fold).join('\r\n');
}
