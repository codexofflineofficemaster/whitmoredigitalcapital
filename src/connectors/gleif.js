/** The register of legal entity identifiers (LEI), kept by GLEIF. https://api.gleif.org/docs: free facts about companies, which anyone may use (CC0). It has no website and no email address of a company. */
import { call, refuse } from './http.js';
const N = 'GLEIF company register', words = (s) => String(s || '').toLowerCase().replace(/(^|[\s-])\p{L}/gu, (m) => m.toUpperCase());
export default {
  key: 'gleif', name: N, kind: 'register', open: true, unit: 'searches', can: ['companies'], fields: ['company', 'city'], pages: true, wait: 25e3,
  does: 'The official name, number and place of a company. Good for checking whether it exists',
  care: 'About three million companies that trade in finance have a number here. Use it to check a company, or to find larger ones. It gives no website and no email address. We may not say that GLEIF recommends us.',
  plan: 'Free. No account and no key.',
  credit: 'Company facts from the LEI data of GLEIF.', creditLink: 'https://www.gleif.org/en/lei-data/access-and-use-lei-data',
  terms: { link: 'https://www.gleif.org/en/meta/lei-data-terms-of-use', uses: ['companies'], email: 'no', days: 365 },
  cost: () => 1,
  lacks: ({ company, city }) => (company || city ? '' : 'Write a part of the name, or a city.'),
  async search({ kind, country, company, city, page = 1 }, { signal }) {
    if (kind !== 'companies') throw refuse(`${N} knows companies, not people.`);
    const { data } = await call(N, 'https://api.gleif.org/api/v1/lei-records', { method: 'GET', signal, headers: { accept: 'application/vnd.api+json' }, query: { 'filter[entity.legalAddress.country]': country, 'filter[entity.legalName]': company, 'filter[fulltext]': city, 'page[size]': 50, 'page[number]': page } });
    const rows = (data.data || []).map((r) => ({ id: r.id, e: r.attributes?.entity || {} })).filter(({ e }) => e.legalName?.name && e.status !== 'INACTIVE' && e.category !== 'SOLE_PROPRIETOR').map(({ id, e }) => ({ ref: id, name: /[a-z]/.test(e.legalName.name) ? e.legalName.name : words(e.legalName.name), type: `Registered company${e.legalAddress?.city ? `, ${words(e.legalAddress.city)}` : ''}`, number: `LEI ${id}`, country: e.legalAddress?.country || country }));
    return { rows, credits: 1 };
  },
};
