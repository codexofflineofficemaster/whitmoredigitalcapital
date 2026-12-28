/**
 * Every step before the website can open, in one list. Shown under Steps to go live, on the overview, and on the start page for sales.
 * It keeps no copy of anything: a step looks at the record it is about, and links to the page where that record is made.
 *
 * To add a step, add an entry to STEPS.
 *   how: how it is known. 'check': the site looked at it itself. 'record': the team typed it in, so the site knows only that it is there, never that it is true.
 *        'word': only a person can say it. Someone signs for it here, with who did the work and where the proof is.
 *   must: the site cannot open without it. true, or a function for a step that only some services need.
 *   done(): for 'check' and 'record'. true or false, or { done, note } to say how far it is.
 *   print(): for 'word', the text or figures that were signed for. When they change, the step opens again.
 *   can: the permission that opens url. sign: who may sign ('super' if left out). sales: also needed before the first sales email.
 */
import { all, one, run, now, setting, audit, block, blockRaw, plans } from './db.js';
import { sha } from './security.js';
import { SITE_URL } from './env.js';
import { canSend, canRead, ownRoutes } from './mail.js';
import { letterProblem } from './sales-mail.js';
import { copyBlocks, rules } from './approvals.js';
import { modeFor } from './outreach-gate.js';
import { licences, licenceRuns, excluded, COUNTRIES } from './markets.js';
import { rulesFor } from './knowledge.js';
import { DRAFTS } from './country-drafts.js';
import { connected, ipnReady, twoPerson } from './money.js';
import { templates } from './documents.js';
import { items, pageLive, shown } from './proof.js';
import { UNFINISHED } from './opening.js';
import { BLOCKS } from './defaults.js';
import { gaps } from './identity.js';
import { languages, LANGUAGES } from './i18n/index.js';
import { offsiteOn, last as lastRun } from './offsite.js';
import { listsReady } from './sanctions.js';
import { humanOn } from './human.js';
import { hours } from './hours.js';
import { aiReady } from './chat.js';
import { ROLES as AI_ROLES, roleWaits } from './ai-roles.js';
import { services as leadServices, freeSources } from './lead-sources.js';
import { anyReal } from './ad-networks.js';
import { setGate, liveNow } from './go-live.js';

const wrong = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const today = () => now().slice(0, 10);
const share = (n, of, what) => ({ done: of > 0 && n >= of, note: `${n} of ${of} ${what}` });
/** A connected service whose last try worked. */
const worked = (key) => { const x = one('SELECT ok_at,error FROM health WHERE key=?', key); return !!x?.ok_at && !x.error; };
/** People on the team who finished signing in and may do this. */
const staff = (perm) => all('SELECT role,perms,totp FROM admins WHERE disabled=0').filter((a) => (a.totp || setting('admin_2fa') === '0') && ((a.role === 'super' && perm !== 'kyc_review') || JSON.parse(a.perms).includes(perm))).length;
const running = (service) => licences().some((l) => licenceRuns(l) && l.services.includes(service));
const CUSTOMER = ['deposits', 'investments', 'loans'];
/** Whether a service is still planned. Before the first licence nobody knows, so everything counts. */
const wants = (...list) => list.some(running) || !CUSTOMER.some(running);
const LEGAL_TEXTS = ['terms_body', 'privacy_body', 'cookies_body', 'risk_body', 'complaints_body', ...['disclosures', 'aml_policy', 'acceptable_use', 'electronic_documents', 'legal'].flatMap((k) => ['heading', 'intro', 'text'].map((x) => `page_${k}_${x}`))];
const FIGURES = ['min_months', 'management_fee', 'loan_fee', 'loan_warn', 'loan_sale', 'loan_hours', 'crypto_fee', 'crypto_fee_usd', 'bank_fee', 'bank_fee_usd', 'convert_fee', 'network_costs', 'provider_cost'];
const everyPlan = () => ['invest', 'fixed', 'loan'].flatMap((k) => plans(k));
const gap = (title) => () => !!gaps().find(([, t]) => t === title)?.[0];

