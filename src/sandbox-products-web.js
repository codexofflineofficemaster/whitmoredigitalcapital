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
  const screen=(req,msg='')=>tabs(req,'Sandbox investments and loans',h`
  ${card('Simulated products only',h`<p>These workflows are not offers of investments or loans. No real money is accepted. Company product approval is not part of the company wallet rehearsal. Investment results are manually entered test scenarios, not actual performance. The loan example uses one asset, a fictional 50% collateral limit, and no interest or fees.</p><a href="/account/sandbox">Sandbox wallet</a>`)}
  ${card('Open simulated investment',h`<form class="form" method="post" action="${url}/invest"><input type="hidden" name="id" value="${randomUUID()}">${assets()}<label>Test principal<input name="amount" inputmode="decimal" required></label><label>Test term<select name="months"><option>3</option><option>6</option><option>12</option><option>24</option></select> months</label><button class="btn">Reserve test principal</button></form>`)}
  ${card('Test investment positions',h`<ul class="list">${s.positions(req.customer.id).map(p=>h`<li><div><strong>${amount(p.asset,p.principal)} · ${p.status}</strong><p>Maturity: ${p.maturity.slice(0,10)}${p.result!==null?h` · Test result: ${amount(p.asset,p.result)}`:''}</p></div></li>`)}</ul>`)}
  ${card('Request simulated loan',h`<form class="form" method="post" action="${url}/loan"><input type="hidden" name="id" value="${randomUUID()}">${assets()}<label>Test principal<input name="principal" inputmode="decimal" required></label><label>Test collateral<input name="collateral" inputmode="decimal" required></label><button class="btn">Reserve test collateral</button></form>`)}
  ${card('Test loan positions',h`<ul class="list">${s.loans(req.customer.id).map(l=>h`<li><div><strong>${amount(l.asset,l.principal)} · ${l.status}</strong><p>Collateral: ${amount(l.asset,l.collateral)} · Repaid: ${amount(l.asset,l.repaid)}</p>${l.status==='active'&&h`<form class="form" method="post" action="${url}/loan/${l.id}/repay"><input name="id" type="hidden" value="${randomUUID()}"><label>Repay test principal<input name="amount" inputmode="decimal" required></label><button class="btn">Simulate repayment</button></form>`}</div></li>`)}</ul>`)}`,msg);
  account.get(url,guard,(req,res)=>res.send(screen(req)));
  const throttle=limit('sandbox-product',30,60,r=>r.customer.id);
  account.post(url+'/invest',guard,throttle,action(screen,r=>s.openInvestment(r.customer.id,r.body.asset,r.body.amount,Number(r.body.months),r.body.id),url));
  account.post(url+'/loan',guard,throttle,action(screen,r=>s.requestLoan(r.customer.id,r.body.asset,r.body.principal,r.body.collateral,r.body.id),url));
  account.post(url+'/loan/:id/repay',guard,throttle,action(screen,r=>s.repayLoan(r.customer.id,r.params.id,r.body.amount,r.body.id),url));
}
export function adminProducts(admin,show){
  const url='/sandbox/products',target='/admin'+url;
  const screen=(req,msg='')=>show(req,'Sandbox product review',h`
  ${card('Simulation only',h`<p>All balances and results are fictional. Two distinct staff members approve settlement or disbursement. No funds leave or enter the application.</p><a href="/admin/sandbox">Sandbox finance</a>`)}
  ${card('Investment positions',h`<ul class="list">${s.positions().map(p=>h`<li><div><strong>Customer ${p.customer_id}: ${amount(p.asset,p.principal)} · ${p.status}</strong><p>Maturity: ${p.maturity.slice(0,10)}${p.result!==null?h` · Simulated result: ${amount(p.asset,p.result)}`:''}</p>${p.status==='active'&&p.maturity<=new Date().toISOString()&&h`<form class="form" method="post" action="${target}/invest/${p.id}/result"><label>Signed result for this test (negative, zero or positive)<input name="result" inputmode="decimal" required></label><button class="btn">Propose test result</button></form>`}${p.status==='result_proposed'&&h`<form method="post" action="${target}/invest/${p.id}/settle"><button class="btn">Settle test position</button></form>`}</div></li>`)}</ul>`)}
  ${card('Loan applications',h`<ul class="list">${s.loans().map(l=>h`<li><div><strong>Customer ${l.customer_id}: ${amount(l.asset,l.principal)} · ${l.status}</strong><p>Collateral: ${amount(l.asset,l.collateral)}</p>${['requested','approved'].includes(l.status)&&h`<form class="form" method="post" action="${target}/loan/${l.id}"><label>Action<select name="action">${l.status==='requested'?h`<option value="approve">Approve test</option>`:h`<option value="disburse">Simulate disbursement</option>`}<option value="reject">Reject</option></select></label><button class="btn">Apply</button></form>`}</div></li>`)}</ul>`)}`,msg);
  const perm=need('sandbox_money'),throttle=limit('sandbox-product-review',50,60,r=>r.admin.id);
  admin.get(url,guard,perm,(req,res)=>res.send(screen(req)));
  admin.post(url+'/invest/:id/result',guard,perm,throttle,action(screen,r=>s.proposeResult(r.admin.id,r.params.id,r.body.result),target));
  admin.post(url+'/invest/:id/settle',guard,perm,throttle,action(screen,r=>s.settleInvestment(r.admin.id,r.params.id),target));
  admin.post(url+'/loan/:id',guard,perm,throttle,action(screen,r=>s.reviewLoan(r.admin.id,r.params.id,r.body.action),target));
}
