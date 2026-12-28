/** Lusha. https://docs.lusha.com: a search costs by the number of results, and an address is paid for when it is shown. */
import { setting } from '../db.js';
import { call, firm, site, refuse } from './http.js';
const N = 'Lusha', BASE = 'https://api.lusha.com/v3', ask = (path, o) => call(N, `${BASE}${path}`, { ...o, headers: { api_key: setting('lead_key_lusha') } }), charged = (d, most) => Number(d.billing?.creditsCharged ?? most);
const row = (p) => ({ ref: String(p.id ?? ''), name: p.fullName || [p.firstName, p.lastName].filter(Boolean).join(' '), job: p.jobTitle?.title, company: p.company?.name, country: p.location?.countryIso2 || p.location?.country, website: site(p.company?.domain), type: p.company?.industry, profile: site(p.socialLinks?.linkedin) });
export default {
  key: 'lusha', name: N, kind: 'supplier', setting: 'lead_key_lusha', can: ['people', 'fill'], onlyFound: true,
  keyAt: 'https://docs.lusha.com/introduction', keyHow: 'In Lusha, open the API page of your account and copy the key.',
  plan: 'Lusha says that every plan has API access, also the free one. Some functions need a higher plan.',
  care: 'Its terms do not name crypto, but forbid selling to private people, using the data to decide who gets credit or insurance, and spam. If someone asks to be deleted, you must also tell Lusha.',
  terms: { link: 'https://www.lusha.com/legal/terms_and_conditions', uses: ['people', 'fill'], email: 'yes' },
  cost: () => 2,
  test: ({ signal } = {}) => ask('/account/usage', { method: 'GET', signal }).then(() => true),
  async search({ country, title, company, words, page = 1 }, { signal }) {
    const f = firm(company), { data } = await ask('/contacts/prospecting', { body: { pagination: { page: page - 1, size: 25 }, filters: { contacts: { include: { ...(country ? { countries: [country] } : {}), ...(title ? { jobTitles: [title] } : {}), ...(words ? { searchText: words } : {}) } }, ...(company ? { companies: { include: f.domain ? { domains: [f.domain] } : { names: [f.name] } } } : {}) } }, signal });
    return { rows: (data.results || []).filter((p) => !p.error).map((p) => { const r = row(p); return { ...r, country: r.country || country }; }), credits: charged(data, 2) };
  },
  async fill({ ref }, { signal }) {
    if (!ref) throw refuse('Lusha gives an address only for people found with Lusha.');
    const { data } = await ask('/contacts/enrich', { body: { ids: [ref], reveal: ['emails'], waterfallEnabled: false }, signal }), p = data.results?.[0]; if (!p || p.error) return { fields: {}, credits: charged(data, 0) };
    return { ref, fields: { ...row(p), email: (p.emails || []).find((e) => e.type === 'work')?.email || '' }, credits: charged(data, 2) };
  },
};