export const WHO = { owner: 'The owner', lawyer: 'Your lawyer', team: 'Someone on your team', outside: 'An outside company' };
/** Who does it, with the lawyer's name when it was entered. */
export const whoName = (who) => (who === 'lawyer' && setting('launch_lawyer')) || WHO[who];
export const STAGES = {
  company: ['The company', 'Who you are. These facts appear on the website and in every agreement.'],
  law: ['Licences and the lawyer', 'What the law asks for. Your lawyer does most of this part.'],
  money: ['Products and money', 'What you offer, what it costs, and how money comes in and goes out.'],
  people: ['The team', 'The people who check, approve and answer.'],
  safety: ['Safety and connections', 'Email, backups and protection. Most of these take a few minutes each.'],
  website: ['The website', 'A last look, and being found.'],
  sales: ['Sales and marketing', 'Needed before the first sales email leaves. The website can open without this part.'],
  after: ['Right after opening', 'These can only be done once deposits are open.'],
};

/** Texts on the website that still read as unfinished, by name. */
export const unfinished = () => [
  ...Object.entries(BLOCKS).filter(([k]) => UNFINISHED.test(block(k))).map(([, b]) => `${b.page}, ${b.label}`),
  ...templates().filter((d) => d.active && UNFINISHED.test(d.body)).map((d) => `Documents, ${d.title}`),
  ...everyPlan().filter((p) => UNFINISHED.test(`${p.name} ${p.about} ${p.notice || ''}`)).map((p) => p.name),
];

