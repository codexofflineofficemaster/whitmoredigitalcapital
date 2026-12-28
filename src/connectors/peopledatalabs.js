/** People Data Labs. https://docs.peopledatalabs.com: every person in a search result costs one credit, and comes with the address at work if they have one. */
import { setting } from '../db.js';
import { plainName } from '../countries.js';
import { call, firm, site } from './http.js';
const N = 'People Data Labs', BASE = 'https://api.peopledatalabs.com/v5', PAGE = 10, ask = (path, o) => call(N, `${BASE}${path}`, { ...o, headers: { 'X-Api-Key': setting('lead_key_pdl') } });
const row = (p) => ({ ref: p.id, name: p.full_name, job: p.job_title, company: p.job_company_name, country: p.location_country, website: site(p.job_company_website), type: p.job_company_industry, email: typeof p.work_email === 'string' ? p.work_email : '', profile: site(p.linkedin_url) });
export default {
  key: 'pdl', name: N, kind: 'supplier', setting: 'lead_key_pdl', can: ['people', 'fill'],
  keyAt: 'https://docs.peopledatalabs.com/docs/authentication', keyHow: 'In the People Data Labs dashboard, open API keys and copy the key.',
  plan: 'The free plan is reported to give 100 records a month, but it hides the addresses. Paid plans are reported from $98 a month.',
  care: 'We could not read its full contract, so we do not know what it says about crypto, loans or investments. Ask before you pay. Every person in a result costs a credit, also if you do not save them.',
  terms: { link: 'https://privacy.peopledatalabs.com/policies?name=services-subscription-agreement', uses: ['people', 'fill'], email: 'consent' },
  cost: (job) => (job === 'fill' ? 1 : PAGE),
  async search({ country, title, company, words, page = 1 }, { signal }) {
    const f = firm(company), must = [country && { term: { location_country: plainName(country).toLowerCase() } }, title && { match: { job_title: title.toLowerCase() } }, f.domain ? { term: { job_company_website: f.domain } } : f.name && { match: { job_company_name: f.name.toLowerCase() } }, words && { match: { job_company_industry: words.toLowerCase() } }, { exists: { field: 'work_email' } }].filter(Boolean);
    const { data } = await ask('/person/search', { body: { query: { bool: { must } }, size: PAGE, from: (page - 1) * PAGE, titlecase: true }, signal, missing: true }), rows = (data?.data || []).map(row); return { rows, credits: rows.length };
  },
  async fill({ ref, name, company }, { signal }) {
    const { data } = await ask('/person/enrich', { method: 'GET', query: { ...(ref ? { pdl_id: ref } : { name, company }), titlecase: true }, signal, missing: true }); return data?.data ? { ref: data.data.id, fields: row(data.data), credits: 1 } : { fields: {}, credits: 0 };
  },
};
