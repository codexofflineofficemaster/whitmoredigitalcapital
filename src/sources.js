/**
 * Where people come from, without cookies and without keeping anything on their device.
 * The first page someone opens tells us the website or advert that sent them. We remember that for a day, in memory only,
 * under a code made from their connection and a random key that is lost when the server stops. Only daily totals are stored.
 */
import crypto from 'node:crypto';
import { all, one, run, now } from './db.js';
import { SITE_URL } from './env.js';
import { spentIn } from './spend.js';

export const CHANNELS = { search: 'Search engines', ai: 'AI assistants', google_ads: 'Google ads', meta_ads: 'Facebook and Instagram ads', ads: 'Other adverts', social: 'Social media', email: 'Email', partner: 'Partners', referral: 'Other websites', direct: 'Came directly, or not known' };
export const HEARD = { search: 'A search engine', ai: 'An AI assistant', social: 'Social media', advert: 'An advert', friend: 'A friend or colleague', adviser: 'A financial adviser', news: 'An article or news site', webinar: 'A webinar', other: 'Somewhere else' };
export const HEARD_OPTIONS = [['', 'Choose, if you like'], ...Object.entries(HEARD)];
const HOSTS = [
  ['ai', /(^|\.)(chatgpt\.com|openai\.com|perplexity\.ai|claude\.ai|gemini\.google\.com|copilot\.microsoft\.com|deepseek\.com|grok\.com)$/],
  ['search', /(^|\.)(google\.[a-z.]{2,6}|bing\.com|duckduckgo\.com|ecosia\.org|yandex\.[a-z]{2,3}|baidu\.com|naver\.com|seznam\.cz|search\.yahoo\.com|yahoo\.co\.jp|qwant\.com|startpage\.com|search\.brave\.com)$/],
  ['email', /^(mail\.google\.com|outlook\.(live|office)\.com|mail\.yahoo\.com)$/],
  ['social', /(^|\.)(facebook\.com|instagram\.com|threads\.net|linkedin\.com|lnkd\.in|x\.com|twitter\.com|t\.co|youtube\.com|youtu\.be|tiktok\.com|reddit\.com|telegram\.org|t\.me|whatsapp\.com|discord\.com|medium\.com|pinterest\.com)$/],
];
const tidy = (s) => (typeof s === 'string' ? s : '').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 60);
/** Reads the address someone arrived at and the website before it. Returns { channel, campaign, known }. */
export function classify(query = {}, referer = '') {
  const src = tidy(query.utm_source).toLowerCase(), medium = tidy(query.utm_medium).toLowerCase(), campaign = tidy(query.utm_campaign), is = (channel) => ({ channel, campaign, known: true });
  const paid = /^(cpc|ppc|paid|ads?|display|paid[ _-]?(social|search))$/.test(medium);
  if (medium === 'partner' || src === 'partner') return is('partner');
  if (query.gclid || query.gbraid || query.wbraid || (paid && /google|youtube|adwords/.test(src))) return is('google_ads');
  if (paid && /facebook|instagram|meta|^fb$|^ig$/.test(src)) return is('meta_ads');
  if (paid || query.msclkid || query.ttclid) return is('ads');
  if (medium === 'email' || src === 'newsletter') return is('email');
  if (medium === 'social' || query.fbclid) return is('social');
  let host = ''; try { host = new URL(referer).hostname.toLowerCase(); } catch { /* none, or not an address */ }
  if (host && host !== new URL(SITE_URL).hostname) return is(host === 'mail.google.com' ? 'email' : HOSTS.find(([, re]) => re.test(host))?.[0] || 'referral');
  return src ? is('referral') : { channel: 'direct', campaign, known: false };
}

