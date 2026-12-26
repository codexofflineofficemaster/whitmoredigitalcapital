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
process.env.WHITMORE_SANDBOX='1';
process.env.WHITMORE_KYC_ENABLED='1';
process.env.WHITMORE_KYC_KEY='b'.repeat(64);
const {app}=await import('../src/app.js');
const {db,run,one,now}=await import('../src/db.js');
const {sha}=await import('../src/security.js');
const customer=(name)=>Number(run('INSERT INTO customers(email,password,kind,name,country,currency,verified,totp,created) VALUES(?,?,?,?,?,?,?,?,?)',name+'@example.test','offline-test','person',name,'US','USD',1,'test',now()).lastInsertRowid);
const admin=(name,perms,role='admin')=>Number(run('INSERT INTO admins(email,name,role,perms,totp,created) VALUES(?,?,?,?,?,?)',name+'@example.test',name,role,JSON.stringify(perms),'test',now()).lastInsertRowid);
const session=(kind,id)=>{const t=randomUUID();run('INSERT INTO sessions VALUES(?,?,?,?,?)',sha(t),kind,id,'full',Date.now()+600000);return 'wdc_'+kind+'='+t;};
let server,base;
before(async()=>{server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));base='http://127.0.0.1:'+server.address().port;});
after(async()=>{await new Promise(r=>server.close(r));db.close();fs.rmSync(process.env.DATA_DIR,{recursive:true,force:true});});
const request=(url,cookie='',body,headers={})=>fetch(base+url,{method:body===undefined?'GET':'POST',redirect:'manual',headers:{cookie,...(body!==undefined?{origin:base}:{}),...headers},body:body===undefined?undefined:Buffer.isBuffer(body)?body:new URLSearchParams(body)});
test('private verification routes, raw mobile upload, staff access and production-disabled notice',async()=>{
  const alice=customer('alice'),bob=customer('bob'),reviewer=admin('legal',['kyc_review']),superAdmin=admin('super',[],'super');
  const a=session('customer',alice),b=session('customer',bob),legal=session('admin',reviewer),superCookie=session('admin',superAdmin);
  assert.equal((await request('/account/verification')).status,302);
  assert.equal((await request('/admin/verification',superCookie)).status,403);
  let r=await request('/account/verification',a);
  assert.equal(r.status,200);assert.match(r.headers.get('cache-control'),/no-store/);
  assert.match(await r.text(),/Continue on your phone/);
  const start={document_type:'passport',consent:'identity-evidence-v1'};
  assert.equal((await request('/account/verification/start',a,start,{origin:'https://another.example'})).status,403);
  assert.equal((await request('/account/verification/start',a,start)).status,302);
  const c=one('SELECT id FROM kyc_cases WHERE customer_id=?',alice);
  const photo=Buffer.concat([Buffer.from([255,216,255,224]),Buffer.from('synthetic test image'),Buffer.from([255,217])]);
  for(const kind of ['id_front','address','selfie']){
    const u='/account/verification/'+c.id+'/upload/'+kind;
    assert.equal((await request(u,b,photo,{'content-type':'application/octet-stream'})).status,404);
    r=await request(u,a,photo,{'content-type':'application/octet-stream'});
    assert.equal(r.status,200,await r.clone().text());
  }
  assert.equal((await request('/account/verification/'+c.id+'/submit',a,{})).status,302);
  assert.equal((await request('/admin/verification/'+c.id,legal)).status,200);
  const e=one('SELECT id FROM kyc_evidence WHERE case_id=?',c.id);
  assert.equal((await request('/admin/verification/evidence/'+e.id,superCookie)).status,403);
  r=await request('/admin/verification/evidence/'+e.id,legal);
  assert.equal(r.status,200);assert.match(r.headers.get('content-disposition'),/attachment/);
  assert.deepEqual(Buffer.from(await r.arrayBuffer()),photo);
  assert.equal((await request('/account/verification/evidence/'+e.id,b)).status,404);
  assert.equal((await request('/admin/verification/'+c.id,legal,{decision:'approved',message:'reviewed'})).status,400);
  const data=await (await request('/account/data',a)).json();
  assert.equal(data.verification.length,1);assert.ok(!JSON.stringify(data).includes('ciphertext'));
  delete process.env.WHITMORE_KYC_ENABLED;
  r=await request('/account/verification',a);
  assert.match(await r.text(),/Not open yet/);
});
test('sandbox wallet fixtures are admin-enabled, customer-selectable and disabled in production',async()=>{
  process.env.WHITMORE_KYC_ENABLED='1';
  const idCustomer=customer('wallet'),a=session('customer',idCustomer);
  const v=await import('../src/verification.js'),legalId=admin('fixture-legal',['kyc_review']);
  const c=v.startCase(idCustomer,'passport',v.CONSENT_VERSION);
  const photo=Buffer.concat([Buffer.from([255,216,255,224]),Buffer.from('synthetic test image'),Buffer.from([255,217])]);
  for(const k of ['id_front','selfie','address'])v.storeEvidence(idCustomer,c.id,k,photo);
  v.submitCase(idCustomer,c.id);v.decideCase(legalId,c.id,'approved',Object.keys(v.CHECKS),'Fictional test approval');
  let r=await request('/account/sandbox',a);
  assert.equal(r.status,200);assert.match(await r.text(),/No real money/);
  assert.match((await (await request('/account/sandbox',a)).text()),/No wallet fixtures are enabled/);
  const staff=session('admin',admin('finance',['sandbox_money']));
  assert.equal((await request('/admin/sandbox/wallets',staff,{family:'mobile',asset:'BTC:bitcoin'})).status,302);
  const p=one("SELECT id FROM sandbox_wallet_profiles WHERE family='mobile' AND asset='BTC:bitcoin'");
  assert.equal((await request('/account/sandbox',a,{kind:'deposit',profile_id:p.id,amount:'0.1',id:randomUUID()})).status,400);
  assert.equal((await request('/admin/sandbox/wallets/'+p.id+'/availability',staff,{enabled:'1'})).status,302);
  const id=randomUUID();
  r=await request('/account/sandbox',a,{kind:'deposit',profile_id:p.id,amount:'0.1',id});
  assert.equal(r.status,302);
  const checkout='/account/sandbox/deposits/'+id;
  assert.equal(r.headers.get('location'),checkout);
  assert.match(await (await request(checkout,a)).text(),/data:image\/png;base64/);
  assert.equal((await request(checkout,session('customer',customer('other-wallet')))).status,404);
  assert.match(await (await request('/account/wallet',a)).text(),/Total balance, test money/);
  for(const page of ['invest','loans']){
    const dest=(await request('/account/'+page,a)).headers.get('location');
    assert.match(dest,/^\/account\/sandbox\/products#/);
    assert.equal((await request(dest,a)).status,200);
  }
  assert.match((await (await request('/account/sandbox',a)).text()),/SIM-FIXTURE-/);
  assert.equal((await request('/admin/sandbox/wallets/requests/'+id+'/review',staff,{action:'approve'})).status,400);
  assert.equal((await request('/admin/sandbox/wallets/requests/'+id+'/scenario',staff,{scenario:'observe',event_id:randomUUID()})).status,302);
  assert.equal((await request('/admin/sandbox/wallets/requests/'+id+'/scenario',staff,{scenario:'confirm',event_id:randomUUID()})).status,302);
  assert.equal((await request('/admin/sandbox/wallets/requests/'+id+'/review',staff,{action:'approve'})).status,302);
  const second=session('admin',admin('second-finance',['sandbox_money']));
  const settle=who=>request('/admin/sandbox/wallets/requests/'+id+'/review',who,{action:'settle'});
  assert.equal((await settle(staff)).status,400);
  assert.equal((await settle(second)).status,302);
  assert.equal((await settle(second)).status,400);
  const receipt=await (await request(checkout,a)).text();
  assert.match(receipt,/Credited to the sandbox balance/);
  assert.doesNotMatch(receipt,/Test reference only/);
  assert.match(await (await request('/account',a)).text(),/0\.1 BTC<\/strong>/);
  const stale=randomUUID();
  await request('/account/sandbox',a,{kind:'deposit',profile_id:p.id,amount:'1',id:stale});
  const path='/admin/sandbox/wallets/requests/'+stale;
  for(const scenario of ['observe','confirm'])assert.equal((await request(path+'/scenario',staff,{scenario,event_id:randomUUID()})).status,302);
  run("UPDATE sandbox_wallet_intents SET expires_at='2000-01-01' WHERE request_id=?",stale);
  assert.equal((await request(path+'/review',staff,{action:'approve'})).status,400);
  assert.match(await (await request('/account/sandbox/deposits/'+stale,a)).text(),/strong>expired/);
  assert.match(await (await request('/account/sandbox/statement/json',a)).text(),/FICTIONAL SANDBOX STATEMENT/);
  assert.equal((await request('/admin/sandbox/reconciliation',staff)).status,200);
  delete process.env.WHITMORE_SANDBOX;
  assert.equal((await request('/account/sandbox',a)).status,404);
  assert.equal((await request(checkout,a)).status,404);
  assert.doesNotMatch(await (await request('/account',a)).text(),/Total balance, test money/);
});
test('NOWPayments provider test page requires staff and keeps test addresses and credentials private',async()=>{
  process.env.WHITMORE_SANDBOX='1';
  delete process.env.NOWPAYMENTS_SANDBOX_API_KEY;
  const route='/admin/sandbox/nowpayments', staff=session('admin',admin('provider-finance',['sandbox_money']));
  const other=session('admin',admin('provider-support',['customers']));
  const boss=session('admin',admin('provider-boss',[],'super'));
  assert.equal((await request(route)).status,302);
  assert.equal((await request('/admin/platform-status',staff)).status,403);
  const statusPage=await (await request('/admin/platform-status',boss)).text();
  assert.match(statusPage,/Customer deposits, withdrawals and investment services remain closed/);
  assert.match(statusPage,/Unexpired administrator setup links: \d+/);
  assert.match(statusPage,/Release checklist/);
  assert.match(statusPage,/Launch and support/);
  assert.equal((await request(route,other)).status,403);
  let r=await request(route,staff);
  assert.equal(r.status,200);assert.match(r.headers.get('cache-control'),/no-store/);
  assert.match(await r.text(),/Not configured/);
  assert.equal((await request(route+'/settings',staff,{mode:'test',sandbox_key:'fake-http-test-key'})).status,403);
  assert.equal((await request(route+'/settings',boss,{mode:'live',sandbox_key:'fake-http-test-key'})).status,400);
  assert.equal((await request(route+'/settings',boss,{mode:'test',sandbox_key:'fake-http-test-key'})).status,303);
  assert.notEqual(one("SELECT value FROM settings WHERE key='nowpayments_sandbox_key'").value,'fake-http-test-key');
  const settingsHtml=await (await request(route,boss)).text();
  assert.match(settingsHtml,/Encrypted credential saved/);
  assert.doesNotMatch(settingsHtml,/fake-http-test-key/);
  const id=randomUUID(), original=globalThis.fetch;
  let calls=0;
  globalThis.fetch=async(url,options)=>{
    if(url==='https://api-sandbox.nowpayments.io/v1/payment'){
      calls++;assert.equal(options.headers['x-api-key'],'fake-http-test-key');
      return new Response(JSON.stringify({payment_id:'1234',order_id:id,price_amount:100,price_currency:'usd',pay_currency:'btc',payment_status:'waiting',pay_address:'DO-NOT-DISPLAY'}));
    }
    return original(url,options);
  };
  try{
    assert.equal((await request(route,staff,{id,currency:'btc',scenario:'success'})).status,303);
    assert.equal(calls,1);
    r=await request(route,staff);const html=await r.text();
    assert.match(html,/1234/);assert.doesNotMatch(html,/DO-NOT-DISPLAY|fake-http-test-key/);
    assert.equal((await request(route+'/settings',boss,{mode:'off',clear:'1'})).status,303);
    assert.equal((await request(route,staff,{id:randomUUID(),currency:'btc',scenario:'success'})).status,503);
    assert.equal(calls,1);
    delete process.env.WHITMORE_SANDBOX;
    assert.equal((await request(route,staff)).status,404);
    assert.equal((await request(route,staff,{id:randomUUID(),currency:'btc',scenario:'success'})).status,404);
    assert.equal(calls,1);
  }finally{
    globalThis.fetch=original;delete process.env.NOWPAYMENTS_SANDBOX_API_KEY;delete process.env.WHITMORE_SANDBOX;
  }
});
test('regular-site admin routes expose official provider tests without opening customer services',async()=>{
  const {execFileSync}=await import('node:child_process');
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'wdc-regular-site-http-'));
  const code=`
    import assert from 'node:assert/strict';
    import {randomUUID} from 'node:crypto';
    import {app} from './src/app.js';
    import {db,run,now,one} from './src/db.js';
    import {sha} from './src/security.js';
    const add=(name,role,perms)=>Number(run('INSERT INTO admins(email,name,role,perms,totp,created) VALUES(?,?,?,?,?,?)',name+'@example.test',name,role,JSON.stringify(perms),'synthetic-totp',now()).lastInsertRowid);
    const cookie=(id)=>{const t=randomUUID();run('INSERT INTO sessions VALUES(?,?,?,?,?)',sha(t),'admin',id,'full',Date.now()+600000);return '__Host-wdc_admin='+t;};
    const boss=cookie(add('boss','super',[])),finance=cookie(add('staff','admin',['sandbox_money']));
    const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
    const base='http://127.0.0.1:'+server.address().port, real=globalThis.fetch, path='/admin/sandbox/nowpayments';
    const req=(u,c,body)=>real(base+u,{method:body?'POST':'GET',headers:{cookie:c,origin:'https://regular.example.test'},redirect:'manual',...(body?{body:new URLSearchParams(body)}:{})});
    try{
      assert.equal((await req(path,finance)).status,403);
      assert.equal((await req(path,boss)).status,200);
      let probes=0;
      globalThis.fetch=async(url,options)=>{
        assert.ok(['https://api.nowpayments.io/v1/status','https://api-sandbox.nowpayments.io/v1/status'].includes(url));
        assert.equal(options.method,'GET');assert.equal(options.redirect,'error');
        assert.ok(!options.headers['x-api-key']);probes++;
        return new Response(JSON.stringify({message:'OK'}));
      };
      assert.equal((await req(path+'/connectivity',finance,{})).status,403);
      assert.equal((await req(path+'/connectivity',boss,{})).status,303);
      assert.equal(probes,2);
      assert.match(await (await req(path,boss)).text(),/Production: <strong>API reachable/);
      const liveSecret='fake-one-time-credential-not-real';
      let checked=0;
      globalThis.fetch=async(url,options)=>{
        assert.equal(url,'https://api.nowpayments.io/v1/currencies');
        assert.equal(options.method,'GET');
        assert.equal(options.headers['x-api-key'],liveSecret);
        assert.equal(options.redirect,'error');checked++;
        return new Response(JSON.stringify({currencies:['btc','eth'],unexpected:liveSecret}));
      };
      assert.equal((await req(path+'/verify-production',finance,{verification_key:liveSecret})).status,403);
      assert.equal((await req(path+'/verify-production',boss,{verification_key:liveSecret})).status,303);
      assert.equal(checked,1);
      const html=await (await req(path,boss)).text();
      assert.match(html,/2 currency codes returned/);assert.doesNotMatch(html,/fake-one-time-credential-not-real/);
      assert.equal(one("SELECT count(*) n FROM settings WHERE value LIKE '%fake-one-time-credential-not-real%'").n,0);
      assert.equal(one("SELECT count(*) n FROM audit WHERE detail LIKE '%fake-one-time-credential-not-real%'").n,0);
      let reviews=0;
      globalThis.fetch=async(url,options)=>{
        assert.equal(url,'https://api.nowpayments.io/v1/payment/1234567');
        assert.equal(options.method,'GET');assert.equal(options.headers['x-api-key'],liveSecret);
        assert.equal(options.redirect,'error');reviews++;
        return new Response(JSON.stringify({payment_id:'1234567',payment_status:'finished',price_amount:'1',price_currency:'usd',pay_amount:'0.00001',actually_paid:'0.00001',pay_currency:'btc',pay_address:'do-not-render-private-address'}));
      };
      const reviewForm={review_key:liveSecret,payment_reference:'1234567',expected_price:'1.00',expected_currency:'USD',expected_order:'private-order-456',expected_asset:'BTC'};
      assert.equal((await req(path+'/review-payment',finance,reviewForm)).status,403);
      assert.equal((await req(path+'/review-payment',boss,reviewForm)).status,303);
      assert.equal(reviews,1);
      const reviewHtml=await (await req(path,boss)).text();
      assert.match(reviewHtml,/Reference ending 4567/);assert.match(reviewHtml,/Matches provider quote/);
      assert.match(reviewHtml,/Order ID Mismatch/);assert.match(reviewHtml,/Payment asset Matches/);
      assert.doesNotMatch(reviewHtml,/private-order-456/);
      assert.doesNotMatch(reviewHtml,/do-not-render-private-address|fake-one-time-credential-not-real/);
      assert.equal(one('SELECT count(*) n FROM sandbox_journal').n,0);
      globalThis.fetch=real;
      assert.match(await (await req('/admin/platform-status',boss)).text(),/Not open on this site/);
      assert.equal((await req('/admin/sandbox',boss)).status,404);
      assert.equal((await req(path+'/settings',boss,{mode:'live',sandbox_key:'not-a-real-key'})).status,400);
      assert.equal((await req(path+'/settings',boss,{mode:'test',sandbox_key:'not-a-real-key'})).status,303);
      const id=randomUUID();let calls=0;
      globalThis.fetch=async(url,o)=>{
        assert.equal(url,'https://api-sandbox.nowpayments.io/v1/payment');
        calls++;
        return new Response(JSON.stringify({payment_id:'1234',order_id:id,price_amount:100,price_currency:'usd',pay_currency:'btc',payment_status:'finished'}));
      };
      assert.equal((await req(path,boss,{id,currency:'btc',scenario:'success'})).status,303);
      assert.equal(calls,1);
      assert.equal(one('SELECT count(*) n FROM sandbox_journal').n,0);
      assert.equal((await req(path+'/settings',boss,{mode:'off',clear:'1'})).status,303);
      assert.equal((await req(path,boss,{id:randomUUID(),currency:'btc',scenario:'success'})).status,503);
      assert.equal(calls,1);
    }finally{globalThis.fetch=real;await new Promise(r=>server.close(r));db.close();}
  `;
  try {execFileSync(process.execPath,['--input-type=module','-e',code],{cwd:process.cwd(),env:{...process.env,NODE_ENV:'production',SITE_URL:'https://regular.example.test',WHITMORE_SANDBOX:'0',DATA_DIR:dir,DB_FILE:path.join(dir,'test.db'),APP_SECRET:'production-http-test-only-secret-0123456789'},encoding:'utf8',timeout:30000});}
  finally {fs.rmSync(dir,{recursive:true,force:true});}
});
