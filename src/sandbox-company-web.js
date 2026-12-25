import {randomUUID} from 'node:crypto';
import {h} from './html.js';
import {card} from './panel.js';
import {note} from './views.js';
import {limit} from './auth.js';
import {setting} from './db.js';
import {sandboxEnabled,walletProfiles,WALLET_FAMILIES,fromAtomic} from './platform-ledger.js';
import {legalReviewer} from './verification.js';
import * as c from './sandbox-company.js';
const guard=(_req,res,next)=>sandboxEnabled()?next():res.sendStatus(404);
const secure=(req,res,next)=>req.customer.verified&&req.customer.totp?next():res.status(403).send('Verified test account with two-step login required.');
export function customerCompany(account,tabs){
 const url='/account/sandbox/company';
 const screen=(req,msg='',code='')=>{
  if(req.customer.kind!=='company')return tabs(req,'Company member rehearsal',h`
   ${card('Fictional test membership',h`<p>Use only a separate fictional test account. This does not establish real corporate authority or send an invitation email.</p><form method="post" class="form" action="${url}/join"><label>Test invitation code<input name="code" required maxlength="60"></label><button class="btn">Accept test membership</button></form>`)}
   ${card('Test requests to review',h`<ul class="list">${c.memberActions(req.customer.id).map(a=>h`<li><div><strong>Test company ${a.company_id} · ${a.kind} · ${fromAtomic(a.asset,a.atomic_amount)} ${a.asset}</strong><p>${WALLET_FAMILIES[a.family]} · ${a.status} · Your vote: ${a.my_vote||'none'}</p>${!a.my_vote&&a.status==='pending'&&h`<form class="form" method="post" action="${url}/vote/${a.id}"><label>Decision<select name="decision"><option value="approve">Approve test request</option><option value="reject">Reject test request</option></select></label><button class="btn">Record vote</button></form>`}</div></li>`)}</ul>`)}`,msg);
  const d=c.companyOverview(req.customer.id),p=walletProfiles(true),approved=d.case?.status==='approved'&&d.case.valid_until>new Date().toISOString();
  return tabs(req,'Company account rehearsal',h`${card('Fictional company case',h`<p>No real beneficial-owner names, ID numbers, company records or screening data are accepted. This is a simulated review only.</p><p>Status: ${d.case?.status||'not submitted'}${d.case?.valid_until&&h` · Expires ${d.case.valid_until}`}</p>${(!d.case||['changes','rejected','suspended'].includes(d.case.status)||d.case.status==='approved'&&!approved)&&h`<form class="form" method="post" action="${url}/case"><label>Fictional ownership<select name="pattern">${Object.entries(c.PATTERNS).map(([k,t])=>h`<option value="${k}">${t}</option>`)}</select></label><label>Screening rehearsal<select name="scenario">${Object.entries(c.SCREENING_SCENARIOS).map(([k,t])=>h`<option value="${k}">${t}</option>`)}</select></label><button class="btn">Submit for manual test review</button></form>`}<ul class="list">${d.reviews.map(x=>h`<li>${x.decision} · ${x.created}</li>`)}</ul>`)}
  ${card('Distinct test members',h`<p>Only separate verified fictional individual accounts may accept a local one-use test code. Two active members must approve each wallet request.</p>${approved&&h`<form method="post" action="${url}/invite"><button class="btn">Create one-use test code</button></form>`}${code&&h`<p><strong>Test code (expires in ten minutes):</strong> <code>${code}</code></p>`}<ul class="list">${d.members.map(m=>h`<li>Test member ${m.member_id} · ${m.status}${m.status==='active'&&h`<form method="post" action="${url}/members/${m.member_id}/revoke"><button class="btn small plain">Revoke membership</button></form>`}</li>`)}</ul>`)}
  ${card('Propose a test wallet request',approved&&p.length?h`<form class="form" method="post" action="${url}/propose"><input type="hidden" name="id" value="${randomUUID()}"><label>Action<select name="kind"><option value="deposit">Test deposit</option><option value="withdrawal">Test withdrawal</option></select></label><label>Wallet fixture<select name="profile_id">${p.map(x=>h`<option value="${x.id}">${WALLET_FAMILIES[x.family]} · ${x.asset}</option>`)}</select></label><label>Fictional amount<input name="amount" inputmode="decimal" required maxlength="50"></label><button class="btn">Propose test request</button></form>`:h`<p>A current approved fictional company case and an enabled wallet fixture are required.</p>`)}
  ${card('Company actions',h`<ul class="list">${d.actions.map(a=>h`<li><div><strong>${a.kind} · ${fromAtomic(a.asset,a.atomic_amount)} ${a.asset}</strong><p>${a.status} · Expires ${a.expires}</p>${a.status==='approved'&&h`<form method="post" action="${url}/execute/${a.id}"><button class="btn">Create approved test fixture</button></form>`}</div></li>`)}</ul><a href="/account/sandbox">Sandbox wallet</a>`)}`,msg);
 };
 account.get(url,guard,secure,(req,res)=>res.send(screen(req)));
 const act=fn=>(req,res)=>{try{fn(req);res.redirect(url);}catch(e){if(!e.status)throw e;res.status(e.status).send(screen(req,note('bad',e.message)));}};
 const throttle=limit('sandbox-company',30,60,r=>r.customer.id);
 account.post(url+'/case',guard,secure,throttle,act(r=>c.submitCompany(r.customer.id,r.body.pattern,r.body.scenario)));
 account.post(url+'/join',guard,secure,throttle,act(r=>c.acceptInvite(r.customer.id,r.body.code)));
 account.post(url+'/invite',guard,secure,throttle,(req,res)=>{try{res.send(screen(req,'',c.inviteMember(req.customer.id)));}catch(e){if(!e.status)throw e;res.status(e.status).send(screen(req,note('bad',e.message)));}});
 account.post(url+'/members/:id/revoke',guard,secure,throttle,act(r=>c.revokeMember(r.customer.id,Number(r.params.id))));
 account.post(url+'/propose',guard,secure,throttle,act(r=>c.proposeCompanyRequest(r.customer.id,r.body.kind,r.body.profile_id,r.body.amount,r.body.id)));
 account.post(url+'/vote/:id',guard,secure,throttle,act(r=>c.vote(r.customer.id,r.params.id,r.body.decision)));
 account.post(url+'/execute/:id',guard,secure,throttle,act(r=>c.executeCompany(r.customer.id,r.params.id)));
}
export function adminCompany(admin,show){
 const url='/sandbox/company',target='/admin'+url;
 const legal=(req,res,next)=>setting('admin_2fa')!=='0'&&legalReviewer(req.admin.id)?next():res.status(403).send('Designated legal reviewer with two-step login required.');
 const screen=(req,msg='')=>show(req,'Fictional company review',h`${card('Sandbox legal queue',h`<p>These cases contain synthetic ownership and screening scenarios only. Approval has no real-world legal meaning.</p><a href="/admin/verification">Individual verification</a>`)}
 ${card('Test cases',h`<ul class="list">${c.legalQueue(req.admin.id).map(x=>h`<li><div><strong>Test company ${x.company_id} · ${x.status}</strong><p>${c.PATTERNS[x.pattern]} · ${c.SCREENING_SCENARIOS[x.scenario]}</p>${['submitted','approved'].includes(x.status)&&h`<form class="form" method="post" action="${target}/${x.company_id}">${x.status==='submitted'&&h`<fieldset><legend>Fictional review checklist</legend>${Object.entries(c.COMPANY_CHECKS).map(([k,t])=>h`<label class="check"><input type="checkbox" name="checks" value="${k}"> ${t}</label>`)}</fieldset>`}<label>Decision<select name="decision">${x.status==='approved'?h`<option value="suspended">Suspend and rescreen test company</option>`:h`<option value="changes">Request test changes</option><option value="rejected">Reject test case</option><option value="approved">Approve test case</option>`}</select></label><button class="btn">Record test decision</button></form>`}</div></li>`)}</ul>`)}`,msg);
 admin.get(url,guard,legal,(req,res)=>res.send(screen(req)));
 admin.post(url+'/:id',guard,legal,limit('sandbox-company-review',30,60,r=>r.admin.id),(req,res)=>{
  try{c.reviewCompany(req.admin.id,Number(req.params.id),req.body.decision,[req.body.checks||[]].flat());res.redirect(target);}
  catch(e){if(!e.status)throw e;res.status(e.status).send(screen(req,note('bad',e.message)));}
 });
}
