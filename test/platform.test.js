import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';

process.env.DATA_DIR=fs.mkdtempSync(path.join(os.tmpdir(),'wdc-platform-'));
process.env.NODE_ENV='test';
process.env.WHITMORE_SANDBOX='1';
process.env.WHITMORE_KYC_ENABLED='1';
process.env.WHITMORE_KYC_KEY='a'.repeat(64);
const { db, one, all, run, now, STEPS }=await import('../src/db.js');
const { sha }=await import('../src/security.js');
const ledger=await import('../src/platform-ledger.js');
const kyc=await import('../src/verification.js');
const privacy=await import('../src/retention.js');
after(()=>{db.close();fs.rmSync(process.env.DATA_DIR,{recursive:true,force:true});});
function customer(name,kind='person'){
  return Number(run('INSERT INTO customers(email,password,kind,name,country,currency,verified,totp,created) VALUES(?,?,?,?,?,?,?,?,?)',name+'@example.test','not-a-password',kind,name,'US','USD',1,'test-totp',now()).lastInsertRowid);
}
function admin(name,perms,role='admin',totp='test-totp'){
  return Number(run('INSERT INTO admins(email,name,role,perms,totp,created) VALUES(?,?,?,?,?,?)',name+'@example.test',name,role,JSON.stringify(perms),totp,now()).lastInsertRowid);
}
const alice=customer('alice'),bob=customer('bob'),company=customer('company','company');
const legal=admin('legal',['kyc_review']), support=admin('support',['customers']),superAdmin=admin('super',[],'super'), no2fa=admin('no2fa',['kyc_review'],'admin',null);
const finance1=admin('finance1',['sandbox_money']),finance2=admin('finance2',['sandbox_money']);
const picture=Buffer.concat([Buffer.from([255,216,255,224]),Buffer.from('synthetic test evidence only'),Buffer.from([255,217])]);
function approveFictionalIdentity(id){
 const c=kyc.startCase(id,'passport',kyc.CONSENT_VERSION);
 for(const k of ['id_front','selfie','address'])kyc.storeEvidence(id,c.id,k,picture);
 kyc.submitCase(id,c.id);kyc.decideCase(legal,c.id,'approved',Object.keys(kyc.CHECKS),'Fictional approval');
 return c.id;
}


test('append-only schema migration preserves all eleven historic steps',()=>{
  assert.equal(STEPS.length,21);
  assert.equal(sha(STEPS.slice(0,11).map(String).join()).slice(0,16),'64aee830de57773b');
  assert.equal(one('PRAGMA user_version').user_version,21);
  assert.equal(one('PRAGMA foreign_keys').foreign_keys,1);
});

test('identity requires enabled feature, key, individual account and two-step login',()=>{
  assert.throws(()=>kyc.startCase(company,'passport',kyc.CONSENT_VERSION),/Company/);
  assert.throws(()=>kyc.startCase(alice,'passport','old'),/acknowledge/);
  run('UPDATE customers SET verified=0 WHERE id=?',bob);
  assert.throws(()=>kyc.startCase(bob,'passport',kyc.CONSENT_VERSION),/Confirm/);
  run('UPDATE customers SET verified=1 WHERE id=?',bob);
  delete process.env.WHITMORE_KYC_KEY;
  assert.throws(()=>kyc.startCase(alice,'passport',kyc.CONSENT_VERSION),/not open/);
  process.env.WHITMORE_KYC_KEY='a'.repeat(64);
});

