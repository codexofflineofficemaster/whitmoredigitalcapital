import { randomUUID } from 'node:crypto';
import { h } from './html.js';
import { card } from './panel.js';
import { note } from './views.js';
import { need,limit } from './auth.js';
import * as s from './platform-ledger.js';
const guard=(_req,res,next)=>s.sandboxEnabled()?next():res.sendStatus(404);
const assets=()=>h`<label>Asset and network<select name="asset">${Object.keys(s.ASSETS).map(a=>h`<option>${a}</option>`)}</select></label>`;
const amount=(asset,n)=>s.fromAtomic(asset,n)+' '+asset;
const action=(render,fn,redirect)=>(req,res)=>{
  try {fn(req);res.redirect(redirect);}
  catch(e){if(!e.status)throw e;res.status(e.status).send(render(req,note('bad',e.message)));}
};
export function customerProducts(account,tabs){
  const url='/account/sandbox/products';
  const screen=(req,msg='')=>{const invest=s.signedProductAgreement(req.customer.id,'investment'),loanTerms=s.signedProductAgreement(req.customer.id,'loan'),individual=s.individualFixtureReady(req.customer.id);return tabs(req,'Sandbox investments and loans',h`
  ${card('Simulated products only',h`<p>These workflows are not offers of investments or loans. No real money is accepted. Company product approval is not part of the company wallet rehearsal. Investment results are manually entered test scenarios, not actual performance. The loan example uses one asset, a fictional 50% collateral limit, and no interest or fees.</p><a href="/account/sandbox">Sandbox wallet</a>`)}
  <div id="invest"></div>${card('Open simulated investment',individual&&invest?h`<form class="form" method="post" action="${url}/invest"><input type="hidden" name="id" value="${randomUUID()}"><input type="hidden" name="signature_id" value="${invest.signature_id}"><p>Test agreement: ${invest.title} v${invest.version}</p>${assets()}<label>Test principal<input name="amount" inputmode="decimal" required></label><label>Test term<select name="months"><option>3</option><option>6</option><option>12</option><option>24</option></select> months</label><button class="btn">Reserve test principal</button></form>`:h`<p>Individual test accounts need approved fictional identity review and must sign the current fictional investment terms. <a href="/account/sandbox/documents">Test documents</a></p>`)}
  ${card('Test investment positions',h`<ul class="list">${s.positions(req.customer.id).map(p=>h`<li><div><strong>${amount(p.asset,p.principal)} · ${p.status}</strong><p>Maturity: ${p.maturity.slice(0,10)}${p.result!==null?h` · Test result: ${amount(p.asset,p.result)}`:''}</p></div></li>`)}</ul>`)}
  <div id="loan"></div>${card('Request simulated loan',individual&&loanTerms?h`<form class="form" method="post" action="${url}/loan"><input type="hidden" name="id" value="${randomUUID()}"><input type="hidden" name="signature_id" value="${loanTerms.signature_id}"><p>Test agreement: ${loanTerms.title} v${loanTerms.version}</p>${assets()}<label>Test principal<input name="principal" inputmode="decimal" required></label><label>Test collateral<input name="collateral" inputmode="decimal" required></label><button class="btn">Reserve test collateral</button></form>`:h`<p>Individual test accounts need approved fictional identity review and must sign the current fictional loan terms. <a href="/account/sandbox/documents">Test documents</a></p>`)}
  ${card('Test loan positions',h`<ul class="list">${s.loanHealth(req.customer.id).map(l=>h`<li><div><strong>${amount(l.asset,l.principal)} · ${l.status}</strong><p>Collateral: ${amount(l.asset,l.collateral)} · Repaid: ${amount(l.asset,l.repaid)}</p>${l.due_at&&h`<p>Fictional principal due: ${l.due_at.slice(0,10)} · ${l.status==='active'&&l.due_at<new Date().toISOString()?'Overdue in test':'No automatic collection'}</p>`}${l.latest_outcome&&h`<p>Latest test health scenario: ${l.latest_outcome}</p>`}${l.status==='active'&&h`<form class="form" method="post" action="${url}/loan/${l.id}/repay"><input name="id" type="hidden" value="${randomUUID()}"><label>Repay test principal<input name="amount" inputmode="decimal" required></label><button class="btn">Simulate repayment</button></form>`}</div></li>`)}</ul>`)}`,msg);};
  account.get(url,guard,(req,res)=>res.send(screen(req)));
  const throttle=limit('sandbox-product',30,60,r=>r.customer.id);
  account.post(url+'/invest',guard,throttle,action(screen,r=>s.openInvestment(r.customer.id,r.body.asset,r.body.amount,Number(r.body.months),r.body.id,r.body.signature_id,true),url));
  account.post(url+'/loan',guard,throttle,action(screen,r=>s.requestLoan(r.customer.id,r.body.asset,r.body.principal,r.body.collateral,r.body.id,r.body.signature_id,true),url));
  account.post(url+'/loan/:id/repay',guard,throttle,action(screen,r=>s.repayLoan(r.customer.id,r.params.id,r.body.amount,r.body.id),url));
}
export function adminProducts(admin,show){
  const url='/sandbox/products',target='/admin'+url;
  const screen=(req,msg='')=>show(req,'Sandbox product review',h`
  ${card('Simulation only',h`<p>All balances and results are fictional. Two distinct staff members approve settlement or disbursement. No funds leave or enter the application.</p><a href="/admin/sandbox">Sandbox finance</a>`)}
  ${card('Investment positions',h`<ul class="list">${s.positions().map(p=>h`<li><div><strong>Customer ${p.customer_id}: ${amount(p.asset,p.principal)} · ${p.status}</strong><p>Maturity: ${p.maturity.slice(0,10)}${p.result!==null?h` · Simulated result: ${amount(p.asset,p.result)}`:''}</p>${p.status==='active'&&p.maturity<=new Date().toISOString()&&h`<form class="form" method="post" action="${target}/invest/${p.id}/result"><label>Signed result for this test (negative, zero or positive)<input name="result" inputmode="decimal" required></label><button class="btn">Propose test result</button></form>`}${p.status==='result_proposed'&&h`<form method="post" action="${target}/invest/${p.id}/settle"><button class="btn">Settle test position</button></form>`}</div></li>`)}</ul>`)}
  ${card('Loan applications',h`<ul class="list">${s.loanHealth().map(l=>h`<li><div><strong>Customer ${l.customer_id}: ${amount(l.asset,l.principal)} · ${l.status}</strong><p>Collateral: ${amount(l.asset,l.collateral)}</p>${l.due_at&&h`<p>Fictional due date: ${l.due_at.slice(0,10)}</p>`}${l.latest_outcome&&h`<p>Latest test outcome: ${l.latest_outcome}</p>`}${l.status==='active'&&h`<form class="form" method="post" action="${target}/loan/${l.id}/health"><input type="hidden" name="event_id" value="${randomUUID()}"><label>Fictional stress scenario<select name="scenario">${Object.entries(s.LOAN_SCENARIOS).map(([k,t])=>h`<option value="${k}">${t}</option>`)}</select></label><button class="btn">Record test health observation</button></form>`}${['requested','approved'].includes(l.status)&&h`<form class="form" method="post" action="${target}/loan/${l.id}"><label>Action<select name="action">${l.status==='requested'?h`<option value="approve">Approve test</option>`:h`<option value="disburse">Simulate disbursement</option>`}<option value="reject">Reject</option></select></label><button class="btn">Apply</button></form>`}</div></li>`)}</ul>`)}`,msg);
  const perm=need('sandbox_money'),throttle=limit('sandbox-product-review',50,60,r=>r.admin.id);
  admin.get(url,guard,perm,(req,res)=>res.send(screen(req)));
  admin.post(url+'/invest/:id/result',guard,perm,throttle,action(screen,r=>s.proposeResult(r.admin.id,r.params.id,r.body.result),target));
  admin.post(url+'/invest/:id/settle',guard,perm,throttle,action(screen,r=>s.settleInvestment(r.admin.id,r.params.id),target));
  admin.post(url+'/loan/:id/health',guard,perm,throttle,action(screen,r=>s.recordLoanHealth(r.admin.id,r.params.id,r.body.scenario,r.body.event_id),target));
  admin.post(url+'/loan/:id',guard,perm,throttle,action(screen,r=>s.reviewLoan(r.admin.id,r.params.id,r.body.action),target));
}
