/**
 * Companies, people, deals, tasks and meetings. Numbers of people, companies and deals are never used twice, and every later part (messages, meetings, handover, reports) carries them.
 * Until the team switches over, sales_leads stays the working list and syncLeads() copies it. Afterwards new enquiries still arrive there and are carried over within a minute.
 */
import { all, one, run, now, lock, setting, setSetting, audit, db } from './db.js';
import { COUNTRIES } from './markets.js';
import { PRODUCTS, AUDIENCES, CHANNELS, productName, channelLabel } from './approvals.js';
import { codeOf, normal, suppressCode, suppressedCode, suppressed, liftCode, leave, copyUnsubscribed } from './suppression.js';
import { mayContact, record, POINT, PASSING } from './outreach-gate.js';
import { cancelWaiting } from './outreach.js';
import { serviceOpen } from './markets.js';
import { ownAddresses, joinFacts, gathered } from './lead-facts.js';
import { validZone } from './worktime.js';
import { tell } from './signals.js';

export const STAGES = { new: 'New', allowed: 'Ready to contact', talking: 'Talking', qualified: 'Good fit', meeting: 'Meeting', decision: 'Deciding', account: 'Opening an account', customer: 'Customer', closed: 'Closed' };
/** What has to be true before a deal leaves each stage. Shown to staff; canMove() checks the parts a program can check. */
export const NEXT = { new: 'The source, the country and permission to contact are known.', allowed: 'A first approved message, or a reply to their question.', talking: 'Need, timing and type of customer are clear.', qualified: 'Evidence of eligibility, where it is required.', meeting: 'The meeting was held and its notes are saved.', decision: 'The person decides, without pressure or deadline tricks.', account: 'Identity check and signing in the existing system.', customer: 'Support takes over.', closed: 'A reminder later, if they asked for one.' };
/** What each stage means, for someone who never worked in sales. */
export const MEANS = { new: 'Just came in. Nobody has written yet.', allowed: 'We know who they are, and may write to them.', talking: 'We are writing with each other.', qualified: 'We can help them, and they may use the product.', meeting: 'A meeting is planned or was held.', decision: 'They are thinking about it. Give them time.', account: 'They said yes and are signing up.', customer: 'They are a customer now.', closed: 'Finished, without becoming a customer.' };
export const FLOW = Object.keys(STAGES).filter((s) => s !== 'closed');
const OPEN = "stage NOT IN ('customer','closed')";
const wrong = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
let depth = 0;
/** All or nothing, also inside another whole(). */
export function whole(f) {
  // The worker writes to the same file, so an outer transaction asks for the write lock at the start and waits its turn, instead of failing half way.
  if (!db.isTransaction) { db.exec('BEGIN IMMEDIATE'); try { const r = f(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } }
  const n = `crm${++depth}`; db.exec(`SAVEPOINT ${n}`); try { const r = f(); db.exec(`RELEASE ${n}`); return r; } catch (e) { db.exec(`ROLLBACK TO ${n}; RELEASE ${n}`); throw e; } finally { depth--; } }
/** A later part that keeps its own things about a person adds them to the copy of their information, and forgets them. { data(person), forget(person) } */
const PARTS = [];
export const addPart = (p) => { PARTS.push(p); };
const id = (r) => Number(r.lastInsertRowid);
const clip = (s, n = 200) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const SUFFIX = /\b(ltd|limited|llc|llp|inc|incorporated|corp|corporation|co|company|gmbh|ag|sa|sas|sarl|srl|spa|bv|nv|oy|ab|as|plc|pte|pty|kk|lda)\b/g;
/** Names that differ only in accents, case, punctuation or the kind of company count as the same. */
export const matchKey = (s, company = false) => { const t = String(s || '').normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); return company ? t.replace(SUFFIX, '').replace(/\s+/g, ' ').trim() || t : t; };
export const switched = () => setting('crm_on') === '1';

// ---- Finding records. An old number still leads to the record it was merged into.
const now_ = (kind, n) => { let x = Number(n) || 0; for (let i = 0; i < 50; i++) { const m = one('SELECT new_id FROM crm_merged WHERE kind=? AND old_id=?', kind, x); if (!m) break; x = m.new_id; } return x; };
export const getPerson = (n) => one('SELECT * FROM crm_people WHERE id=?', now_('person', n));
export const getCompany = (n) => one('SELECT * FROM crm_companies WHERE id=?', now_('company', n));
export const getDeal = (n) => one('SELECT * FROM crm_deals WHERE id=?', now_('deal', n));
export const pointsOf = (person) => all('SELECT * FROM crm_points WHERE person_id=? ORDER BY kind,id', person);
export const dealsOf = (person) => all(`SELECT * FROM crm_deals WHERE person_id=? ORDER BY ${OPEN} DESC,id DESC`, person);
export const openDeal = (person) => one(`SELECT * FROM crm_deals WHERE person_id=? AND ${OPEN} ORDER BY id LIMIT 1`, person);
export const isManager = (a) => a.can('sales_manage');
/** SQL for the deals this member of staff may see: their own, the shared queue and what AI handles. Managers see all. */
export const seesDeal = (a, d = 'd') => (isManager(a) ? '1=1' : `(${d}.owner_kind IS NULL OR ${d}.owner_kind='ai' OR ${d}.owner_id=${Number(a.id)})`);
export const maySeePerson = (a, person) => isManager(a) || !!one(`SELECT 1 FROM crm_deals d WHERE d.person_id=? AND ${seesDeal(a)}`, person);

