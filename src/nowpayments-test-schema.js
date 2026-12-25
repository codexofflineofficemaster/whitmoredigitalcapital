// Provider test evidence only, including on the regular admin site: never joined to customer balances or financial ledgers.
export function nowpaymentsTestSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS nowpayments_test_runs (
      id TEXT PRIMARY KEY, operator INTEGER NOT NULL REFERENCES admins(id),
      scenario TEXT NOT NULL, currency TEXT NOT NULL,
      provider_id TEXT UNIQUE, status TEXT NOT NULL,
      created TEXT NOT NULL, updated TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS nowpayments_test_events (
      id INTEGER PRIMARY KEY, run_id TEXT NOT NULL REFERENCES nowpayments_test_runs(id),
      status TEXT NOT NULL, created TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS nowpayments_test_event_run ON nowpayments_test_events(run_id,id);
  `);
}
