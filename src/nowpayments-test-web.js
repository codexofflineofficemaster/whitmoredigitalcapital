import { randomUUID } from 'node:crypto';
import { h } from './html.js';
import { card } from './panel.js';
import { note } from './views.js';
import { need, limit } from './auth.js';
import { setting } from './db.js';
import {sandboxEnabled} from './platform-ledger.js';
import { PROD } from './env.js';
import * as provider from './nowpayments-test.js';

export function adminProviderTest(admin,show) {
  const url='/sandbox/nowpayments', target='/admin'+url;
  const guard=(req,res,next)=>{
    if (!provider.testEnvironment()) return res.sendStatus(404);
    if (PROD && req.admin?.role!=='super') return res.status(403).send('Only super administrators can run provider tests on this site.');
    if (!req.admin?.totp || setting('admin_2fa')==='0') return res.status(403).send('Two-step login required.');
    res.set('Cache-Control','no-store');
    next();
  };
  const permitted=need('sandbox_money');
  const screen=(req,msg='')=>{
    const config=provider.configuration(req.admin.id);
    const manager=req.admin.role==='super';
    const availability=provider.lastAvailability(req.admin.id);
    const credential=manager?provider.lastProductionCredentialCheck(req.admin.id):null;
    const review=manager?provider.lastPaymentReview(req.admin.id):null;
    const comparison={match:'Matches',mismatch:'Mismatch — review required',unavailable:'Unchecked'};
    const reviewLabels={observed:'Provider payment record returned',rejected:'Credential rejected by provider',http_error:'Provider returned an HTTP error',unexpected_response:'Unexpected or mismatched payment record',unreachable:'Connection unavailable'};
    const credentialLabels={accepted:'Authenticated currency query returned successfully',rejected:'Credential rejected by provider',http_error:'Provider returned an HTTP error',unexpected_response:'Unexpected provider response',unreachable:'Connection unavailable'};
    const label={reachable:'API reachable',http_error:'HTTP error',unexpected_response:'Unexpected response',unreachable:'Connection unavailable'};
    return show(req,'NOWPayments payment gateway',h`
    ${card('NOWPayments has closed its sandbox',h`<p>Real payments are set up under <a href="/admin/money">Deposits and withdrawals</a>. The checks below that use the sandbox no longer work.</p>`)}
    ${sandboxEnabled()&&card('Local payment sandbox',h`<p>Enabled for test accounts. No API key is needed. This simulates NOWPayments events locally and does not contact NOWPayments.</p><a class="btn" href="/admin/sandbox">Manage assets and test payments</a>`)}
    ${card('Provider connectivity',h`<p>Verify the public production and sandbox API endpoints without a key, wallet or transaction. This check does not verify account eligibility, payments, settlement or readiness to collect customer funds.</p>
      ${availability?h`<p>Production: <strong>${label[availability.production]}</strong></p><p>Sandbox: <strong>${label[availability.sandbox]}</strong></p><small>Last checked: ${availability.checked}</small>`:h`<p>No connectivity check recorded.</p>`}
      <form method="post" action="${target}/connectivity"><button class="btn">Check provider connectivity</button></form>`)}
    ${manager&&card('Production account verification — read only',h`<p>Check your existing NOWPayments production credential once using the provider's authenticated currency-list request. No live key is saved, no payment is created, and no wallet or balance is accessed. A successful response does not establish eligibility or payment settlement readiness.</p>
      ${credential?h`<p><strong>${credentialLabels[credential.status]}</strong>${credential.status==='accepted'&&h` · ${credential.count} currency codes returned`}</p><small>Last checked: ${credential.checked}</small>`:h`<p>No credential check recorded.</p>`}
      <form class="form" method="post" action="${target}/verify-production"><label>Production API key (one-time verification only)<input required type="password" name="verification_key" maxlength="512" autocomplete="new-password" spellcheck="false"></label><button class="btn">Verify production credential</button></form>`)}
    ${manager&&card('Existing payment review — read only',h`<p>Review an existing authorized provider payment by its reference. Compare the original quoted price with the provider record and the reported paid amount with the crypto quote. This is not a wallet balance or independent settlement confirmation; it cannot create a payment or credit an account.</p>
      ${review?h`<p><strong>${reviewLabels[review.result]}</strong> · Reference ending ${review.referenceSuffix}</p>${review.result==='observed'&&h`<p>Provider-reported status: <strong>${review.providerStatus}</strong></p><p>Order ID ${comparison[review.orderMatch]} · Payment asset ${comparison[review.assetMatch]}</p><p>Original price: <strong>${review.priceMatch==='match'?'Matches':'Mismatch — review required'}</strong> · Reported paid amount: <strong>${review.quoteMatch==='equal'?'Matches provider quote':review.quoteMatch==='below'?'Below provider quote':'Above provider quote'}</strong></p><p>Even a finished status is a provider report, not proof of receipt in an external wallet. No ledger was changed.</p>`}<small>Last checked: ${review.checked}</small>`:h`<p>No existing payment reviewed.</p>`}
      <form class="form" method="post" action="${target}/review-payment"><label>Existing provider payment ID<input required name="payment_reference" inputmode="numeric" maxlength="30" autocomplete="off"></label><label>Original merchant order ID (optional)<input name="expected_order" maxlength="160" autocomplete="off"></label><label>Expected payment asset code (optional)<input name="expected_asset" maxlength="24" placeholder="BTC"></label><label>Original quoted price<input required name="expected_price" inputmode="decimal" maxlength="100"></label><label>Original price currency<input required name="expected_currency" maxlength="24" placeholder="USD"></label><label>Production API key (one-time review only)<input required name="review_key" type="password" maxlength="512" autocomplete="new-password" spellcheck="false"></label><button class="btn">Review existing payment</button></form>`)}
    ${card('Payment gateway configuration',h`<p><strong>NOWPayments</strong> · Official provider sandbox</p><p>Mode: <strong>${config.mode==='test'?'Test enabled':'Disabled'}</strong> · Live payments unavailable</p>
      ${manager?h`<form class="form" method="post" action="${target}/settings"><label>Payment mode <select name="mode"><option value="off" ${config.mode==='off'?h`selected`:''}>Disabled</option><option value="test" ${config.mode==='test'?h`selected`:''}>Official test mode</option><option disabled>Live mode — unavailable</option></select></label><label>Sandbox API key <input name="sandbox_key" type="password" maxlength="512" autocomplete="new-password" spellcheck="false" placeholder="${config.stored?'Saved — leave blank to keep':'Enter sandbox key'}"></label><p>${config.stored?'Encrypted credential saved in the test database.':config.environmentKey?'A test-server environment credential is available.':'No sandbox credential configured.'} Never enter a live key or wallet secret.</p>${config.stored&&h`<label class="check"><input type="checkbox" name="clear" value="1"> Remove saved credential (select Disabled)</label>`}<button class="btn">Save payment gateway settings</button></form>`:h`<p>Only a super administrator can change credentials and mode.</p>`}`)}

    ${card('Official provider sandbox',h`<p>These tests contact only the official NOWPayments sandbox, including when this admin page is opened on the regular website. They involve no real crypto, no connected wallets, no customer data, and no customer balances. Do not send payments to any sandbox address.</p>
      <p>API credential: <strong>${provider.testConfigured()?'Configured for testing':'Not configured'}</strong></p>
      ${provider.testConfigured()?h`<form class="form" method="post" action="${target}"><input type="hidden" name="id" value="${randomUUID()}"><label>Test asset <select name="currency">${provider.TEST_CURRENCIES.map(c=>h`<option value="${c}">${c.toUpperCase()}</option>`)}</select></label><label>Provider test case<select name="scenario"><option value="success">Successful payment</option><option value="failed">Failed payment</option><option value="partially_paid">Partial payment</option></select></label><p>Fixed nominal test order: USD 100. No real money required.</p><button class="btn">Start provider test</button></form>`:h`<p>A super administrator must configure and enable the test gateway above.</p>`}`)}
    ${card('Provider test results',h`<ul class="list">${provider.listTests(req.admin.id).map(r=>h`<li><div><strong>${r.currency.toUpperCase()} · ${r.scenario} · ${r.status}</strong><p>Test reference: ${r.id}</p><p>Provider reference: ${r.provider_id||'Unverified'} · ${provider.testResult(r)}</p>${r.provider_id&&provider.testConfigured()&&h`<form method="post" action="${target}/${r.id}/refresh"><button class="btn small">Refresh provider status</button></form>`}<details><summary>Observed status history</summary><ul>${r.events.map(e=>h`<li>${e.created} · ${e.status}</li>`)}</ul></details></div></li>`)}</ul>`)}`,msg);
  };
  const act=fn=>async(req,res)=>{
    try { await fn(req); return res.redirect(303,target); }
    catch(e) { if(!e.status) throw e; return res.status(e.status).send(screen(req,note('bad',e.message))); }
  };
  admin.get(url,guard,permitted,(req,res)=>res.send(screen(req)));
  admin.post(url+'/connectivity',guard,permitted,limit('provider-status-check',6,60,r=>r.admin.id),act(r=>provider.checkAvailability(r.admin.id)));
  admin.post(url+'/verify-production',guard,need('super'),limit('production-credential-check',5,60,r=>r.admin.id),act(r=>{
    const value=r.body.verification_key;delete r.body.verification_key;
    return provider.checkProductionCredential(r.admin.id,value);
  }));
  admin.post(url+'/review-payment',guard,need('super'),limit('production-payment-review',8,60,r=>r.admin.id),act(r=>{
    const value=r.body.review_key;delete r.body.review_key;
    return provider.reviewExistingPayment(r.admin.id,value,r.body.payment_reference,r.body.expected_price,r.body.expected_currency,r.body.expected_order,r.body.expected_asset);
  }));
  admin.post(url+'/settings',guard,need('super'),limit('provider-test-settings',10,60,r=>r.admin.id),act(r=>provider.configure(r.admin.id,r.body.mode,r.body.sandbox_key??'',r.body.clear==='1')));
  admin.post(url,guard,permitted,limit('provider-test-start',8,60,r=>r.admin.id),act(r=>provider.createTest(r.admin.id,r.body.id,r.body.currency,r.body.scenario)));
  admin.post(url+'/:id/refresh',guard,permitted,limit('provider-test-refresh',30,60,r=>r.admin.id),act(r=>provider.refreshTest(r.admin.id,r.params.id)));
}
