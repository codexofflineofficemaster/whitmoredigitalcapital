/** Test wallet fixtures only. No fields containing keys, addresses, credentials or network endpoints. */
export function walletSchema(db) {
 db.exec(`
CREATE TABLE IF NOT EXISTS sandbox_wallet_profiles(
 id TEXT PRIMARY KEY, family TEXT NOT NULL CHECK(family IN ('mobile','hardware','desktop','hosted','watch_only')),
 asset TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN (0,1)),
 created_by INTEGER NOT NULL REFERENCES admins(id) ON DELETE RESTRICT,
 created TEXT NOT NULL, updated TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS sandbox_wallet_family_asset ON sandbox_wallet_profiles(family,asset);
CREATE TRIGGER IF NOT EXISTS sandbox_wallet_identity_immutable BEFORE UPDATE ON sandbox_wallet_profiles
 WHEN NEW.id<>OLD.id OR NEW.family<>OLD.family OR NEW.asset<>OLD.asset OR NEW.created_by<>OLD.created_by OR NEW.created<>OLD.created
 BEGIN SELECT RAISE(ABORT,'immutable wallet fixture identity'); END;
CREATE TABLE IF NOT EXISTS sandbox_wallet_profile_events(
 id TEXT PRIMARY KEY, profile_id TEXT NOT NULL REFERENCES sandbox_wallet_profiles(id) ON DELETE RESTRICT,
 actor INTEGER NOT NULL REFERENCES admins(id) ON DELETE RESTRICT, action TEXT NOT NULL, created TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS sandbox_wallet_profile_events_update BEFORE UPDATE ON sandbox_wallet_profile_events BEGIN SELECT RAISE(ABORT,'immutable fixture event'); END;
CREATE TRIGGER IF NOT EXISTS sandbox_wallet_profile_events_delete BEFORE DELETE ON sandbox_wallet_profile_events BEGIN SELECT RAISE(ABORT,'immutable fixture event'); END;
CREATE TABLE IF NOT EXISTS sandbox_wallet_intents(
 request_id TEXT PRIMARY KEY REFERENCES sandbox_requests(id) ON DELETE RESTRICT,
 profile_id TEXT NOT NULL REFERENCES sandbox_wallet_profiles(id) ON DELETE RESTRICT,
 reference TEXT NOT NULL UNIQUE CHECK(substr(reference,1,12)='SIM-FIXTURE-'),
 state TEXT NOT NULL CHECK(state IN ('waiting','confirming','confirmed','exception','expired','payout_ready','payout_complete','payout_failed','settled','rejected','post_settlement_exception')),
 expires_at TEXT NOT NULL, updated TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sandbox_wallet_events(
 id TEXT PRIMARY KEY, request_id TEXT NOT NULL REFERENCES sandbox_wallet_intents(request_id) ON DELETE RESTRICT,
 actor INTEGER NOT NULL REFERENCES admins(id) ON DELETE RESTRICT, scenario TEXT NOT NULL,
 prior_state TEXT NOT NULL, next_state TEXT NOT NULL, created TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS sandbox_wallet_events_update BEFORE UPDATE ON sandbox_wallet_events BEGIN SELECT RAISE(ABORT,'immutable scenario event'); END;
CREATE TRIGGER IF NOT EXISTS sandbox_wallet_events_delete BEFORE DELETE ON sandbox_wallet_events BEGIN SELECT RAISE(ABORT,'immutable scenario event'); END;
`);
}
