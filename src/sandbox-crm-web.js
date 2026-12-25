import {randomUUID} from 'node:crypto';
import {h} from './html.js';
import {card} from './panel.js';
import {note} from './views.js';
import {need,limit} from './auth.js';
import {sandboxEnabled} from './platform-ledger.js';
import * as c from './sandbox-crm.js';
export function adminCRM(admin,show){
 const url='/sandbox/crm',target='/admin'+url,guard=(_req,res,next)=>sandboxEnabled()?next():res.sendStatus(404),perm=need('contacts');
 const screen=(req,msg='')=>{const d=c.crmOverview(req.admin.id);return show(req,'Sandbox outreach rehearsal',h`
 ${card('Fictional contacts only',h`<p>This test area does not read, import, send to or collect real contact details. A preview is only a local state change; no email, call, message or advertising is sent.</p><form class="form" method="post" action="${target}/leads"><input name="id" type="hidden" value="${randomUUID()}"><label>Test source<select name="source">${Object.entries(c.SOURCES).map(([k,t])=>h`<option value="${k}">${t}</option>`)}</select></label><button class="btn">Create fictional lead</button></form>`)}
 ${card('Test pipeline',h`<ul class="list">${d.summary.map(s=>h`<li>${c.SOURCES[s.source]} · ${s.stage} · ${s.count}</li>`)}</ul>`)}
 ${card('Fictional leads',h`<ul class="list">${d.leads.map(l=>h`<li><div><strong>Test lead ${l.id.slice(0,8)} · ${c.SOURCES[l.source]}</strong><p>${l.stage} · ${l.consent}</p><form class="form" method="post" action="${target}/leads/${l.id}/consent"><label>Fictional consent<select name="consent"><option value="opted_in">Opted in</option><option value="opted_out">Opted out</option></select></label><button class="btn small">Record consent scenario</button></form>${l.stage!=='closed'&&h`<form class="form" method="post" action="${target}/leads/${l.id}/stage"><label>Advance test stage<select name="stage">${l.stage==='new'&&h`<option value="engaged">Engaged</option>`}${l.stage==='engaged'&&h`<option value="scheduled">Scheduled</option>`}<option value="closed">Closed</option></select></label><button class="btn small">Record stage</button></form>`}${l.consent==='opted_in'&&l.stage!=='closed'&&h`<form class="form" method="post" action="${target}/leads/${l.id}/preview"><input type="hidden" name="id" value="${randomUUID()}"><label>Local preview<select name="kind">${Object.entries(c.TASKS).map(([k,t])=>h`<option value="${k}">${t}</option>`)}</select></label><button class="btn small">Queue dry-run preview</button></form>`}</div></li>`)}</ul>`)}
 ${card('Local preview queue',h`<ul class="list">${d.tasks.map(t=>h`<li><div><strong>${c.TASKS[t.kind]} · ${t.status}</strong><p>Test lead ${t.lead_id.slice(0,8)}</p>${t.status==='queued'&&h`<form method="post" action="${target}/tasks/${t.id}/run"><button class="btn small">Process local preview</button></form>`}</div></li>`)}</ul>`)}`,msg);};
 admin.get(url,guard,perm,(req,res)=>res.send(screen(req)));
 const act=fn=>(req,res)=>{try{fn(req);res.redirect(target);}catch(e){if(!e.status)throw e;res.status(e.status).send(screen(req,note('bad',e.message)));}};
 const throttle=limit('sandbox-crm',50,60,r=>r.admin.id);
 admin.post(url+'/leads',guard,perm,throttle,act(r=>c.newLead(r.admin.id,r.body.source,r.body.id)));
 admin.post(url+'/leads/:id/consent',guard,perm,throttle,act(r=>c.setConsent(r.admin.id,r.params.id,r.body.consent)));
 admin.post(url+'/leads/:id/stage',guard,perm,throttle,act(r=>c.moveStage(r.admin.id,r.params.id,r.body.stage)));
 admin.post(url+'/leads/:id/preview',guard,perm,throttle,act(r=>c.queuePreview(r.admin.id,r.params.id,r.body.kind,r.body.id)));
 admin.post(url+'/tasks/:id/run',guard,perm,throttle,act(r=>c.processPreview(r.admin.id,r.params.id)));
}
