import { COPY } from './copy.js';
/** Starting content. Everything here except STATUS can be changed in admin. */

// Fixed on purpose. Changing this is a Phase 2 step that follows licence checks, not a setting.
export const STATUS = 'Whitmore Digital Capital is not open for investments, deposits or loans yet. You can create an account, read, and contact us.';

export const SETTINGS = {
  company_name: 'Whitmore Digital Capital', legal_name: '', postal_address: '', support_email: 'support@whitmoredigitalcapital.com',
  countries_off: '', management_fee: '1.5', loan_fee: '1', loan_warn: '130', loan_sale: '115', loan_hours: '48',
  shine: '2', market_on: '1', market_coins: 'BTC, ETH, SOL, XRP, ADA, LINK, LTC, USDC', news_on: '1',
  news_feeds: 'Cointelegraph | https://cointelegraph.com/rss\nDecrypt | https://decrypt.co/feed\nThe Block | https://www.theblock.co/rss.xml',
  news_block: 'sponsored, press release, price prediction, presale, casino, giveaway, airdrop, 100x, 1000x',
  smtp_host: '', smtp_port: '587', smtp_user: '', smtp_pass: '', smtp_from: '',
  imap_host: '', imap_port: '993', imap_user: '', imap_pass: '',
  anthropic_key: '', openai_key: '', deepseek_key: '',
  anthropic_model: 'claude-opus-5-6', openai_model: 'gpt-6.2-sol', deepseek_model: 'deepseek-v4-pro',
  anthropic_on: '0', openai_on: '0', deepseek_on: '0',
  job_support_provider: 'anthropic', job_support_mode: 'manual', job_sales_provider: 'anthropic', job_sales_mode: 'manual',
  job_marketing_provider: 'anthropic', job_marketing_mode: 'manual', job_research_provider: 'anthropic', rates_weekly: '0', ai_notes: '',
};
export const PROVIDERS = { anthropic: 'Anthropic', openai: 'OpenAI', deepseek: 'DeepSeek' };
export const JOBS = { support: 'Support chat, email and tickets', sales: 'Sales questions', marketing: 'Marketing articles' };
export const MODES = { auto: 'Auto', semi: 'Semi-auto', manual: 'Manual' };
export const PERMS = {
  tickets: 'Tickets and chat', customers: 'Customers', plans: 'Plans and loans', content: 'Pages and articles', email: 'Email designs and outbox',
  contacts: 'Marketing contacts', ai: 'AI settings', settings: 'Company, email server and countries', audit: 'Activity log',
};

export const PLANS = [
  { slug: 'flex', name: 'Whitmore Flex', term: 'No fixed term', notice: '7 days to withdraw', minimum: 100, about: 'For keeping access to your money while it is invested.' },
  { slug: 'core', name: 'Whitmore Core', term: '6 months', notice: 'At the end of the term', minimum: 1000, about: 'A shorter commitment across the main strategies.' },
  { slug: 'growth', name: 'Whitmore Growth', term: '12 months', notice: 'At the end of the term', minimum: 5000, about: 'For investors comfortable with a full year and larger swings.' },
  { slug: 'reserve', name: 'Whitmore Reserve', term: '24 months', notice: 'At the end of the term', minimum: 25000, about: 'The longest term, for larger and patient capital.' },
];
// Fixed terms. `exit` is the days of return given up for leaving early; 0 means all of it. `rate` stays private until opening.
export const FIXED = [
  { slug: 'fixed-1', name: 'Fixed 1 month', months: 1, minimum: 250, exit: 0, rate: '', about: 'A short first step.' },
  { slug: 'fixed-3', name: 'Fixed 3 months', months: 3, minimum: 250, exit: 30, rate: '', about: 'For money you will want back this season.' },
  { slug: 'fixed-6', name: 'Fixed 6 months', months: 6, minimum: 500, exit: 60, rate: '', about: 'Half a year at one rate.' },
  { slug: 'fixed-12', name: 'Fixed 12 months', months: 12, minimum: 500, exit: 90, rate: '', about: 'A full year at one rate.' },
  { slug: 'fixed-24', name: 'Fixed 24 months', months: 24, minimum: 1000, exit: 150, rate: '', about: 'The longest term, with the highest cost of leaving early.' },
];
export const LOANS = [
  { slug: 'bridge', name: 'Bridge', months: 3, min: 500, max: 10000, security: 150, about: 'Short-term cash without selling your crypto.' },
  { slug: 'standard', name: 'Standard', months: 6, min: 1000, max: 50000, security: 150, about: 'The everyday loan for individuals.' },
  { slug: 'extended', name: 'Extended', months: 12, min: 5000, max: 250000, security: 160, about: 'A year to repay, for larger plans.' },
  { slug: 'business', name: 'Business', months: 24, min: 25000, max: 1000000, security: 170, about: 'Working capital for companies that hold crypto.' },
];

