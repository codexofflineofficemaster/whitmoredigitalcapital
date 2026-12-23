/** Product, trust and company pages. Wording lives in copy.js and is edited in admin. */
import { Router } from 'express';
import { h, md, money, raw } from './html.js';
import { page, hero } from './views.js';
import { block, plans, setting } from './db.js';
import { SITE_URL } from './env.js';
import { STATUS } from './defaults.js';

export const pages = Router();
export const crumbs = (...p) => ({ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: p.map(([name, u], i) => ({ '@type': 'ListItem', position: i + 1, name, item: SITE_URL + u })) });
const months = (n) => `${n} month${Number(n) === 1 ? '' : 's'}`;
const giveUp = (p) => (p.exit ? `${p.exit} days of return` : 'All of the return');

const box = (label, id, value, unit = '$') => h`<label>${label}<span class="pre"><i>${unit}</i><input id="${id}" inputmode="decimal" value="${value}"></span></label>`;
/** Fixed terms drawn to scale, so the length of each commitment can be compared at a glance. */
export const terms = () => {
  const list = plans('fixed'), top = Math.max(...list.map((p) => p.months), 1);
  return h`<div class="terms" role="table" aria-label="Fixed terms"><div role="row" class="head"><span role="columnheader">Term</span><span role="columnheader">Length to scale</span><span role="columnheader">Minimum</span><span role="columnheader">Cost of leaving early</span><span role="columnheader">Rate</span></div>${list.map((p) => h`<div role="row"><b role="cell">${months(p.months)}</b><span role="cell" class="span"><svg viewBox="0 0 100 8" preserveAspectRatio="none" aria-hidden="true"><rect width="${(p.months / top) * 100}" height="8"/></svg></span><span role="cell"><small>Minimum</small>${money(p.minimum)}</span><span role="cell"><small>Leaving early costs</small>${giveUp(p)}</span><span role="cell"><small>Rate</small>Published before opening</span></div>`)}</div>`;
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

const add = (path, title, desc, body, schema = []) => pages.get(path, (req, res) => res.send(page(req, { title, desc, schema: [crumbs(['Home', '/'], [title, path]), ...schema], body: body() })));
const prose = (key) => h`<section class="wrap band prose">${md(block(key))}</section>`;

add('/fixed-term', 'Fixed-term crypto plan', 'Commit crypto for 1 to 24 months at a rate published before you join. See the cost of leaving early, and the risks. Not a bank deposit and not FDIC insured.', () => h`${hero('A fixed rate for a fixed time', block('fixed_intro'))}
<section class="wrap band"><p class="note warn"><b>Not a bank deposit.</b> This plan is not insured by the FDIC or any government scheme. You could lose some or all of your money.</p>${terms()}<p class="fine">Planned terms, which may change before opening. ${STATUS}</p></section>
<section class="tint"><div class="wrap band duo"><div><h2>The rate is fixed. The price is not.</h2><p>Try a fall in the coin's price and see how it compares with the return.</p><p><a href="/learn/fixed-term-crypto-plans">What can go wrong with fixed terms</a></p></div>${fixedTool()}</div></section>
<section class="wrap band sides"><div class="prose">${md(block('fixed_body'))}</div><aside><h3>Leaving early</h3>${md(block('fixed_exit'))}<h3>About the rate</h3>${md(block('fixed_rate'))}</aside></section>
<section class="tint"><div class="wrap band duo flip2">${ladderTool()}<div><h2>Build a ladder</h2><p>Split one amount across several terms so that part of it comes free at regular intervals.</p><p><a href="/learn/laddering-terms">How laddering works</a></p></div></div></section>`);

add('/compare', 'Compare plans', 'Every Whitmore investment plan and fixed term side by side: length, minimum, how the return is set, access and what you can lose.', () => {
  const inv = plans('invest'), fx = plans('fixed'), lo = fx[0], hi = fx.at(-1);
  const rows = [['Length', (p) => p.term, lo && `${months(lo.months)} to ${months(hi.months)}`], ['Minimum', (p) => money(p.minimum), lo && `From ${money(Math.min(...fx.map((p) => p.minimum)))}`], ['Return is', () => 'Whatever the plan earned or lost, less costs', 'A rate published before you join'], ['Getting money out', (p) => p.notice, 'At the end, or early at a cost'], ['Can you lose money?', () => 'Yes, if the plan loses', 'Yes, if the coin falls or Whitmore cannot pay'], ['Management fee', () => `${setting('management_fee')}% a year`, 'None. The rate is after costs'], ['Deposit insurance', () => 'None', 'None']];
  return h`${hero('Compare plans', 'The same questions, answered for every plan.')}<section class="wrap band"><div class="scroll"><table class="versus"><thead><tr><td></td>${inv.map((p) => h`<th scope="col">${p.name.replace('Whitmore ', '')}</th>`)}${lo && h`<th scope="col"><a href="/fixed-term">Fixed term</a></th>`}</tr></thead><tbody>${rows.map(([t, f, x]) => h`<tr><th scope="row">${t}</th>${inv.map((p) => h`<td>${f(p)}</td>`)}${lo && h`<td>${x}</td>`}</tr>`)}</tbody></table></div><p class="note">${STATUS} Details may change before opening.</p><p><a class="btn" href="/plan-finder">Narrow it down with three questions</a></p></section>`;
});

add('/plan-finder', 'Plan finder', 'Three questions about time, access and loss that narrow down the Whitmore plans. Education only, not advice.', () => {
  const list = [...plans('invest').map((p) => ({ name: p.name, months: parseInt(p.term, 10) || 0, minimum: p.minimum, about: p.about, fixed: false })), ...plans('fixed').map((p) => ({ name: `Fixed term, ${months(p.months)}`, months: p.months, minimum: p.minimum, about: p.about, fixed: true }))];
  const ask = (n, q, o) => h`<fieldset><legend>${q}</legend>${o.map(([v, t]) => h`<label class="check"><input type="radio" name="${n}" value="${v}">${t}</label>`)}</fieldset>`;
  return h`${hero('Which plans fit your situation?', 'Three questions. Nothing you choose is saved or sent.')}<section class="wrap band duo top-align"><form id="finder" class="form" data-plans="${JSON.stringify(list)}">
${ask('when', 'When might you need this money back?', [['0', 'Any time'], ['3', 'In about 3 months'], ['6', 'In about 6 months'], ['12', 'In about a year'], ['24', 'Not for 2 years or more']])}
${ask('loss', 'If it fell by half, what would happen?', [['no', 'I would struggle with bills or debts'], ['some', 'It would hurt, but I would manage'], ['yes', 'I could wait, or accept the loss']])}
${ask('way', 'Which matters more to you?', [['fixed', 'Knowing the rate at the start'], ['open', 'Sharing in actual results, up or down'], ['any', 'No preference']])}</form>
<div class="found" id="found" aria-live="polite"><h2>Answer the questions to see plans</h2><p>You can also <a href="/compare">compare every plan</a>.</p></div></section><section class="wrap tail"><p class="fine">This tool matches plan lengths to your answers. It does not know your full situation and is not financial advice. ${STATUS}</p></section>`;
});

add('/fees', 'Fees', 'Every Whitmore fee on one page: investment plans, fixed terms and loans.', () => h`${hero('Every fee, on one page')}<section class="wrap band"><div class="scroll"><table><thead><tr><th>Service</th><th>What you would pay</th><th>When</th></tr></thead><tbody>
<tr><td><b>Investment plans</b></td><td>${setting('management_fee')}% a year of the plan's value, plus trading and custody costs</td><td>Taken before each monthly result is published</td></tr>
<tr><td><b>Fixed-term plan</b></td><td>No management fee</td><td>The published rate is after costs</td></tr>
<tr><td><b>Leaving a fixed term early</b></td><td>${plans('fixed').map((p, i) => h`${i ? ', ' : ''}${months(p.months)}: ${giveUp(p).toLowerCase()}`)}</td><td>Taken from the return, only if you leave early</td></tr>
<tr><td><b>Loan arrangement</b></td><td>${setting('loan_fee')}% of the loan</td><td>Taken from the payout, never paid in advance</td></tr>
<tr><td><b>Loan interest</b></td><td>Published for each country before opening</td><td>Over the loan's length</td></tr></tbody></table></div><p class="note">${STATUS} Fees may change before opening.</p></section><section class="tint">${prose('fees_body')}</section>`);

add('/loan-health', 'Loan health and margin calls', 'See how a price fall affects a crypto-secured loan, when a warning is sent and when crypto may be sold.', () => h`${hero('Know where your loan stands', block('health_intro'))}
<section class="wrap band duo"><div><h2>Move the price and watch the loan</h2><p>Security is the value of your pledged crypto divided by what you owe.</p><ol class="ladder"><li><b>Above ${setting('loan_warn')}%</b>Healthy. Nothing to do.</li><li><b>${setting('loan_warn')}% or less</b>We contact you by email and in your account. You have ${setting('loan_hours')} hours to act.</li><li><b>${setting('loan_sale')}% or less</b>Crypto may be sold at once, even inside the ${setting('loan_hours')} hours.</li></ol></div>${healthTool()}</section><section class="tint">${prose('health_body')}</section>
<section class="wrap band"><p class="note">These are planned levels and may change before opening. The levels in a signed agreement are the ones that count. <a href="/learn/margin-calls">What to do in a margin call</a></p></section>`);

add('/transparency', 'Transparency', 'What Whitmore will publish, how often, and what is still missing today.', () => h`${hero('Check us, do not just trust us', block('transparency_intro'))}<section class="wrap band">${md(block('transparency_table'))}</section><section class="tint">${prose('transparency_body')}</section>`);
add('/custody', 'Custody', 'Who holds customer crypto, whether it is lent out, and what happens if a company fails.', () => h`${hero('Who holds your crypto?', 'The questions to ask any crypto company, and our answers today.')}${prose('custody_body')}`);
add('/assets', 'Supported assets', 'The digital assets Whitmore plans to support, what each would be used for, and its main risk.', () => h`${hero('A short list, on purpose', 'These are the assets we plan to support when the service opens.')}<section class="wrap band">${md(block('assets_table'))}</section><section class="tint">${prose('assets_body')}</section>`);
add('/companies', 'For companies', 'Digital asset investment and working capital loans for companies, and what a business needs to register.', () => {
  const loan = plans('loan').find((p) => p.slug === 'business') || plans('loan').at(-1), top = plans('invest').at(-1);
  return h`${hero('Digital assets for company treasuries', block('companies_intro'))}<section class="wrap band pair"><div><h2>Working capital</h2>${loan && h`<p>Raise cash against crypto the company already holds.</p><dl><div><dt>Loan size</dt><dd>${money(loan.min)} to ${money(loan.max)}</dd></div><div><dt>Length</dt><dd>${months(loan.months)}</dd></div><div><dt>Security</dt><dd>${loan.security}% of the loan</dd></div></dl>`}<p><a href="/loans">See all loans</a></p></div>
<div><h2>Treasury reserves</h2>${top && h`<p>Invest a reserve the business will not need soon, with a monthly record for your accountant.</p><dl><div><dt>Longest plan</dt><dd>${top.name}, ${top.term}</dd></div><div><dt>Minimum</dt><dd>${money(top.minimum)}</dd></div><div><dt>Fixed terms</dt><dd>${plans('fixed').map((p) => p.months).join(', ')} months</dd></div></dl>`}<p><a href="/compare">Compare plans</a></p></div></section><section class="tint">${prose('companies_body')}</section><section class="wrap band"><p class="note">${STATUS}</p><p class="row"><a class="btn" href="/contact">Talk to us</a><a href="/register">Register a company account</a></p></section>`;
});
add('/about', 'About Whitmore', 'What Whitmore Digital Capital is building and how it works.', () => h`${hero('Digital finance you can read before you sign')}${prose('about_body')}<section class="tint"><div class="wrap band prose"><h2>Company details</h2>${setting('legal_name') ? h`<p>${setting('legal_name')}${setting('postal_address') && h`<br>${setting('postal_address')}`}</p>` : h`<p>The legal company name, address and permissions will be published here before the service opens. Until they are, do not send money to anyone using our name.</p>`}<p><a href="/transparency">What else we will publish</a></p></div></section>`);
add('/tools', 'Calculators', 'Free calculators for crypto returns, fixed terms, ladders, loans and loan health.', () => h`${hero('Work it out before you commit', 'Change any number. Nothing you type is saved or sent.')}
<section class="wrap band duo"><div><h2>Fixed term and price change</h2><p>See what a fixed rate is worth if the coin rises or falls.</p></div>${fixedTool()}</section><section class="tint"><div class="wrap band duo"><div><h2>Ladder</h2><p>Split one amount across several terms.</p></div>${ladderTool()}</div></section><section class="wrap band duo"><div><h2>Loan health</h2><p>See when a price fall would bring a warning or a sale.</p></div>${healthTool()}</section>
<section class="tint"><div class="wrap band prose"><h2>More tools</h2><ul><li><a href="/how-returns-are-earned">Turn a plan's result into a percentage</a></li><li><a href="/loans">Work out the crypto needed for a loan</a></li><li><a href="/plan-finder">Find plans that fit your timing</a></li></ul></div></section>`);

export const words = () => block('glossary').replace(/\r/g, '').split('\n').map((l) => [l.slice(0, l.indexOf(':')).trim(), l.slice(l.indexOf(':') + 1).trim()]).filter(([t, d]) => t && d);
const anchor = (t) => t.toLowerCase().replace(/\(.*?\)/g, '').trim().replace(/[^a-z0-9]+/g, '-');
pages.get('/glossary', (req, res) => res.send(page(req, { title: 'Crypto glossary', desc: 'Crypto, investing and lending words explained in one or two plain sentences each.', schema: [crumbs(['Home', '/'], ['Glossary', '/glossary']), { '@context': 'https://schema.org', '@type': 'DefinedTermSet', name: 'Crypto glossary', url: `${SITE_URL}/glossary`, hasDefinedTerm: words().map(([name, description]) => ({ '@type': 'DefinedTerm', name, description, url: `${SITE_URL}/glossary#${anchor(name)}` })) }],
  body: h`${hero('Glossary', 'The words you will meet, in plain English.')}<section class="wrap band"><label class="narrow">Find a word<input id="gl-find" type="search" autocomplete="off"></label><dl class="glossary" id="gl">${words().map(([t, d]) => h`<div id="${anchor(t)}"><dt>${t}</dt><dd>${d}</dd></div>`)}</dl><p id="gl-none" hidden>No word matches. Try fewer letters, or <a href="/contact">ask us</a>.</p></section>` })));
for (const [path, key, title, desc] of [['/complaints', 'complaints_body', 'Complaints', 'How to complain to Whitmore, who answers and how long it takes.'], ['/cookies', 'cookies_body', 'Cookies', 'The two cookies this site uses, and why there is no banner.'], ['/accessibility', 'access_body', 'Accessibility', 'Our accessibility aims and how to report a problem.']]) add(path, title, desc, () => h`${hero(title)}${prose(key)}`);

export const PATHS = ['/fixed-term', '/compare', '/plan-finder', '/fees', '/loan-health', '/transparency', '/custody', '/assets', '/companies', '/about', '/tools', '/glossary', '/markets', '/news', '/complaints', '/cookies', '/accessibility'];
