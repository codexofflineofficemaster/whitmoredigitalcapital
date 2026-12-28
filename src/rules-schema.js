/**
 * Tables for the rules of the sales department: licences, legal approvals, wording, consent, opt-outs, the stop button, the log, and who signed for a step to go live.
 * Everything here can run again without harm, so it runs at every start and takes no number in STEPS. The formats are described in docs/sales-records.md.
 */
export function rulesSchema(db) {
  const kept = (t) => `CREATE TRIGGER IF NOT EXISTS ${t}_kept BEFORE DELETE ON ${t} BEGIN SELECT RAISE(ABORT,'immutable record'); END;`;
  /** Only the state and who changed it may move. Anything else is a new version. */
  const fixed = (t, cols) => `CREATE TRIGGER IF NOT EXISTS ${t}_fixed BEFORE UPDATE ON ${t} WHEN ${cols.map((c) => `NEW.${c} IS NOT OLD.${c}`).join(' OR ')} BEGIN SELECT RAISE(ABORT,'immutable record'); END;`;
  db.exec(`
CREATE TABLE IF NOT EXISTS licences(id INTEGER PRIMARY KEY AUTOINCREMENT, country TEXT NOT NULL, region TEXT NOT NULL DEFAULT '', regulator TEXT NOT NULL, number TEXT NOT NULL,
  version INTEGER NOT NULL, services TEXT NOT NULL, valid_from TEXT NOT NULL, expires TEXT, evidence TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'active' CHECK(state IN ('active','replaced','revoked')), recorded_by INTEGER, recorded TEXT NOT NULL, ended_by INTEGER, ended TEXT, why TEXT,
  UNIQUE(country,region,regulator,number,version));
CREATE UNIQUE INDEX IF NOT EXISTS i_licence_one ON licences(country,region,regulator,number) WHERE state='active';
${kept('licences')}${fixed('licences', ['id', 'country', 'region', 'regulator', 'number', 'version', 'services', 'valid_from', 'expires', 'evidence', 'recorded_by', 'recorded'])}
CREATE TRIGGER IF NOT EXISTS licences_over BEFORE UPDATE ON licences WHEN OLD.state<>'active' BEGIN SELECT RAISE(ABORT,'immutable record'); END;
CREATE TABLE IF NOT EXISTS launch_signs(id INTEGER PRIMARY KEY AUTOINCREMENT, step TEXT NOT NULL, person TEXT NOT NULL, proof TEXT NOT NULL, day TEXT NOT NULL, print TEXT NOT NULL,
  admin_id INTEGER NOT NULL, who TEXT NOT NULL, created TEXT NOT NULL, undone TEXT, undone_by TEXT);
${kept('launch_signs')}${fixed('launch_signs', ['id', 'step', 'person', 'proof', 'day', 'print', 'admin_id', 'who', 'created'])}
CREATE TABLE IF NOT EXISTS market_services(country TEXT NOT NULL, service TEXT NOT NULL, opened TEXT NOT NULL, opened_by INTEGER NOT NULL, PRIMARY KEY(country,service));
CREATE TABLE IF NOT EXISTS country_bans(id INTEGER PRIMARY KEY AUTOINCREMENT, country TEXT NOT NULL, banned INTEGER NOT NULL CHECK(banned IN (0,1)), reason TEXT NOT NULL, source TEXT NOT NULL, admin_id INTEGER NOT NULL, created TEXT NOT NULL);
${kept('country_bans')}${fixed('country_bans', ['id', 'country', 'banned', 'reason', 'source', 'admin_id', 'created'])}
CREATE TABLE IF NOT EXISTS legal_approvals(id INTEGER PRIMARY KEY AUTOINCREMENT, rule INTEGER NOT NULL, version INTEGER NOT NULL, effect TEXT NOT NULL CHECK(effect IN ('allow','block')),
  product TEXT NOT NULL, audiences TEXT NOT NULL, countries TEXT NOT NULL, channels TEXT NOT NULL, consent INTEGER NOT NULL DEFAULT 1, lawyer TEXT NOT NULL, document TEXT NOT NULL,
  valid_from TEXT NOT NULL, valid_to TEXT, reason TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('recorded','confirmed','replaced','withdrawn')),
  recorded_by INTEGER, recorded TEXT NOT NULL, confirmed_by INTEGER, confirmed TEXT, ended_by INTEGER, ended TEXT, why TEXT, UNIQUE(rule,version),
  CHECK(effect='block' OR valid_to IS NOT NULL), CHECK(confirmed_by IS NULL OR confirmed_by IS NOT recorded_by));
${kept('legal_approvals')}${fixed('legal_approvals', ['id', 'rule', 'version', 'effect', 'product', 'audiences', 'countries', 'channels', 'consent', 'lawyer', 'document', 'valid_from', 'valid_to', 'reason', 'recorded_by', 'recorded'])}
CREATE TABLE IF NOT EXISTS copy_blocks(id INTEGER PRIMARY KEY AUTOINCREMENT, number INTEGER NOT NULL, version INTEGER NOT NULL, name TEXT NOT NULL, product TEXT NOT NULL, language TEXT NOT NULL,
  text TEXT NOT NULL, print TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'review' CHECK(state IN ('review','approved','replaced','withdrawn')),
  written_by INTEGER, written TEXT NOT NULL, approved_by INTEGER, approved TEXT, UNIQUE(number,version), CHECK(approved_by IS NULL OR approved_by IS NOT written_by));
${kept('copy_blocks')}${fixed('copy_blocks', ['id', 'number', 'version', 'name', 'product', 'language', 'text', 'print', 'written_by', 'written'])}
CREATE TABLE IF NOT EXISTS suppressions(id INTEGER PRIMARY KEY, code TEXT NOT NULL, kind TEXT NOT NULL, scope TEXT NOT NULL DEFAULT 'all', reason TEXT NOT NULL, source TEXT NOT NULL, created TEXT NOT NULL, lifted TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS i_suppressed ON suppressions(code,scope) WHERE lifted IS NULL;
CREATE TABLE IF NOT EXISTS sales_stops(id INTEGER PRIMARY KEY, scope TEXT NOT NULL, reason TEXT NOT NULL, stopped_by TEXT NOT NULL, stopped TEXT NOT NULL, restarted_by TEXT, restarted TEXT, why TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS i_stop_one ON sales_stops(scope) WHERE restarted IS NULL;
CREATE TABLE IF NOT EXISTS sales_modes(level TEXT NOT NULL CHECK(level IN ('company','campaign','channel','employee','lead')), key TEXT NOT NULL, mode TEXT NOT NULL CHECK(mode IN ('manual','assisted','ai')), PRIMARY KEY(level,key));
CREATE TABLE IF NOT EXISTS outreach_log(id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, outcome TEXT NOT NULL, reasons TEXT NOT NULL,
  person_id INTEGER, deal_id INTEGER, item_id TEXT, channel TEXT, campaign TEXT, rule INTEGER, rule_version INTEGER, licences TEXT NOT NULL DEFAULT '[]', copy_id INTEGER);
CREATE INDEX IF NOT EXISTS i_log_person ON outreach_log(person_id); CREATE INDEX IF NOT EXISTS i_log_deal ON outreach_log(deal_id);
${kept('outreach_log')}
CREATE TRIGGER IF NOT EXISTS outreach_log_fixed BEFORE UPDATE ON outreach_log BEGIN SELECT RAISE(ABORT,'immutable record'); END;`);
}