test('legal decisions use encrypted, access-controlled, revisioned evidence and a full checklist',()=>{
  const c=kyc.startCase(alice,'passport',kyc.CONSENT_VERSION);
  assert.equal(kyc.startCase(alice,'passport',kyc.CONSENT_VERSION).id,c.id);
  assert.throws(()=>kyc.submitCase(alice,c.id),/required/);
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

test('atomic-unit math is exact and assets include networks',()=>{
  assert.equal(ledger.toAtomic('ETH:ethereum','0.000000000000000001'),'1');
  assert.equal(ledger.fromAtomic('ETH:ethereum','1000000000000000001'),'1.000000000000000001');
  assert.throws(()=>ledger.toAtomic('BTC:bitcoin','0.000000001'),/decimal/);
  for(const bad of ['0','1e3','-1','NaN','Infinity','1.','01',' 2']) assert.throws(()=>ledger.toAtomic('BTC:bitcoin',bad));
  assert.throws(()=>ledger.toAtomic('USDT','1'),/asset/);
});

test('deposit, holds, both approvals, settlement, rejection and immutable ledger',()=>{
  const asset='USDT:ethereum', id=randomUUID();
  let r=ledger.createRequest(alice,'deposit',asset,'10.000001',id);
  assert.equal(r.status,'requested');
  assert.equal(ledger.createRequest(alice,'deposit',asset,'10.000001',id).id,id);
  assert.throws(()=>ledger.createRequest(bob,'deposit',asset,'10.000001',id),/Conflicting/);
  assert.throws(()=>ledger.createRequest(alice,'deposit',asset,'11',id),/Conflicting/);
  assert.deepEqual(ledger.wallet(alice),[]);
  assert.throws(()=>ledger.reviewRequest(support,id,'approve'),/permission/);
  ledger.reviewRequest(finance1,id,'approve');
  assert.throws(()=>ledger.reviewRequest(finance1,id,'settle'),/different reviewer/);
  ledger.reviewRequest(finance2,id,'settle');
  assert.throws(()=>ledger.reviewRequest(finance2,id,'settle'),/different reviewer/);
  assert.equal(ledger.wallet(alice)[0].amount,'10.000001');
  const over=randomUUID();
  assert.throws(()=>ledger.createRequest(alice,'withdrawal',asset,'11',over),/Insufficient/);
  assert.equal(one('SELECT * FROM sandbox_requests WHERE id=?',over),undefined);
  assert.throws(()=>ledger.createRequest(alice,'withdrawal','USDT:tron','1',randomUUID()),/Insufficient/);
  assert.throws(()=>ledger.createRequest(bob,'withdrawal',asset,'1',randomUUID()),/Insufficient/);
  const w=randomUUID();
  ledger.createRequest(alice,'withdrawal',asset,'4.000001',w);
  assert.equal(ledger.wallet(alice).find(a=>a.bucket==='available').amount,'6');
  assert.equal(ledger.wallet(alice).find(a=>a.bucket==='held').amount,'4.000001');
  assert.throws(()=>ledger.createRequest(alice,'withdrawal',asset,'7',randomUUID()),/Insufficient/);
  ledger.reviewRequest(finance1,w,'approve'); ledger.reviewRequest(finance2,w,'settle');
  const rejected=randomUUID();ledger.createRequest(alice,'withdrawal',asset,'2',rejected);
  ledger.reviewRequest(finance1,rejected,'reject');
  assert.equal(ledger.wallet(alice).find(a=>a.bucket==='available').amount,'6');
  assert.equal(ledger.wallet(alice).find(a=>a.bucket==='held').amount,'0');
  assert.deepEqual(ledger.wallet(bob),[]);
  const totals=new Map();
  for(const e of all('SELECT e.delta,a.asset FROM sandbox_entries e JOIN sandbox_accounts a ON a.id=e.account_id'))totals.set(e.asset,(totals.get(e.asset)||0n)+BigInt(e.delta));
  assert.ok([...totals.values()].every(n=>n===0n));
  assert.throws(()=>run("UPDATE sandbox_entries SET delta='0'"),/immutable/);
  assert.throws(()=>run("DELETE FROM sandbox_journal"),/immutable/);
  const entry=one('SELECT journal_id,account_id FROM sandbox_entries LIMIT 1');
  assert.throws(()=>run('INSERT INTO sandbox_entries VALUES(?,?,?)',entry.journal_id,entry.account_id,'1'),/posted journal/);
  assert.ok(privacy.hasRetainedRecords(alice));
});
test('sandbox feature cannot be used without explicit switch',()=>{
  delete process.env.WHITMORE_SANDBOX;
  assert.throws(()=>ledger.wallet(alice),/disabled/);
  assert.throws(()=>ledger.createRequest(alice,'deposit','BTC:bitcoin','1',randomUUID()),/disabled/);
});

test('local EVM observation rejects public RPC, wrong networks, unconfirmed and reorganized transfers',async()=>{
  process.env.WHITMORE_SANDBOX='1';
  const {localEvmRpc,observeLocalEvm}=await import('../src/chain-observer.js');
  assert.throws(()=>localEvmRpc('https://example.com'),/local development/);
  const hash='0x'+'a'.repeat(64),blockHash='0x'+'b'.repeat(64),recipient='0x'+'c'.repeat(40);
  const contract='0x'+'d'.repeat(40);
  const responses={eth_chainId:'0x7a69',eth_getTransactionReceipt:{transactionHash:hash,blockHash,blockNumber:'0x2',status:'0x1',logs:[]},eth_blockNumber:'0x4',eth_getBlockByNumber:{hash:blockHash},eth_getTransactionByHash:{hash,blockHash,to:recipient,value:'0x1'}};
  const rpc=async method=>responses[method];
  const input={txHash:hash,recipient,confirmations:3};
  assert.deepEqual((await observeLocalEvm(rpc,input)).transfers,[{eventId:hash+':native',atomicAmount:'1'}]);
  responses.eth_blockNumber='0x3';
  assert.equal((await observeLocalEvm(rpc,input)).status,'confirming');
  responses.eth_blockNumber='0x4';
  responses.eth_getBlockByNumber={hash:'0x'+'e'.repeat(64)};
  assert.equal((await observeLocalEvm(rpc,input)).status,'reorg');
  responses.eth_getBlockByNumber={hash:blockHash};
  responses.eth_chainId='0x1';
  await assert.rejects(()=>observeLocalEvm(rpc,input),/local development chain/);
  responses.eth_chainId='0x7a69';
  responses.eth_getTransactionReceipt.logs=[{address:contract,topics:['0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef','0x'+'0'.repeat(64),'0x'+recipient.slice(2).padStart(64,'0')],data:'0x'+'0'.repeat(63)+'a',logIndex:'0x0',transactionHash:hash,blockHash}];
  const tokenInput={...input,tokenContract:contract};
  assert.deepEqual((await observeLocalEvm(rpc,tokenInput)).transfers,[{eventId:hash+':0',atomicAmount:'10'}]);
  assert.equal((await observeLocalEvm(rpc,{...tokenInput,tokenContract:'0x'+'f'.repeat(40)})).status,'no_match');
  responses.eth_getTransactionReceipt.logs.push(responses.eth_getTransactionReceipt.logs[0]);
  await assert.rejects(()=>observeLocalEvm(rpc,tokenInput),/Duplicate/);
  delete process.env.WHITMORE_SANDBOX;
  await assert.rejects(()=>observeLocalEvm(rpc,input),/sandbox only/);
});

test('sandbox investment maturity, explicit simulated loss and collateralized loan lifecycle',()=>{
  process.env.WHITMORE_SANDBOX='1';
  const c=customer('product-user'),asset='BTC:bitcoin',fund=randomUUID();
  ledger.createRequest(c,'deposit',asset,'100',fund);ledger.reviewRequest(finance1,fund,'approve');ledger.reviewRequest(finance2,fund,'settle');
  const p=randomUUID();
  ledger.openInvestment(c,asset,'20',3,p);
  assert.throws(()=>ledger.openInvestment(c,asset,'21',3,p),/Conflicting/);
  assert.throws(()=>ledger.proposeResult(finance1,p,'-2'),/not mature/);
  // Travel time in the disposable fixture only; app routes cannot set maturity dates.
  run('UPDATE sandbox_positions SET maturity=? WHERE id=?','2000-01-01T00:00:00.000Z',p);
  assert.throws(()=>ledger.proposeResult(finance1,p,'-21'),/exceed principal/);
  ledger.proposeResult(finance1,p,'-2');
  assert.throws(()=>ledger.settleInvestment(finance1,p),/distinct reviewer/);
  ledger.settleInvestment(finance2,p);
  assert.equal(ledger.wallet(c).find(a=>a.bucket==='available').amount,'98');
  const l=randomUUID();
  assert.throws(()=>ledger.requestLoan(c,asset,'21','40',l),/half the collateral/);
  ledger.requestLoan(c,asset,'20','40',l);
  assert.equal(ledger.wallet(c).find(a=>a.bucket==='available').amount,'58');
  ledger.reviewLoan(finance1,l,'approve');
  assert.throws(()=>ledger.reviewLoan(finance1,l,'disburse'),/distinct reviewer/);
  ledger.reviewLoan(finance2,l,'disburse');
  const payment=randomUUID();
  assert.throws(()=>ledger.repayLoan(bob,l,'1',payment),/not found/);
  assert.throws(()=>ledger.repayLoan(c,l,'21',payment),/exceeds/);
  assert.equal(ledger.repayLoan(c,l,'10',payment).repaid,'1000000000');
  assert.equal(ledger.repayLoan(c,l,'10',payment).repaid,'1000000000');
  assert.throws(()=>ledger.repayLoan(c,l,'9',payment),/Conflicting/);
  assert.equal(ledger.repayLoan(c,l,'10',randomUUID()).status,'repaid');
  assert.equal(ledger.wallet(c).find(a=>a.bucket==='available').amount,'98');
  assert.equal(ledger.wallet(c).find(a=>a.bucket==='held').amount,'0');
  const rejected=randomUUID();ledger.requestLoan(c,asset,'10','20',rejected);
  ledger.reviewLoan(finance1,rejected,'reject');
  assert.equal(ledger.wallet(c).find(a=>a.bucket==='available').amount,'98');
  delete process.env.WHITMORE_SANDBOX;
});
test('sandbox document versioning and signatures are immutable, explicit and customer-bound',async()=>{
 process.env.WHITMORE_SANDBOX='1';
 const d=await import('../src/sandbox-documents.js');
 assert.throws(()=>d.publish(support,'test-terms','Test terms','Fictional test contract'),/permission/);
 const v1=d.publish(finance1,'test-terms','Test terms','Fictional test document');
 assert.match(v1.body,/NOT A CONTRACT/);
 assert.throws(()=>d.signDocument(alice,v1.id,v1.digest,'bob','test-only'),/account name/);
 assert.throws(()=>d.signDocument(alice,v1.id,'bad-hash','alice','test-only'),/digest/);
 const signed=d.signDocument(alice,v1.id,v1.digest,'alice','test-only');
 assert.equal(d.signDocument(alice,v1.id,v1.digest,'alice','test-only').id,signed.id);
 const v2=d.publish(finance2,'test-terms','Test terms','Second test version');
 assert.equal(v2.version,2);assert.notEqual(v1.digest,v2.digest);
 assert.throws(()=>d.signDocument(bob,v1.id,v1.digest,'bob','test-only'),/newer/);
 assert.equal(d.documentsFor(alice)[0].signed,false);
 assert.equal(d.signedFor(alice)[0].version,1);
 assert.deepEqual(d.signedFor(bob),[]);
 assert.throws(()=>run('UPDATE sandbox_documents SET title=? WHERE id=?','modified',v1.id),/immutable/);
 assert.throws(()=>run('DELETE FROM sandbox_signatures WHERE id=?',signed.id),/immutable/);
 delete process.env.WHITMORE_SANDBOX;
});

test('wallet availability, immutable synthetic references, exceptions, replay and payout outcomes',()=>{
 process.env.WHITMORE_SANDBOX='1';
 const c=customer('wallet-fixture-user'),other=customer('other-wallet-user');
 const asset='ETH:ethereum',id=randomUUID();
 assert.throws(()=>ledger.createWalletProfile(support,'mobile',asset),/permission/);
 assert.throws(()=>ledger.createWalletProfile(finance1,'real-wallet-address',asset),/fictional wallet family/);
 const p=ledger.createWalletProfile(finance1,'mobile',asset);
 assert.equal(p.enabled,0);
 assert.throws(()=>ledger.createWalletRequest(c,'deposit',p.id,'2',id),/disabled/);
 ledger.setWalletEnabled(finance1,p.id,true);
 assert.throws(()=>ledger.createWalletRequest(c,'deposit',p.id,'2',id),/fictional identity/);
 const kycCase=approveFictionalIdentity(c);
 assert.equal(ledger.walletProfiles(true).find(a=>a.id===p.id).asset,asset);
 const r=ledger.createWalletRequest(c,'deposit',p.id,'2',id);
 assert.match(r.reference,/^SIM-FIXTURE-/);
 assert.equal(ledger.createWalletRequest(c,'deposit',p.id,'2',id).reference,r.reference);
 assert.throws(()=>ledger.createWalletRequest(other,'deposit',p.id,'2',id),/Conflicting/);
 assert.throws(()=>ledger.reviewRequest(finance1,id,'approve',true),/confirmed/);
 assert.throws(()=>ledger.applyWalletScenario(finance1,id,'confirm',randomUUID()),/not available/);
 const e=randomUUID();
 ledger.applyWalletScenario(finance1,id,'observe',e);
 ledger.applyWalletScenario(finance1,id,'observe',e);
 assert.equal(ledger.walletScenarioHistory(id).length,1);
 assert.throws(()=>ledger.applyWalletScenario(finance1,id,'confirm',e),/Conflicting/);
 ledger.applyWalletScenario(finance1,id,'confirm',randomUUID());
 ledger.reviewRequest(finance1,id,'approve',true);
 assert.throws(()=>ledger.reviewRequest(finance1,id,'settle',true),/different reviewer/);
 ledger.reviewRequest(finance2,id,'settle',true);
 assert.equal(ledger.wallet(c).find(a=>a.bucket==='available').amount,'2');
 assert.equal(ledger.walletRequestDetails(other).length,0);
 assert.equal(ledger.applyWalletScenario(finance1,id,'reorg',randomUUID()).state,'post_settlement_exception');
 assert.equal(ledger.wallet(c).find(a=>a.bucket==='available').amount,'2'); // exception flagged, no silent balance change
 const wrong=randomUUID();
 ledger.createWalletRequest(c,'deposit',p.id,'1',wrong);
 ledger.applyWalletScenario(finance1,wrong,'wrong_network',randomUUID());
 assert.throws(()=>ledger.reviewRequest(finance1,wrong,'approve',true),/confirmed/);
 ledger.reviewRequest(finance1,wrong,'reject',true);
 const w=randomUUID();ledger.createWalletRequest(c,'withdrawal',p.id,'1',w);ledger.reviewRequest(finance1,w,'approve',true);
 assert.throws(()=>ledger.reviewRequest(finance2,w,'settle',true),/outcome/);
 assert.throws(()=>ledger.applyWalletScenario(finance1,w,'payout_ok',randomUUID()),/not available/);
 ledger.applyWalletScenario(finance2,w,'payout_ok',randomUUID());
 assert.throws(()=>ledger.reviewRequest(finance2,w,'reject',true),/cannot be rejected/);
 ledger.reviewRequest(finance2,w,'settle',true);
 assert.equal(ledger.wallet(c).find(a=>a.bucket==='available').amount,'1');
 const failed=randomUUID();
 ledger.createWalletRequest(c,'withdrawal',p.id,'0.5',failed);ledger.reviewRequest(finance1,failed,'approve',true);
 ledger.applyWalletScenario(finance2,failed,'payout_failed',randomUUID());ledger.reviewRequest(finance2,failed,'reject',true);
 assert.equal(ledger.wallet(c).find(a=>a.bucket==='available').amount,'1');
 kyc.requestRescreen(legal,kycCase);
 assert.throws(()=>ledger.createWalletRequest(c,'deposit',p.id,'3',randomUUID()),/fictional identity/);
 ledger.setWalletEnabled(finance1,p.id,false);
 assert.equal(ledger.walletProfiles(true).some(x=>x.id===p.id),false);
 assert.throws(()=>ledger.createWalletRequest(c,'deposit',p.id,'3',randomUUID()),/disabled/);
 assert.throws(()=>run("UPDATE sandbox_wallet_events SET scenario='confirm'"),/immutable/);
 delete process.env.WHITMORE_SANDBOX;
});

test('company rehearsal requires legal checks, two distinct test members and exact action approval',async()=>{
 process.env.WHITMORE_SANDBOX='1';
 const co=await import('../src/sandbox-company.js');
 const org=customer('fictional-org','company'),m1=customer('fixture-member-one'),m2=customer('fixture-member-two'),outsider=customer('outside-member');
 const p=ledger.createWalletProfile(finance1,'hardware','BTC:bitcoin');ledger.setWalletEnabled(finance1,p.id,true);
 assert.throws(()=>ledger.createWalletRequest(org,'deposit',p.id,'1',randomUUID()),/company case/);
 co.submitCompany(org,'equal_pair','potential_match');
 assert.throws(()=>co.reviewCompany(support,org,'approved',Object.keys(co.COMPANY_CHECKS)),/legal review/);
 assert.throws(()=>co.reviewCompany(legal,org,'approved',Object.keys(co.COMPANY_CHECKS)),/clear scenario/);
 co.reviewCompany(legal,org,'changes');co.submitCompany(org,'equal_pair','clear');
 assert.throws(()=>co.reviewCompany(legal,org,'approved',[]),/Every synthetic/);
 co.reviewCompany(legal,org,'approved',Object.keys(co.COMPANY_CHECKS));
 const code1=co.inviteMember(org),code2=co.inviteMember(org);
 assert.match(code1,/^SIM-JOIN-/);co.acceptInvite(m1,code1);
 assert.throws(()=>co.acceptInvite(outsider,code1),/unavailable/);
 assert.throws(()=>co.proposeCompanyRequest(org,'deposit',p.id,'1',randomUUID()),/Two independent/);
 co.acceptInvite(m2,code2);
 const id=randomUUID();co.proposeCompanyRequest(org,'deposit',p.id,'1',id);
 assert.throws(()=>co.vote(outsider,id,'approve'),/Active company member/);
 co.vote(m1,id,'approve');
 assert.equal(co.vote(m1,id,'approve').status,'pending');
 assert.throws(()=>co.executeCompany(org,id),/exactly approved/);
 co.vote(m2,id,'approve');
 assert.throws(()=>ledger.createWalletRequest(org,'deposit',p.id,'2',id),/exactly approved/);
 const fixture=co.executeCompany(org,id);
 assert.match(fixture.reference,/SIM-FIXTURE-/);
 assert.equal(co.executeCompany(org,id).reference,fixture.reference);
 assert.equal(co.companyOverview(org).actions[0].status,'executed');
 assert.ok(privacy.hasRetainedRecords(m1));
 // A revoked member's vote cannot authorize an unexecuted request.
 const pending=randomUUID();co.proposeCompanyRequest(org,'deposit',p.id,'1',pending);co.vote(m1,pending,'approve');co.vote(m2,pending,'approve');
 co.revokeMember(org,m2);
 assert.throws(()=>co.executeCompany(org,pending),/exactly approved/);
 co.reviewCompany(legal,org,'suspended');
 ledger.applyWalletScenario(finance1,id,'observe',randomUUID());
 ledger.applyWalletScenario(finance1,id,'confirm',randomUUID());
 assert.throws(()=>ledger.reviewRequest(finance1,id,'approve',true),/case must be current/);
 assert.throws(()=>ledger.openInvestment(org,'BTC:bitcoin','1',3,randomUUID()),/outside/);
 delete process.env.WHITMORE_SANDBOX;
});

test('test statements isolate customer records, reconciliation identifies exceptions and jobs are durable/idempotent',async()=>{
 process.env.WHITMORE_SANDBOX='1';
 const reports=await import('../src/sandbox-reports.js');
 const a=reports.statement(alice),b=reports.statement(bob);
 assert.match(a.notice,/FICTIONAL SANDBOX/);
 assert.ok(a.entries.length>0);assert.equal(b.entries.length,0);
 assert.ok(!JSON.stringify(a).includes('ciphertext'));
 const rec=reports.reconcile();
 assert.ok(rec.assets.every(x=>x.atomic_sum==='0'));
 assert.ok(rec.exceptions.some(x=>x.kind==='fixture_post_settlement_exception'));
 assert.ok(!rec.exceptions.some(x=>x.kind==='hold_mismatch'||x.kind==='unbalanced_journal'));
 const job=randomUUID();assert.throws(()=>reports.queueJob(support,'reconciliation',job),/permission/);
 reports.queueJob(finance1,'reconciliation',job);
 assert.equal(reports.queueJob(finance1,'reconciliation',job).status,'queued');
 assert.throws(()=>reports.queueJob(finance1,'maturity_scan',job),/Conflicting/);
 const result=reports.processJob(finance2,job);assert.equal(result.status,'completed');assert.equal(result.attempts,1);
 assert.equal(reports.processJob(finance2,job).attempts,1);
 assert.throws(()=>run("UPDATE sandbox_jobs SET result='other' WHERE id=?",job),/immutable/);
 delete process.env.WHITMORE_SANDBOX;
});
test('sandbox launcher accepts a production shell with independent data and identity settings',async()=>{
 const {execFileSync}=await import('node:child_process');
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'wdc-host-'));
 const host=path.join(tmp,'host.db');
 fs.writeFileSync(host,'untouched');
 const env={...process.env,HOME:tmp,NODE_ENV:'production',DB_FILE:host,DATA_DIR:tmp,WHITMORE_SANDBOX:'0',WHITMORE_KYC_ENABLED:'0'};
 const check=`
   import express from 'express';
   import assert from 'node:assert/strict';
   import {join} from 'node:path';
   let started=false;
   express.application.listen=function(port,host){
     assert.equal(host,'127.0.0.1');
     assert.equal(port,4317);
     started=true;
   };
   process.argv[2]='owner@example.test';
   await import('./scripts/start-sandbox.js');
   const {sandboxEnabled}=await import('./src/platform-ledger.js');
   const {verificationEnabled}=await import('./src/verification.js');
   const {one,db}=await import('./src/db.js');
   assert.ok(started&&sandboxEnabled()&&verificationEnabled());
   assert.equal(one('PRAGMA database_list').file,join(process.env.HOME,'.whitmore-sandbox','sandbox.db'));
   assert.equal(one('SELECT count(*) n FROM customers').n,0);
   db.close();
 `;
 try{
   execFileSync(process.execPath,['--input-type=module','-e',check],{env,timeout:15000,stdio:'pipe'});
   assert.equal(fs.readFileSync(host,'utf8'),'untouched');
   const file=path.join(tmp,'.whitmore-sandbox','sandbox.db');
   fs.unlinkSync(file);
   fs.symlinkSync(host,file);
   assert.throws(()=>execFileSync(process.execPath,['--input-type=module','-e',check],{env,timeout:15000,stdio:'pipe'}),/Unsafe sandbox file/);
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});

test('the live website isolates customer accounts from rehearsal settings',async()=>{
 const {execFileSync}=await import('node:child_process');
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'wdc-prod-block-'));
 try{
  const result=execFileSync(process.execPath,['--input-type=module','-e',"import {sandboxEnabled} from './src/platform-ledger.js';import {verificationEnabled} from './src/verification.js';console.log(JSON.stringify([sandboxEnabled(),verificationEnabled()]));"],{cwd:process.cwd(),env:{...process.env,NODE_ENV:'production',DATA_DIR:tmp,DB_FILE:path.join(tmp,'test.db'),APP_SECRET:'x'.repeat(40),WHITMORE_SANDBOX:'1',WHITMORE_KYC_ENABLED:'1',WHITMORE_KYC_KEY:'e'.repeat(64)},encoding:'utf8'});
  assert.deepEqual(JSON.parse(result),[false,false]);
 }finally{fs.rmSync(tmp,{recursive:true,force:true});}
});

