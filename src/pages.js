/** Product, trust and company pages. Wording lives in copy.js and is edited in admin. */
import { excluded } from './markets.js';
import { Router } from 'express';
import { h, md, money, raw, anchor, headings, date, when } from './html.js';
import { page, hero } from './views.js';
import { all, block, one, plans, setting } from './db.js';
import { SITE_URL } from './env.js';
import { HISTORY, PARTS, record, parts, current, coming, past, stateName, summary } from './status.js';
import { REGIONS, FAQ_KEYS } from './defaults.js';
import { openStatus, siteOpen, say, hasFirm, licenceShown } from './opening.js';
import { pageLive, shown } from './proof.js';
import { longPages } from './articles.js';
import { plainName, slugOf } from './countries.js';
import { facts as company, organization } from './identity.js';

export const pages = Router();
export const crumbs = (...p) => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: p.map(([name, u], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE_URL + u })) });
const months = (n) => `${n} month${Number(n) === 1 ? '' : 's'}`;
export const shortest = () => Number(setting('min_months')) || 3;
/** For example "3 to 24 months", from the terms that are on offer. */
export const span = () => { const m = plans('fixed').map((p) => p.months); return m.length ? `${Math.min(...m)} to ${months(Math.max(...m))}` : 'a set time'; };
const giveUp = (p) => (p.months <= shortest() ? 'Cannot be left early' : p.exit ? `${p.exit} days of return` : 'All of the return');

const box = (label, id, value, unit = '$') => h`<label>${label}<span class="pre"><i>${unit}</i><input id="${id}" inputmode="decimal" value="${value}"></span></label>`;
/** The rate of a plan or loan, or '' while there is none to show. A rate is never shown while the site is closed, even when the team has already set it. */
export const rateOf = (p) => (siteOpen() && Number(p.rate) > 0 ? `${p.rate}% a year` : '');
/** What to add to a figure that can still change. */
const mayChange = (what) => `${openStatus()} ${what} may change. The ones you sign are the ones that count.`;
/** Fixed terms drawn to scale, so the length of each commitment can be compared at a glance. */
export const terms = () => {
  const list = plans('fixed'), top = Math.max(...list.map((p) => p.months), 1), rates = list.some(rateOf); // Without a rate to show, there is no column for it.
  return h`<div class="terms${rates ? '' : ' no-rate'}" role="table" aria-label="Fixed terms"><div role="row" class="head"><span role="columnheader">Term</span><span role="columnheader">Length to scale</span><span role="columnheader">Minimum</span><span role="columnheader">Cost of leaving early</span>${rates && h`<span role="columnheader">Rate</span>`}</div>${list.map((p) => h`<div role="row"><b role="cell">${months(p.months)}</b><span role="cell" class="span"><svg viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true"><rect width="${(p.months / top) * 100}" height="8"/></svg></span><span role="cell"><small>Minimum</small>${money(p.minimum)}</span><span role="cell"><small>Leaving early costs</small>${giveUp(p)}</span>${rates && h`<span role="cell"><small>Rate</small>${rateOf(p) || 'Closed to new money'}</span>`}</div>`)}</div>`;
};
export const fixedTool = () => h`<form class="tool" id="fixed-tool"><div class="inputs">
<label>Term<select id="ft-term">${plans('fixed').map((p) => h`<option value="${p.months}" ${raw(p.months === 12 ? 'selected' : '')}>${months(p.months)}</option>`)}</select></label>
${box('Value committed', 'ft-amount', '10,000')}${box('Yearly rate for this example', 'ft-rate', '5', '%')}${box('Coin price change by the end', 'ft-price', '-20', '%')}</div>
<output class="answer" id="ft-out"><b>$8,400</b><span></span></output>
<p class="fine">The rate is an example you can change, not an offer. For a dollar stablecoin, set the price change to 0. Assumes Whitmore pays in full, which is not certain.</p></form>`;
export const ladderTool = () => h`<form class="tool" id="ladder-tool" data-terms="${JSON.stringify(plans('fixed').map((p) => ({ months: p.months, minimum: p.minimum })))}"><div class="inputs">${box('Total to split', 'ld-amount', '12,000')}<fieldset><legend>Terms to use</legend><div class="pick">${plans('fixed').map((p) => h`<label><input type="checkbox" value="${p.months}" checked>${p.months}m</label>`)}</div></fieldset></div>
<ol class="rungs" id="ld-out" aria-live="polite"></ol><p class="fine">Shows amounts committed, before any return. All parts are with one company, so a ladder does not protect you if it fails.</p></form>`;
export const healthTool = () => h`<form class="tool" id="health-tool" data-warn="${setting('loan_warn')}" data-sale="${setting('loan_sale')}" data-hours="${setting('loan_hours')}"><div class="inputs">${box('You owe', 'ht-owe', '10,000')}${box('Pledged crypto is worth', 'ht-worth', '17,000')}</div>
<label class="slide">Price fall: <b id="ht-pct">15%</b><input type="range" id="ht-fall" min="0" max="80" value="15"></label>
<div class="scale" aria-hidden="true"><i id="ht-pin"></i></div><output class="answer" id="ht-out"><b>145%</b><span></span></output></form>`;

