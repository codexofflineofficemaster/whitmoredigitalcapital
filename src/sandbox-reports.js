/** Internal test-ledger views. No live funds, tax forms, reserve claim, or external payment data. */
import {randomUUID} from 'node:crypto';
import {db,all,one,run,now} from './db.js';
import {sandboxEnabled,ASSETS,wallet,positions,loans,fromAtomic,walletRequestDetails,loanHealth} from './platform-ledger.js';
const fail=(message,status=400)=>{const e=new Error(message);e.status=status;throw e;};
const enabled=()=>{if(!sandboxEnabled())fail('Sandbox is disabled',404);};
const staff=id=>{const a=one('SELECT role,perms,disabled FROM admins WHERE id=?',id);if(!a||a.disabled||(a.role!=='super'&&!JSON.parse(a.perms).includes('sandbox_money')))fail('Sandbox finance permission required',403);};
const n=s=>{if(typeof s!=='string'||!/^[-]?(0|[1-9][0-9]{0,59})$/.test(s)||s==='-0')throw Error('Invalid atomic balance');return BigInt(s);};
const add=(m,k,v)=>m.set(k,(m.get(k)||0n)+v);
const key=(owner,asset)=>owner+'|'+asset;
const validId=id=>typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
function atomic(fn){db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}
function statementInside(customer){
 enabled();
 const c=one('SELECT id,disabled FROM customers WHERE id=?',customer);
 if(!c||c.disabled)fail('Customer account unavailable',403);
 const lines=all(`SELECT j.id AS journal_id,j.kind,j.reference,j.created,a.asset,a.bucket,e.delta
 FROM sandbox_entries e JOIN sandbox_journal j ON j.id=e.journal_id JOIN sandbox_accounts a ON a.id=e.account_id
 WHERE j.posted=1 AND a.owner_id=? ORDER BY j.created,j.id,a.asset,a.bucket`,customer);
 return {notice:'FICTIONAL SANDBOX STATEMENT — NOT A TAX RECORD OR PROOF OF FUNDS',generated:now(),
  balances:wallet(customer),entries:lines.map(e=>({...e,amount:fromAtomic(e.asset,e.delta)})),
  requests:walletRequestDetails(customer).map(({first_reviewer,second_reviewer,customer_id,...r})=>r),
  investments:positions(customer).map(({first_reviewer,second_reviewer,customer_id,...p})=>p),
  loans:loans(customer).map(({first_reviewer,second_reviewer,customer_id,...l})=>l), loan_health:loanHealth(customer).map(({customer_id,...l})=>l), product_agreements:all(`SELECT a.product_kind,a.product_id,d.title,d.version,a.digest,a.created FROM sandbox_product_agreements a JOIN sandbox_signatures s ON s.id=a.signature_id JOIN sandbox_documents d ON d.id=a.document_id WHERE s.customer_id=? ORDER BY a.created`,customer)};
}
export function statement(customer){enabled();return atomic(()=>statementInside(customer));}
/** Reconcile each posted journal per asset and all outstanding holds per owner/asset.
 * This checks only internal data, never reserves, wallets, bank accounts or public chains. */