export const STEPS = [
  // ---- The company
  { key: 'legal-name', stage: 'company', title: 'Enter the registered name of the company', why: 'The terms and every agreement name it.', who: 'owner', must: true, how: 'record', url: '/admin/settings', can: 'settings', do: ['Open Settings and find Company.', 'Write the name exactly as it is in the company register.', 'Press Save.'], done: () => !!setting('legal_name') },
  { key: 'company-details', stage: 'company', title: 'Publish the company details', why: 'People look for the registration number and the link to the public register before they trust you with money.', who: 'owner', must: true, how: 'record', url: '/admin/proof', can: 'proof', do: ['Open Compliance and proof pages, and choose Company details.', 'Fill in the number, the country, the address and the link to the register.', 'Press Publish.'], done: () => items('company').length > 0 && pageLive('/compliance') },
  { key: 'postal', stage: 'company', title: 'Enter the postal address', why: 'The law asks for it at the end of marketing emails. The website never shows it.', who: 'owner', must: true, how: 'record', sales: true, url: '/admin/settings', can: 'settings', do: ['Open Settings and find Company.', 'Write the postal address. A PO box is allowed in the United States.', 'Press Save.'], done: () => !!setting('postal_address') },
  { key: 'leaders', stage: 'company', title: 'Show who runs the company', why: 'A page with real names and photos answers the first question most people have.', who: 'owner', how: 'record', url: '/admin/proof', can: 'proof', do: ['Choose Leaders, and add a name, a role, a short biography and a photo.', 'Press Publish.'], done: () => items('leader').length > 0 && pageLive('/leadership') },
  { key: 'firms', stage: 'company', title: 'Name the custodian and the auditor', why: 'The website can say who holds the coins and who checks the accounts.', who: 'owner', how: 'record', url: '/admin/proof', can: 'proof', do: ['Choose Custodian, auditor and other firms.', 'Add each firm that has a signed contract with you, and press Publish.'], done: () => { const have = items('partner').map((x) => x.data.role); return share(['Custodian', 'Auditor'].filter((r) => have.includes(r)).length, 2, 'named'); } },

  // ---- Licences and the lawyer
  { key: 'licences', stage: 'law', title: 'Enter the licences', why: 'A service opens in a country only when its licence is here.', who: 'lawyer', must: true, how: 'record', url: '/admin/licences', can: 'rules', do: ['For each country, have ready: the regulator, the licence number, the services it covers, the dates, and the link to the entry in the public register.', 'Add them one by one, or fill in the spreadsheet on that page and upload it.', 'Countries without a licence stay closed. You can add them later.'], done: () => { const n = new Set(licences().filter((l) => licenceRuns(l) && l.services.some((s) => CUSTOMER.includes(s))).map((l) => l.country)).size; return { done: n > 0, note: n ? `${n} ${n === 1 ? 'country has' : 'countries have'} a licence for customers` : '' }; } },
  { key: 'licences-real', stage: 'law', title: 'Compare every licence with the public register', why: 'The site cannot tell whether a licence is real. A person has to look it up.', who: 'lawyer', must: true, how: 'word', sign: 'rules', url: '/admin/licences', can: 'rules', do: ['Open the link to the register beside each licence.', 'Check the name of the company, the number, the services and the dates.', 'Correct what is different, then sign below. When a licence changes, this step opens again.'], ready: () => (licences().some((l) => licenceRuns(l)) ? '' : 'Enter the licences first.'), print: () => licences().filter((l) => l.state === 'active').map((l) => [l.id, l.country, l.number]).sort((a, b) => a[0] - b[0]) },
  { key: 'licences-shown', stage: 'law', title: 'Show the licences on the website', why: 'Until then, the website tells every visitor that no licence has been published.', who: 'owner', how: 'record', url: '/admin/proof', can: 'proof', do: ['Open Compliance and proof pages, and choose Licences and registrations.', 'Choose the licence, and write what it allows and what it does not.', 'Press Publish. The home page, the help page and the country pages change by themselves.'], ready: () => (licences().some((l) => licenceRuns(l)) ? '' : 'Enter the licences first.'), done: () => pageLive('/compliance') && shown('licence').length > 0 },
  { key: 'closed-countries', stage: 'law', title: 'Check where people may open an account', why: 'Some countries ban these services, and nobody there should be able to join.', who: 'lawyer', must: true, how: 'word', sign: 'rules', url: '/admin/countries', can: 'rules', do: ['Read the list of countries that are banned or closed for new accounts.', 'Add or lift a ban under Banned countries, if the law says something else.', 'Sign below. When the list changes, this step opens again.'], print: () => [COUNTRIES.filter(excluded).sort(), setting('countries_off').split(',').filter(Boolean).sort()] },
  { key: 'legal-pages', stage: 'law', title: 'Have the legal pages read by a lawyer', why: 'The terms, the privacy notice and the other legal pages are drafts until a lawyer has read them.', who: 'lawyer', must: true, how: 'word', sign: 'rules', url: '/admin/pages', can: 'content', do: ['Give the lawyer these pages: terms, privacy, cookies, risk, disclosures, complaints, money laundering policy, acceptable use, electronic documents and legal information.', 'Ask also whether you have to register with a data protection authority.', 'Put the corrections in under Pages, and set the date of the legal pages under Settings.', 'Sign below. When the words change, this step opens again.'], print: () => LEGAL_TEXTS.map(blockRaw) },
  { key: 'agreements', stage: 'law', title: 'Have the customer agreements read by a lawyer', why: 'Customers sign these. Each new version has to be read again.', who: 'lawyer', must: true, how: 'record', url: '/admin/documents/templates', can: 'documents', do: ['Open each document and give its wording to the lawyer.', 'Ask for three things that are not in them: which law and courts apply, who legally owns pledged crypto during a loan, and whether it may be lent to others.', 'Change what the lawyer asks for.', 'Write the name of the lawyer under Legal check.'], done: () => { const l = templates().filter((t) => t.active); return share(l.filter((t) => t.lawyer).length, l.length, 'read'); } },
  { key: 'aml-officer', stage: 'law', title: 'Appoint the person responsible for money laundering rules', why: 'Someone has to decide about suspicious payments and report them.', who: 'lawyer', must: true, how: 'word', sign: 'rules', url: '/admin/compliance', can: 'kyc_review', do: ['Ask the lawyer what each licence says about this role.', 'Appoint the person in writing.', 'Sign below, with where the letter is kept.'] },
  { key: 'country-pages', stage: 'law', title: 'Review the country pages that are still drafts', why: 'A country has a page on the website only once somebody has checked its rules.', who: 'lawyer', how: 'record', url: '/admin/countries', can: 'content', do: ['Open a country that is marked Draft, and read its sources.', 'Correct the text and press Save. That puts it on the website.'], done: () => { const l = COUNTRIES.filter((c) => DRAFTS[c]); return share(l.filter((c) => rulesFor(c)).length, l.length, 'reviewed'); } },

  // ---- Products and money
  { key: 'returns', stage: 'money', title: 'Enter the return of every fixed term', why: 'A fixed term cannot be offered without a rate. The other plans have no rate on purpose: their return is the result that you publish after each month.', who: 'owner', must: () => wants('investments'), how: 'record', url: '/admin/plans', can: 'plans', do: ['Open Plans and loans, and find Fixed terms.', 'Fill in the rate in % a year, or set the term to not shown.', 'Press Save.'], done: () => { const l = plans('fixed'); return l.length ? share(l.filter((p) => Number(p.rate) > 0).length, l.length, 'have a rate') : { done: plans('invest').length > 0, note: 'No fixed term is shown' }; } },
  { key: 'loan-rates', stage: 'money', title: 'Enter the interest of every loan', why: 'A loan cannot be offered without one.', who: 'owner', must: () => wants('loans'), how: 'record', url: '/admin/plans', can: 'plans', do: ['Open Plans and loans, and find Loans.', 'Fill in the interest in % a year, or set the loan to not shown.', 'Press Save.'], done: () => { const l = plans('loan'); return share(l.filter((p) => Number(p.rate) > 0).length, l.length, 'have a rate'); } },
  { key: 'figures', stage: 'money', title: 'Check every fee, rate and limit', why: 'Customers sign for these figures. The network costs were looked up in December 2026 and change often.', who: 'owner', must: true, how: 'word', url: '/admin/plans', can: 'plans', do: ['Read the smallest amounts, the terms and the fees under Plans and loans.', 'Read the withdrawal fees and network costs under Deposits and withdrawals.', 'Sign below. When a figure changes, this step opens again.'], print: () => [FIGURES.map(setting), everyPlan().map((p) => [p.slug, p.name, p.data])] },
  { key: 'payments', stage: 'money', title: 'Connect NOWPayments', why: 'Deposits come in through it.', who: 'owner', must: () => wants('deposits'), how: 'check', url: '/admin/money', can: 'money', do: ['In NOWPayments, add your payout wallet, and make an API key and an IPN secret.', 'Paste both under Deposits and withdrawals, NOWPayments connection, and press Check and save.'], done: () => ({ done: connected() && ipnReady(), note: connected() && !ipnReady() ? 'The IPN secret is missing' : '' }) },
  { key: 'payments-yes', stage: 'money', title: 'Ask NOWPayments to accept your business in writing', why: 'A payment company can freeze an account when it learns about investments or loans later.', who: 'owner', how: 'word', url: '/admin/money', can: 'money', do: ['Write to NOWPayments what you offer, and in which countries.', 'Keep the answer, and sign below.'] },
  { key: 'wallet', stage: 'money', title: 'Get the company wallet and bank account ready', why: 'Withdrawals are paid by a person, from outside this website.', who: 'owner', must: () => wants('deposits', 'loans'), how: 'word', url: '/admin/money', can: 'money', do: ['Decide who can pay from the wallet and from the bank account, and who takes over when that person is away.', 'Keep the recovery phrase offline. Never type it into this website.', 'Sign below, with the names of the people who can pay.'] },

  // ---- The team
  { key: 'two-money', stage: 'people', title: 'Have two people who can handle money', why: 'One person approves a withdrawal or a loan, and another one completes it.', who: 'owner', must: () => wants('deposits', 'loans'), how: 'check', url: '/admin/team', can: 'super', do: ['Open Team and invite someone with the role Finance staff.', 'They open the link in their email, choose a password and set up two-step login. The step is done after that.'], done: () => { const n = staff('money'), loans = wants('loans'), one_ = !twoPerson() && !loans; return { done: one_ || Math.min(n, loans ? staff('loans') : n) > 1, note: one_ ? 'You chose that one person can do both' : `${n} now` }; } },
  { key: 'identity-staff', stage: 'people', title: 'Choose who checks identities', why: 'A customer cannot deposit before a person has approved their documents.', who: 'owner', must: true, how: 'check', url: '/admin/me', can: null, do: ['To do it yourself, open My account and press "Let me do identity checks".', 'For someone else, tick that box under Team, with the role Admin.'], done: () => staff('kyc_review') > 0 },
  { key: 'second-checker', stage: 'people', title: 'Invite a second person to check', why: 'Words and legal approvals need two people: one writes, another approves. The second person needs the role Compliance staff or Super admin.', who: 'owner', how: 'check', sales: true, url: '/admin/team', can: 'super', do: ['Open Team and invite someone with the role Compliance staff.', 'The step is done when they have signed in.'], done: () => staff('rules') > 1 },
  { key: 'support-hours', stage: 'people', title: 'Set the support hours', why: 'Visitors see when a person answers.', who: 'team', must: true, how: 'record', url: '/admin/hours', can: 'settings', do: ['Choose the time zone, the days and the public holidays.', 'Press Save.'], done: () => !!hours() },

  // ---- Safety and connections
  { key: 'email', stage: 'safety', title: 'Connect the company email', why: 'So that emails come from your own address. Without it, nobody can confirm a new account.', who: 'owner', must: true, how: 'check', sales: true, url: '/admin/settings', can: 'settings', do: ['Open Settings. Connect Microsoft 365, or fill in the email server.', 'Send a test to yourself, and see that it arrives.'], done: () => ({ done: canSend() && worked('mail'), note: canSend() && !worked('mail') ? 'Set up, but no email has left yet' : '' }), salesDone: () => ownRoutes().length > 0 },
  { key: 'replies', stage: 'safety', title: 'Let answers come back into the inbox', why: 'When a customer answers an email, your team sees it here.', who: 'owner', must: true, how: 'check', url: '/admin/settings', can: 'settings', do: ['Microsoft 365 does this by itself. With another email server, fill in the receiving server under Settings.', 'Answer one of the emails that the website sent you, and wait two minutes.'], done: () => ({ done: canRead() && worked('inbox'), note: canRead() && !worked('inbox') ? 'Set up, but nothing has been read yet' : '' }) },
  { key: 'alerts', stage: 'safety', title: 'Choose where alerts are sent', why: 'Fraud alerts, late complaints and failed backups go to this address.', who: 'owner', must: true, how: 'record', url: '/admin/settings', can: 'settings', do: ['Fill in "Email your team about new tickets at" under Settings.', 'Press Save.'], done: () => !!setting('alert_email') },
  { key: 'robots', stage: 'safety', title: 'Keep robots out of the forms', why: 'Otherwise robots fill your list of customers with invented people.', who: 'owner', must: true, how: 'check', url: '/admin/settings#robots', can: 'settings', do: ['In Cloudflare, make a free Turnstile widget for your website.', 'Paste both keys under Settings, "Keep robots out of forms", and press Save and turn on.'], done: () => humanOn() },
  { key: 'backups', stage: 'safety', title: 'Keep backups outside the server', why: 'If the server is lost, the customers and their balances are lost with it.', who: 'owner', must: true, how: 'check', url: '/admin/backups', can: 'super', do: ['Open Backups, and connect storage from a company other than your hosting company.', 'Save the recovery code in a password manager, and type it back.', 'Wait for the first copy and the first restore test.'], done: () => ({ done: offsiteOn() && !!lastRun('copy') && !!lastRun('test'), note: !offsiteOn() ? '' : !lastRun('copy') ? 'Waiting for the first copy' : !lastRun('test') ? 'Waiting for the first restore test' : '' }) },
  { key: 'server-secrets', stage: 'safety', title: 'Keep a copy of the server secrets', why: 'Without them, a restored backup cannot open identity documents or saved keys.', who: 'owner', must: true, how: 'word', url: '/admin/backups', can: 'super', do: ['On the server, open the file /etc/whitmore/env.', 'Copy it into a password manager. Never send it by email or chat.', 'Sign below, with the name of the password manager only.'] },
  { key: 'sanctions', stage: 'safety', title: 'Load the four sanctions lists', why: 'While a list is missing, nobody can be approved.', who: 'team', must: true, how: 'check', url: '/admin/compliance', can: 'kyc_review', do: ['The site reads the lists every day by itself.', 'If one is missing, press the button to read them again. If that fails, the server cannot reach that address.'], done: () => listsReady() },
  { key: 'two-step', stage: 'safety', title: 'Keep two-step login on for the team', why: 'A stolen password alone must not open the admin area.', who: 'owner', must: true, how: 'check', url: '/admin/me', can: null, do: ['It is on, unless someone turned it off on the server while setting up.', 'To turn it on again, use the command in the setup guide.'], done: () => setting('admin_2fa') !== '0' },
  { key: 'secure-address', stage: 'safety', title: 'Run the website on its own secure address', why: 'Payment messages and logins need https.', who: 'owner', must: true, how: 'check', url: '/admin/health', can: 'settings', do: ['The installer does this. If the step is open, the address in the server settings is not right.'], done: () => SITE_URL.startsWith('https://') },
  { key: 'security-test', stage: 'safety', title: 'Have the website tested by an outside security company', why: 'You hold money and passports. The people who built it cannot be the only ones who tested it.', who: 'outside', must: true, how: 'word', url: '/admin/health', can: 'settings', do: ['Ask a security company for a penetration test, on a separate copy with invented data.', 'Ask it to cover: logins, admin roles, deposits and withdrawals, identity documents, uploads and the server.', 'Have the serious findings repaired, then sign below with the name of the company and of the report.'] },
  { key: 'chat-ai', stage: 'safety', title: 'Connect AI', why: 'It answers the live chat day and night, and hands over to a person when needed.', who: 'owner', how: 'check', url: '/admin/ai', can: 'ai', do: ['Make a key at Anthropic, OpenAI or DeepSeek.', 'Paste it under AI, switch the provider on, and try the chat on the website.'], done: () => aiReady() },
  { key: 'monitor', stage: 'safety', title: 'Get a message when the website is down', why: 'The website cannot tell you that its own server has stopped.', who: 'team', how: 'word', url: '/admin/status', can: 'settings', do: ['Choose any uptime service, and give it this address of your website: /healthz', 'Have it write to your phone, and sign below.'] },

  // ---- The website
  { key: 'finished-words', stage: 'website', title: 'Finish every text on the website', why: 'No visitor should read that something is coming soon. The site looks for such words in the pages and agreements that your team changed.', who: 'team', must: true, how: 'check', url: '/admin/pages', can: 'content', do: ['Open Pages, and find the texts named here. For an agreement, open Documents.', 'Write what is true today, and leave out what is not there.', 'Press Save.'], done: () => { const l = unfinished(); return { done: !l.length, note: l.length ? `${l.slice(0, 3).join('; ')}${l.length > 3 ? `, and ${l.length - 3} more` : ''}` : '' }; } },
  { key: 'walk', stage: 'website', title: 'Walk through the website as a customer', why: 'The last look before other people see it.', who: 'team', must: true, how: 'word', url: '/admin/pages', can: 'content', do: ['On a phone, open an account with a private email address, confirm it and sign the documents.', 'Send your identity documents, and let a colleague check them.', 'Read every page in the menu, use the chat, and send a message through Contact.', 'Correct what is wrong under Pages, then sign below.'] },
  { key: 'google', stage: 'website', title: 'Connect Google Search Console', why: 'Shows which pages Google has listed.', who: 'owner', how: 'record', url: '/admin/settings#search', can: 'settings', do: ['Add your website at Google Search Console, and choose the HTML tag.', 'Paste the tag under Settings, press Save, then press Verify at Google.'], done: gap('Google Search Console') },
  { key: 'bing', stage: 'website', title: 'Connect Bing Webmaster Tools', why: 'Bing also feeds some AI tools.', who: 'owner', how: 'record', url: '/admin/settings#search', can: 'settings', do: ['Add your website at Bing Webmaster Tools, and paste its tag under Settings.'], done: gap('Bing Webmaster Tools') },
  { key: 'profile', stage: 'website', title: 'Make a company page elsewhere, such as LinkedIn', why: 'Another website that says the same as this one.', who: 'owner', how: 'record', url: '/admin/search', can: 'content', do: ['Make the page with the same name, logo and description.', 'Add its address under Search and AI, and mark it as live.'], done: () => gaps().find(([, t]) => t.startsWith('At least one company profile'))[0] },
  { key: 'author', stage: 'website', title: 'Name an author or reviewer', why: 'Pages about money are trusted more with a qualified person behind them.', who: 'team', how: 'record', url: '/admin/authors', can: 'content', do: ['Add a real person with their qualifications.', 'Choose them on the articles that they read.'], done: gap('A named author or reviewer') },
  { key: 'languages', stage: 'website', title: 'Have each translation read by a person', why: 'The translations were made by AI, and every page says so until someone has read them.', who: 'team', how: 'record', url: '/admin/languages', can: 'content', do: ['Ask someone who grew up with the language to read the main pages.', 'Open the language, and tick that a person has read it. Or take the language off the website.'], done: () => { const on = languages().filter((l) => LANGUAGES[l]), read = setting('languages_checked').split(','); return on.length ? share(on.filter((l) => read.includes(l)).length, on.length, 'read') : { done: true, note: 'Only English is on the website' }; } },

  // ---- Sales and marketing
  { key: 'ready-email', stage: 'sales', title: 'Have one email approved', why: 'Take a ready-made one, and let the second person approve it.', who: 'team', how: 'check', sales: true, url: '/admin/inbox/campaigns/ready', can: 'sales_manage', do: ['Choose the product, and add a ready-made plan.', 'The second person reads the words under Approved words, and presses Approve.'], done: () => copyBlocks().some((c) => c.state === 'approved' && !letterProblem(c.text)) },
  { key: 'outreach-licence', stage: 'sales', title: 'Enter the licences for writing to people', why: 'Choose "Outreach" on the licence of each country where you want to write to people.', who: 'lawyer', how: 'record', sales: true, url: '/admin/licences', can: 'rules', do: ['Open the licence, tick Outreach if it allows that, and press Save.'], done: () => running('outreach') },
  { key: 'outreach-rule', stage: 'sales', title: 'Write down what the lawyer allows', why: 'For which product, to whom, and in which countries.', who: 'lawyer', how: 'record', sales: true, url: '/admin/approvals', can: 'rules', do: ['One person records what the lawyer said.', 'A second person confirms it.'], done: () => rules().some((r) => r.effect === 'allow' && r.state === 'confirmed' && (!r.valid_to || r.valid_to >= today())) },
  { key: 'free-sources', stage: 'sales', title: 'Set up the free lead sources', why: 'Your team can then find companies and the email address of their office. No account and no key are needed.', who: 'team', how: 'check', url: '/admin/leads/services', can: 'rules', do: ['Read the rules of each source, tick the box, and press Set up.', 'A second person confirms them on the same page.'], done: () => { const l = freeSources(), n = l.filter((s) => s.agreed && s.limits?.credits > 0).length; return { done: n >= 3, note: `${n} of ${l.length} set up` }; } },
  { key: 'ai-cover', stage: 'sales', title: 'Let AI work by itself when people are away', why: 'AI then looks after the deals of whoever is away. A person still approves every sales email.', who: 'owner', how: 'check', url: '/admin/outreach', can: 'super', do: ['Switch on the AI sales team first.', 'Open Stop sending, and choose "AI-run" for the whole company.', 'Staff note when they are away under AI and the team.'], done: () => modeFor({ channel: 'email' }) === 'ai' },
  { key: 'lead-service', stage: 'sales', title: 'Connect Apollo or another paid lead service', why: 'It finds named people at companies. The free sources find companies only, so this one is a choice.', who: 'owner', how: 'check', url: '/admin/leads/services', can: 'sales_manage', do: ['Paste the key of the service.', 'Send the service the ready question, record its yes, and let a second person confirm it.', 'Set how much it may use in a month.'], done: () => leadServices().some((s) => s.key && s.agreed && s.limits?.credits > 0) },
  { key: 'sales-ai', stage: 'sales', title: 'Switch on the AI sales team', why: 'It suggests the next step, sorts messages and writes drafts.', who: 'owner', how: 'check', url: '/admin/today/roles', can: 'super', do: ['Enter what your AI provider charges, and a monthly limit for each role.', 'Run the test conversations, then switch the role on.'], done: () => { const l = Object.keys(AI_ROLES).filter((r) => AI_ROLES[r].ai), n = l.filter((r) => !roleWaits(r)).length; return { done: n > 0, note: `${n} of ${l.length} on` }; } },
  { key: 'adverts', stage: 'sales', title: 'Connect a real advert or social network', why: 'Until then, adverts and posts are practice only, and nobody outside sees them.', who: 'outside', how: 'check', url: '/admin/adverts', can: 'ads', do: ['Open a business account at the network, and ask for its written permission for crypto.', 'A developer then connects it.'], done: () => anyReal() },

  // ---- Right after opening
  { key: 'first-deposit', stage: 'after', title: 'Make one small real deposit', why: 'It shows that money arrives, to the exact amount.', who: 'owner', how: 'check', url: '/admin/money', can: 'money', do: ['Log in as a customer, open Wallet, Deposit, and send the exact amount shown.', 'See that the same amount appears in the wallet.'], done: () => !!one("SELECT 1 FROM money_deposits WHERE credit='credited' LIMIT 1") },
  { key: 'first-withdrawal', stage: 'after', title: 'Make one small real withdrawal', why: 'It shows that money also leaves, and that both people know what to do.', who: 'owner', how: 'check', url: '/admin/money', can: 'money', do: ['Ask for a withdrawal as the customer.', 'One person approves it, and the other pays it and marks it completed.'], done: () => !!one("SELECT 1 FROM money_payouts WHERE status='sent' LIMIT 1") },
];

