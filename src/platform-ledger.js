/** Strictly simulated money. This module has no network or signing capability. */
import { randomUUID, createHash } from 'node:crypto';
import { db, one, all, run, now } from './db.js';
import { PROD } from './env.js';
import { verificationEnabled } from './verification.js';

export const sandboxEnabled = () => process.env.WHITMORE_SANDBOX === '1';
export const ASSETS = Object.freeze({
  'BTC:bitcoin': 8, 'BCH:bitcoincash': 8, 'ETH:ethereum': 18,
  'USDT:ethereum': 6, 'USDC:ethereum': 6, 'USDT:tron': 6,
  'SOL:solana': 9, 'LTC:litecoin': 8, 'DOGE:dogecoin': 8,
});
const fail = (message) => { const e = new Error(message); e.status = 400; throw e; };
const enabled = () => { if (!sandboxEnabled()) fail('Sandbox is disabled'); };
const assertAsset = (asset) => { if (!Object.hasOwn(ASSETS, asset)) fail('Unknown asset and network'); };
const integer = (v) => {
  if (typeof v !== 'string' || !/^-?(0|[1-9]\d{0,59})$/.test(v) || v === '-0') fail('Invalid atomic amount');
  return BigInt(v);
};
export function toAtomic(asset, amount) {
  assertAsset(asset);
  if (typeof amount !== 'string' || !/^(0|[1-9]\d{0,29})(\.\d+)?$/.test(amount)) fail('Enter a positive decimal amount');
  const [whole, fraction = ''] = amount.split('.');
  const scale = ASSETS[asset];
  if (fraction.length > scale) fail('Too many decimal places for this asset');
  const n = BigInt(whole + fraction.padEnd(scale, '0'));
  if (n <= 0n) fail('Amount must be greater than zero');
  return n.toString();
}
export function fromAtomic(asset, amount) {
  assertAsset(asset);
  const n = integer(amount), abs = (n < 0n ? -n : n).toString().padStart(ASSETS[asset]+1,'0');
  const decimals = ASSETS[asset], tail = abs.slice(-decimals).replace(/0+$/, '');
  return (n < 0n ? '-' : '') + abs.slice(0,-decimals) + (tail ? '.' + tail : '');
}
function atomic(fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const result = fn(); db.exec('COMMIT'); return result; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}
function account(owner, asset, bucket) {
  assertAsset(asset);
  const existing = one('SELECT id FROM sandbox_accounts WHERE owner_id IS ? AND asset=? AND bucket=?', owner, asset, bucket);
  if (existing) return existing.id;
  const id = randomUUID();
  run('INSERT INTO sandbox_accounts VALUES(?,?,?,?)', id, owner, asset, bucket);
  return id;
}
function balance(id) {
  return all('SELECT delta FROM sandbox_entries e JOIN sandbox_journal j ON j.id=e.journal_id WHERE e.account_id=? AND j.posted=1', id)
    .reduce((sum, x) => sum + integer(x.delta), 0n);
}
function postInside(kind, reference, key, entries) {
  if (entries.length < 2 || entries.length > 100) fail('Need at least two ledger lines');
  const lines = entries.map(([id, delta]) => ({ id, delta: integer(delta).toString() })).sort((a,b) => a.id.localeCompare(b.id));
  if (new Set(lines.map(l => l.id)).size !== lines.length || lines.some(l => l.delta === '0')) fail('Duplicate or zero ledger line');
  const fingerprint = createHash('sha256').update(JSON.stringify([kind, reference, lines])).digest('hex');
  const previous = one('SELECT * FROM sandbox_journal WHERE idempotency=?', key);
  if (previous) {
    if (previous.fingerprint !== fingerprint || !previous.posted) fail('Conflicting idempotency key');
    return previous.id;
  }
  const totals = new Map();
  for (const line of lines) {
    const a = one('SELECT * FROM sandbox_accounts WHERE id=?', line.id);
    if (!a) fail('Unknown ledger account');
    const delta = integer(line.delta);
    totals.set(a.asset, (totals.get(a.asset) || 0n) + delta);
    const next = balance(a.id) + delta;
    integer(next.toString());
    if (a.owner_id !== null && next < 0n) fail('Insufficient sandbox funds');
  }
  if ([...totals.values()].some(n => n !== 0n)) fail('Journal must balance in each asset');
  const id = randomUUID();
  run('INSERT INTO sandbox_journal(id,idempotency,fingerprint,kind,reference,created) VALUES(?,?,?,?,?,?)', id,key,fingerprint,kind,reference,now());
  for (const line of lines) run('INSERT INTO sandbox_entries VALUES(?,?,?)',id,line.id,line.delta);
  run('UPDATE sandbox_journal SET posted=1 WHERE id=?',id);
  return id;
}
const event = (id, actor, action) => run('INSERT INTO sandbox_events VALUES(?,?,?,?,?)',randomUUID(),id,actor,action,now());
const request = (id) => one('SELECT * FROM sandbox_requests WHERE id=?',id);
const activeCustomer = (id) => {
  const c = one('SELECT verified,disabled FROM customers WHERE id=?',id);
  if (!c?.verified || c.disabled) fail('Confirm your email and use an active customer account');
};
export function individualFixtureReady(id){
  if(!sandboxEnabled()||!verificationEnabled())return false;
  const c=one('SELECT kind,verified,totp,disabled FROM customers WHERE id=?',id);
  return !!(c?.kind==='person'&&c.verified&&c.totp&&!c.disabled&&one('SELECT status FROM kyc_cases WHERE customer_id=? ORDER BY created DESC,rowid DESC LIMIT 1',id)?.status==='approved');
}
const requireIndividualFixture=id=>{if(!individualFixtureReady(id))fail('Complete fictional identity review before requesting or approving a test transaction');};
const reviewer = (id) => {
  const a = one('SELECT role,perms,disabled FROM admins WHERE id=?',id);
  if (!a || a.disabled || !(a.role === 'super' || JSON.parse(a.perms).includes('sandbox_money'))) fail('Sandbox finance permission required');
};
// Fixture creation remains available for isolated core tests. HTTP callers use createWalletRequest.
function requestInside(customer,kind,asset,n,id) {
    const old = request(id);
    if (old) {
      if (old.customer_id !== customer || old.kind !== kind || old.asset !== asset || old.atomic_amount !== n) fail('Conflicting request ID');
      return old;
    }
    run('INSERT INTO sandbox_requests(id,customer_id,kind,asset,atomic_amount,status,created,updated) VALUES(?,?,?,?,?,?,?,?)', id,customer,kind,asset,n,kind==='deposit'?'requested':'held',now(),now());
    if (kind === 'withdrawal') postInside('hold',id,id+':hold',[[account(customer,asset,'available'),(-integer(n)).toString()],[account(customer,asset,'held'),n]]);
    event(id,'customer:'+customer,'created');
    return request(id);
}
/** For money.js, which posts provider deposits and manual payouts to this same ledger. */
export const core = { atomic, postInside, account, balance, integer, request, requestInside, event, reviewer, activeCustomer };
export function createRequest(customer, kind, asset, amount, id) {
  enabled(); activeCustomer(customer);
  if (!['deposit','withdrawal'].includes(kind) || !validId(id)) fail('Invalid request');
  const n = toAtomic(asset,amount);
  return atomic(() => requestInside(customer,kind,asset,n,id));
}
const fixtureIntent = id => one('SELECT * FROM sandbox_wallet_intents WHERE request_id=?',id);
/** Staff may simulate deposits and approve withdrawals; second staff member settles them.
 * Settlement NEVER sends a transaction or creates an address. */
