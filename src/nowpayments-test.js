/**
 * Real NOWPayments sandbox API integration, isolated from all customer and payment ledgers.
 * Only public production health and one-time read-only currency and existing-payment metadata checks are accessible.
 * There is deliberately no production payment, destination wallet, payout, or real-money path.
 */
import { db, all, one, run, now, setting, setSetting, audit } from './db.js';
import { PROD, APP_SECRET, SITE_URL } from './env.js';

const ROOT = 'https://api-sandbox.nowpayments.io/v1';
const PRICE = 100; // Fixed nominal USD test case. No real payment is expected or accepted.
export const TEST_CURRENCIES = Object.freeze(['btc', 'eth', 'ltc', 'doge', 'usdttrc20', 'usdterc20', 'sol']);
export const TEST_CASES = Object.freeze(['success', 'failed', 'partially_paid']);
const STATES = new Set(['waiting', 'confirming', 'confirmed', 'sending', 'partially_paid', 'finished', 'failed', 'refunded', 'expired']);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ID = /^[1-9][0-9]{0,29}$/;
const fail = (message, status=400) => { throw Object.assign(new Error(message), { status }); };
// The official provider's sandbox can also be reached from the production admin
// site. This is NOT the Whitmore financial sandbox switch. Nothing here can
// enable public money, KYC, custody, wallet or ledger functions.
export const testEnvironment = () => PROD || (process.env.NODE_ENV !== 'production' && process.env.WHITMORE_SANDBOX === '1');
const isTestOn = () => testEnvironment() && setting('nowpayments_test_mode') === 'test';
const key = () => testEnvironment() ? (setting('nowpayments_sandbox_key') || process.env.NOWPAYMENTS_SANDBOX_API_KEY?.trim() || '') : '';
export const testConfigured = () => isTestOn() && Boolean(key());
export function configuration(operator) {
  access(operator);
  return { mode: isTestOn() ? 'test' : 'off', stored: Boolean(setting('nowpayments_sandbox_key')), environmentKey: Boolean(process.env.NOWPAYMENTS_SANDBOX_API_KEY?.trim()), liveAvailable: false };
}
export function configure(operator, mode, supplied='', clear=false) {
  access(operator);
  if (one('SELECT role FROM admins WHERE id=?',operator)?.role !== 'super') fail('Only a super admin can change provider settings.',403);
  if (!['off','test'].includes(mode)) fail('Only off or official sandbox mode is available.');
  if (typeof supplied !== 'string' || supplied.length > 512 || (supplied && !/^[!-~]+$/.test(supplied))) fail('Enter a valid sandbox API key, without whitespace.');
  if (clear && supplied) fail('Choose either replace or remove the saved key.');
  if (clear && mode !== 'off') fail('Disable testing when removing a key.');
  if (supplied && (APP_SECRET.length < 32 || APP_SECRET === 'development-only-secret-do-not-use-live')) fail('Set a strong test-server APP_SECRET before saving credentials.',503);
  const existing = setting('nowpayments_sandbox_key');
  const next = clear ? '' : supplied || existing;
  if (mode === 'test' && !next && !process.env.NOWPAYMENTS_SANDBOX_API_KEY?.trim()) fail('Add a sandbox API key before enabling testing.');
  db.exec('BEGIN IMMEDIATE');
  try {
    if (supplied || clear) setSetting('nowpayments_sandbox_key',next);
    setSetting('nowpayments_test_mode',mode);
    audit(one('SELECT id,name,email FROM admins WHERE id=?',operator),'NOWPayments sandbox settings changed',mode+(clear ? '; saved key removed' : supplied ? '; saved key updated' : ''));
    db.exec('COMMIT');
  } catch(e) { db.exec('ROLLBACK'); throw e; }
  return configuration(operator);
}
function access(operator) {
  if (!testEnvironment()) fail('Provider testing is disabled', 404);
  const staff = one('SELECT role,perms,totp,disabled FROM admins WHERE id=?', operator);
  if (!staff || staff.disabled || !staff.totp || setting('admin_2fa') === '0' ||
      !(staff.role === 'super' || (!PROD && JSON.parse(staff.perms).includes('sandbox_money')))) fail('Authorized provider-test staff with two-step login required.', 403);
}
// This diagnostic is intentionally independent of the payment integration.
// It can only make credential-free GET requests to two public status endpoints.
const STATUS_URLS = Object.freeze({
  production: 'https://api.nowpayments.io/v1/status',
  sandbox: 'https://api-sandbox.nowpayments.io/v1/status'
});
const HEALTH = new Set(['reachable','http_error','unexpected_response','unreachable']);
const HEALTH_ACTION = 'Checked NOWPayments public API availability';
async function probeStatus(url) {
  try {
    const response = await fetch(url,{
      method:'GET',headers:{accept:'application/json'},credentials:'omit',
      redirect:'error',signal:AbortSignal.timeout(8000)
    });
    if (!response.ok) return 'http_error';
    const raw=await response.text();
    if(raw.length>4096) return 'unexpected_response';
    let data;
    try {data=JSON.parse(raw);} catch {data=raw;}
    const message=typeof data==='string'?data:typeof data?.message==='string'?data.message:'';
    return message.trim().toLowerCase()==='ok'?'reachable':'unexpected_response';
  } catch {return 'unreachable';}
}
export async function checkAvailability(operator) {
  access(operator);
  const [production,sandbox]=await Promise.all([probeStatus(STATUS_URLS.production),probeStatus(STATUS_URLS.sandbox)]);
  access(operator);
  // Persist only the two status codes, never raw remote content or credentials.
  audit(one('SELECT id,name,email FROM admins WHERE id=?',operator),HEALTH_ACTION,JSON.stringify({production,sandbox}));
  return lastAvailability(operator);
}
export function lastAvailability(operator) {
  access(operator);
  const row=one('SELECT created,detail FROM audit WHERE admin_id=? AND action=? ORDER BY id DESC LIMIT 1',operator,HEALTH_ACTION);
  if(!row)return null;
  try {
    const data=JSON.parse(row.detail);
    if(!HEALTH.has(data.production)||!HEALTH.has(data.sandbox))return null;
    return {production:data.production,sandbox:data.sandbox,checked:row.created};
  } catch {return null;}
}
// A one-time credential check only. No live key is stored or used in the
// sandbox, no customer or transaction data is fetched, and no payment operation
// is reachable from this diagnostic.
const CREDENTIAL_ACTION='Checked NOWPayments production credential (read-only)';
const CREDENTIAL_RESULTS=new Set(['accepted','rejected','http_error','unexpected_response','unreachable']);
function credentialAccess(operator) {
  access(operator);
  if(one('SELECT role FROM admins WHERE id=?',operator)?.role!=='super')fail('Only a super administrator may check production credentials.',403);
  if(PROD&&!SITE_URL.startsWith('https://'))fail('HTTPS is required for the credential check.',503);
}
export async function checkProductionCredential(operator, supplied) {
  credentialAccess(operator);
  if(typeof supplied!=='string'||supplied.length<8||supplied.length>512||!(/^[!-~]+$/).test(supplied))fail('Enter a valid API key without whitespace.');
  let status='unreachable',count=null;
  try {
    const response=await fetch('https://api.nowpayments.io/v1/currencies',{
      method:'GET',headers:{accept:'application/json','x-api-key':supplied},credentials:'omit',
      redirect:'error',signal:AbortSignal.timeout(10000)
    });
    if(response.status===401||response.status===403)status='rejected';
    else if(!response.ok)status='http_error';
    else {
      status='unexpected_response';
      const raw=await response.text();
      if(raw.length<=65536){
        let data;try{data=JSON.parse(raw);}catch{}
        if(Array.isArray(data?.currencies)&&data.currencies.length<=2000&&data.currencies.every(c=>typeof c==='string'&&/^[a-zA-Z0-9_-]{1,40}$/.test(c))){
          status='accepted';count=new Set(data.currencies.map(c=>c.toLowerCase())).size;
        }
      }
    }
  }catch{status='unreachable';}
  credentialAccess(operator);
  audit(one('SELECT id,name,email FROM admins WHERE id=?',operator),CREDENTIAL_ACTION,JSON.stringify({status,count}));
  return lastProductionCredentialCheck(operator);
}
export function lastProductionCredentialCheck(operator){
  credentialAccess(operator);
  const row=one('SELECT created,detail FROM audit WHERE admin_id=? AND action=? ORDER BY id DESC LIMIT 1',operator,CREDENTIAL_ACTION);
  if(!row)return null;
  try{
    const data=JSON.parse(row.detail);
    if(!CREDENTIAL_RESULTS.has(data.status)||(data.status==='accepted'?(!Number.isInteger(data.count)||data.count<0||data.count>2000):data.count!==null))return null;
    return {status:data.status,count:data.count,checked:row.created};
  }catch{return null;}
}
// Existing-payment review is a manual, read-only diagnostic. It cannot create a
// payment, accept a callback, access a wallet, or post to any customer ledger.
const REVIEW_ACTION='Reviewed existing NOWPayments payment (read-only)';
const REVIEW_RESULTS=new Set(['observed','rejected','http_error','unexpected_response','unreachable']);
const REVIEW_STATES=new Set([...STATES,'spending']);
const PRICE_MATCH=new Set(['match','mismatch','unavailable']);
const QUOTE_MATCH=new Set(['equal','below','above','unavailable']);
const currency=v=>typeof v==='string'&&/^[a-zA-Z0-9_-]{1,24}$/.test(v)?v.toLowerCase():null;
// Convert decimal text to a fixed 30-place integer without floating point.
// JSON numeric tokens are preserved by the reviver below, including exponents.
function decimal(v) {
  if(typeof v!=='string'||v.length>100)return null;
  const m=/^(0|[1-9][0-9]{0,59})(?:\.([0-9]{1,60}))?(?:[eE]([+-]?[0-9]{1,2}))?$/.exec(v);
  if(!m)return null;
  const frac=m[2]||'', exp=Number(m[3]||0), scale=30+exp-frac.length;
  if(scale<0||scale>60||m[1].length+frac.length+scale>100)return null;
  return BigInt(m[1]+frac)*10n**BigInt(scale);
}
function safeJson(raw) {
  return JSON.parse(raw,(key,value,context)=>{
    if(typeof value!=='number')return value;
    // If the runtime cannot expose original numeric tokens, reject nonintegers
    // rather than silently rounding a monetary value.
    if(typeof context?.source==='string')return context.source;
    if(Number.isSafeInteger(value))return String(value);
    throw new Error('Numeric precision unavailable.');
  });
}
export async function reviewExistingPayment(operator, supplied, reference, expectedPrice, expectedCurrency, expectedOrder='', expectedAsset='') {
  credentialAccess(operator);
  if(typeof supplied!=='string'||supplied.length<8||supplied.length>512||!(/^[!-~]+$/).test(supplied))fail('Enter a valid API key without whitespace.');
  if(typeof reference!=='string'||!ID.test(reference))fail('Enter a valid existing provider payment ID.');
  const expected=decimal(expectedPrice), expectedCode=currency(expectedCurrency);
  if(expected===null||expected===0n||!expectedCode)fail('Enter the original positive quoted price and currency.');
  if(typeof expectedOrder!=='string'||expectedOrder.length>160||expectedOrder.trim()!==expectedOrder||
    typeof expectedAsset!=='string'||(expectedAsset!==''&&!currency(expectedAsset)))fail('Check the original order ID and payment asset.');
  const result={referenceSuffix:reference.slice(-4),result:'unreachable',providerStatus:null,priceMatch:'unavailable',quoteMatch:'unavailable',orderMatch:'unavailable',assetMatch:'unavailable'};
  try {
    const response=await fetch('https://api.nowpayments.io/v1/payment/'+reference,{
      method:'GET',headers:{accept:'application/json','x-api-key':supplied},credentials:'omit',
      redirect:'error',signal:AbortSignal.timeout(10000)
    });
    if(response.status===401||response.status===403)result.result='rejected';
    else if(!response.ok)result.result='http_error';
    else {
      result.result='unexpected_response';
      const raw=await response.text();
      if(raw.length<=65536){
        let data;try{data=safeJson(raw);}catch{}
        if(data&&data.payment_id===reference&&REVIEW_STATES.has(data.payment_status)){
          const price=decimal(data.price_amount), quoted=decimal(data.pay_amount), paid=decimal(data.actually_paid);
          const priceCode=currency(data.price_currency), payCode=currency(data.pay_currency);
          if(price!==null&&price>0n&&priceCode&&quoted!==null&&quoted>0n&&paid!==null&&payCode){
            result.result='observed';result.providerStatus=data.payment_status;
            if(expectedOrder)result.orderMatch=data.order_id===expectedOrder?'match':'mismatch';
            if(expectedAsset)result.assetMatch=payCode===currency(expectedAsset)?'match':'mismatch';
            result.priceMatch=price===expected&&priceCode===expectedCode?'match':'mismatch';
            result.quoteMatch=paid===quoted?'equal':paid<quoted?'below':'above';
          }
        }
      }
    }
  }catch{result.result='unreachable';}
  credentialAccess(operator);
  // Store only the reference suffix and comparison categories. Never retain
  // the raw payment response, addresses, amount, currency, transaction hash or key.
  audit(one('SELECT id,name,email FROM admins WHERE id=?',operator),REVIEW_ACTION,JSON.stringify(result));
  return lastPaymentReview(operator);
}
export function lastPaymentReview(operator) {
  credentialAccess(operator);
  const row=one('SELECT created,detail FROM audit WHERE admin_id=? AND action=? ORDER BY id DESC LIMIT 1',operator,REVIEW_ACTION);
  if(!row)return null;
  try{
    const d=JSON.parse(row.detail);
    if(!/^[0-9]{1,4}$/.test(d.referenceSuffix)||!REVIEW_RESULTS.has(d.result)||
       !(d.providerStatus===null||REVIEW_STATES.has(d.providerStatus))||
       !PRICE_MATCH.has(d.priceMatch)||!QUOTE_MATCH.has(d.quoteMatch))return null;
    const orderMatch=d.orderMatch??'unavailable', assetMatch=d.assetMatch??'unavailable';
    if(!PRICE_MATCH.has(orderMatch)||!PRICE_MATCH.has(assetMatch))return null;
    return {referenceSuffix:d.referenceSuffix,result:d.result,providerStatus:d.providerStatus,priceMatch:d.priceMatch,quoteMatch:d.quoteMatch,orderMatch,assetMatch,checked:row.created};
  }catch{return null;}
}
function ensureConfigured() {
  if (!testConfigured()) fail('Enable test mode and configure a sandbox API key first.', 503);
}
function idOf(v) {
  if (typeof v === 'number' && !Number.isSafeInteger(v)) fail('Invalid provider response.', 502);
  if ((typeof v !== 'string' && typeof v !== 'number') || !ID.test(String(v))) fail('Invalid provider response.', 502);
  return String(v);
}
async function request(path, body) {
  ensureConfigured();
  if (path !== '/payment' && !/^\/payment\/[1-9][0-9]{0,29}$/.test(path)) fail('Unsupported sandbox operation.');
  let response;
  try {
    response = await fetch(ROOT + path, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(12000),
      headers: {'x-api-key': key(), 'content-type': 'application/json', accept: 'application/json'},
      ...(body ? { body: JSON.stringify(body) } : {})
    });
  } catch { fail('Could not reach the official sandbox API. Check the test server network.', 502); }
  if (!response.ok) {
    // Do not relay response bodies, credentials, addresses or external diagnostic payloads.
    fail(response.status === 401 || response.status === 403 ? 'Sandbox credentials rejected.' : 'Sandbox API rejected the request.', 502);
  }
  try { return await response.json(); } catch { fail('Sandbox API returned an invalid response.', 502); }
}
function validated(data, entry) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) fail('Invalid provider response.', 502);
  const provider = idOf(data.payment_id);
  if ((entry.provider_id && entry.provider_id !== provider) || data.order_id !== entry.id ||
      String(data.price_currency).toLowerCase() !== 'usd' ||
      !(data.price_amount === PRICE || data.price_amount === String(PRICE) || /^100\.0+$/.test(String(data.price_amount))) ||
      data.pay_currency !== entry.currency || !STATES.has(data.payment_status)) fail('Sandbox response did not match this test request.', 502);
  return { provider, status: data.payment_status };
}
const get = id => one('SELECT * FROM nowpayments_test_runs WHERE id=?',id);
function save(id, prior, provider, status) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const current = get(id);
    if (!current || current.status !== prior.status || current.updated !== prior.updated) fail('Test was updated elsewhere; refresh again.',409);
    run('UPDATE nowpayments_test_runs SET provider_id=?,status=?,updated=? WHERE id=?',provider,status,now(),id);
    if(prior.status !== status) run('INSERT INTO nowpayments_test_events(run_id,status,created) VALUES(?,?,?)',id,status,now());
    db.exec('COMMIT');
  } catch(e) { db.exec('ROLLBACK'); throw e; }
  return get(id);
}
export async function createTest(operator, id, currency, scenario) {
  access(operator); ensureConfigured();
  if (typeof id !== 'string' || !UUID.test(id) || !TEST_CURRENCIES.includes(currency) || !TEST_CASES.includes(scenario)) fail('Invalid provider test selection.');
  const old = get(id);
  if (old) {
    if (old.operator !== operator || old.currency !== currency || old.scenario !== scenario) fail('Conflicting test reference.',409);
    return old; // a repeated form submission never makes another payment request
  }
  run('INSERT INTO nowpayments_test_runs VALUES(?,?,?,?,NULL,?,?,?)',id,operator,scenario,currency,'creating',now(),now());
  const pending = get(id);
  try {
    const data = await request('/payment', {
      price_amount: PRICE, price_currency: 'usd', pay_currency: currency, order_id: id,
      order_description: 'Whitmore provider sandbox test - no real funds', case: scenario
    });
    const result = validated(data,pending);
    access(operator);
    return save(id,pending,result.provider,result.status);
  } catch (e) {
    // An interrupted POST may have succeeded upstream; do not auto-retry it.
    save(id,pending,null,'unverified');
    throw e;
  }
}
export async function refreshTest(operator,id) {
  access(operator); ensureConfigured();
  if (typeof id !== 'string' || !UUID.test(id)) fail('Invalid test reference.');
  const entry = get(id);
  if (!entry || entry.operator !== operator) fail('Test not found.',404);
  if (!entry.provider_id) fail('Test has no verified provider ID; start a new test.');
  const data = await request('/payment/'+idOf(entry.provider_id));
  const result = validated(data,entry);
  access(operator);
  return save(id,entry,result.provider,result.status);
}
export function listTests(operator) {
  access(operator);
  return all('SELECT * FROM nowpayments_test_runs WHERE operator=? ORDER BY created DESC,id DESC LIMIT 50',operator)
    .map(entry=>({...entry,events:all('SELECT status,created FROM nowpayments_test_events WHERE run_id=? ORDER BY id LIMIT 100',entry.id)}));
}
export function testResult(entry) {
  const expected = {success:'finished',failed:'failed',partially_paid:'partially_paid'}[entry.scenario];
  return entry.status===expected ? 'Expected test result observed' : 'Not yet matched';
}