test('new product web requests bind exact signed test terms and loan stress never liquidates',async()=>{
 process.env.WHITMORE_SANDBOX='1';
 const docs=await import('../src/sandbox-documents.js'),c=customer('terms-rehearsal'),asset='BTC:bitcoin',fund=randomUUID();
 approveFictionalIdentity(c);
 ledger.createRequest(c,'deposit',asset,'100',fund);ledger.reviewRequest(finance1,fund,'approve');ledger.reviewRequest(finance2,fund,'settle');
 const inv=docs.publish(finance1,'investment-terms','Fictional investment terms','Test investment agreement only.');
 const ldoc=docs.publish(finance1,'loan-terms','Fictional loan terms','Test loan agreement only.');
 assert.throws(()=>ledger.openInvestment(c,asset,'5',3,randomUUID(),null,true),/Sign the current/);
 const sig=docs.signDocument(c,inv.id,inv.digest,'terms-rehearsal','test-only');
 const id=randomUUID();ledger.openInvestment(c,asset,'5',3,id,sig.id,true);
 assert.equal(one("SELECT digest FROM sandbox_product_agreements WHERE product_id=?",id).digest,inv.digest);
 docs.publish(finance1,'investment-terms','Second fictional version','Updated test terms.');
 assert.throws(()=>ledger.openInvestment(c,asset,'5',3,randomUUID(),sig.id,true),/Sign the current/);
 assert.equal(ledger.openInvestment(c,asset,'5',3,id,sig.id,true).id,id); // existing request retry retains its exact version
 const lsig=docs.signDocument(c,ldoc.id,ldoc.digest,'terms-rehearsal','test-only');
 const lid=randomUUID();ledger.requestLoan(c,asset,'20','40',lid,lsig.id,true);
 ledger.reviewLoan(finance1,lid,'approve');ledger.reviewLoan(finance2,lid,'disburse');
 assert.ok(ledger.loanHealth(c).find(x=>x.id===lid).due_at);
 const before=ledger.wallet(c);
 const event=randomUUID();
 const h=ledger.recordLoanHealth(finance1,lid,'severe_shock',event);
 assert.equal(h.outcome,'manual_review');assert.equal(h.ltv_bps,'12500');
 assert.equal(ledger.recordLoanHealth(finance1,lid,'severe_shock',event).id,event);
 assert.throws(()=>ledger.recordLoanHealth(finance1,lid,'baseline',event),/Conflicting/);
 assert.equal(ledger.recordLoanHealth(finance2,lid,'missed_due_date',randomUUID()).outcome,'overdue_rehearsal');
 assert.deepEqual(ledger.wallet(c),before);
 assert.equal(ledger.loans(c)[0].status,'active');
 assert.throws(()=>run('DELETE FROM sandbox_loan_health WHERE id=?',event),/immutable/);
 delete process.env.WHITMORE_SANDBOX;
});

