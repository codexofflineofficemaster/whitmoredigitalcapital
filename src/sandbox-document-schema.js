export function documentSchema(db){
 db.exec(`
CREATE TABLE IF NOT EXISTS sandbox_documents(
 id TEXT PRIMARY KEY, slug TEXT NOT NULL, version INTEGER NOT NULL CHECK(version>0),
 title TEXT NOT NULL, body TEXT NOT NULL, digest TEXT NOT NULL,
 publisher INTEGER NOT NULL REFERENCES admins(id) ON DELETE RESTRICT, created TEXT NOT NULL,
 UNIQUE(slug,version)
);
CREATE TABLE IF NOT EXISTS sandbox_signatures(
 id TEXT PRIMARY KEY, document_id TEXT NOT NULL REFERENCES sandbox_documents(id) ON DELETE RESTRICT,
 customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT, digest TEXT NOT NULL,
 typed_name TEXT NOT NULL, signed_at TEXT NOT NULL, UNIQUE(document_id,customer_id)
);
CREATE TRIGGER IF NOT EXISTS sandbox_document_update BEFORE UPDATE ON sandbox_documents BEGIN SELECT RAISE(ABORT,'immutable document version'); END;
CREATE TRIGGER IF NOT EXISTS sandbox_document_delete BEFORE DELETE ON sandbox_documents BEGIN SELECT RAISE(ABORT,'immutable document version'); END;
CREATE TRIGGER IF NOT EXISTS sandbox_signature_update BEFORE UPDATE ON sandbox_signatures BEGIN SELECT RAISE(ABORT,'immutable signature record'); END;
CREATE TRIGGER IF NOT EXISTS sandbox_signature_delete BEFORE DELETE ON sandbox_signatures BEGIN SELECT RAISE(ABORT,'immutable signature record'); END;
`);
}