export function reviewRequest(admin, id, action, requireFixture=false) {
  enabled(); reviewer(admin);
  if (!['approve','settle','reject'].includes(action)) fail('Invalid action');
  return atomic(() => {
    const r = request(id);
    if (!r) fail('Unknown request');
    const i=fixtureIntent(id);
    if(requireFixture&&!i)fail('Unknown fixture request');
    // Legacy fixtures without an intent exist only for core tests; all web flows require an intent.
    if(i && action!=='reject'){
      if(one('SELECT kind FROM customers WHERE id=?',r.customer_id)?.kind==='company'){
        const c=one('SELECT status,valid_until FROM sandbox_company_cases WHERE company_id=?',r.customer_id);
        if(c?.status!=='approved'||c.valid_until<=now())fail('Company case must be current before test review');
      }else requireIndividualFixture(r.customer_id);
      if(r.kind==='deposit' && i.expires_at<=now()) fail('Expired test deposit. Reject it and create a new request.');
      if(r.kind==='deposit' && i.state!=='confirmed') fail('Exact test deposit must be confirmed before approval or settlement');
      if(r.kind==='withdrawal' && action==='approve' && i.state!=='payout_ready') fail('Test payout is not ready');
      if(r.kind==='withdrawal' && action==='settle' && i.state!=='payout_complete') fail('A separate simulated payout outcome is required');
    }
    const n = r.atomic_amount, minus = (-integer(n)).toString();
    const available = () => account(r.customer_id,r.asset,'available');
    const held = () => account(r.customer_id,r.asset,'held');
    const clearing = () => account(null,r.asset,'clearing');
    if (action==='reject') {
      if (!['requested','held','approved'].includes(r.status)) fail('Request cannot be rejected');
      // A recorded successful synthetic payout must settle, not release its hold.
      if(i?.state==='payout_complete')fail('A successful fixture payout cannot be rejected');
      if (r.kind==='withdrawal') postInside('release',id,id+':release',[[held(),minus],[available(),n]]);
      run("UPDATE sandbox_requests SET status='rejected',second_reviewer=?,updated=? WHERE id=?",admin,now(),id);
      if(i)run("UPDATE sandbox_wallet_intents SET state='rejected',updated=? WHERE request_id=?",now(),id);
    } else if (action==='approve') {
      if (!['requested','held'].includes(r.status)) fail('Request cannot be approved');
      activeCustomer(r.customer_id);
      run("UPDATE sandbox_requests SET status='approved',first_reviewer=?,updated=? WHERE id=?",admin,now(),id);
    } else {
      if (r.status!=='approved' || !r.first_reviewer || r.first_reviewer===admin) fail('A different reviewer must settle an approved request');
      reviewer(r.first_reviewer);
      activeCustomer(r.customer_id);
      const lines = r.kind==='deposit' ? [[clearing(),minus],[available(),n]] : [[held(),minus],[clearing(),n]];
      postInside(r.kind,id,id+':settle',lines);
      run("UPDATE sandbox_requests SET status='settled',second_reviewer=?,updated=? WHERE id=?",admin,now(),id);
      if(i)run("UPDATE sandbox_wallet_intents SET state='settled',updated=? WHERE request_id=?",now(),id);
    }
    event(id,'admin:'+admin,action);
    return request(id);
  });
}
export const WALLET_FAMILIES=Object.freeze({
  mobile:'Mobile wallet fixture',hardware:'Hardware wallet fixture',desktop:'Desktop wallet fixture',
  hosted:'Hosted wallet fixture',watch_only:'Watch-only wallet fixture',
});
const walletProfile=id=>one('SELECT * FROM sandbox_wallet_profiles WHERE id=?',id);
const profileEvent=(id,admin,action)=>run('INSERT INTO sandbox_wallet_profile_events VALUES(?,?,?,?,?)',randomUUID(),id,admin,action,now());
export function createWalletProfile(admin,family,asset){
  enabled();reviewer(admin);assertAsset(asset);
  if(!Object.hasOwn(WALLET_FAMILIES,family))fail('Select a supported fictional wallet family; real wallet information is not accepted');
  return atomic(()=>{
    const old=one('SELECT * FROM sandbox_wallet_profiles WHERE family=? AND asset=?',family,asset);
    if(old)return old;
    const id=randomUUID();
    run('INSERT INTO sandbox_wallet_profiles VALUES(?,?,?,0,?,?,?)',id,family,asset,admin,now(),now());
    profileEvent(id,admin,'created');
    return walletProfile(id);
  });
}
export function setWalletEnabled(admin,id,value){
  enabled();reviewer(admin);
  if(typeof value!=='boolean')fail('Invalid fixture availability');
  return atomic(()=>{
    const p=walletProfile(id);if(!p)fail('Unknown wallet fixture');
    if(Boolean(p.enabled)===value)return p;
    run('UPDATE sandbox_wallet_profiles SET enabled=?,updated=? WHERE id=?',value?1:0,now(),id);
    profileEvent(id,admin,value?'enabled':'disabled');
    return walletProfile(id);
  });
}
export function walletProfiles(onlyEnabled=false){
  enabled();
  return all('SELECT * FROM sandbox_wallet_profiles WHERE (?=0 OR enabled=1) ORDER BY asset,family',onlyEnabled?1:0);
}
export function createWalletRequest(customer,kind,profileId,amount,id){
  enabled();
  if(!validId(id)||!validId(profileId)||!['deposit','withdrawal'].includes(kind))fail('Choose an enabled test wallet profile and request type');
  return atomic(()=>{
    activeCustomer(customer);
    const p=walletProfile(profileId);if(!p)fail('Unknown wallet fixture');
    const n=toAtomic(p.asset,amount),old=request(id),existing=fixtureIntent(id);
    if(old){
      if(!existing||existing.profile_id!==p.id||old.customer_id!==customer||old.kind!==kind||old.atomic_amount!==n)fail('Conflicting request ID');
      return {...old,...existing};
    }
    if(!p.enabled)fail('Wallet fixture is disabled');
    const owner=one('SELECT kind FROM customers WHERE id=?',customer);
    if(owner.kind==='company'){
      const a=one('SELECT * FROM sandbox_company_actions WHERE id=? AND company_id=?',id,customer);
      const c=one('SELECT status,valid_until FROM sandbox_company_cases WHERE company_id=?',customer);
      if(!a||a.status!=='approved'||a.expires<=now()||a.kind!==kind||a.profile_id!==profileId||a.atomic_amount!==n||c?.status!=='approved'||c.valid_until<=now())fail('A current company case and exactly approved test request are required');
      const voters=one("SELECT count(*) n FROM sandbox_company_votes v JOIN sandbox_company_members m ON m.company_id=? AND m.member_id=v.member_id JOIN customers c ON c.id=m.member_id WHERE v.action_id=? AND v.decision='approve' AND m.status='active' AND c.disabled=0 AND c.verified=1 AND c.totp IS NOT NULL",customer,id).n;
      if(voters<2)fail('Two independent active company test members must approve');
      run("UPDATE sandbox_company_actions SET status='executed',updated=? WHERE id=?",now(),id);
    }else requireIndividualFixture(customer);
    const r=requestInside(customer,kind,p.asset,n,id);
    // This identifier is deliberately not a blockchain address, URL, invoice or public key.
    run('INSERT INTO sandbox_wallet_intents VALUES(?,?,?,?,?,?)',id,p.id,'SIM-FIXTURE-'+randomUUID(),kind==='deposit'?'waiting':'payout_ready',new Date(Date.now()+3600000).toISOString(),now());
    return {...r,...fixtureIntent(id)};
  });
}
export const SCENARIOS=Object.freeze({
 observe:'Observe exact fictional transfer',confirm:'Confirm exact fictional transfer',
 underpayment:'Simulate underpayment',overpayment:'Simulate overpayment',wrong_network:'Simulate wrong-network event',
 expired:'Simulate expired fixture',reorg:'Simulate confirmation reversal',
 payout_ok:'Record successful test payout',payout_failed:'Record failed test payout',
});
export function applyWalletScenario(admin,id,scenario,eventId){
  enabled();reviewer(admin);
  if(!Object.hasOwn(SCENARIOS,scenario)||!validId(eventId))fail('Invalid synthetic scenario');
  return atomic(()=>{
    const r=request(id),i=fixtureIntent(id);if(!r||!i)fail('Unknown fixture request');
    const prior=one('SELECT * FROM sandbox_wallet_events WHERE id=?',eventId);
    if(prior){
      if(prior.actor!==admin||prior.request_id!==id||prior.scenario!==scenario)fail('Conflicting scenario ID');
      return fixtureIntent(id);
    }
    let state;
    if(r.kind==='deposit'){
      if(scenario==='reorg'&&r.status==='settled'&&i.state==='settled')state='post_settlement_exception';
      else if(['requested','approved'].includes(r.status)){
        if(['waiting','confirming','confirmed'].includes(i.state)&&i.expires_at<=now())state='expired';
        else if(scenario==='observe'&&i.state==='waiting')state='confirming';
        else if(scenario==='confirm'&&i.state==='confirming')state='confirmed';
        else if(['underpayment','overpayment','wrong_network'].includes(scenario)&&['waiting','confirming','confirmed'].includes(i.state))state='exception';
        else if(scenario==='expired'&&['waiting','confirming','confirmed'].includes(i.state))state='expired';
        else if(scenario==='reorg'&&['confirming','confirmed'].includes(i.state))state='exception';
      }
    }else if(r.status==='approved'&&i.state==='payout_ready'&&r.first_reviewer!==admin){
      if(scenario==='payout_ok')state='payout_complete';
      if(scenario==='payout_failed')state='payout_failed';
    }
    if(!state)fail('Scenario is not available for this fixture state or reviewer');
    run('INSERT INTO sandbox_wallet_events VALUES(?,?,?,?,?,?,?)',eventId,id,admin,scenario,i.state,state,now());
    run('UPDATE sandbox_wallet_intents SET state=?,updated=? WHERE request_id=?',state,now(),id);
    return fixtureIntent(id);
  });
}
export function walletRequestDetails(customer=null){
  enabled();
  return all(`SELECT r.*,i.profile_id,i.reference AS fixture_reference,i.state AS fixture_state,i.expires_at,p.family,v.status AS reversal_status
    FROM sandbox_requests r JOIN sandbox_wallet_intents i ON i.request_id=r.id JOIN sandbox_wallet_profiles p ON p.id=i.profile_id LEFT JOIN sandbox_wallet_reversals v ON v.request_id=r.id
    WHERE (? IS NULL OR r.customer_id=?) ORDER BY r.created DESC LIMIT 200`,customer,customer);
}
export function walletScenarioHistory(id){
  enabled();
  return all('SELECT * FROM sandbox_wallet_events WHERE request_id=? ORDER BY rowid',id);
}
export function wallet(customer) {
  enabled();
  return all('SELECT id,asset,bucket FROM sandbox_accounts WHERE owner_id=? ORDER BY asset,bucket',customer)
    .map(a => ({asset:a.asset,bucket:a.bucket,amount:fromAtomic(a.asset,balance(a.id).toString())}));
}
export const customerRequests = (customer) => { enabled(); return all('SELECT * FROM sandbox_requests WHERE customer_id=? ORDER BY created DESC',customer); };
export const staffRequests = () => { enabled(); return all('SELECT * FROM sandbox_requests ORDER BY created DESC LIMIT 200'); };