function reconcileInside(){
 enabled();
 const exceptions=[],byJournal=new Map(),byAccount=new Map(),assetSums=new Map(),held=new Map(),expected=new Map();
 for(const row of all(`SELECT j.id AS jid,j.posted,a.id AS aid,a.asset,a.owner_id,a.bucket,e.delta
  FROM sandbox_journal j LEFT JOIN sandbox_entries e ON e.journal_id=j.id LEFT JOIN sandbox_accounts a ON a.id=e.account_id`)){
  if(row.posted!==1){exceptions.push({kind:'unposted_journal',reference:row.jid});continue;}
  if(!row.aid||!Object.hasOwn(ASSETS,row.asset)){exceptions.push({kind:'invalid_journal_account',reference:row.jid});continue;}
  let v;try{v=n(row.delta);}catch{exceptions.push({kind:'invalid_amount',reference:row.jid});continue;}
  add(byJournal,row.jid+'|'+row.asset,v);add(byAccount,row.aid,v);add(assetSums,row.asset,v);
 }
 for(const [k,sum] of byJournal)if(sum!==0n)exceptions.push({kind:'unbalanced_journal',reference:k,atomic_difference:sum.toString()});
 for(const row of all('SELECT * FROM sandbox_accounts')){
  const value=byAccount.get(row.id)||0n;
  if(row.owner_id!==null&&value<0n)exceptions.push({kind:'negative_customer_balance',reference:row.id});
  if(row.bucket==='held')add(held,key(row.owner_id,row.asset),value);
 }
 for(const r of all("SELECT * FROM sandbox_requests WHERE kind='withdrawal' AND status IN ('held','approved')"))add(expected,key(r.customer_id,r.asset),n(r.atomic_amount));
 for(const p of all("SELECT * FROM sandbox_positions WHERE status IN ('active','result_proposed')"))add(expected,key(p.customer_id,p.asset),n(p.principal));
 for(const l of all("SELECT * FROM sandbox_loans WHERE status IN ('requested','approved','active')"))add(expected,key(l.customer_id,l.asset),n(l.collateral));
 for(const k of new Set([...held.keys(),...expected.keys()])){
  const actual=held.get(k)||0n,wanted=expected.get(k)||0n;
  if(actual!==wanted)exceptions.push({kind:'hold_mismatch',reference:k,actual:actual.toString(),expected:wanted.toString()});
 }
 for(const r of all("SELECT id FROM sandbox_requests WHERE status='settled'")){
  const j=one('SELECT posted FROM sandbox_journal WHERE idempotency=?',r.id+':settle');
  if(j?.posted!==1)exceptions.push({kind:'settlement_missing_journal',reference:r.id});
 }
 for(const i of all("SELECT i.request_id,i.state FROM sandbox_wallet_intents i LEFT JOIN sandbox_wallet_reversals v ON v.request_id=i.request_id WHERE i.state IN ('exception','expired','payout_failed','post_settlement_exception') AND (v.status IS NULL OR v.status<>'completed')"))exceptions.push({kind:'fixture_'+i.state,reference:i.request_id});
 for(const d of all("SELECT id,credit,credited_atomic,journal_id,alert,status FROM money_deposits")){
  if(d.credit==='review'||d.alert||(d.status==='unverified'&&d.credit!=='closed'))exceptions.push({kind:d.alert?'deposit_alert':d.status==='unverified'?'deposit_unverified':'deposit_review',reference:d.id});
  if(d.credit==='credited'){
   const line=one("SELECT e.delta FROM sandbox_entries e JOIN sandbox_journal j ON j.id=e.journal_id JOIN sandbox_accounts a ON a.id=e.account_id WHERE j.id=? AND j.posted=1 AND j.reference=? AND a.bucket='available'",d.journal_id,d.id);
   if(line?.delta!==d.credited_atomic)exceptions.push({kind:'deposit_credit_mismatch',reference:d.id});
  }
 }
 return {notice:'SANDBOX INTERNAL RECONCILIATION ONLY — NOT A CUSTODY OR RESERVE AUDIT',generated:now(),assets:[...assetSums].map(([asset,total])=>({asset,atomic_sum:total.toString()})),exceptions,ok:exceptions.length===0};
}
export function reconcile(){enabled();return atomic(reconcileInside);}
export const JOB_KINDS=Object.freeze({reconciliation:'Internal ledger reconciliation',maturity_scan:'Mature test positions scan',exception_scan:'Wallet fixture exception scan'});
const job=id=>one('SELECT * FROM sandbox_jobs WHERE id=?',id);
const event=(id,action)=>run('INSERT INTO sandbox_job_events VALUES(?,?,?,?)',randomUUID(),id,action,now());
export function queueJob(admin,kind,id){
 enabled();staff(admin);
 if(!Object.hasOwn(JOB_KINDS,kind)||!validId(id))fail('Invalid rehearsal job');
 return atomic(()=>{
  const old=job(id);
  if(old){if(old.kind!==kind||old.actor!==admin)fail('Conflicting job ID');return old;}
  run("INSERT INTO sandbox_jobs(id,kind,status,actor,created,updated) VALUES(?,?,'queued',?,?,?)",id,kind,admin,now(),now());
  event(id,'queued');return job(id);
 });
}
function compute(kind){
 if(kind==='reconciliation')return reconcileInside();
 if(kind==='maturity_scan')return {notice:'SIMULATED MATURITY AND DUE DATE SCAN — NO AUTOMATED SETTLEMENT',generated:now(),positions:all("SELECT id,maturity,status FROM sandbox_positions WHERE status IN ('active','result_proposed') AND maturity<=? ORDER BY maturity",now()), loans:all("SELECT l.id,t.due_at,l.status FROM sandbox_loans l JOIN sandbox_loan_terms t ON t.loan_id=l.id WHERE l.status='active' AND t.due_at<=? ORDER BY t.due_at",now())};
 if(kind==='exception_scan')return {notice:'SIMULATED EXCEPTIONS — NO AUTOMATED TRANSFERS',generated:now(),requests:all("SELECT i.request_id,i.state,i.updated FROM sandbox_wallet_intents i LEFT JOIN sandbox_wallet_reversals v ON v.request_id=i.request_id WHERE i.state IN ('exception','expired','payout_failed','post_settlement_exception') AND (v.status IS NULL OR v.status<>'completed') ORDER BY i.updated")};
 throw Error('Unknown job');
}
export function processJob(admin,id){
 enabled();staff(admin);
 // Local, read-only computations and the result commit share a transaction; a crash leaves it queued.
 return atomic(()=>{
  const j=job(id);if(!j)fail('Unknown rehearsal job');
  if(j.status==='completed')return j;
  if(j.attempts>=3)fail('Retry limit reached',409);
  let output,error=null;
  try{output=JSON.stringify(compute(j.kind));}catch{error='Local report computation failed';}
  run('UPDATE sandbox_jobs SET status=?,attempts=attempts+1,result=?,error=?,updated=? WHERE id=?',error?'failed':'completed',output??null,error,now(),id);
  event(id,error?'failed':'completed');
  return job(id);
 });
}
export function listJobs(admin){
 enabled();staff(admin);
 return all('SELECT * FROM sandbox_jobs ORDER BY created DESC LIMIT 100');
}
