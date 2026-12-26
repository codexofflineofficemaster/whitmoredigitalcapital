import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'wdc-platform-'));
process.env.NODE_ENV='test';
process.env.WHITMORE_KYC_KEY='a'.repeat(64);
const { db, one, all, run, now, STEPS }=await import('../src/db.js');
const { sha }=await import('../src/security.js');
const kyc=await import('../src/verification.js');
const privacy=await import('../src/retention.js');
const {identity,PERSON,PICTURE:picture}=await import('./identity-helper.js');
const helper=await identity();helper.loadLists();
after(()=>{db.close();fs.rmSync(process.env.DATA_DIR,{recursive:true,force:true});});
function customer(name,kind='person'){
  return Number(run('INSERT INTO customers(email,password,kind,name,country,currency,verified,totp,created) VALUES(?,?,?,?,?,?,?,?,?)',name+'@example.test','not-a-password',kind,name,'US','USD',1,'test-totp',now()).lastInsertRowid);
}
function admin(name,perms,role='admin',totp='test-totp'){
  return Number(run('INSERT INTO admins(email,name,role,perms,totp,created) VALUES(?,?,?,?,?,?)',name+'@example.test',name,role,JSON.stringify(perms),totp,now()).lastInsertRowid);
}
const alice=customer('alice'),bob=customer('bob'),company=customer('company','company');
const legal=admin('legal',['kyc_review']), support=admin('support',['customers']),superAdmin=admin('super',[],'super'), no2fa=admin('no2fa',['kyc_review'],'admin',null);


test('append-only schema migration preserves all eleven historic steps',()=>{
  assert.equal(STEPS.length,23);
  assert.equal(sha(STEPS.slice(0,11).map(String).join()).slice(0,16),'64aee830de57773b');
  assert.equal(one('PRAGMA user_version').user_version,23);
  assert.equal(one('PRAGMA foreign_keys').foreign_keys,1);
});

test('identity requires consent, a confirmed email and two-step login',()=>{
  assert.throws(()=>kyc.startCase(alice,'passport','old'),/accept how we handle/);
  run('UPDATE customers SET verified=0 WHERE id=?',bob);
  assert.throws(()=>kyc.startCase(bob,'passport',kyc.CONSENT_VERSION),/Confirm/);
  run('UPDATE customers SET verified=1,totp=NULL WHERE id=?',bob);
  assert.throws(()=>kyc.startCase(bob,'passport',kyc.CONSENT_VERSION));
  run("UPDATE customers SET totp='test-totp' WHERE id=?",bob);
});

test('legal decisions use encrypted, access-controlled, revisioned evidence and a full checklist',()=>{
  const c=kyc.startCase(alice,'passport',kyc.CONSENT_VERSION);
  assert.equal(kyc.startCase(alice,'passport',kyc.CONSENT_VERSION).id,c.id);
  assert.throws(()=>kyc.submitCase(alice,c.id),/details first/);
  assert.throws(()=>kyc.saveDetails(bob,c.id,PERSON),/not found/);
  kyc.saveDetails(alice,c.id,PERSON);
  assert.throws(()=>kyc.submitCase(alice,c.id),/must be uploaded/);
  assert.ok(!Buffer.from(one('SELECT sealed FROM kyc_details WHERE case_id=?',c.id).sealed).includes('Exampleson'));
  assert.throws(()=>kyc.storeEvidence(alice,c.id,'id_front',Buffer.from('<script>')),/JPEG/);
  assert.throws(()=>kyc.storeEvidence(bob,c.id,'id_front',picture),/not found/);
  const first=kyc.storeEvidence(alice,c.id,'id_front',picture);
  kyc.storeEvidence(alice,c.id,'selfie',picture);
  kyc.storeEvidence(alice,c.id,'address',picture);
  const encrypted=one('SELECT ciphertext FROM kyc_evidence WHERE id=?',first.id).ciphertext;
  assert.ok(!Buffer.from(encrypted).includes(picture));
  assert.deepEqual(kyc.customerEvidence(alice,first.id).body,picture);
  assert.throws(()=>kyc.customerEvidence(bob,first.id),/not found/);
  assert.throws(()=>kyc.legalEvidence(legal,first.id),/not found/);
  assert.equal(kyc.submitCase(alice,c.id).status,'submitted');
  assert.throws(()=>kyc.storeEvidence(alice,c.id,'id_front',picture),/not open for edits/);
  assert.throws(()=>kyc.legalEvidence(support,first.id),/Designated/);
  assert.throws(()=>kyc.legalEvidence(superAdmin,first.id),/Designated/);
  assert.throws(()=>kyc.legalEvidence(no2fa,first.id),/Designated/);
  assert.deepEqual(kyc.legalEvidence(legal,first.id).body,picture);
  assert.throws(()=>kyc.decideCase(legal,c.id,'approved',[],'ok'),/Every review/);
  assert.throws(()=>kyc.decideCase(support,c.id,'approved',Object.keys(kyc.CHECKS),'ok'),/Designated/);
  assert.equal(kyc.decideCase(legal,c.id,'changes',[],'Please send a clearer identity photo.').status,'changes');
  assert.throws(()=>kyc.submitCase(alice,c.id),/replacement/);
  const replacement=kyc.storeEvidence(alice,c.id,'id_front',picture);
  assert.equal(replacement.revision,2);
  assert.equal(kyc.submitCase(alice,c.id).status,'submitted');
  assert.equal(kyc.decideCase(legal,c.id,'approved',Object.keys(kyc.CHECKS),'Reviewed').status,'approved');
  assert.throws(()=>kyc.decideCase(legal,c.id,'rejected',[],'no'),/submitted/);
  assert.equal(kyc.uploaded(c.id).length,4);
  const details=kyc.reviewDetails(legal,c.id);
  assert.ok(JSON.parse(details.reviews[0].evidence_ids).includes(replacement.id));
  assert.ok(JSON.parse(details.reviews[1].evidence_ids).includes(first.id));
  assert.ok(privacy.hasRetainedRecords(alice));
  assert.throws(()=>run('DELETE FROM customers WHERE id=?',alice),/FOREIGN KEY/);
  assert.ok(!JSON.stringify(kyc.verificationExport(alice)).includes('ciphertext'));
});

test('an update removes the old practice tables only when they are empty',()=>{
  const names=()=>all("SELECT name FROM sqlite_master WHERE name LIKE 'sandbox_%' OR name LIKE 'nowpayments_test_%'").map(t=>t.name);
  assert.deepEqual(names(),[]);
  const old=()=>db.exec(`CREATE TABLE sandbox_accounts(id INTEGER PRIMARY KEY,owner_id INTEGER REFERENCES customers(id) ON DELETE RESTRICT);
    CREATE TABLE sandbox_entries(id INTEGER PRIMARY KEY,account_id INTEGER NOT NULL REFERENCES sandbox_accounts(id) ON DELETE RESTRICT);
    CREATE TRIGGER sandbox_entries_keep BEFORE DELETE ON sandbox_entries BEGIN SELECT RAISE(ABORT,'immutable'); END;`);
  old();run('INSERT INTO sandbox_accounts VALUES(1,?)',bob);
  STEPS.at(-1)();assert.equal(names().length,3);assert.equal(one('SELECT owner_id FROM sandbox_accounts').owner_id,bob);
  run('DELETE FROM sandbox_accounts');
  run("INSERT INTO settings(key,value) VALUES('nowpayments_test_mode','sandbox')");
  STEPS.at(-1)();assert.deepEqual(names(),[]);assert.equal(one("SELECT 1 FROM settings WHERE key='nowpayments_test_mode'"),undefined);
});
