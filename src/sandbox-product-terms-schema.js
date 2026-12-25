export function termSchema(db){
 db.exec(`
CREATE TABLE IF NOT EXISTS sandbox_product_agreements(
 product_kind TEXT NOT NULL CHECK(product_kind IN ('investment','loan')),
 product_id TEXT NOT NULL, signature_id TEXT NOT NULL REFERENCES sandbox_signatures(id) ON DELETE RESTRICT,
 document_id TEXT NOT NULL REFERENCES sandbox_documents(id) ON DELETE RESTRICT,
 digest TEXT NOT NULL, created TEXT NOT NULL, PRIMARY KEY(product_kind,product_id)
);
CREATE TABLE IF NOT EXISTS sandbox_loan_terms(
 loan_id TEXT PRIMARY KEY REFERENCES sandbox_loans(id) ON DELETE RESTRICT,
 due_at TEXT NOT NULL, created TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sandbox_loan_health(
 id TEXT PRIMARY KEY, loan_id TEXT NOT NULL REFERENCES sandbox_loans(id) ON DELETE RESTRICT,
 reviewer INTEGER NOT NULL REFERENCES admins(id) ON DELETE RESTRICT,
 scenario TEXT NOT NULL CHECK(scenario IN ('baseline','price_shock','severe_shock','missed_due_date')),
 collateral_mark TEXT NOT NULL, outstanding TEXT NOT NULL, ltv_bps TEXT,
 outcome TEXT NOT NULL CHECK(outcome IN ('ordinary','manual_review','overdue_rehearsal')),
 created TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS sandbox_product_agreement_update BEFORE UPDATE ON sandbox_product_agreements BEGIN SELECT RAISE(ABORT,'immutable test agreement'); END;
CREATE TRIGGER IF NOT EXISTS sandbox_product_agreement_delete BEFORE DELETE ON sandbox_product_agreements BEGIN SELECT RAISE(ABORT,'immutable test agreement'); END;
CREATE TRIGGER IF NOT EXISTS sandbox_loan_health_update BEFORE UPDATE ON sandbox_loan_health BEGIN SELECT RAISE(ABORT,'immutable test health event'); END;
CREATE TRIGGER IF NOT EXISTS sandbox_loan_health_delete BEFORE DELETE ON sandbox_loan_health BEGIN SELECT RAISE(ABORT,'immutable test health event'); END;
`);
}
