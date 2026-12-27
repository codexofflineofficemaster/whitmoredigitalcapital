/**
 * Advert campaigns and their spending. A person starts them and changes them; AI only suggests.
 * What should be true is written to the database first. settle() then brings the network in line, and tries again every minute until it is.
 * remote=1 means that the network may be showing the adverts, so it is set before asking and cleared only after the network confirmed the pause.
 */
import { all, one, run, now, setting, setSetting, audit } from './db.js';
import { day } from './markets.js';
import { mayPublish } from './outreach-gate.js';
import { addSwitch } from './go-live.js';
import { NETWORKS, networkName, networkBlocks, connection, call, anyReal } from './ad-networks.js';
import { getItem, problems as pageProblems, liveCopy, latestCopy, saveWords, wordProblems, hasRisk, split, words, pageUrl } from './content.js';
import { anchor } from './html.js';
import { askJson } from './ai.js';
import { tellSales } from './sales.js';
import { SITE_URL } from './env.js';

const wrong = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
export const STATES = { draft: 'Draft', running: 'Running', resting: 'Resting until tomorrow', stopped: 'Stopped', ended: 'Finished' };
export const dollars = (c) => `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** From "1,250.50" to cents, or null. */
export const cents = (s) => (/^\d{1,3}(,?\d{3})*(\.\d{1,2})?$/.test(String(s).trim()) ? Math.round(Number(String(s).replace(/,/g, '')) * 100) : null);
addSwitch({ key: 'ads_on', name: 'Adverts', service: 'outreach', ready: () => (!anyReal() ? 'No real advert network is connected yet, only the practice ones.' : companyMax() ? '' : 'The most to spend in a month is not set. Add it under Adverts.'), isOn: () => setting('ads_on') === '1', set: (on) => setSetting('ads_on', on ? '1' : '0') });

/** The most that all campaigns together may spend in a month. Zero means that nothing may be spent. */
export const companyMax = () => Number(setting('ads_month_max')) || 0;
export function setCompanyMax(amount, admin) { if (admin?.role !== 'super') wrong('Only a super admin can change this.', 403); if (!(amount >= 0)) wrong('Write an amount in dollars.'); setSetting('ads_month_max', String(amount)); audit(admin, 'Changed the advert budget of the company', `${dollars(amount)} a month`); }

export const getCampaign = (id) => one('SELECT * FROM ad_campaigns WHERE id=?', Number(id) || 0);
export const campaigns = () => all("SELECT * FROM ad_campaigns ORDER BY state IN ('running','resting') DESC,id DESC LIMIT 300");
export const adverts = (id) => all('SELECT * FROM ad_adverts WHERE campaign_id=? ORDER BY id', id);
const key = (c) => `ad-${c.id}`;
const sum = (where, ...a) => one(`SELECT coalesce(sum(s.spent),0) n FROM ad_spend s JOIN ad_campaigns c ON c.id=s.campaign_id WHERE ${where}`, ...a).n;
export const spending = (c, at = now()) => ({ today: sum('c.id=? AND s.day=?', c.id, day(at)), month: sum('c.id=? AND substr(s.day,1,7)=?', c.id, day(at).slice(0, 7)), network: sum('c.network=? AND substr(s.day,1,7)=?', c.network, day(at).slice(0, 7)), company: sum('substr(s.day,1,7)=?', day(at).slice(0, 7)) });
export const limitsOf = (c) => ({ today: c.daily, month: c.monthly, network: connection(c.network).budget, company: companyMax() });
const LIMIT = { today: 'daily limit of the campaign', month: 'monthly limit of the campaign', network: 'monthly budget of the network', company: 'monthly budget of the company' };
/** The one place that compares spending with limits: a warning at 80%, the end at 100%. A limit of zero allows nothing. */
export function decide(spent, limits) {
  const full = Object.keys(LIMIT).filter((k) => spent[k] >= limits[k]), warn = Object.keys(LIMIT).filter((k) => !full.includes(k) && spent[k] * 100 >= limits[k] * 80);
  const month = full.find((k) => k !== 'today'), hit = month || full[0];
  return { state: month ? 'stopped' : hit ? 'resting' : 'running', hit, why: hit ? (limits[hit] ? `The ${LIMIT[hit]} is used up: ${dollars(spent[hit])} of ${dollars(limits[hit])}.` : `The ${LIMIT[hit]} is not set.`) : '', warn: warn.map((k) => ({ limit: k, text: `${Math.floor((spent[k] * 100) / limits[k])}% of the ${LIMIT[k]} is used: ${dollars(spent[k])} of ${dollars(limits[k])}.` })) };
}
/** What the network is told as its own limit for the day, so that it stops too if we cannot reach it. */
export function capFor(c, at = now()) { const s = spending(c, at), l = limitsOf(c); return Math.max(0, Math.min(l.today, ...['month', 'network', 'company'].map((k) => s.today + l[k] - s[k]))); }

// ---- Making and changing
const wholeDay = (s) => /^\d{4}-\d\d-\d\d$/.test(s || '') && !Number.isNaN(Date.parse(s));
export function saveCampaign(b, admin) {
  const name = String(b.name || '').trim().slice(0, 120), page = getItem(b.page_id), daily = cents(b.daily), monthly = cents(b.monthly);
  if (!name || !Object.hasOwn(NETWORKS, b.network)) wrong('Give a name and choose a network.');
  if (page?.kind !== 'page') wrong('Choose the landing page that the adverts lead to.');
  if (!wholeDay(b.starts) || !wholeDay(b.ends) || b.ends < b.starts || b.ends < day()) wrong('Check the two dates.');
  checkLimits(daily, monthly);
  const id = Number(run('INSERT INTO ad_campaigns(name,label,network,page_id,daily,monthly,starts,ends,owner,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?)', name, anchor(name).slice(0, 60) || 'campaign', b.network, page.id, daily, monthly, b.starts, b.ends, admin.id, now(), now()).lastInsertRowid);
  audit(admin, 'Made an advert campaign', `${name}, ${networkName(b.network)}, ${dollars(daily)} a day, ${dollars(monthly)} a month`); return getCampaign(id);
}
function checkLimits(daily, monthly) { if (!(daily > 0) || !(monthly > 0)) wrong('Write both limits in dollars, such as 25 or 25.50.'); if (daily > monthly) wrong('The daily limit cannot be higher than the monthly one.'); }
export function setLimits(id, { daily, monthly }, admin) {
  const c = getCampaign(id) || wrong('That campaign does not exist.', 404); checkLimits(daily, monthly);
  run('UPDATE ad_campaigns SET daily=?,monthly=?,updated=? WHERE id=?', daily, monthly, now(), c.id);
  audit(admin, 'Changed advert limits', `${c.name}: from ${dollars(c.daily)} a day and ${dollars(c.monthly)} a month to ${dollars(daily)} and ${dollars(monthly)}`);
}
const asAdvert = (c) => { const p = getItem(c.page_id); return { kind: 'advert', product: p.product, language: p.language, name: `Advert: ${c.name}`.slice(0, 120) }; };
export function writeAdvert(id, b, admin) {
  const c = getCampaign(id) || wrong('That campaign does not exist.', 404), old = b.advert ? one('SELECT * FROM ad_adverts WHERE id=? AND campaign_id=?', Number(b.advert), c.id) : null;
  if (b.advert && !old) wrong('That advert does not exist.', 404);
  const copy = saveWords({ ...asAdvert(c), number: old?.copy }, b, admin); if (!old) run('INSERT INTO ad_adverts(campaign_id,copy,created) VALUES(?,?,?)', c.id, copy.number, now()); return copy;
}
export const dropAdvert = (id, advert, admin) => { if (run('UPDATE ad_adverts SET live=0 WHERE id=? AND campaign_id=?', Number(advert) || 0, Number(id) || 0).changes) audit(admin, 'Removed an advert', `Campaign ${id}, advert ${advert}`); };
export const advertWords = (c, a) => words(latestCopy(a.copy)?.text, asAdvert(c));
const ready = (c) => adverts(c.id).filter((a) => a.live && liveCopy(a.copy));

// ---- May it run?
/** Everything that stands against running it now, apart from the spending. */
export function campaignProblems(c, { at = now(), save = false, actor } = {}) {
  const out = [], add = (code, reason) => { if (!out.some((r) => r.reason === reason)) out.push({ code, reason }); }, page = getItem(c.page_id), [country] = page.countries, list = ready(c), aim = asAdvert(c);
  if (setting('ads_on') !== '1') add('ads_off', 'Adverts are not live yet. A super admin turns them on under Go live, once a real network is connected.');
  if (!connection(c.network).live) add('network_off', `${networkName(c.network)} is stopped.`);
  const no = networkBlocks(c.network, 'advert', page.product, page.countries, at); if (no) add('network_rule', no);
  if (page.state !== 'published') add('page', 'The landing page is not published.'); else for (const r of pageProblems(page, { at }).list) add(r.code, r.reason);
  if (!list.length) add('advert', 'No advert has words that a second person approved.');
  for (const a of list) {
    const text = liveCopy(a.copy).text, claims = wordProblems(text, page.language); if (claims.length) add('claims', claims[0]);
    if (!hasRisk(text, aim)) add('risk', 'The risk line is missing from an advert. Save its words again.');
    for (const r of mayPublish({ product: page.product, audience: page.audience, country, channel: 'advert', campaign: key(c), text }, { at, save, ...(actor && { actor }) }).reasons) add(r.code, r.reason);
  }
  if (day(at) < c.starts) add('dates', `It starts on ${c.starts}.`); if (day(at) > c.ends) add('dates', `It ended on ${c.ends}.`);
  return out;
}
const setState = (c, state, why = null, at = now()) => run('UPDATE ad_campaigns SET state=?,why=?,rest_day=?,updated=? WHERE id=?', state, why, state === 'resting' ? day(at) : null, now(), c.id);
/** One alert for each limit and period. It stays on the page until someone has seen it, and goes to the owner by email. */
function alert(id, text, c) { if (run('INSERT OR IGNORE INTO ad_alerts(key,campaign_id,text,created) VALUES(?,?,?,?)', id, c.id, text, now()).changes) tellSales(c.owner, `Adverts: ${c.name}`, text, `/admin/adverts/${c.id}`); }
export const alerts = () => all('SELECT x.*,c.name FROM ad_alerts x JOIN ad_campaigns c ON c.id=x.campaign_id WHERE x.seen IS NULL ORDER BY x.created DESC LIMIT 50');
export const seenAlerts = () => run('UPDATE ad_alerts SET seen=? WHERE seen IS NULL', now());
export async function start(id, admin, at = now()) {
  const c = getCampaign(id) || wrong('That campaign does not exist.', 404);
  if (!['draft', 'stopped'].includes(c.state)) wrong('This campaign is already running, or is over.', 409);
  const list = campaignProblems(c, { at, save: true, actor: { kind: 'person', id: admin.id } }), money = decide(spending(c, at), limitsOf(c)); if (money.state !== 'running') list.push({ reason: money.why });
  if (list.length) wrong(`Not possible yet. ${list.map((r) => r.reason).join(' ')}`, 409);
  setState(c, 'running'); run('UPDATE ad_campaigns SET seen=? WHERE id=?', at, c.id); audit(admin, 'Started an advert campaign', `${c.name}, at most ${dollars(c.daily)} a day and ${dollars(c.monthly)} a month`);
  await settle(c.id, at);
}
export async function pause(id, admin, why = '') {
  const c = getCampaign(id) || wrong('That campaign does not exist.', 404);
  if (!['running', 'resting'].includes(c.state)) wrong('This campaign is not running.', 409);
  setState(c, 'stopped', `Stopped by ${admin.name}.${why && ` ${why}`}`); audit(admin, 'Stopped an advert campaign', c.name); await settle(c.id);
}

// ---- The network
const link = (c) => { const n = { google: ['google', 'cpc'], meta: ['meta', 'paid_social'] }[c.network] || [c.network, 'paid_social']; return `${SITE_URL}${pageUrl(getItem(c.page_id))}?utm_source=${n[0]}&utm_medium=${n[1]}&utm_campaign=${c.label}`; };
const spec = (c, at) => { const p = getItem(c.page_id); return { name: c.name, country: p.countries[0], language: p.language, cap: capFor(c, at), starts: c.starts, ends: c.ends, adverts: ready(c).map((a) => ({ text: liveCopy(a.copy).text, link: link(c) })) }; };
const working = new Set();
/** Brings the network in line with the database. Never throws: a failure stays visible on the campaign and is tried again. */
export async function settle(id, at = now()) {
  if (working.has(id)) return; working.add(id);
  try {
    for (let turn = 0; turn < 4; turn++) { // Someone may change the campaign while the network answers.
      const c = getCampaign(id);
      if (c.state !== 'running') { if (!c.remote) return; await call(c.network, 'pause', [key(c)], { always: true }); run('UPDATE ad_campaigns SET remote=0,pushed=NULL WHERE id=?', id); continue; }
      const s = spec(c, at), want = JSON.stringify(s); if (c.remote && c.pushed === want) return;
      run('UPDATE ad_campaigns SET remote=1,pushed=NULL WHERE id=?', id); await call(c.network, 'put', [key(c), s]); run('UPDATE ad_campaigns SET pushed=? WHERE id=?', want, id);
    }
  } catch (e) {
    const c = getCampaign(id);
    if (c.state === 'running' && e.refused && !e.waits) { run('UPDATE ad_campaigns SET remote=1 WHERE id=?', id); const why = `${networkName(c.network)} refused the campaign: ${e.message}`; setState(c, 'stopped', why); alert(`stop:${id}:${at}`, why, c); }
    if (c.state !== 'running' && c.remote) alert(`pause:${id}:${day(at)}`, `${networkName(c.network)} has not confirmed that the adverts stopped. Stop them there by hand. Reason: ${e.message}`, c);
  } finally { working.delete(id); }
}
const BLIND = 3 * 36e5, LATE = 3;
/** Reads the spending. Networks correct their figures for a few days, so those days are read again. */
async function readSpending(c, at) {
  const days = Array.from({ length: LATE }, (_, i) => day(new Date(Date.parse(at) - i * 864e5).toISOString())), list = await call(c.network, 'report', [key(c), days], { always: true }), good = (n) => Number.isSafeInteger(n) && n >= 0;
  if (!Array.isArray(list) || list.some((x) => !days.includes(x.day) || !good(x.spent) || !good(x.shown) || !good(x.clicks)) || !list.some((x) => x.day === days[0])) throw new Error('The figures could not be read.');
  for (const x of list) if (x.spent || x.shown || x.clicks || one('SELECT 1 FROM ad_spend WHERE campaign_id=? AND day=?', c.id, x.day)) run('INSERT INTO ad_spend VALUES(?,?,?,?,?,?) ON CONFLICT(campaign_id,day) DO UPDATE SET spent=excluded.spent,shown=excluded.shown,clicks=excluded.clicks,updated=excluded.updated', c.id, x.day, x.spent, x.shown, x.clicks, now());
  run('UPDATE ad_campaigns SET seen=? WHERE id=?', at, c.id);
}
function enforce(c, at) {
  const d = decide(spending(c, at), limitsOf(c)), period = (k) => (k === 'today' ? day(at) : day(at).slice(0, 7));
  for (const w of d.warn) alert(`warn:${c.id}:${w.limit}:${period(w.limit)}`, w.text, c);
  if (day(at) > c.ends) return setState(c, 'ended');
  const list = campaignProblems(c, { at });
  if (list.length) { const why = list.map((r) => r.reason).join(' '); setState(c, 'stopped', why); return alert(`stop:${c.id}:${at}`, `Stopped. ${why}`, c); }
  if (c.state === 'running' && Date.parse(at) - Date.parse(c.seen || c.updated) > BLIND) { const why = `${networkName(c.network)} has not told us the spending for three hours.`; setState(c, 'stopped', why); return alert(`stop:${c.id}:${at}`, `Stopped. ${why}`, c); }
  if (d.state !== 'running') { if (c.state !== d.state) { setState(c, d.state, d.why, at); alert(`full:${c.id}:${d.hit}:${period(d.hit)}`, d.why, c); } return null; }
  // Only the daily limit lets a campaign start again by itself, on the next day.
  if (c.state === 'resting') { if (c.rest_day < day(at)) { setState(c, 'running'); run('UPDATE ad_campaigns SET seen=? WHERE id=?', at, c.id); } else if (spending(c, at).today < c.daily) setState(c, 'running'); }
  return null;
}
let busy = false;
/** Runs every minute. One network that fails does not hold up the others. */
export async function watchAdverts(at = now()) {
  if (busy) return; busy = true;
  try {
    const recent = day(new Date(Date.parse(at) - LATE * 864e5).toISOString()), list = all("SELECT * FROM ad_campaigns c WHERE state IN ('running','resting') OR remote=1 OR EXISTS(SELECT 1 FROM ad_spend s WHERE s.campaign_id=c.id AND s.day>=?)", recent), groups = [...Map.groupBy(list, (c) => c.network).values()];
    await Promise.all(groups.map(async (g) => { for (const c of g) await readSpending(c, at).catch(() => { /* Shown on the connection. Three hours without figures stop the campaign. */ }); }));
    for (const { id } of list) { const c = getCampaign(id); if (['running', 'resting'].includes(c.state)) enforce(c, at); }
    await Promise.all(groups.map(async (g) => { for (const { id } of g) await settle(id, at); }));
  } finally { busy = false; }
}
/** Shows where the warning and the end come, with made-up charges of a tenth of the daily limit. Nothing is saved or sent. */
export function rehearse(c) {
  const out = [], step = Math.max(1, Math.round(c.daily / 10)); let spent = 0, day1 = 1, month = 0;
  const free = { network: 0, company: 0 }, limits = { today: c.daily, month: c.monthly, network: Infinity, company: Infinity };
  for (let i = 0, warned = new Set(); i < 5000; i++) {
    spent += step; month += step; const d = decide({ today: spent, month, ...free }, limits);
    for (const w of d.warn) { const k = `${w.limit}${w.limit === 'today' ? day1 : ''}`; if (!warned.has(k) && (w.limit === 'month' || day1 === 1)) out.push({ day: day1, what: 'Warning', text: w.text }); warned.add(k); }
    if (d.state === 'stopped') { out.push({ day: day1, what: 'Stopped', text: d.why }); return out; }
    if (d.state === 'resting') { if (day1 === 1) out.push({ day: day1, what: 'Resting until the next day', text: d.why }); day1++; spent = 0; }
  }
  return out;
}

// ---- Ideas from AI. A person decides about each one.
export const ideas = (id) => all("SELECT * FROM ad_ideas WHERE campaign_id=? AND state='open' ORDER BY id DESC", id).map((x) => ({ ...x, data: JSON.parse(x.data) }));
export async function askIdeas(id, ask = askJson, at = now()) {
  const c = getCampaign(id) || wrong('That campaign does not exist.', 404), p = getItem(c.page_id), days = all('SELECT day,spent,shown,clicks FROM ad_spend WHERE campaign_id=? ORDER BY day DESC LIMIT 30', c.id);
  if (!days.length) wrong('There are no results to look at yet.', 409);
  const system = `You look at the results of one advert campaign and suggest at most three changes. A person decides about each. Amounts are US cents. Never promise a return, claim safety, insurance or a licence, or put pressure on the reader. Say so when there is too little data.
