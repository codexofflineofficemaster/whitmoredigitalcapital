/** Seamless.AI. https://docs.seamless.ai: a search gives numbers, and "research" on a number finds the address. Research runs on their side, so the answer is asked for until it is there. */
import { setting } from '../db.js';
import { plainName } from '../countries.js';
import { call, firm, site, poll, refuse } from './http.js';
const N = 'Seamless.AI', BASE = 'https://api.seamless.ai/api/client/v1', PAGE = 25, ask = (path, o) => call(N, `${BASE}${path}`, { ...o, headers: { Token: setting('lead_key_seamless') } }), list = (x) => (x ? [x] : undefined);
export default {
  key: 'seamless', name: N, kind: 'supplier', setting: 'lead_key_seamless', can: ['companies', 'people', 'fill'],
  keyAt: 'https://docs.seamless.ai/authenticate-and-make-your-first-request', keyHow: 'In Seamless.AI, open Settings, Public API, API Key.',
  plan: 'The account needs the Public API licence. Seamless.AI does not publish which plans hold it, so ask its sales team.',
  care: 'Its terms do not name crypto, loans or investments. They ask you to have any consent the law needs, forbid using the data to decide who gets credit, and want everything deleted when the contract ends.',
  terms: { link: 'https://www.seamless.ai/policies/public-api-terms-of-use', uses: ['companies', 'people', 'fill'], email: 'yes' },
  cost: () => 1,
  test: ({ signal } = {}) => ask('/search/locations', { method: 'GET', query: { q: 'Germany', limit: 1 }, signal }).then(() => true),
  async search({ kind, country, title, company, words, page = 1 }, { signal }) {
    const f = firm(company), land = list(country && plainName(country)), both = { companyName: list(f.name), companyDomain: list(f.domain), limit: PAGE, page };
    if (kind === 'companies') {
      const { data } = await ask('/search/companies', { body: { ...both, companyCountry: land, companyKeyword: list(words) }, signal });
      return { rows: (data.data || []).map((c) => ({ ref: c.searchResultId, name: c.companyName || c.name, country: c.country || country, website: site(c.domain), type: [c.industries || []].flat().join(', ') })), credits: 1 };
    }
    const { data } = await ask('/search/contacts', { body: { ...both, contactCountry: land, locationType: land && 'contact', jobTitle: list(title), contactKeyword: list(words) }, signal });
    return { rows: (data.data || []).map((p) => ({ ref: p.searchResultId, name: p.fullName || p.name, job: p.jobTitle || p.title, company: p.companyName || p.company, country: p.country || country, website: site(p.companyDomain || p.domain), type: (p.industries || []).join(', '), profile: site(p.liUrl) })), credits: 1 };
  },
  async fill({ ref, name, company, pending }, { signal }) {
    let id = pending;
    if (!id) { const { data } = await ask('/contacts/research', { body: ref ? { searchResultIds: [ref] } : { contacts: [{ contactName: name, companyName: company }] }, signal }); id = data.requestIds?.[0]; if (!id) throw new Error('Seamless.AI gave no number for the request.'); }
    const x = await poll(async () => { const { data } = await ask('/contacts/research/poll', { method: 'GET', query: { requestIds: id }, signal }), r = data.data?.[0]; return r && !['queued', 'researching', 'missing'].includes(r.status) ? r : null; }, signal), credits = pending ? 0 : 1;
    if (!x) return { pending: id, fields: {}, credits };
    if (/licen[cs]e or credits/i.test(x.status)) throw refuse('Seamless.AI says that no licence or credits are left.');
    const c = x.contact; if (!c) { if (x.status === 'error') throw new Error('Seamless.AI could not finish the research.'); return { fields: {}, credits }; }
    // Only the address at work. The private one is never taken.
    const email = [c.email, c.email1, c.email2, c.email3].find((e) => e && e !== c.personalEmail) || '';
    return { ref: x.searchResultId, fields: { name: c.fullName || c.name, email, country: c.contactLocation?.countryAlpha2 || c.country }, credits };
  },
};
