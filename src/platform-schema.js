/** Additive Phase 2 schema. No payment addresses, private keys or live balances. */
export function platformSchema(db) {
  db.exec(`
CREATE TABLE IF NOT EXISTS kyc_cases(
  id TEXT PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  status TEXT NOT NULL CHECK(status IN ('draft','submitted','changes','approved','rejected')),
  consent_version TEXT NOT NULL, consent_at TEXT NOT NULL, document_type TEXT NOT NULL CHECK(document_type IN ('passport','national_id','driver_license')),
  created TEXT NOT NULL, updated TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS kyc_one_active ON kyc_cases(customer_id) WHERE status IN ('draft','submitted','changes','approved');
CREATE TABLE IF NOT EXISTS kyc_evidence(
  id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES kyc_cases(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL CHECK(kind IN ('id_front','id_back','selfie','address')),
  mime TEXT NOT NULL, bytes INTEGER NOT NULL CHECK(bytes>0 AND bytes<=5242880),
  ciphertext BLOB NOT NULL, created TEXT NOT NULL, revision INTEGER NOT NULL CHECK(revision>0), UNIQUE(case_id,kind,revision)
);
CREATE TABLE IF NOT EXISTS kyc_reviews(
  id TEXT PRIMARY KEY, case_id TEXT NOT NULL REFERENCES kyc_cases(id) ON DELETE RESTRICT,
  reviewer_id INTEGER NOT NULL REFERENCES admins(id) ON DELETE RESTRICT,
  decision TEXT NOT NULL CHECK(decision IN ('changes','approved','rejected')),
  checklist TEXT NOT NULL, evidence_ids TEXT NOT NULL, customer_message TEXT NOT NULL, created TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sandbox_accounts(
  id TEXT PRIMARY KEY, owner_id INTEGER REFERENCES customers(id) ON DELETE RESTRICT,
  asset TEXT NOT NULL, bucket TEXT NOT NULL CHECK(bucket IN ('clearing','available','held')),
  CHECK((owner_id IS NULL AND bucket='clearing') OR (owner_id IS NOT NULL AND bucket<>'clearing'))
);
CREATE UNIQUE INDEX IF NOT EXISTS sandbox_customer_account ON sandbox_accounts(owner_id,asset,bucket) WHERE owner_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS sandbox_clearing_account ON sandbox_accounts(asset,bucket) WHERE owner_id IS NULL;
CREATE TABLE IF NOT EXISTS sandbox_journal(
  id TEXT PRIMARY KEY, idempotency TEXT NOT NULL UNIQUE, fingerprint TEXT NOT NULL,
  kind TEXT NOT NULL, reference TEXT NOT NULL, created TEXT NOT NULL,
  posted INTEGER NOT NULL DEFAULT 0 CHECK(posted IN (0,1))
);
CREATE TABLE IF NOT EXISTS sandbox_entries(
  journal_id TEXT NOT NULL REFERENCES sandbox_journal(id) ON DELETE RESTRICT,
  account_id TEXT NOT NULL REFERENCES sandbox_accounts(id) ON DELETE RESTRICT,
  delta TEXT NOT NULL, PRIMARY KEY(journal_id,account_id)
);
CREATE TRIGGER IF NOT EXISTS sandbox_entries_lock_insert BEFORE INSERT ON sandbox_entries
  WHEN (SELECT posted FROM sandbox_journal WHERE id=NEW.journal_id)=1
  BEGIN SELECT RAISE(ABORT,'posted journal'); END;
CREATE TRIGGER IF NOT EXISTS sandbox_entries_lock_update BEFORE UPDATE ON sandbox_entries BEGIN SELECT RAISE(ABORT,'immutable entry'); END;
CREATE TRIGGER IF NOT EXISTS sandbox_entries_lock_delete BEFORE DELETE ON sandbox_entries BEGIN SELECT RAISE(ABORT,'immutable entry'); END;
CREATE TRIGGER IF NOT EXISTS sandbox_journal_lock_update BEFORE UPDATE ON sandbox_journal WHEN OLD.posted=1 BEGIN SELECT RAISE(ABORT,'posted journal'); END;
CREATE TRIGGER IF NOT EXISTS sandbox_journal_lock_delete BEFORE DELETE ON sandbox_journal BEGIN SELECT RAISE(ABORT,'immutable journal'); END;
CREATE TRIGGER IF NOT EXISTS sandbox_account_lock_update BEFORE UPDATE ON sandbox_accounts BEGIN SELECT RAISE(ABORT,'immutable account'); END;
CREATE TABLE IF NOT EXISTS sandbox_requests(
  id TEXT PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL CHECK(kind IN ('deposit','withdrawal')),
  asset TEXT NOT NULL, atomic_amount TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('requested','held','approved','settled','rejected')),
  first_reviewer INTEGER REFERENCES admins(id) ON DELETE RESTRICT,
  second_reviewer INTEGER REFERENCES admins(id) ON DELETE RESTRICT,
  created TEXT NOT NULL, updated TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sandbox_events(
  id TEXT PRIMARY KEY, request_id TEXT NOT NULL REFERENCES sandbox_requests(id) ON DELETE RESTRICT,
  actor TEXT NOT NULL, action TEXT NOT NULL, created TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS sandbox_events_lock_update BEFORE UPDATE ON sandbox_events BEGIN SELECT RAISE(ABORT,'immutable event'); END;
CREATE TRIGGER IF NOT EXISTS sandbox_events_lock_delete BEFORE DELETE ON sandbox_events BEGIN SELECT RAISE(ABORT,'immutable event'); END;
`);
}
