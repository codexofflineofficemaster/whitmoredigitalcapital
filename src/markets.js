/**
 * Which service is open in which country. A service is open in a country only while all of this is true:
 * the country is not banned, an administrator recorded a licence that covers the service there and has not run out,
 * and a super admin pressed the go-live button after that. The worldwide switches for deposits, investments and loans still apply on top.
 * Withdrawals, repayments and running investments and loans never depend on this.
 */
import { all, one, run, now, audit, db } from './db.js';
import { REGIONS, countryName } from './defaults.js';
import { RULES, plainName, name } from './countries.js';
import { parseTable } from './csv.js';
import { EXTRA_BANS } from './market-notes.js';

export const SERVICES = { deposits: 'Deposits', investments: 'Investments', loans: 'Loans', outreach: 'Outreach' };
export const COUNTRIES = Object.values(REGIONS).flat();
/** The countries whose rules, as looked up for the website, ban these services, and those that the later research found. They start as banned. A super admin can lift a ban, or add one, under Banned countries. */
export const BANNED_AT_START = COUNTRIES.filter((c) => RULES[c]?.stance === 'barred' || Object.hasOwn(EXTRA_BANS, c));
export const banHistory = (c) => all('SELECT b.*,a.name who FROM country_bans b LEFT JOIN admins a ON a.id=b.admin_id WHERE b.country=? ORDER BY b.id DESC', c);
const latest = (c) => one('SELECT banned FROM country_bans WHERE country=? ORDER BY id DESC LIMIT 1', c);
/** The last decision counts. Without one: the starting list, or a country page where the team wrote that the services are banned. */
export function excluded(c) { const b = latest(c); return b ? !!b.banned : BANNED_AT_START.includes(c) || one('SELECT stance FROM country_notes WHERE code=?', c)?.stance === 'barred'; }
const wrong = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
export const isLink = (s) => /^https:\/\/[^\s<>"']+\.[^\s<>"']+$/.test(s);
/** Lifting a ban opens nothing by itself: the country then needs a licence and the go-live button, like any other. A new ban closes the country at once. */
export function setBan(country, banned, { reason, source }, admin) {
  if (admin?.role !== 'super') wrong('Only a super admin can change this.', 403);
  const why = String(reason || '').trim().slice(0, 1000), from = String(source || '').trim().slice(0, 500);
  if (!COUNTRIES.includes(country)) wrong('Choose a country.');
  if (excluded(country) === !!banned) wrong(`${plainName(country)} is already ${banned ? 'banned' : 'not banned'}.`, 409);
  if (why.length < 10) wrong('Write what changed in the law.');
  if (!isLink(from)) wrong('Add the https:// link that shows the change, for example from the regulator.');
  db.exec('SAVEPOINT ban');
  try {
    run('INSERT INTO country_bans(country,banned,reason,source,admin_id,created) VALUES(?,?,?,?,?,?)', country, banned ? 1 : 0, why, from, admin.id, now());
    run('DELETE FROM market_services WHERE country=?', country);
    audit(admin, banned ? 'Banned a country' : 'Lifted the ban on a country', `${plainName(country)}. ${why} ${from}`);
    db.exec('RELEASE ban');
  } catch (e) { db.exec('ROLLBACK TO ban; RELEASE ban'); throw e; }
}
export const day = (at = now()) => String(at).slice(0, 10);
const read = (l) => l && { ...l, services: JSON.parse(l.services) };
export const licences = () => all("SELECT * FROM licences ORDER BY state='active' DESC,country,id DESC").map(read);
export const getLicence = (id) => read(one('SELECT * FROM licences WHERE id=?', Number(id) || 0));
/** The newest version of a licence record, also when it was changed since. */
export const currentLicence = (id) => { const l = getLicence(id); return l && read(one('SELECT * FROM licences WHERE country=? AND region=? AND regulator=? AND number=? ORDER BY version DESC LIMIT 1', l.country, l.region, l.regulator, l.number)); };
export const licenceRuns = (l, at = now()) => l.state === 'active' && l.valid_from <= day(at) && (!l.expires || l.expires >= day(at));
const covers = (l, service, region) => l.services.includes(service) && (!l.region || l.region === String(region || '').toUpperCase());

/** The licence that covers a service, or why there is none: { licence } or { code, reason }. region is a state or province, when it is known. */
export function licenceFor(service, country, { region = '', at = now() } = {}) {
  const d = day(at), what = SERVICES[service].toLowerCase(), where = name(country);
  const here = all("SELECT * FROM licences WHERE country=? AND state='active' ORDER BY expires IS NULL DESC,expires DESC", country).map(read), list = here.filter((l) => l.services.includes(service)), fit = list.filter((l) => covers(l, service, region));
  const good = fit.find((l) => licenceRuns(l, at));
  if (good) return { licence: good };
  if (fit.length) { const l = fit[0]; return l.valid_from > d ? { code: 'licence_later', licenceId: l.id, reason: `The licence for ${what} in ${where} starts on ${l.valid_from}.` } : { code: 'licence_expired', licenceId: l.id, reason: `The licence for ${what} in ${where} ran out on ${l.expires}.` }; }
  if (list.length) return { code: 'licence_region', reason: `The licence for ${what} in ${where} covers only ${[...new Set(list.map((l) => l.region))].join(', ')}.` };
  return { code: 'licence_missing', reason: `No licence for ${what} in ${where} is recorded.` };
}
/** The one question every part of the platform asks. */
export function serviceOpen(service, country, o = {}) {
  if (!COUNTRIES.includes(country)) return { allowed: false, code: 'country_unknown', reason: 'The country is not known, or is not one we serve.' };
  if (excluded(country)) return { allowed: false, code: 'country_banned', reason: `${plainName(country)} is marked as a country where these services are banned.` };
  const l = licenceFor(service, country, o);
  if (!l.licence) return { allowed: false, ...l };
  if (!one('SELECT 1 FROM market_services WHERE country=? AND service=?', country, service)) return { allowed: false, code: 'not_live', reason: `A licence for ${SERVICES[service].toLowerCase()} in ${name(country)} is on record, but nobody has pressed Go live since.` };
  return { allowed: true, code: 'open', reason: '', licence: l.licence };
}
/** Whether a service is open anywhere, for what the website says about itself. */
export const openAnywhere = (service) => all('SELECT country FROM market_services WHERE service=?', service).some(({ country }) => serviceOpen(service, country).allowed);
/** For a customer's own country. The words are for the customer. */
export function customerMay(service, customerId) {
  const c = one('SELECT country FROM customers WHERE id=?', customerId);
  return !!c && serviceOpen(service, c.country).allowed;
}
export const notHere = (service) => `${SERVICES[service]} are not open in your country.`;
export function ensure(service, customerId) { if (!customerMay(service, customerId)) throw Object.assign(new Error(notHere(service)), { status: 403 }); }

// ---- Recording licences
const byName = new Map(COUNTRIES.flatMap((c) => [[c.toLowerCase(), c], [countryName(c).toLowerCase(), c], [plainName(c).toLowerCase(), c]]));
export const findCountry = (s) => byName.get(String(s || '').trim().toLowerCase().replace(/^the /, '')) || { uk: 'GB', usa: 'US', 'united states of america': 'US', 'czech republic': 'CZ', turkey: 'TR', 'south korea': 'KR', uae: 'AE' }[String(s || '').trim().toLowerCase()] || null;
const realDay = (s) => /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
const EMPTY = /^(tbd|tba|tbc|unknown|pending|none|n\/?a|not known|to follow|applied|x+|-+|\?+|0+)$/i;
export const COLUMNS = ['country', 'region', 'regulator', 'licence_number', 'services', 'valid_from', 'expires', 'evidence'];
/** Checks one record. Returns { value } or { error }. Nothing is guessed: a missing detail is an error. */
export function readLicence(b) {
  const t = (k, n = 200) => String(b[k] ?? '').trim().slice(0, n), country = findCountry(t('country'));
  const services = [...new Set((Array.isArray(b.services) ? b.services : t('services').split(/[;,|/+&]| and /)).map((x) => x.trim().toLowerCase()).filter(Boolean).map((x) => ({ deposit: 'deposits', investment: 'investments', investing: 'investments', loan: 'loans', lending: 'loans' })[x] || x))].sort();
  const bad = (error) => ({ error });
  if (!country) return bad(t('country') ? `"${t('country')}" is not a country on our list. Write one country in each row.` : 'The country is missing.');
  if (excluded(country)) return bad(`${plainName(country)} is marked as banned. A super admin can lift the ban first, under Banned countries.`);
  if (!t('regulator') || EMPTY.test(t('regulator'))) return bad('The regulator is missing.');
  if (!t('licence_number', 100) || EMPTY.test(t('licence_number'))) return bad('The licence number is missing.');
  const odd = services.filter((s) => !Object.hasOwn(SERVICES, s));
  if (!services.length || odd.length) return bad(`${odd.length ? `"${odd.join('", "')}" is not a service. ` : 'The services are missing. '}Use deposits, investments, loans or outreach.`);
  if (!realDay(t('valid_from'))) return bad('Write the start date as 2027-01-31.');
  const forever = /^no expiry$/i.test(t('expires'));
  if (!forever && !realDay(t('expires'))) return bad('Write the expiry date as 2027-01-31, or "no expiry" if the licence says so.');
  if (!forever && t('expires') < t('valid_from')) return bad('The licence ends before it starts.');
  if (!isLink(t('evidence', 500))) return bad('Add the https:// link to this licence in the public register of the regulator.');
  return { value: { country, region: t('region', 60).toUpperCase(), regulator: t('regulator'), number: t('licence_number', 100), services, valid_from: t('valid_from'), expires: forever ? null : t('expires'), evidence: t('evidence', 500) } };
}
/** The same licence with changed details becomes a new version. Returns 'added', 'changed' or 'same'. */
export function recordLicence(v, admin) {
  const old = one("SELECT * FROM licences WHERE country=? AND region=? AND regulator=? AND number=? AND state='active'", v.country, v.region, v.regulator, v.number), services = JSON.stringify(v.services);
  if (old && old.services === services && old.valid_from === v.valid_from && old.expires === v.expires && old.evidence === v.evidence) return 'same';
  if (old) run("UPDATE licences SET state='replaced',ended_by=?,ended=?,why='A new version was recorded' WHERE id=?", admin.id, now(), old.id);
  const version = one('SELECT coalesce(max(version),0)+1 n FROM licences WHERE country=? AND region=? AND regulator=? AND number=?', v.country, v.region, v.regulator, v.number).n;
  run('INSERT INTO licences(country,region,regulator,number,version,services,valid_from,expires,evidence,recorded_by,recorded) VALUES(?,?,?,?,?,?,?,?,?,?,?)', v.country, v.region, v.regulator, v.number, version, services, v.valid_from, v.expires, v.evidence, admin.id, now());
  audit(admin, old ? 'Changed a licence record' : 'Added a licence record', `${plainName(v.country)}${v.region && `, ${v.region}`}: ${v.regulator}, ${v.number}, version ${version}, ${v.services.join(', ')}, until ${v.expires || 'no expiry'}`);
  return old ? 'changed' : 'added';
}
export function revokeLicence(id, admin, why) {
  if (!String(why || '').trim()) throw Object.assign(new Error('Write why the licence ends.'), { status: 400 });
  const l = getLicence(id);
  if (l?.state !== 'active') return false;
  run("UPDATE licences SET state='revoked',ended_by=?,ended=?,why=? WHERE id=?", admin.id, now(), String(why).trim().slice(0, 500), l.id);
  audit(admin, 'Ended a licence record', `${plainName(l.country)}: ${l.regulator}, ${l.number}. ${why}`); return true;
}
/** Loads a whole sheet. All rows go in, or none: { added, changed, same, errors }. */
export function importLicences(text, admin) {
  const { names, rows } = parseTable(text), missing = COLUMNS.filter((c) => c !== 'region' && !names.includes(c)), out = { added: 0, changed: 0, same: 0, errors: [] };
  if (missing.length) { out.errors.push(`The first row needs these columns: ${COLUMNS.join(', ')}. Missing: ${missing.join(', ')}.`); return out; }
  if (!rows.length) { out.errors.push('The file has no licences in it.'); return out; }
  const seen = new Set(), good = [];
  for (const r of rows) {
    const { value, error } = readLicence(r), key = value && [value.country, value.region, value.regulator, value.number].join('|');
    if (error) out.errors.push(`Row ${r.line}: ${error}`); else if (seen.has(key)) out.errors.push(`Row ${r.line}: this licence is in the file twice.`); else { seen.add(key); good.push(value); }
  }
  if (out.errors.length) return out;
  db.exec('BEGIN IMMEDIATE');
  try { for (const v of good) out[recordLicence(v, admin)]++; db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
  return out;
}
