/**
 * Tables for sales and marketing: enquiries, follow-ups, calls, email series, reviews, webinars and where people came from.
 * Everything here can run again without harm, so it runs at every start and does not take a number in STEPS.
 * That keeps it independent of the other schema steps, whichever of them reaches a server first.
 */
import { TEMPLATES } from './defaults.js';
import { SERIES } from './series-copy.js';

export const SALES_TEMPLATES = ['call_booked', 'call_reminder', 'call_cancelled', 'sales_alert', 'webinar_joined', 'webinar_reminder', 'webinar_note', 'review_ask'];
export function salesSchema(db) {
  db.exec(`
CREATE TABLE IF NOT EXISTS sales_leads(id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, company TEXT, phone TEXT,
  kind TEXT NOT NULL DEFAULT 'person', interest TEXT, stage TEXT NOT NULL DEFAULT 'new', channel TEXT NOT NULL, campaign TEXT NOT NULL DEFAULT '', heard TEXT,
  customer_id INTEGER, owner INTEGER, created TEXT NOT NULL, updated TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sales_events(id INTEGER PRIMARY KEY, lead_id INTEGER NOT NULL REFERENCES sales_leads(id) ON DELETE CASCADE, body TEXT NOT NULL,
  note INTEGER NOT NULL DEFAULT 0, admin_id INTEGER, ticket_id INTEGER, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sales_tasks(id INTEGER PRIMARY KEY, lead_id INTEGER NOT NULL REFERENCES sales_leads(id) ON DELETE CASCADE, title TEXT NOT NULL,
  due TEXT NOT NULL, owner INTEGER, done TEXT, reminded TEXT, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sales_calls(id INTEGER PRIMARY KEY, lead_id INTEGER NOT NULL REFERENCES sales_leads(id) ON DELETE CASCADE, starts TEXT NOT NULL, minutes INTEGER NOT NULL,
  zone TEXT NOT NULL, phone TEXT, topic TEXT, status TEXT NOT NULL DEFAULT 'booked' CHECK(status IN ('booked','cancelled','done','missed')),
  moves INTEGER NOT NULL DEFAULT 0, day_sent INTEGER NOT NULL DEFAULT 0, hour_sent INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sales_series(key TEXT PRIMARY KEY, live INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS sales_steps(id INTEGER PRIMARY KEY, series TEXT NOT NULL REFERENCES sales_series(key), wait INTEGER NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL, pos INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sales_runs(id INTEGER PRIMARY KEY, series TEXT NOT NULL, email TEXT NOT NULL, name TEXT NOT NULL, sent INTEGER NOT NULL DEFAULT 0,
  next_at TEXT, status TEXT NOT NULL DEFAULT 'active', why TEXT, created TEXT NOT NULL, UNIQUE(series,email));
CREATE TABLE IF NOT EXISTS sales_reviews(id INTEGER PRIMARY KEY, customer_id INTEGER UNIQUE NOT NULL, name TEXT NOT NULL, rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
  body TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'waiting' CHECK(status IN ('waiting','published','held')), reason TEXT, reply TEXT, created TEXT NOT NULL, updated TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sales_asked(customer_id INTEGER PRIMARY KEY, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sales_webinars(id INTEGER PRIMARY KEY, slug TEXT UNIQUE NOT NULL, title TEXT NOT NULL, about TEXT NOT NULL, speaker TEXT NOT NULL, starts TEXT NOT NULL, minutes INTEGER NOT NULL,
  join_url TEXT NOT NULL DEFAULT '', video_url TEXT NOT NULL DEFAULT '', video_sent TEXT, status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','open','cancelled')), created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sales_seats(id INTEGER PRIMARY KEY, webinar_id INTEGER NOT NULL REFERENCES sales_webinars(id) ON DELETE CASCADE, email TEXT NOT NULL, name TEXT NOT NULL,
  zone TEXT NOT NULL, gone INTEGER NOT NULL DEFAULT 0, day_sent INTEGER NOT NULL DEFAULT 0, hour_sent INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL, UNIQUE(webinar_id,email));
CREATE TABLE IF NOT EXISTS sales_visits(day TEXT NOT NULL, channel TEXT NOT NULL, campaign TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY(day,channel,campaign));
CREATE TABLE IF NOT EXISTS sales_touches(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, channel TEXT NOT NULL, campaign TEXT NOT NULL, heard TEXT, customer_id INTEGER, lead_id INTEGER, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sales_spend(month TEXT NOT NULL, channel TEXT NOT NULL, amount REAL NOT NULL, PRIMARY KEY(month,channel));
CREATE INDEX IF NOT EXISTS i_sales_due ON sales_tasks(due) WHERE done IS NULL; CREATE INDEX IF NOT EXISTS i_sales_run ON sales_runs(next_at) WHERE status='active';
CREATE INDEX IF NOT EXISTS i_sales_touch ON sales_touches(created);`);
  // Two people can each hold a call at the same time, but nobody holds two. A call without a host counts as one more person.
  if (!db.prepare('PRAGMA table_info(sales_calls)').all().some((c) => c.name === 'host')) db.exec('ALTER TABLE sales_calls ADD COLUMN host INTEGER');
  db.exec("DROP INDEX IF EXISTS i_call_once; CREATE UNIQUE INDEX IF NOT EXISTS i_call_host ON sales_calls(coalesce(host,0),starts) WHERE status='booked'");
  for (const k of SALES_TEMPLATES) db.prepare('INSERT OR IGNORE INTO templates VALUES(?,?,?)').run(k, TEMPLATES[k].subject, TEMPLATES[k].body);
  // The starting emails go in once, together with their series, so emails the team deletes stay deleted.
  for (const [key, s] of Object.entries(SERIES)) {
    if (!db.prepare('INSERT OR IGNORE INTO sales_series(key) VALUES(?)').run(key).changes) continue;
    s.steps.forEach((x, i) => db.prepare('INSERT INTO sales_steps(series,wait,subject,body,pos) VALUES(?,?,?,?,?)').run(key, x.wait, x.subject, x.body, i));
  }
}
