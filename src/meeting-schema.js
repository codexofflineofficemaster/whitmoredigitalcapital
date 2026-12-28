/** Tables for meetings: who holds them, their calendars and the notes. Safe to repeat at every start. Described in docs/meetings.md. */
const GONE = ['phone_recordings', 'phone_events', 'phone_costs', 'phone_checks', 'channel_permits', 'whatsapp_templates', 'call_reviews', 'phone_calls'];
export function meetingSchema(db) {
  const has = (t) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(t), add = (t, c, type) => db.prepare(`PRAGMA table_info(${t})`).all().some((x) => x.name === c) || db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${type}`);
  // 'sales' follows every sales rule. 'service' is something the person asked for.
  add('outreach_items', 'purpose', "TEXT NOT NULL DEFAULT 'sales'");
  add('crm_meetings', 'zone', 'TEXT'); for (const c of ['invited', 'moves', 'day_sent', 'hour_sent']) add('crm_meetings', c, 'INTEGER NOT NULL DEFAULT 0');
  // Set once an old booking from the website has become a meeting, see carryBookings() in meetings.js.
  add('sales_calls', 'meeting_id', 'INTEGER');
  db.exec(`
CREATE TABLE IF NOT EXISTS meeting_hosts(admin_id INTEGER PRIMARY KEY, phone TEXT NOT NULL DEFAULT '', lines TEXT NOT NULL DEFAULT '[]', languages TEXT NOT NULL DEFAULT '[]', countries TEXT NOT NULL DEFAULT '[]', zone TEXT NOT NULL DEFAULT '', hours TEXT NOT NULL DEFAULT '', most INTEGER NOT NULL DEFAULT 0, updated TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS meeting_calendars(admin_id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('google','microsoft','simulated')), refresh TEXT NOT NULL, address TEXT NOT NULL DEFAULT '', synced TEXT, error TEXT, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS meeting_busy(admin_id INTEGER NOT NULL, starts TEXT NOT NULL, ends TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS i_busy ON meeting_busy(admin_id,starts);
CREATE TABLE IF NOT EXISTS meeting_links(kind TEXT NOT NULL CHECK(kind IN ('call','meeting')), ref_id INTEGER NOT NULL, admin_id INTEGER NOT NULL, ext TEXT NOT NULL, version TEXT NOT NULL, PRIMARY KEY(kind,ref_id));
CREATE TABLE IF NOT EXISTS meeting_notes(kind TEXT NOT NULL CHECK(kind IN ('call','meeting','phone')), ref_id INTEGER NOT NULL, person_id INTEGER REFERENCES crm_people(id) ON DELETE CASCADE, admin_id INTEGER NOT NULL, summary TEXT NOT NULL, open TEXT NOT NULL DEFAULT '', next_step TEXT NOT NULL DEFAULT '', drafted TEXT NOT NULL DEFAULT 'person', checked TEXT, updated TEXT NOT NULL, PRIMARY KEY(kind,ref_id));`);
  // Calls and texts were taken out in December 2026. Their settings go, and so does each of their tables that never held anything.
  db.exec(`DROP TRIGGER IF EXISTS phone_call_gone; DROP TRIGGER IF EXISTS channel_permits_kept; DELETE FROM settings WHERE key IN ('texts_on','whatsapp_out_on','text_reminder','quality_per_person','sales_quiet') OR key GLOB 'phone_*'; DELETE FROM templates WHERE key IN ('call_booked','call_reminder','call_cancelled');
UPDATE outreach_items SET state='cancelled',why='Outreach is by email only.' WHERE state='waiting' AND channel IN ('call','sms','whatsapp'); UPDATE meeting_hosts SET phone='' WHERE phone<>'';`);
  // The words of the starting emails and the privacy notice, where the team left them as they were.
  const swap = (t, c, old, now) => db.prepare(`UPDATE ${t} SET ${c}=replace(${c},?,?) WHERE instr(${c},?)>0`).run(old, now, old);
  for (const [old, now] of [
    ['you can [book a call]({{site}}/book-a-call) or reply to this email.', 'reply to this email.'],
    ['Some questions are quicker to talk through. You can [choose a time for a call]({{site}}/book-a-call) that suits you.', 'If you still have a question, reply to this email and a person will answer.'],
  ]) swap('sales_steps', 'body', old, now);
  db.exec("UPDATE sales_steps SET subject='Is anything still open?' WHERE subject='Would a call be easier?'; UPDATE sales_steps SET subject='Questions? Ask a person' WHERE subject='Questions? Talk to a person'");
  swap('blocks', 'value', 'When you book a call or ask about plans and loans', 'When you ask about plans and loans, or we plan a meeting with you');
  for (const t of GONE) if (has(t) && !db.prepare(`SELECT 1 FROM ${t} LIMIT 1`).get()) db.exec(`DROP TABLE ${t}`);
}
