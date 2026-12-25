/** Versioned rehearsal documents. No production legal document or binding signature claim. */
import { randomUUID, createHash } from 'node:crypto';
import { db,one,all,run,now } from './db.js';
import { sandboxEnabled } from './platform-ledger.js';
const fail=(message,status=400)=>{const e=new Error(message);e.status=status;throw e;};
const enabled=()=>{if(!sandboxEnabled())fail('Sandbox is disabled',404);};
const digest=(title,body,slug,version)=>createHash('sha256').update(JSON.stringify([slug,version,title,body])).digest('hex');
const atomic=fn=>{db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}};
const ready=id=>{const c=one('SELECT name,verified,totp,disabled FROM customers WHERE id=?',id);if(!c?.verified||!c.totp||c.disabled)fail('Verified customer with two-step login required',403);return c;};
const publisher=id=>{const a=one('SELECT role,perms,disabled FROM admins WHERE id=?',id);if(!a||a.disabled||(a.role!=='super'&&!JSON.parse(a.perms).includes('sandbox_money')))fail('Sandbox document permission required',403);};
const latest=slug=>one('SELECT * FROM sandbox_documents WHERE slug=? ORDER BY version DESC LIMIT 1',slug);
export function publish(admin,slug,title,body){
 enabled();publisher(admin);
 if(typeof slug!=='string'||!/^[a-z0-9-]{1,60}$/.test(slug)||typeof title!=='string'||!title.trim()||title.length>160||typeof body!=='string'||!body.trim()||body.length>20000)fail('Enter a document code, title and rehearsal text');
 return atomic(()=>{
  const previous=latest(slug),version=(previous?.version||0)+1,id=randomUUID();
  // Prefix stored content; even an exported document identifies itself as fictional.
  const text='SANDBOX TEST DOCUMENT — NOT A CONTRACT OR LIVE FINANCIAL OFFER\n\n'+body.trim();
  const hash=digest(title.trim(),text,slug,version);
  run('INSERT INTO sandbox_documents VALUES(?,?,?,?,?,?,?,?)',id,slug,version,title.trim(),text,hash,admin,now());
  return one('SELECT * FROM sandbox_documents WHERE id=?',id);
 });
}
export const catalogue=()=>{enabled();return all('SELECT d.* FROM sandbox_documents d WHERE d.version=(SELECT max(x.version) FROM sandbox_documents x WHERE x.slug=d.slug) ORDER BY d.slug');};
export const documentsFor=customer=>{enabled();ready(customer);return catalogue().map(d=>({...d,signed:!!one('SELECT 1 FROM sandbox_signatures WHERE customer_id=? AND document_id=?',customer,d.id)}));};
export const signedFor=customer=>{enabled();ready(customer);return all('SELECT s.id,s.document_id,s.digest,s.typed_name,s.signed_at,d.slug,d.version,d.title,d.body FROM sandbox_signatures s JOIN sandbox_documents d ON d.id=s.document_id WHERE s.customer_id=? ORDER BY s.signed_at',customer);};
export function signDocument(customer,docId,expectedDigest,name,agree){
 enabled();const c=ready(customer);
 if(agree!=='test-only'||typeof name!=='string'||name.trim().normalize('NFKC')!==c.name.trim().normalize('NFKC'))fail('Type your account name and acknowledge the test-only signature');
 return atomic(()=>{
  const d=one('SELECT * FROM sandbox_documents WHERE id=?',docId);
  if(!d||d.digest!==expectedDigest||digest(d.title,d.body,d.slug,d.version)!==d.digest)fail('Document version or digest changed',409);
  const old=one('SELECT * FROM sandbox_signatures WHERE customer_id=? AND document_id=?',customer,docId);
  if(old)return old;
  if(latest(d.slug).id!==d.id)fail('A newer document version is available',409);
  const id=randomUUID();
  run('INSERT INTO sandbox_signatures VALUES(?,?,?,?,?,?)',id,docId,customer,d.digest,name.trim(),now());
  return one('SELECT * FROM sandbox_signatures WHERE id=?',id);
 });
}
