// Replace the original unconditional SQLite checks with policy-aware triggers.
// Table names and columns are constants, never supplied by a request.
const reviews = [
  ['legal_approvals', 'recorded_by', 'confirmed_by'],
  ['copy_blocks', 'written_by', 'approved_by'],
  ['network_rules', 'recorded_by', 'confirmed_by'],
  ['data_sources', 'recorded_by', 'confirmed_by'],
];
const oldCheck = /,\s*CHECK\((?:approved_by|confirmed_by) IS NULL OR (?:approved_by|confirmed_by)(?: IS NOT |<>)(?:written_by|recorded_by)\)/i;

export function migrateReviews(db) {
  const schema = db.prepare("SELECT sql FROM sqlite_schema WHERE type='table' AND name=?");
  if (!reviews.some(([name]) => oldCheck.test(schema.get(name)?.sql))) return;
  // SQLite requires foreign keys off outside the rebuild transaction. Keep
  // referencing rows in place and validate all relationships before commit.
  db.exec('PRAGMA foreign_keys=OFF');
  try {
    db.exec('BEGIN IMMEDIATE');
    for (const [name] of reviews) {
      const sql = schema.get(name)?.sql;
      if (!oldCheck.test(sql)) continue;
      const extra = db.prepare("SELECT sql FROM sqlite_schema WHERE tbl_name=? AND type IN ('index','trigger') AND sql IS NOT NULL").all(name);
      const create = sql.replace(oldCheck, '').replace(/^CREATE TABLE /i, 'CREATE TABLE replacement_');
      db.exec(create);
      db.exec(`INSERT INTO replacement_${name} SELECT * FROM ${name};
        DROP TABLE ${name};
        ALTER TABLE replacement_${name} RENAME TO ${name}`);
      for (const item of extra) db.exec(item.sql);
    }
    if (db.prepare('PRAGMA foreign_key_check').get()) throw new Error('Review migration failed its foreign key check');
    db.exec('COMMIT');
  } catch (e) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw e;
  } finally {
    db.exec('PRAGMA foreign_keys=ON');
  }
}

export function reviewGuards(db) {
  for (const [table, author, reviewer] of reviews) {
    for (const action of ['INSERT', 'UPDATE']) {
      const event = action === 'INSERT' ? action : `UPDATE OF ${reviewer}, ${author}`;
      db.exec(`CREATE TRIGGER IF NOT EXISTS ${table}_review_${action}
        BEFORE ${event} ON ${table}
        WHEN NEW.${reviewer} = NEW.${author}
          AND (SELECT value FROM settings WHERE key='review_two_person') IS NOT '0'
        BEGIN SELECT RAISE(ABORT, 'A different reviewer is required'); END;`);
    }
  }
}
