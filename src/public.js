import { leave } from './suppression.js';
import { optOutAddress } from './crm.js';
import { Router } from 'express';
import { h, raw, money, date, md } from './html.js';
import { always, nowText, week, zoneName, closedDays } from './hours.js';
import { appLinks, page, hero, field, area, select, note, consent } from './views.js';
import { brand, seal } from './art.js';
import { marketPages, strip, coinCards, newsBoard, newsNote } from './marketpages.js';
import { news, market } from './market.js';
import { all, one, run, now, block, plans, setting } from './db.js';
import { SITE_URL } from './env.js';
import { limit } from './auth.js';
import { humanBox, isHuman, humanOn, NOT_HUMAN } from './human.js';
import { sign } from './security.js';
import { openTicket, answer, ref } from './tickets.js';
import { openStatus, siteOpen } from './opening.js';
import { changedOn } from './seo.js';
import { readyIn, address } from './i18n/index.js';
import { pages, PAGES, add, list, crumbs, terms, doc, related, accordion, legalDate, coinBand, planPages, joinCountries, publicPages, useLoanTool, span, shortest } from './pages.js';
import { link, sendTemplate } from './mail.js';
import { sourceOf, touch, CHANNELS } from './sources.js';
import { leadFrom, cleanName } from './sales.js';
import { startSeries } from './series.js';
import { knowledge, byline, credit } from './knowledge.js';
import { organization, website, publisher, facts } from './identity.js';

export const pub = Router();
pub.use(pages, marketPages, knowledge);
const planTable = () => h`<div class="plans">${plans('invest').map((p) => h`<article><h3>${p.name}</h3><p>${p.about}</p><dl><div><dt>Term</dt><dd>${p.term}</dd></div><div><dt>Withdrawing</dt><dd>${p.notice}</dd></div><div><dt>Minimum</dt><dd>${money(p.minimum)}</dd></div></dl><p class="more"><a href="/invest/${p.slug}">About ${p.name.replace('Whitmore ', '')}</a></p></article>`)}</div>`;
const returnTool = h`<form class="tool" id="return-tool"><div class="inputs">
<label>Plan value at the start<span class="pre"><i>$</i><input id="rt-value" inputmode="decimal" value="1,000,000"></span></label>
<label>Earned or lost in the period<span class="pre"><i>$</i><input id="rt-result" inputmode="text" value="30,000"></span></label>
<label>Fees and costs<span class="pre"><i>$</i><input id="rt-cost" inputmode="decimal" value="10,000"></span></label>
<label>One investor's balance<span class="pre"><i>$</i><input id="rt-mine" inputmode="decimal" value="5,000"></span></label></div>
<output class="answer" id="rt-out"><b>2.00%</b><span>for everyone in the plan. A $5,000 balance becomes $5,100.</span></output>
<p class="fine">Example figures only. Put a minus sign in the second box to see a losing period.</p></form>`;
const loanTool = (chosen = 1) => h`<form class="tool" id="loan-tool" data-fee="${setting('loan_fee')}" data-warn="${setting('loan_warn')}" data-sale="${setting('loan_sale')}" data-loans="${JSON.stringify(plans('loan').map(({ name, months, min, max, security }) => ({ name, months, min, max, security })))}"><div class="inputs">
${select('Loan', 'plan', plans('loan').map((p, i) => [i, `${p.name}, ${p.months} months`]), chosen)}
<label>Amount to borrow<span class="pre"><i>$</i><input name="amount" inputmode="decimal" value="10,000"></span></label>
<label>Yearly interest rate for this example<span class="pre"><i>%</i><input name="rate" inputmode="decimal" value="10"></span></label></div>
<div class="gauge"><div class="meter"><span class="owed"></span><span class="cushion"></span></div><ul><li><b data-o="security">$15,000</b>crypto to pledge</li><li><b data-o="fall">23%</b>price fall before a sale</li><li><b data-o="interest">$500</b>interest over the term</li><li><b data-o="fee">$100</b>arrangement fee, taken from the payout</li></ul></div>
<p class="fine">The interest rate is an example you can change, not an offer. Assumes one repayment at the end, a warning at ${setting('loan_warn')}% security and a sale at ${setting('loan_sale')}%.</p></form>`;