/** Every public page, for the site map, search and links between pages. */
export const PAGES = new Map();
export const list = (path, title, desc, body = () => '') => PAGES.set(path, { title, get desc() { return say(desc); }, body });
export const add = (path, title, desc, body, schema = []) => { list(path, title, desc, body); pages.get(path, (req, res) => res.send(page(req, { title, desc: say(desc), schema: [crumbs(['Home', '/'], [title, path]), ...(typeof schema === 'function' ? schema() : schema)], body: body(req) }))); };
/** Where people can register: the open countries without those marked as banned. The page about a banned country stays, with its warning. */
export const joinCountries = () => Object.fromEntries(Object.entries(openCountries()).map(([r, l]) => [r, l.filter((c) => !excluded(c))]));
export const openCountries = () => { const off = setting('countries_off').split(','); return Object.fromEntries(Object.entries(REGIONS).map(([r, l]) => [r, l.filter((c) => !off.includes(c))])); };
const questions = (key) => block(key).replace(/\r/g, '').split(/\n{2,}/).map((x) => { const [q, ...a] = x.trim().split('\n'); return [q, a.join('\n')]; }).filter(([q, a]) => q && a);
export const accordion = (key, n = 99) => h`<div class="qa">${questions(key).slice(0, n).map(([q, a]) => h`<details><summary>${q}</summary>${md(a)}</details>`)}</div>`;
const faqBand = (title, key) => h`<section class="wrap band duo top-align"><div><h2>${title}</h2><p>More answers are on the <a href="/help">help page</a>.</p></div>${accordion(key)}</section>`;
/** Long text with a list of its sections beside it. */
export const doc = (text, extra = '') => { const t = headings(text); return h`<section class="wrap band doc">${t.length > 3 && h`<details class="toc" open><summary>On this page</summary><ul>${t.map((x) => h`<li><a href="#${anchor(x)}">${x}</a></li>`)}</ul></details>`}<div class="prose">${md(text)}${extra}</div></section>`; };
export const related = (paths) => { const found = paths.map((p) => [p, PAGES.get(p) || (p.startsWith('/learn/') && one("SELECT title,summary AS desc FROM articles WHERE slug=? AND status='published'", p.slice(7))) || (p.startsWith('/answers/') && one("SELECT question AS title,short AS desc FROM answers WHERE slug=? AND status='published'", p.slice(9)))]).filter(([, x]) => x).slice(0, 4); return found.length > 0 && h`<section class="tint"><div class="wrap band next"><h2>Read next</h2><div class="nexts">${found.map(([p, x]) => h`<a href="${p}"><b>${x.title}</b><span>${x.desc}</span></a>`)}</div></div></section>`; };
/**
 * Pages kept in other files, such as questions and countries. Each source returns { path, kind, title, desc, text, day, index }.
 * Pages with index: false can be read and searched here, but are not offered to search engines or AI tools.
 */
const sources = [];
export const addSource = (f) => sources.push(f);
export const extraPages = () => sources.flatMap((f) => f());
const LEGAL = new Set(['/terms', '/privacy', '/cookies', '/risk', '/disclosures', '/aml-policy', '/acceptable-use', '/electronic-documents', '/legal', '/complaints']);
export const legalDate = (path) => LEGAL.has(path) && h`<p class="fine">Current version: ${setting('legal_date')}</p>`;
/** Whether a country has a page of its own. knowledge.js sets it, because it reads this file. */
let described = () => false;
export const useCountryPages = (f) => { described = f; };
const countries = () => h`<section class="tint"><div class="wrap band"><h2>Countries where you can register</h2><div class="lands">${Object.entries(joinCountries()).map(([r, l]) => h`<div><h3>${r} <small>${l.length}</small></h3><ul class="names">${l.map((c) => [plainName(c), slugOf(c), described(c)]).sort((a, b) => a[0].localeCompare(b[0])).map(([n, s, has]) => h`<li>${has ? h`<a href="/countries/${s}">${n}</a>` : n}</li>`)}</ul></div>`)}</div><p class="fine">Being on this list means that you can open an account. It does not mean that a service is available or permitted in your country.</p></div></section>`;
for (const p of longPages) add(p.route, p.title, p.desc, () => h`${hero(block(`${p.key}_heading`), block(`${p.key}_intro`))}${p.route === '/who-can-join' && countries()}${doc(block(`${p.key}_text`), legalDate(p.route))}${p.route === '/deposits-and-withdrawals' && coinBand('tint')}${related(p.related)}`);

