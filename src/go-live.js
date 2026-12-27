/**
 * Going live with one button, under Go live in admin. Only a super admin can press it.
 * It opens each service in each country that has a valid licence on record, turns on the worldwide switches those countries need,
 * and says what stays off and why. Running it again is safe. Later phases add their own switch with addSwitch().
 */
import { one, run, now, setting, setSetting, audit, plans, db } from './db.js';
import { SERVICES, COUNTRIES, excluded, licenceFor } from './markets.js';
import { plainName } from './countries.js';
import { sha } from './security.js';

const SWITCHES = [];
/**
 * key: a short name. service: one of SERVICES; the switch turns on only when that service is open in at least one country.
 * ready(): '' or, in words, what is missing. isOn() and set(on) read and change the switch itself.
 */
export function addSwitch(s) {
  if (!Object.hasOwn(SERVICES, s.service)) throw new Error(`Unknown service ${s.service}`);
  const at = SWITCHES.findIndex((x) => x.key === s.key); if (at < 0) SWITCHES.push(s); else SWITCHES[at] = s;
}
export const switches = () => [...SWITCHES];
const bySetting = (key, name, service, ready) => addSwitch({ key, name, service, ready, isOn: () => setting(key) === '1', set: (on) => setSetting(key, on ? '1' : '0') });
bySetting('money_on', 'Deposits', 'deposits', () => (setting('nowpayments_key') ? '' : 'The NOWPayments key is missing. Add it under Deposits and withdrawals.'));
bySetting('invest_on', 'Investments', 'investments', () => '');
bySetting('loans_on', 'Loan applications', 'loans', () => (plans('loan').some((p) => Number(p.rate) > 0) ? '' : 'No loan has an interest rate yet. Set one under Plans and loans.'));
bySetting('outreach_on', 'Outreach', 'outreach', () => '');

/** What the button would do now, without doing it. */
export function preview(at = now()) {
  const open = [], off = [];
  for (const c of COUNTRIES) {
    if (excluded(c)) continue;
    for (const s of Object.keys(SERVICES)) {
      const l = licenceFor(s, c, { at });
      if (l.licence) open.push({ country: c, service: s, licence: l.licence, live: !!one('SELECT 1 FROM market_services WHERE country=? AND service=?', c, s) });
      else off.push({ country: c, service: s, code: l.code, reason: l.reason });
    }
  }
  const missing = off.filter((x) => x.code === 'licence_missing'), none = COUNTRIES.filter((c) => !excluded(c) && missing.filter((x) => x.country === c).length === Object.keys(SERVICES).length);
  return {
    open, off, none, excluded: COUNTRIES.filter(excluded),
    switches: SWITCHES.map((s) => { const why = !open.some((x) => x.service === s.service) ? `No country has a valid licence for ${SERVICES[s.service].toLowerCase()}.` : s.ready(); return { key: s.key, name: s.name, service: s.service, on: !why, was: s.isOn(), why }; }),
  };
}
const whole = (f) => { db.exec('BEGIN IMMEDIATE'); try { const r = f(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
const boss = (admin) => { if (admin?.role !== 'super') throw Object.assign(new Error('Only a super admin can do this.'), { status: 403 }); };
/** A short code for what the person saw. If a licence, ban or key changed since, the button asks them to look again. */
export const seen = (p) => sha(JSON.stringify([p.open.map((x) => [x.country, x.service, x.licence.id]), p.switches.map((s) => [s.key, s.on])])).slice(0, 16);
/** Opens everything that preview() lists as ready. A switch that is not ready is turned off, so nothing stays on without a licence. */
export function goLive(admin, code) {
  boss(admin);
  return whole(() => {
    const p = preview();
    if (seen(p) !== code) throw Object.assign(new Error('Something changed since you opened this page. Read the list again, then confirm.'), { status: 409 });
    if (!p.open.length) throw Object.assign(new Error('No country has a valid licence on record, so nothing can open.'), { status: 409 });
    run('DELETE FROM market_services');
    for (const x of p.open) run('INSERT INTO market_services VALUES(?,?,?,?)', x.country, x.service, now(), admin.id);
    for (const s of SWITCHES) s.set(p.switches.find((x) => x.key === s.key).on);
    // The website may call itself open only while a service that customers use is really on.
    setSetting('site_open', p.switches.some((x) => x.on && x.service !== 'outreach') ? '1' : '0');
    audit(admin, 'Went live', `Open: ${p.open.map((x) => `${plainName(x.country)} ${x.service}`).join('; ')}. Switches on: ${p.switches.filter((x) => x.on).map((x) => x.name).join(', ') || 'none'}.`);
    return p;
  });
}
/** Closes every service everywhere for new business. Withdrawals, repayments and what is running carry on. */
export function closeAll(admin) {
  boss(admin);
  return whole(() => { const n = one('SELECT count(*) n FROM market_services').n; run('DELETE FROM market_services'); for (const s of SWITCHES) s.set(false); setSetting('site_open', '0'); audit(admin, 'Switched everything off', `${n} open services closed`); return n; });
}
export const liveNow = () => ({ services: one('SELECT count(*) n FROM market_services').n, last: one("SELECT who,action,created FROM audit WHERE action IN ('Went live','Switched everything off') ORDER BY id DESC LIMIT 1") });