// ---- Writing
export const event = (person, body, { deal = null, kind = 'event', admin = null, ticket = null } = {}) => { run('INSERT INTO crm_events(person_id,deal_id,kind,body,admin_id,ticket_id,created) VALUES(?,?,?,?,?,?,?)', person, deal, kind, String(body).slice(0, 4000), admin, ticket, now()); run('UPDATE crm_people SET updated=? WHERE id=?', now(), person); };
export const addTask = (person, title, due, { deal = null, owner = null } = {}) => id(run('INSERT INTO crm_tasks(person_id,deal_id,title,due,owner,created) VALUES(?,?,?,?,?,?)', person, deal, clip(title), due, owner, now()));
export function finishTask(task, admin) {
  if (!run('UPDATE crm_tasks SET done=? WHERE id=? AND done IS NULL', now(), task.id).changes) return;
  if (task.lead_task) run('UPDATE sales_tasks SET done=? WHERE id=? AND done IS NULL', now(), task.lead_task);
  event(task.person_id, `Follow-up done: ${task.title}`, { deal: task.deal_id, admin: admin?.id ?? null });
}
export function companyFor(name, { country = null, source }) {
  const n = clip(name, 120), m = matchKey(n, true); if (!m) return null;
  return one('SELECT id FROM crm_companies WHERE match=? AND (country IS ? OR country IS NULL OR ? IS NULL) ORDER BY id LIMIT 1', m, country, country)?.id ?? id(run('INSERT INTO crm_companies(name,match,country,source,created,updated) VALUES(?,?,?,?,?,?)', n, m, country, source, now(), now()));
}
/** Someone who opted out stays opted out, also for an address that is added later. */
export function addPoint(person, kind, value, source) {
  const v = normal(kind, value); if (!v) return null;
  const code = codeOf(kind, v), old = one('SELECT id FROM crm_points WHERE person_id=? AND kind=? AND code=?', person, kind, code); if (old) return old.id;
  const n = id(run('INSERT INTO crm_points(person_id,kind,value,code,source,created) VALUES(?,?,?,?,?,?)', person, kind, lock(kind === 'phone' ? clip(value, 30) : v.slice(0, 300)), code, source, now())), p = getPerson(person);
  if (p.opted_out) suppressCode(code, kind, { reason: 'This person opted out', source: 'Address added later' });
  else if (suppressed(kind, v)) spreadOptOut(person, now());
  return n;
}
function spreadOptOut(person, at) { run('UPDATE crm_people SET opted_out=coalesce(opted_out,?) WHERE id=?', at, person); for (const p of pointsOf(person)) suppressCode(p.code, p.kind, { reason: 'This person opted out', source: 'Same person' }); }
/** Opens a deal, or returns the open one for the same product line. */
export function addDeal(person, line, { interest = '', stage = 'new', owner = null, company = null, at = now() } = {}) {
  if (!Object.hasOwn(PRODUCTS, line)) wrong('Choose a product line.');
  const old = one(`SELECT id FROM crm_deals WHERE person_id=? AND line=? AND ${OPEN}`, person, line); if (old && !['customer', 'closed'].includes(stage)) return { id: old.id, fresh: false };
  const n = id(run('INSERT INTO crm_deals(person_id,company_id,line,stage,interest,owner_kind,owner_id,stage_at,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?)', person, company, line, stage, clip(interest), owner ? 'person' : null, owner, at, at, now()));
  run('INSERT INTO crm_moves(deal_id,stage,why,created) VALUES(?,?,?,?)', n, stage, 'Opened', at); return { id: n, fresh: true };
}
/**
 * Adds a person, or finds them again. The same address and the same name is the same person, and only gaps are filled.
 * An address or number that belongs to someone with another name makes a second record, which shows under Duplicates for a person to decide.
 */
export function addPerson({ name, email = '', phone = '', profile = '', company = '', country = null, region = '', audience = 'private', zone = '', job = '', source, campaign = '', line = 'education', interest = '', owner = null, inbound = false, customer = null, at = now(), stage = 'new' }) {
  const n = clip(name, 80) || 'Not given', m = matchKey(n), from = clip(source, 200), points = [['email', email], ['phone', phone], ['profile', profile]].filter(([k, v]) => normal(k, v));
  if (!from) wrong('Say where this contact came from.');
  return whole(() => {
    const land = COUNTRIES.includes(country) ? country : null, codes = points.map(([k, v]) => codeOf(k, v)), firm = company ? companyFor(company, { country: land, source: from }) : null;
    const old = codes.length ? all(`SELECT DISTINCT p.* FROM crm_people p JOIN crm_points t ON t.person_id=p.id WHERE t.code IN (${codes.map(() => '?').join(',')}) ORDER BY p.id`, ...codes).find((p) => p.match === m) : null;
    let person = old?.id;
    if (old) run("UPDATE crm_people SET country=coalesce(country,?),region=CASE WHEN region='' THEN ? ELSE region END,company_id=coalesce(company_id,?),job=CASE WHEN job='' THEN ? ELSE job END,zone=CASE WHEN zone='' THEN ? ELSE zone END,customer_id=coalesce(customer_id,?),inbound=coalesce(inbound,?),updated=? WHERE id=?", land, clip(region, 60).toUpperCase(), firm, clip(job, 80), validZone(zone) ? zone : '', customer, inbound ? at : null, now(), old.id);
    else person = id(run('INSERT INTO crm_people(name,match,country,region,audience,company_id,job,zone,source,campaign,inbound,customer_id,created,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)', n, m, land, clip(region, 60).toUpperCase(), Object.hasOwn(AUDIENCES, audience) ? audience : 'private', firm, clip(job, 80), validZone(zone) ? zone : '', from, clip(campaign, 80), inbound ? at : null, customer, at, now()));
    for (const [k, v] of points) addPoint(person, k, v, from);
    if (inbound) ownAddresses(person, codes);
    if (!getPerson(person).customer_id && email) { const c = one('SELECT id FROM customers WHERE email=? AND verified=1', normal('email', email)); if (c) run('UPDATE crm_people SET customer_id=? WHERE id=?', c.id, person); }
    const d = addDeal(person, line, { interest, owner, company: firm, at, stage });
    return { id: person, deal: d.id, fresh: !old, freshDeal: d.fresh };
  });
}
export function savePerson(p, b) {
  const land = b.country ? (COUNTRIES.includes(b.country) ? b.country : wrong('Choose a country from the list.')) : null, name = clip(b.name, 80);
  if (!name) wrong('Give a name.'); if (!Object.hasOwn(AUDIENCES, b.audience)) wrong('Choose what kind of customer this is.'); if (b.zone && !validZone(b.zone)) wrong('Write the time zone like Europe/London.');
  const firm = clip(b.company, 120) ? companyFor(b.company, { country: land, source: p.source || 'Added by hand' }) : null;
  run('UPDATE crm_people SET name=?,match=?,country=?,region=?,audience=?,zone=?,job=?,company_id=?,source=CASE WHEN ?=\'\' THEN source ELSE ? END,updated=? WHERE id=?', name, matchKey(name), land, clip(b.region, 60).toUpperCase(), b.audience, b.zone || '', clip(b.job, 80), firm, clip(b.source), clip(b.source), now(), p.id);
  run(`UPDATE crm_deals SET company_id=? WHERE person_id=? AND ${OPEN}`, firm, p.id);
}

