/**
 * The only way to outreach. mayContact() answers yes or no with every reason, and writes the answer to the log.
 * No role can skip it. It is asked when a message is prepared and again just before it is sent, so anything that changed in between counts.
 */
import { all, one, run, now, setting } from './db.js';
import { serviceOpen, excluded, COUNTRIES } from './markets.js';
import { plainName } from './countries.js';
import { PRODUCTS, CHANNELS, approvalFor, approvedCopy, approvedAnywhere } from './approvals.js';
import { checkSelling } from './claims.js';
import { suppressed } from './suppression.js';
import { addressUse } from './lead-facts.js';
import { wall, validZone } from './worktime.js';

/** Which kind of address each channel uses. Pages and adverts go to nobody in particular. */
export const POINT = { email: 'email', call: 'phone', sms: 'phone', whatsapp: 'phone', linkedin: 'profile' };
export const MODES = { manual: 'Manual: people do everything', assisted: 'Assisted: AI drafts, people send', ai: 'AI-run: AI may act within the rules' };
const STRICT = ['manual', 'assisted', 'ai'];
/** The most restrictive mode that applies. keys: { campaign, channel, employee, lead }. Without any setting, everything is manual. */
export function modeFor(keys = {}) {
  const got = [one("SELECT mode FROM sales_modes WHERE level='company' AND key='all'")?.mode || 'manual', ...Object.entries(keys).filter(([, k]) => k !== undefined && k !== null && k !== '').map(([level, k]) => one('SELECT mode FROM sales_modes WHERE level=? AND key=?', level, String(k))?.mode)].filter(Boolean);
  return STRICT[Math.min(...got.map((m) => STRICT.indexOf(m)))];
}
export const setMode = (level, key, mode) => (mode ? run('INSERT INTO sales_modes VALUES(?,?,?) ON CONFLICT(level,key) DO UPDATE SET mode=excluded.mode', level, String(key), mode) : run('DELETE FROM sales_modes WHERE level=? AND key=?', level, String(key)));

// ---- The stop button. It is a row in the database, so a restart changes nothing.
export const stops = () => all('SELECT * FROM sales_stops ORDER BY restarted IS NULL DESC,id DESC LIMIT 50');
/** scope: 'all', 'channel:email' or 'campaign:7'. */
export const stopped = (scopes) => all('SELECT * FROM sales_stops WHERE restarted IS NULL').find((s) => scopes.includes(s.scope));
export const stopNow = (scope, reason, who) => run('INSERT INTO sales_stops(scope,reason,stopped_by,stopped) VALUES(?,?,?,?) ON CONFLICT DO NOTHING', scope, reason, who, now()).changes === 1;
export const restart = (id, why, who) => run('UPDATE sales_stops SET restarted=?,restarted_by=?,why=? WHERE id=? AND restarted IS NULL', now(), who, why, id).changes === 1;

/** One line in the log that can never be changed. No names or addresses: only numbers of records. */
export function record({ actor, action, outcome, reasons = [], person = null, deal = null, item = null, channel = null, campaign = null, rule = null, licences = [], copy = null, at = now() }) {
  return Number(run('INSERT INTO outreach_log(at,actor,action,outcome,reasons,person_id,deal_id,item_id,channel,campaign,rule,rule_version,licences,copy_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)', at, actor, action, outcome, JSON.stringify(reasons), person, deal, item, channel, campaign === null ? null : String(campaign), rule?.rule ?? null, rule?.version ?? null, JSON.stringify(licences), copy).lastInsertRowid);
}
/** Rules that belong to one channel, such as a do-not-call list. f({ deal, channel, points, purpose, actor, at, text, add }) calls add(code, reason) for each reason to say no. */
const CHECKS = [];
export const addCheck = (f) => { CHECKS.push(f); };
const actorName = (a) => (a?.kind === 'person' ? `admin:${a.id}` : a?.kind || 'job');

