/** A practice supplier of contact details. It never goes online. An email address costs 1 credit. */
import { PEOPLE, COMPANIES, firmOf, match } from './sample-data.js';
const row = (p) => { const c = firmOf(p); return { ref: p.ref, name: p.name, company: c.name, job: p.job, country: c.country, website: c.website, type: c.type, profile: p.profile }; };
export default {
  key: 'sample-people', name: 'Practice supplier', kind: 'supplier', practice: true, can: ['companies', 'people', 'fill', 'check'],
  terms: { uses: ['companies', 'people', 'fill', 'check'], channels: { email: 'consent', linkedin: 'no' }, keep_days: 30, approval: 'Not needed. Every detail is invented.' },
  cost: (job) => (['fill', 'check'].includes(job) ? 1 : 0),
  async search({ kind, country, ...asked }) {
    const words = [asked.title, asked.company, asked.words].filter(Boolean).join(' ');
    if (kind === 'companies') return { rows: COMPANIES.filter((c) => (!country || c.country === country) && match(words, c.name, c.type)), credits: 0 };
    return { rows: PEOPLE.map(row).filter((p) => (!country || p.country === country) && match(words, p.name, p.company, p.job, p.type)), credits: 0 };
  },
  async fill({ ref, name, want }) {
    const p = PEOPLE.find((x) => x.ref === ref || (!ref && x.name === name)); if (!p) return { fields: {}, credits: 0 };
    return { ref: p.ref, fields: want.includes('email') ? { email: p.email } : {}, credits: 1 };
  },
  check: async ({ email }) => ({ state: email.startsWith('old-') ? 'bad' : PEOPLE.some((p) => p.email === email) ? 'works' : 'unsure', credits: 1 }),
};
