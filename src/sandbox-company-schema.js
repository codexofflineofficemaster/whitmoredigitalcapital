export function companySchema(db){
 db.exec(`
CREATE TABLE IF NOT EXISTS sandbox_company_cases(
 company_id INTEGER PRIMARY KEY REFERENCES customers(id) ON DELETE RESTRICT,
 pattern TEXT NOT NULL CHECK(pattern IN ('single','equal_pair','majority_minor')),
 scenario TEXT NOT NULL CHECK(scenario IN ('clear','potential_match','ineligible')),
 status TEXT NOT NULL CHECK(status IN ('submitted','changes','approved','rejected','suspended')),
 created TEXT NOT NULL, updated TEXT NOT NULL, valid_until TEXT
);
CREATE TABLE IF NOT EXISTS sandbox_company_reviews(
 id TEXT PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES sandbox_company_cases(company_id) ON DELETE RESTRICT,
 reviewer INTEGER NOT NULL REFERENCES admins(id) ON DELETE RESTRICT, decision TEXT NOT NULL, checklist TEXT NOT NULL, created TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sandbox_company_invites(
 code_hash TEXT PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES sandbox_company_cases(company_id) ON DELETE RESTRICT,
 expires TEXT NOT NULL, created TEXT NOT NULL, used_by INTEGER REFERENCES customers(id) ON DELETE RESTRICT
);
CREATE TABLE IF NOT EXISTS sandbox_company_members(
 company_id INTEGER NOT NULL REFERENCES sandbox_company_cases(company_id) ON DELETE RESTRICT,
 member_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
 status TEXT NOT NULL CHECK(status IN ('active','revoked')), created TEXT NOT NULL,
 PRIMARY KEY(company_id,member_id),CHECK(company_id<>member_id)
);
CREATE TABLE IF NOT EXISTS sandbox_company_actions(
 id TEXT PRIMARY KEY, company_id INTEGER NOT NULL REFERENCES sandbox_company_cases(company_id) ON DELETE RESTRICT,
 kind TEXT NOT NULL CHECK(kind IN ('deposit','withdrawal')), profile_id TEXT NOT NULL REFERENCES sandbox_wallet_profiles(id) ON DELETE RESTRICT,
 atomic_amount TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN ('pending','approved','rejected','executed')),
 expires TEXT NOT NULL, created TEXT NOT NULL, updated TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sandbox_company_votes(
 action_id TEXT NOT NULL REFERENCES sandbox_company_actions(id) ON DELETE RESTRICT,
 member_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
 decision TEXT NOT NULL CHECK(decision IN ('approve','reject')), created TEXT NOT NULL, PRIMARY KEY(action_id,member_id)
);
CREATE TRIGGER IF NOT EXISTS sandbox_company_review_update BEFORE UPDATE ON sandbox_company_reviews BEGIN SELECT RAISE(ABORT,'immutable company review'); END;
CREATE TRIGGER IF NOT EXISTS sandbox_company_review_delete BEFORE DELETE ON sandbox_company_reviews BEGIN SELECT RAISE(ABORT,'immutable company review'); END;
CREATE TRIGGER IF NOT EXISTS sandbox_company_vote_update BEFORE UPDATE ON sandbox_company_votes BEGIN SELECT RAISE(ABORT,'immutable company vote'); END;
CREATE TRIGGER IF NOT EXISTS sandbox_company_vote_delete BEFORE DELETE ON sandbox_company_votes BEGIN SELECT RAISE(ABORT,'immutable company vote'); END;
`);
}
