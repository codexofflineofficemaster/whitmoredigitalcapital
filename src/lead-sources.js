import { needsOther } from './review-policy.js';
/**
 * Finding companies and people through registers and suppliers, and lists from events and partners.
 * Every detail is saved with its source. Nothing here gives permission to contact anyone: mayContact() still decides, and also reads what the source allows.
 * Outside data comes in only while the switch is on, the terms of the source are confirmed by a reviewer, and a lawyer's approval and a licence for outreach exist for that country.
 */
import { all, one, run, now, lock, setting, setSetting, audit } from './db.js';
import { COUNTRIES, excluded, serviceOpen, findCountry, isLink, day } from './markets.js';
import { plainName } from './countries.js';
import { PRODUCTS, AUDIENCES, CHANNELS, approvalFor } from './approvals.js';
import { POINT, stopped } from './outreach-gate.js';
import { addSwitch } from './go-live.js';
import { suppressed, normal, codeOf } from './suppression.js';
import { whole, matchKey, companyFor, addPerson, addPoint, addDeal, addConsent, getPerson, getCompany, getDeal, transfer, pointsOf, forgetOne, optOut, event } from './crm.js';
import { cancelWaiting } from './outreach.js';
import { connector, connectors, services as wired, open as free } from './connectors/index.js';
import { tradeName } from './connectors/trades.js';
import { isGeneral } from './site-reader.js';
import { parseTable } from './csv.js';
import { isEmail } from './public.js';
import { tellSales } from './sales.js';
import { FIELDS, factCode, termsOf, readTerms, ranOut, ownAddresses } from './lead-facts.js';
import { getPartner, partnerWaits } from './partners.js';