export const BLOCKS = {
  ...COPY,
  home_title: { page: 'Home', label: 'Headline', text: 'Digital asset investing and lending, with the terms in plain sight.' },
  home_intro: { page: 'Home', label: 'Introduction', text: 'Investment plans, fixed terms and crypto-secured loans in one account. See the costs, the lock-ups and what you could lose before you decide anything.' },
  invest_intro: { page: 'Investing', label: 'Introduction', text: 'Each plan pools investors on the same terms. Everyone in a plan receives the same percentage for the period, worked out from what the plan actually earned or lost after costs.' },
  returns_intro: { page: 'How returns are earned', label: 'Introduction', text: 'Whitmore Digital Capital employs a research-driven digital asset investment strategy designed to generate long-term capital appreciation and income through diversified exposure to digital financial markets.' },
  returns_body: { page: 'How returns are earned', label: 'The four activities', text: '**Digital asset investments.** Strategic investments in established digital assets, with an emphasis on long-term value appreciation.\n\n**Institutional lending.** Carefully structured digital asset-backed financing and private credit arrangements that generate interest income.\n\n**Blockchain participation.** Selective participation in eligible blockchain staking and validation programmes.\n\n**Quantitative investment strategies.** Research-led trading, portfolio optimisation and market opportunity strategies.' },
  returns_note: { page: 'How returns are earned', label: 'Closing note', text: 'Investment performance is determined by the actual financial results of these activities, after applicable management fees, transaction costs, financing expenses and other fund expenses. Investment returns are variable and are not guaranteed. Digital asset markets are volatile, and investors may lose some or all of their invested capital.' },
  loans_intro: { page: 'Loans', label: 'Introduction', text: 'A crypto-secured loan lets you raise cash without selling. You pledge crypto after your loan is approved and signed, and it is returned when you repay.' },
  security_body: { page: 'Security', label: 'Main text', text: '## Your account\n\nPasswords are stored only as one-way hashes, so nobody here can read them. You can add two-step login with any authenticator app, and we recommend it.\n\n## Our team\n\nEvery admin must use two-step login, sees only what their role allows, and leaves a record of each change they make.\n\n## What we will never ask for\n\nWe never ask for your password, your two-step code or your wallet recovery phrase. We never ask a borrower to pay anything before a loan is approved and signed. If someone does this in our name, stop and tell us.\n\n## Report a problem\n\nIf you find a security weakness, write to us from the contact page and choose "Security". We will treat it as urgent.' },
  risk_body: { page: 'Risk', label: 'Main text', text: '## You can lose money\n\nThe value of digital assets can fall quickly and by a large amount. You may lose some or all of what you invest. Do not invest money you cannot afford to lose.\n\n## Returns change\n\nReturns are not guaranteed. A plan can have a losing period, and that loss is shared by everyone in it at the same percentage.\n\n## Your money may be locked\n\nPlans with a term pay out at the end of it, and leaving a fixed term early has a cost. In stressed markets, withdrawals may take longer or be paused.\n\n## A fixed rate can still lose you money\n\nA fixed rate depends on Whitmore being able to pay. If it is paid in a coin whose price falls, you can end with more coins that are worth less.\n\n## There is no deposit insurance\n\nCrypto assets and investments are not bank deposits. They are not insured by the FDIC or any government scheme.\n\n## Loans can lead to a sale of your crypto\n\nIf the price of pledged crypto falls far enough, some or all of it may be sold to repay the loan. A sale may also create a tax bill.\n\n## Rules differ by country\n\nLaws on digital assets vary and can change. Some services may not be available where you live. Consider independent financial, legal and tax advice.' },
  privacy_body: { page: 'Privacy', label: 'Main text', text: '## What we collect\n\nYour name, email address, country, home currency, company name if you register a company, and the messages you send us.\n\n## Why we collect it\n\nTo run your account, answer you, keep the service secure and meet legal duties.\n\n## AI assistance\n\nMessages you send us may be processed by an AI provider (Anthropic, OpenAI or DeepSeek) to draft or send a reply. Do not include passwords, recovery phrases or identity documents in messages.\n\n## Marketing\n\nEvery marketing email has an unsubscribe link, and we keep a record so you are not emailed again.\n\n## Your choices\n\nYou can ask for a copy of your data, a correction or deletion from the contact page.' },
  terms_body: { page: 'Terms', label: 'Main text', text: '## Using this website\n\nThis site gives general information about Whitmore Digital Capital and lets you create an account and contact us. It is not an offer to invest or lend, and it is not financial, legal or tax advice.\n\n## Not open yet\n\nInvestments, deposits, withdrawals and loans are not available. Separate terms will apply to each before it opens.\n\n## Your account\n\nGive accurate details, keep your password private and tell us if you think someone else has used your account. The service is not offered in every country.\n\n## Learning centre\n\nArticles are for education. They are not a recommendation to buy, sell or borrow.' },
  faq: { page: 'Help', label: 'Questions and answers (question on one line, answer below, blank line between)', text: 'Can I invest or borrow today?\nNot yet. You can create an account, read the learning centre and contact us. We will not take deposits until the service opens.\n\nHow is my return worked out?\nEach plan has one percentage per period, the same for everyone in it. It comes from what the plan actually earned or lost, less its costs. It can be negative.\n\nWhat is the fixed-term plan?\nYou commit crypto for 1 to 24 months at a rate published before you join. It is not a bank deposit and is not insured. The coin can fall in price, and payment depends on Whitmore being able to pay.\n\nCan I leave a fixed term early?\nYes, after the first 7 days, by giving up some of the return. The amount for each term is on the fixed-term page.\n\nWhat happens when a fixed term ends?\nWe write to you first. You then have 10 days to withdraw or choose a new term. It never renews by itself.\n\nIs my investment insured?\nNo. Crypto assets and investments are not bank deposits and are not covered by the FDIC or any government scheme.\n\nDo I pay anything before a loan is approved?\nNo. You pledge crypto only after a person has approved your loan and both sides have signed. It is returned when you repay.\n\nWhat happens if the price falls during my loan?\nWe warn you at a set level so you can add crypto or repay part of the loan. If the price keeps falling, some of your crypto may be sold. The loan health page shows the levels.\n\nWho can register?\nIndividuals and companies in the countries listed on the sign-up page, across Asia, the Americas and Europe.\n\nWill I be talking to a person or AI?\nBoth. AI may answer or draft replies, and it says so when it does. You can ask for a person at any time.' },
};

