/** Provider deposits and manual payouts, posted to the test ledger. Destination addresses only: never keys. */
export function moneySchema(db) {
  db.exec(`
CREATE TABLE IF NOT EXISTS money_deposits(
  id TEXT PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  parent_id TEXT REFERENCES money_deposits(id) ON DELETE RESTRICT,
  asset TEXT NOT NULL, price_usd TEXT NOT NULL, provider_id TEXT UNIQUE,
  address TEXT, memo TEXT, pay_amount TEXT, paid_atomic TEXT,
  status TEXT NOT NULL,
  credit TEXT NOT NULL DEFAULT 'none' CHECK(credit IN ('none','review','credited','closed')),
  credited_atomic TEXT, reason TEXT, alert TEXT, journal_id TEXT REFERENCES sandbox_journal(id) ON DELETE RESTRICT,
  checked INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL, updated TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS i_money_deposits ON money_deposits(customer_id,created);
CREATE TRIGGER IF NOT EXISTS money_deposit_fixed BEFORE UPDATE ON money_deposits
  WHEN NEW.id<>OLD.id OR NEW.customer_id<>OLD.customer_id OR NEW.asset<>OLD.asset OR (OLD.provider_id IS NOT NULL AND NEW.provider_id IS NOT OLD.provider_id)
    OR (OLD.credit='credited' AND (NEW.credit<>'credited' OR NEW.credited_atomic IS NOT OLD.credited_atomic OR NEW.journal_id IS NOT OLD.journal_id))
  BEGIN SELECT RAISE(ABORT,'immutable deposit detail'); END;
CREATE TABLE IF NOT EXISTS money_payouts(
  request_id TEXT PRIMARY KEY REFERENCES sandbox_requests(id) ON DELETE RESTRICT,
  address TEXT NOT NULL, tx_ref TEXT, reason TEXT, outcome TEXT CHECK(outcome IN ('paid','rejected','cancelled')), updated TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS money_payout_fixed BEFORE UPDATE ON money_payouts
  WHEN NEW.request_id<>OLD.request_id OR NEW.address<>OLD.address OR OLD.outcome IS NOT NULL
  BEGIN SELECT RAISE(ABORT,'immutable payout detail'); END;
CREATE TABLE IF NOT EXISTS money_events(
  id INTEGER PRIMARY KEY, ref TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, created TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS i_money_events ON money_events(ref);
CREATE TRIGGER IF NOT EXISTS money_events_update BEFORE UPDATE ON money_events BEGIN SELECT RAISE(ABORT,'immutable event'); END;
CREATE TRIGGER IF NOT EXISTS money_events_delete BEFORE DELETE ON money_events BEGIN SELECT RAISE(ABORT,'immutable event'); END;
`);
}
