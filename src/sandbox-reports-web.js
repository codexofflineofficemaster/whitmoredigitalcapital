import {randomUUID} from 'node:crypto';
import {h} from './html.js';
import {card} from './panel.js';
import {note} from './views.js';
import {need,limit} from './auth.js';
import {sandboxEnabled} from './platform-ledger.js';
import * as r from './sandbox-reports.js';
const guard=(_q,res,next)=>sandboxEnabled()?next():res.sendStatus(404);
export function customerReports(account,tabs){
 const url='/account/sandbox/statement';
 account.get(url,guard,(req,res)=>{
  const d=r.statement(req.customer.id);
  res.send(tabs(req,'Sandbox statement',h`${card('Fictional statement',h`<p>${d.notice}</p><a href="${url}/json">Download test JSON</a> · <a href="/account/sandbox">Test wallet</a>`)}
  ${card('Balances',h`<ul class="list">${d.balances.map(a=>h`<li>${a.asset} · ${a.bucket} · ${a.amount}</li>`)}</ul>`)}
  ${card('Journal activity',h`<ul class="list">${d.entries.map(e=>h`<li><div><strong>${e.amount} ${e.asset} · ${e.bucket}</strong><p>${e.kind} · ${e.created}</p><small>${e.reference}</small></div></li>`)}</ul>`)}`));
 });
 account.get(url+'/json',guard,limit('test-statement',15,60,q=>q.customer.id),(req,res)=>res.set({'Content-Type':'application/json','Content-Disposition':'attachment; filename="whitmore-sandbox-statement.json"','Cache-Control':'no-store'}).send(JSON.stringify(r.statement(req.customer.id),null,2)));
}
export function adminReports(admin,show){
 const url='/sandbox/reconciliation',target='/admin'+url,perm=need('sandbox_money');
 const screen=(req,msg='')=>{
  const d=r.reconcile();
  return show(req,'Sandbox reconciliation',h`${card('Internal checks',h`<p>${d.notice}</p><p><strong>${d.ok?'No exceptions in this snapshot':d.exceptions.length+' exception(s) require review'}</strong></p><a href="${target}/json">Download test JSON</a> · <a href="/admin/sandbox">Sandbox finance</a><ul class="list">${d.assets.map(a=>h`<li>${a.asset} · total journal sum: ${a.atomic_sum} atomic units</li>`)}</ul>`)}
  ${card('Exceptions',h`<ul class="list">${d.exceptions.map(e=>h`<li>${e.kind} · ${e.reference}</li>`)}</ul>`)}
  ${card('Local rehearsal jobs',h`<p>Reports are computed locally when a queued job is run. They never move assets or contact a provider.</p><form class="form" method="post" action="${target}/jobs"><input type="hidden" name="id" value="${randomUUID()}"><label>Job<select name="kind">${Object.entries(r.JOB_KINDS).map(([k,t])=>h`<option value="${k}">${t}</option>`)}</select></label><button class="btn">Queue dry-run job</button></form><ul class="list">${r.listJobs(req.admin.id).map(j=>h`<li><div><strong>${r.JOB_KINDS[j.kind]} · ${j.status}</strong><p>Attempts: ${j.attempts} · ${j.created}</p>${j.status!=='completed'&&j.attempts<3&&h`<form method="post" action="${target}/jobs/${j.id}/run"><button class="btn small">Run job</button></form>`}${j.result&&h`<details><summary>Result</summary><pre class="sandbox-document-body">${JSON.stringify(JSON.parse(j.result),null,2)}</pre></details>`}</div></li>`)}</ul>`)}`,msg);
 };
 admin.get(url,guard,perm,(req,res)=>res.send(screen(req)));
 admin.get(url+'/json',guard,perm,(req,res)=>res.set({'Content-Type':'application/json','Content-Disposition':'attachment; filename="whitmore-sandbox-reconciliation.json"','Cache-Control':'no-store'}).send(JSON.stringify(r.reconcile(),null,2)));
 const act=fn=>(req,res)=>{try{fn(req);res.redirect(target);}catch(e){if(!e.status)throw e;res.status(e.status).send(screen(req,note('bad',e.message)));}};
 admin.post(url+'/jobs',guard,perm,limit('sandbox-job-queue',30,60,q=>q.admin.id),act(q=>r.queueJob(q.admin.id,q.body.kind,q.body.id)));
 admin.post(url+'/jobs/:id/run',guard,perm,limit('sandbox-job-run',30,60,q=>q.admin.id),act(q=>r.processJob(q.admin.id,q.params.id)));
}
