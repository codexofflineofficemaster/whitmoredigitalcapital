/** The live NOWPayments connection. It can create a payment to receive, and read one. It has no way to send crypto out. */
import { setting } from './db.js';
import { fail } from './ledger.js';

const ROOT = 'https://api.nowpayments.io/v1';
/** Our coin and network, and NOWPayments' code for it. */
export const CODES = Object.freeze({
  'LTC:litecoin': 'ltc', 'TRX:tron': 'trx', 'SOL:solana': 'sol', 'BNB:bsc': 'bnbbsc', 'DOGE:dogecoin': 'doge', 'USDT:solana': 'usdtsol', 'USDT:bsc': 'usdtbsc', 'USDT:tron': 'usdttrc20', 'USDT:ethereum': 'usdterc20', 'ETH:ethereum': 'eth', 'BTC:bitcoin': 'btc',
  'USDC:solana': 'usdcsol', 'USDC:ethereum': 'usdc', 'DAI:ethereum': 'dai', 'BCH:bitcoincash': 'bch', 'ADA:cardano': 'ada', 'AVAX:avalanche': 'avaxc', 'LINK:ethereum': 'link',
});
// Convert decimal text to a fixed 30-place integer without floating point.
// JSON numeric tokens are preserved by the reviver below, including exponents.
export function decimal(v) {
  if(typeof v!=='string'||v.length>100)return null;
  const m=/^(0|[1-9][0-9]{0,59})(?:\.([0-9]{1,60}))?(?:[eE]([+-]?[0-9]{1,2}))?$/.exec(v);
  if(!m)return null;
  const frac=m[2]||'', exp=Number(m[3]||0), scale=30+exp-frac.length;
  if(scale<0||scale>60||m[1].length+frac.length+scale>100)return null;
  return BigInt(m[1]+frac)*10n**BigInt(scale);
}
export function safeJson(raw) {
  return JSON.parse(raw,(key,value,context)=>{
    if(typeof value!=='number')return value;
    // If the runtime cannot expose original numeric tokens, reject nonintegers
    // rather than silently rounding a monetary value.
    if(typeof context?.source==='string')return context.source;
    if(Number.isSafeInteger(value))return String(value);
    throw new Error('Numeric precision unavailable.');
  });
}
/** Numbers in the answer stay exactly as they were sent, as text. */
export const call = (path, o) => callOnce(path, o);
async function callOnce(path, { body, key = setting('nowpayments_key') } = {}) {
  if (!key) fail('NOWPayments is not connected yet.', 503);
  let r;
  try {
    r = await fetch(ROOT + path, { method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(15e3), headers: { 'x-api-key': key, accept: 'application/json', ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  } catch { fail('NOWPayments could not be reached. Please try again in a minute.', 502); }
  if (r.status === 401 || r.status === 403) fail('NOWPayments did not accept the API key.', 502);
  if (r.status === 429) fail('NOWPayments is busy. Please try again in a minute.', 503);
  let d = null; try { d = safeJson(await r.text()); } catch { /* handled below */ }
  if (!r.ok) {
    const code = typeof d?.code === 'string' ? d.code.replace(/[^A-Z_]/g, '').slice(0, 40) : '';
    throw Object.assign(new Error(/MINIMAL|MINIMUM/.test(code) ? 'That is below the smallest amount NOWPayments accepts for this coin. Try a little more, or another coin.' : `NOWPayments refused the request${code ? ` (${code})` : ''}.`), { status: r.status < 500 ? 400 : 502, refused: r.status < 500 });
  }
  if (!d || typeof d !== 'object') fail('NOWPayments sent an answer we could not read.', 502);
  return d;
}
/** The smallest payment for each coin right now. It changes with network fees and with the wallet the payout goes to. */
export async function minimums(key) {
  const out = {};
  // One pause when they ask us to slow down, because this asks about many coins in a row.
  const call = (path, o) => callOnce(path, o).catch(async (e) => { if (e.status !== 503) throw e; await new Promise((f) => setTimeout(f, 2500)); return callOnce(path, o); });
  for (const [asset, code] of Object.entries(CODES)) {
    try {
      const ask = `/min-amount?currency_from=${code}&fiat_equivalent=usd`;
      // Without a second coin the answer is for the account's own payout wallet. If none is set, ask for the same coin in and out.
      const d = await call(ask, { key }).catch((e) => { if (!e.refused) throw e; return call(`${ask}&currency_to=${code}`, { key }); }), coin = Number(d.min_amount), usd = Number(d.fiat_equivalent);
      if (coin > 0) out[asset] = { coin: String(d.min_amount), usd: usd > 0 ? usd : null };
    } catch (e) { if (!e.refused) throw e; /* This coin is not available on the account. */ }
  }
  return out;
}