const printOf = (s) => sha(JSON.stringify(s.print ? s.print() : ''));
const find = (key) => STEPS.find((s) => s.key === key) || wrong('That step does not exist.', 404);
const lastSign = (key) => one('SELECT * FROM launch_signs WHERE step=? ORDER BY id DESC LIMIT 1', key);
export const history = (key) => all('SELECT * FROM launch_signs WHERE step=? ORDER BY id DESC LIMIT 20', key);
/** The step as it is now. sign: the signature that counts. again: it was signed, but what was signed for has changed since. */
export function look(s) {
  const must = typeof s.must === 'function' ? s.must() : !!s.must;
  if (s.how === 'word') { const l = lastSign(s.key), signed = l && !l.undone, same = signed && l.print === printOf(s), wait = s.ready?.() || ''; return { ...s, must, wait, done: !!same && !wait, sign_: same ? l : null, again: !!signed && !same, note: '' }; }
  const r = s.done(); return { ...s, must, wait: '', done: typeof r === 'object' ? !!r.done : !!r, note: r.note || '', sign_: null, again: false };
}
export const list = () => STEPS.map(look);
/** What still has to be done before the website may open. */
export const left = () => list().filter((s) => s.must && !s.done);
/** Go live asks this before the first opening. What is open already can be brought up to date without it. */
setGate(() => (liveNow().services ? [] : left().map((s) => s.title)));

