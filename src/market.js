/** Public market prices, exchange rates and news headlines. For information only: nothing here sets a Whitmore rate. */
import { one, run, now, setting } from './db.js';
import { fetchPage } from './rates.js';

export const COINS = { BTC: 'Bitcoin', ETH: 'Ether', SOL: 'Solana', XRP: 'XRP', ADA: 'Cardano', LINK: 'Chainlink', LTC: 'Litecoin', USDC: 'USD Coin', DOGE: 'Dogecoin', DOT: 'Polkadot', AVAX: 'Avalanche', BCH: 'Bitcoin Cash', XLM: 'Stellar', UNI: 'Uniswap', AAVE: 'Aave', DAI: 'Dai', USDT: 'Tether', TRX: 'TRON', BNB: 'BNB' };
const KRAKEN = { BTC: 'XBT', DOGE: 'XDG' };
const pair = (c) => `${KRAKEN[c] || c}USD`;
export const coins = () => [...new Set(setting('market_coins').toUpperCase().split(/[\s,]+/))].filter((c) => c in COINS).slice(0, 16);
const pick = (result, c) => { const p = KRAKEN[c] || c; return result[`${p}USD`] || result[`X${p}ZUSD`] || result[`${c}/USD`]; };

/** Coins customers can hold. Their prices are fetched even when they are not on the public list. */
export const HELD = ['BTC', 'BCH', 'ETH', 'USDT', 'USDC', 'SOL', 'LTC', 'DOGE', 'TRX', 'BNB', 'LINK', 'AVAX', 'ADA', 'DAI'];
/** Currencies with a daily European Central Bank rate. Customers can keep a balance in each. */
export const CASH = 'USD EUR GBP CAD AUD CHF JPY CNY HKD SGD INR KRW THB IDR PHP ILS TRY BRL MXN SEK NOK DKK PLN CZK HUF RON'.split(' ');
const priced = () => [...new Set([...coins(), ...HELD])];
const load = (key) => { const r = one('SELECT * FROM feeds WHERE key=?', key); return r ? { ...r, data: r.data && JSON.parse(r.data) } : { data: null, fetched: null, error: null }; };
export const status = (key) => { const { fetched, error } = load(key); return { fetched, error }; };
const save = (key, data) => run('INSERT INTO feeds(key,data,fetched,error) VALUES(?,?,?,NULL) ON CONFLICT(key) DO UPDATE SET data=excluded.data,fetched=excluded.fetched,error=NULL', key, JSON.stringify(data), now());
/** Run one update. Never throws, so a source that is down cannot stop the site. */
async function update(key, work) {
  try { save(key, await work()); return true; } catch (e) {
    run('INSERT INTO feeds(key,error) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET error=excluded.error', key, String(e.message).slice(0, 300)); return false;
  }
}
const kraken = async (path, read) => { const d = JSON.parse(await read(`https://api.kraken.com/0/public/${path}`)); if (d.error?.length || !d.result) throw new Error(`Kraken: ${d.error?.join(', ') || 'no result'}`); return d.result; };
const good = (n) => Number.isFinite(n) && n > 0;

