import { h } from './html.js';
import { card } from './panel.js';
import { note } from './views.js';
import { need,limit } from './auth.js';
import { sandboxEnabled } from './platform-ledger.js';
import * as d from './sandbox-documents.js';
const guard=(_req,res,next)=>sandboxEnabled()?next():res.sendStatus(404);
export function customerDocuments(account,tabs){
 const url='/account/sandbox/documents';
 const screen=(req,msg='')=>{
  if(!req.customer.verified||!req.customer.totp)return tabs(req,'Sandbox documents',card('Secure your account',h`<p>Verify your email and enable two-step login before rehearsing test signatures.</p>`),msg);
  return tabs(req,'Sandbox documents',h`${card('Test documents only',h`<p>No document here is a legal contract or a financial offer. Signatures are recorded only to rehearse the workflow.</p><p><a href="/account/sandbox">Sandbox wallet</a></p>`)}
  ${d.documentsFor(req.customer.id).map(doc=>card(doc.title,h`<p>Version ${doc.version} · ${doc.signed?'Test signature recorded':'Not signed'}</p><pre class="sandbox-document-body">${doc.body}</pre><p>SHA-256: <code>${doc.digest}</code></p>${!doc.signed&&h`<form class="form" method="post" action="${url}/${doc.id}"><input type="hidden" name="digest" value="${doc.digest}"><label>Type your account name<input name="name" required maxlength="120"></label><label class="check"><input type="checkbox" name="agree" value="test-only" required> I acknowledge this is a test-only signature, not a binding agreement.</label><button class="btn">Record test signature</button></form>`}`))}
  ${card('Previously signed versions',h`<ul class="list">${d.signedFor(req.customer.id).map(s=>h`<li><details><summary>${s.title} · v${s.version} · ${s.signed_at}</summary><pre class="sandbox-document-body">${s.body}</pre><p>Digest: ${s.digest}</p></details></li>`)}</ul>`)}`,msg);
 };
 account.get(url,guard,(req,res)=>res.send(screen(req)));
 account.post(url+'/:id',guard,limit('test-sign',20,60,r=>r.customer.id),(req,res)=>{
  try{d.signDocument(req.customer.id,req.params.id,req.body.digest,req.body.name,req.body.agree);res.redirect(url);}
  catch(e){if(!e.status)throw e;res.status(e.status).send(screen(req,note('bad',e.message)));}
 });
}
export function adminDocuments(admin,show){
 const url='/sandbox/documents',target='/admin'+url;
 const screen=(req,msg='')=>show(req,'Sandbox document management',h`${card('Publish a test version',h`<p>Enter fictional rehearsal text only. Republishing an existing code creates a new immutable version. Do not upload real customer information or contracts. Use the reserved fictional document codes investment-terms and loan-terms to rehearse product agreement signing.</p><form class="form" method="post"><label>Document code<input name="slug" required maxlength="60" pattern="[a-z0-9-]+"></label><label>Title<input name="title" required maxlength="160"></label><label>Fictional test text<textarea name="body" required maxlength="20000"></textarea></label><button class="btn">Publish test version</button></form>`)}
 ${card('Latest versions',h`<ul class="list">${d.catalogue().map(doc=>h`<li><details><summary>${doc.title} · v${doc.version}</summary><pre class="sandbox-document-body">${doc.body}</pre><p>Digest: ${doc.digest}</p></details></li>`)}</ul>`)}`,msg);
 admin.get(url,guard,need('sandbox_money'),(req,res)=>res.send(screen(req)));
 admin.post(url,guard,need('sandbox_money'),limit('test-publish',20,60,r=>r.admin.id),(req,res)=>{
  try{d.publish(req.admin.id,req.body.slug,req.body.title,req.body.body);res.redirect(target);}
  catch(e){if(!e.status)throw e;res.status(e.status).send(screen(req,note('bad',e.message)));}
 });
}