/** What a deal may be worth, in whole US dollars, and when they will probably decide. Both are guesses of the one who handles it, and no customer sees them. */
export function planDeal(d, { worth = '', decides = '' }) {
  const n = String(worth).replace(/[\s,$]/g, ''), day = String(decides || '').trim(); if (n && !(/^\d+$/.test(n) && Number(n) <= 1e10)) wrong('Write the amount as a whole number of US dollars.'); if (day && !(/^\d{4}-\d\d-\d\d$/.test(day) && !Number.isNaN(Date.parse(day)))) wrong('Choose a day.');
  run('UPDATE crm_deals SET worth=?,decides=?,updated=? WHERE id=?', n ? Number(n) : null, day || null, now(), d.id);
}
export const tagsOf = (person) => all('SELECT tag FROM crm_tags WHERE person_id=? ORDER BY tag', person).map((x) => x.tag);
export const allTags = () => all('SELECT tag,count(*) n FROM crm_tags GROUP BY tag ORDER BY tag LIMIT 200').map((x) => x.tag);
/** Labels in the team's own words, separated by commas. They replace the ones before. */
export function setTags(person, text) {
  const list = [...new Set(String(text || '').split(',').map((t) => clip(t, 30).toLowerCase()).filter(Boolean))]; if (list.length > 10) wrong('Ten labels for one person are the most.');
  whole(() => { run('DELETE FROM crm_tags WHERE person_id=?', person); for (const t of list) run('INSERT INTO crm_tags VALUES(?,?)', person, t); });
}

// ---- Who handles it
/**
 * Changes the owner in one step. rev is the number the person saw; if someone was faster, nothing changes. to: { kind: 'person', id }, { kind: 'ai' } or null for the shared queue.
 * What AI had waiting is cancelled when a person takes over.
 */
export function transfer(dealId, to, rev, admin = null) {
  return whole(() => {
    const d = getDeal(dealId); if (!d) wrong('Deal not found.', 404);
    if (to?.kind === 'person' && !one('SELECT 1 FROM admins WHERE id=? AND disabled=0', to.id)) wrong('Choose someone from the team.');
    if (admin && !isManager(admin)) {
      const free = d.owner_kind !== 'person', mine = d.owner_kind === 'person' && d.owner_id === admin.id;
      if (!(free && to?.kind === 'person' && to.id === admin.id) && !(mine && (!to || to.kind === 'ai'))) wrong('Only a sales manager can give a deal to someone else.', 403);
    }
    if (!run('UPDATE crm_deals SET owner_kind=?,owner_id=?,owner_rev=owner_rev+1,updated=? WHERE id=? AND owner_rev=?', to?.kind ?? null, to?.kind === 'person' ? to.id : null, now(), d.id, Number(rev)).changes) wrong('Someone else just changed who handles this. Look again first.', 409);
    if (to?.kind !== 'ai') cancelWaiting({ deal: d.id, onlyAi: true }, 'A person took over.', admin ? `admin:${admin.id}` : 'job');
    run('UPDATE sales_leads SET owner=? WHERE id IN (SELECT lead_id FROM crm_refs WHERE deal_id=?)', to?.kind === 'person' ? to.id : null, d.id);
    event(d.person_id, to?.kind === 'person' ? `Handled by ${one('SELECT name FROM admins WHERE id=?', to.id).name}.` : to ? 'Handled by AI.' : 'Back in the shared queue.', { deal: d.id, admin: admin?.id ?? null });
    tell('owner', { deal: d.id, to });
    return getDeal(d.id);
  });
}

