import { randomUUID } from 'node:crypto';
import { h } from './html.js';
import { card } from './panel.js';
import { note } from './views.js';
import { need, limit } from './auth.js';
import { setting } from './db.js';
import * as provider from './nowpayments-test.js';

export function adminProviderTest(admin,show) {
  const url='/sandbox/nowpayments', target='/admin'+url;
  const guard=(req,res,next)=>{
    if (!provider.testEnvironment()) return res.sendStatus(404);
    if (!req.admin?.totp || setting('admin_2fa')==='0') return res.status(403).send('Two-step login required.');
    res.set('Cache-Control','no-store');
    next();
  };
  const permitted=need('sandbox_money');
  const screen=(req,msg='')=>show(req,'NOWPayments provider test',h`
    ${card('Official provider sandbox',h`<p>These tests contact NOWPayments directly. They involve no real crypto, no connected wallets, no customer data, and no customer balances. Do not send payments to any sandbox address.</p>
      <p>API credential: <strong>${provider.testConfigured()?'Configured for testing':'Not configured'}</strong></p>
      ${provider.testConfigured()?h`<form class="form" method="post" action="${target}"><input type="hidden" name="id" value="${randomUUID()}"><label>Test asset <select name="currency">${provider.TEST_CURRENCIES.map(c=>h`<option value="${c}">${c.toUpperCase()}</option>`)}</select></label><label>Provider test case<select name="scenario"><option value="success">Successful payment</option><option value="failed">Failed payment</option><option value="partially_paid">Partial payment</option></select></label><p>Fixed nominal test order: USD 100. No real money required.</p><button class="btn">Start provider test</button></form>`:h`<p>Set NOWPAYMENTS_SANDBOX_API_KEY securely on the separate development/test server, then restart.</p>`}`)}
    ${card('Provider test results',h`<ul class="list">${provider.listTests(req.admin.id).map(r=>h`<li><div><strong>${r.currency.toUpperCase()} · ${r.scenario} · ${r.status}</strong><p>Test reference: ${r.id}</p><p>Provider reference: ${r.provider_id||'Unverified'} · ${provider.testResult(r)}</p>${r.provider_id&&provider.testConfigured()&&h`<form method="post" action="${target}/${r.id}/refresh"><button class="btn small">Refresh provider status</button></form>`}<details><summary>Observed status history</summary><ul>${r.events.map(e=>h`<li>${e.created} · ${e.status}</li>`)}</ul></details></div></li>`)}</ul>`)}`,msg);
  const act=fn=>async(req,res)=>{
    try { await fn(req); return res.redirect(303,target); }
    catch(e) { if(!e.status) throw e; return res.status(e.status).send(screen(req,note('bad',e.message))); }
  };
  admin.get(url,guard,permitted,(req,res)=>res.send(screen(req)));
  admin.post(url,guard,permitted,limit('provider-test-start',8,60,r=>r.admin.id),act(r=>provider.createTest(r.admin.id,r.body.id,r.body.currency,r.body.scenario)));
  admin.post(url+'/:id/refresh',guard,permitted,limit('provider-test-refresh',30,60,r=>r.admin.id),act(r=>provider.refreshTest(r.admin.id,r.params.id)));
}
