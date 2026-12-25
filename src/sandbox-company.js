/** Fictional company onboarding and dual-member test wallet authorization.
 * No actual beneficial-owner names, ID documents, screening service or external email. */
import { randomUUID, randomBytes,createHash } from 'node:crypto';
import {db,one,all,run,now} from './db.js';
import {sandboxEnabled, toAtomic, fromAtomic, createWalletRequest} from './platform-ledger.js';
import {legalReviewer} from './verification.js';
const fail=(message,status=400)=>{const e=new Error(message);e.status=status;throw e;};
const enabled=()=>{if(!sandboxEnabled())fail('Sandbox is disabled',404);};
const atomic=fn=>{db.exec('BEGIN IMMEDIATE');try{const x=fn();db.exec('COMMIT');return x;}catch(e){db.exec('ROLLBACK');throw e;}};
const hash=s=>createHash('sha256').update(s).digest('hex');
const validId=id=>typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
function customer(id,kind){
 const c=one('SELECT id,kind,verified,totp,disabled FROM customers WHERE id=?',id);
 if(!c||c.disabled||!c.verified||!c.totp||(kind&&c.kind!==kind))fail('Verified test account with two-step login required',403);
 return c;
}
function legal(id){enabled();if(!legalReviewer(id))fail('Explicit legal review permission required',403);}
export const PATTERNS=Object.freeze({single:'One fictional owner (100%)',equal_pair:'Two fictional owners (50% / 50%)',majority_minor:'Two fictional owners (75% / 25%)'});
export const SCREENING_SCENARIOS=Object.freeze({clear:'Fictional clear screening',potential_match:'Fictional potential screening match',ineligible:'Fictional eligibility failure'});
export const COMPANY_CHECKS=Object.freeze({registration:'Reviewed fictional registration evidence',ownership:'Reviewed fictional ownership pattern',representative:'Reviewed fictional representative authority',screening:'Reviewed synthetic screening result',eligibility:'Reviewed synthetic jurisdiction eligibility'});
const companyCase=id=>one('SELECT * FROM sandbox_company_cases WHERE company_id=?',id);
const current=id=>{const c=companyCase(id);return !!c&&c.status==='approved'&&c.valid_until>now();};
const action=id=>one('SELECT * FROM sandbox_company_actions WHERE id=?',id);
export function submitCompany(id,pattern,scenario){
 enabled();customer(id,'company');
 if(!Object.hasOwn(PATTERNS,pattern)||!Object.hasOwn(SCREENING_SCENARIOS,scenario))fail('Select fictional test scenarios');
 return atomic(()=>{
  const old=companyCase(id);
  if(old&&!['changes','rejected','suspended'].includes(old.status)&&!(old.status==='approved'&&old.valid_until<=now()))fail('Company already has a current or pending rehearsal case');
  if(old)run("UPDATE sandbox_company_actions SET status='rejected',updated=? WHERE company_id=? AND status IN ('pending','approved')",now(),id);
  if(old)run("UPDATE sandbox_company_cases SET pattern=?,scenario=?,status='submitted',valid_until=NULL,updated=? WHERE company_id=?",pattern,scenario,now(),id);
  else run("INSERT INTO sandbox_company_cases VALUES(?,?,?,'submitted',?,?,NULL)",id,pattern,scenario,now(),now());
  return companyCase(id);
 });
}
export function reviewCompany(admin,id,decision,checks=[]){
 legal(admin);
 if(!['approved','changes','rejected','suspended'].includes(decision))fail('Unknown company decision');
 const checked=[...new Set(Array.isArray(checks)?checks:[])].filter(k=>Object.hasOwn(COMPANY_CHECKS,k)).sort();
 return atomic(()=>{
  const c=companyCase(id);if(!c)fail('Unknown test company',404);
  if(decision==='suspended'){if(c.status!=='approved')fail('Only approved test cases may be suspended');}
  else if(c.status!=='submitted')fail('Only submitted cases may be reviewed');
  if(decision==='approved'&&(c.scenario!=='clear'||checked.length!==Object.keys(COMPANY_CHECKS).length))fail('Every synthetic review check and a clear scenario are required');
  run('INSERT INTO sandbox_company_reviews VALUES(?,?,?,?,?,?)',randomUUID(),id,admin,decision,JSON.stringify(checked),now());
  run('UPDATE sandbox_company_cases SET status=?,valid_until=?,updated=? WHERE company_id=?',decision,decision==='approved'?new Date(Date.now()+30*86400000).toISOString():null,now(),id);
  // Approval never carries over across suspended, changed or expired cases.
  if(decision!=='approved')run("UPDATE sandbox_company_actions SET status='rejected',updated=? WHERE company_id=? AND status IN ('pending','approved')",now(),id);
  return companyCase(id);
 });
}
export function inviteMember(company){
 enabled();customer(company,'company');
 return atomic(()=>{
  if(!current(company))fail('Current approved fictional company case required');
  if(one("SELECT count(*) AS n FROM sandbox_company_members WHERE company_id=? AND status='active'",company).n>=4)fail('Maximum four active test members');
  const code='SIM-JOIN-'+randomBytes(18).toString('hex');
  run('INSERT INTO sandbox_company_invites VALUES(?,?,?,?,NULL)',hash(code),company,new Date(Date.now()+10*60000).toISOString(),now());
  return code;
 });
}
export function acceptInvite(member,code){
 enabled();customer(member,'person');
 if(typeof code!=='string'||!/^SIM-JOIN-[0-9a-f]{36}$/.test(code))fail('Invalid fictional invitation');
 return atomic(()=>{
  const i=one('SELECT * FROM sandbox_company_invites WHERE code_hash=?',hash(code));
  if(!i||i.used_by!==null||i.expires<=now()||!current(i.company_id))fail('Invitation is unavailable',409);
  const company=i.company_id;
  if(one("SELECT count(*) AS n FROM sandbox_company_members WHERE company_id=? AND status='active'",company).n>=4)fail('Maximum four active test members');
  if(one('SELECT 1 FROM sandbox_company_members WHERE company_id=? AND member_id=?',company,member))fail('This member is already registered; create a new fictional account');
  run("INSERT INTO sandbox_company_members VALUES(?,?,'active',?)",company,member,now());
  run('UPDATE sandbox_company_invites SET used_by=? WHERE code_hash=?',member,i.code_hash);
  return company;
 });
}
export function revokeMember(company,member){
 enabled();customer(company,'company');
 return atomic(()=>{
  const updated=run("UPDATE sandbox_company_members SET status='revoked' WHERE company_id=? AND member_id=? AND status='active'",company,member);
  if(!updated.changes)fail('Member not active');
  // A vote by a removed member cannot authorize a pending or approved test action.
  run("UPDATE sandbox_company_actions SET status='rejected',updated=? WHERE company_id=? AND status IN ('pending','approved')",now(),company);
 });
}
export function proposeCompanyRequest(company,kind,profileId,amount,id){
 enabled();customer(company,'company');
 if(!validId(id)||!validId(profileId)||!['deposit','withdrawal'].includes(kind))fail('Invalid company test request');
 return atomic(()=>{
  if(!current(company))fail('Current approved company case required');
  const p=one('SELECT id,asset,enabled FROM sandbox_wallet_profiles WHERE id=?',profileId);
  if(!p?.enabled)fail('Enabled test wallet fixture required');
  const atomicAmount=toAtomic(p.asset,amount),old=action(id);
  if(old){if(old.company_id!==company||old.kind!==kind||old.profile_id!==profileId||old.atomic_amount!==atomicAmount)fail('Conflicting company request');return old;}
  if(one("SELECT count(*) n FROM sandbox_company_members m JOIN customers c ON c.id=m.member_id WHERE m.company_id=? AND m.status='active' AND c.disabled=0 AND c.verified=1 AND c.totp IS NOT NULL",company).n<2)fail('Two independent active test members are required');
  run("INSERT INTO sandbox_company_actions VALUES(?,?,?,?,?,'pending',?,?,?)",id,company,kind,profileId,atomicAmount,new Date(Date.now()+15*60000).toISOString(),now(),now());
  return action(id);
 });
}
export function vote(member,id,decision){
 enabled();customer(member,'person');
 if(!['approve','reject'].includes(decision))fail('Invalid member vote');
 return atomic(()=>{
  const a=action(id);
  if(!a||!current(a.company_id)||a.expires<=now())fail('Company request unavailable',404);
  if(!one("SELECT 1 FROM sandbox_company_members WHERE company_id=? AND member_id=? AND status='active'",a.company_id,member))fail('Active company member required',403);
  const old=one('SELECT decision FROM sandbox_company_votes WHERE action_id=? AND member_id=?',id,member);
  if(old){if(old.decision!==decision)fail('Vote cannot be changed');return a;}
  if(a.status!=='pending')fail('Request is not open for votes');
  run('INSERT INTO sandbox_company_votes VALUES(?,?,?,?)',id,member,decision,now());
  const approved=one("SELECT count(*) n FROM sandbox_company_votes v JOIN sandbox_company_members m ON m.company_id=? AND m.member_id=v.member_id JOIN customers c ON c.id=m.member_id WHERE v.action_id=? AND v.decision='approve' AND m.status='active' AND c.disabled=0 AND c.verified=1 AND c.totp IS NOT NULL",a.company_id,id).n;
  if(decision==='reject'||approved>=2)run('UPDATE sandbox_company_actions SET status=?,updated=? WHERE id=?',decision==='reject'?'rejected':'approved',now(),id);
  return action(id);
 });
}
export function executeCompany(company,id){
 enabled();customer(company,'company');
 const a=action(id);
 if(!a||a.company_id!==company)fail('Company request unavailable',404);
 const p=one('SELECT asset FROM sandbox_wallet_profiles WHERE id=?',a.profile_id);
 return createWalletRequest(company,a.kind,a.profile_id,fromAtomic(p.asset,a.atomic_amount),id);
}
export function companyOverview(company){
 enabled();customer(company,'company');
 return {case:companyCase(company),members:all('SELECT member_id,status,created FROM sandbox_company_members WHERE company_id=? ORDER BY created',company),
  actions:all('SELECT a.*,p.asset,p.family FROM sandbox_company_actions a JOIN sandbox_wallet_profiles p ON p.id=a.profile_id WHERE a.company_id=? ORDER BY a.created DESC',company),
  reviews:all('SELECT decision,created FROM sandbox_company_reviews WHERE company_id=? ORDER BY rowid DESC',company)};
}
export function memberActions(member){
 enabled();customer(member,'person');
 return all("SELECT a.*,p.asset,p.family,(SELECT decision FROM sandbox_company_votes WHERE action_id=a.id AND member_id=?) AS my_vote FROM sandbox_company_actions a JOIN sandbox_company_members m ON m.company_id=a.company_id JOIN sandbox_wallet_profiles p ON p.id=a.profile_id WHERE m.member_id=? AND m.status='active' AND a.expires>? ORDER BY a.created DESC",member,member,now());
}
export function legalQueue(admin){
 legal(admin);return all('SELECT * FROM sandbox_company_cases ORDER BY updated DESC LIMIT 200');
}
