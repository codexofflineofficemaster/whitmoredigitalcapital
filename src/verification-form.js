/** The questions in an identity check, how the answers are tested, and how they look on the page. */
import { h, raw } from './html.js';
import { field, area, select } from './views.js';

export const OWNERS = 6;
const names = new Intl.DisplayNames(['en'], { type: 'region' });
// Codes that are not countries, or are no longer used.
const NOT = new Set('AC AN BU CP CQ CS CT DD DG DY EA EU EZ FQ FX HV IC JT MI NH NQ NT PC PU PZ QO RH SU TA TP UN VD WK XA XB YD YU ZR ZZ'.split(' '));
const A = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
export const COUNTRIES = A.flatMap((a) => A.map((b) => a + b)).filter((c) => !NOT.has(c) && names.of(c) !== c).map((c) => [c, names.of(c)]).sort((a, b) => a[1].localeCompare(b[1]));
const COUNTRY = new Map(COUNTRIES);
export const country = (c) => COUNTRY.get(c) || c || '';
const YESNO = [['no', 'No'], ['yes', 'Yes']];
const FUNDS = ['Salary or wages', 'Business income', 'Savings', 'Sale of property', 'Sale of investments or crypto', 'Inheritance or gift', 'Pension', 'Company profits', 'Other'].map((x) => [x, x]);
const EXPECT = ['Less than $1,000', '$1,000 to $10,000', '$10,000 to $50,000', '$50,000 to $250,000', 'More than $250,000'].map((x) => [x, x]);
export const DOCUMENTS = [['passport', 'Passport'], ['national_id', 'National identity card'], ['driver_license', 'Driving licence']];
const LATIN = 'In Latin letters, as printed on the document';

// key, question, kind, options. A question is needed unless `optional` is set.
const PERSON = [
  ['Who you are', [
    ['first_names', 'First and middle names', 'name', { hint: LATIN }], ['last_name', 'Last name', 'name', { hint: LATIN }],
    ['other_names', 'Other names you have used', 'text', { optional: true, hint: 'For example a name before marriage. Put a comma between names.' }],
    ['born', 'Date of birth', 'date'], ['birthplace', 'Town and country of birth', 'text'], ['nationality', 'Nationality', 'country'], ['nationality_2', 'Second nationality', 'country', { optional: true }],
  ]],
  ['Your identity document', [['document_number', 'Document number', 'text'], ['document_country', 'Country that issued it', 'country'], ['document_expires', 'Expiry date', 'date']]],
  ['Where you live', [['address', 'Street address', 'text'], ['city', 'Town or city', 'text'], ['postcode', 'Postal code', 'text', { optional: true }]]],
  ['Tax', [['tax_country', 'Country where you pay tax', 'country'], ['tax_number', 'Tax number', 'text', { optional: true, hint: 'Leave empty only if your country does not give one.' }], ['us_person', 'Are you a citizen or resident of the United States for tax?', 'choice', { of: YESNO }]]],
  ['Work and money', [
    ['occupation', 'Your work', 'text', { hint: 'For example teacher, shop owner or retired' }],
    ['funds', 'Where the money you would use comes from', 'choice', { of: FUNDS }], ['funds_detail', 'Tell us more about it', 'long', { hint: 'One or two sentences' }], ['expected', 'How much you expect to put in each year', 'choice', { of: EXPECT }],
    ['public_role', 'Do you, a close relative or a close partner hold a senior public role?', 'choice', { of: YESNO, hint: 'Such as a minister, judge, general or head of a state company, now or in the past. It does not rule you out.' }], ['public_detail', 'If yes, who and which role', 'text', { optional: true }],
  ]],
];
const COMPANY = [['The company', [
  ['company_name', 'Registered name', 'name', { hint: 'In Latin letters, as registered' }], ['company_number', 'Registration number', 'text'], ['company_country', 'Country of registration', 'country'], ['company_started', 'Date of registration', 'date'],
  ['company_address', 'Registered address', 'long'], ['company_activity', 'What the company does', 'long'], ['company_website', 'Website', 'text', { optional: true }], ['position', 'Your position in the company', 'text'],
]]];
const ROLES = [['owner', 'Owner'], ['director', 'Director'], ['both', 'Owner and director'], ['controls', 'Controls it in another way']];
const groups = (kind) => (kind === 'company' ? [...COMPANY, ...PERSON] : PERSON);
const day = (s) => /^\d{4}-\d\d-\d\d$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
const adult = () => { const d = new Date(); d.setUTCFullYear(d.getUTCFullYear() - 18); return d.toISOString().slice(0, 10); };

