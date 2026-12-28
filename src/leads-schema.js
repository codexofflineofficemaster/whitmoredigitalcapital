/** Tables for lead sources: supplier terms, what was asked and what it cost, where every detail came from, event lists, partners and personal links. Safe to repeat at every start. The formats are described in docs/lead-sourcing.md. */
export function leadsSchema(db) {
  const fixed = ['id', 'source', 'version', 'name', 'kind', 'connector', 'link', 'read_on', 'uses', 'channels', 'keep_days', 'approval', 'valid_to', 'notes', 'recorded_by', 'recorded'];
  db.exec(`
CREATE TABLE IF NOT EXISTS data_sources(id INTEGER PRIMARY KEY AUTOINCREMENT, source INTEGER NOT NULL, version INTEGER NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('supplier','register')), connector TEXT,
  link TEXT NOT NULL, read_on TEXT NOT NULL, uses TEXT NOT NULL, channels TEXT NOT NULL, keep_days INTEGER NOT NULL CHECK(keep_days>0), approval TEXT NOT NULL DEFAULT '', valid_to TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '',
  practice INTEGER NOT NULL DEFAULT 0, state TEXT NOT NULL CHECK(state IN ('recorded','confirmed','replaced','withdrawn')), recorded_by INTEGER, recorded TEXT NOT NULL, confirmed_by INTEGER, confirmed TEXT, ended_by INTEGER, ended TEXT, why TEXT,
  UNIQUE(source,version), CHECK(confirmed_by IS NULL OR confirmed_by IS NOT recorded_by), CHECK(kind='register' OR approval<>''));
CREATE UNIQUE INDEX IF NOT EXISTS i_source_one ON data_sources(source) WHERE state='confirmed';
CREATE TRIGGER IF NOT EXISTS data_sources_kept BEFORE DELETE ON data_sources BEGIN SELECT RAISE(ABORT,'immutable record'); END;
CREATE TRIGGER IF NOT EXISTS data_sources_fixed BEFORE UPDATE ON data_sources WHEN ${fixed.concat('practice').map((c) => `NEW.${c} IS NOT OLD.${c}`).join(' OR ')} BEGIN SELECT RAISE(ABORT,'immutable record'); END;
CREATE TABLE IF NOT EXISTS lead_limits(source INTEGER PRIMARY KEY, credits INTEGER NOT NULL DEFAULT 0, stopped TEXT, why TEXT, warned TEXT);
CREATE TABLE IF NOT EXISTS lead_calls(id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT UNIQUE NOT NULL, source INTEGER NOT NULL, terms_id INTEGER NOT NULL REFERENCES data_sources(id), job TEXT NOT NULL, about TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL CHECK(state IN ('asking','done','failed','unknown')), credits INTEGER NOT NULL, found INTEGER, error TEXT, admin_id INTEGER, at TEXT NOT NULL, ended TEXT);
CREATE INDEX IF NOT EXISTS i_lead_call ON lead_calls(source,at);
CREATE TABLE IF NOT EXISTS lead_results(id INTEGER PRIMARY KEY, call_id INTEGER NOT NULL REFERENCES lead_calls(id) ON DELETE CASCADE, kind TEXT NOT NULL CHECK(kind IN ('person','company')), data TEXT NOT NULL,
  person_id INTEGER REFERENCES crm_people(id) ON DELETE CASCADE, company_id INTEGER REFERENCES crm_companies(id) ON DELETE CASCADE, created TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS i_lead_result ON lead_results(call_id);
CREATE TABLE IF NOT EXISTS lead_partners(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, country TEXT NOT NULL, regulator TEXT NOT NULL, number TEXT NOT NULL, evidence TEXT NOT NULL, checked TEXT NOT NULL, checked_by INTEGER, expires TEXT,
  agreement TEXT NOT NULL DEFAULT '', agreed_on TEXT, code TEXT UNIQUE NOT NULL, ended TEXT, why TEXT, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS lead_referrals(person_id INTEGER PRIMARY KEY REFERENCES crm_people(id) ON DELETE CASCADE, code TEXT UNIQUE NOT NULL, admin_id INTEGER, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS lead_batches(id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL CHECK(kind IN ('event','partner','file')), label TEXT NOT NULL, partner_id INTEGER, source INTEGER, held TEXT, words TEXT NOT NULL DEFAULT '', proof TEXT NOT NULL DEFAULT '', admin_id INTEGER, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS lead_facts(id INTEGER PRIMARY KEY, person_id INTEGER REFERENCES crm_people(id) ON DELETE CASCADE, company_id INTEGER REFERENCES crm_companies(id) ON DELETE CASCADE, field TEXT NOT NULL, value TEXT NOT NULL, code TEXT NOT NULL,
  used INTEGER NOT NULL, ours TEXT, source INTEGER, terms_id INTEGER REFERENCES data_sources(id), call_id INTEGER, batch_id INTEGER REFERENCES lead_batches(id), ref TEXT NOT NULL DEFAULT '', got TEXT NOT NULL, keep_until TEXT, CHECK((person_id IS NULL)<>(company_id IS NULL)));
CREATE INDEX IF NOT EXISTS i_fact_person ON lead_facts(person_id); CREATE INDEX IF NOT EXISTS i_fact_company ON lead_facts(company_id); CREATE INDEX IF NOT EXISTS i_fact_source ON lead_facts(source,ref);
CREATE TABLE IF NOT EXISTS point_checks(code TEXT PRIMARY KEY, state TEXT NOT NULL CHECK(state IN ('works','bad','unsure')), source INTEGER NOT NULL, at TEXT NOT NULL);`);
  // What a search asked for, encrypted, so that the next page can be asked for.
  if (!db.prepare('PRAGMA table_info(lead_calls)').all().some((c) => c.name === 'asked')) db.exec('ALTER TABLE lead_calls ADD COLUMN asked TEXT');
}
