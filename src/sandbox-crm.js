/** Preset fictional lead and consent rehearsal; no address/contact fields or outbound sending. */
import {randomUUID} from 'node:crypto';
import {db,one,all,run,now} from './db.js';
import {sandboxEnabled} from './platform-ledger.js';
const fail=(message,status=400)=>{const e=new Error(message);e.status=status;throw e;};
const guard=admin=>{if(!sandboxEnabled())fail('Sandbox is disabled',404);const a=one('SELECT role,perms,disabled FROM admins WHERE id=?',admin);if(!a||a.disabled||(a.role!=='super'&&!JSON.parse(a.perms).includes('contacts')))fail('Contact management permission required',403);};
const atomic=fn=>{db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}};
const lead=id=>one('SELECT * FROM sandbox_crm_leads WHERE id=?',id);
const task=id=>one('SELECT * FROM sandbox_crm_tasks WHERE id=?',id);
const event=(id,admin,action)=>run('INSERT INTO sandbox_crm_events VALUES(?,?,?,?,?)',randomUUID(),id,admin,action,now());
const validId=id=>typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
export const SOURCES=Object.freeze({website:'Website demo',webinar:'Webinar demo',referral:'Referral demo'});
export const TASKS=Object.freeze({welcome_preview:'Welcome preview',webinar_preview:'Webinar reminder preview',followup_preview:'Follow-up preview'});
export function newLead(admin,source,id){
 guard(admin);if(!Object.hasOwn(SOURCES,source)||!validId(id))fail('Invalid fictional lead fixture');
 return atomic(()=>{
  const old=lead(id);if(old){if(old.source!==source||old.created_by!==admin)fail('Conflicting lead ID');return old;}
  run("INSERT INTO sandbox_crm_leads VALUES(?,?,'new','unknown',?,?,?)",id,source,admin,now(),now());
  event(id,admin,'created fictional lead');return lead(id);
 });
}
export function setConsent(admin,id,consent){
 guard(admin);if(!['opted_in','opted_out'].includes(consent))fail('Invalid synthetic consent state');
 return atomic(()=>{
  const l=lead(id);if(!l)fail('Unknown fictional lead',404);
  if(l.consent===consent)return l;
  run('UPDATE sandbox_crm_leads SET consent=?,updated=? WHERE id=?',consent,now(),id);
  if(consent==='opted_out')run("UPDATE sandbox_crm_tasks SET status='suppressed',updated=? WHERE lead_id=? AND status='queued'",now(),id);
  event(id,admin,'synthetic consent '+consent);return lead(id);
 });
}
export function moveStage(admin,id,next){
 guard(admin);
 return atomic(()=>{
  const l=lead(id);if(!l)fail('Unknown fictional lead',404);
  const allowed={new:['engaged','closed'],engaged:['scheduled','closed'],scheduled:['closed'],closed:[]};
  if(!allowed[l.stage].includes(next))fail('Invalid lead stage transition');
  run('UPDATE sandbox_crm_leads SET stage=?,updated=? WHERE id=?',next,now(),id);
  if(next==='closed')run("UPDATE sandbox_crm_tasks SET status='suppressed',updated=? WHERE lead_id=? AND status='queued'",now(),id);
  event(id,admin,'stage '+next);return lead(id);
 });
}
export function queuePreview(admin,id,kind,taskId){
 guard(admin);if(!Object.hasOwn(TASKS,kind)||!validId(taskId))fail('Invalid rehearsal task');
 return atomic(()=>{
  const old=task(taskId);if(old){if(old.lead_id!==id||old.kind!==kind||old.created_by!==admin)fail('Conflicting rehearsal task ID');return old;}
  const l=lead(id);if(!l||l.consent!=='opted_in'||l.stage==='closed')fail('Explicit fictional opt-in and open stage required');
  run("INSERT INTO sandbox_crm_tasks VALUES(?,?,?,'queued',?,?,?)",taskId,id,kind,admin,now(),now());
  event(id,admin,'queued preview '+kind);return task(taskId);
 });
}
export function processPreview(admin,id){
 guard(admin);
 return atomic(()=>{
  const t=task(id);if(!t)fail('Unknown rehearsal task',404);
  if(t.status!=='queued')return t;
  const l=lead(t.lead_id),status=l?.consent==='opted_in'&&l.stage!=='closed'?'previewed':'suppressed';
  run('UPDATE sandbox_crm_tasks SET status=?,updated=? WHERE id=?',status,now(),id);
  event(t.lead_id,admin,status+' '+t.kind);return task(id);
 });
}
export function crmOverview(admin){
 guard(admin);return {leads:all('SELECT * FROM sandbox_crm_leads ORDER BY created DESC LIMIT 100'),tasks:all('SELECT * FROM sandbox_crm_tasks ORDER BY created DESC LIMIT 200'),summary:all('SELECT source,stage,count(*) AS count FROM sandbox_crm_leads GROUP BY source,stage ORDER BY source,stage')};
}