useLoanTool(loanTool);
const EARN = [['Digital asset investments', 'Holding established assets for long-term growth.', 'Loses when prices fall.'], ['Institutional lending', 'Interest from asset-backed loans and private credit.', 'Loses when a borrower fails.'], ['Blockchain participation', 'Rewards for helping to run eligible networks.', 'Loses when the token falls or the network penalises a mistake.'], ['Quantitative strategies', 'Rule-based trading on small, repeated differences.', 'Loses when markets behave in new ways.']];
const homeDesc = () => `${facts().line} See the costs, the lock-ups and what you could lose before you decide anything.`;
PAGES.set('/', { title: 'Home', get desc() { return homeDesc(); }, body: () => '' });
pub.get('/', (req, res) => {
  const latest = all("SELECT slug,title,summary,topic FROM articles WHERE status='published' ORDER BY id LIMIT 4"), cards = coinCards(4), stories = news(5, 2), lands = joinCountries();
  res.send(page(req, { title: setting('company_name'), cls: 'home', desc: homeDesc(), schema: [organization(), website()],
    body: h`<section class="hero"><div class="wrap"><div><h1>${block('home_title')}</h1><p>${block('home_intro')}</p><p class="row"><a class="btn light" href="/plan-finder">Find a plan</a><a class="quiet" href="/register">Create an account</a></p></div></div>${seal}</section>${strip()}
<nav class="wrap doors" aria-label="Start here"><a href="/invest"><b>Invest</b><span>Share in a plan's actual results, up or down.</span></a><a href="/fixed-term"><b>Fix a rate</b><span>Commit crypto for ${span()}.</span></a><a href="/loans"><b>Borrow</b><span>Raise cash without selling your crypto.</span></a><a href="/companies"><b>For companies</b><span>Treasury reserves and working capital.</span></a></nav>
<section class="wrap band"><div class="split"><h2>Investment plans: everyone in a plan gets the same percentage</h2><p>Choose by how long you can leave the money, from ${shortest()} months up. No plan carries a target or promised return, because results depend on markets.</p></div>${planTable()}<p class="row"><a href="/compare">Compare every plan side by side</a><a href="/investment-options">See every way to invest, including what we are studying</a></p></section>
${coinBand('tint')}
<section class="wrap band"><div class="split"><h2>Who we are</h2><p>${facts().line} <a href="/about">About the company</a></p></div></section>
<section class="wrap band"><div class="split"><h2>Where a return would come from, and how it could be lost</h2><p>Four activities produce the result of each plan. Costs are taken off, and what is left is shared equally by percentage.</p></div><div class="earn">${EARN.map(([t, up, down]) => h`<div><h3>${t}</h3><p>${up}</p><p class="down">${down}</p></div>`)}</div><p><a href="/how-returns-are-earned">How returns are earned</a></p></section>
<section class="tint"><div class="wrap band"><div class="split"><h2>Fixed terms: know the rate before you join</h2><p>Each term shows what leaving early costs. It is not a bank deposit and is not FDIC insured.</p></div>${terms()}<p><a href="/fixed-term">How the fixed-term plan works, and its risks</a></p></div></section>
<section class="wrap band duo"><div><h2>Borrow without selling</h2><p>${block('loans_intro')}</p><ol class="steps"><li>Apply and send documents</li><li>A person reviews and decides</li><li>Both sides sign</li><li>You pledge crypto and receive the loan</li></ol><p class="row"><a href="/how-borrowing-works">Borrowing, in full</a><a href="/loan-health">What happens if prices fall</a></p></div>${loanTool()}</section>
<section class="tint"><div class="wrap band"><div class="split"><h2>What ${siteOpen() ? 'happens' : 'will happen'}, from sign-up to withdrawal</h2><p>${siteOpen() ? openStatus() : 'Only the first step is open today.'} <a href="/how-it-works">Every step in detail</a></p></div><ol class="path"><li><b>Open an account</b>Two minutes, as a person or a company.</li><li><b>Prove who you are</b>Everyone is checked, whatever the amount.</li><li><b>Choose and sign</b>The term, costs and risks are on one page.</li><li><b>Follow the results</b>Published monthly, including losses.</li><li><b>Withdraw</b>You ask, a person checks, the money goes to you.</li></ol></div></section>
<section class="deep"><div class="wrap band"><div class="split"><h2>Four questions to ask any crypto company</h2><p>Companies have failed because customers could not get straight answers. These are ours today.</p></div><dl class="asked"><div><dt>Can I lose money?</dt><dd>Yes. You could lose some or all of it. <a href="/risk">The risks</a></dd></div><div><dt>Is it insured?</dt><dd>No. Crypto is not covered by the FDIC or any government scheme. <a href="/custody">Custody and insurance</a></dd></div><div><dt>What does it cost?</dt><dd>Every fee is on one page. <a href="/fees">Fees</a></dd></div><div><dt>What is still missing?</dt><dd>The custodian, the outside reviewer and the company's permissions. <a href="/opening">${siteOpen() ? 'What is open, and what comes next' : 'What has to happen first'}</a></dd></div></dl></div></section>
<section class="wrap band duo"><div><h2>Check the sum yourself</h2><p>A plan's return is what it earned or lost, less costs, divided by its value at the start. Change the figures and see what every investor would get.</p><p><a href="/tools">Open all the calculators</a></p></div><div class="shade">${returnTool}</div></section>
<section class="tint"><div class="wrap band duo top-align"><div><h2>Good questions, plain answers</h2><p>You can register from ${Object.values(lands).flat().length} countries across Asia, the Americas and Europe. <a href="/who-can-join">See the list</a></p><p><a class="btn" href="/help">All questions by topic</a></p></div>${accordion('faq', 6)}</div></section>
<section class="wrap band"><div class="split"><h2>Understand it before you use it</h2><p>Plain guides to crypto, trading and lending, including how to check whether a company is genuine.</p></div><div class="nexts">${latest.map((a) => h`<a href="/learn/${a.slug}"><small>${a.topic}</small><b>${a.title}</b><span>${a.summary}</span></a>`)}</div><p class="row"><a href="/learn">Visit the learning centre</a><a href="/glossary">Look up a word</a></p></section>
${(cards || stories.length > 0) && h`<section class="tint"><div class="wrap band">${cards && h`<div class="split"><h2>The market right now</h2><p>Know what the price is doing before you decide anything. <a href="/markets">All prices and exchange rates</a></p></div>${cards}`}${stories.length > 0 && h`<div class="split newsy"><h2>In the news</h2><p>What other publishers are reporting. <a href="/news">All crypto news</a></p></div>${newsBoard(stories)}${newsNote}`}</div></section>`}` }));
});
add('/invest', 'Investment plans', 'Compare Whitmore investment plans by term, minimum and withdrawal notice. Returns vary and you can lose money.', () => h`${hero('Investment plans', block('invest_intro'))}<section class="wrap band">${planTable()}<p class="note">${openStatus()} Terms and minimums may change${siteOpen() ? '. The ones you sign are the ones that count.' : ' before opening.'}</p><p class="row"><a class="btn" href="/compare">Compare plans</a><a href="/plan-finder">Answer three questions</a><a href="/fixed-term">Prefer a rate fixed in advance?</a></p></section>${coinBand()}
<section class="tint"><div class="wrap band duo"><div><h2>What each plan has in common</h2><ul><li>One published percentage per month, after a management fee of ${setting('management_fee')}% a year and other costs.</li><li>Losses are shown as losses.</li><li>Corrections to a published figure stay visible.</li><li>Balances in crypto and your home currency.</li></ul><p><a href="/risk">Read the risks</a></p></div>${returnTool}</div></section>
<section class="wrap band duo top-align"><div><h2>Questions about investing</h2><p>More answers are on the <a href="/help">help page</a>.</p></div>${accordion('faq_invest')}</section>${related(['/investment-options', '/how-returns-are-earned', '/how-it-works', '/learn/reading-a-monthly-result'])}`);
add('/loans', 'Loans', 'Borrow against crypto you hold. See loan lengths, amounts and how much security each loan needs.', () => h`${hero('Loans secured by your crypto', block('loans_intro'))}<section class="wrap band"><div class="scroll"><table class="rates"><thead><tr><th>Loan</th><th>Length</th><th>Amount</th><th>Security needed</th></tr></thead><tbody>${plans('loan').map((p) => h`<tr><td><b><a href="/loans/${p.slug}">${p.name}</a></b><br>${p.about}</td><td>${p.months} months</td><td>${money(p.min)} to ${money(p.max)}</td><td>${p.security}% of the loan</td></tr>`)}</tbody></table></div><p class="note">${openStatus()} ${siteOpen() ? 'Each loan shows its interest rate before you apply.' : 'Interest rates will be published for each country before opening.'}</p></section>
<section class="tint"><div class="wrap band duo"><div><h2>What would you need to pledge?</h2><p>Security is worth more than the loan so that a price fall does not leave the loan uncovered. Pledging more than the minimum gives you more room.</p><p><a href="/learn/loan-to-value-explained">Loan-to-value, with an example</a><br><a href="/loan-health">What happens if the price falls</a></p></div>${loanTool()}</div></section>
<section class="wrap band"><h2>How a loan ${siteOpen() ? 'works' : 'will work'}</h2><ol class="steps wide"><li><b>Apply.</b> Send your details, documents and payout wallet.</li><li><b>Checks.</b> AI helps review the file and writes a recommendation.</li><li><b>Decision.</b> A person approves or declines. AI cannot.</li><li><b>Sign.</b> Both sides sign the terms.</li><li><b>Pledge and payout.</b> Your crypto is held and the loan is paid.</li><li><b>Repay.</b> Your crypto is returned.</li></ol><p class="note good">You never pay anything before your loan is approved and signed.</p><p><a href="/how-borrowing-works">Documents, costs, price falls and repayment in full</a></p></section>
<section class="tint"><div class="wrap band duo top-align"><div><h2>Questions about loans</h2><p>More answers are on the <a href="/help">help page</a>.</p></div>${accordion('faq_loans')}</div></section>`);
add('/how-returns-are-earned', 'How returns are earned', 'What Whitmore plans invest in, how one percentage is worked out for everyone, and why it can be negative.', () => h`${hero('How returns are earned', block('returns_intro'))}${doc(block('returns_body'), h`<p class="note">${block('returns_note')}</p>`)}<section class="tint"><div class="wrap band duo"><div><h2>From result to percentage</h2><p>Everyone in the plan gets the same percentage, whether it is a gain or a loss.</p></div>${returnTool}</div></section>${related(['/invest', '/investment-options', '/risk', '/fees'])}`);
const CHECK_NOTE = '## The check on our forms\n\nOur forms use Cloudflare Turnstile to tell people from robots. When you use a form or start a chat, Cloudflare receives technical details such as your IP address and browser, and tells us only whether the check passed. We use it to stop abuse, which is our legitimate interest. See the [Cloudflare privacy policy](https://www.cloudflare.com/privacypolicy/).';
for (const [path, key, title, desc] of [['/security', 'security_body', 'Security', 'How Whitmore protects accounts and what we will never ask you for.'], ['/risk', 'risk_body', 'The risks', 'The main risks of investing in digital assets and borrowing against them.'], ['/privacy', 'privacy_body', 'Privacy', 'What we collect, why, who sees it and your rights.'], ['/terms', 'terms_body', 'Terms of use', 'Terms for using the Whitmore Digital Capital website and account.']]) add(path, title, desc, () => h`${hero(title)}${doc(block(key) + (path === '/privacy' && humanOn() ? `\n\n${CHECK_NOTE}` : ''), legalDate(path))}`);
for (const [p, t, d] of [['/learn', 'Learning centre', 'Plain guides to crypto, trading, investing and crypto-backed loans.'], ['/contact', 'Contact us', 'Send a message to Whitmore Digital Capital.'], ['/markets', 'Prices and exchange rates', 'Current crypto prices, charts, a converter and exchange rates.'], ['/news', 'Crypto news', 'Headlines from independent publishers.']]) list(p, t, d);

