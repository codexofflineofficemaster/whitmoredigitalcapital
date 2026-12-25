export function reversalSchema(db){
 db.exec(`
CREATE TABLE IF NOT EXISTS sandbox_wallet_reversals(
 request_id TEXT PRIMARY KEY REFERENCES sandbox_wallet_intents(request_id) ON DELETE RESTRICT,
 first_reviewer INTEGER NOT NULL REFERENCES admins(id) ON DELETE RESTRICT,
 second_reviewer INTEGER REFERENCES admins(id) ON DELETE RESTRICT,
 status TEXT NOT NULL CHECK(status IN ('proposed','completed')),
 journal_id TEXT REFERENCES sandbox_journal(id) ON DELETE RESTRICT,
 created TEXT NOT NULL, updated TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS sandbox_reversal_completed_update BEFORE UPDATE ON sandbox_wallet_reversals WHEN OLD.status='completed' BEGIN SELECT RAISE(ABORT,'completed reversal immutable'); END;
CREATE TRIGGER IF NOT EXISTS sandbox_reversal_delete BEFORE DELETE ON sandbox_wallet_reversals BEGIN SELECT RAISE(ABORT,'reversal history immutable'); END;
`);
}
