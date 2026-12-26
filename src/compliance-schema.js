/**
 * Tables for identity details, sanctions lists, transaction checks and the published proof pages.
 * Every statement can run on every start, so this does not take a numbered step in db.js.
 */
export function complianceSchema(db) {
  const evidence = db.prepare("SELECT sql FROM sqlite_master WHERE name='kyc_evidence'").get()?.sql || '';
  // The first version took only four kinds of photo of up to 5 MB. Companies send more documents, and phones make larger photos.
  if (evidence.includes('5242880')) {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(`CREATE TABLE kyc_evidence_new(
  id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES kyc_cases(id) ON DELETE RESTRICT, kind TEXT NOT NULL,
  mime TEXT NOT NULL, bytes INTEGER NOT NULL CHECK(bytes>0 AND bytes<=10485760),
  ciphertext BLOB NOT NULL, created TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>0), UNIQUE(case_id,kind,revision));
INSERT INTO kyc_evidence_new SELECT id,case_id,kind,mime,bytes,ciphertext,created,revision FROM kyc_evidence;
DROP TABLE kyc_evidence; ALTER TABLE kyc_evidence_new RENAME TO kyc_evidence;`);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }
  db.exec(`
CREATE TABLE IF NOT EXISTS kyc_details(
  case_id TEXT PRIMARY KEY REFERENCES kyc_cases(id) ON DELETE RESTRICT, sealed BLOB NOT NULL,
  risk TEXT CHECK(risk IN ('low','medium','high')), valid_until TEXT, updated TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sanctions_sources(
  key TEXT PRIMARY KEY, fetched TEXT, tried TEXT, entries INTEGER NOT NULL DEFAULT 0, hash TEXT, error TEXT
);
CREATE TABLE IF NOT EXISTS sanctions_entries(
  id INTEGER PRIMARY KEY, source TEXT NOT NULL, ref TEXT NOT NULL, kind TEXT NOT NULL,
  names TEXT NOT NULL, born TEXT NOT NULL, programme TEXT NOT NULL, wallets TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS i_sanctions_source ON sanctions_entries(source);
CREATE TABLE IF NOT EXISTS screen_runs(customer_id INTEGER PRIMARY KEY, at TEXT NOT NULL, names INTEGER NOT NULL, complete INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS screen_hits(
  id INTEGER PRIMARY KEY, customer_id INTEGER NOT NULL, subject TEXT NOT NULL, subject_key TEXT NOT NULL,
  source TEXT NOT NULL, ref TEXT NOT NULL, listed TEXT NOT NULL, programme TEXT NOT NULL, score INTEGER NOT NULL, why TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','false','true')),
  decided_by INTEGER, note TEXT, created TEXT NOT NULL, decided TEXT, UNIQUE(customer_id,subject_key,source,ref)
);
CREATE INDEX IF NOT EXISTS i_screen_open ON screen_hits(status);
CREATE TABLE IF NOT EXISTS tx_checks(
  ref TEXT PRIMARY KEY, customer_id INTEGER NOT NULL, kind TEXT NOT NULL, asset TEXT NOT NULL, usd REAL, address TEXT,
  state TEXT NOT NULL CHECK(state IN ('clear','review','blocked','released','refused')), reasons TEXT NOT NULL,
  created TEXT NOT NULL, decided_by INTEGER, note TEXT, decided TEXT
);
CREATE INDEX IF NOT EXISTS i_tx_customer ON tx_checks(customer_id,created);
CREATE INDEX IF NOT EXISTS i_tx_state ON tx_checks(state);
CREATE TABLE IF NOT EXISTS proof_items(
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL, data TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published')),
  corrects INTEGER REFERENCES proof_items(id) ON DELETE RESTRICT, reason TEXT,
  created TEXT NOT NULL, updated TEXT NOT NULL, published TEXT
);
CREATE TABLE IF NOT EXISTS proof_files(
  item_id INTEGER PRIMARY KEY REFERENCES proof_items(id) ON DELETE CASCADE, mime TEXT NOT NULL, bytes INTEGER NOT NULL, body BLOB NOT NULL, created TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS proof_locked_update BEFORE UPDATE ON proof_items WHEN OLD.status='published' AND OLD.kind IN ('accounts','reserves','result')
  BEGIN SELECT RAISE(ABORT,'published figures are corrected, never changed'); END;
CREATE TRIGGER IF NOT EXISTS proof_locked_delete BEFORE DELETE ON proof_items WHEN OLD.status='published' AND OLD.kind IN ('accounts','reserves','result')
  BEGIN SELECT RAISE(ABORT,'published figures are corrected, never deleted'); END;
`);
}
