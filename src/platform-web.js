import express from 'express';
import QRCode from 'qrcode';
import { randomUUID } from 'node:crypto';
import { h } from './html.js';
import { card } from './panel.js';
import { note, asset } from './views.js';
import { audit, setting } from './db.js';
import { SITE_URL } from './env.js';
import { need, limit } from './auth.js';
import * as v from './verification.js';
import * as s from './platform-ledger.js';
import { customerProducts, adminProducts } from './sandbox-products-web.js';
import { customerDocuments, adminDocuments } from './sandbox-documents-web.js';

const error = (res,e) => {
  if(e.status>=400 && e.status<500 || e.status===503) return res.status(e.status).json({error:e.message});
  throw e;
};
const legal = (req,res,next) => {
  // Even a super admin needs an explicit legal permission; no access with 2FA disabled.
  if(!req.admin?.perms.includes('kyc_review') || setting('admin_2fa')==='0' || !v.legalReviewer(req.admin.id))
    return res.status(403).send('Designated legal reviewer with two-step login required.');
  next();
};
const evidenceDownload = (res,e) => res.set({
  'Content-Type':'application/octet-stream','Content-Disposition':`attachment; filename="verification-${e.kind}.${e.mime==='image/jpeg'?'jpg':'png'}"`,
  'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox",
}).send(e.body);
const catchPage = (res, render, fn) => {
  try {return fn();} catch(e) { if(!e.status) throw e; return res.status(e.status).send(render(note('bad',e.message))); }
};