/** Someone signs that a step was done outside this site. The site keeps who said it, and never calls it checked. */
export function sign(key, b, admin) {
  const s = find(key), t = (k, n) => String(b[k] ?? '').trim().slice(0, n), person = t('person', 120), proof = t('proof', 300), day = t('day', 10);
  if (s.how !== 'word') wrong('This step is done by itself when its page is filled in.');
  if (!admin?.can(s.sign || 'super')) wrong('Your role cannot sign for this step.', 403);
  if (s.ready?.()) wrong(s.ready(), 409);
  if (person.length < 3) wrong('Write the name of the person or company who did it.');
  if (proof.length < 5) wrong('Write where the proof is kept, such as the name of the letter or report.');
  if (!/^\d{4}-\d\d-\d\d$/.test(day) || Number.isNaN(Date.parse(day)) || new Date(day).toISOString().slice(0, 10) !== day || day > today()) wrong('Choose the day on which it was done. It cannot be in the future.');
  if (b.sure !== '1') wrong('Tick the box to confirm it.');
  if (b.seen !== printOf(s)) wrong('Something changed since you opened this page. Read it again, then sign.', 409);
  run('INSERT INTO launch_signs(step,person,proof,day,print,admin_id,who,created) VALUES(?,?,?,?,?,?,?,?)', key, person, proof, day, printOf(s), admin.id, admin.name, now());
  audit(admin, 'Signed for a step to go live', `${s.title}. Done by ${person} on ${day}. Proof: ${proof}`);
}
export function undo(key, admin) {
  const s = find(key), l = lastSign(key); if (!admin?.can(s.sign || 'super')) wrong('Your role cannot change this step.', 403);
  if (!l || l.undone) wrong('This step is not signed.', 409);
  run('UPDATE launch_signs SET undone=?,undone_by=? WHERE id=?', now(), admin.name, l.id); audit(admin, 'Opened a step to go live again', s.title);
}
/** What the person who signs has seen. */
export const seen = (s) => printOf(s);

/** The part of the list that a sales email needs, for the start page of sales and marketing. Go live comes last. */
export const salesSteps = () => [...STEPS.filter((s) => s.sales).map((s) => { const r = s.salesDone ? s.salesDone() : s.done(); return [s.title, s.why, s.url, s.can, typeof r === 'object' ? !!r.done : r]; }),
  ['Press Go live', 'The last step. Until then no sales email is sent, so you can prepare campaigns safely. Newsletters are separate, and go out when you send them.', '/admin/go-live', 'super', setting('mail_on') === '1']];