// ---- Stages
/** Why a deal cannot go to a stage yet, or ''. */
export function canMove(d, stage, { why = '' } = {}) {
  const p = getPerson(d.person_id);
  if (!Object.hasOwn(STAGES, stage)) return 'Choose a stage.';
  if (stage === 'closed') return why.trim() ? '' : 'Write why the deal is closed.';
  if (stage === 'customer') return p.customer_id && paid(p.customer_id) ? '' : 'A deal becomes Customer by itself, when a first deposit is credited or a first loan is paid out.';
  if (FLOW.indexOf(stage) <= FLOW.indexOf(d.stage)) return '';
  if (!p.source || !p.country) return `Add ${!p.source ? 'where the contact came from' : 'the country'} first.`;
  if (!p.inbound) {
    // Someone we found ourselves: at least one channel must pass. The words, the hour and who writes are checked for each message.
    const soft = new Set([...PASSING, 'text', 'claims', 'no_owner', 'owner', 'mode']), tries = Object.keys(POINT).map((c) => mayContact(d.id, c, null, '', { save: false }).reasons.filter((r) => !soft.has(r.code)));
    if (tries.every((t) => t.length)) return `We may not contact this person yet. ${tries.sort((a, b) => a.length - b.length)[0][0].reason}`;
  }
  if (FLOW.indexOf(stage) >= FLOW.indexOf('qualified') && stage !== 'account') for (const s of PRODUCTS[d.line].needs) { const x = serviceOpen(s, p.country, { region: p.region }); if (!x.allowed) return x.reason; }
  if (stage === 'account' && !p.customer_id) return 'The person has no account yet. This changes by itself when they open one and confirm their email address.';
  return '';
}
export const pointCode = codeOf;
const paid = (customer) => !!one("SELECT 1 FROM sales_touches WHERE kind='customer' AND customer_id=?", customer);
const OLD_STAGE = { new: 'new', allowed: 'new', talking: 'talking', qualified: 'talking', meeting: 'call', decision: 'talking', account: 'account', customer: 'customer', closed: 'closed' };
function setStage(d, stage, { admin = null, why = '' } = {}) {
  if (d.stage === stage) return;
  // Reopening may meet a newer open deal of the same line.
  if (['customer', 'closed'].includes(d.stage) && !['customer', 'closed'].includes(stage) && one(`SELECT 1 FROM crm_deals WHERE person_id=? AND line=? AND ${OPEN}`, d.person_id, d.line)) wrong('There is already an open deal for this product.', 409);
  run('UPDATE crm_deals SET stage=?,closed_why=?,stage_at=?,updated=? WHERE id=?', stage, stage === 'closed' ? clip(why, 300) : null, now(), now(), d.id);
  run('INSERT INTO crm_moves(deal_id,was,stage,admin_id,why,created) VALUES(?,?,?,?,?,?)', d.id, d.stage, stage, admin?.id ?? null, clip(why, 300) || null, now());
  event(d.person_id, `${productName(d.line)}: ${STAGES[stage]}.${why ? ` ${why}` : ''}`, { deal: d.id, admin: admin?.id ?? null });
  if (switched()) run('UPDATE sales_leads SET stage=? WHERE id IN (SELECT lead_id FROM crm_refs WHERE deal_id=?)', OLD_STAGE[stage], d.id);
  if (stage === 'closed') { for (const t of all('SELECT * FROM crm_tasks WHERE deal_id=? AND done IS NULL', d.id)) finishTask(t, admin); cancelWaiting({ deal: d.id }, 'The deal was closed.', admin ? `admin:${admin.id}` : 'job'); }
}
export function move(dealId, stage, { admin, why = '' } = {}) {
  return whole(() => { const d = getDeal(dealId); if (!d) wrong('Deal not found.', 404); if (d.stage === stage) return d; const no = canMove(d, stage, { why }); if (no) wrong(no, 409); setStage(d, stage, { admin, why }); return getDeal(d.id); });
}

// ---- Consent and opting out
export function addConsent(person, { channel, purpose, words, place, proof, given, reopen = false }, admin) {
  const t = (s, n = 1000) => String(s || '').trim().slice(0, n);
  if (!Object.hasOwn(POINT, channel) || !Object.hasOwn(PRODUCTS, purpose)) wrong('Choose a channel and a product.');
  if (!t(words) || !t(place) || !t(proof)) wrong('Write the exact words they agreed to, where that was, and where the proof is.');
  const at = given && !Number.isNaN(Date.parse(given)) ? new Date(given).toISOString() : now(); if (at > now()) wrong('Consent cannot be in the future.');
  return whole(() => {
    const p = getPerson(person);
    if (p.opted_out || pointsOf(p.id).some((x) => suppressedCode(x.code))) {
      if (!reopen) wrong('This person opted out. Only a new request from them can change that, so confirm that they asked again.', 409);
      if (!admin.can('rules')) wrong('Only someone with the rules permission can end an opt-out.', 403);
      if (p.opted_out && at.slice(0, 10) < p.opted_out.slice(0, 10)) wrong('This consent is older than the opt-out, so the opt-out counts.', 409);
      for (const x of pointsOf(p.id)) { liftCode(x.code); if (x.kind === 'email') run('UPDATE contacts SET unsubscribed=0,confirmed=NULL WHERE email=? AND unsubscribed=1', x.value); }
      run('UPDATE crm_people SET opted_out=NULL WHERE id=?', p.id); audit(admin, 'Ended an opt-out', `Person ${p.id}`);
    }
    run('INSERT INTO consents(person_id,channel,purpose,words,place,proof,given,recorded_by,created) VALUES(?,?,?,?,?,?,?,?,?)', p.id, channel, purpose, t(words), t(place, 200), t(proof, 300), at, admin.id, now());
    record({ actor: `admin:${admin.id}`, action: 'consent', outcome: 'given', person: p.id, channel }); event(p.id, `Agreed to ${CHANNELS[channel].toLowerCase()} about ${productName(purpose).toLowerCase()}.`, { kind: 'consent', admin: admin.id });
  });
}
export function withdrawConsent(consentId, person, admin) {
  const c = one('SELECT * FROM consents WHERE id=? AND person_id=? AND withdrawn IS NULL', Number(consentId) || 0, person); if (!c) return;
  run('UPDATE consents SET withdrawn=? WHERE id=?', now(), c.id); record({ actor: `admin:${admin.id}`, action: 'consent', outcome: 'withdrawn', person, channel: c.channel });
  event(person, `Took back the consent for ${channelLabel(c.channel).toLowerCase()} about ${productName(c.purpose).toLowerCase()}.`, { kind: 'consent', admin: admin.id });
}
/** One word is enough, through any channel. Everything that waits is cancelled, on every channel. */
export function optOut(person, { reason = 'They asked us to stop', admin = null } = {}) {
  whole(() => {
    const p = getPerson(person), actor = admin ? `admin:${admin.id}` : 'job'; if (!p) wrong('Person not found.', 404);
    run('UPDATE crm_people SET opted_out=coalesce(opted_out,?) WHERE id=?', now(), p.id);
    for (const x of pointsOf(p.id)) { suppressCode(x.code, x.kind, { reason: clip(reason), source: admin ? 'Entered by staff' : 'By themselves' }); if (x.kind === 'email') leave(x.value, 'Opt-out on the customer record'); }
    run('UPDATE consents SET withdrawn=? WHERE person_id=? AND withdrawn IS NULL', now(), p.id);
    cancelWaiting({ person: p.id }, 'This person asked us not to contact them.', actor);
    record({ actor, action: 'opt-out', outcome: 'stopped', reasons: [{ code: 'opted_out', reason: 'All channels' }], person: p.id }); event(p.id, `Opted out of every channel. ${clip(reason)}`, { kind: 'consent', admin: admin?.id ?? null });
  });
}
/** For an address that left through a link: finds the people it belongs to. */
export function optOutAddress(kind, value, reason) { for (const { person_id } of all('SELECT DISTINCT person_id FROM crm_points WHERE code=?', codeOf(kind, value))) optOut(person_id, { reason }); }
/** Selling stops when someone seems confused, pressured or in distress. admin is null when their own words set it off. */
export function pause(person, on, admin) {
  run('UPDATE crm_people SET paused=? WHERE id=?', on ? now() : null, person); if (on) cancelWaiting({ person }, 'Selling to this person was paused.', admin ? `admin:${admin.id}` : 'job');
  record({ actor: admin ? `admin:${admin.id}` : 'job', action: 'pause', outcome: on ? 'paused' : 'resumed', person }); event(person, on ? 'Selling is paused. A person looks after them.' : 'Selling is no longer paused.', { admin: admin?.id ?? null });
}