export function platformCustomer(account,tabs) {
  customerProducts(account,tabs);
  customerDocuments(account,tabs);
  const url='/account/verification';
  const render=async(req,msg='')=>{
    if(!v.verificationEnabled()) return tabs(req,'Identity verification',card('Not open yet',h`<p>Do not send identity documents through email or chat. This secure workflow will open after the legal team's setup and privacy checks.</p>`),msg);
    if(!req.customer.verified||!req.customer.totp) return tabs(req,'Identity verification',card('Secure your account first',h`<p>Confirm your email and turn on two-step login before uploading identity documents.</p><a href="/account/settings">Account settings</a>`),msg);
    if(req.customer.kind!=='person') return tabs(req,'Identity verification',card('Company accounts',h`<p>Company verification requires separate beneficial-owner and representative checks. Contact legal support.</p>`),msg);
    const c=v.currentCase(req.customer.id);
    const qr=await QRCode.toDataURL(SITE_URL+url,{width:180,margin:2});
    const phone=card('Continue on your phone',h`<img class="qr" width="180" height="180" alt="QR code to the verification page" src="${qr}"><p>Scan using your phone camera, sign in to the same account and photograph your documents. The QR code contains no password or personal information.</p><p>Return here and refresh to see your uploaded evidence.</p>`);
    if(!c||c.status==='rejected') return tabs(req,'Identity verification',h`<div class="grid2">${card(c?'Start a new case':'Start verification',h`${c&&h`<p>Previous decision: ${v.customerDecisions(c.id)[0]?.customer_message}</p>`}<form method="post" class="form" action="${url}/start"><label>Document type <select required name="document_type"><option value="passport">Passport</option><option value="national_id">National identity card</option><option value="driver_license">Driver licence</option></select></label><p>Your evidence is stored encrypted for authorized legal review. It is not sent to a verification provider or AI. Review our <a href="/privacy">privacy notice</a>. Approval does not open financial services.</p><label class="check"><input type="checkbox" name="consent" required value="${v.CONSENT_VERSION}"> I acknowledge the identity-evidence handling notice and agree to submit my documents for review.</label><button class="btn">Start</button></form>`)}${phone}</div>`,msg);
    const files=v.uploaded(c.id), decisions=v.customerDecisions(c.id), editable=['draft','changes'].includes(c.status);
    const kinds=Object.entries(v.KINDS).filter(([k])=>k!=='id_back'||c.document_type!=='passport');
    return tabs(req,'Identity verification',h`<div class="grid2"><div>${card('Case status',h`<p><strong>${c.status}</strong></p>${decisions.map(d=>h`<p>${d.created}: ${d.decision} — ${d.customer_message}</p>`)}${c.status==='submitted'&&h`<p>Waiting for the legal team. No automatic approval is performed.</p>`}`)}
    ${card('Identity evidence',h`${kinds.map(([kind,label])=>{const current=files.find(f=>f.kind===kind);return h`<section><h3>${label}</h3>${current?h`<p>Uploaded. <a href="${url}/evidence/${current.id}">Download your image</a></p>`:h`<p>Not uploaded</p>`}${editable&&h`<form class="form" data-evidence-upload method="post" action="${url}/${c.id}/upload/${kind}"><label>JPEG or PNG, up to 5 MB <input required type="file" accept="image/jpeg,image/png" capture="${kind==='selfie'?'user':'environment'}"></label><button class="btn" type="submit">${current?'Replace image':'Upload image'}</button><p role="status"></p></form>`}</section>`;})}${editable&&h`<form method="post" action="${url}/${c.id}/submit"><button class="btn">Submit for legal review</button></form>`}`)}
    </div>${phone}</div><script type="module" src="${asset('verification.js')}"></script>`,msg);
  };
  account.get(url,async(req,res)=>res.send(await render(req)));
  const act=fn=>async(req,res)=>{try{fn(req);res.redirect(url);}catch(e){if(!e.status)throw e;res.status(e.status).send(await render(req,note('bad',e.message)));}};
  account.post(url+'/start',limit('kyc-start',10,60,r=>r.customer.id),act(req=>v.startCase(req.customer.id,req.body.document_type,req.body.consent)));
  account.post(url+'/:id/submit',limit('kyc-submit',10,60,r=>r.customer.id),act(req=>v.submitCase(req.customer.id,req.params.id)));
  account.post(url+'/:id/upload/:kind',limit('kyc-upload',24,60,r=>r.customer.id),express.raw({type:'application/octet-stream',limit:v.MAX_UPLOAD}), (req,res)=>{
    try {res.json(v.storeEvidence(req.customer.id,req.params.id,req.params.kind,req.body));}catch(e){return error(res,e);}
  });
  account.get(url+'/evidence/:id',limit('kyc-download',40,60,r=>r.customer.id),(req,res)=>{
    try {const e=v.customerEvidence(req.customer.id,req.params.id);audit(null,'Customer retrieved verification evidence',req.params.id);return evidenceDownload(res,e);}catch(e){return error(res,e);}
  });

  const sandbox='/account/sandbox';
  const guard=(_req,res,next)=>s.sandboxEnabled()?next():res.sendStatus(404);
  const screen=(req,msg='')=>tabs(req,'Sandbox wallet',h`
    ${card('Simulation only',h`<p>No real money, blockchain address, payment or transfer is involved. All balances below are fictional test credits. This page cannot run in production.</p><p><a href="/account/sandbox/products">Rehearse investments and loans</a> · <a href="/account/sandbox/documents">Test documents</a></p>`)}
    ${card('Test balances',h`<ul class="list">${s.wallet(req.customer.id).map(a=>h`<li>${a.asset} — ${a.bucket}: ${a.amount}</li>`)}</ul>`)}
    ${card('Create a simulated request',h`<form method="post" class="form"><input type="hidden" name="id" value="${randomUUID()}"><label>Action<select name="kind"><option value="deposit">Test deposit</option><option value="withdrawal">Test withdrawal</option></select></label><label>Asset and network<select name="asset">${Object.keys(s.ASSETS).map(a=>h`<option>${a}</option>`)}</select></label><label>Amount<input name="amount" required inputmode="decimal"></label><button class="btn">Create test request</button></form>`)}
    ${card('Test requests',h`<ul class="list">${s.customerRequests(req.customer.id).map(r=>h`<li>${r.kind} · ${s.fromAtomic(r.asset,r.atomic_amount)} ${r.asset} · ${r.status}</li>`)}</ul>`)}`,msg);
  account.get(sandbox,guard,(req,res)=>res.send(screen(req)));
  account.post(sandbox,guard,limit('sandbox-request',30,60,r=>r.customer.id),(req,res)=>catchPage(res,m=>screen(req,m),()=>{
    s.createRequest(req.customer.id,req.body.kind,req.body.asset,req.body.amount,req.body.id);res.redirect(sandbox);
  }));
}
export function platformAdmin(admin,show) {
  adminProducts(admin,show);
  adminDocuments(admin,show);
  const url='/verification';
  const screen=(req,msg='')=>show(req,'Legal identity review',card('Cases',v.verificationEnabled()?h`<ul class="list">${v.queue(req.admin.id).map(c=>h`<li><a href="/admin/verification/${c.id}">${c.name} — ${c.status}</a><span>${c.updated}</span></li>`)}</ul>`:h`<p>Verification is disabled. Configure the dedicated encryption key and approved privacy and retention process before enabling.</p>`),msg);
  admin.get(url,legal,(req,res)=>res.send(screen(req)));
  admin.get(url+'/evidence/:id',legal,limit('legal-download',120,60,r=>r.admin.id),(req,res)=>{
    try{const e=v.legalEvidence(req.admin.id,req.params.id);audit(req.admin,'Downloaded verification evidence',req.params.id);return evidenceDownload(res,e);}catch(e){return error(res,e);}
  });
  admin.get(url+'/:id',legal,(req,res)=>{
    try {
      const {c,files,reviews}=v.reviewDetails(req.admin.id,req.params.id);
      audit(req.admin,'Opened identity case',c.id);
      res.send(show(req,'Identity review',h`${card('Case',h`<p>${c.name} · ${c.email} · ${c.country}</p><p>${c.document_type} · ${c.status}</p><p>Consent: ${c.consent_version} on ${c.consent_at}</p>`)}
      ${card('Evidence',h`<p>Download only to an approved review workstation. Images are untrusted files; do not forward them to AI or other services.</p><ul class="list">${files.map(f=>h`<li><a href="/admin/verification/evidence/${f.id}">${v.KINDS[f.kind]} — revision ${f.revision}</a></li>`)}</ul>`)}
      ${card('Decisions',h`<ul class="list">${reviews.map(r=>h`<li>${r.created}: ${r.decision} — reviewer ${r.reviewer_id} — ${r.customer_message}</li>`)}</ul>`)}
      ${c.status==='submitted'&&card('Manual legal decision',h`<form class="form" method="post"><fieldset><legend>Complete each check before approving</legend>${Object.entries(v.CHECKS).map(([k,label])=>h`<label class="check"><input type="checkbox" name="checks" value="${k}"> ${label}</label>`)}</fieldset><label>Decision<select name="decision"><option value="changes">Request changes</option><option value="rejected">Reject</option><option value="approved">Approve</option></select></label><label>Customer-facing explanation<textarea name="message" maxlength="1000"></textarea></label><button class="btn">Record decision</button></form>`)}`));
    }catch(e){return error(res,e);}
  });
  admin.post(url+'/:id',legal,limit('legal-review',30,60,r=>r.admin.id),(req,res)=>{
    try{const checks=[req.body.checks||[]].flat();const c=v.decideCase(req.admin.id,req.params.id,req.body.decision,checks,req.body.message||'');audit(req.admin,'Recorded identity decision',c.id+': '+c.status);res.redirect('/admin/verification/'+c.id);}catch(e){return error(res,e);}
  });
  const guard=(_req,res,next)=>s.sandboxEnabled()?next():res.sendStatus(404);
  const sandbox='/sandbox';
  const moneyScreen=(req,msg='')=>show(req,'Sandbox finance',h`${card('Simulations only',h`<p>Two distinct reviewers are required to settle a test request. Settlement does not send funds.</p><p><a href="/admin/sandbox/products">Review simulated investments and loans</a> · <a href="/admin/sandbox/documents">Test documents</a></p>`)}
  ${card('Requests',h`<ul class="list">${s.staffRequests().map(r=>h`<li><div><strong>${r.kind} · ${s.fromAtomic(r.asset,r.atomic_amount)} ${r.asset}</strong><p>Customer ${r.customer_id} · ${r.status}</p>${['requested','held','approved'].includes(r.status)&&h`<form class="form" method="post" action="/admin/sandbox/${r.id}"><label>Action<select name="action">${r.status==='approved'?h`<option value="settle">Simulate settlement</option>`:h`<option value="approve">Approve</option>`}<option value="reject">Reject</option></select></label><button class="btn">Apply</button></form>`}</div></li>`)}</ul>`)}`,msg);
  admin.get(sandbox,guard,need('sandbox_money'),(req,res)=>res.send(moneyScreen(req)));
  admin.post(sandbox+'/:id',guard,need('sandbox_money'),limit('sandbox-review',50,60,r=>r.admin.id),(req,res)=>catchPage(res,m=>moneyScreen(req,m),()=>{
    s.reviewRequest(req.admin.id,req.params.id,req.body.action);res.redirect('/admin/sandbox');
  }));
}