// ---- One page for each investment plan and loan
const facts = (rows) => h`<dl class="factbar">${rows.map(([t, d]) => h`<div><dt>${t}</dt><dd>${d}</dd></div>`)}</dl>`;
const signed = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}%`;
const planPage = (p) => { const own = block(`plan_${p.slug}`), sum = Math.max(1000, p.minimum); return h`${hero(p.name, p.about)}<section class="wrap band">${facts([['Term', p.term], ['Withdrawing', p.notice], ['Minimum', money(p.minimum)], ['Management fee', `${setting('management_fee')}% a year`], ['Return', 'Varies, not known in advance']])}<p class="note">${mayChange('Details')}</p></section>
${doc([own, block('plan_every')].filter(Boolean).join('\n\n'))}
<section class="tint"><div class="wrap band duo"><div><h2>What a good and a bad month do to ${money(sum)}</h2><p>These results are made up to show the sum. They are not forecasts, and a real month could be better or worse than any of them.</p></div><div class="tool"><table><thead><tr><th>Result after costs</th><th>Balance after the month</th></tr></thead><tbody>${[3, 1, 0, -2, -8].map((r) => h`<tr><td>${signed(r)}</td><td>${money(sum * (1 + r / 100))}</td></tr>`)}</tbody></table></div></div></section>${faqBand('Questions about investing', 'faq_invest')}${related(['/compare', '/how-returns-are-earned', '/risk', '/plan-finder'])}`; };
const loanPage = (p, tool) => { const own = block(`loan_${p.slug}`), warn = Number(setting('loan_warn')), sale = Number(setting('loan_sale')), sum = Math.min(p.max, Math.max(p.min, 10000)), fee = sum * Number(setting('loan_fee')) / 100; return h`${hero(`${p.name} loan`, p.about)}<section class="wrap band">${facts([['Length', months(p.months)], ['Amount', `${money(p.min)} to ${money(p.max)}`], ['Security needed', `${p.security}% of the loan`], ['Arrangement fee', `${setting('loan_fee')}%, from the payout`], ['Interest', rateOf(p)]].filter(([, d]) => d))}<p class="note good">You never pay anything before your loan is approved and signed. ${openStatus()}</p></section>
<section class="tint"><div class="wrap band duo"><div><h2>An example of ${money(sum)}</h2><p>The same sum on this loan, before interest.</p><p><a href="/loan-health">Move the price yourself</a></p></div><div class="tool"><table><tbody><tr><th scope="row">Crypto to pledge</th><td>${money(sum * p.security / 100)}</td></tr><tr><th scope="row">Arrangement fee</th><td>${money(fee)}</td></tr><tr><th scope="row">Paid out to you</th><td>${money(sum - fee)}</td></tr><tr><th scope="row">Price fall before a warning</th><td>${Math.round((1 - warn / p.security) * 100)}%</td></tr><tr><th scope="row">Price fall before a possible sale</th><td>${Math.round((1 - sale / p.security) * 100)}%</td></tr></tbody></table></div></div></section>
${own && doc(own)}<section class="wrap band"><div class="split"><h2>Work out your own numbers</h2><p>Change the amount, the length and the example interest rate.</p></div>${tool}</section>${faqBand('Questions about loans', 'faq_loans')}${related(['/how-borrowing-works', '/loan-health', '/learn/borrow-or-sell', '/learn/questions-before-a-crypto-loan'])}`; };
let loanTool = () => '';
export const useLoanTool = (f) => { loanTool = f; };
export const planPages = () => [...plans('invest').map((p) => [`/invest/${p.slug}`, p.name, p.about]), ...plans('loan').map((p) => [`/loans/${p.slug}`, `${p.name} loan`, p.about])];
pages.get('/invest/:slug', (req, res, next) => { const p = plans('invest').find((x) => x.slug === req.params.slug); if (!p) return next(); res.send(page(req, { title: p.name, desc: `${p.about} Term: ${p.term}. Minimum ${money(p.minimum)}. Returns vary and you can lose money.`, schema: [crumbs(['Home', '/'], ['Investment plans', '/invest'], [p.name, req.path])], body: planPage(p) })); });
pages.get('/loans/:slug', (req, res, next) => { const l = plans('loan'), i = l.findIndex((x) => x.slug === req.params.slug); if (i < 0) return next(); const p = l[i]; res.send(page(req, { title: `${p.name} loan`, desc: `${p.about} ${money(p.min)} to ${money(p.max)} over ${months(p.months)}, secured by crypto.`, schema: [crumbs(['Home', '/'], ['Loans', '/loans'], [p.name, req.path])], body: loanPage(p, loanTool(i)) })); });
const prose = (key) => doc(block(key));

add('/fixed-term', 'Fixed-term crypto plan', 'Commit crypto for 3 to 24 months at a rate you know before you join. See the cost of leaving early, and the risks. Not a bank deposit and not FDIC insured.', () => h`${hero('A fixed rate for a fixed time', block('fixed_intro'))}
<section class="wrap band"><p class="note warn"><b>Not a bank deposit.</b> This plan is not insured by the FDIC or any government scheme. You could lose some or all of your money.</p>${terms()}<p class="fine">${mayChange('Terms')}</p></section>
<section class="tint"><div class="wrap band duo"><div><h2>The rate is fixed. The price is not.</h2><p>Try a fall in the coin's price and see how it compares with the return.</p><p><a href="/learn/fixed-term-crypto-plans">What can go wrong with fixed terms</a></p></div>${fixedTool()}</div></section>
<section class="wrap band sides"><div class="prose">${md(block('fixed_body'))}</div><aside><h3>Leaving early</h3>${md(block('fixed_exit'))}<h3>About the rate</h3>${md(block('fixed_rate'))}</aside></section>
<section class="tint"><div class="wrap band duo flip2">${ladderTool()}<div><h2>Build a ladder</h2><p>Split one amount across several terms so that part of it comes free at regular intervals.</p><p><a href="/learn/laddering-terms">How laddering works</a></p></div></div></section>${faqBand('Questions about the fixed term', 'faq_fixed')}${related(['/learn/fixed-term-crypto-plans', '/compare', '/risk', '/investment-options'])}`);

add('/compare', 'Compare plans', 'Every Whitmore investment plan and fixed term side by side: length, minimum, how the return is set, access and what you can lose.', () => {
  const inv = plans('invest'), fx = plans('fixed'), lo = fx[0], hi = fx.at(-1);
  const rows = [['Length', (p) => p.term, lo && `${months(lo.months)} to ${months(hi.months)}`], ['Minimum', (p) => money(p.minimum), lo && `From ${money(Math.min(...fx.map((p) => p.minimum)))}`], ['Return is', () => 'Whatever the plan earned or lost, less costs', 'A rate published before you join'], ['Getting money out', (p) => p.notice, `At the end. Longer terms can be left after ${shortest()} months, at a cost`], ['Can you lose money?', () => 'Yes, if the plan loses', 'Yes, if the coin falls or Whitmore cannot pay'], ['Management fee', () => `${setting('management_fee')}% a year`, 'None. The rate is after costs'], ['Deposit insurance', () => 'None', 'None']];
  return h`${hero('Compare plans', 'The same questions, answered for every plan.')}<section class="wrap band"><div class="scroll"><table class="versus"><thead><tr><td></td>${inv.map((p) => h`<th scope="col"><a href="/invest/${p.slug}">${p.name.replace('Whitmore ', '')}</a></th>`)}${lo && h`<th scope="col"><a href="/fixed-term">Fixed term</a></th>`}</tr></thead><tbody>${rows.map(([t, f, x]) => h`<tr><th scope="row">${t}</th>${inv.map((p) => h`<td>${f(p)}</td>`)}${lo && h`<td>${x}</td>`}</tr>`)}</tbody></table></div><p class="note">${mayChange('Details')}</p><p><a class="btn" href="/plan-finder">Narrow it down with three questions</a></p></section>`;
});

add('/plan-finder', 'Plan finder', 'Three questions about time, access and loss that narrow down the Whitmore plans. Education only, not advice.', () => {
  const list = [...plans('invest').map((p) => ({ name: p.name, months: parseInt(p.term, 10) || 0, minimum: p.minimum, about: p.about, fixed: false })), ...plans('fixed').map((p) => ({ name: `Fixed term, ${months(p.months)}`, months: p.months, minimum: p.minimum, about: p.about, fixed: true }))];
  const ask = (n, q, o) => h`<fieldset><legend>${q}</legend>${o.map(([v, t]) => h`<label class="check"><input type="radio" name="${n}" value="${v}">${t}</label>`)}</fieldset>`;
  return h`${hero('Which plans fit your situation?', 'Three questions. Nothing you choose is saved or sent.')}<section class="wrap band duo top-align"><form id="finder" class="form" data-plans="${JSON.stringify(list)}">
