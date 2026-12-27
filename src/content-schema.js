/** Tables for the content calendar, landing pages, social posts and adverts. Safe to repeat, so it runs at every start and takes no number in STEPS. */
export function contentSchema(db) {
  db.exec(`
CREATE TABLE IF NOT EXISTS content_sources(id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, url TEXT NOT NULL, body TEXT NOT NULL, checked_by INTEGER NOT NULL, checked TEXT NOT NULL, ended TEXT);
-- The words themselves are versions in copy_blocks. copy is their number there.
CREATE TABLE IF NOT EXISTS content_items(id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL CHECK(kind IN ('guide','video','webinar','post','newsletter','page')), title TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '', product TEXT NOT NULL, audience TEXT NOT NULL, countries TEXT NOT NULL DEFAULT '[]', language TEXT NOT NULL, network TEXT, slug TEXT UNIQUE, page_id INTEGER,
  owner INTEGER, copy INTEGER, publish_at TEXT, state TEXT NOT NULL DEFAULT 'open' CHECK(state IN ('open','scheduled','sending','published','unknown','stopped','withdrawn')),
  why TEXT, ref TEXT, link TEXT, created_by INTEGER, created TEXT NOT NULL, updated TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS i_content_due ON content_items(state,publish_at);
CREATE TABLE IF NOT EXISTS content_drafts(copy_id INTEGER PRIMARY KEY, sources TEXT NOT NULL, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS network_rules(id INTEGER PRIMARY KEY AUTOINCREMENT, network TEXT NOT NULL, purpose TEXT NOT NULL CHECK(purpose IN ('advert','post')), product TEXT NOT NULL, countries TEXT NOT NULL,
  said TEXT NOT NULL, source TEXT NOT NULL, permission TEXT NOT NULL DEFAULT '', targets INTEGER NOT NULL DEFAULT 0, valid_to TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'recorded' CHECK(state IN ('recorded','confirmed','ended')), recorded_by INTEGER NOT NULL, recorded TEXT NOT NULL, confirmed_by INTEGER, confirmed TEXT, ended_by INTEGER, ended TEXT,
  CHECK(confirmed_by IS NULL OR confirmed_by<>recorded_by));
CREATE TRIGGER IF NOT EXISTS network_rules_kept BEFORE DELETE ON network_rules BEGIN SELECT RAISE(ABORT,'immutable record'); END;
CREATE TRIGGER IF NOT EXISTS network_rules_fixed BEFORE UPDATE ON network_rules WHEN ${['network', 'purpose', 'product', 'countries', 'said', 'source', 'permission', 'targets', 'valid_to', 'recorded_by', 'recorded'].map((c) => `NEW.${c} IS NOT OLD.${c}`).join(' OR ')} OR OLD.state='ended' BEGIN SELECT RAISE(ABORT,'immutable record'); END;
CREATE TABLE IF NOT EXISTS network_links(network TEXT PRIMARY KEY, live INTEGER NOT NULL DEFAULT 1, budget INTEGER NOT NULL DEFAULT 0, timeout INTEGER NOT NULL DEFAULT 20000, fails INTEGER NOT NULL DEFAULT 0, held_until TEXT, error TEXT);
CREATE TABLE IF NOT EXISTS network_events(network TEXT NOT NULL, event TEXT NOT NULL, ticket_id INTEGER, created TEXT NOT NULL, PRIMARY KEY(network,event));
-- All amounts are whole US cents. Days are UTC days.
CREATE TABLE IF NOT EXISTS ad_campaigns(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, label TEXT NOT NULL, network TEXT NOT NULL, page_id INTEGER NOT NULL REFERENCES content_items(id),
  daily INTEGER NOT NULL CHECK(daily>0), monthly INTEGER NOT NULL CHECK(monthly>0), starts TEXT NOT NULL, ends TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','running','resting','stopped','ended')), why TEXT, rest_day TEXT,
  remote INTEGER NOT NULL DEFAULT 0, pushed TEXT, seen TEXT, owner INTEGER NOT NULL, created TEXT NOT NULL, updated TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ad_adverts(id INTEGER PRIMARY KEY AUTOINCREMENT, campaign_id INTEGER NOT NULL REFERENCES ad_campaigns(id), copy INTEGER NOT NULL, live INTEGER NOT NULL DEFAULT 1, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS ad_spend(campaign_id INTEGER NOT NULL REFERENCES ad_campaigns(id), day TEXT NOT NULL, spent INTEGER NOT NULL CHECK(spent>=0), shown INTEGER NOT NULL DEFAULT 0, clicks INTEGER NOT NULL DEFAULT 0, updated TEXT NOT NULL, PRIMARY KEY(campaign_id,day));
CREATE TABLE IF NOT EXISTS ad_alerts(key TEXT PRIMARY KEY, campaign_id INTEGER, text TEXT NOT NULL, created TEXT NOT NULL, seen TEXT);
CREATE TABLE IF NOT EXISTS ad_ideas(id INTEGER PRIMARY KEY AUTOINCREMENT, campaign_id INTEGER NOT NULL REFERENCES ad_campaigns(id), kind TEXT NOT NULL CHECK(kind IN ('limits','pause','advert')), why TEXT NOT NULL, data TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'open' CHECK(state IN ('open','done','no')), decided_by INTEGER, decided TEXT, created TEXT NOT NULL);
-- What the practice networks remember. Nothing in these two tables is real.
CREATE TABLE IF NOT EXISTS practice_things(key TEXT PRIMARY KEY, network TEXT NOT NULL, live INTEGER NOT NULL, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS practice_spend(key TEXT NOT NULL, day TEXT NOT NULL, spent INTEGER NOT NULL, shown INTEGER NOT NULL, clicks INTEGER NOT NULL, PRIMARY KEY(key,day));`);
}
