/** Tables for the shared inbox, taking over and giving back, and email follow-up. Safe to repeat at every start. The formats are described in docs/inbox-and-email.md. */
export function inboxSchema(db) {
  const add = (t, c, type) => db.prepare(`PRAGMA table_info(${t})`).all().some((x) => x.name === c) || db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${type}`);
  // rev goes up each time a conversation changes hands. hold says why AI may not answer until a person has looked. ai_ticket marks an email that AI wrote.
  add('tickets', 'rev', 'INTEGER NOT NULL DEFAULT 1'); add('tickets', 'hold', 'TEXT'); add('outbox', 'ai_ticket', 'INTEGER');
  db.exec(`
CREATE TRIGGER IF NOT EXISTS ticket_rev AFTER UPDATE OF handler,assigned ON tickets WHEN NEW.handler IS NOT OLD.handler OR NEW.assigned IS NOT OLD.assigned BEGIN UPDATE tickets SET rev=OLD.rev+1 WHERE id=OLD.id; END;
CREATE TABLE IF NOT EXISTS inbox(id INTEGER PRIMARY KEY AUTOINCREMENT, ticket_id INTEGER UNIQUE REFERENCES tickets(id) ON DELETE CASCADE, call_id INTEGER UNIQUE REFERENCES sales_calls(id) ON DELETE CASCADE,
  person_id INTEGER REFERENCES crm_people(id) ON DELETE SET NULL, deal_id INTEGER REFERENCES crm_deals(id) ON DELETE SET NULL, label TEXT NOT NULL DEFAULT 'question', label_by TEXT, why TEXT NOT NULL DEFAULT '', risk TEXT,
  sales INTEGER NOT NULL DEFAULT 1, campaign_id INTEGER, seen INTEGER NOT NULL DEFAULT 0, reminded TEXT, raised TEXT, created TEXT NOT NULL, updated TEXT NOT NULL, CHECK((ticket_id IS NULL)<>(call_id IS NULL)));
CREATE INDEX IF NOT EXISTS i_inbox_person ON inbox(person_id); CREATE INDEX IF NOT EXISTS i_inbox_deal ON inbox(deal_id);
CREATE TABLE IF NOT EXISTS inbox_questions(id INTEGER PRIMARY KEY, ticket_id INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE, message_id INTEGER NOT NULL, text TEXT NOT NULL, created TEXT NOT NULL, answered TEXT, answered_by TEXT, kept INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS i_inbox_question ON inbox_questions(ticket_id);
CREATE TABLE IF NOT EXISTS ai_handbacks(id INTEGER PRIMARY KEY, deal_id INTEGER REFERENCES crm_deals(id) ON DELETE CASCADE, ticket_id INTEGER REFERENCES tickets(id) ON DELETE CASCADE, goal TEXT NOT NULL, limits TEXT NOT NULL DEFAULT '',
  summary TEXT NOT NULL DEFAULT '', until TEXT NOT NULL, admin_id INTEGER, created TEXT NOT NULL, ended TEXT, why TEXT, CHECK(deal_id IS NOT NULL OR ticket_id IS NOT NULL));
CREATE TABLE IF NOT EXISTS reviewed_answers(copy_number INTEGER PRIMARY KEY, phrases TEXT NOT NULL, admin_id INTEGER, updated TEXT NOT NULL);
-- One email to one person, outside a campaign. review: its words wait for a second person. ready: it is an outreach item, which has its own state.
CREATE TABLE IF NOT EXISTS sales_letters(id INTEGER PRIMARY KEY AUTOINCREMENT, person_id INTEGER NOT NULL REFERENCES crm_people(id) ON DELETE CASCADE, deal_id INTEGER NOT NULL REFERENCES crm_deals(id) ON DELETE CASCADE, copy_id INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'review' CHECK(state IN ('review','ready','stopped')), item_id TEXT, by_id INTEGER, ai INTEGER NOT NULL DEFAULT 0, why TEXT, created TEXT NOT NULL, updated TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS i_letter_person ON sales_letters(person_id);
CREATE TABLE IF NOT EXISTS campaigns(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, line TEXT NOT NULL, audience TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','running','paused','ended')), why TEXT,
  cold INTEGER NOT NULL DEFAULT 0, supplier TEXT NOT NULL DEFAULT '', task_days INTEGER NOT NULL DEFAULT 3, rest_days INTEGER NOT NULL DEFAULT 90, day_max INTEGER NOT NULL DEFAULT 25,
  max_bounce REAL NOT NULL DEFAULT 3, max_complaint REAL NOT NULL DEFAULT 0.08, max_optout REAL NOT NULL DEFAULT 5, health_from TEXT, created_by INTEGER, created TEXT NOT NULL, updated TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS campaign_steps(id INTEGER PRIMARY KEY, campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE, pos INTEGER NOT NULL, wait INTEGER NOT NULL, copy_number INTEGER NOT NULL, only_if TEXT NOT NULL DEFAULT 'always', UNIQUE(campaign_id,pos));
CREATE TABLE IF NOT EXISTS campaign_people(id INTEGER PRIMARY KEY AUTOINCREMENT, campaign_id INTEGER NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE, person_id INTEGER NOT NULL REFERENCES crm_people(id) ON DELETE CASCADE, deal_id INTEGER NOT NULL REFERENCES crm_deals(id) ON DELETE CASCADE,
  pos INTEGER NOT NULL DEFAULT 1, state TEXT NOT NULL DEFAULT 'active' CHECK(state IN ('active','stopped','finished')), why TEXT, next_at TEXT NOT NULL, rest_until TEXT, added_by INTEGER, created TEXT NOT NULL, updated TEXT NOT NULL, UNIQUE(campaign_id,person_id));
CREATE INDEX IF NOT EXISTS i_campaign_next ON campaign_people(next_at) WHERE state='active';
CREATE TABLE IF NOT EXISTS mail_reviews(id INTEGER PRIMARY KEY AUTOINCREMENT, run_id INTEGER NOT NULL REFERENCES campaign_people(id) ON DELETE CASCADE, pos INTEGER NOT NULL, again INTEGER NOT NULL DEFAULT 0, copy_id INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'waiting' CHECK(state IN ('waiting','approved','skipped','stopped')), item_id TEXT, by_id INTEGER, created TEXT NOT NULL, updated TEXT NOT NULL, UNIQUE(run_id,pos,again));
CREATE TABLE IF NOT EXISTS campaign_marks(id INTEGER PRIMARY KEY, campaign_id INTEGER NOT NULL, kind TEXT NOT NULL, item_id TEXT NOT NULL, created TEXT NOT NULL, UNIQUE(item_id,kind));
CREATE INDEX IF NOT EXISTS i_campaign_mark ON campaign_marks(campaign_id,kind);
CREATE TABLE IF NOT EXISTS mail_dead(code TEXT PRIMARY KEY, why TEXT NOT NULL, created TEXT NOT NULL);`);
}
