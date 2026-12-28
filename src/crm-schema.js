/** Tables for companies, people, deals and the work around them. Safe to repeat at every start. The formats are described in docs/sales-records.md. */
export function crmSchema(db) {
  db.exec(`
CREATE TABLE IF NOT EXISTS crm_companies(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, match TEXT NOT NULL, country TEXT, region TEXT NOT NULL DEFAULT '', type TEXT NOT NULL DEFAULT '', website TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '', source TEXT NOT NULL, customer_id INTEGER, created TEXT NOT NULL, updated TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS i_crm_company ON crm_companies(match);
CREATE TABLE IF NOT EXISTS crm_people(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, match TEXT NOT NULL, country TEXT, region TEXT NOT NULL DEFAULT '', audience TEXT NOT NULL DEFAULT 'private',
  company_id INTEGER REFERENCES crm_companies(id) ON DELETE SET NULL, job TEXT NOT NULL DEFAULT '', zone TEXT NOT NULL DEFAULT '', source TEXT NOT NULL DEFAULT '', campaign TEXT NOT NULL DEFAULT '', inbound TEXT,
  customer_id INTEGER, opted_out TEXT, paused TEXT, created TEXT NOT NULL, updated TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS i_crm_customer ON crm_people(customer_id);
CREATE TABLE IF NOT EXISTS crm_points(id INTEGER PRIMARY KEY AUTOINCREMENT, person_id INTEGER NOT NULL REFERENCES crm_people(id) ON DELETE CASCADE, kind TEXT NOT NULL CHECK(kind IN ('email','phone','profile')),
  value TEXT NOT NULL, code TEXT NOT NULL, checked TEXT, source TEXT NOT NULL, created TEXT NOT NULL, UNIQUE(person_id,kind,code));
CREATE INDEX IF NOT EXISTS i_crm_point ON crm_points(code);
CREATE TABLE IF NOT EXISTS crm_deals(id INTEGER PRIMARY KEY AUTOINCREMENT, person_id INTEGER NOT NULL REFERENCES crm_people(id) ON DELETE CASCADE, company_id INTEGER REFERENCES crm_companies(id) ON DELETE SET NULL,
  line TEXT NOT NULL, stage TEXT NOT NULL DEFAULT 'new', interest TEXT NOT NULL DEFAULT '', owner_kind TEXT CHECK(owner_kind IN ('person','ai')), owner_id INTEGER, owner_rev INTEGER NOT NULL DEFAULT 1,
  next_step TEXT NOT NULL DEFAULT '', closed_why TEXT, stage_at TEXT NOT NULL, created TEXT NOT NULL, updated TEXT NOT NULL, CHECK((owner_kind='person')=(owner_id IS NOT NULL) OR owner_kind IS NULL));
CREATE UNIQUE INDEX IF NOT EXISTS i_crm_deal_once ON crm_deals(person_id,line) WHERE stage NOT IN ('customer','closed');
CREATE TABLE IF NOT EXISTS crm_moves(id INTEGER PRIMARY KEY, deal_id INTEGER NOT NULL REFERENCES crm_deals(id) ON DELETE CASCADE, was TEXT, stage TEXT NOT NULL, admin_id INTEGER, why TEXT, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS crm_events(id INTEGER PRIMARY KEY, person_id INTEGER NOT NULL REFERENCES crm_people(id) ON DELETE CASCADE, deal_id INTEGER REFERENCES crm_deals(id) ON DELETE SET NULL, kind TEXT NOT NULL DEFAULT 'event',
  body TEXT NOT NULL, admin_id INTEGER, ticket_id INTEGER, lead_event INTEGER UNIQUE, created TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS i_crm_event ON crm_events(person_id);
CREATE TABLE IF NOT EXISTS crm_tasks(id INTEGER PRIMARY KEY, person_id INTEGER NOT NULL REFERENCES crm_people(id) ON DELETE CASCADE, deal_id INTEGER REFERENCES crm_deals(id) ON DELETE CASCADE, title TEXT NOT NULL, due TEXT NOT NULL,
  owner INTEGER, done TEXT, reminded TEXT, lead_task INTEGER UNIQUE, created TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS i_crm_due ON crm_tasks(due) WHERE done IS NULL;
CREATE TABLE IF NOT EXISTS crm_meetings(id INTEGER PRIMARY KEY, person_id INTEGER NOT NULL REFERENCES crm_people(id) ON DELETE CASCADE, deal_id INTEGER REFERENCES crm_deals(id) ON DELETE CASCADE, host INTEGER NOT NULL, starts TEXT NOT NULL,
  minutes INTEGER NOT NULL, topic TEXT NOT NULL DEFAULT '', place TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'booked' CHECK(status IN ('booked','cancelled','done','missed')), created TEXT NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS i_crm_meeting ON crm_meetings(host,starts) WHERE status='booked';
CREATE TABLE IF NOT EXISTS consents(id INTEGER PRIMARY KEY, person_id INTEGER NOT NULL REFERENCES crm_people(id) ON DELETE CASCADE, channel TEXT NOT NULL, purpose TEXT NOT NULL, words TEXT NOT NULL, place TEXT NOT NULL, proof TEXT NOT NULL,
  given TEXT NOT NULL, recorded_by INTEGER, created TEXT NOT NULL, withdrawn TEXT);
CREATE INDEX IF NOT EXISTS i_consent ON consents(person_id);
CREATE TABLE IF NOT EXISTS crm_refs(lead_id INTEGER PRIMARY KEY, person_id INTEGER NOT NULL REFERENCES crm_people(id) ON DELETE CASCADE, deal_id INTEGER REFERENCES crm_deals(id) ON DELETE SET NULL, seen TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS crm_merged(kind TEXT NOT NULL, old_id INTEGER NOT NULL, new_id INTEGER NOT NULL, admin_id INTEGER, created TEXT NOT NULL, PRIMARY KEY(kind,old_id));
CREATE TABLE IF NOT EXISTS crm_apart(a INTEGER NOT NULL, b INTEGER NOT NULL, admin_id INTEGER, created TEXT NOT NULL, PRIMARY KEY(a,b));
CREATE TABLE IF NOT EXISTS crm_views(id INTEGER PRIMARY KEY, admin_id INTEGER NOT NULL, name TEXT NOT NULL, query TEXT NOT NULL, UNIQUE(admin_id,name));
CREATE TABLE IF NOT EXISTS outreach_items(id TEXT PRIMARY KEY, key TEXT UNIQUE NOT NULL, person_id INTEGER NOT NULL REFERENCES crm_people(id) ON DELETE CASCADE, deal_id INTEGER NOT NULL REFERENCES crm_deals(id) ON DELETE CASCADE,
  point_id INTEGER NOT NULL REFERENCES crm_points(id) ON DELETE CASCADE, channel TEXT NOT NULL, campaign TEXT, copy_id INTEGER NOT NULL, text TEXT NOT NULL, actor_kind TEXT NOT NULL, actor_id INTEGER,
  state TEXT NOT NULL CHECK(state IN ('waiting','sending','sent','blocked','cancelled','failed','unknown')), tries INTEGER NOT NULL DEFAULT 0, why TEXT, supplier_ref TEXT, supplier_status TEXT, send_at TEXT NOT NULL, sent TEXT, created TEXT NOT NULL, updated TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS i_item_wait ON outreach_items(send_at) WHERE state='waiting'; CREATE INDEX IF NOT EXISTS i_item_person ON outreach_items(person_id);
CREATE TABLE IF NOT EXISTS outreach_answers(event TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES outreach_items(id) ON DELETE CASCADE, status TEXT NOT NULL, created TEXT NOT NULL);`);  const add = (t, c, type) => db.prepare(`PRAGMA table_info(${t})`).all().some((x) => x.name === c) || db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${type}`);
  // worth: whole US dollars this may become, as the salesperson guesses. decides: the day they will probably decide.
  add('crm_deals', 'worth', 'INTEGER'); add('crm_deals', 'decides', 'TEXT');
  db.exec('CREATE TABLE IF NOT EXISTS crm_tags(person_id INTEGER NOT NULL REFERENCES crm_people(id) ON DELETE CASCADE, tag TEXT NOT NULL, PRIMARY KEY(person_id,tag)); CREATE INDEX IF NOT EXISTS i_crm_tag ON crm_tags(tag)');
}