// Product rehearsal. These are deliberately simplified test cases, not published terms,
// promises of performance or actual credit underwriting.
const validId = id => typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
const pos = id => one('SELECT * FROM sandbox_positions WHERE id=?',id);
const loan = id => one('SELECT * FROM sandbox_loans WHERE id=?',id);
const productEvent=(kind,id,actor,action,journal=null)=>run('INSERT INTO sandbox_product_events VALUES(?,?,?,?,?,?,?)',randomUUID(),kind,id,actor,action,journal,now());
const move=(owner,asset,from,to,n,kind,id,key)=>postInside(kind,id,key,[[account(owner,asset,from),(-integer(n)).toString()],[account(owner,asset,to),n]]);
const maturity=(months)=>{
  const start=new Date(), year=start.getUTCFullYear(), month=start.getUTCMonth()+months, day=start.getUTCDate();
  const last=new Date(Date.UTC(year,month+1,0)).getUTCDate();
  return new Date(Date.UTC(year,month,Math.min(day,last),start.getUTCHours(),start.getUTCMinutes(),start.getUTCSeconds(),start.getUTCMilliseconds())).toISOString();
};
const productSlugs={investment:'investment-terms',loan:'loan-terms'};
export function signedProductAgreement(customer,kind){
  enabled();
  const slug=productSlugs[kind];if(!slug)fail('Unknown test product agreement');
  return one(`SELECT s.id AS signature_id,s.document_id,s.digest,d.version,d.title
    FROM sandbox_signatures s JOIN sandbox_documents d ON d.id=s.document_id
    WHERE s.customer_id=? AND d.slug=? AND s.digest=d.digest
    AND d.version=(SELECT max(version) FROM sandbox_documents WHERE slug=d.slug)`,customer,slug);
}
function bindAgreement(customer,kind,id,signatureId,required){
  if(!required&&!signatureId)return;
  const agreement=signedProductAgreement(customer,kind);
  if(!agreement||agreement.signature_id!==signatureId)fail('Sign the current fictional product agreement first');
  run('INSERT INTO sandbox_product_agreements VALUES(?,?,?,?,?,?)',kind,id,agreement.signature_id,agreement.document_id,agreement.digest,now());
}
function checkBoundAgreement(kind,id,signatureId,required){
  if(!required&&!signatureId)return;
  const existing=one('SELECT signature_id FROM sandbox_product_agreements WHERE product_kind=? AND product_id=?',kind,id);
  if(!existing||existing.signature_id!==signatureId)fail('Conflicting product agreement');
}
export function openInvestment(customer,asset,amount,months,id,signatureId=null,requireAgreement=false){
  enabled();activeCustomer(customer);
  if(one('SELECT kind FROM customers WHERE id=?',customer)?.kind==='company')fail('Company investment approval is outside this wallet rehearsal');
  if(!validId(id)||![3,6,12,24].includes(months))fail('Select a valid simulated fixed term');
  const n=toAtomic(asset,amount);
  return atomic(()=>{
    const old=pos(id);
    if(old){if(old.customer_id!==customer||old.asset!==asset||old.principal!==n||old.term_months!==months)fail('Conflicting position ID');checkBoundAgreement('investment',id,signatureId,requireAgreement);return old;}
    if(requireAgreement)requireIndividualFixture(customer);
    bindAgreement(customer,'investment',id,signatureId,requireAgreement);
    const journal=move(customer,asset,'available','held',n,'investment-hold',id,id+':investment-hold');
    run("INSERT INTO sandbox_positions(id,customer_id,asset,principal,maturity,term_months,status,created,updated) VALUES(?,?,?,?,?,?,'active',?,?)",id,customer,asset,n,maturity(months),months,now(),now());
    productEvent('investment',id,'customer:'+customer,'opened',journal);
    return pos(id);
  });
}
function signedResult(asset,amount){
  if(amount==='0')return '0';
  if(typeof amount==='string'&&amount.startsWith('-'))return (-BigInt(toAtomic(asset,amount.slice(1)))).toString();
  return toAtomic(asset,amount);
}
export function proposeResult(admin,id,result){
  enabled();reviewer(admin);
  return atomic(()=>{
    const p=pos(id);
    if(!p||p.status!=='active'||p.maturity>now())fail('Position is not mature and active');
    const n=signedResult(p.asset,result);
    if(integer(n)<-integer(p.principal))fail('Loss cannot exceed principal');
    run("UPDATE sandbox_positions SET status='result_proposed',result=?,first_reviewer=?,updated=? WHERE id=?",n,admin,now(),id);
    productEvent('investment',id,'admin:'+admin,'proposed simulated result');
    return pos(id);
  });
}
export function settleInvestment(admin,id){
  enabled();reviewer(admin);
  return atomic(()=>{
    const p=pos(id);
    if(!p||p.status!=='result_proposed'||p.maturity>now()||p.first_reviewer===admin)fail('A distinct reviewer must settle a mature result');
    reviewer(p.first_reviewer);activeCustomer(p.customer_id);
    const principal=integer(p.principal),result=integer(p.result),payout=principal+result;
    if(payout<0n)fail('Invalid loss');
    const lines=[[account(p.customer_id,p.asset,'held'),(-principal).toString()]];
    if(payout)lines.push([account(p.customer_id,p.asset,'available'),payout.toString()]);
    if(result)lines.push([account(null,p.asset,'clearing'),(-result).toString()]);
    const journal=postInside('investment-settlement',id,id+':investment-settle',lines);
    run("UPDATE sandbox_positions SET status='settled',second_reviewer=?,updated=? WHERE id=?",admin,now(),id);
    productEvent('investment',id,'admin:'+admin,'settled simulated result',journal);
    return pos(id);
  });
}
export function requestLoan(customer,asset,principal,collateral,id,signatureId=null,requireAgreement=false){
  enabled();activeCustomer(customer);
  if(one('SELECT kind FROM customers WHERE id=?',customer)?.kind==='company')fail('Company loan approval is outside this wallet rehearsal');
  if(!validId(id))fail('Invalid loan ID');
  const p=toAtomic(asset,principal),c=toAtomic(asset,collateral);
  // Test-only same-asset example: at most 50% of collateral, with no interest or fees.
  if(integer(p)*2n>integer(c))fail('Simulated principal cannot exceed half the collateral');
  return atomic(()=>{
    const old=loan(id);
    if(old){if(old.customer_id!==customer||old.asset!==asset||old.principal!==p||old.collateral!==c)fail('Conflicting loan ID');checkBoundAgreement('loan',id,signatureId,requireAgreement);return old;}
    if(requireAgreement)requireIndividualFixture(customer);
    bindAgreement(customer,'loan',id,signatureId,requireAgreement);
    const journal=move(customer,asset,'available','held',c,'loan-collateral',id,id+':loan-hold');
    run("INSERT INTO sandbox_loans(id,customer_id,asset,principal,collateral,status,created,updated) VALUES(?,?,?,?,?,'requested',?,?)",id,customer,asset,p,c,now(),now());
    productEvent('loan',id,'customer:'+customer,'requested',journal);
    return loan(id);
  });
}
export function reviewLoan(admin,id,action){
  enabled();reviewer(admin);
  return atomic(()=>{
    const l=loan(id);
    if(!l)fail('Unknown loan');
    let journal=null;
    if(action==='reject'){
      if(!['requested','approved'].includes(l.status))fail('Loan cannot be rejected');
      journal=move(l.customer_id,l.asset,'held','available',l.collateral,'loan-collateral-release',id,id+':loan-reject');
      run("UPDATE sandbox_loans SET status='rejected',second_reviewer=?,updated=? WHERE id=?",admin,now(),id);
    }else if(action==='approve'){
      if(l.status!=='requested')fail('Only a requested loan can be approved');
      activeCustomer(l.customer_id);
      run("UPDATE sandbox_loans SET status='approved',first_reviewer=?,updated=? WHERE id=?",admin,now(),id);
    }else if(action==='disburse'){
      if(l.status!=='approved'||l.first_reviewer===admin)fail('A distinct reviewer must disburse an approved loan');
      reviewer(l.first_reviewer);activeCustomer(l.customer_id);
      journal=postInside('loan-disbursement',id,id+':loan-disburse',[[account(null,l.asset,'clearing'),(-integer(l.principal)).toString()],[account(l.customer_id,l.asset,'available'),l.principal]]);
      run("UPDATE sandbox_loans SET status='active',second_reviewer=?,updated=? WHERE id=?",admin,now(),id);
      run('INSERT INTO sandbox_loan_terms VALUES(?,?,?)',id,new Date(Date.now()+30*86400000).toISOString(),now());
    }else fail('Invalid loan action');
    productEvent('loan',id,'admin:'+admin,action,journal);
    return loan(id);
  });
}
export function repayLoan(customer,id,amount,paymentId){
  enabled();activeCustomer(customer);
  if(!validId(paymentId))fail('Invalid payment ID');
  return atomic(()=>{
    const l=loan(id);
    if(!l||l.customer_id!==customer)fail('Loan not found');
    const n=toAtomic(l.asset,amount),next=integer(l.repaid)+integer(n);
    const key=paymentId+':loan-payment';
    const old=one('SELECT * FROM sandbox_journal WHERE idempotency=?',key);
    if(old){
      const expected=JSON.stringify(['loan-repayment',id,[{id:account(customer,l.asset,'available'),delta:(-integer(n)).toString()},{id:account(null,l.asset,'clearing'),delta:n}].sort((a,b)=>a.id.localeCompare(b.id))]);
      if(old.fingerprint!==createHash('sha256').update(expected).digest('hex'))fail('Conflicting payment ID');
      return l;
    }
    if(l.status!=='active'||next>integer(l.principal))fail('Repayment exceeds unpaid principal or loan is not active');
    const journal=postInside('loan-repayment',id,key,[[account(customer,l.asset,'available'),(-integer(n)).toString()],[account(null,l.asset,'clearing'),n]]);
    if(next===integer(l.principal)){
      const release=move(customer,l.asset,'held','available',l.collateral,'loan-collateral-release',id,id+':loan-repaid');
      productEvent('loan',id,'customer:'+customer,'released collateral',release);
    }
    run('UPDATE sandbox_loans SET repaid=?,status=?,updated=? WHERE id=?',next.toString(),next===integer(l.principal)?'repaid':'active',now(),id);
    productEvent('loan',id,'customer:'+customer,'repaid simulated principal',journal);
    return loan(id);
  });
}
export const positions=customer=>{enabled();return customer==null?all('SELECT * FROM sandbox_positions ORDER BY created DESC LIMIT 200'):all('SELECT * FROM sandbox_positions WHERE customer_id=? ORDER BY created DESC',customer);};
export const loans=customer=>{enabled();return customer==null?all('SELECT * FROM sandbox_loans ORDER BY created DESC LIMIT 200'):all('SELECT * FROM sandbox_loans WHERE customer_id=? ORDER BY created DESC',customer);};

