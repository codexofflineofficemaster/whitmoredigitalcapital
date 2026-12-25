import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'wdc-np-test-'));
process.env.NODE_ENV='test';
process.env.APP_SECRET='test-only-secret-not-for-use-outside-unit-tests-123456';
process.env.WHITMORE_SANDBOX='1';
process.env.NOWPAYMENTS_SANDBOX_API_KEY='test-credential-not-real';
const {db,run,one,now}=await import('../src/db.js');
const p=await import('../src/nowpayments-test.js');
const insert=(email,perms,totp='synthetic')=>Number(run('INSERT INTO admins(email,name,role,perms,totp,created) VALUES(?,?,?,?,?,?)',email,email,'admin',JSON.stringify(perms),totp,now()).lastInsertRowid);
const superId=insert('super@example.test',[]);run("UPDATE admins SET role='super' WHERE id=?",superId);
const finance=insert('finance@example.test',['sandbox_money']), other=insert('other@example.test',['sandbox_money']), support=insert('support@example.test',['customers']), no2fa=insert('no2fa@example.test',['sandbox_money'],null);
p.configure(superId,'test');
const original=globalThis.fetch;
after(()=>{globalThis.fetch=original;db.close();fs.rmSync(process.env.DATA_DIR,{recursive:true,force:true});});
const response=(id,status='waiting',overrides={})=>new Response(JSON.stringify({payment_id:'1234',order_id:id,price_amount:100,price_currency:'usd',pay_currency:'btc',payment_status:status,pay_address:'never-store-provider-address',...overrides}),{status:200});
test('official sandbox HTTP request has fixed origin and test-only fields; repeated requests are idempotent',async()=>{
  const id=randomUUID(), calls=[];
  globalThis.fetch=async(url,options)=>{
    calls.push([url,options]);
    return response(id);
  };
  const row=await p.createTest(finance,id,'btc','success');
  assert.equal(row.provider_id,'1234');
  assert.equal(row.status,'waiting');
  assert.equal(calls.length,1);
  const [url,o]=calls[0];
  assert.equal(url,'https://api-sandbox.nowpayments.io/v1/payment');
  assert.equal(o.redirect,'error');
  assert.equal(o.headers['x-api-key'],'test-credential-not-real');
  const data=JSON.parse(o.body);
  assert.deepEqual(Object.keys(data).sort(),['case','order_description','order_id','pay_currency','price_amount','price_currency'].sort());
  assert.equal(data.case,'success');assert.equal(data.order_id,id);
  assert.equal((await p.createTest(finance,id,'btc','success')).provider_id,'1234');
  assert.equal(calls.length,1);
  await assert.rejects(p.createTest(finance,id,'eth','success'),/Conflicting/);
  await assert.rejects(p.refreshTest(other,id),/not found/);
  assert.equal(calls.length,1);
  globalThis.fetch=async(url,o)=>{
    assert.equal(url,'https://api-sandbox.nowpayments.io/v1/payment/1234');
    assert.equal(o.method,'GET');
    return response(id,'finished');
  };
  assert.equal((await p.refreshTest(finance,id)).status,'finished');
  await p.refreshTest(finance,id);
  const [entry]=p.listTests(finance);
  assert.equal(p.testResult(entry),'Expected test result observed');
  assert.deepEqual(entry.events.map(e=>e.status),['waiting','finished']);
  assert.ok(!JSON.stringify(entry).includes('never-store-provider-address'));
  assert.equal(one('SELECT count(*) n FROM sandbox_journal').n,0);
  assert.equal(p.listTests(other).length,0);
});
test('unverified response is not treated as payment evidence and cannot be retried by duplicate submit',async()=>{
  const id=randomUUID();let calls=0;
  globalThis.fetch=async()=>{calls++;return response(id,'finished',{order_id:randomUUID(),payment_id:'2345'});};
  await assert.rejects(p.createTest(finance,id,'btc','success'),/did not match/);
  assert.equal((await p.createTest(finance,id,'btc','success')).status,'unverified');
  await assert.rejects(p.refreshTest(finance,id),/no verified provider ID/);
  assert.equal(calls,1);
});
test('wrong amount, currency or ID in a status response cannot replace previous verified state',async()=>{
  const id=randomUUID();
  globalThis.fetch=async()=>response(id,'waiting',{payment_id:'3456'});
  await p.createTest(finance,id,'btc','partially_paid');
  for(const overrides of [{price_amount:99},{pay_currency:'eth'},{payment_id:'9999'},{payment_status:'unknown'}]){
    globalThis.fetch=async()=>response(id,'finished',{payment_id:'3456',...overrides});
    await assert.rejects(p.refreshTest(finance,id),/did not match/);
  }
  assert.equal(p.listTests(finance).find(r=>r.id===id).status,'waiting');
  globalThis.fetch=async()=>response(id,'partially_paid',{payment_id:'3456'});
  assert.equal(p.testResult(await p.refreshTest(finance,id)),'Expected test result observed');
  assert.equal(one('SELECT count(*) n FROM sandbox_journal').n,0);
});
test('production, non-sandbox mode, missing key, unsupported cases, unprivileged or no-2FA staff never make provider requests',async()=>{
  let calls=0;globalThis.fetch=async()=>{calls++;throw Error('unexpected');};
  const create=(who=finance,asset='btc',scenario='success')=>p.createTest(who,randomUUID(),asset,scenario);
  await assert.rejects(create(support),/staff/);
  await assert.rejects(create(no2fa),/staff/);
  await assert.rejects(create(finance,'../../live'),/Invalid/);
  await assert.rejects(create(finance,'btc','live'),/Invalid/);
  process.env.NODE_ENV='production';
  await assert.rejects(create(),/disabled/);
  process.env.NODE_ENV='test';
process.env.APP_SECRET='test-only-secret-not-for-use-outside-unit-tests-123456';
  process.env.WHITMORE_SANDBOX='0';
  await assert.rejects(create(),/disabled/);
  process.env.WHITMORE_SANDBOX='1';
  delete process.env.NOWPAYMENTS_SANDBOX_API_KEY;
  await assert.rejects(create(),/configure a sandbox API key first/);
  assert.equal(calls,0);
});

