import QRCode from 'qrcode';
import { randomUUID } from 'node:crypto';
import { h } from './html.js';
import { card } from './panel.js';
import { note } from './views.js';
import { need,limit } from './auth.js';
import * as s from './platform-ledger.js';
const guard=(_req,res,next)=>s.sandboxEnabled()?next():res.sendStatus(404);
const display=p=>s.WALLET_FAMILIES[p.family]+' · '+p.asset;
const amount=r=>s.fromAtomic(r.asset,r.atomic_amount)+' '+r.asset;
const attempt=(res,render,fn)=>{try{return fn();}catch(e){if(!e.status)throw e;return res.status(e.status).send(render(note('bad',e.message)));}};
const expired=r=>r.kind==='deposit'&&['waiting','confirming','confirmed'].includes(r.fixture_state)&&r.expires_at<=new Date().toISOString();
const status=r=>expired(r)?'expired':r.reversal_status==='completed'?'reversed':r.fixture_state;
const orderUrl=id=>'/account/sandbox/deposits/'+id;
export function customerWallet(account,tabs){
 const url='/account/sandbox';
 const screen=(req,msg='')=>{
  const profiles=s.walletProfiles(true);
  return tabs(req,'Sandbox wallet',h`
    ${card('Simulation only',h`<p>No real money, blockchain address, payment or transfer is involved. All balances are fictional. Never enter wallet keys, recovery phrases, real addresses or real payment details. The available wallet fixtures are managed by your sandbox administrator.</p><p><a href="${url}/products">Test investments and loans</a> · <a href="${url}/documents">Test documents</a> · <a href="${url}/statement">Test statement</a> · <a href="${url}/company">Company rehearsal</a></p>`)}
    ${card('Test balances',h`<ul class="list">${s.wallet(req.customer.id).map(a=>h`<li>${a.asset} — ${a.bucket}: ${a.amount}</li>`)}</ul>`)}
    ${card('Create a simulated request',req.customer.kind==='company'?h`<p>Company requests need two independent test member approvals. <a href="/account/sandbox/company">Open company rehearsal</a></p>`:!s.individualFixtureReady(req.customer.id)?h`<p>Available wallet fixtures can be viewed, but requests require an approved fictional identity case. <a href="/account/verification">Identity rehearsal</a>.</p><ul class="list">${profiles.map(p=>h`<li>${display(p)}</li>`)}</ul>`:profiles.length?h`<form method="post" class="form"><input type="hidden" name="id" value="${randomUUID()}"><label>Action<select name="kind"><option value="deposit">Test deposit</option><option value="withdrawal" ${req.query.kind==='withdrawal'?h`selected`:''}>Test withdrawal</option></select></label><label>Enabled wallet fixture<select name="profile_id" required>${profiles.map(p=>h`<option value="${p.id}">${display(p)}</option>`)}</select></label><label>Fictional amount<input name="amount" required inputmode="decimal" maxlength="50"></label><button class="btn">Create test request</button></form>`:h`<p>No wallet fixtures are enabled. Ask the sandbox administrator to enable one.</p>`)}
    ${card('Test requests',h`<ul class="list">${s.walletRequestDetails(req.customer.id).map(r=>h`<li><div><strong>${r.kind} · ${amount(r)}</strong><p>${display(r)} · Request: ${r.status} · Payment: ${status(r)}${r.reversal_status&&h` · Reversal: ${r.reversal_status}`}</p><p>Internal reference: <code>${r.fixture_reference}</code></p>${r.kind==='deposit'&&h`<a href="${orderUrl(r.id)}">Open simulated checkout</a>`}<p>This is not an address. Do not send money.</p></div></li>`)}</ul>`)}`,msg);
 };
 account.get(url+'/deposits/:id',guard,limit('local-checkout',60,60,r=>r.customer.id),async(req,res)=>{
  const r=s.walletRequestDetails(req.customer.id).find(row=>row.id===req.params.id&&row.kind==='deposit');
  if(!r)return res.sendStatus(404);
  const qr=status(r)==='waiting'?await QRCode.toDataURL('WHITMORE SIMULATION ONLY / DO NOT PAY / '+r.fixture_reference,{width:200}):null;
  const history=s.walletScenarioHistory(r.id);
  res.send(tabs(req,'Sandbox deposit',h`
    ${card('NOWPayments · Local simulation',h`<p>No real funds. This QR contains only a test reference. Do not send crypto.</p>
    <h2>${amount(r)}</h2><p>${display(r)}</p>
    ${qr&&h`<img src="${qr}" alt="Test reference only" width="200" height="200">`}
    <p><code>${r.fixture_reference}</code></p><p>Payment status · <strong>${status(r)}</strong></p>
    <p>Review · ${r.status}</p><p>Order expiry · ${r.expires_at}</p>
    ${status(r)==='settled'&&h`<p>Credited to the sandbox balance.</p>`}
    <a class="btn" href="${orderUrl(r.id)}">Refresh status</a> <a href="${url}">Wallet</a> · <a href="${url}/statement">Statement</a>`)}
    ${card('Payment history',history.length?h`<ol>${history.map(e=>h`<li>${e.created} · ${e.scenario} → ${e.next_state}</li>`)}</ol>`:h`<p>Waiting for a simulated event.</p>`)}`));
 });
 account.get(url,guard,(req,res)=>res.send(screen(req)));
 account.post(url,guard,limit('sandbox-wallet-request',30,60,r=>r.customer.id),(req,res)=>attempt(res,m=>screen(req,m),()=>{
  s.createWalletRequest(req.customer.id,req.body.kind,req.body.profile_id,req.body.amount,req.body.id);
  res.redirect(req.body.kind==='deposit'?orderUrl(req.body.id):url);
 }));
}
function options(r){
 if(expired(r))return ['expired'];
 if(r.kind==='deposit'){
  if(r.status==='settled'&&r.fixture_state==='settled')return ['reorg'];
  if(!['requested','approved'].includes(r.status))return [];
  if(r.fixture_state==='waiting')return ['observe','underpayment','overpayment','wrong_network','expired'];
  if(r.fixture_state==='confirming')return ['confirm','underpayment','overpayment','wrong_network','expired','reorg'];
  if(r.fixture_state==='confirmed')return ['reorg','expired'];
 }
 if(r.kind==='withdrawal'&&r.status==='approved'&&r.fixture_state==='payout_ready')return ['payout_ok','payout_failed'];
 return [];
}
function reviewOptions(r){
 if(expired(r))return ['reject'];
 if(!['requested','held','approved'].includes(r.status))return [];
 if(r.fixture_state==='payout_complete')return r.status==='approved'?['settle']:[];
 const list=['reject'];
 if(r.status==='approved'&&r.fixture_state==='confirmed')list.unshift('settle');
 else if(r.status!=='approved'&&['confirmed','payout_ready'].includes(r.fixture_state))list.unshift('approve');
 return list;
}
export function adminWallet(admin,show){
 const url='/sandbox',target='/admin'+url;
 const screen=(req,msg='')=>show(req,'Sandbox finance',h`
 ${card('Simulation only',h`<p>Wallet profiles are test fixtures, not connected wallets. There are no real wallet addresses or provider credentials. All transactions are fictional.</p><p><a href="${target}/products">Review investments and loans</a> · <a href="${target}/documents">Test documents</a> · <a href="${target}/reconciliation">Reconciliation</a> · <a href="${target}/nowpayments">NOWPayments provider test</a></p>`)}
 ${card('Wallet availability',h`<form class="form" method="post" action="${target}/wallets"><label>Wallet family<select name="family">${Object.entries(s.WALLET_FAMILIES).map(([k,t])=>h`<option value="${k}">${t}</option>`)}</select></label><label>Asset and network<select name="asset">${Object.keys(s.ASSETS).map(a=>h`<option>${a}</option>`)}</select></label><button class="btn">Create disabled fixture</button></form>
 <ul class="list">${s.walletProfiles().map(p=>h`<li><div><strong>${display(p)} · ${p.enabled?'Enabled':'Disabled'}</strong><form method="post" action="${target}/wallets/${p.id}/availability"><input type="hidden" name="enabled" value="${p.enabled?'0':'1'}"><button class="btn small plain">${p.enabled?'Disable':'Enable'} test option</button></form></div></li>`)}</ul>`)}
 ${card('Local simulation · Requests and review',h`<ul class="list">${s.walletRequestDetails().map(r=>h`<li><div><strong>${r.kind} · ${amount(r)}</strong><p>Customer ${r.customer_id} · ${display(r)} · ${r.status} · ${r.fixture_state}${r.reversal_status&&h` · Reversal: ${r.reversal_status}`}</p><p><code>${r.fixture_reference}</code></p>
 ${options(r).length?h`<form class="form" method="post" action="${target}/wallets/requests/${r.id}/scenario"><input type="hidden" name="event_id" value="${randomUUID()}"><label>Local payment event<select name="scenario">${options(r).map(x=>h`<option value="${x}">${s.SCENARIOS[x]}</option>`)}</select></label><button class="btn small">Simulate event</button></form>`:''}
 ${reviewOptions(r).length?h`<form class="form" method="post" action="${target}/wallets/requests/${r.id}/review"><label>Review action<select name="action">${reviewOptions(r).map(x=>h`<option value="${x}">${x==='settle'?'Settle simulation':x==='approve'?'Approve fixture':'Reject and release test hold'}</option>`)}</select></label><button class="btn small">Record decision</button></form>`:''}
 ${r.fixture_state==='post_settlement_exception'&&!r.reversal_status&&h`<form method="post" action="${target}/wallets/requests/${r.id}/reversal/propose"><button class="btn small">Propose compensating test reversal</button></form>`}${r.reversal_status==='proposed'&&h`<form method="post" action="${target}/wallets/requests/${r.id}/reversal/complete"><button class="btn small">Complete test reversal</button></form>`}<details><summary>Scenario history</summary><ul>${s.walletScenarioHistory(r.id).map(e=>h`<li>${e.created} · ${e.scenario}: ${e.prior_state} → ${e.next_state}</li>`)}</ul></details>
 </div></li>`)}</ul>`)}`,msg);
 const perm=need('sandbox_money'),throttle=limit('sandbox-wallet-staff',70,60,r=>r.admin.id);
 const action=fn=>(req,res)=>attempt(res,m=>screen(req,m),()=>{fn(req);res.redirect(target);});
 admin.get(url,guard,perm,(req,res)=>res.send(screen(req)));
 admin.post(url+'/wallets',guard,perm,throttle,action(r=>s.createWalletProfile(r.admin.id,r.body.family,r.body.asset)));
 admin.post(url+'/wallets/:id/availability',guard,perm,throttle,action(r=>{
  if(!['0','1'].includes(r.body.enabled)){const e=new Error('Invalid availability value');e.status=400;throw e;}
  s.setWalletEnabled(r.admin.id,r.params.id,r.body.enabled==='1');
 }));
 admin.post(url+'/wallets/requests/:id/scenario',guard,perm,throttle,action(r=>s.applyWalletScenario(r.admin.id,r.params.id,r.body.scenario,r.body.event_id)));
 admin.post(url+'/wallets/requests/:id/reversal/propose',guard,perm,throttle,action(r=>s.proposeWalletReversal(r.admin.id,r.params.id)));
 admin.post(url+'/wallets/requests/:id/reversal/complete',guard,perm,throttle,action(r=>s.completeWalletReversal(r.admin.id,r.params.id)));
 admin.post(url+'/wallets/requests/:id/review',guard,perm,throttle,action(r=>s.reviewRequest(r.admin.id,r.params.id,r.body.action,true)));
}
