/** Real customer money: a permanent ledger, deposits from the payment provider, and withdrawals paid by hand. Addresses only, never keys. */
export function moneySchema(db) {
  const frozen = (table, what = '') => `CREATE TRIGGER IF NOT EXISTS ${table}_no_update BEFORE UPDATE ON ${table} ${what} BEGIN SELECT RAISE(ABORT,'immutable record'); END;
CREATE TRIGGER IF NOT EXISTS ${table}_no_delete BEFORE DELETE ON ${table} BEGIN SELECT RAISE(ABORT,'immutable record'); END;`;
  db.exec(`
CREATE TABLE IF NOT EXISTS money_accounts(
  id TEXT PRIMARY KEY, owner_id INTEGER REFERENCES customers(id) ON DELETE RESTRICT, asset TEXT NOT NULL,
  bucket TEXT NOT NULL, -- The company's side has no owner: the outside world, plan results, money lent, fees earned, and currencies exchanged.
  CHECK((owner_id IS NULL AND bucket IN ('outside','results','loans','fees','exchange')) OR (owner_id IS NOT NULL AND bucket IN ('available','held','invested','pledged')))
);
CREATE UNIQUE INDEX IF NOT EXISTS i_money_account ON money_accounts(coalesce(owner_id,0),asset,bucket);
CREATE TABLE IF NOT EXISTS money_journal(
  id TEXT PRIMARY KEY, key TEXT NOT NULL UNIQUE, fingerprint TEXT NOT NULL, kind TEXT NOT NULL, reference TEXT NOT NULL, created TEXT NOT NULL,
  posted INTEGER NOT NULL DEFAULT 0 CHECK(posted IN (0,1))
);
CREATE TABLE IF NOT EXISTS money_entries(
  journal_id TEXT NOT NULL REFERENCES money_journal(id) ON DELETE RESTRICT, account_id TEXT NOT NULL REFERENCES money_accounts(id) ON DELETE RESTRICT,
  delta TEXT NOT NULL, PRIMARY KEY(journal_id,account_id)
);
CREATE INDEX IF NOT EXISTS i_money_entry ON money_entries(account_id);
CREATE TRIGGER IF NOT EXISTS money_entries_closed BEFORE INSERT ON money_entries WHEN (SELECT posted FROM money_journal WHERE id=NEW.journal_id)=1 BEGIN SELECT RAISE(ABORT,'immutable record'); END;
${frozen('money_accounts')}
${frozen('money_journal', 'WHEN OLD.posted=1')}
${frozen('money_entries')}
-- What a coin was worth when each entry was made, for statements and tax records. An entry made without a current price has no row.
CREATE TABLE IF NOT EXISTS money_prices(journal_id TEXT PRIMARY KEY REFERENCES money_journal(id) ON DELETE RESTRICT, usd TEXT NOT NULL, fx_day TEXT);
CREATE TABLE IF NOT EXISTS money_fx(day TEXT PRIMARY KEY, per_usd TEXT NOT NULL);
${frozen('money_prices')}
${frozen('money_fx')}
CREATE TABLE IF NOT EXISTS money_deposits(
  id TEXT PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  parent_id TEXT REFERENCES money_deposits(id) ON DELETE RESTRICT,
  asset TEXT NOT NULL, price_usd TEXT NOT NULL, provider_id TEXT UNIQUE,
  address TEXT, memo TEXT, pay_amount TEXT, paid_atomic TEXT, status TEXT NOT NULL,
  credit TEXT NOT NULL DEFAULT 'none' CHECK(credit IN ('none','review','credited','closed')),
  credited_atomic TEXT, reason TEXT, alert TEXT, journal_id TEXT REFERENCES money_journal(id) ON DELETE RESTRICT,
  checked INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL, updated TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS i_money_deposits ON money_deposits(customer_id,created);
CREATE TRIGGER IF NOT EXISTS money_deposit_fixed BEFORE UPDATE ON money_deposits
  WHEN NEW.id<>OLD.id OR NEW.customer_id<>OLD.customer_id OR NEW.asset<>OLD.asset OR (OLD.provider_id IS NOT NULL AND NEW.provider_id IS NOT OLD.provider_id)
    OR (OLD.credit='credited' AND (NEW.credit<>'credited' OR NEW.credited_atomic IS NOT OLD.credited_atomic OR NEW.journal_id IS NOT OLD.journal_id))
  BEGIN SELECT RAISE(ABORT,'immutable record'); END;
CREATE TRIGGER IF NOT EXISTS money_deposit_kept BEFORE DELETE ON money_deposits BEGIN SELECT RAISE(ABORT,'immutable record'); END;
CREATE TABLE IF NOT EXISTS money_payouts(
  id TEXT PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  asset TEXT NOT NULL, atomic_amount TEXT NOT NULL, fee TEXT NOT NULL DEFAULT '0', address TEXT NOT NULL, -- The amount includes the fee.
  status TEXT NOT NULL DEFAULT 'held' CHECK(status IN ('held','approved','sent','rejected','cancelled')),
  approved_by INTEGER REFERENCES admins(id) ON DELETE RESTRICT, finished_by INTEGER REFERENCES admins(id) ON DELETE RESTRICT,
  tx_ref TEXT, reason TEXT, created TEXT NOT NULL, updated TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS i_money_payouts ON money_payouts(customer_id,created);
CREATE TRIGGER IF NOT EXISTS money_payout_fixed BEFORE UPDATE ON money_payouts
  WHEN NEW.id<>OLD.id OR NEW.customer_id<>OLD.customer_id OR NEW.asset<>OLD.asset OR NEW.atomic_amount<>OLD.atomic_amount OR NEW.fee<>OLD.fee OR NEW.address<>OLD.address OR OLD.status IN ('sent','rejected','cancelled')
  BEGIN SELECT RAISE(ABORT,'immutable record'); END;
CREATE TRIGGER IF NOT EXISTS money_payout_kept BEFORE DELETE ON money_payouts BEGIN SELECT RAISE(ABORT,'immutable record'); END;
CREATE TABLE IF NOT EXISTS money_events(id INTEGER PRIMARY KEY, ref TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, created TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS i_money_events ON money_events(ref);
${frozen('money_events')}
`);
}