// ---- Meetings
/** Whether a member of staff is free: no meeting here, and nothing in their own calendar. */
export function hostFree(host, starts, minutes, { meeting = 0 } = {}) {
  const a = Date.parse(starts), b = a + minutes * 60e3, near = new Date(a - 864e5).toISOString(), end = new Date(b).toISOString();
  return ![...all("SELECT starts,minutes FROM crm_meetings WHERE status='booked' AND id<>? AND host=? AND starts>? AND starts<?", meeting, host, near, end), ...all('SELECT starts,(julianday(ends)-julianday(starts))*1440 minutes FROM meeting_busy WHERE admin_id=? AND starts<? AND ends>?', host, end, new Date(a).toISOString())].some((x) => Date.parse(x.starts) < b && Date.parse(x.starts) + x.minutes * 60e3 > a);
}
export function bookMeeting({ person, deal, host, starts, minutes, topic, place }, admin) {
  return whole(() => {
    if (!starts || starts < now()) wrong('Choose a day and time in the future.'); if (!(minutes >= 10 && minutes <= 480)) wrong('A meeting takes 10 to 480 minutes.');
    if (!one('SELECT 1 FROM admins WHERE id=? AND disabled=0', host)) wrong('Choose who holds the meeting.');
    if (!hostFree(host, starts, minutes)) wrong('That person already has a meeting at that time.', 409);
    const n = id(run('INSERT INTO crm_meetings(person_id,deal_id,host,starts,minutes,topic,place,created) VALUES(?,?,?,?,?,?,?,?)', person, deal, host, starts, minutes, clip(topic), clip(place, 400), now()));
    event(person, `Meeting planned for ${starts.slice(0, 16).replace('T', ' ')} UTC.${topic ? ` About: ${clip(topic)}` : ''}`, { deal, kind: 'meeting', admin: admin.id }); return n;
  });
}
export function meetingOutcome(meetingId, status, notes, admin) {
  const m = one('SELECT * FROM crm_meetings WHERE id=?', Number(meetingId) || 0); if (!m || m.status !== 'booked' || !['done', 'missed', 'cancelled'].includes(status)) wrong('This meeting cannot be changed.', 409);
  if (status !== 'cancelled' && m.starts > now()) wrong('The meeting has not started yet.', 409); if (status === 'done' && !String(notes || '').trim()) wrong('Save short notes: what was asked, what was sent and the next step.');
  run('UPDATE crm_meetings SET status=?,notes=? WHERE id=?', status, String(notes || '').trim().slice(0, 4000), m.id);
  event(m.person_id, `${{ done: 'The meeting took place.', missed: 'The meeting did not take place.', cancelled: 'The meeting was cancelled.' }[status]}${notes ? `\n${String(notes).trim()}` : ''}`, { deal: m.deal_id, kind: 'meeting', admin: admin.id });
}
/** Gives the customer to the account team, with what they need to know. */
export function handOver(deal, { to, summary, open }, admin) {
  whole(() => {
    if (!['decision', 'account', 'customer'].includes(deal.stage)) wrong('Hand over once the person has decided.', 409); if (!String(summary || '').trim()) wrong('Write a short summary for the account team.');
    const a = one('SELECT id,name FROM admins WHERE id=? AND disabled=0', Number(to) || 0); if (!a) wrong('Choose who takes over.');
    event(deal.person_id, `Handed over to ${a.name}.\n${String(summary).trim()}${String(open || '').trim() ? `\nOpen questions: ${String(open).trim()}` : ''}`, { deal: deal.id, kind: 'handover', admin: admin.id });
    addTask(deal.person_id, 'Welcome the customer and answer the open questions', now(), { deal: deal.id, owner: a.id });
  });
}

// ---- Score: plain rules, each with its reason. Nothing personal is guessed.
export function score(d) {
  const p = getPerson(d.person_id), kinds = new Set(pointsOf(p.id).map((x) => x.kind)), days = (Date.now() - Date.parse(p.updated)) / 864e5, out = [], add = (n, why) => out.push([n, why]);
  if (p.country && PRODUCTS[d.line].needs.every((s) => serviceOpen(s, p.country, { region: p.region }).allowed)) add(30, 'The product is open in their country');
  if (d.interest) add(20, 'They said what they want'); if (p.inbound) add(15, 'They contacted us');
  if (days < 7) add(15, 'Active in the last week'); else if (days < 30) add(8, 'Active in the last month');
  if (kinds.has('email')) add(5, 'Email known'); if (kinds.has('phone')) add(5, 'Phone known'); if (p.country) add(5, 'Country known'); if (p.company_id || p.audience === 'private') add(5, 'Company or type known');
  return { points: Math.min(100, out.reduce((a, [n]) => a + n, 0)), why: out };
}

