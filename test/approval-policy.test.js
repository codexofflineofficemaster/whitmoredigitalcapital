import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './sales-helper.js';
import { DatabaseSync } from 'node:sqlite';
import { migrateReviews, reviewGuards } from '../src/review-schema.js';

const t = await start('approval-policy', { gate: true });
after(t.stop);
const A = await import('../src/approvals.js'), N = await import('../src/ad-networks.js'), L = await import('../src/lead-sources.js');
const owner = t.staff('Owner', [], 'super'), writer = t.staff('Writer', ['sales']);
const url = '/admin/launch/approval-settings', single = { money: '0', reviews: '0' };

test('a single authorized reviewer can confirm each kind of record, with explicit decisions', async () => {
  assert.equal((await writer.go(url, single)).status, 403);
  assert.equal((await owner.go(url, { reviews: '0' })).status, 400);
  const text = { name: 'Question', product: 'company', language: 'en', text: 'How can we help your company?' };
  const c = A.saveCopy(text, owner).copy;
  assert.throws(() => A.reviewCopy(c.id, true, owner), /Someone else/);
  assert.equal((await owner.go(url, single)).status, 303);
  assert.equal(t.setting('money_two_person'), '0');
  assert.equal(t.setting('review_two_person'), '0');
  const page = (await owner.go('/admin/launch')).text;
  assert.doesNotMatch(page, /id="(two-money|second-checker)"/);
  assert.equal(A.getCopy(c.id).state, 'review');
  const mine = A.saveCopy(text, writer).copy;
  assert.equal((await writer.go('/admin/wording/' + mine.id, { do: 'approve' })).status, 403);
  assert.throws(() => A.reviewCopy(mine.id, true, writer), /Someone else/);
  assert.equal((await owner.go('/admin/wording/' + c.id, { do: 'approve' })).status, 303);
  assert.equal(A.getCopy(c.id).approved_by, owner.id);
  const rule = A.saveRule({ effect: 'allow', product: 'company', audiences: ['company'], countries: ['DE'], channels: ['email'], consent: '1', lawyer: 'Example', document: 'Memo 1', from: '2026-01-01', to: '2099-12-31', reason: 'Example memo' }, owner);
  assert.equal(A.confirmRule(rule.id, owner).confirmed_by, owner.id);
  const network = N.saveNetworkRule({ network: 'google', purpose: 'advert', product: 'investments', countries: ['DE'], said: 'Example decision.', source: 'https://network.example.test/rule', permission: 'Letter 13', valid_to: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10) }, owner);
  N.confirmNetworkRule(network.id, owner);
  assert.equal(t.one("SELECT confirmed_by FROM network_rules WHERE id=?", network.id).confirmed_by, owner.id);
  const free = '/admin/leads/services/free';
  assert.equal((await owner.go(free, { do: 'terms', read: '1' })).status, 303);
  const terms = L.freeSources().map((s) => s.wait.id);
  assert.equal((await owner.go(free, { do: 'confirm', terms })).status, 303);
  assert.ok(L.freeSources().every((s) => s.agreed));
  assert.equal((await owner.go(url, { money: '1', reviews: '1' })).status, 303);
  const next = A.saveCopy({ ...text, number: c.number, text: 'New wording for this company.' }, owner).copy;
  assert.throws(() => A.reviewCopy(next.id, true, owner), /Someone else/);
  assert.equal(A.getCopy(c.id).state, 'approved');
});

test('upgrading preserves decisions, foreign keys, immutable records and dual review by default', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT);
    CREATE TABLE data_sources(id INTEGER PRIMARY KEY, recorded_by INTEGER, confirmed_by INTEGER,
      CHECK(confirmed_by IS NULL OR confirmed_by IS NOT recorded_by));
    CREATE TRIGGER kept BEFORE DELETE ON data_sources BEGIN SELECT RAISE(ABORT,'immutable'); END;
    CREATE TABLE calls(source INTEGER REFERENCES data_sources(id));
    INSERT INTO data_sources VALUES(1,2,3),(2,2,NULL);
    INSERT INTO calls VALUES(1);`);
  migrateReviews(db); migrateReviews(db);
  for (const table of ['network_rules', 'legal_approvals', 'copy_blocks']) db.exec('CREATE TABLE ' + table + '(id INTEGER, recorded_by INTEGER, confirmed_by INTEGER, written_by INTEGER, approved_by INTEGER)');
  reviewGuards(db);
  assert.equal(db.prepare('SELECT confirmed_by FROM calls JOIN data_sources ON source=id').get().confirmed_by, 3);
  assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
  assert.throws(() => db.exec('DELETE FROM data_sources WHERE id=2'), /immutable/);
  assert.throws(() => db.exec('UPDATE data_sources SET confirmed_by=2 WHERE id=2'), /different reviewer/);
  db.close();
});
