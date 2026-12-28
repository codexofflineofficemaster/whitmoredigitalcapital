/** RocketReach. https://docs.rocketreach.co: a search is free, and a lookup gives the address. A lookup can take a moment, so its state is asked for until it is done. */
import { setting } from '../db.js';
import { plainName } from '../countries.js';
import { call, firm, site, poll } from './http.js';
const N = 'RocketReach', BASE = 'https://api.rocketreach.co/api/v2', ask = (path, o) => call(N, `${BASE}${path}`, { ...o, headers: { 'Api-Key': setting('lead_key_rocketreach') } }), list = (x) => (x ? [x] : undefined);
const land = (p) => p.country_code || p.country || '', row = (p) => ({ ref: String(p.id ?? ''), name: p.name, job: p.current_title, company: p.current_employer, country: land(p), website: site(p.current_employer_domain), profile: site(p.linkedin_url) });
export default {
  key: 'rocketreach', name: N, kind: 'supplier', setting: 'lead_key_rocketreach', can: ['people', 'fill'],
  keyAt: 'https://docs.rocketreach.co/reference/faq', keyHow: 'In RocketReach, open your account settings, API, and copy the key.',
  plan: 'RocketReach does not clearly say which plans include the API. Ask before you pay.',
  care: 'Its terms do not name crypto, loans or investments. They allow finding sales prospects, only about someone\'s work, and you must stop using what you looked up when the subscription ends.',
  terms: { link: 'https://rocketreach.co/terms', uses: ['people', 'fill'], email: 'yes' },
  cost: (job) => (job === 'fill' ? 1 : 0),
  test: ({ signal } = {}) => ask('/account', { method: 'GET', signal }).then(() => true),
  async search({ country, title, company, words, page = 1 }, { signal }) {
    const f = firm(company), { data } = await ask('/person/search', { body: { query: { location: list(country && plainName(country)), current_title: list(title), current_employer: list(f.domain || f.name), keyword: list(words) }, start: (page - 1) * 25 + 1, page_size: 25 }, signal });
    return { rows: (Array.isArray(data) ? data : data.profiles || data.people || []).map((p) => { const r = row(p); return { ...r, country: r.country || country }; }), credits: 0 };
  },
  async fill({ ref, name, company, pending }, { signal }) {
    const busy = (p) => ['waiting', 'searching', 'progress'].includes(p?.status), state = async (id) => { const { data } = await ask('/person/checkStatus', { method: 'GET', query: { ids: id }, signal }), p = Array.isArray(data) ? data[0] : data; return p && !busy(p) ? p : null; };
    let p = pending ? null : (await ask('/person/lookup', { method: 'GET', query: ref ? { id: ref } : { name, current_employer: company }, signal, missing: true })).data, id = pending || p?.id;
    if (!id) return { fields: {}, credits: 0 }; if (!p || busy(p)) p = await poll(() => state(id), signal);
    if (!p) return { pending: String(id), fields: {}, credits: pending ? 0 : 1 };
    const email = (p.emails || []).find((e) => e.type === 'professional' && e.smtp_valid !== 'invalid' && e.grade !== 'F')?.email || '';
    return { ref: String(id), fields: { ...row(p), email }, credits: email && !pending ? 1 : 0 };
  },
};