// ---- Duplicates
/** Pairs that share an address or number, or the name and company. Pairs that a person kept apart are left out. */
export const duplicates = () => all(`SELECT a,b,min(why) why FROM (
  SELECT x.person_id a,y.person_id b,CASE x.kind WHEN 'email' THEN 'Same email address' WHEN 'phone' THEN 'Same phone number' ELSE 'Same profile' END why FROM crm_points x JOIN crm_points y ON y.code=x.code AND y.person_id>x.person_id
  UNION ALL SELECT p.id,q.id,'Same name and company' FROM crm_people p JOIN crm_people q ON q.match=p.match AND q.company_id=p.company_id AND q.id>p.id) d
  WHERE NOT EXISTS(SELECT 1 FROM crm_apart k WHERE k.a=d.a AND k.b=d.b) GROUP BY a,b ORDER BY a LIMIT 200`);
export const keepApart = (a, b, admin) => run('INSERT OR IGNORE INTO crm_apart VALUES(?,?,?,?)', Math.min(a, b), Math.max(a, b), admin.id, now());
/** Everything of `from` moves to `into`. The old number keeps leading there. An opt-out or a pause on either one counts for both. */
export function merge(intoId, fromId, admin) {
  return whole(() => {
    const into = getPerson(intoId), from = getPerson(fromId); if (!into || !from || into.id === from.id) wrong('Choose two different people.');
    if (into.customer_id && from.customer_id && into.customer_id !== from.customer_id) wrong('Both have an account of their own, so they cannot be merged.', 409);
    const out = into.opted_out || from.opted_out || [...pointsOf(into.id), ...pointsOf(from.id)].some((p) => suppressed(p.kind, p.value)) ? into.opted_out || from.opted_out || now() : null;
    joinFacts(into.id, from.id);
    for (const p of pointsOf(from.id)) { const same = one('SELECT id FROM crm_points WHERE person_id=? AND kind=? AND code=?', into.id, p.kind, p.code); if (same) { run('UPDATE outreach_items SET point_id=? WHERE point_id=?', same.id, p.id); run('DELETE FROM crm_points WHERE id=?', p.id); } else run('UPDATE crm_points SET person_id=? WHERE id=?', into.id, p.id); }
    for (const d of all('SELECT * FROM crm_deals WHERE person_id=?', from.id)) {
      const same = !['customer', 'closed'].includes(d.stage) && one(`SELECT * FROM crm_deals WHERE person_id=? AND line=? AND ${OPEN}`, into.id, d.line);
      if (!same) { run('UPDATE crm_deals SET person_id=? WHERE id=?', into.id, d.id); continue; }
      if (FLOW.indexOf(d.stage) > FLOW.indexOf(same.stage)) run('UPDATE crm_deals SET stage=?,stage_at=? WHERE id=?', d.stage, d.stage_at, same.id);
      if (same.owner_kind === null && d.owner_kind) run('UPDATE crm_deals SET owner_kind=?,owner_id=?,owner_rev=owner_rev+1 WHERE id=?', d.owner_kind, d.owner_id, same.id);
      run('UPDATE crm_deals SET worth=coalesce(worth,?),decides=coalesce(decides,?) WHERE id=?', d.worth, d.decides, same.id);
      for (const t of ['crm_moves', 'crm_events', 'crm_tasks', 'crm_meetings', 'crm_refs', 'outreach_items']) run(`UPDATE ${t} SET deal_id=? WHERE deal_id=?`, same.id, d.id);
      tell('merged', { kind: 'deal', from: d.id, into: same.id });
      run('INSERT INTO crm_merged VALUES(?,?,?,?,?)', 'deal', d.id, same.id, admin.id, now()); run('DELETE FROM crm_deals WHERE id=?', d.id);
    }
    for (const t of ['crm_events', 'crm_tasks', 'crm_meetings', 'consents', 'crm_refs', 'outreach_items', 'lead_facts']) run(`UPDATE ${t} SET person_id=? WHERE person_id=?`, into.id, from.id);
    run("UPDATE crm_people SET country=coalesce(country,?),region=CASE WHEN region='' THEN ? ELSE region END,company_id=coalesce(company_id,?),job=CASE WHEN job='' THEN ? ELSE job END,zone=CASE WHEN zone='' THEN ? ELSE zone END,inbound=coalesce(inbound,?),customer_id=coalesce(customer_id,?),paused=coalesce(paused,?),updated=? WHERE id=?", from.country, from.region, from.company_id, from.job, from.zone, from.inbound, from.customer_id, from.paused, now(), into.id);
    run('INSERT OR IGNORE INTO crm_tags SELECT ?,tag FROM crm_tags WHERE person_id=?', into.id, from.id);
    tell('merged', { kind: 'person', from: from.id, into: into.id });
    run('INSERT INTO crm_merged VALUES(?,?,?,?,?)', 'person', from.id, into.id, admin.id, now()); run('DELETE FROM crm_apart WHERE a=? OR b=?', from.id, from.id); run('DELETE FROM crm_people WHERE id=?', from.id);
    if (out) { spreadOptOut(into.id, out); run('UPDATE consents SET withdrawn=? WHERE person_id=? AND withdrawn IS NULL', now(), into.id); cancelWaiting({ person: into.id }, 'This person asked us not to contact them.', `admin:${admin.id}`); }
    event(into.id, `Merged with record ${from.id}.`, { admin: admin.id }); audit(admin, 'Merged two people', `Person ${from.id} into ${into.id}`); return into.id;
  });
}