export const USES = { companies: 'Look up companies', people: 'Look up people at companies', fill: 'Get contact details for people we name', check: 'Check whether an email address works' };
export const JOBS = { companies: 'Company search', people: 'People search', fill: 'Contact details', check: 'Address check', office: 'Office address' };
export const ALLOW = { no: 'Not allowed', consent: 'Only if the person agreed', yes: 'Allowed' };
/** Outside data is for selling between companies. Private people are never looked up. */
export const TARGETS = { partners: { name: 'Licensed advisers, about a partnership', audience: 'adviser' }, company: { name: 'Companies, about a company account', audience: 'company' } };
export const MOST = 25;
const wrong = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const id = (r) => Number(r.lastInsertRowid), clip = (s, n = 200) => String(s ?? '').replace(/[\p{Cc}\u202A-\u202E\u2066-\u2069]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const realDay = (s) => /^\d{4}-\d\d-\d\d$/.test(s || '') && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;

// ---- The terms of each source, in versions
export const termsList = () => all('SELECT id FROM data_sources ORDER BY practice,source DESC,version DESC LIMIT 300').map((x) => readTerms(x.id));
/** Every source with terms that count, and its limit. */
export const sources = () => all("SELECT source FROM data_sources WHERE state='confirmed' ORDER BY practice,name").map((x) => ({ ...termsOf(x.source), limits: limits(x.source), spent: spent(x.source) }));
addSwitch({
  key: 'sourcing_on', name: 'Lead sources', service: 'outreach', isOn: () => setting('sourcing_on') === '1', set: (on) => setSetting('sourcing_on', on ? '1' : '0'),
  ready: () => (sources().some((s) => !s.practice && !ranOut(s)) ? '' : 'No lead service is connected yet. Connect one under Lead services.'),
});
/** Records the terms as they were read. They count after a reviewer confirms them. */
export function saveTerms(b, admin) {
  const t = (k, n = 500) => String(b[k] ?? '').trim().slice(0, n), old = b.source ? one('SELECT * FROM data_sources WHERE source=? ORDER BY version DESC LIMIT 1', Number(b.source) || 0) : null;
  if (b.source && !old) wrong('That source does not exist.', 404); if (old?.practice) wrong('The terms of practice sources are fixed.', 409);
  const name = old?.name ?? t('name', 120), kind = old?.kind ?? (b.kind === 'register' ? 'register' : 'supplier'), uses = [...new Set([b.uses || []].flat())].filter((u) => Object.hasOwn(USES, u)), channels = Object.fromEntries(Object.keys(POINT).map((c) => [c, Object.hasOwn(ALLOW, b[`use_${c}`] || '') ? b[`use_${c}`] : 'no'])), keep = Number(b.keep_days), wire = t('connector', 60) || old?.connector || null;
  if (!name) wrong('Name the supplier or register.'); if (!isLink(t('link'))) wrong('Give the link to the terms. It starts with https://');
  if (!realDay(t('read_on')) || t('read_on') > day()) wrong('Give the day on which you read the terms.'); if (!realDay(t('valid_to')) || t('valid_to') < day()) wrong('Give a day in the future on which someone reads the terms again.');
  if (!uses.length) wrong('Choose at least one thing that the terms allow.'); if (kind === 'register' && uses.some((u) => u !== 'companies')) wrong('A register gives facts about companies only.');
  if (!(Number.isInteger(keep) && keep >= 1 && keep <= 3650)) wrong('Say for how many days we may keep the results. If the terms do not say, ask the supplier.');
  if (kind === 'supplier' && t('approval').length < 5) wrong('A supplier must agree in writing to this business and this use. Say where that letter or email is kept.');
  if (wire && (!connector(wire) || connector(wire).practice)) wrong('That connection does not exist.');
  const source = old?.source ?? one('SELECT coalesce(max(source),0)+1 n FROM data_sources').n, version = (old?.version || 0) + 1;
  const n = id(run("INSERT INTO data_sources(source,version,name,kind,connector,link,read_on,uses,channels,keep_days,approval,valid_to,notes,state,recorded_by,recorded) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,'recorded',?,?)", source, version, name, kind, wire, t('link'), t('read_on'), JSON.stringify(uses), JSON.stringify(channels), keep, t('approval'), t('valid_to'), t('notes', 1000), admin.id, now()));
  audit(admin, 'Recorded supplier terms', `${name}, version ${version}`); return readTerms(n);
}
export function confirmTerms(n, admin) {
  const t = readTerms(n); if (t?.state !== 'recorded') wrong('These terms are not waiting for confirmation.', 409); if (needsOther(t.recorded_by, admin)) wrong('Someone else must confirm this. The person who records the terms cannot confirm them.', 403); if (ranOut(t)) wrong('These terms are already due for another look.', 409);
  whole(() => { run("UPDATE data_sources SET state='replaced',ended_by=?,ended=?,why='A newer version counts' WHERE source=? AND version<? AND state IN ('confirmed','recorded')", admin.id, now(), t.source, t.version); run("UPDATE data_sources SET state='confirmed',confirmed_by=?,confirmed=? WHERE id=?", admin.id, now(), t.id); });
  audit(admin, 'Confirmed supplier terms', `${t.name}, version ${t.version}`);
}
/** From then on nothing from this source may be used for contact. What we hold goes when its time is over, or at once with removeSource(). */
export function endTerms(n, why, admin) {
  const t = readTerms(n), said = clip(why, 500); if (!t || !['recorded', 'confirmed'].includes(t.state)) wrong('These terms have already ended.', 409); if (!said) wrong('Write why.');
  run("UPDATE data_sources SET state='withdrawn',ended_by=?,ended=?,why=? WHERE id=?", admin.id, now(), said, t.id); audit(admin, 'Ended supplier terms', `${t.name}, version ${t.version}. ${said}`);
}
/** Adds the invented sources, whose terms are written in their files. */
export function startPractice(admin) {
  whole(() => {
    for (const c of connectors().filter((x) => x.practice && !one("SELECT 1 FROM data_sources WHERE connector=? AND state='confirmed'", x.key))) {
      const source = one('SELECT coalesce(max(source),0)+1 n FROM data_sources').n; run("INSERT INTO data_sources(source,version,name,kind,connector,link,read_on,uses,channels,keep_days,approval,valid_to,notes,practice,state,recorded) VALUES(?,1,?,?,?,'https://terms.example/',?,?,?,?,?,'2099-12-31','Invented terms for practice.',1,'confirmed',?)", source, c.name, c.kind, c.key, day(), JSON.stringify(c.terms.uses), JSON.stringify(c.terms.channels), c.terms.keep_days, c.terms.approval, now());
      run('INSERT INTO lead_limits(source,credits) VALUES(?,100)', source);
    }
  });
  audit(admin, 'Started practice with lead sources');
}

// ---- Limits, and the stop for one source
const nameOf = (source) => one('SELECT name FROM data_sources WHERE source=? ORDER BY version DESC LIMIT 1', source)?.name || String(source);
export const limits = (source) => one('SELECT * FROM lead_limits WHERE source=?', source) || { source, credits: 0, stopped: null, why: null, warned: null };
/** Credits this month. What is still being asked, or may have been charged, counts in full. */
export const spent = (source, at = now()) => one("SELECT coalesce(sum(credits),0) n FROM lead_calls WHERE source=? AND state<>'failed' AND at>=?", source, `${at.slice(0, 7)}-01`).n;
export function setLimit(source, credits, admin) { const n = Number(credits); if (!Number.isInteger(n) || n < 0 || n > 1e6) wrong('Give a whole number of credits, from 0 to 1,000,000.'); run('INSERT INTO lead_limits(source,credits) VALUES(?,?) ON CONFLICT(source) DO UPDATE SET credits=excluded.credits,warned=NULL', source, n); audit(admin, 'Changed a supplier limit', `${nameOf(source)}: ${n} credits a month`); }
export function stopSource(source, why, admin) { if (!clip(why)) wrong('Write why.'); run('INSERT INTO lead_limits(source,stopped,why) VALUES(?,?,?) ON CONFLICT(source) DO UPDATE SET stopped=excluded.stopped,why=excluded.why', source, now(), clip(why, 300)); audit(admin, 'Stopped a lead source', `${termsOf(source)?.name || source}. ${clip(why, 300)}`); }
export function startSource(source, admin) { run('UPDATE lead_limits SET stopped=NULL,why=NULL WHERE source=?', source); audit(admin, 'Started a lead source again', termsOf(source)?.name || String(source)); }

/** Why a source cannot be used for a job now, or ''. */
export function sourceWaits(source, use) {
  const t = termsOf(source), l = limits(source);
  if (!t) return 'This source has no confirmed terms.'; if (ranOut(t)) return `The terms of ${t.name} were due for another look on ${t.valid_to}. Read them again and record a new version.`;
  if (use && !t.uses.includes(use)) return `The terms of ${t.name} do not allow this: ${USES[use].toLowerCase()}.`;
  if (l.stopped) return `${t.name} is stopped: ${l.why}`;
  if (t.practice) return ''; const c = use && connector(t.connector); if (c?.setting && !setting(c.setting)) return `No key for ${t.name} is saved yet.`; const own = connector(t.connector)?.waits?.(); if (own) return own;
  if (setting('sourcing_on') !== '1') return 'Lead sources are not live yet. A super admin turns them on under Go live.';
  const s = stopped(['all']); return s ? `Outreach is stopped: ${s.reason}` : '';
}

// ---- Asking a supplier
const WAIT = (c) => Number(process.env.LEAD_TIMEOUT_MS) || c.wait || 20e3;
/**
 * One request to a supplier. The most it can cost is set aside first, so two requests at the same time cannot pass the limit together.
 * key: the same key is never asked or paid for twice. save(answer, call) runs in the same step that marks the request as done. Returns the row of the request.
 */
async function ask(source, job, input, { key, about = '', want = [], admin, asked = null }, save) {
  const old = one('SELECT * FROM lead_calls WHERE key=?', key);
  if (old) { if (old.state === 'asking') wrong('This request is still running. Look again in a moment.', 409); if (old.state !== 'done') wrong(`This request did not work: ${old.error} Start a new one.`, 409); return old; }
  const no = sourceWaits(source, job === 'office' ? 'companies' : job); if (no) wrong(no, 409);
  const t = termsOf(source), c = connector(t.connector); if (!c?.can.includes(job)) wrong(`${t.name} has no connection for this. Upload a file from it instead.`, 409);
  const n = whole(() => {
    const max = c.cost(job, want), left = limits(source).credits - spent(source); if (max > left) wrong(`This could use ${max} ${c.unit || 'credits'}, and ${Math.max(0, left)} are left this month for ${t.name}. A sales manager can change the limit.`, 409);
    return id(run("INSERT INTO lead_calls(key,source,terms_id,job,about,state,credits,admin_id,at,asked) VALUES(?,?,?,?,?,'asking',?,?,?,?)", key, source, t.id, job, clip(about), max, admin?.id ?? null, now(), asked && lock(JSON.stringify(asked))));
  });
  const stop = new AbortController(); let timer;
  try {
    const late = new Promise((_, bad) => { timer = setTimeout(() => { stop.abort(); bad(new Error('The supplier took too long.')); }, WAIT(c)); });
    const r = await Promise.race([job === 'fill' ? c.fill({ ...input, want }, { signal: stop.signal }) : job === 'check' ? c.check(input, { signal: stop.signal }) : job === 'office' ? c.office(input, { signal: stop.signal }) : c.search(input, { signal: stop.signal }), late]);
    whole(() => { save(r, n); run("UPDATE lead_calls SET state='done',credits=?,found=?,ended=? WHERE id=?", Math.max(0, Math.round(Number(r.credits) || 0)), r.rows ? r.rows.length : Object.keys(r.fields || {}).length, now(), n); });
  } catch (e) {
    // Only a clear refusal is free. After anything else the supplier may have charged us, so the credits stay counted.
    run('UPDATE lead_calls SET state=?,credits=CASE WHEN ? THEN 0 ELSE credits END,error=?,ended=? WHERE id=?', e.refused ? 'failed' : 'unknown', e.refused ? 1 : 0, clip(e.message, 300), now(), n);
    const last = all('SELECT state FROM lead_calls WHERE source=? ORDER BY id DESC LIMIT 3', source);
    if (last.length === 3 && last.every((x) => ['failed', 'unknown'].includes(x.state))) stopSource(source, 'Three requests in a row did not work.', null);
    wrong(`${t.name} did not answer as expected: ${clip(e.message, 200)}`, 502);
  } finally { clearTimeout(timer); }
  warn(source, t); return one('SELECT * FROM lead_calls WHERE id=?', n);
}
function warn(source, t) {
  const l = limits(source), s = spent(source), month = now().slice(0, 7);
  if (l.credits > 0 && s >= l.credits * 0.8 && l.warned !== month) { run('UPDATE lead_limits SET warned=? WHERE source=?', month, source); audit(null, 'A lead source has used 80% of its limit', `${t.name}: ${s} of ${l.credits} credits`); if (!t.practice) tellSales(null, 'A supplier limit is almost used up', `${t.name} has used ${s} of ${l.credits} credits this month. It stops at the limit.`, '/admin/leads/costs'); }
}
export const calls = (limit = 200) => all('SELECT c.*,t.name,t.practice,a.name who FROM lead_calls c JOIN data_sources t ON t.id=c.terms_id LEFT JOIN admins a ON a.id=c.admin_id ORDER BY c.id DESC LIMIT ?', limit);
/** At a start: a request that was open when the server stopped may have been charged. */
export const leadsRestart = () => run("UPDATE lead_calls SET state='unknown',error='The server stopped during this request.',ended=? WHERE state='asking'", now()).changes;

/** What a supplier sends is only information. Anything that is not the right kind of value is dropped. */
export function tidy(r = {}) {
  const site = clip(r.website, 300), profile = clip(r.profile, 300), link = /^https?:\/\/[^\s<>"']+\.[^\s<>"']+$/, phone = clip(r.phone, 30);
  return { ref: clip(r.ref, 100), name: clip(r.name, 80), company: clip(r.company, 120), job: clip(r.job, 80), country: findCountry(plainCountry(r.country)), email: isEmail(clip(r.email)) ? normal('email', clip(r.email)) : '', phone: /^(\+|00)[\d\s().-]{6,}$/.test(phone) ? phone : '', website: link.test(site) ? site : '', profile: link.test(profile) ? profile : '', type: clip(r.type, 200), number: clip(r.number, 60) };
}
const plainCountry = (c) => (/^[A-Za-z]{2}$/.test(c || '') && COUNTRIES.includes(c.toUpperCase()) ? plainName(c.toUpperCase()) : c);
export async function search({ source, kind, country = '', title = '', company = '', words = '', city = '', trade = '', page = 1, key }, admin) {
  const c = connector(termsOf(Number(source))?.connector), q = { source: Number(source), kind, country, title: clip(title), company: clip(company), words: clip(words), city: clip(city, 80), trade: tradeName(trade) ? trade : '', page: Math.min(100, Math.max(1, Math.floor(Number(page)) || 1)) };
  if (!['companies', 'people'].includes(kind)) wrong('Choose what to look for.'); if (!key) wrong('Open the search page again.'); if (country && !COUNTRIES.includes(country)) wrong('Choose a country from the list.'); if (country && excluded(country)) wrong(`${plainName(country)} is marked as banned, so nobody is looked up there.`);
  if (c?.setting || c?.open) {
    if (!c.can.includes(kind)) wrong(`${c.name} does not look for ${kind}.`); if (!country) wrong('Choose a country.');
    const no = sourceWaits(q.source, kind); if (no) wrong(no, 409);
    const lacks = c.lacks?.(q); if (lacks) wrong(lacks);
    // Nobody is looked up, and nothing is paid, where nobody could be saved.
    if (kind === 'people') { if (c.one && !q.company) wrong(`${c.name} looks inside one company at a time. Write its website or name.`); const shut = Object.keys(TARGETS).map((line) => rowChecks({ country }, { line }).later); if (shut.every((x) => x.length)) wrong(`People in ${plainName(country)} cannot be looked up yet. ${[...new Set(shut.flat())].join(' ')}`, 409); }
  }
  return ask(q.source, kind, q, { key: `search:${clip(key, 60)}`, about: [q.title, q.company, tradeName(q.trade), q.city, q.words, country && plainName(country), q.page > 1 && `page ${q.page}`].filter(Boolean).join(', ') || 'Everything', admin, asked: q }, (r, n) => {
    for (const x of (r.rows || []).slice(0, 200)) { const d = tidy(x); if (d.name && d.ref) run('INSERT INTO lead_results(call_id,kind,data,created) VALUES(?,?,?,?)', n, kind === 'people' ? 'person' : 'company', lock(JSON.stringify(d)), now()); }
  });
}
export const getCall = (n) => one('SELECT * FROM lead_calls WHERE id=?', Number(n) || 0);
/** What a search asked for, to ask for the next page. */
export const askedOf = (c) => (c?.asked ? JSON.parse(c.asked) : null);
export const results = (call) => all('SELECT * FROM lead_results WHERE call_id=? ORDER BY id', call).map((r) => ({ ...r, ...JSON.parse(r.data), id: r.id }));

// ---- Who may be saved
/** never: this row is not saved at all. later: what is still missing in real use. A practice source ignores `later`, because its people do not exist. */
export function rowChecks(r, { line = 'partners', people = true } = {}) {
  const never = [], later = [];
  if (r.country && excluded(r.country)) never.push(`${plainName(r.country)} is marked as banned.`);
  if ([['email', r.email], ['phone', r.phone], ['profile', r.profile]].some(([k, v]) => v && suppressed(k, v))) never.push('This person asked us not to contact them.');
  if (!people || never.length) return { never, later };
  if (!r.country) never.push('The country is not known.');
  else { const s = serviceOpen('outreach', r.country); if (!s.allowed) later.push(s.reason); if (Object.keys(POINT).every((channel) => approvalFor({ product: line, audience: TARGETS[line].audience, country: r.country, channel }).code)) later.push(`No lawyer's approval lets us contact ${AUDIENCES[TARGETS[line].audience].toLowerCase()} in ${plainName(r.country)}.`); }
  return { never, later };
}

// ---- Saving, with the source of each detail
function fact(to, field, value, used, from) {
  if (!value) return; const code = factCode(field, value), old = one('SELECT id,used FROM lead_facts WHERE person_id IS ? AND company_id IS ? AND field=? AND code=? AND source IS ? AND batch_id IS ?', to.person ?? null, to.company ?? null, field, code, from.source ?? null, from.batch ?? null);
  const until = from.keep ? new Date(Date.now() + from.keep * 864e5).toISOString() : null;
  if (old) run('UPDATE lead_facts SET got=?,keep_until=?,terms_id=?,call_id=?,used=max(used,?) WHERE id=?', now(), until, from.terms ?? null, from.call ?? null, used ? 1 : 0, old.id);
  else run('INSERT INTO lead_facts(person_id,company_id,field,value,code,used,source,terms_id,call_id,batch_id,ref,got,keep_until) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)', to.person ?? null, to.company ?? null, field, lock(value), code, used ? 1 : 0, from.source ?? null, from.terms ?? null, from.call ?? null, from.batch ?? null, from.ref || '', now(), until);
}
/** from: { label, source, terms, call, batch, keep, ref }. Our own values are never replaced. Returns { id, fresh }. */
export function saveCompany(r, from) {
  return whole(() => {
    const known = from.ref && one('SELECT company_id FROM lead_facts WHERE source=? AND ref=? AND company_id IS NOT NULL LIMIT 1', from.source ?? -1, from.ref)?.company_id, last = one("SELECT seq FROM sqlite_sequence WHERE name='crm_companies'")?.seq || 0, n = known || companyFor(r.name, { country: r.country, source: from.label }), fresh = n > last;
    if (!n) wrong('A company needs a name.');
    const c = getCompany(n), to = { company: c.id }; fact(to, 'name', r.name, fresh, from);
    for (const f of ['country', 'website', 'type']) { const free = fresh || !c[f]; if (r[f] && free) run(`UPDATE crm_companies SET ${f}=?,updated=? WHERE id=?`, r[f], now(), c.id); fact(to, f, r[f], free, from); }
    fact(to, 'number', r.number, true, from); return { id: c.id, fresh };
  });
}
export function savePersonFrom(r, from, { line, audience }) {
  return whole(() => {
    const known = from.ref && one('SELECT person_id FROM lead_facts WHERE source=? AND ref=? AND person_id IS NOT NULL LIMIT 1', from.source ?? -1, from.ref)?.person_id;
    const kinds = ['email', 'phone', 'profile'].filter((k) => normal(k, r[k])), had = new Set(kinds.flatMap((k) => all('SELECT person_id FROM crm_points WHERE code=?', codeOf(k, r[k])).map((x) => `${x.person_id}:${k}`)));
    const firm = r.company ? saveCompany({ name: r.company, country: r.country, website: r.website, type: r.type, number: r.number }, { ...from, ref: '' }) : null;
    let n = known, fresh = false, deal;
    if (known) { for (const k of kinds) addPoint(known, k, r[k], from.label); deal = addDeal(known, line).id; } else ({ id: n, deal, fresh } = addPerson({ name: r.name, email: r.email, phone: r.phone, profile: r.profile, audience, line, interest: r.about || '', source: from.label }));
    const p = getPerson(n), to = { person: p.id }, f2 = (k, col, value, shown = value) => { const free = !p[col]; if (value && free) run(`UPDATE crm_people SET ${col}=? WHERE id=?`, value, p.id); fact(to, k, shown, free, from); };
    fact(to, 'name', r.name, fresh, from); for (const k of kinds) fact(to, k, r[k], !had.has(`${p.id}:${k}`), from);
    f2('job', 'job', r.job); f2('country', 'country', r.country); if (firm) { f2('company', 'company_id', firm.id, r.company); run('UPDATE crm_deals SET company_id=coalesce(company_id,?) WHERE id=?', firm.id, deal); }
    if (fresh) event(p.id, `Added from ${from.label}.`, { deal }); return { id: p.id, deal, fresh };
  });
}
const fromTerms = (t, call, ref) => ({ label: t.name, source: t.source, terms: t.id, call, keep: t.keep_days, ref });

/**
 * Gets the email address of one search result and keeps it with the result, so it is paid for once, and everything is known before the person is saved.
 * Returns what to tell the team. A request that the service is still working on is asked about again the next time, for free.
 */
async function complete(r, c, t, admin) {
  const con = connector(t.connector); if (r.filled || r.email || !con?.can.includes('fill')) return ''; let said = '';
  const have = r.ref && one('SELECT p.id FROM lead_facts f JOIN crm_points p ON p.person_id=f.person_id AND p.kind=? WHERE f.source=? AND f.ref=? LIMIT 1', 'email', c.source, r.ref); if (have) return '';
  const store = (d) => run('UPDATE lead_results SET data=? WHERE id=?', lock(JSON.stringify(d)), r.id), { ref, name, company, website, country, pending } = r;
  await ask(c.source, 'fill', { ref, name, company, website, country, pending }, { key: `fill:${c.id}:${r.id}:${r.tries || 0}`, about: `Search result ${r.id}: email`, want: ['email'], admin }, (x) => {
    const d = tidy(x.fields), old = JSON.parse(one('SELECT data FROM lead_results WHERE id=?', r.id).data);
    if (x.pending) { said = `${t.name} is still looking for the address. Save this person again in a minute. It costs nothing more.`; store({ ...old, pending: clip(x.pending, 100), tries: (r.tries || 0) + 1 }); return; }
    const row = { ...old, ...Object.fromEntries(['name', 'job', 'country', 'email', 'website', 'profile', 'type'].filter((k) => d[k]).map((k) => [k, d[k]])), pending: '', filled: true, whole: !!d.name };
    said = row.email ? 'Found: email.' : 'No email address found.';
    // The address of someone who opted out is not kept, not even here.
    if (row.email && suppressed('email', row.email)) { said = 'The address belongs to someone who asked us not to contact them. It was not saved.'; store({ ...row, email: '', stop: said }); return; }
    store(row);
  });
  return said;
}
/** Saves the chosen results of a search, and gets contact details for them if asked. Pressing the button twice pays and saves once. */
export async function takeResults(call, ids, { line = 'partners', want = [], mine = false }, admin) {
  const c = getCall(call), t = c && termsOf(c.source); if (!c || !t) wrong('This search is gone. Search again.', 404); if (!Object.hasOwn(TARGETS, line)) wrong('Choose what you want to talk to them about.');
  const no = sourceWaits(c.source, c.job); if (no) wrong(no, 409);
  const list = results(c.id).filter((r) => ids.map(Number).includes(r.id)); if (!list.length) wrong('Choose at least one result.'); if (list.length > MOST) wrong(`Choose at most ${MOST} at a time.`);
  const office = [want].flat().includes('office'), hidden = !!connector(t.connector)?.hidden, wants = hidden || [want].flat().includes('email'), out = [];
  const stops = (r, people) => { const x = rowChecks(people ? r : { ...r, email: '' }, { line, people }); return [...(r.stop ? [r.stop] : []), ...x.never, ...(t.practice ? [] : x.later)]; };
  const take = async (first) => {
    const people = first.kind === 'person'; let r = first, said = '', stop = stops(r, people); if (stop.length) return { name: r.name, saved: false, said: stop.join(' ') };
    if (people && wants) {
      if (!t.uses.includes('fill')) said = `The terms of ${t.name} do not allow getting contact details.`; else try { said = await complete(r, c, t, admin); } catch (e) { if (!e.status) throw e; said = e.message; }
      // The service may have named another country or address, so the same checks run again on what is saved.
      r = results(c.id).find((x) => x.id === first.id); if (!r) return { name: first.name, saved: false, said: 'This search is gone. Search again.' }; stop = stops(r, people); if (stop.length) return { name: r.name, saved: false, said: stop.join(' ') };
      if (hidden && !r.whole && !r.person_id) return { name: r.name, saved: false, said: `${said} ${t.name} did not give the full name.`.trim() };
    }
    try {
      const from = fromTerms(t, c.id, r.ref), s = people ? savePersonFrom(r, from, { line, audience: TARGETS[line].audience }) : saveCompany(r, from); run(`UPDATE lead_results SET ${people ? 'person_id' : 'company_id'}=? WHERE id=?`, s.id, r.id);
      if (!people && office) { const o = await officeOf(s.id, { line, key: `result ${r.id}`, given: isGeneral(r.email) ? { email: r.email, from } : null }, admin); said = o.said; if (o.person) { if (mine) keep(o.deal, admin); return { name: r.name, saved: true, person: o.person, company: s.id, fresh: s.fresh, said }; } }
      if (people && mine) keep(s.deal, admin);
      return { name: r.name, saved: true, person: people ? s.id : null, company: people ? null : s.id, fresh: s.fresh, said };
    } catch (e) { if (!e.status) throw e; return { name: r.name, saved: false, said: e.message }; }
  };
  // Five at a time, so that a slow service does not keep the team waiting.
  for (let i = 0; i < list.length; i += 5) out.push(...await Promise.all(list.slice(i, i + 5).map(take)));
  audit(admin, 'Saved lead search results', `${t.name}: ${out.filter((o) => o.saved).length} of ${list.length}`); return out;
}
/** Gives a deal that nobody handles to the one who found it. */
function keep(deal, admin) { const d = admin && getDeal(deal); if (d && d.owner_kind === null) transfer(d.id, { kind: 'person', id: admin.id }, d.owner_rev, admin); }
/** The source that reads company websites, when it is ready. */
export const websiteSource = () => sources().find((s) => s.connector === 'website') || null;
/**
 * Finds the general address of a company, such as info@, and saves it as a contact called "Name (office)". The same rules as for a person count: country, licence, lawyer's approval and opt-outs.
 * given: an address that the search brought along, with where it came from. Returns { said, person, deal }.
 */
export async function officeOf(company, { line = 'company', key, given = null }, admin) {
  const c = getCompany(company); if (!c) wrong('Company not found.', 404); if (!Object.hasOwn(TARGETS, line)) wrong('Choose what you want to talk to them about.');
  const known = one("SELECT p.id FROM crm_people p JOIN crm_points q ON q.person_id=p.id AND q.kind='email' WHERE p.company_id=? AND p.name LIKE '%(office)' LIMIT 1", c.id)?.id; if (known) return { said: 'We already have the address of the office.', person: known, deal: one('SELECT id FROM crm_deals WHERE person_id=? ORDER BY id DESC LIMIT 1', known)?.id };
  const can = (email) => { const x = rowChecks({ country: c.country, email }, { line }); return [...x.never, ...x.later].join(' '); }, stop = can(given?.email || ''); if (stop) return { said: `The email address was not looked up. ${stop}` };
  let email = given?.email || '', from = given?.from, said = '';
  if (!email) {
    const s = websiteSource(); if (!s) return { said: 'No email address yet. A sales manager can switch on "Company websites" under Lead services.' }; if (!c.website) return { said: 'We do not know the website of this company, so no address was looked up.' };
    try { await ask(s.source, 'office', { name: c.name, website: c.website }, { key: `office:${clip(key, 80)}`, about: `Company ${c.id}`, admin }, (r, n) => { email = isGeneral(r.email) ? normal('email', r.email) : ''; said = r.why || ''; from = fromTerms(s, n, ''); }); } catch (e) { if (!e.status) throw e; return { said: e.message }; }
    if (!email) return { said: said || 'No address was found.' }; const no = can(email); if (no) return { said: `The address was not saved. ${no}` };
  }
  const p = savePersonFrom({ name: `${c.name.slice(0, 70)} (office)`, email, company: c.name, country: c.country, website: c.website }, { ...from, ref: `office:${c.id}` }, { line, audience: TARGETS[line].audience });
  return { said: `Found: ${email}`, person: p.id, deal: p.deal };
}
/** Asks a supplier for the email address of someone we already have. Only the name, company and country leave, or the supplier's own number for them. */
export async function fillIn(person, source, want, key, admin) {
  const p = getPerson(person), t = termsOf(source); if (!p || !t) wrong('Person or source not found.', 404); if (p.opted_out) wrong('This person asked us not to contact them, so nothing is looked up.', 409); if (p.paused) wrong('Selling to this person is paused.', 409);
  const deal = one("SELECT line FROM crm_deals WHERE person_id=? AND stage NOT IN ('customer','closed') AND line IN ('partners','company') ORDER BY id LIMIT 1", p.id); if (!deal) wrong('Outside data is only for companies and advisers. This person has no open deal about a partnership or a company account.', 409);
  const x = rowChecks({ country: p.country }, { line: deal.line }), stop = [...x.never, ...(t.practice ? [] : x.later)]; if (stop.length) wrong(stop.join(' '), 409);
  // Invented answers never go into the record of a real person.
  if (t.practice && !one("SELECT 1 FROM lead_facts f JOIN data_sources s ON s.id=f.terms_id WHERE f.person_id=? AND f.field='name' AND f.used=1 AND s.practice=1", p.id)) wrong('A practice source only works on practice records.', 409);
  const have = new Set(pointsOf(p.id).map((q) => q.kind)), missing = [want].flat().filter((w) => w === 'email' && !have.has(w)); if (!missing.length) return { said: 'We already have this.' };
  const ref = one("SELECT ref FROM lead_facts WHERE person_id=? AND source=? AND ref<>'' LIMIT 1", p.id, source)?.ref || '', firm = p.company_id && getCompany(p.company_id); let said = '';
  await ask(source, 'fill', { ref, name: p.name, company: firm?.name || '', website: firm?.website || '', country: p.country }, { key: `fill:${key}`, about: `Person ${p.id}: ${missing.join(' and ')}`, want: missing, admin }, (r, n) => {
    if (r.pending) { said = `${t.name} is still looking. Try again in a few minutes.`; return; }
    const land = tidy(r.fields).country; if (land && p.country && land !== p.country) { said = `${t.name} says that this person is in ${plainName(land)}, not ${plainName(p.country)}. The address was not saved. Check the country on the record first.`; return; }
    const d = tidy({ ...r.fields, country: p.country }), hit = missing.filter((k) => d[k]), out = hit.some((k) => suppressed(k, d[k]));
    if (out) {
      // The address belongs to someone who opted out. It is not saved, and a record that only this supplier knows goes again.
      said = 'The address belongs to someone who asked us not to contact them. It was not saved.';
      if (!known(p) && one("SELECT 1 FROM lead_facts WHERE person_id=? AND field='name' AND used=1", p.id)) dropFacts(all('SELECT * FROM lead_facts WHERE person_id=?', p.id), 'They opted out before.'); else optOut(p.id, { reason: 'An address of this person had opted out before' }); return;
    }
    const from = fromTerms(t, n, clip(r.ref, 100) || ref); for (const k of hit) { addPoint(p.id, k, d[k], t.name); fact({ person: p.id }, k, d[k], true, from); }
    const none = missing.filter((k) => !d[k]).map(() => 'email address'); said = [hit.length && `Found: ${hit.map((k) => FIELDS[k].toLowerCase()).join(', ')}.`, none.length && `No ${none.join(' or ')} found.`].filter(Boolean).join(' ');
    event(p.id, `${t.name} was asked for contact details. ${said}`, { admin: admin?.id ?? null });
  });
  return { said };
}
export async function checkPoint(point, source, key, admin) {
  const q = one("SELECT * FROM crm_points WHERE id=? AND kind='email'", Number(point) || 0), p = q && getPerson(q.person_id), t = termsOf(source); if (!p || !t) wrong('Address or source not found.', 404); if (p.opted_out) wrong('This person asked us not to contact them, so nothing is checked.', 409);
  if (t.practice && !q.value.endsWith('.example')) wrong('A practice source only works on practice records.', 409);
  let state = one('SELECT state FROM point_checks WHERE code=?', q.code)?.state;
  await ask(source, 'check', { email: q.value }, { key: `check:${key}`, about: `Person ${p.id}: email`, admin }, (r) => {
    state = ['works', 'bad'].includes(r.state) ? r.state : 'unsure'; run('INSERT INTO point_checks VALUES(?,?,?,?) ON CONFLICT(code) DO UPDATE SET state=excluded.state,source=excluded.source,at=excluded.at', q.code, state, source, now()); run('UPDATE crm_points SET checked=? WHERE id=?', now(), q.id);
    event(p.id, `${t.name} checked the email address: ${{ works: 'it works', bad: 'it does not work', unsure: 'not sure' }[state]}.`, { admin: admin?.id ?? null });
  });
  return state;
}

// ---- Connecting a service: its key, its limit and its terms, on one page
export const KEEP_DAYS = 90;
/** Every service with a key, and how far its setup is. */
export const services = () => wired().map((c) => {
  const last = one('SELECT source FROM data_sources WHERE connector=? ORDER BY source DESC LIMIT 1', c.key)?.source, t = last && termsOf(last), wait = last && one("SELECT * FROM data_sources WHERE source=? AND state='recorded' ORDER BY version DESC LIMIT 1", last), key = !!setting(c.setting), agreed = !!t && !ranOut(t);
  return { c, source: last || null, key, agreed, wait: agreed ? null : wait || null, limits: last ? limits(last) : null, spent: last ? spent(last) : 0, no: last && t ? sourceWaits(last, 'people') : 'x', on: key && agreed && limits(last).credits > 0 && !sourceWaits(last, 'people') };
});
const service = (key) => [...wired(), ...free()].find((c) => c.key === key) || wrong('That service does not exist.', 404);
/** The public sources without a key, in the same shape. */
export const freeSources = () => free().map((c) => {
  const last = one('SELECT source FROM data_sources WHERE connector=? ORDER BY source DESC LIMIT 1', c.key)?.source, t = last && termsOf(last), wait = last && one("SELECT * FROM data_sources WHERE source=? AND state='recorded' ORDER BY version DESC LIMIT 1", last), agreed = !!t && !ranOut(t), no = t ? sourceWaits(last, 'companies') : 'x';
  return { c, source: last || null, key: true, agreed, wait: agreed ? null : wait || null, limits: last ? limits(last) : null, spent: last ? spent(last) : 0, no, own: c.waits?.() || '', on: agreed && limits(last).credits > 0 && !no };
});
/** Saves a key after a free test. A key that the service refuses is not saved. Returns what the test said. */
export async function saveKey(name, value, admin) {
  const c = service(name); if (!c.setting) wrong('This source needs no key.', 409); const key = String(value || '').trim(), old = setting(c.setting); if (!/^[\x21-\x7e]{8,500}$/.test(key)) wrong('That does not look like a key. Copy it again, without spaces.');
  setSetting(c.setting, key); let said = c.test ? 'The key works.' : 'The key is saved. It is tried at the first search, because this service has no free test.';
  if (c.test) try { await c.test({ signal: AbortSignal.timeout(8000) }); } catch (e) { if (e.refused) { setSetting(c.setting, old); wrong(`${e.message} It was not saved.`); } said = `The key is saved, but could not be tested: ${clip(e.message, 200)}`; }
  audit(admin, 'Saved the key of a lead service', c.name); return said;
}
export function dropKey(name, admin) { const c = service(name); if (!c.setting) wrong('This source has no key.', 409); setSetting(c.setting, ''); audit(admin, 'Removed the key of a lead service', c.name); }
/** The public sources in one step: records the terms of each one that nobody has recorded yet. */
export function startFree(b, admin) {
  if (b.read !== '1') wrong('Read the rules first, and tick the box.'); const list = freeSources().filter((s) => !s.agreed && !s.wait); if (!list.length) wrong('Nothing is left to record.', 409);
  whole(() => { for (const { c, limits: l } of list) { const t = agreeService(c.key, { read: '1' }, admin); if (!l?.credits) setLimit(t.source, FREE_MONTH, admin); } });
}
export const FREE_MONTH = 300;
/** Records the terms of a service with everything that is known about it filled in. The same rules apply as for any other source, so a reviewer confirms them. */
export function agreeService(name, b, admin) {
  const c = service(name), next = new Date(Date.now() + 365 * 864e5).toISOString().slice(0, 10), old = one('SELECT source FROM data_sources WHERE connector=? ORDER BY source DESC LIMIT 1', c.key)?.source; if (b.read !== '1') wrong('Read the terms first, and tick the box.');
  return whole(() => { const t = saveTerms({ source: old || '', name: c.name, kind: c.kind, connector: c.key, link: c.terms.link, read_on: day(), valid_to: next, uses: c.terms.uses, use_email: c.terms.email, use_linkedin: 'no', keep_days: b.keep_days || c.terms.days || KEEP_DAYS, approval: b.approval }, admin); if (b.credits !== undefined && b.credits !== '') setLimit(t.source, b.credits, admin); return t; });
}

// ---- Lists: people met at an event, people a partner shares, and a file that a supplier or register gave us
const CHANNEL_NAMES = new Map(Object.keys(POINT).flatMap((c) => [[c, c], [CHANNELS[c].toLowerCase(), c]]));
/** b: kind, place, held, words, proof, partner, source, line, audience, sheet. Each consent is stored for one channel, with the day, the place, the words and the proof. */
export function importList(b, admin) {
  const kind = ['event', 'partner', 'file'].includes(b.kind) ? b.kind : wrong('Choose what kind of list this is.'), { names, rows } = parseTable(b.sheet), place = clip(b.place), words = String(b.words || '').trim().slice(0, 1000), proof = clip(b.proof, 300), held = b.held || '', bad = [], n = { fresh: 0, found: 0, companies: 0, consents: 0, skipped: 0 };
  const partner = kind === 'partner' ? getPartner(b.partner) || wrong('Choose the partner.') : null, t = kind === 'file' ? termsOf(Number(b.source) || 0) || wrong('Choose the source of this file.') : null, line = b.line, audience = kind === 'file' ? TARGETS[line]?.audience : b.audience;
  if (partner && partnerWaits(partner)) wrong(partnerWaits(partner), 409);
  if (t) { if (t.practice) wrong('Practice sources do not take files.'); const no = sourceWaits(t.source); if (no) wrong(no, 409); if (!Object.hasOwn(TARGETS, line)) wrong('Outside data is only for companies and advisers. Choose one of them.'); }
  if (!Object.hasOwn(PRODUCTS, line) || !Object.hasOwn(AUDIENCES, audience)) wrong('Choose the product and the kind of customer.');
  if (kind === 'event' && !place) wrong('Name the event or place.'); if (kind !== 'file' && (!realDay(held) || held > day())) wrong('Give the day on which you met them or got the list. It cannot be in the future.');
  if (!rows.length || !(names.includes('name') || (t && names.includes('company')))) wrong(t ? 'The first row needs a column "name" for people, or "company" for companies.' : 'The first row needs a column "name".'); if (rows.length > 2000) wrong('Import at most 2,000 rows at a time.');
  const agreed = rows.some((r) => r.agreed); if (agreed && t) wrong('A supplier cannot give consent for someone else. Remove the column "agreed".'); if (agreed && (!words || !proof)) wrong('Some rows say that the person agreed. Write the exact words they agreed to, and where the proof is kept.');
  const label = partner ? `Partner: ${partner.name}` : t ? t.name : place;
  whole(() => {
    const batch = id(run('INSERT INTO lead_batches(kind,label,partner_id,source,held,words,proof,admin_id,created) VALUES(?,?,?,?,?,?,?,?,?)', kind, label, partner?.id ?? null, t?.source ?? null, held || null, words, proof, admin.id, now()));
    for (const raw of rows) {
      const r = { ...tidy(raw), about: clip(raw.about) }, no = (m) => { bad.push(`Row ${raw.line}: ${m}`); n.skipped++; }, from = { ...(t ? fromTerms(t, null, clip(raw.ref, 100)) : { label }), batch };
      if (raw.country && !r.country) { no(`"${clip(raw.country, 40)}" is not a country on our list.`); continue; } if (raw.email && !r.email) { no('The email address is not valid.'); continue; } if (raw.phone && !r.phone) { no('The phone number needs a country code, such as +44.'); continue; }
      const people = !!r.name, on = raw.date || held; if (!people && !(t && r.company)) { no('There is no name.'); continue; } if (raw.date && (!realDay(on) || on > day())) { no('Write the date as 2027-01-31. It cannot be in the future.'); continue; }
      if (t && !t.uses.includes(people ? 'people' : 'companies')) { no(`The terms of ${t.name} do not allow ${people ? 'people' : 'companies'}.`); continue; }
      const x = t ? rowChecks(r, { line, people }) : { ...rowChecks(r, { people: false }), later: [] }, stop = [...x.never, ...x.later]; if (stop.length) { no(stop.join(' ')); continue; }
      const said = String(raw.agreed || '').toLowerCase().split(/[;,/|]+/).map((s) => s.trim()).filter((s) => s && !['no', 'none', '-'].includes(s)), odd = said.find((s) => !CHANNEL_NAMES.has(s)); if (odd) { no(`"${clip(odd, 30)}" is not a channel. Write email or linkedin.`); continue; }
      if (!people) { n.companies++; saveCompany({ ...r, name: r.company }, from); continue; }
      const same = [['email', r.email], ['phone', r.phone], ['profile', r.profile]].flatMap(([k, v]) => (v ? all('SELECT p.opted_out,p.match FROM crm_points q JOIN crm_people p ON p.id=q.person_id WHERE q.code=?', codeOf(k, v)) : [])).find((p) => p.match === matchKey(r.name)); if (same?.opted_out) { no('This person asked us not to contact them. If they asked again, record it on their page.'); continue; }
      const s = savePersonFrom(r, from, { line, audience }); n[s.fresh ? 'fresh' : 'found']++;
      if (!t) ownAddresses(s.id, [['email', r.email], ['phone', r.phone], ['profile', r.profile]].filter(([, v]) => v).map(([k, v]) => codeOf(k, v)));
      for (const channel of new Set(said.map((c) => CHANNEL_NAMES.get(c)))) {
        const given = `${on}T00:00:00.000Z`; if (one('SELECT 1 FROM consents WHERE person_id=? AND channel=? AND purpose=? AND given=? AND place=? AND withdrawn IS NULL', s.id, channel, line, given, label)) continue;
        addConsent(s.id, { channel, purpose: line, words, place: label, proof, given }, admin); n.consents++;
      }
    }
  });
  audit(admin, 'Imported a lead list', `${label}: ${n.fresh} added, ${n.found} found again, ${n.companies} companies, ${n.consents} consents, ${n.skipped} skipped`); return { ...n, bad };
}
export const batches = () => all('SELECT b.*,a.name who,(SELECT count(DISTINCT person_id) FROM lead_facts f WHERE f.batch_id=b.id) people FROM lead_batches b LEFT JOIN admins a ON a.id=b.admin_id ORDER BY b.id DESC LIMIT 100');

// ---- Letting go
/** Someone we have dealt with ourselves. Their record stays, also when a source takes its details back. */
const known = (p) => !!(p.inbound || p.customer_id || one("SELECT 1 FROM consents WHERE person_id=? AND withdrawn IS NULL UNION ALL SELECT 1 FROM crm_meetings WHERE person_id=? UNION ALL SELECT 1 FROM crm_events WHERE person_id=? AND kind IN ('note','handover') UNION ALL SELECT 1 FROM outreach_items WHERE person_id=? AND state IN ('sending','sent','unknown') LIMIT 1", p.id, p.id, p.id, p.id));
/**
 * Removes facts, and the values in the records that came only from them. A value that the team changed, that the person gave us, or that another source also gave stays.
 * A person or company that is here only because of the source goes completely.
 */
function dropFacts(list, why, { force = false } = {}) {
  const ids = new Set(list.map((f) => f.id)), gone = new Set(), n = { details: 0, people: 0, companies: 0 };
  whole(() => {
    for (const f of list) {
      if (gone.has(`p${f.person_id}`)) continue;
      const who = f.person_id ? 'person_id' : 'company_id', other = f.used && all(`SELECT id FROM lead_facts WHERE ${who}=? AND field=? AND code=? ORDER BY id`, f[who], f.field, f.code).find((x) => !ids.has(x.id)); run('DELETE FROM lead_facts WHERE id=?', f.id); n.details++;
      if (!f.used || f.ours) continue; if (other) { run('UPDATE lead_facts SET used=1 WHERE id=?', other.id); continue; }
      if (f.person_id) {
        const p = getPerson(f.person_id); if (!p) continue;
        if (f.field === 'name') { if (force || !known(p)) {
          // Forgetting the last person of a company also removes the company. Ours stays, so the two are parted first, and the company is looked at below.
          run('UPDATE crm_deals SET company_id=NULL WHERE person_id=?', p.id); run('UPDATE crm_people SET company_id=NULL WHERE id=?', p.id); cancelWaiting({ person: p.id }, why); forgetOne({ ...p, company_id: null }); gone.add(`p${p.id}`); n.people++; } continue; }
        if (['email', 'phone', 'profile'].includes(f.field)) { const q = one('SELECT * FROM crm_points WHERE person_id=? AND kind=? AND code=?', p.id, f.field, f.code); if (q) { if (one("SELECT 1 FROM outreach_items WHERE point_id=? AND state='waiting'", q.id)) cancelWaiting({ person: p.id }, why); run('DELETE FROM crm_points WHERE id=?', q.id); } }
        else if (f.field === 'job' && factCode('job', p.job) === f.code) run("UPDATE crm_people SET job='' WHERE id=?", p.id);
        else if (f.field === 'company' && p.company_id && factCode('company', getCompany(p.company_id)?.name) === f.code) { run('UPDATE crm_deals SET company_id=NULL WHERE person_id=? AND company_id=?', p.id, p.company_id); run('UPDATE crm_people SET company_id=NULL WHERE id=?', p.id); }
        // The country stays: without it nobody could tell which rules protect the person.
      } else {
        const c = getCompany(f.company_id); if (!c || !['website', 'type'].includes(f.field)) continue; if (factCode(f.field, c[f.field]) === f.code) run(`UPDATE crm_companies SET ${f.field}='' WHERE id=?`, c.id);
      }
    }
    for (const c of new Set(list.filter((f) => f.company_id && f.field === 'name' && f.used).map((f) => f.company_id))) if (getCompany(c)?.id === c && !one('SELECT 1 FROM crm_people WHERE company_id=? UNION ALL SELECT 1 FROM crm_deals WHERE company_id=? UNION ALL SELECT 1 FROM lead_facts WHERE company_id=?', c, c, c) && (force || !getCompany(c).notes)) { run('DELETE FROM crm_companies WHERE id=?', c); n.companies++; }
    for (const p of new Set(list.filter((f) => f.person_id && f.used).map((f) => f.person_id))) if (!gone.has(`p${p}`) && getPerson(p)) event(p, `Details from a source were removed. ${why}`);
  });
  return n;
}
/** Every hour: what a source lets us keep for a time only goes when that time is over. */
export function leadsDue(at = now()) {
  run('DELETE FROM lead_results WHERE created<?', new Date(Date.parse(at) - 7 * 864e5).toISOString()); run('DELETE FROM point_checks WHERE code NOT IN (SELECT code FROM crm_points)');
  const due = all("SELECT f.* FROM lead_facts f LEFT JOIN data_sources t ON t.source=f.source AND t.state='confirmed' WHERE f.source IS NOT NULL AND (f.keep_until<=? OR strftime('%Y-%m-%dT%H:%M:%fZ',f.got,'+'||t.keep_days||' days')<=?)", at, at); if (!due.length) return null;
  const n = dropFacts(due, 'We may not keep them longer.'); audit(null, 'Removed details whose time was over', `${n.details} details, ${n.people} people, ${n.companies} companies`); return n;
}
/** Everything that came from one source goes now. */
export function removeSource(source, admin) {
  const t = one('SELECT name,practice FROM data_sources WHERE source=? ORDER BY version DESC LIMIT 1', source); if (!t) wrong('That source does not exist.', 404);
  const n = whole(() => { run('DELETE FROM lead_results WHERE call_id IN (SELECT id FROM lead_calls WHERE source=?)', source); return dropFacts(all('SELECT * FROM lead_facts WHERE source=?', source), 'The team removed everything from this source.', { force: !!t.practice }); });
  audit(admin, 'Removed everything from a lead source', `${t.name}: ${n.details} details, ${n.people} people, ${n.companies} companies`); return n;
}
