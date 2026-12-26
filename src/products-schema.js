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
CREATE TABLE IF NOT EXISTS money_notices(key TEXT PRIMARY KEY, created TEXT NOT NULL);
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
