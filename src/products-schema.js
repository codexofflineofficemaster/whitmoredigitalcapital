/** Investments, loans and company approvals. The money itself always moves through the ledger in money-schema.js. */
export function productsSchema(db) {
  const frozen = (table) => `CREATE TRIGGER IF NOT EXISTS ${table}_no_update BEFORE UPDATE ON ${table} BEGIN SELECT RAISE(ABORT,'immutable record'); END;
CREATE TRIGGER IF NOT EXISTS ${table}_no_delete BEFORE DELETE ON ${table} BEGIN SELECT RAISE(ABORT,'immutable record'); END;`;
  db.exec(`
CREATE TABLE IF NOT EXISTS money_investments(
  id TEXT PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL CHECK(kind IN ('invest','fixed')), plan_slug TEXT NOT NULL, plan_name TEXT NOT NULL, months INTEGER NOT NULL CHECK(months>0),
  rate TEXT, exit_days INTEGER, asset TEXT NOT NULL, principal TEXT NOT NULL, usd TEXT NOT NULL,
  value TEXT NOT NULL, -- The principal and every posted result. It always equals what the ledger holds for this investment.
  status TEXT NOT NULL CHECK(status IN ('signing','active','ended','cancelled')),
  start_day TEXT, end_day TEXT, paid TEXT, ended TEXT, created TEXT NOT NULL, updated TEXT NOT NULL,
  CHECK((kind='fixed')=(rate IS NOT NULL)), CHECK(status NOT IN ('active','ended') OR start_day IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS i_money_investments ON money_investments(customer_id,created);
CREATE TRIGGER IF NOT EXISTS money_investment_fixed BEFORE UPDATE ON money_investments
  WHEN NEW.id<>OLD.id OR NEW.customer_id<>OLD.customer_id OR NEW.kind<>OLD.kind OR NEW.plan_slug<>OLD.plan_slug OR NEW.months<>OLD.months OR NEW.rate IS NOT OLD.rate OR NEW.exit_days IS NOT OLD.exit_days
    OR NEW.asset<>OLD.asset OR NEW.principal<>OLD.principal OR (OLD.start_day IS NOT NULL AND (NEW.start_day IS NOT OLD.start_day OR NEW.end_day IS NOT OLD.end_day)) OR OLD.status IN ('ended','cancelled')
  BEGIN SELECT RAISE(ABORT,'immutable record'); END;
CREATE TRIGGER IF NOT EXISTS money_investment_kept BEFORE DELETE ON money_investments BEGIN SELECT RAISE(ABORT,'immutable record'); END;
CREATE TABLE IF NOT EXISTS money_results(
  id INTEGER PRIMARY KEY, investment_id TEXT NOT NULL REFERENCES money_investments(id) ON DELETE RESTRICT, month TEXT NOT NULL,
  result_id TEXT NOT NULL, net TEXT NOT NULL, delta TEXT NOT NULL, value TEXT NOT NULL, created TEXT NOT NULL, UNIQUE(investment_id,month,result_id)
);
${frozen('money_results')}
CREATE TABLE IF NOT EXISTS money_conversions(
  id TEXT PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT, from_asset TEXT NOT NULL, to_asset TEXT NOT NULL,
  gave TEXT NOT NULL, got TEXT NOT NULL, fee TEXT NOT NULL, created TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS i_money_conversions ON money_conversions(customer_id,created);
${frozen('money_conversions')}
CREATE TABLE IF NOT EXISTS money_banks(payout_id TEXT PRIMARY KEY REFERENCES money_payouts(id) ON DELETE RESTRICT, box TEXT NOT NULL);
${frozen('money_banks')}
CREATE TABLE IF NOT EXISTS money_receipts(payout_id TEXT PRIMARY KEY REFERENCES money_payouts(id) ON DELETE RESTRICT, mime TEXT NOT NULL, box BLOB NOT NULL, by_admin INTEGER NOT NULL REFERENCES admins(id) ON DELETE RESTRICT, created TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS money_receipt_fixed BEFORE UPDATE ON money_receipts WHEN (SELECT status FROM money_payouts WHERE id=OLD.payout_id)<>'approved' BEGIN SELECT RAISE(ABORT,'immutable record'); END;
CREATE TRIGGER IF NOT EXISTS money_receipt_kept BEFORE DELETE ON money_receipts BEGIN SELECT RAISE(ABORT,'immutable record'); END;
-- The last prices and exchange rates of each day, so a balance can be valued on that day later.
CREATE TABLE IF NOT EXISTS money_days(day TEXT PRIMARY KEY, prices TEXT NOT NULL, per_usd TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS money_notices(key TEXT PRIMARY KEY, created TEXT NOT NULL);
-- Dollar amounts of a loan are whole millionths of a dollar. Interest is simple, by the day.
CREATE TABLE IF NOT EXISTS money_loans(
  id TEXT PRIMARY KEY, customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  plan_slug TEXT NOT NULL, plan_name TEXT NOT NULL, months INTEGER NOT NULL, rate TEXT NOT NULL, fee TEXT NOT NULL, security INTEGER NOT NULL,
  asked TEXT NOT NULL, amount TEXT, asset TEXT NOT NULL, style TEXT NOT NULL CHECK(style IN ('end','monthly')), pledge_asset TEXT NOT NULL,
  answers TEXT NOT NULL, ai_ok INTEGER NOT NULL DEFAULT 0, ai TEXT,
  status TEXT NOT NULL CHECK(status IN ('draft','submitted','changes','approved','pledged','active','repaid','declined','withdrawn','written_off')),
  message TEXT, decided_by INTEGER REFERENCES admins(id) ON DELETE RESTRICT, decided TEXT, second INTEGER NOT NULL DEFAULT 0, paid_by INTEGER REFERENCES admins(id) ON DELETE RESTRICT,
  pledged TEXT NOT NULL DEFAULT '0', principal TEXT NOT NULL DEFAULT '0', interest TEXT NOT NULL DEFAULT '0', accrued_to TEXT, start_day TEXT, end_day TEXT, schedule TEXT,
  warned TEXT, created TEXT NOT NULL, updated TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS i_money_loans ON money_loans(customer_id,created);
CREATE TRIGGER IF NOT EXISTS money_loan_fixed BEFORE UPDATE ON money_loans
  WHEN NEW.id<>OLD.id OR NEW.customer_id<>OLD.customer_id OR OLD.status IN ('repaid','withdrawn','written_off')
    OR (OLD.status IN ('approved','pledged','active') AND (NEW.amount IS NOT OLD.amount OR NEW.rate<>OLD.rate OR NEW.fee<>OLD.fee OR NEW.months<>OLD.months OR NEW.asset<>OLD.asset OR NEW.pledge_asset<>OLD.pledge_asset OR NEW.style<>OLD.style))
    OR (OLD.start_day IS NOT NULL AND (NEW.start_day IS NOT OLD.start_day OR NEW.end_day IS NOT OLD.end_day OR NEW.schedule IS NOT OLD.schedule))
  BEGIN SELECT RAISE(ABORT,'immutable record'); END;
CREATE TRIGGER IF NOT EXISTS money_loan_kept BEFORE DELETE ON money_loans BEGIN SELECT RAISE(ABORT,'immutable record'); END;
CREATE TABLE IF NOT EXISTS money_loan_files(
  id TEXT PRIMARY KEY, loan_id TEXT NOT NULL REFERENCES money_loans(id) ON DELETE RESTRICT, kind TEXT NOT NULL, mime TEXT NOT NULL, bytes INTEGER NOT NULL, box BLOB NOT NULL, created TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS i_money_loan_files ON money_loan_files(loan_id);
CREATE TABLE IF NOT EXISTS money_repayments(
  id TEXT PRIMARY KEY, loan_id TEXT NOT NULL REFERENCES money_loans(id) ON DELETE RESTRICT, source TEXT NOT NULL CHECK(source IN ('customer','sale')),
  principal TEXT NOT NULL, interest TEXT NOT NULL, sold TEXT, tx_ref TEXT, by_admin INTEGER REFERENCES admins(id) ON DELETE RESTRICT, created TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS i_money_repayments ON money_repayments(loan_id);
${frozen('money_repayments')}
CREATE TABLE IF NOT EXISTS company_approvers(
  company_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT, person_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  status TEXT NOT NULL CHECK(status IN ('invited','accepted','active','removed')), confirmed_by INTEGER REFERENCES admins(id) ON DELETE RESTRICT, created TEXT NOT NULL, updated TEXT NOT NULL,
  PRIMARY KEY(company_id,person_id), CHECK(company_id<>person_id)
);
CREATE INDEX IF NOT EXISTS i_company_person ON company_approvers(person_id);
CREATE TABLE IF NOT EXISTS company_rules(company_id INTEGER PRIMARY KEY REFERENCES customers(id) ON DELETE RESTRICT, needed INTEGER NOT NULL CHECK(needed>=2));
CREATE TABLE IF NOT EXISTS company_requests(
  id TEXT PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT, kind TEXT NOT NULL, details TEXT NOT NULL, words TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'waiting' CHECK(status IN ('waiting','done','declined','withdrawn','expired')), created TEXT NOT NULL, updated TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS i_company_requests ON company_requests(company_id,created);
CREATE TRIGGER IF NOT EXISTS company_request_fixed BEFORE UPDATE ON company_requests
  WHEN NEW.id<>OLD.id OR NEW.company_id<>OLD.company_id OR NEW.kind<>OLD.kind OR NEW.details<>OLD.details OR NEW.words<>OLD.words OR OLD.status<>'waiting'
  BEGIN SELECT RAISE(ABORT,'immutable record'); END;
CREATE TRIGGER IF NOT EXISTS company_request_kept BEFORE DELETE ON company_requests BEGIN SELECT RAISE(ABORT,'immutable record'); END;
-- The person who asks counts as the first to agree.
CREATE TABLE IF NOT EXISTS company_votes(
  request_id TEXT NOT NULL REFERENCES company_requests(id) ON DELETE RESTRICT, person_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  agree INTEGER NOT NULL CHECK(agree IN (0,1)), created TEXT NOT NULL, PRIMARY KEY(request_id,person_id)
);
${frozen('company_votes')}
`);
}
