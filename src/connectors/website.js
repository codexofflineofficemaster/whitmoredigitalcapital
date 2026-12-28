/** A company's own website: finds the general address of the office there, such as info@. src/site-reader.js does the reading. */
import { readOffice } from '../site-reader.js';
let read = readOffice;
/** For tests. */
export const useReader = (f) => { read = f || readOffice; };
export default {
  key: 'website', name: 'Company websites', kind: 'register', open: true, unit: 'websites', can: ['office'], wait: 40e3,
  does: 'The general email address of a company, such as info@, from its own website',
  care: 'It opens the start page and the contact page of one company, and takes only a general address such as info@ or office@. It never takes the address of a person. It takes nothing when the website does not let programs read it, or says that it does not want advertising.',
  plan: 'Free. No account and no key.',
  terms: { link: 'https://www.rfc-editor.org/rfc/rfc9309', uses: ['companies'], email: 'yes', days: 180 },
  cost: () => 1,
  office: async ({ website }, { signal } = {}) => ({ ...(await read(website, { signal })), credits: 1 }),
};
