/** Internal identity review. No third-party API, no automated approval or biometric matching. */
import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto';
import { db, one, all, run, now } from './db.js';
import { PROD } from './env.js';

export const CONSENT_VERSION = 'identity-evidence-v1';
export const MAX_UPLOAD = 5 * 1024 * 1024;
export const KINDS = Object.freeze({id_front:'Fictional identity sample — front or passport photo page',id_back:'Fictional identity sample — back',selfie:'Fictional selfie example',address:'Fictional proof of address'});
export const CHECKS = Object.freeze({
  document:'Identity document reviewed for legibility, expiry and apparent authenticity',
  identity:'Fictional identity fields and photo reviewed against the test case',
  address:'Fictional proof of address and residence checked',
  screening:'Simulated screening scenario reviewed (no actual sanctions result)',
  eligibility:'Jurisdiction, eligibility and risk assessed by legal team',
});
const fail = (message,status=400) => { const e = new Error(message); e.status=status; throw e; };
const validKey = () => /^[0-9a-f]{64}$/i.test(process.env.WHITMORE_KYC_KEY || '');
export const verificationEnabled = () => process.env.WHITMORE_KYC_ENABLED==='1' && validKey() && !PROD && process.env.WHITMORE_SANDBOX==='1';
const enabled = () => { if (!verificationEnabled()) fail('Identity verification is not open',503); };
const key = () => Buffer.from(process.env.WHITMORE_KYC_KEY,'hex');
function atomic(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r=fn(); db.exec('COMMIT'); return r; }
  catch(e) { db.exec('ROLLBACK'); throw e; }
}
function customerReady(id) {
  enabled();
  const c=one('SELECT verified,totp,disabled,kind FROM customers WHERE id=?',id);
  if (!c?.verified || !c.totp || c.disabled) fail('Confirm your email and enable two-step login first',403);
  if (c.kind!=='person') fail('Company verification needs a separate legal review workflow',403);
}
export function legalReviewer(id) {
  const a=one('SELECT id,perms,totp,disabled FROM admins WHERE id=?',id);
  return !!(a?.totp && !a.disabled && JSON.parse(a.perms).includes('kyc_review'));
}
function assertLegal(id) { enabled(); if(!legalReviewer(id)) fail('Designated legal reviewer with two-step login required',403); }
export function currentCase(customer) {
  return one('SELECT * FROM kyc_cases WHERE customer_id=? ORDER BY created DESC,rowid DESC LIMIT 1',customer);
}
function owned(customer,id) {
  const c=one('SELECT * FROM kyc_cases WHERE id=? AND customer_id=?',id,customer);
  if (!c) fail('Verification case not found',404);
  return c;
}
const editable = c => ['draft','changes'].includes(c.status);
export function startCase(customer,documentType,consent) {
  customerReady(customer);
  if (consent!==CONSENT_VERSION || !['passport','national_id','driver_license'].includes(documentType)) fail('Select an identity document and acknowledge the evidence handling notice');
  return atomic(() => {
    const old=currentCase(customer);
    if (old && old.status!=='rejected') return old;
    if (one('SELECT count(*) n FROM kyc_cases WHERE customer_id=?',customer).n>=3) fail('Contact legal support before starting another case');
    const id=randomUUID(), t=now();
    run("INSERT INTO kyc_cases VALUES(?,?,'draft',?,?,?,?,?)",id,customer,consent,t,documentType,t,t);
    return owned(customer,id);
  });
}
function actualMime(buf) {
  if(buf.length>=12 && buf[0]===255 && buf[1]===216 && buf[2]===255 && buf.at(-2)===255 && buf.at(-1)===217) return 'image/jpeg';
  if(buf.length>=24 && buf.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) && buf.subarray(12,16).toString()==='IHDR') return 'image/png';
  return null;
}
function metadata(e) { return JSON.stringify([e.id,e.case_id,e.kind,e.mime,e.bytes,e.revision]); }
function encrypt(buf,e) {
  const iv=randomBytes(12), cipher=createCipheriv('aes-256-gcm',key(),iv);
  cipher.setAAD(Buffer.from(metadata(e)));
  const body=Buffer.concat([cipher.update(buf),cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),body]);
}
function decrypt(e) {
  const blob=Buffer.from(e.ciphertext), d=createDecipheriv('aes-256-gcm',key(),blob.subarray(0,12));
  d.setAAD(Buffer.from(metadata(e)));d.setAuthTag(blob.subarray(12,28));
  return Buffer.concat([d.update(blob.subarray(28)),d.final()]);
}
export function uploaded(id) {
  return all('SELECT id,kind,mime,bytes,created,revision FROM kyc_evidence WHERE case_id=? ORDER BY kind,revision DESC',id);
}
const latest = id => uploaded(id).filter((e,i,a)=>i===0||a[i-1].kind!==e.kind);
export function storeEvidence(customer,id,kind,buf) {
  customerReady(customer);
  if(!Object.hasOwn(KINDS,kind) || !Buffer.isBuffer(buf) || buf.length>MAX_UPLOAD || buf.length===0) fail('Choose a JPEG or PNG image up to 5 MB');
  const mime=actualMime(buf);
  if(!mime) fail('Choose a JPEG or PNG image; other file types are not accepted');
  return atomic(()=>{
    const c=owned(customer,id);
    if(!editable(c)) fail('This case is not open for edits',409);
    if(kind==='id_back'&&c.document_type==='passport') fail('A passport does not need a back image');
    const revision=1+(one('SELECT max(revision) n FROM kyc_evidence WHERE case_id=? AND kind=?',id,kind).n||0);
    if(revision>4) fail('Contact legal support before sending further revisions');
    const e={id:randomUUID(),case_id:id,kind,mime,bytes:buf.length,revision};
    const total=one('SELECT coalesce(sum(bytes),0) n FROM kyc_evidence WHERE case_id IN (SELECT id FROM kyc_cases WHERE customer_id=?)',customer).n;
    if(total+buf.length>40*1024*1024) fail('Evidence storage limit reached; contact legal support');
    run('INSERT INTO kyc_evidence VALUES(?,?,?,?,?,?,?,?)',e.id,id,kind,mime,e.bytes,encrypt(buf,e),now(),revision);
    run('UPDATE kyc_cases SET updated=? WHERE id=?',now(),id);
    return {id:e.id,kind,revision};
  });
}
export function submitCase(customer,id) {
  customerReady(customer);
  return atomic(()=>{
    const c=owned(customer,id);
    if(c.status==='submitted') return c;
    if(!editable(c)) fail('This case is not open for submission',409);
    const required=['id_front','selfie','address',...(c.document_type==='passport'?[]:['id_back'])];
    if(required.some(k=>!latest(id).some(e=>e.kind===k))) fail('Upload every required image first');
    if(c.status==='changes'){
      const last=one('SELECT evidence_ids FROM kyc_reviews WHERE case_id=? ORDER BY rowid DESC LIMIT 1',id);
      if(last && JSON.stringify(latest(id).map(e=>e.id))===last.evidence_ids) fail('Upload the requested replacement evidence before resubmitting');
    }
    run("UPDATE kyc_cases SET status='submitted',updated=? WHERE id=?",now(),id);
    return owned(customer,id);
  });
}
export function decideCase(admin,id,decision,checks,message) {
  assertLegal(admin);
  if(!['approved','changes','rejected'].includes(decision)) fail('Select a valid decision');
  if(typeof message!=='string'||message.trim().length>1000||(!message.trim()&&decision!=='approved')) fail('Provide a brief customer-facing explanation (up to 1,000 characters)');
  const checked=[...new Set(Array.isArray(checks)?checks:[])].filter(x=>Object.hasOwn(CHECKS,x)).sort();
  if(decision==='approved'&&checked.length!==Object.keys(CHECKS).length) fail('Every review check must be completed before approval');
  return atomic(()=>{
    const c=one('SELECT * FROM kyc_cases WHERE id=?',id);
    if(!c || c.status!=='submitted') fail('Only a submitted case can be reviewed',409);
    const files=latest(id).map(e=>e.id);
    run('INSERT INTO kyc_reviews VALUES(?,?,?,?,?,?,?,?)',randomUUID(),id,admin,decision,JSON.stringify(checked),JSON.stringify(files),message.trim(),now());
    run('UPDATE kyc_cases SET status=?,updated=? WHERE id=?',decision,now(),id);
    return one('SELECT * FROM kyc_cases WHERE id=?',id);
  });
}
/** A legal test reviewer can reopen an approved fictional case. No automatic decision. */
export function requestRescreen(admin,id){
  assertLegal(admin);
  return atomic(()=>{
    const c=one('SELECT * FROM kyc_cases WHERE id=?',id);
    if(!c||c.status!=='approved')fail('Only an approved test case can be reopened',409);
    run('INSERT INTO kyc_reviews VALUES(?,?,?,?,?,?,?,?)',randomUUID(),id,admin,'changes',JSON.stringify([]),JSON.stringify(latest(id).map(e=>e.id)),'Fictional rescreen required. Replace a test evidence image and submit for legal review.',now());
    run("UPDATE kyc_cases SET status='changes',updated=? WHERE id=?",now(),id);
    return one('SELECT * FROM kyc_cases WHERE id=?',id);
  });
}
export function customerEvidence(customer,id) {
  customerReady(customer);
  const e=one('SELECT e.* FROM kyc_evidence e JOIN kyc_cases c ON c.id=e.case_id WHERE e.id=? AND c.customer_id=?',id,customer);
  if(!e) fail('Evidence not found',404);
  return {mime:e.mime,kind:e.kind,body:decrypt(e)};
}
export function legalEvidence(admin,id) {
  assertLegal(admin);
  const e=one('SELECT e.* FROM kyc_evidence e JOIN kyc_cases c ON c.id=e.case_id WHERE e.id=? AND c.status<>\'draft\'',id);
  if(!e) fail('Evidence not found',404);
  return {mime:e.mime,kind:e.kind,body:decrypt(e)};
}
export const customerDecisions = id => all('SELECT decision,customer_message,created FROM kyc_reviews WHERE case_id=? ORDER BY rowid DESC',id);
export function queue(admin) {
  assertLegal(admin);
  return all("SELECT k.*,c.name,c.email,c.country FROM kyc_cases k JOIN customers c ON c.id=k.customer_id WHERE k.status<>'draft' ORDER BY (k.status='submitted') DESC,k.updated DESC LIMIT 200");
}
export function reviewDetails(admin,id) {
  assertLegal(admin);
  const c=one("SELECT k.*,c.name,c.email,c.country FROM kyc_cases k JOIN customers c ON c.id=k.customer_id WHERE k.id=? AND k.status<>'draft'",id);
  if(!c) fail('Case not found',404);
  return {c,files:uploaded(id),reviews:all('SELECT * FROM kyc_reviews WHERE case_id=? ORDER BY rowid DESC',id)};
}
export function verificationExport(customer) {
  return all('SELECT * FROM kyc_cases WHERE customer_id=? ORDER BY rowid',customer).map(c=>({...c,evidence:uploaded(c.id),decisions:customerDecisions(c.id)}));
}