export const LOAN_SCENARIOS=Object.freeze({baseline:'Baseline fictional valuation',price_shock:'Fictional 25% price shock',severe_shock:'Fictional 60% price shock',missed_due_date:'Fictional missed due date'});
export function recordLoanHealth(admin,id,scenario,eventId){
  enabled();reviewer(admin);
  if(!Object.hasOwn(LOAN_SCENARIOS,scenario)||!validId(eventId))fail('Invalid loan rehearsal scenario');
  return atomic(()=>{
    const l=loan(id);if(!l||l.status!=='active')fail('An active test loan is required');
    const old=one('SELECT * FROM sandbox_loan_health WHERE id=?',eventId);
    if(old){if(old.loan_id!==id||old.reviewer!==admin||old.scenario!==scenario)fail('Conflicting health event');return old;}
    const outstanding=integer(l.principal)-integer(l.repaid),multiplier=scenario==='price_shock'?7500n:scenario==='severe_shock'?4000n:10000n;
    const mark=integer(l.collateral)*multiplier/10000n;
    const ratio=mark>0n?(outstanding*10000n+mark-1n)/mark:null;
    const outcome=scenario==='missed_due_date'?'overdue_rehearsal':ratio===null||ratio>=8000n?'manual_review':'ordinary';
    run('INSERT INTO sandbox_loan_health VALUES(?,?,?,?,?,?,?,?,?)',eventId,id,admin,scenario,mark.toString(),outstanding.toString(),ratio?.toString()??null,outcome,now());
    return one('SELECT * FROM sandbox_loan_health WHERE id=?',eventId);
  });
}
export function loanHealth(customer=null){
  enabled();
  return all(`SELECT l.id,l.customer_id,l.asset,l.principal,l.repaid,l.collateral,l.status,t.due_at,
  (SELECT outcome FROM sandbox_loan_health WHERE loan_id=l.id ORDER BY rowid DESC LIMIT 1) AS latest_outcome,
  (SELECT scenario FROM sandbox_loan_health WHERE loan_id=l.id ORDER BY rowid DESC LIMIT 1) AS latest_scenario
  FROM sandbox_loans l LEFT JOIN sandbox_loan_terms t ON t.loan_id=l.id WHERE (? IS NULL OR l.customer_id=?) ORDER BY l.created DESC`,customer,customer);
}

