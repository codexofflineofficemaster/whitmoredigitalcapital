/** A practice company register: facts about companies, never people. It never goes online. */
import { COMPANIES, match } from './sample-data.js';
export default {
  key: 'sample-register', name: 'Practice company register', kind: 'register', practice: true, can: ['companies'],
  terms: { uses: ['companies'], channels: { email: 'no', call: 'no', sms: 'no', whatsapp: 'no', linkedin: 'no' }, keep_days: 365, approval: '' },
  cost: () => 0,
  search: async ({ country, words }) => ({ rows: COMPANIES.filter((c) => (!country || c.country === country) && match(words, c.name, c.type)), credits: 0 }),
};