/** Rules that hold for a message to one person and for something published to many. */
function market({ product, audience, country, region, channel, campaign, text, at, service = false }) {
  const out = [], add = (code, reason) => out.push({ code, reason }), licences = []; let rule = null, copy = null;
  const stop = stopped(['all', `channel:${channel}`, ...(campaign ? [`campaign:${campaign}`] : [])]);
  if (stop) add('stopped', `Outreach is stopped: ${stop.reason}`);
  if (setting('outreach_on') !== '1') add('outreach_off', 'Outreach is not live yet. A super admin turns it on under Go live.');
  if (!country) add('country_unknown', 'The country is not known.');
  else if (!COUNTRIES.includes(country)) add('country_unknown', 'The country is not one we serve.');
  else if (excluded(country)) add('country_banned', `${plainName(country)} is marked as a country where these services are banned.`);
  else if (setting('countries_off').split(',').includes(country)) add('country_closed', `${plainName(country)} is closed under Countries.`);
  else {
    for (const s of ['outreach', ...(service ? [] : PRODUCTS[product].needs)]) { const x = serviceOpen(s, country, { region, at }); if (x.allowed) { if (!licences.includes(x.licence.id)) licences.push(x.licence.id); } else add(x.code, x.reason); }
    if (!service) { const a = approvalFor({ product, audience, country, channel, at }); rule = a.rule || null; if (a.code) add(a.code, a.reason); }
  }
  // null stands for an email about their own meeting, whose words are fixed in defaults.js. Every other message needs approved words.
  if (text !== undefined && !(text === null && service && channel === 'email')) {
    const claims = checkSelling(text); if (claims.length) add('claims', claims[0]);
    copy = service ? approvedAnywhere(text) : approvedCopy(text, product); if (!copy) add('text', service ? 'These exact words have not been approved.' : 'These exact words have not been approved for this product.');
  }
  return { out, add, licences, rule, copy };
}
/** Quiet hours are the person's own. With an unknown time zone nobody is called or texted. */
function quiet(zone, at) {
  const [from, to] = setting('sales_quiet').split('-'); if (!to) return false;
  const t = wall(at, zone).slice(11); return from <= to ? t >= from && t < to : t >= from || t < to;
}
/** Reasons that pass by themselves. A waiting message is tried again later, and is not lost. */
export const PASSING = new Set(['quiet', 'often']);
/**
 * lead: the number of a deal. channel: one of CHANNELS with an address. campaign: its number, if there is one. text: the approved words, before names are filled in.
 * purpose: 'sales', or 'service' for something the person asked for, such as a reminder of their meeting, or 'booked' for a call at the time they chose. The last two need no legal approval for selling, but the stop button, the switch, the country, an opt-out and approved words count for them as well.
 * o.actor: { kind: 'person', id } or { kind: 'ai' } or { kind: 'job' }. Returns { allowed, outcome, reasons: [{ code, reason }], rule, licences, copy, at, log }.
 */