test('dry-run CRM uses synthetic leads only and suppresses queued previews on opt-out',async()=>{
 process.env.WHITMORE_SANDBOX='1';
 const crm=await import('../src/sandbox-crm.js'),staff=admin('crm-staff',['contacts']),id=randomUUID();
 assert.throws(()=>crm.newLead(finance1,'website',id),/permission/);
 const l=crm.newLead(staff,'website',id);assert.equal(l.consent,'unknown');
 assert.throws(()=>crm.queuePreview(staff,id,'welcome_preview',randomUUID()),/opt-in/);
 crm.setConsent(staff,id,'opted_in');
 const t=randomUUID();crm.queuePreview(staff,id,'welcome_preview',t);
 assert.equal(crm.queuePreview(staff,id,'welcome_preview',t).status,'queued');
 crm.setConsent(staff,id,'opted_out');assert.equal(crm.processPreview(staff,t).status,'suppressed');
 crm.setConsent(staff,id,'opted_in');crm.moveStage(staff,id,'engaged');
 const u=randomUUID();crm.queuePreview(staff,id,'followup_preview',u);
 assert.equal(crm.processPreview(staff,u).status,'previewed');
 assert.equal(crm.processPreview(staff,u).status,'previewed');
 assert.throws(()=>crm.moveStage(staff,id,'new'),/Invalid lead stage/);
 crm.moveStage(staff,id,'closed');
 assert.throws(()=>crm.queuePreview(staff,id,'welcome_preview',randomUUID()),/open stage/);
 assert.equal(crm.crmOverview(staff).leads[0].stage,'closed');
 assert.ok(!Object.keys(l).some(k=>['email','phone','name','address'].includes(k)));
 delete process.env.WHITMORE_SANDBOX;
});