// ---- Moving from the old enquiries
const lineOf = (l) => (l.kind === 'adviser' ? 'partners' : /loan|borrow/i.test(l.interest || '') ? 'loans' : l.kind === 'company' ? 'company' : /invest|plan|fixed/i.test(l.interest || '') ? 'investments' : 'education');
const NEW_STAGE = { new: 'new', talking: 'talking', call: 'meeting', account: 'account', customer: 'customer', closed: 'closed' };
function copyLead(l) {
  const ref = one('SELECT * FROM crm_refs WHERE lead_id=?', l.id), stage = NEW_STAGE[l.stage] || 'new', src = `Enquiry, ${l.channel}`; let person = ref?.person_id, deal = ref?.deal_id;
  if (!ref) {
    const c = l.customer_id && one('SELECT country FROM customers WHERE id=?', l.customer_id), r = addPerson({ name: l.name, email: l.email, phone: l.phone, company: l.company, country: c?.country ?? null, audience: { company: 'company', adviser: 'adviser' }[l.kind] || 'private', source: src, campaign: l.campaign, line: lineOf(l), interest: l.interest || '', owner: l.owner, inbound: true, customer: l.customer_id, at: l.created, stage });
    ({ id: person, deal } = r); run('INSERT INTO crm_refs VALUES(?,?,?,?)', l.id, person, deal, l.updated);
    if (stage === 'closed') run("UPDATE crm_deals SET closed_why=coalesce(closed_why,'Closed in the old list') WHERE id=?", deal);
  } else {
    run('UPDATE crm_people SET customer_id=coalesce(customer_id,?),country=coalesce(country,(SELECT country FROM customers WHERE id=?)) WHERE id=?', l.customer_id, l.customer_id, person);
    if (l.phone) addPoint(person, 'phone', l.phone, src); addPoint(person, 'email', l.email, src);
    const d = deal && getDeal(deal);
    if (d && !switched()) { run('UPDATE crm_deals SET owner_kind=?,owner_id=? WHERE id=?', l.owner ? 'person' : null, l.owner, d.id); if (d.stage !== stage) setStage(d, stage, { why: stage === 'closed' ? 'Closed in the old list' : '' }); }
    // After the switch this list decides. The old one can only move a deal forward, or open it again when the person comes back.
    else if (d && d.stage !== 'customer' && stage !== 'closed' && (d.stage === 'closed' ? l.stage !== 'closed' : FLOW.indexOf(stage) > FLOW.indexOf(d.stage))) { if (d.stage !== 'closed' || !one(`SELECT 1 FROM crm_deals WHERE person_id=? AND line=? AND ${OPEN}`, d.person_id, d.line)) setStage(d, stage); }
    run('UPDATE crm_refs SET seen=? WHERE lead_id=?', l.updated, l.id);
  }
  for (const e of all('SELECT * FROM sales_events e WHERE lead_id=? AND NOT EXISTS(SELECT 1 FROM crm_events c WHERE c.lead_event=e.id)', l.id)) run('INSERT INTO crm_events(person_id,deal_id,kind,body,admin_id,ticket_id,lead_event,created) VALUES(?,?,?,?,?,?,?,?)', person, deal, e.note ? 'note' : 'event', e.body, e.admin_id, e.ticket_id, e.id, e.created);
  for (const t of all('SELECT * FROM sales_tasks t WHERE lead_id=? AND NOT EXISTS(SELECT 1 FROM crm_tasks c WHERE c.lead_task=t.id)', l.id)) run('INSERT INTO crm_tasks(person_id,deal_id,title,due,owner,done,reminded,lead_task,created) VALUES(?,?,?,?,?,?,?,?,?)', person, deal, t.title, t.due, t.owner, t.done, t.reminded, t.id, t.created);
  run('UPDATE crm_tasks SET done=(SELECT done FROM sales_tasks t WHERE t.id=lead_task) WHERE done IS NULL AND lead_task IN (SELECT id FROM sales_tasks WHERE lead_id=? AND done IS NOT NULL)', l.id);
}
const STALE = `FROM sales_leads l LEFT JOIN crm_refs r ON r.lead_id=l.id LEFT JOIN crm_people p ON p.id=r.person_id WHERE r.lead_id IS NULL OR r.seen<>l.updated OR (l.customer_id IS NOT NULL AND p.customer_id IS NULL)`;
/** Copies what is new or changed. Safe to repeat: every row remembers the number it came from. */
export function syncLeads({ force = false } = {}) {
  if (!force && !switched()) return 0;
  const list = all(`SELECT l.* ${STALE} ORDER BY l.id`); if (list.length) whole(() => list.forEach(copyLead));
  // Money records decide who is a customer, also for people who never sent an enquiry.
  for (const p of all("SELECT p.id,p.customer_id FROM crm_people p WHERE p.customer_id IN (SELECT customer_id FROM sales_touches WHERE kind='customer') AND NOT EXISTS(SELECT 1 FROM crm_deals d WHERE d.person_id=p.id AND d.stage='customer')")) {
    const loan = one('SELECT 1 FROM money_loans WHERE customer_id=? AND start_day IS NOT NULL', p.customer_id), open = all(`SELECT * FROM crm_deals WHERE person_id=? AND ${OPEN} ORDER BY id`, p.id), d = open.find((x) => (x.line === 'loans') === !!loan) || open[0];
    if (d) whole(() => setStage(d, 'customer'));
  }
  return list.length;
}
/** A confirmed account belongs to the person with the same email address. */
export function linkAccount(c) {
  for (const { person_id } of all('SELECT DISTINCT person_id FROM crm_points WHERE code=?', codeOf('email', c.email))) {
    if (!run('UPDATE crm_people SET customer_id=?,country=coalesce(country,?) WHERE id=? AND customer_id IS NULL', c.id, c.country, person_id).changes) continue;
    const d = openDeal(person_id); if (d && FLOW.indexOf(d.stage) < FLOW.indexOf('account')) setStage(d, 'account');
  }
}
/** The counts on both sides, line by line. Nothing is switched while one of them differs. */
export function compare() {
  const n = (s) => one(s).n, rows = [], add = (name, before, after) => rows.push({ name, before, after, ok: before === after });
  add('Enquiries', n('SELECT count(*) n FROM sales_leads'), n('SELECT count(*) n FROM crm_refs r JOIN sales_leads l ON l.id=r.lead_id JOIN crm_people p ON p.id=r.person_id JOIN crm_deals d ON d.id=r.deal_id'));
  add('Email addresses', n('SELECT count(*) n FROM sales_leads'), all('SELECT l.email,r.person_id FROM sales_leads l JOIN crm_refs r ON r.lead_id=l.id').filter((l) => one("SELECT 1 FROM crm_points WHERE person_id=? AND kind='email' AND code=?", l.person_id, codeOf('email', l.email))).length);
  const phones = all('SELECT l.phone,r.person_id FROM sales_leads l LEFT JOIN crm_refs r ON r.lead_id=l.id WHERE l.phone IS NOT NULL').filter((l) => normal('phone', l.phone));
  add('Phone numbers', phones.length, phones.filter((l) => one("SELECT 1 FROM crm_points WHERE person_id=? AND kind='phone' AND code=?", l.person_id, codeOf('phone', l.phone))).length);
  add('Links to customer accounts', n('SELECT count(*) n FROM sales_leads WHERE customer_id IS NOT NULL'), n('SELECT count(*) n FROM sales_leads l JOIN crm_refs r ON r.lead_id=l.id JOIN crm_people p ON p.id=r.person_id WHERE p.customer_id=l.customer_id'));
  add('History entries', n('SELECT count(*) n FROM sales_events'), n('SELECT count(*) n FROM crm_events WHERE lead_event IN (SELECT id FROM sales_events)'));
  add('Follow-ups', n('SELECT count(*) n FROM sales_tasks'), n('SELECT count(*) n FROM crm_tasks WHERE lead_task IN (SELECT id FROM sales_tasks)'));
  add('Follow-ups still open', n('SELECT count(*) n FROM sales_tasks WHERE done IS NULL'), n('SELECT count(*) n FROM crm_tasks WHERE done IS NULL AND lead_task IN (SELECT id FROM sales_tasks)'));
  add('People who left the newsletter', n('SELECT count(*) n FROM contacts WHERE unsubscribed=1'), all('SELECT email FROM contacts WHERE unsubscribed=1').filter((c) => suppressedCode(codeOf('email', c.email))).length);
  return { rows, ok: rows.every((r) => r.ok), duplicates: duplicates().length };
}
export function copyOver(admin) { return whole(() => { copyUnsubscribed(); syncLeads({ force: true }); const c = compare(); audit(admin, 'Copied enquiries to customer records', c.rows.map((r) => `${r.name} ${r.before}/${r.after}`).join(', ')); return c; }); }
export function switchOver(admin) { const c = copyOver(admin); if (!c.ok) wrong('The counts differ, so nothing was switched. Look at the lines marked below.', 409); setSetting('crm_on', '1'); audit(admin, 'Switched to customer records'); return c; }
/** At a start: one list of people instead of two. The old enquiries are copied, and the switch happens only when every line matches. Otherwise a sales manager looks at the differences. */
export function joinLists() {
  if (switched()) return true;
  try { switchOver(null); return true; } catch (e) { console.error('Enquiries were not joined with the customer records:', e.message); return false; }
}

