/**
 * Who the company is, in one place, for visitors, search engines and AI tools.
 * Only facts that the team entered or published are used. An empty fact is left out, never guessed.
 */
import { all, block, setting } from './db.js';
import { SITE_URL } from './env.js';
import { items, pageLive } from './proof.js';

export const ORG_ID = `${SITE_URL}/#organization`;
/** Listings marked as live in admin, with their addresses. */
export const listed = () => all("SELECT url FROM listings WHERE status='live' ORDER BY id").map((l) => l.url).filter((u) => /^https:\/\/\S+$/.test(u));
const socialLinks = () => setting('socials').match(/https:\/\/\S+/g) || [];
/** The company record from the Company and permissions page, only while visitors can read it there. */
const record = () => (pageLive('/compliance') && items('company')[0]?.data) || {};
export function facts() {
  const c = record();
  return { name: setting('company_name'), legal: c.registered_name || setting('legal_name'), line: block('company_line'), number: c.number, country: c.country, address: c.address, register: c.register_url, profiles: [...new Set([...socialLinks(), ...listed()])] };
}
/** A short reference to the company, for pages that are about something else. */
export const publisher = () => ({ '@type': 'Organization', '@id': ORG_ID, name: setting('company_name'), url: SITE_URL, logo: `${SITE_URL}/icons/icon-512.png` });
/** The full description. The postal address for newsletters is private, so it is never used here. */
export function organization() {
  const f = facts(), same = [f.register, ...f.profiles].filter(Boolean);
  return { '@context': 'https://schema.org', ...publisher(), description: f.line, ...(f.legal && { legalName: f.legal }),
    ...(f.number && { identifier: { '@type': 'PropertyValue', propertyID: 'Registration number', value: f.number } }),
    ...(f.address && { address: { '@type': 'PostalAddress', streetAddress: f.address, ...(f.country && { addressCountry: f.country }) } }),
    contactPoint: { '@type': 'ContactPoint', contactType: 'customer support', url: `${SITE_URL}/contact` }, ...(same.length && { sameAs: same }) };
}
export const website = () => ({ '@context': 'https://schema.org', '@type': 'WebSite', '@id': `${SITE_URL}/#website`, name: setting('company_name'), url: SITE_URL, publisher: { '@id': ORG_ID } });

/** What search engines and AI tools still cannot confirm: [done, what, why it matters, where to do it]. */
export function gaps() {
  const f = facts();
  return [
    [!!setting('google_tag') || setting('google_on') === '1', 'Google Search Console', 'Shows which pages Google has listed, and lets you ask it to list more.', '/admin/settings#search'],
    [!!setting('bing_tag'), 'Bing Webmaster Tools', 'Bing also feeds some AI tools.', '/admin/settings#search'],
    [!!f.legal, 'Registered legal name', 'Tells the company apart from others with a similar name.', '/admin/settings'],
    [!!f.register, 'Company details, published with a link to the public register', 'The strongest proof of who the company is.', '/admin/proof'],
    [f.profiles.length > 0, 'At least one company profile, such as LinkedIn', 'Another website that says the same as this one.', '/admin/search#listings'],
    [!!all('SELECT 1 FROM writers WHERE visible=1 LIMIT 1').length, 'A named author or reviewer', 'Pages about money are trusted more with a qualified person behind them.', '/admin/authors'],
  ];
}