Return only JSON: {"ideas":[{"kind":"limits","why":"...","daily":cents,"monthly":cents} or {"kind":"pause","why":"..."} or {"kind":"advert","why":"...","headline":"...","body":"at most 300 characters"}]}. The advert is in the language "${p.language}".`;
  const r = await ask(setting('job_marketing_provider'), system, [{ role: 'user', content: JSON.stringify({ limits: { daily: c.daily, monthly: c.monthly }, days, adverts: ready(c).map((a) => split(liveCopy(a.copy).text)) }) }], []);
  let kept = 0;
  for (const x of (Array.isArray(r.ideas) ? r.ideas : []).slice(0, 3)) {
    const why = String(x?.why || '').trim().slice(0, 500), n = (v) => Number.isSafeInteger(v) && v > 0; let data = null;
    if (x?.kind === 'limits' && n(x.daily) && n(x.monthly) && x.daily <= x.monthly && x.monthly <= companyMax()) data = { daily: x.daily, monthly: x.monthly };
    if (x?.kind === 'pause') data = {};
    if (x?.kind === 'advert' && x.headline && x.body && !wordProblems(`${x.headline}\n\n${x.body}`, p.language).length) data = { headline: String(x.headline).slice(0, 200), body: String(x.body).slice(0, 400) };
    if (why && data) { run('INSERT INTO ad_ideas(campaign_id,kind,why,data,created) VALUES(?,?,?,?,?)', c.id, x.kind, why, JSON.stringify(data), at); kept++; }
  }
  return kept;
}
export async function decideIdea(id, yes, admin) {
  const x = one("SELECT * FROM ad_ideas WHERE id=? AND state='open'", Number(id) || 0) || wrong('Someone has already decided about this.', 409), data = JSON.parse(x.data);
  if (yes) { if (x.kind === 'limits') { setLimits(x.campaign_id, data, admin); await settle(x.campaign_id); } else if (x.kind === 'pause') await pause(x.campaign_id, admin, 'After a suggestion.'); else writeAdvert(x.campaign_id, data, admin); }
  run('UPDATE ad_ideas SET state=?,decided_by=?,decided=? WHERE id=?', yes ? 'done' : 'no', admin.id, now(), x.id); audit(admin, yes ? 'Used an advert suggestion' : 'Dismissed an advert suggestion', x.why); return x.campaign_id;
}
export const results = (id) => all('SELECT * FROM ad_spend WHERE campaign_id=? ORDER BY day DESC LIMIT 31', id);
