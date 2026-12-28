/**
 * Going live with one button, under Go live in admin. Only a super admin can press it.
 * It opens each service in each country that has a valid licence on record, turns on the worldwide switches those countries need,
 * and says what stays off and why. Running it again is safe. Later phases add their own switch with addSwitch().
 */
import { one, run, now, setting, setSetting, audit, plans, db } from './db.js';
import { SERVICES, COUNTRIES, excluded, licenceFor, openAnywhere, serviceOpen } from './markets.js';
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
const MAIN = { deposits: 'money_on', investments: 'invest_on', loans: 'loans_on', outreach: 'outreach_on' };
/** Whether a service really runs in a country now: the country's own state, and then the switch for the whole world. */
export function serviceNow(service, country) {
  const o = serviceOpen(service, country), s = SWITCHES.find((x) => x.key === MAIN[service]);
  return o.allowed && s && !s.isOn() ? { allowed: false, code: 'switched_off', reason: `${s.name}: switched off everywhere, under Go live.` } : o;
}
export const switches = () => [...SWITCHES];
/** Switches that a super admin stopped by hand. Go live leaves them off until someone starts them again. */
const stoppedByHand = () => setting('switches_stopped').split(',').filter(Boolean);
/** Why a switch cannot be on now, or ''. */
const waits = (s, open) => (!open.has(s.service) ? `No country has a valid licence for ${SERVICES[s.service].toLowerCase()}.` : s.ready());
/** Each switch as it is now, for the list on the Go live page. start: whether it can be started without pressing Go live again. */
export function switchList() {
  const live = new Set(Object.keys(SERVICES).filter((s) => openAnywhere(s))), held = stoppedByHand();
  return SWITCHES.map((s) => { const on = s.isOn(), why = on ? '' : !live.has(s.service) ? 'It is not live in any country yet.' : s.ready(); return { key: s.key, name: s.name, service: s.service, on, held: held.includes(s.key), why, start: !on && !why }; });
}
const bySetting = (key, name, service, ready) => addSwitch({ key, name, service, ready, isOn: () => setting(key) === '1', set: (on) => setSetting(key, on ? '1' : '0') });
bySetting('money_on', 'Deposits', 'deposits', () => (setting('nowpayments_key') ? '' : 'The NOWPayments key is missing. Add it under Deposits and withdrawals.'));
bySetting('invest_on', 'Investments', 'investments', () => '');
bySetting('loans_on', 'Loan applications', 'loans', () => (plans('loan').some((p) => Number(p.rate) > 0) ? '' : 'No loan has an interest rate yet. Set one under Plans and loans.'));
bySetting('outreach_on', 'Outreach', 'outreach', () => '');

/** The steps that have to be finished before the first opening. src/launch.js fills this in. */
let gate = () => [];
export const setGate = (f) => { gate = f; };
export const stepsLeft = () => gate();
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
  const missing = off.filter((x) => x.code === 'licence_missing'), none = COUNTRIES.filter((c) => !excluded(c) && missing.filter((x) => x.country === c).length === Object.keys(SERVICES).length), licensed = new Set(open.map((x) => x.service)), held = stoppedByHand();
  return {
    open, off, none, excluded: COUNTRIES.filter(excluded),
    switches: SWITCHES.map((s) => { const why = waits(s, licensed) || (held.includes(s.key) ? 'Someone stopped it by hand. Start it again in the list of switches.' : ''); return { key: s.key, name: s.name, service: s.service, on: !why, was: s.isOn(), why }; }),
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
    const p = preview(), wait = stepsLeft();
    if (wait.length) throw Object.assign(new Error(`${wait.length} ${wait.length === 1 ? 'step is' : 'steps are'} not finished yet: ${wait.slice(0, 3).join('; ')}${wait.length > 3 ? '; and more' : ''}. See Steps to go live.`), { status: 409 });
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
/** Stops or starts one switch. Stopping always works. Starting needs a live country and everything that ready() asks for. */
export function setSwitch(key, on, admin) {
  boss(admin); const s = SWITCHES.find((x) => x.key === key), now_ = s && switchList().find((x) => x.key === key);
  if (!s) throw Object.assign(new Error('Choose a switch.'), { status: 400 });
  if (now_.on === !!on) return;
  if (on && !now_.start) throw Object.assign(new Error(`${s.name} cannot start. ${now_.why}`), { status: 409 });
  whole(() => {
    s.set(!!on); setSetting('switches_stopped', [...stoppedByHand().filter((k) => k !== key), ...(on ? [] : [key])].join(','));
    if (on && s.service !== 'outreach') setSetting('site_open', '1');
    audit(admin, on ? 'Started a service' : 'Stopped a service', s.name);
  });
}
/** Which words the website uses: that no service is open, or which ones are. Go live sets it too. It switches on no service. */
export function setWords(admin, open) { boss(admin); setSetting('site_open', open ? '1' : '0'); audit(admin, 'Changed what the website says', open ? 'Which services are open' : 'No service is open'); }
export const liveNow = () => ({ services: one('SELECT count(*) n FROM market_services').n, last: one("SELECT who,action,created FROM audit WHERE action IN ('Went live','Switched everything off') ORDER BY id DESC LIMIT 1") });
