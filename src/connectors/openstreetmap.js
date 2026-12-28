/**
 * OpenStreetMap, through the public Overpass server: companies of one kind in one city, with the website that they entered themselves.
 * Its data may be used and kept by anyone who names the source (the Open Database Licence). The server is shared by everybody, so a search always needs a city, and the monthly limit keeps us polite.
 */
import { call, site, refuse } from './http.js';
import { TRADES, tradeName } from './trades.js';

const N = 'OpenStreetMap', AT = process.env.OVERPASS_URL || 'https://overpass-api.de/api/interpreter', MOST = 100;
/** A name typed by someone, as plain letters inside a search pattern. */
const exact = (s) => String(s).replace(/["\\\p{Cc}]/gu, '').replace(/[.*+?^${}()|[\]]/g, '.').trim();
export const question = ({ country, city, trade }) => {
  const kinds = TRADES[trade][1].map((t) => t.split('=')), where = exact(city);
  return `[out:json][timeout:25];area["ISO3166-1"="${country}"][admin_level=2]->.land;rel(area.land)["boundary"="administrative"][~"^name(:en)?$"~"^${where}$",i];map_to_area->.town;(${kinds.map(([k, v]) => `nwr(area.town)["${k}"="${v}"]["name"][~"^(contact:)?(website|email)$"~"."];`).join('')});out tags ${MOST};`;
};
const pick = (t, k) => String(t[k] || t[`contact:${k}`] || '').split(';')[0].trim();
export default {
  key: 'openstreetmap', name: N, kind: 'register', open: true, unit: 'searches', can: ['companies'], fields: ['trade', 'city'], needs: ['trade', 'city'], wait: 35e3,
  does: 'Companies of one kind in one city, with their website',
  care: 'A free map of the world that volunteers keep up to date. It lists many local companies, with the website that they entered. It never shows private people.',
  plan: 'Free. No account and no key. The server is shared by everybody, so keep the number of searches modest.',
  credit: 'Map data from OpenStreetMap contributors, under the Open Database Licence.', creditLink: 'https://www.openstreetmap.org/copyright',
  terms: { link: 'https://www.openstreetmap.org/copyright', uses: ['companies'], email: 'yes', days: 365 },
  cost: () => 1,
  lacks: ({ trade, city }) => (!TRADES[trade] ? 'Choose a kind of business.' : !exact(city || '') ? 'Write the name of a city.' : ''),
  async search({ kind, country, city, trade }, { signal }) {
    if (kind !== 'companies') throw refuse(`${N} finds companies, not people.`);
    const { data } = await call(N, AT, { form: { data: question({ country, city, trade }) }, headers: { 'user-agent': 'Mozilla/5.0 (compatible; SiteReader/1.0)' }, signal });
    // A search that ran out of time comes back as a success with a remark.
    if (/timed out|out of memory/i.test(data.remark || '')) throw refuse('The search was too large. Choose a smaller place.');
    const seen = new Set(), rows = [];
    for (const x of data.elements || []) {
      const t = x.tags || {}, web = site(pick(t, 'website')), key = `${t.name}|${web}`.toLowerCase(); if (!t.name || seen.has(key)) continue; seen.add(key);
      rows.push({ ref: `${x.type}/${x.id}`, name: t.name, type: `${tradeName(trade)}, ${t['addr:city'] || city}`, country, website: web, email: pick(t, 'email') });
    }
    return { rows, credits: 1 };
  },
};
