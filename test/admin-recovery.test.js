import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'wdc-recovery-'));
process.env.NODE_ENV='test';
process.env.DB_FILE=':memory:';
const {db,run,one,now}=await import('../src/db.js');
const {makeToken,peekToken,useToken,completeSetup,setAdminDisabled}=await import('../src/auth.js');
after(()=>{db.close();fs.rmSync(process.env.DATA_DIR,{recursive:true,force:true});});
function admin(id){
  run("INSERT INTO admins(id,email,name,role,created) VALUES(?,?,'A','admin',?)",id,id+'@example.test',now());
  run("INSERT INTO sessions VALUES(?,'admin',?,'active',?)",'staff'+id,id,Date.now()+60000);
}
test('only the latest setup link works once and sessions are isolated',()=>{
  admin(101);admin(102);
  const old=makeToken('invite',101,60000), fresh=makeToken('invite',101,60000);
  const customer=makeToken('reset',101,60000);
  assert.ok(!completeSetup(old,'bad'));
  assert.ok(!completeSetup(customer,'bad'));
  assert.equal(completeSetup(fresh,'hash').user_id,101);
  assert.ok(!completeSetup(fresh,'bad'));
  assert.equal(one('SELECT password FROM admins WHERE id=101').password,'hash');
  assert.ok(!one('SELECT * FROM sessions WHERE user_id=101'));
  assert.ok(one('SELECT * FROM sessions WHERE user_id=102'));
  assert.ok(useToken('reset',customer));
  assert.ok(!useToken('reset',customer));
});
test('disabled and re-enabled accounts cannot reuse links',()=>{
  admin(103);
  const link=makeToken('invite',103,60000);
  setAdminDisabled(103,true);
  const blocked=makeToken('invite',103,60000);
  assert.ok(!peekToken('invite',blocked));
  assert.ok(!completeSetup(blocked,'bad'));
  setAdminDisabled(103,false);
  for(const t of [link,blocked,makeToken('invite',103,-100)]) assert.ok(!completeSetup(t,'bad'));
});
test('failed session revocation rolls back password and token consumption',()=>{
  admin(104);
  const t=makeToken('invite',104,60000);
  db.exec("CREATE TEMP TRIGGER fail BEFORE DELETE ON sessions BEGIN SELECT RAISE(ABORT,'test failure'); END");
  try {assert.throws(()=>completeSetup(t,'bad'),/test failure/);}
  finally {db.exec('DROP TRIGGER fail');}
  assert.ok(peekToken('invite',t));
  assert.equal(one('SELECT password FROM admins WHERE id=104').password,null);
});
