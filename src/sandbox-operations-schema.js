export function operationSchema(db){
 db.exec(`
CREATE TABLE IF NOT EXISTS sandbox_jobs(
 id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('reconciliation','maturity_scan','exception_scan')),
 status TEXT NOT NULL CHECK(status IN ('queued','completed','failed')),
 actor INTEGER REFERENCES admins(id) ON DELETE RESTRICT, attempts INTEGER NOT NULL DEFAULT 0,
 result TEXT, error TEXT, created TEXT NOT NULL, updated TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sandbox_job_events(
 id TEXT PRIMARY KEY, job_id TEXT NOT NULL REFERENCES sandbox_jobs(id) ON DELETE RESTRICT,
 action TEXT NOT NULL, created TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS sandbox_completed_job_update BEFORE UPDATE ON sandbox_jobs WHEN OLD.status='completed'
 BEGIN SELECT RAISE(ABORT,'completed job is immutable'); END;
CREATE TRIGGER IF NOT EXISTS sandbox_job_delete BEFORE DELETE ON sandbox_jobs BEGIN SELECT RAISE(ABORT,'job history is immutable'); END;
CREATE TRIGGER IF NOT EXISTS sandbox_job_event_update BEFORE UPDATE ON sandbox_job_events BEGIN SELECT RAISE(ABORT,'immutable job event'); END;
CREATE TRIGGER IF NOT EXISTS sandbox_job_event_delete BEFORE DELETE ON sandbox_job_events BEGIN SELECT RAISE(ABORT,'immutable job event'); END;
`);
}
