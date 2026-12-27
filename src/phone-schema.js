/** Tables for calls, texts, salespeople's calendars, meeting notes and call quality. Safe to repeat at every start. Described in docs/calls-and-meetings.md. */
export function phoneSchema(db) {
  const add = (t, c, type) => db.prepare(`PRAGMA table_info(${t})`).all().some((x) => x.name === c) || db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${type}`);
  // 'sales' follows every sales rule. 'service' is something the person asked for, such as a reminder. 'booked' is a call at a time they chose.
  add('outreach_items', 'purpose', "TEXT NOT NULL DEFAULT 'sales'");
  for (const c of ['line', 'language', 'country']) add('sales_calls', c, 'TEXT');
  add('sales_calls', 'text_ok', 'INTEGER NOT NULL DEFAULT 0');
  add('crm_meetings', 'zone', 'TEXT'); add('crm_meetings', 'text_ok', 'INTEGER NOT NULL DEFAULT 0');
  for (const c of ['invited', 'moves', 'day_sent', 'hour_sent']) add('crm_meetings', c, 'INTEGER NOT NULL DEFAULT 0');
  db.exec(`
CREATE TABLE IF NOT EXISTS phone_calls(id INTEGER PRIMARY KEY AUTOINCREMENT, item_id TEXT UNIQUE REFERENCES outreach_items(id) ON DELETE SET NULL, ref TEXT UNIQUE, person_id INTEGER REFERENCES crm_people(id) ON DELETE CASCADE,
  deal_id INTEGER REFERENCES crm_deals(id) ON DELETE SET NULL, direction TEXT NOT NULL CHECK(direction IN ('in','out')), admin_id INTEGER, code TEXT, ticket_id INTEGER, state TEXT NOT NULL CHECK(state IN ('calling','active','done','missed','failed','unknown')),
  consent TEXT NOT NULL DEFAULT 'not_asked' CHECK(consent IN ('not_asked','agreed','refused')), consent_by INTEGER, consent_at TEXT, turn INTEGER NOT NULL DEFAULT 0, last TEXT, seconds INTEGER, result TEXT, notes TEXT NOT NULL DEFAULT '', created TEXT NOT NULL, updated TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS i_phone_person ON phone_calls(person_id);
CREATE TABLE IF NOT EXISTS phone_recordings(ref TEXT PRIMARY KEY, call_id INTEGER NOT NULL, until TEXT NOT NULL, created TEXT NOT NULL, deleted TEXT);
-- A recording never outlives the record of its call: the hourly job deletes it at the supplier.
CREATE TRIGGER IF NOT EXISTS phone_call_gone AFTER DELETE ON phone_calls BEGIN UPDATE phone_recordings SET until='2000-01-01' WHERE call_id=OLD.id AND deleted IS NULL; END;
CREATE TABLE IF NOT EXISTS phone_events(id TEXT PRIMARY KEY, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS phone_costs(ref TEXT PRIMARY KEY, kind TEXT NOT NULL, units REAL NOT NULL, amount REAL NOT NULL, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS phone_checks(code TEXT NOT NULL, list TEXT NOT NULL, listed INTEGER NOT NULL CHECK(listed IN (0,1)), checked TEXT NOT NULL, admin_id INTEGER, PRIMARY KEY(code,list));
CREATE TABLE IF NOT EXISTS channel_permits(id INTEGER PRIMARY KEY AUTOINCREMENT, channel TEXT NOT NULL CHECK(channel IN ('sms','whatsapp')), supplier TEXT NOT NULL, document TEXT NOT NULL, valid_to TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'recorded' CHECK(state IN ('recorded','confirmed','ended')), recorded_by INTEGER NOT NULL, recorded TEXT NOT NULL, confirmed_by INTEGER, confirmed TEXT, ended_by INTEGER, ended TEXT, CHECK(confirmed_by IS NULL OR confirmed_by<>recorded_by));
CREATE TRIGGER IF NOT EXISTS channel_permits_kept BEFORE DELETE ON channel_permits BEGIN SELECT RAISE(ABORT,'immutable record'); END;
CREATE TABLE IF NOT EXISTS whatsapp_templates(copy_id INTEGER PRIMARY KEY, name TEXT NOT NULL, language TEXT NOT NULL, admin_id INTEGER, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS meeting_hosts(admin_id INTEGER PRIMARY KEY, phone TEXT NOT NULL DEFAULT '', lines TEXT NOT NULL DEFAULT '[]', languages TEXT NOT NULL DEFAULT '[]', countries TEXT NOT NULL DEFAULT '[]', zone TEXT NOT NULL DEFAULT '', hours TEXT NOT NULL DEFAULT '', most INTEGER NOT NULL DEFAULT 0, updated TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS meeting_calendars(admin_id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('google','microsoft','simulated')), refresh TEXT NOT NULL, address TEXT NOT NULL DEFAULT '', synced TEXT, error TEXT, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS meeting_busy(admin_id INTEGER NOT NULL, starts TEXT NOT NULL, ends TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS i_busy ON meeting_busy(admin_id,starts);
CREATE TABLE IF NOT EXISTS meeting_links(kind TEXT NOT NULL CHECK(kind IN ('call','meeting')), ref_id INTEGER NOT NULL, admin_id INTEGER NOT NULL, ext TEXT NOT NULL, version TEXT NOT NULL, PRIMARY KEY(kind,ref_id));
CREATE TABLE IF NOT EXISTS meeting_notes(kind TEXT NOT NULL CHECK(kind IN ('call','meeting','phone')), ref_id INTEGER NOT NULL, person_id INTEGER REFERENCES crm_people(id) ON DELETE CASCADE, admin_id INTEGER NOT NULL, summary TEXT NOT NULL, open TEXT NOT NULL DEFAULT '', next_step TEXT NOT NULL DEFAULT '', drafted TEXT NOT NULL DEFAULT 'person', checked TEXT, updated TEXT NOT NULL, PRIMARY KEY(kind,ref_id));
CREATE TABLE IF NOT EXISTS call_reviews(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, ref_id INTEGER NOT NULL, week TEXT NOT NULL, seller INTEGER NOT NULL, reviewer INTEGER, answers TEXT, note TEXT NOT NULL DEFAULT '', created TEXT NOT NULL, done TEXT, UNIQUE(kind,ref_id), CHECK(reviewer IS NULL OR reviewer<>seller));`);
}