/** Takes a sent form or saved answers, and returns clean answers with a list of what is wrong. */
export function checkDetails(a, kind) {
  const values = {}, errors = [], today = new Date().toISOString().slice(0, 10);
  for (const [k, label, type, o = {}] of groups(kind).flatMap(([, l]) => l)) {
    const v = String(a?.[k] ?? '').replace(/\s+/g, ' ').trim().slice(0, type === 'long' ? 1000 : 200);
    values[k] = v;
    if (!v) { if (!o.optional) errors.push(`Please answer: ${label}.`); continue; }
    if ((type === 'date' && !day(v)) || (type === 'country' && !COUNTRY.has(v)) || (type === 'choice' && !o.of.some(([x]) => x === v))) errors.push(`Please check: ${label}.`);
    if (type === 'name' && !/[a-z]/i.test(v)) errors.push(`${label}: use Latin letters.`);
  }
  if (day(values.born) && (values.born > adult() || values.born < '1900')) errors.push('You must be 18 or over.');
  if (day(values.document_expires) && values.document_expires <= today) errors.push('That identity document has expired. Use one that is in date.');
  if (values.public_role === 'yes' && !values.public_detail) errors.push('Please say who holds the public role, and which one.');
  if (kind === 'company') {
    if (day(values.company_started) && values.company_started > today) errors.push('The company registration date is in the future.');
    const sent = Array.isArray(a?.people) ? a.people : Array.from({ length: OWNERS }, (_, i) => Object.fromEntries(['name', 'born', 'nationality', 'role', 'share', 'me'].map((k) => [k, a?.[`p${i + 1}_${k}`]])));
    values.people = sent.slice(0, OWNERS).filter((p) => String(p.name || '').trim()).map((p) => ({ name: String(p.name).replace(/\s+/g, ' ').trim().slice(0, 200), born: String(p.born || ''), nationality: String(p.nationality || ''), role: String(p.role || ''), share: Number(p.share) || 0, me: p.me === true || p.me === '1' }));
    if (!values.people.length) errors.push('List every director, and everyone who owns or controls 25% or more.');
    for (const p of values.people) if (!/[a-z]/i.test(p.name) || !day(p.born) || !COUNTRY.has(p.nationality) || !ROLES.some(([r]) => r === p.role) || !(p.share >= 0 && p.share <= 100)) errors.push(`Please complete every answer for ${p.name}, in Latin letters.`);
    if (values.people.reduce((n, p) => n + p.share, 0) > 100.01) errors.push('The shares add up to more than 100%.');
    if (values.people.filter((p) => p.me).length > 1) errors.push('Tick "This is me" for one person only.');
  }
  return { values, errors };
}
const pick = (label, name, value, o = {}) => select(label, name, [['', o.optional ? 'None' : 'Choose'], ...COUNTRIES], value, o.hint);
function ask([k, label, type, o = {}], v) {
  if (type === 'country') return pick(label, k, v[k], o);
  if (type === 'choice') return select(label, k, [['', 'Choose'], ...o.of], v[k], o.hint);
  if (type === 'long') return area(label, k, v[k] ?? '', { rows: 2, ...o });
  return field(label, k, { ...o, type: type === 'date' ? 'date' : 'text', value: v[k], attrs: 'maxlength="200" autocomplete="off"' });
}
export function detailsForm(action, kind, values, button) {
  // After a mistake the page shows what was sent, which has one key for each owner's answer.
  const v = values || {}, people = Array.isArray(v.people) ? v.people : Array.from({ length: OWNERS }, (_, i) => Object.fromEntries(['name', 'born', 'nationality', 'role', 'share', 'me'].map((k) => [k, v[`p${i + 1}_${k}`]])));
  const owner = (i) => { const p = people[i] || {}, n = `p${i + 1}_`; return h`<details class="edit" ${raw(i < 1 || p.name ? 'open' : '')}><summary><b>Person ${i + 1}</b> ${p.name || ''}</summary>${field('Full name', `${n}name`, { value: p.name, optional: true, hint: 'In Latin letters' })}${field('Date of birth', `${n}born`, { type: 'date', value: p.born, optional: true })}${pick('Nationality', `${n}nationality`, p.nationality)}${select('Role', `${n}role`, [['', 'Choose'], ...ROLES], p.role)}${field('Share of the company, %', `${n}share`, { value: p.share ?? '', optional: true, attrs: 'inputmode="decimal" maxlength="6"' })}<label class="check"><input type="checkbox" name="${n}me" value="1" ${raw(p.me ? 'checked' : '')}> <span>This is me</span></label></details>`; };
  return h`<form method="post" action="${action}" class="form">${groups(kind).map(([title, list], i) => h`<fieldset><legend>${title}</legend>${list.map((q) => ask(q, v))}</fieldset>${kind === 'company' && i === 0 && h`<fieldset><legend>Directors and owners</legend><p>List every director, and every person who owns or controls 25% or more. Leave the rest empty.</p>${Array.from({ length: OWNERS }, (_, n) => owner(n))}</fieldset>`}`)}<button class="btn">${button}</button></form>`;
}
/** The answers as a list, for the reviewer and for the customer's own page. */
export const detailsList = (kind, v) => h`${groups(kind).map(([title, list]) => h`<h3>${title}</h3><dl class="facts">${list.filter(([k]) => v[k]).map(([k, label, type]) => h`<div><dt>${label}</dt><dd>${type === 'country' ? country(v[k]) : v[k] === 'yes' ? 'Yes' : v[k] === 'no' ? 'No' : v[k]}</dd></div>`)}</dl>`)}${v.people?.length > 0 && h`<h3>Directors and owners</h3><ul class="list">${v.people.map((p) => h`<li><div><b>${p.name}</b>${p.me && ' (the applicant)'}<br><small>Born ${p.born}, ${country(p.nationality)}</small></div><span>${ROLES.find(([r]) => r === p.role)?.[1]}, ${p.share}%</span></li>`)}</ul>`}`;
/** Points a reviewer should look at before choosing a risk rating. None of them decides anything. */
export function watchFor(v, residence) {
  const strict = new Set(['IR', 'KP', 'CU', 'SY', 'RU', 'BY']), out = [];
  for (const [who, c] of [['The applicant', v.nationality], ['The applicant', v.nationality_2], ['The applicant', v.document_country], ...(v.people || []).map((p) => [p.name, p.nationality])]) if (strict.has(c)) out.push(`${who} has a link to ${country(c)}, which is under broad sanctions.`);
  if (v.public_role === 'yes') out.push(`Public role: ${v.public_detail}. Extra review is needed.`);
  if (v.us_person === 'yes') out.push('A United States person for tax, so extra reporting applies.');
  if (v.tax_country && v.tax_country !== residence) out.push(`Pays tax in ${country(v.tax_country)} but lives in ${country(residence)}.`);
  if (!v.tax_number) out.push('No tax number was given.');
  if (v.people) { const known = v.people.reduce((n, p) => n + p.share, 0); if (known < 75) out.push(`Only ${known}% of the ownership is explained.`); if (!v.people.some((p) => p.me)) out.push('The applicant is not listed as a director or owner, so the letter of authority matters.'); }
  return [...new Set(out)];
}