${ask('when', 'When might you need this money back?', [['0', `In less than ${shortest()} months`], ['3', 'In about 3 months'], ['6', 'In about 6 months'], ['12', 'In about a year'], ['24', 'Not for 2 years or more']])}
${ask('loss', 'If it fell by half, what would happen?', [['no', 'I would struggle with bills or debts'], ['some', 'It would hurt, but I would manage'], ['yes', 'I could wait, or accept the loss']])}
${ask('way', 'Which matters more to you?', [['fixed', 'Knowing the rate at the start'], ['open', 'Sharing in actual results, up or down'], ['any', 'No preference']])}</form>
<div class="found" id="found" aria-live="polite"><h2>Answer the questions to see plans</h2><p>You can also <a href="/compare">compare every plan</a>.</p></div></section><section class="wrap tail"><p class="fine">This tool matches plan lengths to your answers. It does not know your full situation and is not financial advice. ${openStatus()}</p></section>`;
});

add('/fees', 'Fees', 'Every Whitmore fee on one page: investment plans, fixed terms, withdrawals and loans.', () => h`${hero('Every fee, on one page')}<section class="wrap band"><div class="scroll"><table><thead><tr><th>Service</th><th>What you pay</th><th>When</th></tr></thead><tbody>
<tr><td><b>Investment plans</b></td><td>${setting('management_fee')}% a year of the plan's value, plus trading and custody costs</td><td>Taken before each monthly result is published</td></tr>
<tr><td><b>Fixed-term plan</b></td><td>No management fee</td><td>The published rate is after costs</td></tr>
<tr><td><b>Leaving a fixed term early</b></td><td>${plans('fixed').map((p, i) => h`${i ? ', ' : ''}${months(p.months)}: ${giveUp(p).toLowerCase()}`)}</td><td>Taken from the return, only if you leave early</td></tr>
<tr><td><b>Deposits and converting</b></td><td>${Number(setting('convert_fee')) ? `Deposits are free. Converting costs ${setting('convert_fee')}%, already in the rate you see` : 'Free'}</td><td>The network charges its own fee when you send crypto</td></tr>
<tr><td><b>Withdrawal to your bank</b></td><td>${setting('bank_fee')}% plus a $${setting('bank_fee_usd')} transfer fee</td><td>Shown exactly before you confirm</td></tr>
<tr><td><b>Withdrawal to a crypto wallet</b></td><td>${Number(setting('crypto_fee')) > 0 && `${setting('crypto_fee')}% plus `}$${setting('crypto_fee_usd')}, or less on small amounts, plus the cost of the network</td><td>Shown exactly before you confirm</td></tr>
<tr><td><b>Loan arrangement</b></td><td>${setting('loan_fee')}% of the loan</td><td>Taken from the payout, never paid in advance</td></tr>
<tr><td><b>Loan interest</b></td><td>Shown on each loan before you apply</td><td>Over the loan's length</td></tr></tbody></table></div><p class="note">${mayChange('Fees')}</p></section><section class="tint">${prose('fees_body')}</section>`);