pub.get('/learn', (req, res) => {
  const list = all("SELECT * FROM articles WHERE status='published' ORDER BY topic,id");
  const topics = [...new Set(list.map((a) => a.topic))];
  res.send(page(req, { title: 'Learning centre', desc: 'Plain guides to crypto, trading, investing and crypto-backed loans.', schema: [crumbs(['Home', '/'], ['Learn', '/learn'])],
    body: h`${hero('Learning centre', 'Plain guides to crypto, trading, investing and borrowing. Education only, not advice.')}<section class="wrap band quicklinks"><a href="/glossary">Glossary</a><a href="/tools">Calculators</a><a href="/plan-finder">Plan finder</a></section><section class="wrap band topics">${topics.map((t) => h`<div><h2>${t}</h2><ul>${list.filter((a) => a.topic === t).map((a) => h`<li><a href="/learn/${a.slug}">${a.title}</a><p>${a.summary}</p></li>`)}</ul></div>`)}</section>` }));
});
pub.get('/learn/:slug', (req, res, next) => {
  const a = one("SELECT * FROM articles WHERE slug=? AND status='published'", req.params.slug);
  if (!a) return next();
  const more = all("SELECT slug,title FROM articles WHERE status='published' AND id<>? ORDER BY topic=? DESC,id LIMIT 4", a.id, a.topic);
  res.send(page(req, { title: a.title, desc: a.summary, type: 'article', schema: [{ '@context': 'https://schema.org', '@type': 'Article', headline: a.title, image: `${SITE_URL}/icons/share.png`, inLanguage: 'en', description: a.summary, dateModified: a.updated, datePublished: a.published || undefined, author: publisher(), publisher: publisher(), mainEntityOfPage: SITE_URL + req.path, ...credit(a, SITE_URL + req.path) }, crumbs(['Home', '/'], ['Learn', '/learn'], [a.title, req.path])],
    body: h`<article>${hero(a.title, a.summary)}${byline(a)}${doc(a.body, h`<p class="fine">${Math.max(1, Math.round(a.body.split(/\s+/).length / 220))} minute read. Updated ${date(a.updated)}. Education only, not financial, legal or tax advice.</p>`)}</article>${related(more.map((m) => `/learn/${m.slug}`))}` }));
});

