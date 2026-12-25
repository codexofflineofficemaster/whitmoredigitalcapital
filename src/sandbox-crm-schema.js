export function crmSchema(db){
 db.exec(`
CREATE TABLE IF NOT EXISTS sandbox_crm_leads(
 id TEXT PRIMARY KEY, source TEXT NOT NULL CHECK(source IN ('website','webinar','referral')),
 stage TEXT NOT NULL CHECK(stage IN ('new','engaged','scheduled','closed')),
 consent TEXT NOT NULL CHECK(consent IN ('unknown','opted_in','opted_out')),
 created_by INTEGER NOT NULL REFERENCES admins(id) ON DELETE RESTRICT, created TEXT NOT NULL, updated TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sandbox_crm_events(
 id TEXT PRIMARY KEY, lead_id TEXT NOT NULL REFERENCES sandbox_crm_leads(id) ON DELETE RESTRICT,
 actor INTEGER NOT NULL REFERENCES admins(id) ON DELETE RESTRICT, action TEXT NOT NULL, created TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sandbox_crm_tasks(
 id TEXT PRIMARY KEY, lead_id TEXT NOT NULL REFERENCES sandbox_crm_leads(id) ON DELETE RESTRICT,
 kind TEXT NOT NULL CHECK(kind IN ('welcome_preview','webinar_preview','followup_preview')),
 status TEXT NOT NULL CHECK(status IN ('queued','previewed','suppressed')),
 created_by INTEGER NOT NULL REFERENCES admins(id) ON DELETE RESTRICT, created TEXT NOT NULL, updated TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS sandbox_crm_events_update BEFORE UPDATE ON sandbox_crm_events BEGIN SELECT RAISE(ABORT,'immutable test lead event'); END;
CREATE TRIGGER IF NOT EXISTS sandbox_crm_events_delete BEFORE DELETE ON sandbox_crm_events BEGIN SELECT RAISE(ABORT,'immutable test lead event'); END;
`);
}