/** Correct a confirmed synthetic deposit reversal with a compensating journal, never an edit.
 * If the fictional credit was spent, the exception remains open rather than allowing overdrafts. */
export function proposeWalletReversal(admin,id){
  enabled();reviewer(admin);
  return atomic(()=>{
    const r=request(id),i=fixtureIntent(id);
    if(r?.kind!=='deposit'||r.status!=='settled'||i?.state!=='post_settlement_exception')fail('A post-settlement fictional deposit exception is required');
    const old=one('SELECT * FROM sandbox_wallet_reversals WHERE request_id=?',id);
    if(old)return old;
    run("INSERT INTO sandbox_wallet_reversals VALUES(?,?,NULL,'proposed',NULL,?,?)",id,admin,now(),now());
    event(id,'admin:'+admin,'proposed fictional compensating reversal');
    return one('SELECT * FROM sandbox_wallet_reversals WHERE request_id=?',id);
  });
}
export function completeWalletReversal(admin,id){
  enabled();reviewer(admin);
  return atomic(()=>{
    const x=one('SELECT * FROM sandbox_wallet_reversals WHERE request_id=?',id),r=request(id),i=fixtureIntent(id);
    if(!x||r?.status!=='settled'||r.kind!=='deposit'||i?.state!=='post_settlement_exception')fail('No proposed fictional reversal');
    if(x.status==='completed')return x;
    if(x.first_reviewer===admin)fail('A distinct reviewer must complete a reversal');
    reviewer(x.first_reviewer);
    const j=postInside('deposit-reversal',id,id+':deposit-reversal',[[account(r.customer_id,r.asset,'available'),(-integer(r.atomic_amount)).toString()],[account(null,r.asset,'clearing'),r.atomic_amount]]);
    run("UPDATE sandbox_wallet_reversals SET status='completed',second_reviewer=?,journal_id=?,updated=? WHERE request_id=?",admin,j,now(),id);
    event(id,'admin:'+admin,'completed fictional compensating reversal');
    return one('SELECT * FROM sandbox_wallet_reversals WHERE request_id=?',id);
  });
}