const TOPICS = [['support', 'General question'], ['sales', 'Investment plans or loans'], ['partner', 'Working with us as an adviser or partner'], ['security', 'Security or a suspected scam'], ['complaint', 'Complaint']];
/** Links to the messaging apps that are connected. */
const apps = () => {
  const list = appLinks();
  return list.length > 0 && h`<h2>Chat in an app</h2><div class="app-cards">${list.map((a) => h`<a href="${a.url}" rel="noopener" target="_blank">${brand(a.key)}<span><b>${a.name}</b><small>${a.id}</small></span></a>`)}</div><p>We have no other accounts in these apps, and we never write to you first there.</p>`;
};
// The time zone does not matter to a customer when the team is always there.
const zoneLine = () => [!always() && `${zoneName()}.`, closedDays().length > 0 && `Closed on ${closedDays().slice(0, 6).map(date).join(', ')}.`].filter(Boolean).join(' ');
/** Support hours, once the team has set them. */
const answering = () => week().length > 0 && h`<h3>When we answer</h3><p>${nowText()}</p><dl class="hours">${week().map(([d, t]) => h`<div><dt>${d}</dt><dd>${t}</dd></div>`)}</dl>${zoneLine() && h`<p class="fine">${zoneLine()}</p>`}`;
const contact = (req, v = {}, msg) => page(req, { title: 'Contact us', desc: 'Send a message to Whitmore Digital Capital.', body: h`${hero('Contact us', 'Fill in the form and we will reply by email.')}<section class="wrap band sides"><div>${msg}<form method="post" class="form"><div class="form cols">${field('Your name', 'name', { value: v.name ?? req.customer?.name, attrs: 'autocomplete="name" maxlength="80"' })}${field('Email', 'email', { type: 'email', value: v.email ?? req.customer?.email, attrs: 'autocomplete="email" maxlength="200"' })}</div>${select('About', 'topic', TOPICS, v.topic ?? req.query.topic)}${area('Message', 'message', v.message || '', { rows: 8, hint: 'Do not include passwords, recovery phrases or identity documents.' })}${consent(h`I accept the <a href="/terms" target="_blank">terms of use</a> and the <a href="/privacy" target="_blank">privacy notice</a>.`)}<label class="hp" aria-hidden="true">Leave empty<input name="website" tabindex="-1" autocomplete="off"></label>${humanBox({ req })}<button class="btn">Send message</button></form>${apps()}</div>
<aside>${answering()}<h3>What happens next</h3><ol><li>You get a reference number straight away.</li><li>We reply to your email address.</li><li>Answer that email to continue the conversation.</li></ol><h3>It may be answered already</h3><ul><li><a href="/help">Help by topic</a></li><li><a href="/opening">${siteOpen() ? 'What is open?' : 'When will Whitmore open?'}</a></li><li><a href="/avoid-scams">Is this message really from you?</a></li><li><a href="/complaints">How complaints work</a></li></ul></aside></section>` });
export const isEmail = (s) => /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/.test(s || '') && s.length <= 200;
pub.get('/contact', (req, res) => res.send(contact(req)));
pub.post('/contact', limit('contact', 6, 60), async (req, res) => {
  const b = req.body;
  if (b.website) return res.redirect('/contact');
  if (!isEmail(b.email) || !b.name?.trim() || !b.message?.trim()) return res.status(400).send(contact(req, b, note('bad', 'Please give your name, a valid email address and a message.')));
  if (!b.agree) return res.status(400).send(contact(req, b, note('bad', 'Please tick the box to accept the terms and the privacy notice.')));
  if (!(await isHuman(req))) return res.status(400).send(contact(req, b, note('bad', NOT_HUMAN)));
  const label = TOPICS.find(([k]) => k === b.topic) || TOPICS[0];
  const partner = label[0] === 'partner', sales = partner || label[0] === 'sales', customerId = req.customer?.email === b.email.toLowerCase() ? req.customer.id : null;
  const id = openTicket({ subject: label[1], category: partner ? 'sales' : label[0], channel: 'web', email: b.email.toLowerCase(), name: b.name.trim().slice(0, 80), body: b.message.slice(0, 8000), customerId });
  if (sales) {
    const src = sourceOf(req), name = cleanName(b.name) || 'Not given', lead = leadFrom({ email: b.email, name, kind: partner ? 'adviser' : 'person', interest: label[1], customerId, src, event: 'Asked a question on the contact page.', ticketId: id });
    if (lead.fresh) touch('enquiry', src, { leadId: lead.id, customerId });
    if (!partner) startSeries('enquiry', b.email, cleanName(b.name));
  }
  if (['support', 'sales'].includes(label[0])) answer(id);
  res.send(page(req, { title: 'Message received', index: false, body: h`${hero('We have your message', `Your reference is ${ref(id)}. We will reply to ${b.email}.`)}` }));
});