add('/loan-health', 'Loan health and margin calls', 'See how a price fall affects a crypto-secured loan, when a warning is sent and when crypto may be sold.', () => h`${hero('Know where your loan stands', block('health_intro'))}
<section class="wrap band duo"><div><h2>Move the price and watch the loan</h2><p>Security is the value of your pledged crypto divided by what you owe.</p><ol class="ladder"><li><b>Above ${setting('loan_warn')}%</b>Healthy. Nothing to do.</li><li><b>${setting('loan_warn')}% or less</b>We contact you by email and in your account. You have ${setting('loan_hours')} hours to act.</li><li><b>${setting('loan_sale')}% or less</b>Crypto may be sold at once, even inside the ${setting('loan_hours')} hours.</li></ol></div>${healthTool()}</section><section class="tint">${prose('health_body')}</section>
<section class="wrap band"><p class="note">These levels may change. The levels in a signed agreement are the ones that count. <a href="/learn/margin-calls">What to do in a margin call</a></p></section>`);

/** What the company has published, with links. A row is here only while there is something behind it, so a new page adds its own row. */
const published = () => { const has = (path, kind) => pageLive(path) && shown(kind).length > 0; return `| What | How often | Where |\n| --- | --- | --- |\n${[
  [has('/compliance', 'company'), 'Company name, address and registration', 'At each change', '[Company and permissions](/compliance)'],
  [has('/compliance', 'licence'), 'Licences and registrations', 'At each change', '[Company and permissions](/compliance)'],
  [hasFirm('Custodian'), 'Name of the custodian', 'At each change', '[Company and permissions](/compliance)'],
  [has('/results', 'result'), 'Result of each plan, gains and losses', 'Monthly', '[Monthly results](/results)'],
  [has('/proof', 'reserves'), 'Assets held and amounts owed to customers', 'After each outside check', '[Accounts and reserves](/proof)'],
  [has('/proof', 'accounts'), 'Audited accounts', 'Every year', '[Accounts and reserves](/proof)'],
  [has('/leadership', 'leader'), 'Who runs the company', 'At each change', '[Leadership](/leadership)'],
  [true, 'All fees', 'At each change', '[Fees](/fees)'],
  [true, 'Which services are working', 'Every five minutes', '[Service status](/status)'],
  [true, 'What AI may and may not do', 'At each change', '[How we use AI](/how-we-use-ai)'],
  [true, 'How complaints are handled', 'At each change', '[Complaints](/complaints)'],
].filter(([on]) => on).map(([, ...x]) => `| ${x.join(' | ')} |`).join('\n')}`; };
add('/transparency', 'Transparency', 'What Whitmore publishes about itself, how often, and where to read it.', () => h`${hero('Check us, do not just trust us', block('transparency_intro'))}<section class="wrap band">${md(published())}<p>If something you look for is not in this table, Whitmore has not published it. <a href="/contact">Ask us about it</a> before you decide.</p></section><section class="tint">${prose('transparency_body')}</section>${related(['/compliance', '/proof', '/results', '/leadership'])}`);
add('/custody', 'Custody', 'Who holds customer crypto, whether it is lent out, and what happens if a company fails.', () => h`${hero('Who holds your crypto?', 'The questions to ask any crypto company, and our answers.')}${prose('custody_body')}`);
/** The coins, read from the table that the team edits in admin: name and short name. */
export const coinList = () => [...block('assets_table').matchAll(/^\|\s*([^|(]+?)\s*\(([^)|]+)\)\s*\|/gm)].map(([, name, sym]) => ({ name, sym }));
/** A row of coins that links to the full table. */
export const coinRow = () => { const l = coinList(); return l.length > 0 && h`<ul class="coin-row" aria-label="Coins you can use">${l.map((c) => h`<li><b>${c.sym}</b>${c.name !== c.sym && h`<span>${c.name}</span>`}</li>`)}</ul>`; };
export const coinBand = (cls = '') => coinList().length > 0 && h`<section class="${cls}"><div class="wrap band"><div class="split"><h2>${coinList().length} coins, from bitcoin to dollar coins</h2><p>Your wallet shows the ones you can deposit today. <a href="/assets">Networks, uses and risks of each coin</a></p></div>${coinRow()}</div></section>`;
add('/assets', 'Coins and networks', 'The cryptocurrencies you can use at Whitmore, with the networks, the use and the main risk of each one.', () => h`${hero('Coins and networks', `${coinList().length} large cryptocurrencies, including bitcoin, ether and dollar coins. Your wallet shows the ones you can deposit today.`)}<section class="wrap band"><p class="note warn"><b>Deposit only from inside your account.</b> If anyone sends you an address and says it is ours, it is a scam. ${openStatus()}</p>${coinRow()}${md(block('assets_table'))}<p class="fine">Coins and networks may change and may differ by country.</p></section><section class="tint">${prose('assets_body')}</section>`);
add('/companies', 'For companies', 'Digital asset investment and working capital loans for companies, and what a business needs to register.', () => {
  const loan = plans('loan').find((p) => p.slug === 'business') || plans('loan').at(-1), top = plans('invest').at(-1);
  return h`${hero('Digital assets for company treasuries', block('companies_intro'))}<section class="wrap band pair"><div><h2>Working capital</h2>${loan && h`<p>Raise cash against crypto the company already holds.</p><dl><div><dt>Loan size</dt><dd>${money(loan.min)} to ${money(loan.max)}</dd></div><div><dt>Length</dt><dd>${months(loan.months)}</dd></div><div><dt>Security needed</dt><dd>${loan.security}% of the loan</dd></div></dl>`}<p><a href="/loans">See all loans</a></p></div>
<div><h2>Treasury reserves</h2>${top && h`<p>Invest a reserve the business will not need soon, with a monthly record for your accountant.</p><dl><div><dt>Longest plan</dt><dd>${top.name}, ${top.term}</dd></div><div><dt>Minimum</dt><dd>${money(top.minimum)}</dd></div><div><dt>Fixed terms</dt><dd>${plans('fixed').map((p) => p.months).join(', ')} months</dd></div></dl>`}<p><a href="/compare">Compare plans</a></p></div></section><section class="tint">${prose('companies_body')}</section>${faqBand('Questions from companies', 'faq_company')}<section class="wrap band"><p class="note">${openStatus()}</p><p class="row"><a class="btn" href="/contact">Talk to us</a><a href="/register">Register a company account</a></p></section>`;
});
/** The company in facts, so that a person or a search engine can tell it from others with a similar name. */
const glance = () => { const c = company(), out = (u, t) => h`<a href="${u}" rel="noopener" target="_blank">${t}</a>`; return h`<section class="wrap band"><h2>Company details</h2><p>${c.line}</p><dl class="facts">${[['Name', h`<span translate="no">${c.name}</span>`], ['Registered name', c.legal && h`<span translate="no">${c.legal}</span>`], ['Registration number', c.number], ['Country of registration', c.country], ['Registered address', c.address && h`<span translate="no">${c.address}</span>`], ['Public register', c.register && out(c.register, 'Open the entry')], ['Website', h`<a href="/" translate="no">${new URL(SITE_URL).host}</a>`], ['Open today', openStatus()], ['Profiles', c.profiles.length > 0 && h`${c.profiles.map((u, i) => h`${i ? ', ' : ''}${out(u, new URL(u).host.replace(/^www\./, ''))}`)}`]].filter(([, v]) => v).map(([t, v]) => h`<div><dt>${t}</dt><dd>${v}</dd></div>`)}</dl></section>`; };
add('/about', 'About Whitmore', 'What Whitmore Digital Capital does and how it works.', () => h`${hero('Digital finance you can read before you sign')}${glance()}${prose('about_body')}<section class="tint"><div class="wrap band prose"><h2>Companies with similar names</h2><p>Several companies use the name Whitmore, so a search can show the wrong one. Before you take a page, a profile or a register entry to be about us, check that this website links to it.</p><p>${licenceShown() ? h`<a href="/compliance">Check the company and its permissions</a> in the public registers.` : 'Whitmore has not published a licence for any country. Take that into account before you decide.'}</p><p><a href="/contact">Contact us</a></p><p><a href="/transparency">What we publish about ourselves</a></p></div></section>`, () => [organization()]);
add('/tools', 'Calculators', 'Free calculators for crypto returns, fixed terms, ladders, loans and loan health.', () => h`${hero('Work it out before you commit', 'Change any number. Nothing you type is saved or sent.')}
<section class="wrap band duo"><div><h2>Fixed term and price change</h2><p>See what a fixed rate is worth if the coin rises or falls.</p></div>${fixedTool()}</section><section class="tint"><div class="wrap band duo"><div><h2>Ladder</h2><p>Split one amount across several terms.</p></div>${ladderTool()}</div></section><section class="wrap band duo"><div><h2>Loan health</h2><p>See when a price fall would bring a warning or a sale.</p></div>${healthTool()}</section>
<section class="tint"><div class="wrap band prose"><h2>More tools</h2><ul><li><a href="/how-returns-are-earned">Turn a plan's result into a percentage</a></li><li><a href="/loans">Work out the crypto needed for a loan</a></li><li><a href="/plan-finder">Find plans that fit your timing</a></li></ul></div></section>`);