export function mayContact(lead, channel, campaign = null, text = '', { actor = { kind: 'job' }, at = now(), item = null, action = 'check', save = true, purpose = 'sales' } = {}) {
  const d = one('SELECT d.*,p.country,p.region,p.audience,p.zone,p.opted_out,p.paused,p.source FROM crm_deals d JOIN crm_people p ON p.id=d.person_id WHERE d.id=?', Number(lead) || 0);
  if (!d || !Object.hasOwn(POINT, channel)) throw Object.assign(new Error('Unknown deal or channel.'), { status: 404 });
  const m = market({ product: d.line, audience: d.audience, country: d.country, region: d.region, channel, campaign, text, at, service: purpose !== 'sales' }), { out, add } = m, sales = purpose === 'sales';
  if (d.paused && sales) add('paused', 'Selling to this person is paused, and a person looks after them.');
  if (sales && ['customer', 'closed'].includes(d.stage)) add('deal_over', 'This deal is finished.');
  if (!d.source) add('source', 'Nobody recorded where this contact came from.');
  const points = all('SELECT kind,value,code FROM crm_points WHERE person_id=?', d.person_id), kind = POINT[channel];
  if (!points.some((p) => p.kind === kind)) add('no_address', `There is no ${{ email: 'email address', phone: 'phone number', profile: 'profile link' }[kind]} for this person.`);
  // An opt-out by one address stops them all.
  if (d.opted_out || points.some((p) => suppressed(p.kind, p.value, channel))) add('opted_out', 'This person asked us not to contact them.');
  // What the supplier of the address allows counts on top of the lawyer's rule.
  const from = addressUse(d.person_id, channel, at); for (const r of from.reasons) add(r.code, r.reason);
  if (purpose === 'service') { if (kind === 'phone' && !one("SELECT 1 FROM consents WHERE person_id=? AND channel=? AND purpose='service' AND withdrawn IS NULL", d.person_id, channel)) add('consent', 'This person did not ask for reminders this way.'); } else if (sales && (!m.rule || m.rule.consent || from.consent)) { if (!one('SELECT 1 FROM consents WHERE person_id=? AND channel=? AND purpose=? AND withdrawn IS NULL', d.person_id, channel, d.line)) add('consent', `There is no consent on record for ${CHANNELS[channel].toLowerCase()} about ${PRODUCTS[d.line].name.toLowerCase()}.`); }
  if (!sales) { /* Nobody has to own a reminder. */ } else if (d.owner_kind === null) add('no_owner', 'Nobody handles this deal yet. Take it first.');
  else if (actor.kind === 'person' && !(d.owner_kind === 'person' && d.owner_id === actor.id)) add('owner', 'Someone else handles this deal.');
  else if (actor.kind === 'ai' && d.owner_kind !== 'ai') add('owner', 'A person handles this deal, so AI does not write.');
  if (sales && actor.kind === 'ai' && modeFor({ campaign, channel, employee: d.owner_id, lead: d.id }) !== 'ai') add('mode', 'The mode in force does not let AI send.');
  if (kind === 'phone' && !validZone(d.zone)) add('zone', 'The time zone of this person is not known.');
  else if (kind === 'phone' && purpose !== 'booked' && quiet(d.zone, at)) add('quiet', 'It is outside the hours for contact where this person lives.');
  const most = Number(setting('sales_week_max')) || 0;
  if (sales && most && one("SELECT count(*) n FROM outreach_items WHERE purpose='sales' AND person_id=? AND state IN ('sending','sent','unknown') AND id IS NOT ? AND coalesce(sent,updated)>?", d.person_id, item, new Date(Date.parse(at) - 7 * 864e5).toISOString()).n >= most) add('often', `This person was contacted ${most} times in the last seven days.`);
  for (const f of CHECKS) f({ deal: d, channel, points, purpose, actor, at, text, add: (code, reason) => out.some((r) => r.code === code) || add(code, reason) });
  return finish(m, { actor, action, at, person: d.person_id, deal: d.id, item, channel, campaign, save });
}
/** For a landing page, a social post or an advert, which has a product, an audience and a country, but no person. */
export function mayPublish({ product, audience, country, channel, campaign = null, text = '' }, { actor = { kind: 'job' }, at = now(), save = true } = {}) {
  if (!['page', 'advert', 'social'].includes(channel) || !Object.hasOwn(PRODUCTS, product)) throw Object.assign(new Error('Unknown product or channel.'), { status: 404 });
  return finish(market({ product, audience, country, channel, campaign, text, at }), { actor, action: 'publish check', at, channel, campaign, save });
}
function finish({ out, rule, licences, copy }, { actor, save, ...o }) {
  const allowed = !out.length, outcome = allowed ? 'allowed' : 'blocked';
  // The log is about records, so a sentence from the wording check stays out of it.
  const log = save ? record({ ...o, actor: actorName(actor), outcome, reasons: out.map((r) => (r.code === 'claims' ? { code: r.code, reason: 'The words make a claim that is not allowed.' } : r)), rule, licences, copy: copy?.id ?? null }) : null;
  return { allowed, outcome, reasons: out, rule: rule && { id: rule.id, rule: rule.rule, version: rule.version }, licences, copy: copy?.id ?? null, at: o.at, log };
}
export const decisions = ({ person = null, limit = 200 } = {}) => all(`SELECT l.*,a.name who FROM outreach_log l LEFT JOIN admins a ON l.actor='admin:'||a.id ${person ? 'WHERE l.person_id=?' : 'WHERE ?=0'} ORDER BY l.id DESC LIMIT ?`, person || 0, limit).map((l) => ({ ...l, reasons: JSON.parse(l.reasons), licences: JSON.parse(l.licences) }));
