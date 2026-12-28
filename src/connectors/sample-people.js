/** A practice supplier of contact details. It never goes online. The prices copy the pattern in the plan: 1 credit for a person, and 8 more when a mobile number is returned. */
import { PEOPLE, COMPANIES, firmOf, match } from './sample-data.js';
const row = (p) => { const c = firmOf(p); return { ref: p.ref, name: p.name, company: c.name, job: p.job, country: c.country, website: c.website, type: c.type, profile: p.profile }; };
export default {
  key: 'sample-people', name: 'Practice supplier', kind: 'supplier', practice: true, can: ['companies', 'people', 'fill', 'check'],
  terms: { uses: ['companies', 'people', 'fill', 'check'], channels: { email: 'consent', call: 'no', sms: 'no', whatsapp: 'no', linkedin: 'no' }, keep_days: 30, approval: 'Not needed. Every detail is invented.' },
  cost: (job, want = []) => (job === 'fill' ? 1 + (want.includes('phone') ? 8 : 0) : job === 'check' ? 1 : 0),
  async search({ kind, country, words }) {
    if (kind === 'companies') return { rows: COMPANIES.filter((c) => (!country || c.country === country) && match(words, c.name, c.type)), credits: 0 };
    return { rows: PEOPLE.map(row).filter((p) => (!country || p.country === country) && match(words, p.name, p.company, p.job, p.type)), credits: 0 };
  },
  async fill({ ref, name, want }) {
    const p = PEOPLE.find((x) => x.ref === ref || (!ref && x.name === name)); if (!p) return { fields: {}, credits: 0 };
    const phone = want.includes('phone') && p.phone; return { ref: p.ref, fields: { ...(want.includes('email') ? { email: p.email } : {}), ...(phone ? { phone } : {}) }, credits: 1 + (phone ? 8 : 0) };
  },
  check: async ({ email }) => ({ state: email.startsWith('old-') ? 'bad' : PEOPLE.some((p) => p.email === email) ? 'works' : 'unsure', credits: 1 }),
};
