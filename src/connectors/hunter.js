/** Hunter.io. https://hunter.io/api-documentation: finds companies for free, and people inside one company, with their addresses. */
import { setting } from '../db.js';
import { call, firm, site, refuse } from './http.js';
const N = 'Hunter.io', BASE = 'https://api.hunter.io/v2', ask = (path, o) => call(N, `${BASE}${path}`, { ...o, headers: { 'X-API-KEY': setting('lead_key_hunter') } }), used = (r, most) => { const n = r.headers.get('x-credits-used'); return n === null || Number.isNaN(Number(n)) ? most : Math.ceil(Number(n)); };
export default {
  key: 'hunter', name: N, kind: 'supplier', setting: 'lead_key_hunter', can: ['companies', 'people', 'fill', 'check'], one: true,
  keyAt: 'https://hunter.io/api-keys', keyHow: 'In Hunter.io, open API keys and copy the key.',
  plan: 'The free plan is reported to include the API, with 50 credits a month. Paid plans start at $49 a month.',
  care: 'Its terms do not name crypto, loans or investments. They forbid writing to private people, spam, and long automatic series that do not fit the reader. Finding people works inside one company at a time.',
  terms: { link: 'https://hunter.io/transparency/content-policy', uses: ['companies', 'people', 'fill', 'check'], email: 'yes' },
  cost: (job) => ({ companies: 0, people: 10 })[job] ?? 1,
  test: ({ signal } = {}) => ask('/account', { method: 'GET', signal }).then(() => true),
  async search({ kind, country, title, company, words, page = 1 }, { signal }) {
    const f = firm(company);
    if (kind === 'companies') {
      const about = [f.name || f.domain, words].filter(Boolean), { data } = await ask('/discover', { body: { ...(country ? { headquarters_location: { include: [{ country }] } } : {}), ...(about.length ? { keywords: { include: about } } : {}), ...(page > 1 ? { offset: (page - 1) * 100 } : {}) }, signal });
      return { rows: (data.data || []).map((c) => ({ ref: c.domain, name: c.organization || c.domain, country, website: site(c.domain) })), credits: 0 };
    }
    if (!company) throw refuse('Hunter.io looks inside one company at a time. Write the website or name of the company.');
    const r = await ask('/domain-search', { body: { ...(f.domain ? { domain: f.domain } : { company: f.name }), type: 'personal', limit: 10, offset: (page - 1) * 10, ...(country ? { location: { include: [{ country }] } } : {}) }, signal, missing: true }), d = r.data?.data, fits = (e) => !!title && String(e.position || '').toLowerCase().includes(title.toLowerCase());
    const list = (d?.emails || []).filter((e) => e.type === 'personal' && e.last_name).sort((a, b) => fits(b) - fits(a));
    return { rows: list.map((e) => ({ ref: e.value, name: [e.first_name, e.last_name].filter(Boolean).join(' '), job: e.position, company: d.organization || d.domain, country, website: site(d.domain), email: e.value, profile: site(e.linkedin) })), credits: used(r, Math.min(10, d?.emails?.length || 0)) };
  },
  async fill({ name, company, website }, { signal }) {
    const f = firm(website), r = await ask('/email-finder', { method: 'GET', query: { full_name: name, ...(f.domain ? { domain: f.domain } : { company }) }, signal, missing: true }), d = r.data?.data;
    return { fields: d?.email ? { email: d.email, job: d.position, profile: site(d.linkedin_url) } : {}, credits: d?.email ? used(r, 1) : 0 };
  },
  async check({ email }, { signal }) {
    const r = await ask('/email-verifier', { method: 'GET', query: { email }, signal, missing: true }), s = r.data?.data?.status;
    return { state: { valid: 'works', invalid: 'bad', disposable: 'bad' }[s] || 'unsure', credits: s ? used(r, 1) : 0 };
  },
};
