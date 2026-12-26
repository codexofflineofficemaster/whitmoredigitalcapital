/** Support hours, days the team is closed, and working-day deadlines. Nothing is shown to customers until hours are saved. */
import { setting, setSetting } from './db.js';

export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const SUGGESTED = { tz: 'America/New_York', days: Object.fromEntries([1, 2, 3, 4, 5].map((d) => [d, ['09:00', '17:00']])), closed: [] };
export const zones = () => Intl.supportedValuesOf('timeZone').concat('UTC').filter((z, i, a) => a.indexOf(z) === i);
/** The saved hours, or null when none are set. */
export function hours() { try { const x = JSON.parse(setting('support_hours')); return x?.tz && Object.keys(x.days).length ? x : null; } catch { return null; } }

/** A moment as the clock on the wall shows it there: { day: '2026-12-28', time: '09:00', week: 1 }. */
export function local(at, tz) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(at).map((x) => [x.type, x.value]));
  const day = `${p.year}-${p.month}-${p.day}`;
  return { day, time: `${p.hour}:${p.minute}`, week: new Date(`${day}T00:00:00Z`).getUTCDay() };
}
/** The moment when the clock there shows this day and time. Asked twice, because the first guess can fall on the other side of a clock change. */
export function moment(day, time, tz) {
  const want = Date.parse(`${day}T${time}:00Z`); let at = want;
  for (let i = 0; i < 2; i++) { const l = local(at, tz); at += want - Date.parse(`${l.day}T${l.time}:00Z`); }
  return new Date(at);
}
const plus = (day, n) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const on = (x, day) => (x.closed.includes(day) ? null : x.days[new Date(`${day}T00:00:00Z`).getUTCDay()] || null);
/** A day that ends at midnight is kept as 24:00. */
const allDay = (h) => h?.[0] === '00:00' && h[1] === '24:00';
/** True when every day is open around the clock. */
export const always = (x = hours()) => !!x && DAYS.every((_, d) => allDay(x.days[d]));
/** { open, until } while open, where until is null when no end is in sight, { open: false, next } while closed. Null when no hours are set. */
export function state(at = new Date(), x = hours()) {
  if (!x) return null;
  const l = local(at, x.tz), today = on(x, l.day);
  if (today && l.time >= today[0] && l.time < today[1]) {
    let day = l.day, h = today;
    // Hours that run past midnight into the next day are one stretch.
    for (let i = 1; h[1] === '24:00'; i++) { const next = on(x, plus(l.day, i)); if (next?.[0] !== '00:00') break; if (i > 14) return { open: true, until: null }; day = plus(l.day, i); h = next; }
    return { open: true, until: moment(day, h[1], x.tz), sameDay: day === l.day };
  }
  for (let i = 0; i < 60; i++) { const day = plus(l.day, i), h = on(x, day); if (h && (i || l.time < h[0])) return { open: false, next: moment(day, h[0], x.tz) }; }
  return { open: false, next: null };
}
const place = (tz) => (tz === 'UTC' ? 'UTC' : `${tz.split('/').at(-1).replaceAll('_', ' ')} time`);
/** One plain sentence for the chat and the contact page, or '' when no hours are set. */
export function nowText(at = new Date()) {
  const x = hours(), s = state(at, x);
  if (!s) return '';
  if (s.open && !s.until) return always(x) ? 'Our team is available now, 24 hours a day.' : 'Our team is available now.';
  if (s.open && !s.sameDay) return 'Our team is available now.';
  if (s.open) return `Our team is available now, until ${local(s.until, x.tz).time} (${place(x.tz)}).`;
  if (!s.next) return 'Our team is away at the moment.';
  const n = local(s.next, x.tz), today = local(at, x.tz).day;
  const day = n.day === today ? 'today' : n.day === plus(today, 1) ? 'tomorrow' : `on ${DAYS[n.week]} ${new Date(`${n.day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })}`;
  return `Our team is away now and is back ${day} at ${n.time} (${place(x.tz)}).`;
}
/** The week in a few lines, joining days that share the same hours: [['Monday to Friday', '09:00 to 17:00'], ...]. */
export function week(x = hours()) {
  if (!x) return [];
  const out = [];
  for (const d of [1, 2, 3, 4, 5, 6, 0]) {
    const t = allDay(x.days[d]) ? 'Open 24 hours' : x.days[d]?.join(' to ') || 'Closed', last = out.at(-1);
    if (last?.[2] === t) last[1] = DAYS[d]; else out.push([DAYS[d], DAYS[d], t]);
  }
  return out.map(([a, b, t]) => [out.length === 1 ? 'Every day' : a === b ? a : `${a} to ${b}`, t]);
}
export const zoneName = () => { const x = hours(); return x ? place(x.tz) : ''; };
export const closedDays = (at = new Date()) => { const x = hours(); return x ? x.closed.filter((d) => d >= local(at, x.tz).day) : []; };

/** Saves the form. Returns what is wrong, or ''. */
export function saveHours(b) {
  if (b.do === 'clear') { setSetting('support_hours', ''); return ''; }
  if (!zones().includes(b.tz)) return 'Choose a time zone from the list.';
  const days = {}, time = /^([01]\d|2[0-3]):[0-5]\d$/;
  for (let d = 0; d < 7; d++) {
    if (b.always === '1') { days[d] = ['00:00', '24:00']; continue; }
    if (b[`on${d}`] !== '1') continue;
    const from = b[`from${d}`], to = b[`to${d}`] === '00:00' ? '24:00' : b[`to${d}`];
    if (!time.test(from) || !time.test(b[`to${d}`]) || from >= to) return `${DAYS[d]}: the closing time must be later than the opening time.`;
    days[d] = [from, to];
  }
  if (!Object.keys(days).length) return 'Tick at least one day.';
  const closed = [...new Set(String(b.closed || '').split(/[\s,]+/).filter(Boolean))].sort(), wrong = closed.find((d) => !/^\d{4}-\d\d-\d\d$/.test(d) || new Date(`${d}T00:00:00Z`).toJSON()?.slice(0, 10) !== d);
  if (wrong) return `"${wrong.slice(0, 20)}" is not a date. Write each one as year-month-day, for example 2026-12-25.`;
  setSetting('support_hours', JSON.stringify({ tz: b.tz, days, closed: closed.slice(0, 200) }));
  return '';
}

/** The end of the nth working day after a moment. Working days are Monday to Friday, without the days the team is closed. */
export function workdaysAfter(iso, n) {
  const x = hours() || { tz: 'UTC', closed: [] };
  let day = local(new Date(iso), x.tz).day, left = n;
  while (left > 0) { day = plus(day, 1); const w = new Date(`${day}T00:00:00Z`).getUTCDay(); if (w && w < 6 && !x.closed.includes(day)) left--; }
  return new Date(moment(plus(day, 1), '00:00', x.tz) - 1000).toISOString();
}