export const TEMPLATES = {
  verify: { subject: 'Confirm your email address', body: 'Hello {{name}},\n\nPlease confirm this email address for your Whitmore Digital Capital account.\n\n[Confirm my email]({{link}})\n\nThe link works for 24 hours. If you did not create an account, ignore this message.' },
  reset: { subject: 'Reset your password', body: 'Hello {{name}},\n\nUse this link to choose a new password.\n\n[Choose a new password]({{link}})\n\nThe link works for one hour. If you did not ask for this, ignore this message and your password stays the same.' },
  invite: { subject: 'Your admin access', body: 'Hello {{name}},\n\nYou have been added to the Whitmore Digital Capital admin area. Set your password and two-step login to begin.\n\n[Set up my access]({{link}})\n\nThe link works for 48 hours.' },
  received: { subject: '[{{ref}}] We have your message', body: 'Hello {{name}},\n\nThank you for writing. Your message is with our team, and your reference is **{{ref}}**.\n\nReply to this email to add anything else.' },
  reply: { subject: '[{{ref}}] {{subject}}', body: '{{message}}\n\n{{signature}}\n\nYour reference is {{ref}}. Reply to this email to continue.' },
};

const split = (s) => s.split(' ');
export const REGIONS = {
  Asia: split('AE AM AZ BD BH BN BT GE HK ID IL IN IQ JO JP KG KH KR KW KZ LA LB LK MM MN MO MV MY NP OM PH PK QA SA SG TH TJ TL TM TR TW UZ VN YE AF CN'),
  Americas: split('AG AR BB BO BR BS BZ CA CL CO CR DM DO EC GD GT GY HN HT JM KN KY LC MX NI PA PE PR PY SR SV TT US UY VC VE BM'),
  Europe: split('AD AL AT BA BE BG CH CY CZ DE DK EE ES FI FR GB GI GR HR HU IE IS IT LI LT LU LV MC MD ME MK MT NL NO PL PT RO RS SE SI SK SM UA'),
};
// Cuba, Iran, North Korea, Syria, Russia and Belarus are left out of the list entirely, as are African countries.
const names = new Intl.DisplayNames(['en'], { type: 'region' });
export const countryName = (c) => names.of(c);
export const CURRENCIES = split('USD EUR GBP CAD AUD CHF JPY CNY HKD SGD INR KRW TWD THB MYR IDR PHP VND PKR BDT LKR AED SAR QAR KWD ILS TRY BRL MXN ARS CLP COP PEN SEK NOK DKK PLN CZK HUF RON UAH KZT GEL');
