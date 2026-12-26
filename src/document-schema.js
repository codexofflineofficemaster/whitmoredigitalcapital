/**
 * Customer documents and signatures. Runs at every start rather than as a numbered step, so it can be merged in any order.
 * Versions, sent text and signatures cannot be changed or removed, even by a fault in the app: the triggers refuse it.
 */
import { createHash, randomUUID } from 'node:crypto';
import { DOCUMENTS } from './document-copy.js';

export const documentDigest = (slug, version, title, body) => createHash('sha256').update(JSON.stringify([slug, version, title, body])).digest('hex');

export function documentStore(db) {
  db.exec(`
CREATE TABLE IF NOT EXISTS doc_kinds(slug TEXT PRIMARY KEY, event TEXT NOT NULL CHECK(event IN ('signup','investment','loan','none')), auto INTEGER NOT NULL DEFAULT 1,
  audience TEXT NOT NULL CHECK(audience IN ('all','person','company')), needs_sign INTEGER NOT NULL DEFAULT 1, days INTEGER NOT NULL DEFAULT 0, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS doc_versions(id TEXT PRIMARY KEY, slug TEXT NOT NULL REFERENCES doc_kinds(slug), version INTEGER NOT NULL CHECK(version>0), title TEXT NOT NULL, body TEXT NOT NULL,
  digest TEXT NOT NULL, who TEXT NOT NULL, created TEXT NOT NULL, UNIQUE(slug,version));
CREATE TABLE IF NOT EXISTS doc_checks(version_id TEXT PRIMARY KEY REFERENCES doc_versions(id), lawyer TEXT NOT NULL, who TEXT NOT NULL, created TEXT NOT NULL);
-- customer_id becomes empty when the account is closed. The signed copy stays, found by name or email.
CREATE TABLE IF NOT EXISTS documents(id TEXT PRIMARY KEY, customer_id INTEGER REFERENCES customers(id), version_id TEXT NOT NULL REFERENCES doc_versions(id), slug TEXT NOT NULL, version INTEGER NOT NULL,
  title TEXT NOT NULL, body TEXT NOT NULL, digest TEXT NOT NULL, signer TEXT NOT NULL, email TEXT NOT NULL, company TEXT, needs_sign INTEGER NOT NULL, event TEXT NOT NULL, key TEXT, sent_by TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('sent','viewed','signed','declined','withdrawn')), reason TEXT, due_at TEXT, reminders INTEGER NOT NULL DEFAULT 0, reminded_at TEXT, created TEXT NOT NULL, updated TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS i_doc_customer ON documents(customer_id,created); CREATE INDEX IF NOT EXISTS i_doc_status ON documents(status); CREATE INDEX IF NOT EXISTS i_doc_key ON documents(event,key) WHERE key IS NOT NULL;
CREATE TABLE IF NOT EXISTS doc_signatures(id TEXT PRIMARY KEY, document_id TEXT NOT NULL UNIQUE REFERENCES documents(id), customer_id INTEGER NOT NULL, digest TEXT NOT NULL, typed_name TEXT NOT NULL, capacity TEXT,
  statement TEXT NOT NULL, method TEXT NOT NULL, ip TEXT NOT NULL, agent TEXT NOT NULL, signed_at TEXT NOT NULL, record TEXT NOT NULL, seal TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS doc_events(id INTEGER PRIMARY KEY, document_id TEXT NOT NULL REFERENCES documents(id), who TEXT NOT NULL, action TEXT NOT NULL, ip TEXT, created TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS i_doc_events ON doc_events(document_id);
CREATE TRIGGER IF NOT EXISTS doc_version_keep BEFORE UPDATE ON doc_versions BEGIN SELECT RAISE(ABORT,'a published version cannot change'); END;
CREATE TRIGGER IF NOT EXISTS doc_version_stay BEFORE DELETE ON doc_versions BEGIN SELECT RAISE(ABORT,'a published version cannot be deleted'); END;
CREATE TRIGGER IF NOT EXISTS document_keep BEFORE UPDATE OF id,version_id,slug,version,title,body,digest,signer,email,company,needs_sign,event,key,sent_by,created ON documents BEGIN SELECT RAISE(ABORT,'a sent document cannot change'); END;
CREATE TRIGGER IF NOT EXISTS document_owner BEFORE UPDATE OF customer_id ON documents WHEN NEW.customer_id IS NOT NULL BEGIN SELECT RAISE(ABORT,'a document cannot move to another customer'); END;
CREATE TRIGGER IF NOT EXISTS document_signed BEFORE UPDATE OF status,reason ON documents WHEN OLD.status='signed' BEGIN SELECT RAISE(ABORT,'a signed document cannot change'); END;
CREATE TRIGGER IF NOT EXISTS document_stay BEFORE DELETE ON documents WHEN OLD.status='signed' BEGIN SELECT RAISE(ABORT,'a signed document cannot be deleted'); END;
CREATE TRIGGER IF NOT EXISTS doc_signature_keep BEFORE UPDATE ON doc_signatures BEGIN SELECT RAISE(ABORT,'a signature cannot change'); END;
CREATE TRIGGER IF NOT EXISTS doc_signature_stay BEFORE DELETE ON doc_signatures BEGIN SELECT RAISE(ABORT,'a signature cannot be deleted'); END;
CREATE TRIGGER IF NOT EXISTS doc_event_keep BEFORE UPDATE ON doc_events BEGIN SELECT RAISE(ABORT,'history cannot change'); END;
CREATE TRIGGER IF NOT EXISTS doc_event_stay BEFORE DELETE ON doc_events WHEN (SELECT status FROM documents WHERE id=OLD.document_id)='signed' BEGIN SELECT RAISE(ABORT,'history of a signed document cannot be deleted'); END;
`);
  for (const d of DOCUMENTS) {
    if (db.prepare('SELECT 1 FROM doc_kinds WHERE slug=?').get(d.slug)) continue;
    db.prepare('INSERT INTO doc_kinds(slug,event,audience) VALUES(?,?,?)').run(d.slug, d.event, d.audience);
    db.prepare('INSERT INTO doc_versions VALUES(?,?,?,?,?,?,?,?)').run(randomUUID(), d.slug, 1, d.title, d.body, documentDigest(d.slug, 1, d.title, d.body), 'Starting wording', new Date().toISOString());
  }
}
