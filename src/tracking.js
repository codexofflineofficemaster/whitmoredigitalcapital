/** The monthly search report: Google positions from Search Console, and what AI tools say when they are asked the team's questions. */
import crypto from 'node:crypto';
import { all, one, run, now, setting, setSetting } from './db.js';
import { askWeb, WEB_AI } from './ai.js';
import { report } from './health.js';
import { SITE_URL } from './env.js';

const lines = (k) => [...new Set(setting(k).split('\n').map((x) => x.trim()).filter(Boolean))];
export const phrases = () => lines('track_phrases').slice(0, 40);
export const questions = () => lines('track_questions').slice(0, 20);
export const months = () => all('SELECT month FROM search_months UNION SELECT month FROM ai_mentions ORDER BY month DESC').map((x) => x.month);
export const monthOf = (t = Date.now()) => new Date(t).toISOString().slice(0, 7);
export const before = (month) => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7); };
const lastDay = (month) => { const [y, m] = month.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };

// ---- Google Search Console
/** Reads the key file that Google gives for a service account. Only the two parts that are needed are kept. */
export function readKey(text) {
  let k; try { k = JSON.parse(text); } catch { throw new Error('That is not the key file. Open the file that Google downloaded and copy everything in it.'); }
  if (k.type !== 'service_account' || !/^[^\s@]+@[^\s@]+\.gserviceaccount\.com$/.test(k.client_email || '')) throw new Error('That file is not a service account key.');
  try { if (crypto.createPrivateKey(k.private_key).asymmetricKeyType !== 'rsa') throw new Error(); } catch { throw new Error('The private key in that file cannot be read. Create a new key at Google.'); }
  return JSON.stringify({ client_email: k.client_email, private_key: k.private_key });
}
export const googleMail = () => { try { return JSON.parse(setting('google_key')).client_email; } catch { return ''; } };
export const googleReady = () => !!(googleMail() && setting('google_site'));
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
async function send(url, o, what) {
  let r; try { r = await fetch(url, { method: 'POST', signal: AbortSignal.timeout(30000), ...o }); } catch { throw new Error('Google could not be reached.'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(r.status === 403 ? `Google refused. Add ${googleMail()} as a user of the property in Search Console, and check that the Search Console API is on.` : `Google ${what}: ${String(d.error_description || d.error?.message || r.status).slice(0, 200)}`);
  return d;
}
async function login() {
  const k = JSON.parse(setting('google_key')), at = Math.floor(Date.now() / 1000);
  const body = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: k.client_email, scope: 'https://www.googleapis.com/auth/webmasters.readonly', aud: 'https://oauth2.googleapis.com/token', iat: at, exp: at + 3600 })}`;
  const sign = crypto.sign('RSA-SHA256', Buffer.from(body), k.private_key).toString('base64url');
  return (await send('https://oauth2.googleapis.com/token', { body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${body}.${sign}` }) }, 'did not accept the key')).access_token;
}
const row = (r) => ({ name: r.keys?.[0] || '', clicks: r.clicks || 0, shown: r.impressions || 0, place: r.position ?? null });
/** Saves one month. Nothing is saved unless every part arrived, so a report is never half full. */
export async function fetchGoogle(month) {
  try {
    const key = await login(), url = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(setting('google_site'))}/searchAnalytics/query`;
    const ask = async (dimensions, rowLimit, extra) => ((await send(url, { headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify({ startDate: `${month}-01`, endDate: lastDay(month), dimensions, rowLimit, ...extra }) }, 'did not answer')).rows || []).map(row);
    const got = { total: (await ask([], 1))[0] || row({}), phrases: await ask(['query'], 5000), pages: await ask(['page'], 200), countries: await ask(['country'], 60) };
    // Google's own AI answers. Their numbers begin on 18 May 2026.
    if (month >= '2026-05') got.ai = { total: (await ask([], 1, { scope: 'generativeAi' }))[0] || row({}), pages: await ask(['page'], 100, { scope: 'generativeAi' }) };
    run("INSERT INTO search_months VALUES(?,'google',?,?) ON CONFLICT(month,kind) DO UPDATE SET data=excluded.data,fetched=excluded.fetched", month, JSON.stringify(got), now());
    report('google_search'); return got;
  } catch (e) { report('google_search', e); throw e; }
}
export const google = (month) => { const r = one("SELECT data,fetched FROM search_months WHERE month=? AND kind='google'", month); return r ? { ...JSON.parse(r.data), fetched: r.fetched } : null; };

// ---- AI tools
export const aiTools = () => WEB_AI.filter((p) => setting(`${p}_on`) === '1' && setting(`${p}_key`));
const flat = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** A question that names the company would always bring the name back, so it proves nothing. */
export const namesUs = (q) => ` ${flat(q)} `.includes(' whitmore ') || flat(q).includes(flat(setting('company_name')));
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
export async function askOne(month, provider, question) {
  const old = one('SELECT * FROM ai_mentions WHERE month=? AND provider=? AND question=?', month, provider, question);
  if (old && (!old.error || old.tries >= 3)) return false;
  let named = null, linked = null, answer = null, sites = [], error = null;
  try {
    const r = await askWeb(provider, question);
    sites = [...new Set(r.links.map(host).filter(Boolean))].slice(0, 20); answer = r.text.slice(0, 4000);
    named = flat(r.text).includes(flat(setting('company_name'))) ? 1 : 0; linked = sites.includes(host(SITE_URL)) ? 1 : 0;
  } catch (e) { error = String(e.message).slice(0, 300); }
  run('INSERT INTO ai_mentions(month,provider,question,named,linked,answer,sites,error,asked) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(month,provider,question) DO UPDATE SET named=excluded.named,linked=excluded.linked,answer=excluded.answer,sites=excluded.sites,error=excluded.error,tries=tries+1,asked=excluded.asked', month, provider, question, named, linked, answer, JSON.stringify(sites), error, now());
  return true;
}
let asking = false;
export const busy = () => asking;
export async function askAll(month = monthOf()) {
  if (asking) return; asking = true;
  try { for (const p of aiTools()) for (const q of questions()) if (!namesUs(q)) await askOne(month, p, q); } finally { asking = false; }
}
export const mentions = (month) => all('SELECT * FROM ai_mentions WHERE month=? ORDER BY provider,id', month).map((x) => ({ ...x, sites: JSON.parse(x.sites) }));

/** Runs once a day. Google needs a few days to finish its numbers, so last month is read from the 5th. */
let checked = '';
export async function monthly(at = Date.now()) {
  const day = new Date(at).toISOString().slice(0, 10);
  if (checked === day) return; checked = day;
  const last = before(monthOf(at));
  if (setting('google_on') === '1' && googleReady() && Number(day.slice(8)) >= 5 && !google(last)) await fetchGoogle(last).catch(() => { /* shown on System health, and tried again tomorrow */ });
  if (setting('track_ai') === '1') await askAll(monthOf(at));
}
export const connect = (key, site) => { setSetting('google_key', key); setSetting('google_site', site); };