// ---- A copy of someone's information, and forgetting them
const peopleOf = (email, customer) => all('SELECT DISTINCT p.* FROM crm_people p LEFT JOIN crm_points t ON t.person_id=p.id WHERE (t.kind=\'email\' AND t.code=?) OR (p.customer_id IS NOT NULL AND p.customer_id=?)', email ? codeOf('email', email) : '', customer ?? -1);
export const crmData = (email, customer) => peopleOf(email, customer).map((p) => ({
  name: p.name, country: p.country, region: p.region, type: AUDIENCES[p.audience], job: p.job, time_zone: p.zone, company: one('SELECT name FROM crm_companies WHERE id=?', p.company_id)?.name ?? null, came_from: p.source, opted_out: p.opted_out, created: p.created,
  addresses: pointsOf(p.id).map((x) => ({ kind: x.kind, value: x.value, source: x.source, added: x.created })), gathered: gathered(p.id), deals: dealsOf(p.id).map((d) => ({ product: productName(d.line), stage: STAGES[d.stage], about: d.interest, worth_in_us_dollars: d.worth, probably_decides_on: d.decides, created: d.created })), tags: tagsOf(p.id),
  consents: all('SELECT channel,purpose,words,place,given,withdrawn FROM consents WHERE person_id=?', p.id), meetings: all('SELECT starts,minutes,topic,status FROM crm_meetings WHERE person_id=?', p.id),
  email_campaigns: all('SELECT c.name,r.state,r.why,r.created FROM campaign_people r JOIN campaigns c ON c.id=r.campaign_id WHERE r.person_id=?', p.id),
  messages: all('SELECT channel,text,state,why,sent,created FROM outreach_items WHERE person_id=?', p.id), decisions: all('SELECT at,action,outcome,channel FROM outreach_log WHERE person_id=? ORDER BY id', p.id),
  ...Object.assign({}, ...PARTS.map((x) => x.data(p))),
}));
/** Runs inside the caller's transaction. The coded opt-outs stay, and so does the log, which holds only numbers. */
export function forgetPeople({ email = '', customer = null }) { for (const p of peopleOf(email, customer)) forgetOne(p); }
export function forgetOne(p) {
  for (const x of PARTS) x.forget(p);
  if (p.opted_out) spreadOptOut(p.id, p.opted_out);
  // An enquiry left behind would be copied over again.
  for (const { lead_id } of all('SELECT lead_id FROM crm_refs WHERE person_id=?', p.id)) { run('UPDATE sales_touches SET lead_id=NULL WHERE lead_id=?', lead_id); run('DELETE FROM sales_leads WHERE id=?', lead_id); }
  const firm = p.company_id; run('DELETE FROM crm_apart WHERE a=? OR b=?', p.id, p.id); run('DELETE FROM crm_people WHERE id=?', p.id);
  if (firm && !one('SELECT 1 FROM crm_people WHERE company_id=?', firm) && !one('SELECT 1 FROM crm_deals WHERE company_id=?', firm)) run('DELETE FROM crm_companies WHERE id=? AND notes=\'\'', firm);
}