export const words = () => block('glossary').replace(/\r/g, '').split('\n').map((l) => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim()]).filter(([t, d]) => t && d);
list('/glossary', 'Glossary', 'Crypto, investing and lending words explained in plain sentences.');
pages.get('/glossary', (req, res) => res.send(page(req, { title: 'Crypto glossary', desc: 'Crypto, investing and lending words explained in one or two plain sentences each.', schema: [crumbs(['Home', '/'], ['Glossary', '/glossary']), { '@context': 'https://schema.org', '@type': 'DefinedTermSet', name: 'Crypto glossary', url: `${SITE_URL}/glossary`, hasDefinedTerm: words().map(([name, description]) => ({ '@type': 'DefinedTerm', name, description, url: `${SITE_URL}/glossary#${anchor(name)}` })) }],
  body: h`${hero('Glossary', 'The words you will meet, in plain English.')}<section class="wrap band"><label class="narrow">Find a word<input id="gl-find" type="search" autocomplete="off"></label><dl class="glossary" id="gl">${words().map(([t, d]) => h`<div id="${anchor(t)}"><dt>${t}</dt><dd>${d}</dd></div>`)}</dl><p id="gl-none" hidden>No word matches. Try fewer letters, or <a href="/contact">ask us</a>.</p></section>` })));
