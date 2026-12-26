import express from 'express';
import QRCode from 'qrcode';
import { h } from './html.js';
import { card } from './panel.js';
import { note, asset } from './views.js';
import { audit, setting, one } from './db.js';
import { releaseReview } from './release-review.js';
import { SITE_URL } from './env.js';
import { limit, need } from './auth.js';
import { sandboxEnabled } from './platform-ledger.js';
import { testEnvironment } from './nowpayments-test.js';
import * as v from './verification.js';
import { customerProducts, adminProducts } from './sandbox-products-web.js';
import { customerDocuments, adminDocuments } from './sandbox-documents-web.js';
import { customerWallet, adminWallet } from './sandbox-wallet-web.js';
import { customerReports, adminReports } from './sandbox-reports-web.js';
import { customerCompany, adminCompany } from './sandbox-company-web.js';
import { adminCRM } from './sandbox-crm-web.js';
import { moneyAdmin } from './money-web.js';
import { investAdmin } from './invest-web.js';
import { loanAdmin } from './loans-web.js';
import { adminProviderTest } from './nowpayments-test-web.js';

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
export function platformCustomer(account,tabs) {
  customerProducts(account,tabs);
  customerDocuments(account,tabs);
  customerWallet(account,tabs);
  customerReports(account,tabs);
  customerCompany(account,tabs);
  const url='/account/verification';
  const render=async(req,msg='')=>{
    if(!v.verificationEnabled()) return tabs(req,'Identity verification',card('Not open yet',h`<p>Do not send identity documents through email or chat. This fictional workflow is unavailable outside sandbox mode.</p>`),msg);
    if(!req.customer.verified||!req.customer.totp) return tabs(req,'Identity verification',card('Secure your account first',h`<p>Confirm your email and turn on two-step login before uploading identity documents.</p><a href="/account/settings">Account settings</a>`),msg);
    if(req.customer.kind!=='person') return tabs(req,'Identity verification',card('Company accounts',h`<p>Company verification is available as a fictional company rehearsal. <a href="/account/sandbox/company">Open company rehearsal</a>.</p>`),msg);
    const c=v.currentCase(req.customer.id);
    const qr=await QRCode.toDataURL(SITE_URL+url,{width:180,margin:2});
    const phone=card('Continue on your phone',h`<img class="qr" width="180" height="180" alt="QR code to the verification page" src="${qr}"><p>Scan using your phone camera, sign in to the same account and photograph fictional test documents. The QR code contains no password or personal information.</p><p>Return here and refresh to see your uploaded evidence.</p>`);
    if(!c||c.status==='rejected') return tabs(req,'Identity verification',h`<div class="grid2">${card(c?'Start a new case':'Start verification',h`${c&&h`<p>Previous decision: ${v.customerDecisions(c.id)[0]?.customer_message}</p>`}<form method="post" class="form" action="${url}/start"><label>Document type <select required name="document_type"><option value="passport">Passport</option><option value="national_id">National identity card</option><option value="driver_license">Driver licence</option></select></label><p>Sandbox only: submit fictional sample images, never actual identity documents or selfies. Evidence is stored encrypted for authorized legal review. It is not sent to a verification provider or AI. Review our <a href="/privacy">privacy notice</a>. Approval does not open financial services.</p><label class="check"><input type="checkbox" name="consent" required value="${v.CONSENT_VERSION}"> I acknowledge this is a synthetic identity rehearsal and will submit only fictional examples.</label><button class="btn">Start</button></form>`)}${phone}</div>`,msg);
    const files=v.uploaded(c.id), decisions=v.customerDecisions(c.id), editable=['draft','changes'].includes(c.status);
    const kinds=Object.entries(v.KINDS).filter(([k])=>k!=='id_back'||c.document_type!=='passport');
    return tabs(req,'Identity verification',h`<div class="grid2"><div>${card('Case status',h`<p><strong>${c.status}</strong></p>${decisions.map(d=>h`<p>${d.created}: ${d.decision} — ${d.customer_message}</p>`)}${c.status==='submitted'&&h`<p>Waiting for the legal team to review a fictional test case. No automatic approval is performed.</p>`}`)}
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

}
export function platformAdmin(admin,show) {
  moneyAdmin(admin,show);
  investAdmin(admin,show);
  loanAdmin(admin,show);
  adminProducts(admin,show);
  adminDocuments(admin,show);
  adminWallet(admin,show);
  adminReports(admin,show);
  adminCompany(admin,show);
  adminCRM(admin,show);
  adminProviderTest(admin,show);
  // Show the actual availability of the modules without opening any services.
  admin.get('/platform-status',need('super'),(req,res)=>{
    if(!req.admin?.totp||setting('admin_2fa')==='0')return res.status(403).send('Two-step login required.');
    const sandbox=sandboxEnabled();
    const modules=[
      ['Crypto wallet and reconciliation','/admin/sandbox'],
      ['Investment and loan review','/admin/sandbox/products'],
      ['Documents and agreements','/admin/sandbox/documents'],
      ['Statements and reconciliation','/admin/sandbox/reconciliation'],
      ['Company verification','/admin/sandbox/company'],
      ['Outreach rehearsal','/admin/sandbox/crm']
    ];
    res.send(show(req,'Platform availability',h`
      ${card('Administrator access',h`<p>Enabled administrators without two-step enrolment: ${one("SELECT count(*) n FROM admins WHERE disabled=0 AND (totp IS NULL OR totp='')").n}</p><p>Unexpired administrator setup links: ${one("SELECT count(*) n FROM tokens WHERE purpose='invite' AND expires>?",Date.now()).n}</p><p>Issuing a replacement link invalidates the previous link for that account.</p>`)}
      ${card('Release checklist',h`<p>These items require production review. This list does not measure live service health.</p><ol>${releaseReview.map(([title,detail])=>h`<li><strong>${title}</strong><p>${detail}</p></li>`)}</ol>`)}
      ${card('Payment gateway',h`<p>Official NOWPayments test API: ${testEnvironment()?h`<a href="/admin/sandbox/nowpayments">Configure or run provider tests</a>`:'Unavailable on this instance'}. Live payment collection is disabled.</p>`)}
      ${card('Identity verification',h`<p>${v.verificationEnabled()?h`Fictional evidence only. <a href="/admin/verification">Designated legal reviewers</a>.`:'Not open. Real identity evidence must not be uploaded.'}</p>`)}
      ${card('Development modules',h`<ul class="list">${modules.map(([name,url])=>h`<li><strong>${name}</strong><p>${sandbox?h`<a href="${url}">Open internal rehearsal</a> (fictional records only)`:'Not open on this site. Internal development workflow only.'}</p></li>`)}</ul>`)}
      ${card('Customer access',h`<p>Customer deposits, withdrawals and investment services are switched on under <a href="/admin/money">Deposits and withdrawals</a>. Investments and loans are not open.</p>`)}
    `));
  });
  const url='/verification';
  const screen=(req,msg='')=>show(req,'Legal identity review',card('Cases',v.verificationEnabled()?h`<p><a href="/admin/sandbox/company">Fictional company review</a></p><ul class="list">${v.queue(req.admin.id).map(c=>h`<li><a href="/admin/verification/${c.id}">${c.name} — ${c.status}</a><span>${c.updated}</span></li>`)}</ul>`:h`<p>Verification is disabled. The identity rehearsal requires sandbox mode and its dedicated test encryption key.</p>`),msg);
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
      ${c.status==='approved'&&card('Fictional rescreen',h`<form method="post" action="/admin/verification/${c.id}/rescreen"><button class="btn">Reopen for test rescreen</button></form>`)}${c.status==='submitted'&&card('Manual legal decision',h`<form class="form" method="post"><fieldset><legend>Complete each check before approving</legend>${Object.entries(v.CHECKS).map(([k,label])=>h`<label class="check"><input type="checkbox" name="checks" value="${k}"> ${label}</label>`)}</fieldset><label>Decision<select name="decision"><option value="changes">Request changes</option><option value="rejected">Reject</option><option value="approved">Approve</option></select></label><label>Customer-facing explanation<textarea name="message" maxlength="1000"></textarea></label><button class="btn">Record decision</button></form>`)}`));
    }catch(e){return error(res,e);}
  });
  admin.post(url+'/:id/rescreen',legal,limit('legal-rescreen',20,60,r=>r.admin.id),(req,res)=>{
    try{const c=v.requestRescreen(req.admin.id,req.params.id);audit(req.admin,'Reopened fictional identity case',c.id);res.redirect('/admin/verification/'+c.id);}catch(e){return error(res,e);}
  });
  admin.post(url+'/:id',legal,limit('legal-review',30,60,r=>r.admin.id),(req,res)=>{
    try{const checks=[req.body.checks||[]].flat();const c=v.decideCase(req.admin.id,req.params.id,req.body.decision,checks,req.body.message||'');audit(req.admin,'Recorded identity decision',c.id+': '+c.status);res.redirect('/admin/verification/'+c.id);}catch(e){return error(res,e);}
  });
}