// Newsletter. Nothing is stored until the person presses the button in the email, so nobody can sign up someone else.
const said = (req, res, title, text, code = 200) => res.status(code).send(page(req, { title, index: false, body: hero(title, text) }));
pub.get('/newsletter', (_req, res) => res.redirect('/opening'));
pub.post('/newsletter', limit('newsletter', 6, 60), limit('newsletter-mail', 3, 1440, (r) => String(r.body.email).toLowerCase()), async (req, res) => {
  const e = String(req.body.email || '').toLowerCase().trim();
  if (req.body.website) return res.redirect('/');
  if (!isEmail(e)) return said(req, res, 'Check your email address', 'That address does not look right. Go back and try again.', 400);
  if (!req.body.agree) return said(req, res, 'Please tick the box', 'We need your agreement before we can write to you. Go back and tick the box.', 400);
  if (!(await isHuman(req))) return said(req, res, 'Please try again', 'We could not confirm that you are a person. Go back, wait for the check to finish and press Subscribe again.', 400);
  // The link says which kind of website brought them, because it may be opened days later on another device.
  const until = Date.now() + 30 * 864e5, c = sourceOf(req).channel;
  sendTemplate('newsletter', e, { link: link(`/newsletter/confirm?e=${encodeURIComponent(e)}&t=${until}&c=${c}&s=${sign(`news:${e}:${until}:${c}`)}`) }, req.lang);
  said(req, res, 'One more step', `We are sending an email to ${e}. Press the button in it to confirm. If it does not arrive, check your spam folder.`);
});
pub.all('/newsletter/confirm', (req, res) => {
  const { e = '', t = '', s = '', c = '' } = req.query;
  if (sign(`news:${e}:${t}:${c}`) !== s || Number(t) < Date.now()) return said(req, res, 'This link is not valid', 'It may be too old. You can subscribe again at the foot of any page.', 400);
  if (req.method !== 'POST') return res.send(page(req, { title: 'Confirm your subscription', index: false, body: h`${hero('Confirm your subscription', e)}<form method="post" class="wrap band"><button class="btn">Yes, subscribe me</button></form>` }));
  const was = one('SELECT confirmed FROM contacts WHERE email=?', e);
  run("INSERT INTO contacts(email,source,created,confirmed) VALUES(?,?,?,?) ON CONFLICT(email) DO UPDATE SET unsubscribed=0,source=excluded.source,confirmed=excluded.confirmed", e, `Website newsletter, confirmed ${now().slice(0, 10)}`, now(), now().slice(0, 10));
  if (!was?.confirmed) touch('newsletter', { channel: Object.hasOwn(CHANNELS, c) ? c : 'direct', campaign: '' });
  startSeries('newsletter', e);
  said(req, res, 'You are subscribed', 'Thank you. Every email has a link to leave.');
});

