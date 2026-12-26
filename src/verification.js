/**
 * Identity checks for people and companies. Staff look at the documents and decide. Nothing is approved automatically,
 * and no document or name is sent to another company. Details and documents are stored encrypted.
 */
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, randomUUID } from 'node:crypto';
import { db, one, all, run, now } from './db.js';
import { APP_SECRET, SITE_URL } from './env.js';
import { queue as email } from './mail.js';
import { OWNERS, checkDetails } from './verification-form.js';
import { screenCustomer, screeningPassed } from './compliance.js';

export const CONSENT_VERSION = 'identity-2026-12';
export const MAX_UPLOAD = 10 * 1024 * 1024;
const PHOTO = ['image/jpeg', 'image/png'], PAPER = [...PHOTO, 'application/pdf'];
export const KINDS = Object.freeze({
  id_front: 'Identity document, front or photo page', id_back: 'Identity document, back', selfie: 'Photo of you holding your code', address: 'Proof of address',
  funds: 'Where the money comes from', certificate: 'Certificate of incorporation', constitution: 'Constitution or articles', company_address: "Proof of the company's address",
  ownership: 'List of directors and owners', authority: 'Board resolution or letter of authority',
  ...Object.fromEntries(Array.from({ length: OWNERS }, (_, i) => [`owner_${i + 1}`, `Identity document of owner ${i + 1}`])),
});
export const accepts = (kind) => (['id_front', 'id_back', 'selfie'].includes(kind) ? PHOTO : PAPER);
export const CHECKS = Object.freeze({
  document: 'The identity document is readable, in date and looks genuine',
  identity: 'The photo shows the same person, holding the code for this case',
  address: 'The proof of address is from the last three months and matches',
  screening: 'Sanctions matches and any public role have been looked at',
  eligibility: 'The country, the source of funds and the risk rating make sense',
});
/** Asked as well when the account belongs to a company. */
export const COMPANY_CHECKS = Object.freeze({
  company: 'The company exists in the public register, and the details match',
  owners: 'Everyone who owns or controls 25% or more is identified',
  authority: 'This person is allowed to act for the company',
});
export const RISKS = Object.freeze({ low: 'Low, check again in 2 years', medium: 'Medium, check again in 1 year', high: 'High, check again in 6 months' });
const MONTHS = { low: 24, medium: 12, high: 6 };
const fail = (message,status=400) => { const e = new Error(message); e.status=status; throw e; };
const own = () => (/^[0-9a-f]{64}$/i.test(process.env.WHITMORE_KYC_KEY || '') ? [Buffer.from(process.env.WHITMORE_KYC_KEY, 'hex')] : []);
const derived = Buffer.from(hkdfSync('sha256', APP_SECRET, 'whitmore', 'identity-evidence', 32));
/** The key that new files are locked with comes first. The others still open files saved before a separate key was set. */
const keys = () => [...own(), derived];
function atomic(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const r=fn(); db.exec('COMMIT'); return r; }
  catch(e) { db.exec('ROLLBACK'); throw e; }
}
function customerReady(id) {
  const c=one('SELECT verified,totp,disabled,kind FROM customers WHERE id=?',id);
  if (!c?.verified || !c.totp || c.disabled) fail('Confirm your email and enable two-step login first',403);
  return c;
}
export function legalReviewer(id) {
  const a=one('SELECT id,perms,totp,disabled FROM admins WHERE id=?',id);
  return !!(a?.totp && !a.disabled && JSON.parse(a.perms).includes('kyc_review'));
}
function assertLegal(id) { if(!legalReviewer(id)) fail('Designated compliance reviewer with two-step login required',403); }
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
  if (consent!==CONSENT_VERSION || !['passport','national_id','driver_license'].includes(documentType)) fail('Choose an identity document and accept how we handle it');
  return atomic(() => {
    const old=currentCase(customer);
    if (old && old.status!=='rejected') return old;
    if (one('SELECT count(*) n FROM kyc_cases WHERE customer_id=?',customer).n>=3) fail('Please contact us before starting again');
    const id=randomUUID(), t=now();
    run("INSERT INTO kyc_cases VALUES(?,?,'draft',?,?,?,?,?)",id,customer,consent,t,documentType,t,t);
    return owned(customer,id);
  });
}
function actualMime(buf) {
  if(buf.length>=12 && buf[0]===255 && buf[1]===216 && buf[2]===255 && buf.at(-2)===255 && buf.at(-1)===217) return 'image/jpeg';
  if(buf.length>=24 && buf.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])) && buf.subarray(12,16).toString()==='IHDR') return 'image/png';
  if(buf.length>=32 && buf.subarray(0,5).toString('latin1')==='%PDF-') return 'application/pdf';
  return null;
}
function metadata(e) { return JSON.stringify([e.id,e.case_id,e.kind,e.mime,e.bytes,e.revision]); }
function lockBytes(buf, about) {
  const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', keys()[0], iv);
  cipher.setAAD(Buffer.from(about));
  const body = Buffer.concat([cipher.update(buf), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}
function openBytes(stored, about) {
  const blob = Buffer.from(stored);
  for (const key of keys()) {
    try {
      const d = createDecipheriv('aes-256-gcm', key, blob.subarray(0, 12));
      d.setAAD(Buffer.from(about)); d.setAuthTag(blob.subarray(12, 28));
      return Buffer.concat([d.update(blob.subarray(28)), d.final()]);
    } catch { /* locked with another key */ }
  }
  throw new Error('Identity evidence could not be opened. The encryption key on this server has changed.');
}
const encrypt = (buf, e) => lockBytes(buf, metadata(e));
const decrypt = (e) => openBytes(e.ciphertext, metadata(e));

// ---- What the customer told us
export function caseDetails(id) {
  const row = one('SELECT sealed FROM kyc_details WHERE case_id=?', id);
  return row ? JSON.parse(openBytes(row.sealed, `details:${id}`).toString('utf8')) : null;
}
export const caseValidity = (id) => one('SELECT risk,valid_until FROM kyc_details WHERE case_id=?', id) || { risk: null, valid_until: null };
/** A short number the customer writes on paper and holds in their photo, so that an old picture of them does not work. */
export const caseCode = (id) => createHash('sha256').update(`photo:${id}`).digest('hex').slice(0, 6).toUpperCase();
/** Saves the answers and compares the names with the sanctions lists straight away. */
export function saveDetails(customer, id, answers) {
  const { kind } = customerReady(customer);
  const { values, errors } = checkDetails(answers, kind);
  if (errors.length) { const e = new Error(errors.join(' ')); e.status = 400; throw e; }
  const c = atomic(() => {
    const c = owned(customer, id);
    if (!editable(c)) fail('These details cannot be changed while they are being checked', 409);
    run('INSERT INTO kyc_details(case_id,sealed,updated) VALUES(?,?,?) ON CONFLICT(case_id) DO UPDATE SET sealed=excluded.sealed,updated=excluded.updated', id, lockBytes(Buffer.from(JSON.stringify(values)), `details:${id}`), now());
    run('UPDATE kyc_cases SET updated=? WHERE id=?', now(), id);
    return c;
  });
  screenCustomer(customer);
  return c;
}
/** The documents this case needs. Owners of a quarter or more each need one, except the person who is applying. */
export function requiredKinds(c) {
  const d = caseDetails(c.id), list = ['id_front', ...(c.document_type === 'passport' ? [] : ['id_back']), 'selfie', 'address'];
  if (one('SELECT kind FROM customers WHERE id=?', c.customer_id)?.kind === 'company') list.push('certificate', 'constitution', 'company_address', 'ownership', 'authority', ...(d?.people || []).flatMap((p, i) => (p.share >= 25 && !p.me ? [`owner_${i + 1}`] : [])));
  return list;
}
export function uploaded(id) {
  return all('SELECT id,kind,mime,bytes,created,revision FROM kyc_evidence WHERE case_id=? ORDER BY kind,revision DESC',id);
}
const latest = id => uploaded(id).filter((e,i,a)=>i===0||a[i-1].kind!==e.kind);
export function storeEvidence(customer,id,kind,buf) {
  customerReady(customer);
  if(!Object.hasOwn(KINDS,kind) || !Buffer.isBuffer(buf) || buf.length>MAX_UPLOAD || buf.length===0) fail('Choose a JPEG, PNG or PDF file up to 10 MB');
  const mime=actualMime(buf);
  if(!mime||!accepts(kind).includes(mime)) fail(accepts(kind)===PHOTO?'Choose a JPEG or PNG photo':'Choose a JPEG, PNG or PDF file');
  return atomic(()=>{
    const c=owned(customer,id);
    if(!editable(c)) fail('This case is not open for edits',409);
    if(kind!=='funds'&&!requiredKinds(c).includes(kind)&&!(kind==='id_back'&&c.document_type==='passport')) fail('That document is not needed. Fill in your details first');
    if(kind==='id_back'&&c.document_type==='passport') fail('A passport does not need a back image');
    const revision=1+(one('SELECT max(revision) n FROM kyc_evidence WHERE case_id=? AND kind=?',id,kind).n||0);
    if(revision>6) fail('Please contact us before sending this document again');
    const e={id:randomUUID(),case_id:id,kind,mime,bytes:buf.length,revision};
    const total=one('SELECT coalesce(sum(bytes),0) n FROM kyc_evidence WHERE case_id IN (SELECT id FROM kyc_cases WHERE customer_id=?)',customer).n;
    if(total+buf.length>200*1024*1024) fail('Your documents take up too much space. Please contact us');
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
    const d=caseDetails(id);
    if(!d) fail('Fill in your details first');
    if(checkDetails(d,one('SELECT kind FROM customers WHERE id=?',customer).kind).errors.length) fail('Your details need to be brought up to date first');
    if(requiredKinds(c).some(k=>!latest(id).some(e=>e.kind===k))) fail('Every required document must be uploaded first');
    if(c.status==='changes'){
      const last=one('SELECT evidence_ids FROM kyc_reviews WHERE case_id=? ORDER BY rowid DESC LIMIT 1',id);
      const seen=one('SELECT created FROM kyc_reviews WHERE case_id=? ORDER BY rowid DESC LIMIT 1',id)?.created;
      if(last && JSON.stringify(latest(id).map(e=>e.id))===last.evidence_ids && one('SELECT updated FROM kyc_details WHERE case_id=?',id).updated<=seen) fail('Change your details or upload a replacement before you send this again');
    }
    run("UPDATE kyc_cases SET status='submitted',updated=? WHERE id=?",now(),id);
    return owned(customer,id);
  });
}
export function decideCase(admin,id,decision,checks,message,risk='medium') {
  assertLegal(admin);
  if(!['approved','changes','rejected'].includes(decision)) fail('Select a valid decision');
  if(typeof message!=='string'||message.trim().length>1000||(!message.trim()&&decision!=='approved')) fail('Provide a brief customer-facing explanation (up to 1,000 characters)');
  const checked=[...new Set(Array.isArray(checks)?checks:[])].filter(x=>Object.hasOwn(CHECKS,x)||Object.hasOwn(COMPANY_CHECKS,x)).sort();
  const done=atomic(()=>{
    const c=one('SELECT * FROM kyc_cases WHERE id=?',id);
    if(!c || c.status!=='submitted') fail('Only a submitted case can be reviewed',409);
    const files=latest(id).map(e=>e.id), d=caseDetails(id);
    if(decision==='approved'){
      const company=one('SELECT kind FROM customers WHERE id=?',c.customer_id).kind==='company';
      if(Object.keys({...CHECKS,...(company?COMPANY_CHECKS:{})}).some(k=>!checked.includes(k))) fail('Every review check must be completed before approval');
      if(!Object.hasOwn(RISKS,risk)) fail('Choose a risk rating');
      if(!d||d.document_expires<=now().slice(0,10)) fail('The identity document has expired');
      if(!screeningPassed(c.customer_id)) fail('The sanctions check is not finished. Decide every possible match, and make sure that all four lists are up to date');
      const again=new Date();again.setUTCMonth(again.getUTCMonth()+MONTHS[risk]);
      run('UPDATE kyc_details SET risk=?,valid_until=? WHERE case_id=?',risk,[again.toISOString(),`${d.document_expires}T00:00:00.000Z`].sort()[0],id);
    }
    run('INSERT INTO kyc_reviews VALUES(?,?,?,?,?,?,?,?)',randomUUID(),id,admin,decision,JSON.stringify(checked),JSON.stringify(files),message.trim(),now());
    run('UPDATE kyc_cases SET status=?,updated=? WHERE id=?',decision,now(),id);
    return one('SELECT * FROM kyc_cases WHERE id=?',id);
  });
  tell(done,{approved:'Your identity check is complete',changes:'We need something else for your identity check',rejected:'Your identity check'}[decision],{approved:'Thank you. Your identity check is complete.',changes:`We looked at your documents and need a change:\n\n${message.trim()}`,rejected:`We could not accept your identity check.\n\n${message.trim()}`}[decision]);
  return done;
}
function tell(c,subject,body){
  const to=one('SELECT name,email FROM customers WHERE id=?',c.customer_id);
  email(to.email,subject,`Hello ${to.name},\n\n${body}\n\n[Open my identity check](${SITE_URL}/account/verification)\n\nNever send documents by email or chat.`);
}
const REOPEN={document:'Your identity document has expired. Upload a new one and update its expiry date.',review:'It is time to check your details again. Look through them, bring them up to date and send them again.'};
function reopen(id,reviewerId,message){
  const c=atomic(()=>{
    const c=one('SELECT * FROM kyc_cases WHERE id=?',id);
    if(!c||c.status!=='approved')fail('Only an approved case can be reopened',409);
    if(reviewerId)run('INSERT INTO kyc_reviews VALUES(?,?,?,?,?,?,?,?)',randomUUID(),id,reviewerId,'changes','[]',JSON.stringify(latest(id).map(e=>e.id)),message,now());
    run('UPDATE kyc_details SET valid_until=NULL WHERE case_id=?',id);
    run("UPDATE kyc_cases SET status='changes',updated=? WHERE id=?",now(),id);
    return one('SELECT * FROM kyc_cases WHERE id=?',id);
  });
  tell(c,'Please update your identity check',message);
  return c;
}
/** A reviewer can ask for new evidence at any time. */
export function requestRescreen(admin,id,message=''){
  assertLegal(admin);
  return reopen(id,admin,String(message).trim().slice(0,1000)||REOPEN.review);
}
/** Opens again every approved case whose document or review date has passed. */
export function expireCases(){
  const due=all("SELECT k.id FROM kyc_cases k JOIN kyc_details d ON d.case_id=k.id WHERE k.status='approved' AND d.valid_until<=?",now());
  for(const {id} of due)reopen(id,null,caseDetails(id)?.document_expires<=now().slice(0,10)?REOPEN.document:REOPEN.review);
  return due.length;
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
  return all("SELECT k.*,c.name,c.company,c.kind,c.email,c.country,d.risk,d.valid_until FROM kyc_cases k JOIN customers c ON c.id=k.customer_id LEFT JOIN kyc_details d ON d.case_id=k.id WHERE k.status<>'draft' ORDER BY (k.status='submitted') DESC,k.updated DESC LIMIT 200");
}
export function reviewDetails(admin,id) {
  assertLegal(admin);
  const c=one("SELECT k.*,c.name,c.company,c.kind,c.email,c.country,d.risk,d.valid_until FROM kyc_cases k JOIN customers c ON c.id=k.customer_id LEFT JOIN kyc_details d ON d.case_id=k.id WHERE k.id=? AND k.status<>'draft'",id);
  if(!c) fail('Case not found',404);
  return {c,details:caseDetails(id),files:uploaded(id),reviews:all('SELECT * FROM kyc_reviews WHERE case_id=? ORDER BY rowid DESC',id)};
}
export function verificationExport(customer) {
  return all('SELECT * FROM kyc_cases WHERE customer_id=? ORDER BY rowid',customer).map(c=>({...c,details:caseDetails(c.id),evidence:uploaded(c.id),decisions:customerDecisions(c.id)}));
}
