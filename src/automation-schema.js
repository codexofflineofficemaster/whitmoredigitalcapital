/** Tables for the AI roles, the job queue, the daily plan and the daily totals. Safe to repeat at every start. The formats are described in docs/automation-and-reports.md. */
export function automationSchema(db) {
  db.exec(`
CREATE TABLE IF NOT EXISTS ai_roles(role TEXT PRIMARY KEY, live INTEGER NOT NULL DEFAULT 0 CHECK(live IN (0,1)), provider TEXT NOT NULL DEFAULT '', budget INTEGER NOT NULL DEFAULT 0 CHECK(budget>=0), warned TEXT, updated TEXT NOT NULL);
-- The words of a version never change. tested says with which model it passed the fixed conversations.
CREATE TABLE IF NOT EXISTS ai_prompts(id INTEGER PRIMARY KEY AUTOINCREMENT, role TEXT NOT NULL, version INTEGER NOT NULL, text TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','live','replaced')), tested TEXT, results TEXT, tested_at TEXT, written_by INTEGER, created TEXT NOT NULL, UNIQUE(role,version));
CREATE UNIQUE INDEX IF NOT EXISTS i_prompt_live ON ai_prompts(role) WHERE state='live';
CREATE TRIGGER IF NOT EXISTS ai_prompts_fixed BEFORE UPDATE ON ai_prompts WHEN NEW.role IS NOT OLD.role OR NEW.version IS NOT OLD.version OR NEW.text IS NOT OLD.text OR NEW.written_by IS NOT OLD.written_by BEGIN SELECT RAISE(ABORT,'immutable record'); END;
CREATE TRIGGER IF NOT EXISTS ai_prompts_kept BEFORE DELETE ON ai_prompts BEGIN SELECT RAISE(ABORT,'immutable record'); END;
CREATE TABLE IF NOT EXISTS ai_runs(id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT UNIQUE NOT NULL, role TEXT NOT NULL, mode TEXT NOT NULL, prompt INTEGER, provider TEXT NOT NULL, model TEXT NOT NULL, refs TEXT NOT NULL, output TEXT, result TEXT NOT NULL CHECK(result IN ('asking','done','refused','failed')), why TEXT,
  person_id INTEGER REFERENCES crm_people(id) ON DELETE SET NULL, deal_id INTEGER REFERENCES crm_deals(id) ON DELETE SET NULL, created TEXT NOT NULL);
-- One row for each answer of a provider, also outside the sales department. cost is in US cents, or empty while nobody entered the price.
CREATE TABLE IF NOT EXISTS ai_usage(id INTEGER PRIMARY KEY, role TEXT, run_id INTEGER, provider TEXT NOT NULL, model TEXT NOT NULL, tokens_in INTEGER NOT NULL, tokens_out INTEGER NOT NULL, cost REAL, created TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS i_ai_usage ON ai_usage(role,created);
-- run_id is empty for a suggestion that comes from plain rules.
CREATE TABLE IF NOT EXISTS ai_proposals(id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT UNIQUE NOT NULL, run_id INTEGER, role TEXT NOT NULL, mode TEXT NOT NULL, person_id INTEGER NOT NULL REFERENCES crm_people(id) ON DELETE CASCADE, deal_id INTEGER NOT NULL REFERENCES crm_deals(id) ON DELETE CASCADE,
  rev INTEGER NOT NULL, action TEXT NOT NULL, data TEXT NOT NULL, why TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'open' CHECK(state IN ('open','accepted','edited','refused','expired','done')), by_id INTEGER, decided TEXT, said TEXT, created TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS i_proposal ON ai_proposals(state,deal_id);
-- What became of a draft reply. The words are not kept here, only a code of them and what share a person kept.
CREATE TABLE IF NOT EXISTS ai_drafts(id INTEGER PRIMARY KEY, ticket_id INTEGER NOT NULL, source TEXT NOT NULL CHECK(source IN ('ai','reviewed')), mode TEXT NOT NULL, print TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'open' CHECK(state IN ('open','unchanged','edited','unused','stale')), by_id INTEGER, created TEXT NOT NULL, decided TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS i_draft_open ON ai_drafts(ticket_id) WHERE state='open';
CREATE TABLE IF NOT EXISTS ai_wrong(message_id INTEGER PRIMARY KEY, ticket_id INTEGER NOT NULL, admin_id INTEGER NOT NULL, why TEXT NOT NULL, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ai_handovers(id INTEGER PRIMARY KEY, kind TEXT NOT NULL, ref_id INTEGER NOT NULL, created TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS ai_gives_ticket AFTER UPDATE OF handler,hold ON tickets WHEN OLD.handler='ai' AND OLD.hold IS NULL AND (NEW.handler='person' OR NEW.hold IS NOT NULL) AND EXISTS(SELECT 1 FROM messages WHERE ticket_id=OLD.id AND author='ai')
  BEGIN INSERT INTO ai_handovers(kind,ref_id,created) VALUES('conversation',OLD.id,strftime('%Y-%m-%dT%H:%M:%fZ','now')); END;
CREATE TRIGGER IF NOT EXISTS ai_gives_deal AFTER UPDATE OF owner_kind ON crm_deals WHEN OLD.owner_kind='ai' AND NEW.owner_kind IS NOT 'ai'
  BEGIN INSERT INTO ai_handovers(kind,ref_id,created) VALUES('deal',OLD.id,strftime('%Y-%m-%dT%H:%M:%fZ','now')); END;
CREATE TABLE IF NOT EXISTS sales_jobs(id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT UNIQUE NOT NULL, kind TEXT NOT NULL, place TEXT NOT NULL CHECK(place IN ('app','worker')), data TEXT NOT NULL DEFAULT '{}', deal_id INTEGER, state TEXT NOT NULL DEFAULT 'waiting' CHECK(state IN ('waiting','running','done','failed','cancelled')),
  tries INTEGER NOT NULL DEFAULT 0, most INTEGER NOT NULL DEFAULT 3, run_at TEXT NOT NULL, lease TEXT, why TEXT, created TEXT NOT NULL, updated TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS i_job_wait ON sales_jobs(place,run_at) WHERE state IN ('waiting','running');
CREATE TABLE IF NOT EXISTS day_plans(day TEXT NOT NULL, admin_id INTEGER NOT NULL, pos INTEGER NOT NULL, kind TEXT NOT NULL, ref_id INTEGER NOT NULL, person_id INTEGER, deal_id INTEGER, why TEXT NOT NULL, PRIMARY KEY(day,admin_id,kind,ref_id));
-- Someone in sales is away: the first day away, and the first day back. away_deals are the deals that AI looks after for them. rev is the number of the deal when AI got it.
CREATE TABLE IF NOT EXISTS staff_away(admin_id INTEGER PRIMARY KEY, starts TEXT NOT NULL, back TEXT NOT NULL, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS away_deals(admin_id INTEGER NOT NULL, deal_id INTEGER NOT NULL REFERENCES crm_deals(id) ON DELETE CASCADE, rev INTEGER NOT NULL, PRIMARY KEY(admin_id,deal_id));
-- Searches for companies that repeat every working day, and what each one brought.
CREATE TABLE IF NOT EXISTS lead_watches(id INTEGER PRIMARY KEY AUTOINCREMENT, source INTEGER NOT NULL, asked TEXT NOT NULL, line TEXT NOT NULL, most INTEGER NOT NULL, page INTEGER NOT NULL DEFAULT 1, admin_id INTEGER NOT NULL, said TEXT, last TEXT, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS watch_found(watch_id INTEGER NOT NULL, company_id INTEGER NOT NULL, person_id INTEGER, at TEXT NOT NULL, PRIMARY KEY(watch_id,company_id));
-- What someone should reach in a month. 0 is no goal.
CREATE TABLE IF NOT EXISTS sales_goals(admin_id INTEGER PRIMARY KEY, qualified INTEGER NOT NULL, meetings INTEGER NOT NULL, customers INTEGER NOT NULL, updated TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sales_days(day TEXT PRIMARY KEY, data TEXT NOT NULL, made TEXT NOT NULL);`);
}
