/** Product rehearsal only; customer positions share the sandbox journal, never real funds. */
export function productSchema(db){
  db.exec(`
CREATE TABLE IF NOT EXISTS sandbox_positions(
 id TEXT PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
 asset TEXT NOT NULL, principal TEXT NOT NULL, maturity TEXT NOT NULL, term_months INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('active','result_proposed','settled')),
 result TEXT, first_reviewer INTEGER REFERENCES admins(id) ON DELETE RESTRICT,
 second_reviewer INTEGER REFERENCES admins(id) ON DELETE RESTRICT, created TEXT NOT NULL, updated TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sandbox_loans(
 id TEXT PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
 asset TEXT NOT NULL, principal TEXT NOT NULL, collateral TEXT NOT NULL, repaid TEXT NOT NULL DEFAULT '0',
 status TEXT NOT NULL CHECK(status IN ('requested','approved','active','repaid','rejected')),
 first_reviewer INTEGER REFERENCES admins(id) ON DELETE RESTRICT, second_reviewer INTEGER REFERENCES admins(id) ON DELETE RESTRICT,
 created TEXT NOT NULL, updated TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sandbox_product_events(
 id TEXT PRIMARY KEY, product_kind TEXT NOT NULL CHECK(product_kind IN ('investment','loan')),
 product_id TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, journal_id TEXT REFERENCES sandbox_journal(id) ON DELETE RESTRICT, created TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS sandbox_product_event_immutable_update BEFORE UPDATE ON sandbox_product_events BEGIN SELECT RAISE(ABORT,'immutable event'); END;
CREATE TRIGGER IF NOT EXISTS sandbox_product_event_immutable_delete BEFORE DELETE ON sandbox_product_events BEGIN SELECT RAISE(ABORT,'immutable event'); END;
`);
}
