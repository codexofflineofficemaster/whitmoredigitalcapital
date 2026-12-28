/**
 * Where each detail about a person or company came from, and what its source allows. The customer records and the outreach gate read this, so it knows nothing about either.
 * A fact with used=1 is the reason why the detail is in the record. With used=0 we already had our own value, and the source only said its own.
 * `ours` is set once the person gave us the same address themselves: then the terms of the source no longer limit it.
 */
import { all, one, run, now } from './db.js';
import { codeOf } from './suppression.js';
import { sign } from './security.js';

export const FIELDS = { name: 'Name', email: 'Email', phone: 'Phone', profile: 'Profile link', job: 'Job', country: 'Country', company: 'Company', website: 'Website', type: 'What it does', number: 'Register number' };
const POINT = { email: 'email', call: 'phone', sms: 'phone', whatsapp: 'phone', linkedin: 'profile' };
export const factCode = (field, value) => (['email', 'phone', 'profile'].includes(field) ? codeOf(field, value) : sign(`fact:${field}:${String(value ?? '').trim().toLowerCase()}`));
const read = (t) => t && { ...t, uses: JSON.parse(t.uses), channels: JSON.parse(t.channels) };
export const readTerms = (id) => read(one('SELECT * FROM data_sources WHERE id=?', Number(id) || 0));
/** The confirmed version of the terms of a source, also when it ran out. */
export const termsOf = (source) => read(one("SELECT * FROM data_sources WHERE source=? AND state='confirmed'", source));
export const ranOut = (t, at = now()) => t.valid_to < at.slice(0, 10);
/** When a fact has to go: the shorter of what counted when we got it and what counts now. */
export function keepUntil(f) { const t = f.source && termsOf(f.source), n = t && new Date(Date.parse(f.got) + t.keep_days * 864e5).toISOString(); return n && (!f.keep_until || n < f.keep_until) ? n : f.keep_until; }

const FACTS = `SELECT f.*,coalesce(t.name,b.label) label,t.version terms_version,t.link terms_link,t.practice FROM lead_facts f LEFT JOIN data_sources t ON t.id=f.terms_id LEFT JOIN lead_batches b ON b.id=f.batch_id`;
export const factsOfPerson = (id) => all(`${FACTS} WHERE f.person_id=? ORDER BY f.id`, id);
export const factsOfCompany = (id) => all(`${FACTS} WHERE f.company_id=? ORDER BY f.id`, id);
/** For the copy of someone's information. */
export const gathered = (person) => factsOfPerson(person).map((f) => ({ detail: FIELDS[f.field] || f.field, value: f.value, came_from: f.label, received: f.got, keep_until: keepUntil(f) }));

/**
 * What the source of an address says about using it. It looks at the address that a message would really go to: the first one of its kind.
 * Returns { reasons, consent }. consent: the source asks for the person's own agreement, whatever the lawyer's rule says.
 */
export function addressUse(person, channel, at = now()) {
  const kind = POINT[channel], p = one('SELECT code FROM crm_points WHERE person_id=? AND kind=? ORDER BY id LIMIT 1', person, kind), reasons = [], add = (code, reason) => reasons.push({ code, reason }); if (!p) return { reasons, consent: false };
  if (one("SELECT 1 FROM point_checks WHERE code=? AND state='bad'", p.code)) add('bad_address', 'The last check says that this address does not work.');
  let consent = false;
  for (const f of all(`${FACTS} WHERE f.person_id=? AND f.field=? AND f.code=? AND f.used=1 AND f.ours IS NULL AND f.source IS NOT NULL`, person, kind, p.code)) {
    const t = termsOf(f.source), until = keepUntil(f);
    if (f.practice) add('practice', 'This is a practice record with invented details. Nobody is contacted.');
    if (!t) add('source_terms', `The terms of ${f.label} no longer count, so an address from there cannot be used.`);
    else if (ranOut(t, at)) add('source_terms', `The terms of ${t.name} were due for another look on ${t.valid_to}.`);
    else if (!t.channels[channel] || t.channels[channel] === 'no') add('source_use', `${t.name} does not allow this use of an address from there.`);
    else if (t.channels[channel] === 'consent') consent = true;
    if (until && until <= at) add('source_keep', `We may no longer keep this address from ${f.label}.`);
  }
  return { reasons, consent };
}
/** The person gave us these addresses themselves. codes: keyed codes. */
export const ownAddresses = (person, codes) => { for (const c of codes) run('UPDATE lead_facts SET ours=? WHERE person_id=? AND code=? AND ours IS NULL', now(), person, c); };
/** Before two people are merged: an address that one of them has without a source stays free of the limits that the other one's source sets. */
export function joinFacts(a, b) {
  const held = (p, code) => one('SELECT 1 FROM lead_facts WHERE person_id=? AND code=? AND used=1 AND ours IS NULL AND source IS NOT NULL', p, code);
  for (const { code } of all('SELECT x.code FROM crm_points x JOIN crm_points y ON y.kind=x.kind AND y.code=x.code WHERE x.person_id=? AND y.person_id=?', a, b)) { if (!held(a, code)) ownAddresses(b, [code]); else if (!held(b, code)) ownAddresses(a, [code]); }
}
