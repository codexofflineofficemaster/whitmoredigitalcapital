/**
 * What the research of 27 December 2026 found for countries beyond those with a page on the website. Staff see it beside the ban switch and the licence form.
 * EXTRA_BANS start as banned, out of caution. A super admin can lift each one. CAREFUL countries are not banned, but restrict foreign companies.
 */
export const EXTRA_BANS = {
  GY: { note: 'The law bars exchanging, holding or selling virtual assets as a business without a licence, and no licence could be given before the end of 2025. Not confirmed: whether licences are possible now.', source: 'https://fiu.gov.gy/wp-content/uploads/2024/01/Risk-Assessment-Virtual-Assets-and-VASPs.pdf' },
  LB: { note: 'A cautious reading. No licence exists for a company like ours, but the bans that we found name banks and supervised institutions, not every company. Only a secondary guide was read.', source: 'https://regalert.today/guides/crypto/LB' },
  MO: { note: 'A cautious reading. The Monetary Authority says that a trading platform without its authorisation breaks the law. That statement is from 2018.', source: 'https://www.gov.mo/en/news/99731/' },
  MV: { note: 'A cautious reading. No licence was found, and the Monetary Authority is reported to have authorised nobody. That comes from a guide, not from the authority.', source: 'https://www.lightspark.com/knowledge/is-crypto-legal-in-maldives' },
  MD: { note: 'Virtual asset services have been prohibited since July 2023. A new law with licences starts on 17 March 2027, so look again then. The ban does not end by itself here.', source: 'https://logos-pres.md/en/news/the-law-on-the-crypto-asset-market-will-come-into-force-on-17-march-2027/' },
  MM: { note: 'The central bank repeated in November 2025 that all crypto transactions are banned.', source: 'https://www.tilleke.com/insights/myanmar-affirms-cryptocurrency-controls' },
  TT: { note: 'No authorisation could be given before 2027, and advertising without one is an offence. Look again after 1 January 2027.', source: 'https://www.ttsec.org.tt/virtual-assets-va-and-virtual-assets-service-provider-vasp-act-fact-sheet' },
  YE: { note: 'No usable source was found. A ban from January 2022 is reported but not confirmed, and sanctions apply to parts of the country.', source: '' },
};
export const CAREFUL = {
  UZ: { note: 'Only companies registered in Uzbekistan can hold a licence, and foreign companies that serve residents without permission face large fines.', source: 'https://uz.kursiv.media/en/2026-08-05/uzbekistan-targets-illegal-foreign-crypto-platforms-with-new-fines/' },
  TJ: { note: 'An official said in February 2026 that using foreign platforms is illegal.', source: 'https://asiaplus.news/en/2026/02/09/are-the-gse-and-mining-of-cryptocurrencies-legal-in-tajikistan/' },
  MC: { note: 'A company needs a registered business in Monaco, and may not approach residents from abroad with marketing they did not ask for.', source: 'https://crypto.news/monaco-moves-to-overhaul-crypto-rules-with-mica-aligned-framework/' },
  RS: { note: 'Only a licensed Serbian company may offer services. Lending to clients is allowed only so that they can trade, so our loans may not fit.', source: 'https://chambers.com/practice-guides/guides/fintech-2026/serbia/law-and-practice' },
};
export const marketNote = (c) => EXTRA_BANS[c] || CAREFUL[c] || null;
