/** Identity cases: the documents a customer sends and the decisions of the team. */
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
`);
}
