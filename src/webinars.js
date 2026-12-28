/** Online sessions people can join. The team runs them in its own video service; this keeps the list, the places and the emails. */
import { all, one, run, now } from './db.js';
import { sendTemplate, link, canSend } from './mail.js';
import { sign } from './security.js';
import { office, speak, validZone, calendar } from './worktime.js';
import { touch } from './sources.js';

export const getWebinar = (id) => one('SELECT * FROM sales_webinars WHERE id=?', Number(id) || 0);
export const bySlug = (slug) => one("SELECT * FROM sales_webinars WHERE slug=? AND status<>'draft'", slug);
/** A free address made from the title. */
export function webinarSlug(title) {
  const base = title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'webinar'; let slug = base;
  for (let i = 2; one('SELECT 1 FROM sales_webinars WHERE slug=?', slug) || slug === 'place'; i++) slug = `${base}-${i}`;
  return slug;
}
/** A draft that still needs a speaker and, if none was planned, a time. */
export const draftWebinar = ({ title, about, starts }) => Number(run("INSERT INTO sales_webinars(slug,title,speaker,about,minutes,starts,status,created) VALUES(?,?,'',?,45,?,'draft',?)", webinarSlug(title), title, about, starts || new Date(Date.now() + 14 * 864e5).toISOString(), now()).lastInsertRowid);
const over = (w) => Date.parse(w.starts) + w.minutes * 60e3 < Date.now();
export const upcoming = () => all("SELECT * FROM sales_webinars WHERE status='open' ORDER BY starts").filter((w) => !over(w));
export const past = () => all("SELECT * FROM sales_webinars WHERE status='open' ORDER BY starts DESC").filter(over);
export { over };
export const places = (id) => all('SELECT * FROM sales_seats WHERE webinar_id=? AND gone=0 ORDER BY id', id);
export const seatLink = (id) => `/webinars/place/${id}?s=${sign(`seat:${id}`)}`;
export const getSeat = (id) => one('SELECT * FROM sales_seats WHERE id=?', Number(id) || 0);
export const how = (w) => (w.join_url ? `Join here at that time: ${w.join_url}` : 'We will send you the link to join before it starts.');
const tell = (key, w, s) => sendTemplate(key, s.email, { name: s.name.split(' ')[0], title: w.title, when: speak(w.starts, s.zone), how: how(w), link: link(seatLink(s.id)) });

export function joinWebinar(w, { email, name, zone, src, customerId = null }) {
  const mail = email.toLowerCase().trim(), old = one('SELECT * FROM sales_seats WHERE webinar_id=? AND email=?', w.id, mail), left = Date.parse(w.starts) - Date.now();
  if (old && !old.gone) return tell('webinar_joined', w, old);
  const day = left < 26 * 36e5 ? 1 : 0, hour = left < 2 * 36e5 && w.join_url ? 1 : 0;
  run('INSERT INTO sales_seats(webinar_id,email,name,zone,day_sent,hour_sent,created) VALUES(?,?,?,?,?,?,?) ON CONFLICT(webinar_id,email) DO UPDATE SET gone=0,name=excluded.name,zone=excluded.zone,day_sent=excluded.day_sent,hour_sent=excluded.hour_sent', w.id, mail, name.trim().slice(0, 80), validZone(zone) ? zone : office(), day, hour, now());
  if (!old) touch('webinar', src, { customerId });
  return tell('webinar_joined', w, one('SELECT * FROM sales_seats WHERE webinar_id=? AND email=?', w.id, mail));
}
/** The same words to everyone with a place. `say` gets each person's place, so that times are in their own zone. */
export function tellEveryone(w, subject, say) {
  const list = places(w.id);
  for (const s of list) sendTemplate('webinar_note', s.email, { subject, name: s.name.split(' ')[0], message: say(s), link: link(`/webinars/${w.slug}`) });
  return list.length;
}
export const seatFile = (w, s) => calendar({ id: `webinar-${w.id}@${new URL(link('/')).hostname}`, version: Math.floor(Date.now() / 1000) - 1.7e9, starts: w.starts, minutes: w.minutes, title: w.title, text: how(w), url: link(`/webinars/${w.slug}`), cancelled: w.status === 'cancelled' || !!s.gone });
export function remindWebinars() {
  if (!canSend()) return;
  for (const [col, h] of [['hour_sent', 1], ['day_sent', 24]]) for (const w of all("SELECT * FROM sales_webinars WHERE status='open' AND starts>? AND starts<=?", now(), new Date(Date.now() + h * 36e5).toISOString())) {
    if (col === 'hour_sent' && !w.join_url) continue; // Waits until the team adds the link.
    for (const s of places(w.id).filter((x) => !x[col])) { run(`UPDATE sales_seats SET day_sent=1${col === 'hour_sent' ? ',hour_sent=1' : ''} WHERE id=?`, s.id); tell('webinar_reminder', w, s); }
  }
}
export const leaveSeat = (id) => run('UPDATE sales_seats SET gone=1 WHERE id=?', id);