export const refreshPrices = (read = fetchPage) => setting('market_on') === '1' && update('prices', async () => {
  const r = await kraken(`Ticker?pair=${priced().map(pair).join(',')}`, read);
  const out = Object.fromEntries(priced().map((c) => [c, Number(pick(r, c)?.c?.[0])]).filter(([, p]) => good(p)));
  if (!Object.keys(out).length) throw new Error('Kraken sent no prices.');
  return out;
});
/** Hourly closes for the last seven days, one coin at a time to stay polite to a free service. */
export const refreshCharts = (read = fetchPage, pause = 1200) => setting('market_on') === '1' && update('charts', async () => {
  const out = load('charts').data || {}, since = Math.floor(Date.now() / 1000) - 7 * 86400; let ok = 0;
  for (const c of coins()) {
    try { const r = await kraken(`OHLC?pair=${pair(c)}&interval=60&since=${since}`, read); const rows = Object.entries(r).find(([k]) => k !== 'last')?.[1]; const s = (rows || []).map((x) => [Number(x[0]), Number(x[4])]).filter(([, p]) => good(p)); if (s.length > 24) { out[c] = s; ok++; } } catch (e) { if (!ok && c === coins().at(-1)) throw e; }
    await new Promise((f) => setTimeout(f, pause));
  }
  if (!ok) throw new Error('Kraken sent no price history.');
  return out;
});
export const refreshFx = (read = fetchPage) => setting('market_on') === '1' && update('fx', async () => {
  const xml = await read('https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml');
  const eur = Object.fromEntries([...xml.matchAll(/currency=['"]([A-Z]{3})['"]\s+rate=['"]([\d.]+)['"]/g)].map(([, c, r]) => [c, Number(r)]).filter(([, r]) => good(r))), day = xml.match(/time=['"](\d{4}-\d\d-\d\d)['"]/)?.[1];
  if (!eur.USD || !day) throw new Error('The European Central Bank sent no rates.');
  const perUsd = { USD: 1, EUR: 1 / eur.USD };
  for (const [c, r] of Object.entries(eur)) if (c !== 'USD') perUsd[c] = r / eur.USD;
  return { day, perUsd };
});

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', hellip: '…' };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => { if (e[0] !== '#') return NAMED[e.toLowerCase()] ?? m; const n = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return n > 31 && n < 0x110000 ? String.fromCodePoint(n) : ''; });
const tag = (item, t) => { const m = item.match(new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>`, 'i')); if (!m) return ''; const c = m[1].match(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/); return decode(c ? c[1] : m[1]).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim(); };
/** Titles, links and dates from an RSS feed. The text is untrusted: it is only ever shown escaped. */
export function parseRss(xml, source) {
  return [...String(xml).matchAll(/<item[\s>][\s\S]*?<\/item>/gi)].slice(0, 40).flatMap(([item]) => {
    const title = tag(item, 'title').slice(0, 200), when = Date.parse(tag(item, 'pubDate'));
    let u; try { u = new URL(tag(item, 'link')); } catch { return []; }
    if (!title || u.protocol !== 'https:' || !Number.isFinite(when) || when > Date.now() + 36e5) return [];
    for (const k of [...u.searchParams.keys()]) if (k.startsWith('utm_')) u.searchParams.delete(k);
    return [{ title, url: u.href, source, at: new Date(when).toISOString() }];
  });
}
export const feeds = () => setting('news_feeds').split('\n').map((l) => l.split('|').map((x) => x.trim())).filter(([n, u]) => n && /^https:\/\//.test(u || '')).slice(0, 10);
export const refreshNews = (read = fetchPage) => setting('news_on') === '1' && update('news', async () => {
  const old = load('news').data || {}, out = {}, bad = [];
  await Promise.all(feeds().map(async ([name, url]) => { try { const l = parseRss(await read(url), name); if (!l.length) throw new Error('no stories'); out[name] = l; } catch (e) { bad.push(`${name}: ${e.message}`); if (old[name]) out[name] = old[name]; } }));
  if (!Object.keys(out).length && feeds().length) throw new Error(bad.join(' '));
  out[' problems'] = bad; return out;
});
export const newsProblems = () => load('news').data?.[' problems'] || [];
export function news(limit = 60, each = 30) {
  if (setting('news_on') !== '1') return [];
  const d = load('news').data || {}, stop = setting('news_block').toLowerCase().split(',').map((x) => x.trim()).filter(Boolean), used = {}, seen = new Set();
  return feeds().flatMap(([n]) => d[n] || []).filter((x) => !stop.some((w) => x.title.toLowerCase().includes(w))).sort((a, b) => b.at.localeCompare(a.at))
    .filter((x) => { const k = x.title.toLowerCase(); if (seen.has(k) || (used[x.source] = (used[x.source] || 0) + 1) > each) return false; seen.add(k); return true; }).slice(0, limit);
}
/** What visitors see. Prices more than a day old are left out rather than shown as if they were current. */
export function market() {
  const p = load('prices'), h = load('charts').data || {};
  if (setting('market_on') !== '1' || !p.data || Date.now() - Date.parse(p.fetched) > 864e5) return { at: null, coins: [] };
  return { at: p.fetched, coins: coins().filter((c) => p.data[c]).map((c) => {
    const s = h[c] || [], day = Date.now() / 1000 - 86400, then = s.findLast(([t]) => t + 3600 <= day)?.[1], fresh = s.length && s.at(-1)[0] > Date.now() / 1000 - 3 * 3600;
    return { sym: c, name: COINS[c], price: p.data[c], change: fresh && then ? (p.data[c] / then - 1) * 100 : null, line: fresh ? s.filter((_, i) => i % 4 === 0).map(([, x]) => x).concat(p.data[c]) : [] };
  }) };
}
/** US dollar price of one coin or currency, or null when there is no price from the last day. */
export function usdPrice(sym) {
  if (CASH.includes(sym)) { const r = sym === 'USD' ? 1 : fx()?.perUsd[sym]; return r ? 1 / r : null; }
  const p = load('prices'); return setting('market_on') === '1' && p.data?.[sym] && Date.now() - Date.parse(p.fetched) < 864e5 ? p.data[sym] : null; }
/** The same price, but only when it is at most ten minutes old. For decisions about a loan. */
export const freshPrice = (sym) => (sym === 'USDT' || CASH.includes(sym) || Date.now() - Date.parse(load('prices').fetched) < 6e5 ? usdPrice(sym) : null);
/** For converting: a market price at most three minutes old, or today's central bank rate for a currency. */
export const livePrice = (sym) => (CASH.includes(sym) || Date.now() - Date.parse(load('prices').fetched) < 18e4 ? usdPrice(sym) : null);
export function fx() { const r = load('fx'); return setting('market_on') === '1' && r.data && Date.now() - Date.parse(r.data.day) < 10 * 864e5 ? r.data : null; }