for (const [path, key, title, desc] of [['/complaints', 'complaints_body', 'Complaints', 'How to complain to Whitmore, who answers and how long it takes.'], ['/cookies', 'cookies_body', 'Cookies', 'The two essential cookies this site uses, with no tracking or advertising.'], ['/accessibility', 'access_body', 'Accessibility', 'Our accessibility aims and how to report a problem.']]) add(path, title, desc, () => h`${hero(title)}${doc(block(key), legalDate(path))}`);


// ---- Help, service status, search and site map
const STATE = (ok, text) => h`<span class="state ${ok ? 'on' : 'off'}">${text}</span>`;
export const helpTopics = () => FAQ_KEYS.map(([t, k]) => [t, k, questions(k)]).filter(([, , q]) => q.length);
add('/help', 'Help', 'Answers about accounts, investing, fixed terms, loans, deposits, safety and companies at Whitmore Digital Capital.', () => h`${hero('How can we help?', 'Answers by topic. If yours is not here, ask us.')}
<section class="wrap band"><form class="searchbar" action="/search" role="search"><label for="hq" class="skip">Search the website</label><input id="hq" name="q" type="search" placeholder="Search every page and guide" required><button class="btn">Search</button></form><nav class="chips" aria-label="Topics">${helpTopics().map(([t]) => h`<a href="#${anchor(t)}">${t}</a>`)}</nav></section>
${helpTopics().map(([t, k], i) => h`<section class="${i % 2 ? '' : 'tint'}"><div class="wrap band duo top-align"><h2 id="${anchor(t)}">${t}</h2>${accordion(k)}</div></section>`)}
<section class="deep"><div class="wrap band"><h2>Still need an answer?</h2><p>Send a message and you will get a reference number and a reply by email.</p><p><a class="btn light" href="/contact">Contact us</a></p></div></section>`, () => [{ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: helpTopics().flatMap(([, , q]) => q).map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1') } })) }]);
const WORDS = (share) => (share === null ? 'none' : share >= 0.99 ? 'good' : share >= 0.9 ? 'part' : 'bad');
/** Never rounded up, so a day with a problem cannot read as 100%. */
const percent = (n) => `${(Math.floor(n * 1e4) / 100).toFixed(n === 1 ? 0 : 2)}%`;
const uptime = (key, name) => { const r = record(key); return r.measured > 0 && h`<div class="uptime"><svg viewBox="0 0 ${HISTORY * 4} 28" preserveAspectRatio="none" role="img" aria-label="${name}: worked ${percent(r.share)} of the time over ${r.measured} measured ${r.measured === 1 ? 'day' : 'days'}">${r.days.map((d, i) => h`<rect class="${WORDS(d.share)}" x="${i * 4}" width="3" height="28"><title>${date(d.day)}: ${d.share === null ? 'not measured' : percent(d.share)}</title></rect>`)}</svg><p><span>${HISTORY} days ago</span><b>${percent(r.share)} over ${r.measured} ${r.measured === 1 ? 'day' : 'days'}</b><span>Today</span></p></div>`; };
const story = (i) => h`<article class="incident ${i.state === 'resolved' ? 'over' : i.impact}"><header><h3>${i.title}</h3><small>${i.planned ? `Maintenance, ${when(i.starts)} to ${when(i.ends)}` : `Started ${when(i.starts)}${i.state === 'resolved' && i.ends ? `, over ${when(i.ends)}` : ''}`}. Affects: ${i.parts.map((p) => PARTS[p]?.[0]).filter(Boolean).join(', ')}.</small></header>${i.updates.map((u) => h`<div><b>${stateName(i, u.state)}</b> <small>${when(u.created)}</small>${md(u.body)}</div>`)}</article>`;
add('/status', 'Service status', 'Which parts of Whitmore are working now, and any problems or maintenance.', () => {
  const p = parts(), work = current(), next = coming(), old = past(), down = p.filter(([, , ok]) => !ok);
  return h`${hero('Service status', openStatus())}<section class="wrap band"><p class="overall ${down.length ? 'off' : 'on'}" role="status">${down.length ? `Not everything is working: ${down.map(([, n]) => n).join(', ')}` : 'Everything is working'}</p>
${work.length > 0 && h`<h2>Happening now</h2>${work.map(story)}`}${next.length > 0 && h`<h2>Maintenance</h2>${next.map(story)}`}
<dl class="states">${p.map(([key, n, ok, x]) => h`<div><dt>${n}${uptime(key, n)}</dt><dd>${STATE(ok, x)}</dd></div>`)}</dl>
<p class="fine">This website checks itself every five minutes. A time when it could not run at all counts as not working.</p><p><a href="/opening">What you can use today</a></p>
<h2>Past problems</h2>${old.length ? old.map(story) : h`<p>None reported in the last ${HISTORY} days.</p>`}</section>`;
});
/** The same facts for monitoring tools. */
pages.get('/status.json', (_q, res) => res.set('Cache-Control', 'no-store').json(summary()));
const guides = () => all("SELECT slug,title,summary,topic,body FROM articles WHERE status='published' ORDER BY topic,id");
add('/site-map', 'Site map', 'Every page on the Whitmore Digital Capital website.', () => { const line = ([p, t]) => h`<li><a href="${p}">${t}</a></li>`, done = planPages(); return h`${hero('Site map', 'Every page, in one list.')}<section class="wrap band maps"><div><h2>Pages</h2><ul>${[...PAGES].map(([p, x]) => [p, x.title]).sort((a, b) => a[1].localeCompare(b[1])).map(line)}</ul></div><div><h2>Plans and loans</h2><ul>${done.map(line)}</ul></div><div><h2>Guides</h2><ul>${guides().map((a) => line([`/learn/${a.slug}`, a.title]))}</ul></div>${Object.entries(Object.groupBy(extraPages(), (x) => x.group)).map(([g, l]) => h`<div><h2>${g}</h2><ul>${l.map((x) => line([x.path, x.title]))}</ul></div>`)}</section>`; });
const strip = (s) => String(s).replace(/<(script|style|svg|select)[\s\S]*?<\/\1>/g, ' ').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ').trim();
let index = { at: 0, rows: [] };
/** Everything a visitor can read, as plain text, rebuilt at most once a minute. */
const library = () => {
  if (Date.now() - index.at > 6e4) index = { at: Date.now(), rows: [
    ...[...PAGES].filter(([p]) => !['/', '/site-map', '/help'].includes(p)).map(([path, x]) => ({ path, kind: 'Page', title: x.title, desc: x.desc, text: strip(x.body({})) })),
    ...planPages().map(([path, title, desc]) => ({ path, kind: 'Page', title, desc, text: '' })),
    ...helpTopics().flatMap(([t, , qs]) => qs.map(([q, a]) => ({ path: `/help#${anchor(t)}`, kind: 'Question', title: q, desc: strip(md(a)), text: '' }))),
    ...guides().map((a) => ({ path: `/learn/${a.slug}`, kind: 'Guide', title: a.title, desc: a.summary, text: strip(md(a.body)) })),
    ...extraPages().map((x) => ({ path: x.path, kind: x.kind, title: x.title, desc: x.desc, text: strip(md(x.text)) })),
    ...words().map(([t, d]) => ({ path: `/glossary#${anchor(t)}`, kind: 'Word', title: t, desc: d, text: '' })),
  ] };
  return index.rows;
};
/** Pages an answer is read from as a whole. The calculators are left out, so that their example figures are not taken for facts. */
const SKIP = new Set(['/', '/site-map', '/status', '/tools', '/plan-finder', '/glossary', '/learn', '/markets', '/news', '/contact']);
const readable = (html) => strip(String(html).replace(/<form[\s\S]*?<\/form>|<section class="tint"><div class="wrap band next">[\s\S]*?<\/section>/g, ' ').replace(/<\/(h\d|p|li|tr|dd|summary|div)>/g, '$& | ')).replace(/( \|)+/g, ' |');
export const publicPages = () => [...[...PAGES].map(([path, x]) => ({ path, title: x.title, desc: x.desc, text: SKIP.has(path) ? '' : readable(x.body({})) })), ...planPages().map(([path, title, desc]) => ({ path, title, desc, text: '' })), ...guides().map((a) => ({ path: `/learn/${a.slug}`, title: a.title, desc: a.summary, text: a.body, guide: true })), ...extraPages().filter((x) => x.index !== false).map(({ path, title, desc, text, day, kind }) => ({ path, title, desc, text: `${desc}\n\n${text}`, day, kind, guide: true }))];
/** Every word has to appear, unless `any` is set: then the closest pages win, for whole sentences typed in chat. */
export function search(q, any = false) {
  const terms = [...new Set(q.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [])].filter((t) => t.length > 1 && !/^(the|and|for|how|what|can|is|are|do|does|my|to|of|in|it|an|on|or|you|we)$/.test(t)).slice(0, 8).map((t) => (t.length > 4 ? t.replace(/(ing|es|s)$/, '') : t));
  if (!terms.length) return [];
  const count = (s, t) => s.toLowerCase().split(t).length - 1;
  return library().map((r) => ({ ...r, score: terms.reduce((n, t) => { const hit = count(r.title, t) * 12 + count(r.desc, t) * 4 + Math.min(6, count(r.text, t)); return any || (hit && n >= 0) ? n + hit : -1; }, 0) })).filter((r) => r.score > (any ? 11 : 0)).sort((a, b) => b.score - a.score).slice(0, 30);
}
pages.get('/search', (req, res) => { const q = String(req.query.q || '').trim().slice(0, 100), found = q ? search(q) : []; res.send(page(req, { title: 'Search', index: false, body: h`${hero('Search', 'Pages, guides, questions and glossary words.')}<section class="wrap band"><form class="searchbar" role="search"><label for="q" class="skip">Search for</label><input id="q" name="q" type="search" value="${q}" required maxlength="100"><button class="btn">Search</button></form>${q && h`<p role="status">${found.length ? `${found.length}${found.length === 30 ? ' or more' : ''} results for "${q}"` : `Nothing found for "${q}". Try fewer or simpler words, or ask us from the contact page.`}</p>`}<ul class="results">${found.map((r) => h`<li><small>${r.kind}</small><a href="${r.path}">${r.title}</a><p>${r.desc.length > 190 ? `${r.desc.slice(0, 187)}...` : r.desc}</p></li>`)}</ul>${!found.length && h`<p class="chips"><a href="/help">Help by topic</a><a href="/site-map">Every page</a><a href="/contact">Contact us</a></p>`}</section>` })); });