test('admin can securely manage sandbox credentials and disable the provider, but cannot enable live',async()=>{
  const key='example-test-key-secret-12345';
  await assert.rejects(async()=>p.configure(finance,'test',key),/super admin/);
  assert.throws(()=>p.configure(superId,'test',''),/Add a sandbox API key/);
  assert.throws(()=>p.configure(superId,'live',key),/Only off or official sandbox/);
  assert.equal(p.configure(superId,'test',key).mode,'test');
  const saved=one("SELECT value FROM settings WHERE key='nowpayments_sandbox_key'").value;
  assert.notEqual(saved,key); assert.ok(!saved.includes(key));
  assert.ok(!JSON.stringify(p.configuration(superId)).includes(key));
  assert.ok(!JSON.stringify(one("SELECT detail FROM audit ORDER BY id DESC LIMIT 1")).includes(key));
  const id=randomUUID();let requests=0;
  globalThis.fetch=async(url,options)=>{requests++;assert.equal(options.headers['x-api-key'],key);return response(id,'waiting',{payment_id:'4567'});};
  await p.createTest(finance,id,'btc','success');
  assert.equal(requests,1);
  p.configure(superId,'off');
  await assert.rejects(p.createTest(finance,randomUUID(),'btc','success'),/Enable test mode/);
  assert.equal(requests,1);
  assert.throws(()=>p.configure(superId,'test','',true),/Disable testing/);
  assert.equal(p.configure(superId,'off','',true).stored,false);
  assert.equal(one("SELECT value FROM settings WHERE key='nowpayments_sandbox_key'").value,'');
  assert.equal(p.testConfigured(),false);
});
test('regular production admin can run only isolated provider sandbox tests; customer financial functions stay closed',async()=>{
  const {execFileSync}=await import('node:child_process');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wdc-np-real-site-'));
  const code=`
    import assert from 'node:assert/strict';
    import {randomUUID} from 'node:crypto';
    import {run,one,now,setSetting,db} from './src/db.js';
    import * as provider from './src/nowpayments-test.js';
    import {sandboxEnabled} from './src/platform-ledger.js';
    import {verificationEnabled} from './src/verification.js';
    const add=(email,role,perms)=>Number(run('INSERT INTO admins(email,name,role,perms,totp,created) VALUES(?,?,?,?,?,?)',email,email,role,JSON.stringify(perms),'test-totp',now()).lastInsertRowid);
    const boss=add('boss@example.test','super',[]), finance=add('finance@example.test','admin',['sandbox_money']);
    assert.equal(sandboxEnabled(),false);
    assert.equal(verificationEnabled(),false);
    assert.equal(provider.testConfigured(),false);
    assert.throws(()=>provider.configure(boss,'live','test-key'),/Only off or official sandbox/);
    assert.throws(()=>provider.configuration(finance),/staff/);
    setSetting('admin_2fa','0');
    assert.throws(()=>provider.configure(boss,'test','test-key'),/two-step/);
    setSetting('admin_2fa','1');
    provider.configure(boss,'test','test-key');
    const id=randomUUID();let count=0;
    globalThis.fetch=async(url,o)=>{
      count++;
      assert.equal(url,'https://api-sandbox.nowpayments.io/v1/payment');
      assert.equal(o.headers['x-api-key'],'test-key');
      const data=JSON.parse(o.body);
      assert.equal(data.case,'success');
      assert.equal(data.order_id,id);
      assert.ok(!Object.hasOwn(data,'payout_address'));
      return new Response(JSON.stringify({payment_id:'12345',order_id:id,price_amount:100,price_currency:'usd',pay_currency:'btc',payment_status:'finished'}));
    };
    await assert.rejects(provider.createTest(finance,id,'btc','success'),/staff/);
    assert.equal(count,0);
    assert.equal((await provider.createTest(boss,id,'btc','success')).status,'finished');
    assert.equal(count,1);
    assert.equal(one('SELECT count(*) n FROM sandbox_journal').n,0);
    assert.equal(sandboxEnabled(),false);
    assert.equal(verificationEnabled(),false);
    provider.configure(boss,'off');
    await assert.rejects(provider.createTest(boss,randomUUID(),'btc','success'),/Enable test mode/);
    assert.equal(count,1);
    db.close();
  `;
  try {execFileSync(process.execPath,['--input-type=module','-e',code],{cwd:process.cwd(),env:{...process.env,NODE_ENV:'production',WHITMORE_SANDBOX:'0',DATA_DIR:dir,DB_FILE:path.join(dir,'production-test.db'),APP_SECRET:'new-production-test-only-secret-0123456789',NOWPAYMENTS_SANDBOX_API_KEY:''},encoding:'utf8'});}
  finally {fs.rmSync(dir,{recursive:true,force:true});}
});