test('post-settlement test reversal needs two reviewers, preserves journal and resolves only covered exception',async()=>{
 process.env.WHITMORE_SANDBOX='1';
 const c=customer('reversal-fixture'),p=ledger.createWalletProfile(finance1,'desktop','LTC:litecoin'),id=randomUUID();
 approveFictionalIdentity(c);ledger.setWalletEnabled(finance1,p.id,true);
 ledger.createWalletRequest(c,'deposit',p.id,'2',id);
 ledger.applyWalletScenario(finance1,id,'observe',randomUUID());ledger.applyWalletScenario(finance1,id,'confirm',randomUUID());
 ledger.reviewRequest(finance1,id,'approve',true);ledger.reviewRequest(finance2,id,'settle',true);
 ledger.applyWalletScenario(finance1,id,'reorg',randomUUID());
 const old=one("SELECT id FROM sandbox_journal WHERE idempotency=?",id+':settle');
 ledger.proposeWalletReversal(finance1,id);
 assert.throws(()=>ledger.completeWalletReversal(finance1,id),/distinct reviewer/);
 const x=ledger.completeWalletReversal(finance2,id);
 assert.equal(x.status,'completed');assert.equal(ledger.completeWalletReversal(finance2,id).journal_id,x.journal_id);
 assert.equal(ledger.wallet(c).find(a=>a.bucket==='available').amount,'0');
 assert.equal(one('SELECT posted FROM sandbox_journal WHERE id=?',old.id).posted,1);
 const reports=await import('../src/sandbox-reports.js');assert.ok(!reports.reconcile().exceptions.some(e=>e.reference===id));
 delete process.env.WHITMORE_SANDBOX;
});