const KEY = crypto.randomBytes(32), DAY = 864e5, seen = new Map();
const ROBOT = /bot|crawl|spider|slurp|preview|monitor|curl|wget|python|node|axios|headless|lighthouse|facebookexternalhit/i;
const who = (req) => crypto.createHmac('sha256', KEY).update(`${req.ip}|${req.get('user-agent') || ''}`).digest('base64');
setInterval(() => { for (const [k, v] of seen) if (v.until < Date.now()) seen.delete(k); }, 10 * 60e3).unref();
/** Made-up campaign names cannot fill the disk: after 200 different ones in a day the rest are counted together. */
function count(day, channel, campaign, n) {
  const name = !campaign || one('SELECT 1 FROM sales_visits WHERE day=? AND channel=? AND campaign=?', day, channel, campaign) || one('SELECT count(*) n FROM sales_visits WHERE day=?', day).n < 200 ? campaign : 'other';
  run('INSERT INTO sales_visits VALUES(?,?,?,?) ON CONFLICT(day,channel,campaign) DO UPDATE SET n=max(0,n+excluded.n)', day, channel, name, n);
  return name;
}
export function arrive(req, _res, next) {
  if (req.method !== 'GET' || req.customer || req.admin || !(req.get('accept') || '').includes('text/html') || ROBOT.test(req.get('user-agent') || 'bot') || /^\/(admin|account|chat|hooks|verify|reset|unsubscribe|newsletter|call|webinars\/place)(\/|$)/.test(req.path)) return next();
  const k = who(req), old = seen.get(k), fresh = old?.until > Date.now() ? old : null, got = classify(req.query, req.get('referer'));
  if (!fresh && seen.size < 50000) {
    const day = now().slice(0, 10);
    seen.set(k, { channel: got.channel, campaign: count(day, got.channel, got.campaign, 1), day, until: Date.now() + DAY });
  } else if (fresh?.channel === 'direct' && got.known) {
    // They came back the same day through something we can name, which says more than "directly".
    count(fresh.day, 'direct', fresh.campaign, -1);
    Object.assign(fresh, { channel: got.channel, campaign: count(fresh.day, got.channel, got.campaign, 1) });
  }
  next();
}
export function sourceOf(req) { const v = seen.get(who(req)); return v && v.until > Date.now() ? { channel: v.channel, campaign: v.campaign } : { channel: 'direct', campaign: '' }; }
export const heardOf = (v) => (Object.hasOwn(HEARD, v) ? v : null);

/** One thing somebody did, with where they came from. kind: newsletter, enquiry, call, webinar, account or customer. */
export const touch = (kind, src, { customerId = null, leadId = null, heard = null } = {}) =>
  run('INSERT INTO sales_touches(kind,channel,campaign,heard,customer_id,lead_id,created) VALUES(?,?,?,?,?,?,?)', kind, src.channel, src.campaign || '', heard, customerId, leadId, now());

export const KINDS = ['newsletter', 'enquiry', 'call', 'webinar', 'account', 'customer'];
/** months: a list such as ['2026-11', '2026-12']. */
export function channelReport(months) {
  const from = months[0], to = months.at(-1), rows = Object.fromEntries(Object.keys(CHANNELS).map((c) => [c, { channel: c, visits: 0, spend: 0, ...Object.fromEntries(KINDS.map((k) => [k, 0])) }]));
  for (const x of all('SELECT channel,sum(n) n FROM sales_visits WHERE substr(day,1,7) BETWEEN ? AND ? GROUP BY channel', from, to)) if (rows[x.channel]) rows[x.channel].visits = x.n;
  for (const x of all('SELECT channel,kind,count(*) n FROM sales_touches WHERE substr(created,1,7) BETWEEN ? AND ? GROUP BY channel,kind', from, to)) if (rows[x.channel] && KINDS.includes(x.kind)) rows[x.channel][x.kind] = x.n;
  for (const [c, x] of Object.entries(spentIn(`${from}-01`, new Date(Date.UTC(+to.slice(0, 4), +to.slice(5), 0)).toISOString().slice(0, 10)))) if (rows[c]) rows[c].spend = x.cost;
  const campaigns = new Map(), at = (x) => { const k = `${x.channel}|${x.campaign}`; if (!campaigns.has(k)) campaigns.set(k, { channel: x.channel, campaign: x.campaign, visits: 0, enquiry: 0, account: 0, customer: 0 }); return campaigns.get(k); };
  for (const x of all("SELECT channel,campaign,sum(n) n FROM sales_visits WHERE campaign<>'' AND substr(day,1,7) BETWEEN ? AND ? GROUP BY channel,campaign", from, to)) at(x).visits = x.n;
  for (const x of all("SELECT channel,campaign,kind,count(*) n FROM sales_touches WHERE campaign<>'' AND kind IN ('enquiry','account','customer') AND substr(created,1,7) BETWEEN ? AND ? GROUP BY channel,campaign,kind", from, to)) at(x)[x.kind] = x.n;
  const heard = all("SELECT heard,sum(kind='account') accounts,count(*) n FROM sales_touches WHERE heard IS NOT NULL AND substr(created,1,7) BETWEEN ? AND ? GROUP BY heard ORDER BY n DESC", from, to);
  return { rows: Object.values(rows).sort((a, b) => b.customer - a.customer || b.account - a.account || b.visits - a.visits), campaigns: [...campaigns.values()].sort((a, b) => b.customer - a.customer || b.account - a.account || b.visits - a.visits).slice(0, 50), heard };
}
