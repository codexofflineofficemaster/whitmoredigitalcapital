/** Licensed partners and personal links. A partner gets a link and may share leads only with a written agreement and a licence that someone checked in the last year. Nothing is paid for a referral. */
import { randomBytes } from 'node:crypto';
import { all, one, run, now, audit } from './db.js';
import { SITE_URL } from './env.js';
import { COUNTRIES, excluded, isLink, day } from './markets.js';
import { plainName } from './countries.js';

const wrong = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const code = (kind) => `${kind}-${randomBytes(5).toString('hex')}`, good = (s) => /^\d{4}-\d\d-\d\d$/.test(s || '') && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().slice(0, 10) === s;
export const getPartner = (n) => one('SELECT * FROM lead_partners WHERE id=?', Number(n) || 0);
export const partners = () => all('SELECT p.*,a.name who FROM lead_partners p LEFT JOIN admins a ON a.id=p.checked_by ORDER BY p.ended IS NOT NULL,p.name');
/** What a partner still needs, or ''. */
export function partnerWaits(p, at = now()) {
  if (p.ended) return `The partnership with ${p.name} has ended.`; if (excluded(p.country)) return `${plainName(p.country)} is marked as banned.`; if (!p.agreement) return `There is no written agreement with ${p.name}.`;
  if (p.expires && p.expires < day(at)) return `The licence of ${p.name} ran out on ${p.expires}.`; if (new Date(Date.parse(p.checked) + 365 * 864e5).toISOString() < at) return `The licence of ${p.name} was last checked on ${p.checked}. Check it again.`; return '';
}
export function savePartner(b, admin) {
  const t = (k, n = 200) => String(b[k] ?? '').trim().slice(0, n), old = b.id ? getPartner(b.id) : null; if (b.id && !old) wrong('Partner not found.', 404); if (old?.ended) wrong('This partnership has ended.', 409);
  if (!t('name') || !t('regulator') || !t('number')) wrong('Give the name, the regulator and the licence number.'); if (!COUNTRIES.includes(b.country)) wrong('Choose a country.'); if (excluded(b.country)) wrong(`${plainName(b.country)} is marked as banned.`); if (!isLink(t('evidence', 500))) wrong('Give the link to the public register. It starts with https://');
  if (b.checked !== '1') wrong('Open the public register, compare the licence, and tick the box.'); if (t('expires') && !good(t('expires'))) wrong('Check the date on which the licence ends.'); if (t('expires') && t('expires') < day()) wrong('That licence has already run out.');
  if (t('agreement') && (!good(t('agreed_on')) || t('agreed_on') > day())) wrong('Give the day on which the agreement was signed.');
  const v = [t('name'), b.country, t('regulator'), t('number'), t('evidence', 500), day(), admin.id, t('expires') || null, t('agreement', 500), t('agreement') ? t('agreed_on') : null];
  const n = old ? (run('UPDATE lead_partners SET name=?,country=?,regulator=?,number=?,evidence=?,checked=?,checked_by=?,expires=?,agreement=?,agreed_on=? WHERE id=?', ...v, old.id), old.id) : Number(run('INSERT INTO lead_partners(name,country,regulator,number,evidence,checked,checked_by,expires,agreement,agreed_on,code,created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', ...v, code('partner'), now()).lastInsertRowid);
  audit(admin, old ? 'Checked a partner again' : 'Added a partner', `Partner ${n}, ${t('name')}, ${t('regulator')} ${t('number')}`); return getPartner(n);
}
export function endPartner(n, why, admin) { const p = getPartner(n), said = String(why || '').trim().slice(0, 300); if (!p || p.ended) wrong('This partnership has already ended.', 409); if (!said) wrong('Write why.'); run('UPDATE lead_partners SET ended=?,why=? WHERE id=?', now(), said, p.id); audit(admin, 'Ended a partnership', `Partner ${p.id}, ${p.name}. ${said}`); }
/** The visits and what came of them are counted by the channel report, under the code. */
const link = (source, medium, campaign) => `${SITE_URL}/?${new URLSearchParams({ utm_source: source, utm_medium: medium, utm_campaign: campaign })}`;
export const partnerLink = (p) => (partnerWaits(p) ? '' : link('partner', 'partner', p.code));
export const came = (c) => ({ visits: one('SELECT coalesce(sum(n),0) n FROM sales_visits WHERE campaign=?', c).n, ...Object.fromEntries(['enquiry', 'account', 'customer'].map((k) => [k, one('SELECT count(*) n FROM sales_touches WHERE campaign=? AND kind=?', c, k).n])) });
export function referralFor(person, admin) {
  const p = one('SELECT id,customer_id,opted_out FROM crm_people WHERE id=?', person); if (!p?.customer_id) wrong('Only a customer with an account gets a personal link.', 409); if (p.opted_out) wrong('This person asked us not to contact them.', 409);
  if (run('INSERT INTO lead_referrals VALUES(?,?,?,?) ON CONFLICT DO NOTHING', p.id, code('friend'), admin.id, now()).changes) audit(admin, 'Made a personal link', `Person ${p.id}`); return referral(p.id);
}
export const referral = (person) => { const r = one('SELECT * FROM lead_referrals WHERE person_id=?', person); return r && { ...r, link: link('friend', 'referral', r.code) }; };
export const referrals = () => all('SELECT r.*,p.name FROM lead_referrals r JOIN crm_people p ON p.id=r.person_id ORDER BY r.created DESC LIMIT 300').map((r) => ({ ...r, link: link('friend', 'referral', r.code) }));
