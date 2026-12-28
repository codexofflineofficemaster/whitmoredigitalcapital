/** Apollo.io. https://docs.apollo.io/reference: searching people is free and hides the surname; the name and email address come with "people/match". */
import { setting } from '../db.js';
import { plainName } from '../countries.js';
import { call, firm, site, refuse } from './http.js';
const N = 'Apollo', BASE = 'https://api.apollo.io/api/v1', PAGE = 25, ask = (path, query, signal) => call(N, `${BASE}${path}`, { headers: { 'x-api-key': setting('lead_key_apollo') }, query, signal });
export default {
  key: 'apollo', name: N, kind: 'supplier', setting: 'lead_key_apollo', can: ['companies', 'people', 'fill'], hidden: true,
  keyAt: 'https://developer.apollo.io/#/keys', keyHow: 'In Apollo, open Settings, Integrations, API Keys, and create a new key. Give it people search, people enrichment and organization search, or set it as master key.',
  plan: 'Every plan is reported to have some API access, but Apollo does not list what each plan opens. Ask before you pay.',
  care: 'Apollo names cryptocurrency as a business it may restrict or close. It also wants each person to agree before a marketing email, and says that its own data is not that agreement. Its policy does not name loans or investments.',
  terms: { link: 'https://www.apollo.io/acceptable-use-policy', uses: ['companies', 'people', 'fill'], email: 'consent' },
  cost: (job) => (job === 'people' ? 0 : 1),
  async test({ signal } = {}) { const { data } = await call(N, `${BASE}/auth/health`, { method: 'GET', headers: { 'x-api-key': setting('lead_key_apollo') }, signal }); if (!data.healthy || !data.is_logged_in) throw refuse('Apollo does not accept the key. Copy it again from Apollo.'); },
  async search({ kind, country, title, company, words, page = 1 }, { signal }) {
    const f = firm(company), land = country && plainName(country), more = [f.name, words].filter(Boolean).join(' ');
    if (kind === 'companies') {
      const { data } = await ask('/mixed_companies/search', { 'organization_locations[]': land, 'q_organization_domains_list[]': f.domain, q_organization_name: f.name, 'q_organization_keyword_tags[]': words, page, per_page: PAGE }, signal);
      return { rows: (data.organizations || []).map((o) => ({ ref: o.id, name: o.name, country, website: site(o.website_url || o.primary_domain) })), credits: 1 };
    }
    const { data } = await ask('/mixed_people/api_search', { 'person_titles[]': title, 'person_locations[]': land, 'q_organization_domains_list[]': f.domain, q_keywords: more, page, per_page: PAGE }, signal);
    return { rows: (data.people || []).map((p) => ({ ref: p.id, name: [p.first_name, p.last_name_obfuscated].filter(Boolean).join(' '), job: p.title, company: p.organization?.name, country })), credits: 0 };
  },
  async fill({ ref, name, company, website }, { signal }) {
    const { data } = await ask('/people/match', ref ? { id: ref } : { name, organization_name: company, domain: firm(website).domain }, signal), p = data.person;
    if (!p || p.match_confidence === 'none' || (!ref && p.match_confidence === 'low')) return { fields: {}, credits: 0 };
    const email = p.email && !/^email_not_unlocked/.test(p.email) && p.email_status !== 'unavailable' ? p.email : '';
    return { ref: p.id, fields: { name: p.name, job: p.title, email, country: p.country, company: p.organization?.name, website: site(p.organization?.website_url), type: p.organization?.industry, profile: p.linkedin_url }, credits: 1 };
  },
};
