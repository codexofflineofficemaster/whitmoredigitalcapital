/** HTTP integration checks for the real Express stack; run with npm test after npm ci. */
import test,{before,after} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'wdc-platform-web-'));
process.env.NODE_ENV='test';
process.env.APP_SECRET='test-only-secret-not-for-use-outside-http-tests-123456';
process.env.WHITMORE_KYC_KEY='b'.repeat(64);
const {app}=await import('../src/app.js');
const {db,run,one,now}=await import('../src/db.js');
const {sha}=await import('../src/security.js');
const {identity,PERSON,PICTURE}=await import('./identity-helper.js');
const helper=await identity();helper.loadLists();
const customer=(name)=>Number(run('INSERT INTO customers(email,password,kind,name,country,currency,verified,totp,created) VALUES(?,?,?,?,?,?,?,?,?)',name+'@example.test','offline-test','person',name,'US','USD',1,'test',now()).lastInsertRowid);
const admin=(name,perms,role='admin')=>Number(run('INSERT INTO admins(email,name,role,perms,totp,created) VALUES(?,?,?,?,?,?)',name+'@example.test',name,role,JSON.stringify(perms),'test',now()).lastInsertRowid);
const session=(kind,id)=>{const t=randomUUID();run('INSERT INTO sessions VALUES(?,?,?,?,?)',sha(t),kind,id,'full',Date.now()+600000);return 'wdc_'+kind+'='+t;};
let server,base;
before(async()=>{server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));base='http://127.0.0.1:'+server.address().port;});
after(async()=>{await new Promise(r=>server.close(r));db.close();fs.rmSync(process.env.DATA_DIR,{recursive:true,force:true});});
const request=(url,cookie='',body,headers={})=>fetch(base+url,{method:body===undefined?'GET':'POST',redirect:'manual',headers:{cookie,...(body!==undefined?{origin:base}:{}),...headers},body:body===undefined?undefined:Buffer.isBuffer(body)?body:new URLSearchParams(body)});
test('private verification routes, raw mobile upload, and staff access',async()=>{
  const alice=customer('alice'),bob=customer('bob'),reviewer=admin('legal',['kyc_review']),superAdmin=admin('super',[],'super');
  const a=session('customer',alice),b=session('customer',bob),legal=session('admin',reviewer),superCookie=session('admin',superAdmin);
  assert.equal((await request('/account/verification')).status,302);
  assert.equal((await request('/admin/verification',superCookie)).status,403);
  let r=await request('/account/verification',a);
  assert.equal(r.status,200);assert.match(r.headers.get('cache-control'),/no-store/);
  assert.match(await r.text(),/Scan this with your phone/);
  const start={document_type:'passport',consent:'identity-2026-12'};
  assert.equal((await request('/account/verification/start',a,start,{origin:'https://another.example'})).status,403);
  assert.equal((await request('/account/verification/start',a,start)).status,303);
  const c=one('SELECT id FROM kyc_cases WHERE customer_id=?',alice);
  const photo=PICTURE,details='/account/verification/'+c.id+'/details';
  assert.equal((await request(details,b,PERSON)).status,404);
  r=await request(details,a,{...PERSON,born:'2020-01-01',occupation:'<b>x'});
  assert.equal(r.status,400);const again=await r.text();assert.match(again,/18 or over/);assert.match(again,/Exampleson/);assert.ok(!again.includes('<b>x'));
  assert.ok([302,303].includes((await request(details,a,PERSON)).status));
  for(const kind of ['id_front','address','selfie']){
    const u='/account/verification/'+c.id+'/upload/'+kind;
    assert.equal((await request(u,b,photo,{'content-type':'application/octet-stream'})).status,404);
    r=await request(u,a,photo,{'content-type':'application/octet-stream'});
    assert.equal(r.status,200,await r.clone().text());
  }
  assert.equal((await request('/account/verification/'+c.id+'/submit',a,{})).status,303);
  assert.equal((await request('/admin/verification/'+c.id,legal)).status,200);
  const e=one('SELECT id FROM kyc_evidence WHERE case_id=?',c.id);
  assert.equal((await request('/admin/verification/evidence/'+e.id,superCookie)).status,403);
  r=await request('/admin/verification/evidence/'+e.id,legal);
  assert.equal(r.status,200);assert.match(r.headers.get('content-disposition'),/inline/);assert.match(r.headers.get('content-security-policy'),/sandbox/);assert.equal(r.headers.get('x-content-type-options'),'nosniff');
  assert.deepEqual(Buffer.from(await r.arrayBuffer()),photo);
  assert.equal((await request('/account/verification/evidence/'+e.id,b)).status,404);
  assert.equal((await request('/admin/verification/'+c.id,legal,{decision:'approved',message:'reviewed'})).status,400);
  const data=await (await request('/account/data',a)).json();
  assert.equal(data.verification.length,1);assert.ok(!JSON.stringify(data).includes('ciphertext'));
});
test('no practice or test pages are left, and the admin menu and availability page show the real services',async()=>{
  const boss=session('admin',admin('boss',[],'super')),c=session('customer',customer('carol'));
  for(const u of ['/admin/sandbox','/admin/sandbox/nowpayments','/admin/sandbox/crm'])assert.equal((await request(u,boss)).status,404);
  assert.equal((await request('/account/sandbox',c)).status,404);
  for(const u of ['/admin','/admin/go-live','/admin/money','/admin/investments','/admin/loans']){const r=await request(u,boss);assert.equal(r.status,200,u);assert.doesNotMatch(await r.text(),/sandbox|\(test\)|rehears|Next phase|fictional/i,u);}
  const page=await (await request('/admin/go-live',boss)).text();assert.match(page,/Switches now/);assert.match(page,/What the website says/);assert.equal((await request('/admin/platform-status',boss)).status,302,'the older address still leads there');
  assert.doesNotMatch(await (await request('/account',c)).text(),/sandbox|Practice/i);
});
