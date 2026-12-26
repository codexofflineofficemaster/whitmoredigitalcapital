/**
 * Tables for fraud alerts, complaints, the status page and off-site backups.
 * Every statement is safe to repeat, so this runs at each start instead of taking a number in STEPS (db.js).
 */
export function safetySchema(db) {
  db.exec(`
CREATE TABLE IF NOT EXISTS account_events(id INTEGER PRIMARY KEY, customer_id INTEGER, kind TEXT NOT NULL, net TEXT, created TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS i_account_events ON account_events(customer_id,created);
CREATE INDEX IF NOT EXISTS i_account_events_net ON account_events(net,kind,created);
CREATE TABLE IF NOT EXISTS fraud_alerts(id INTEGER PRIMARY KEY, key TEXT UNIQUE NOT NULL, rule TEXT NOT NULL, level TEXT NOT NULL CHECK(level IN ('high','watch')),
  customer_id INTEGER, ref TEXT, detail TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','cleared','confirmed')),
  note TEXT, admin_id INTEGER, created TEXT NOT NULL, decided TEXT);
CREATE INDEX IF NOT EXISTS i_fraud_status ON fraud_alerts(status,created);
CREATE INDEX IF NOT EXISTS i_fraud_ref ON fraud_alerts(ref);
CREATE TABLE IF NOT EXISTS complaints(ticket_id INTEGER PRIMARY KEY, opened TEXT NOT NULL, ack_due TEXT NOT NULL, answer_due TEXT NOT NULL, final_due TEXT NOT NULL,
  handler INTEGER, acked TEXT, held TEXT, answered TEXT, outcome TEXT, cause TEXT, lesson TEXT, warned TEXT);
CREATE TABLE IF NOT EXISTS status_days(part TEXT NOT NULL, day TEXT NOT NULL, good INTEGER NOT NULL DEFAULT 0, bad INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(part,day));
CREATE TABLE IF NOT EXISTS incidents(id INTEGER PRIMARY KEY, title TEXT NOT NULL, planned INTEGER NOT NULL DEFAULT 0, impact TEXT NOT NULL CHECK(impact IN ('minor','major')),
  parts TEXT NOT NULL, state TEXT NOT NULL, starts TEXT NOT NULL, ends TEXT, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS incident_updates(id INTEGER PRIMARY KEY, incident_id INTEGER NOT NULL REFERENCES incidents(id) ON DELETE CASCADE, state TEXT NOT NULL, body TEXT NOT NULL, admin_id INTEGER, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS backup_runs(id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('copy','test')), status TEXT NOT NULL CHECK(status IN ('running','ok','failed')),
  name TEXT, bytes INTEGER, sha TEXT, detail TEXT, started TEXT NOT NULL, ended TEXT);
`);
  // The opening hours: around the clock, except on Sundays. They go in only when nobody has saved or removed hours in the admin.
  const days = Object.fromEntries([1, 2, 3, 4, 5, 6].map((d) => [d, ['00:00', '24:00']]));
  db.prepare("INSERT OR IGNORE INTO settings(key,value) VALUES('support_hours',?)").run(JSON.stringify({ tz: 'America/Chicago', days, closed: [] }));
}