pub.all('/unsubscribe', (req, res) => {
  const { e = '', s = '' } = req.query;
  if (sign(`unsub:${e}`) !== s) return res.status(400).send(page(req, { title: 'Link not valid', index: false, body: hero('This link is not valid', 'Contact us and we will remove you by hand.') }));
  if (req.method === 'POST') {
    leave(e, 'Link in an email'); optOutAddress('email', e, 'They used the link to unsubscribe.');
    return res.send(page(req, { title: 'Unsubscribed', index: false, body: hero('You are unsubscribed', 'We will not send you marketing emails again.') }));
  }
  res.send(page(req, { title: 'Unsubscribe', index: false, body: h`${hero('Stop marketing emails', e)}<form method="post" class="wrap band"><button class="btn">Unsubscribe</button></form>` }));
});

/** The other languages in which a page is ready. */
const listedIn = (p) => readyIn(p.path, () => (p.text && PAGES.has(p.path) ? PAGES.get(p.path).body({}) : md(p.text || p.desc)));
pub.get('/sitemap.xml', (_q, res) => { const updated = Object.fromEntries(all("SELECT slug,updated FROM articles WHERE status='published'").map((a) => [`/learn/${a.slug}`, a.updated.slice(0, 10)])); res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${publicPages().map((p) => { const { path, day: own } = p, day = updated[path] || own || changedOn(path); return ['', ...listedIn(p)].map((l) => `<url><loc>${SITE_URL}${address(l, path)}</loc>${day ? `<lastmod>${day}</lastmod>` : ''}</url>`).join(''); }).join('')}</urlset>`); });
// Proves to IndexNow that the pages sent are ours. The key is public by design.
pub.get('/:key.txt', (req, res, next) => (req.params.key === setting('indexnow_key') ? res.type('text/plain').send(req.params.key) : next()));
pub.get('/robots.txt', (_q, res) => res.type('text/plain').send(`User-agent: *\nDisallow: /admin\nDisallow: /account\nDisallow: /chat\nDisallow: /market.json\nDisallow: /search\nDisallow: /newsletter\nDisallow: /meeting/\nDisallow: /webinars/place/\n\nSitemap: ${SITE_URL}/sitemap.xml\n`));
pub.get('/.well-known/security.txt', (_q, res) => res.type('text/plain').send(`Contact: ${SITE_URL}/contact\nExpires: ${new Date(Date.now() + 180 * 864e5).toISOString()}\nPolicy: ${SITE_URL}/acceptable-use\nPreferred-Languages: en\n`));
const whoWeAre = () => { const f = facts(); return ['## The company', `- Name: ${f.name}`, f.legal && `- Registered name: ${f.legal}`, f.number && `- Registration number: ${f.number}`, f.country && `- Country of registration: ${f.country}`, f.register && `- Public register: ${f.register}`, `- Website: ${SITE_URL}`, ...f.profiles.map((u) => `- Profile: ${u}`), `- More: ${SITE_URL}/about`, '- Other companies have similar names. Check that this website links to a page, a profile or a register entry before you take it to be about this company.'].filter(Boolean).join('\n'); };
/** The whole website as plain text, for AI assistants that read a site in one go. */
pub.get('/llms-full.txt', (_q, res) => res.type('text/plain').send(`# ${setting('company_name')}\n\n> ${facts().line} ${openStatus()}\n\n${whoWeAre()}\n\n${publicPages().map((p) => `## ${p.title}\n${SITE_URL}${p.path}\n\n${p.desc}\n\n${(p.guide ? p.text : p.text.replace(/ \| /g, '\n')).trim()}`).join('\n\n')}\n`));
pub.get('/llms.txt', (_q, res) => res.type('text/plain').send(`# ${setting('company_name')}\n\n> ${facts().line} ${openStatus()}\n\n${whoWeAre()}\n\nThe full text of every page: ${SITE_URL}/llms-full.txt\n\n## Main pages\n${[...PAGES].map(([u, x]) => `- [${x.title}](${SITE_URL}${u}): ${x.desc}`).concat(planPages().map(([u, t, d]) => `- [${t}](${SITE_URL}${u}): ${d}`)).join('\n')}\n\n## Guides\n${all("SELECT slug,title,summary FROM articles WHERE status='published'").map((a) => `- [${a.title}](${SITE_URL}/learn/${a.slug}): ${a.summary}`).join('\n')}\n\n## Questions and countries\n${publicPages().filter((p) => p.kind).map((p) => `- [${p.title}](${SITE_URL}${p.path}): ${p.desc}`).join('\n')}\n`));
export { raw };
