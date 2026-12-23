import { Router } from 'express';
import { h, md, raw, money, date } from './html.js';
import { page, hero, field, area, select, note } from './views.js';
import { seal, sideSeal } from './art.js';
import { marketPages, strip, coinCards, headlines, newsNote } from './marketpages.js';
import { news } from './market.js';
import { all, one, run, now, block, plans, setting } from './db.js';
import { SITE_URL } from './env.js';
import { limit, readCookie, setCookie } from './auth.js';
import { token, sha, sign } from './security.js';
import { openTicket, addMessage, answer, history, ref } from './tickets.js';
import { STATUS } from './defaults.js';
import { pages, PATHS, crumbs, terms } from './pages.js';

export const pub = Router();
pub.use(pages, marketPages);
const org = () => ({ '@context': 'https://schema.org', '@type': 'Organization', name: setting('company_name'), url: SITE_URL, logo: `${SITE_URL}/icons/icon-512.png`, email: setting('support_email') });
const planTable = () => h`<div class="plans">${plans('invest').map((p) => h`<article><h3>${p.name}</h3><p>${p.about}</p><dl><div><dt>Term</dt><dd>${p.term}</dd></div><div><dt>Withdrawing</dt><dd>${p.notice}</dd></div><div><dt>Minimum</dt><dd>${money(p.minimum)}</dd></div></dl></article>`)}</div>`;
const returnTool = h`<form class="tool" id="return-tool"><div class="inputs">
<label>Plan value at the start<span class="pre"><i>$</i><input id="rt-value" inputmode="decimal" value="1,000,000"></span></label>
<label>Earned or lost in the period<span class="pre"><i>$</i><input id="rt-result" inputmode="text" value="30,000"></span></label>
<label>Fees and costs<span class="pre"><i>$</i><input id="rt-cost" inputmode="decimal" value="10,000"></span></label>
<label>One investor's balance<span class="pre"><i>$</i><input id="rt-mine" inputmode="decimal" value="5,000"></span></label></div>
<output class="answer" id="rt-out"><b>2.00%</b><span>for everyone in the plan. A $5,000 balance becomes $5,100.</span></output>
<p class="fine">Example figures only. Put a minus sign in the second box to see a losing period.</p></form>`;
const loanTool = () => h`<form class="tool" id="loan-tool" data-fee="${setting('loan_fee')}" data-warn="${setting('loan_warn')}" data-sale="${setting('loan_sale')}" data-loans="${JSON.stringify(plans('loan').map(({ name, months, min, max, security }) => ({ name, months, min, max, security })))}"><div class="inputs">
${select('Loan', 'plan', plans('loan').map((p, i) => [i, `${p.name}, ${p.months} months`]), 1)}
<label>Amount to borrow<span class="pre"><i>$</i><input name="amount" inputmode="decimal" value="10,000"></span></label>
<label>Yearly interest rate for this example<span class="pre"><i>%</i><input name="rate" inputmode="decimal" value="10"></span></label></div>
<div class="gauge"><div class="meter"><span class="owed"></span><span class="cushion"></span></div><ul><li><b data-o="security">$15,000</b>crypto to pledge</li><li><b data-o="fall">23%</b>price fall before a sale</li><li><b data-o="interest">$500</b>interest over the term</li><li><b data-o="fee">$100</b>arrangement fee, taken from the payout</li></ul></div>
<p class="fine">The interest rate is an example you can change, not an offer. Assumes one repayment at the end, a warning at ${setting('loan_warn')}% security and a sale at ${setting('loan_sale')}%.</p></form>`;

pub.get('/', (req, res) => {
  const latest = all("SELECT slug,title,summary,topic FROM articles WHERE status='published' ORDER BY id LIMIT 4");
  res.send(page(req, { title: setting('company_name'), cls: 'home', desc: block('home_intro'), schema: [org(), { '@context': 'https://schema.org', '@type': 'WebSite', name: setting('company_name'), url: SITE_URL }],
    body: h`<section class="hero"><div class="wrap"><div><h1>${block('home_title')}</h1><p>${block('home_intro')}</p><p class="row"><a class="btn light" href="/plan-finder">Find a plan</a><a class="quiet" href="/register">Create an account</a></p></div></div>${seal}</section>${strip()}
<nav class="wrap doors" aria-label="Start here"><a href="/invest"><b>Invest</b><span>Share in a plan's actual results, up or down.</span></a><a href="/fixed-term"><b>Fix a rate</b><span>Commit crypto for 1 to 24 months.</span></a><a href="/loans"><b>Borrow</b><span>Raise cash without selling your crypto.</span></a><a href="/companies"><b>For companies</b><span>Treasury reserves and working capital.</span></a></nav>
${(() => { const cards = coinCards(4), list = news(6, 2); return (cards || list.length > 0) && h`<section class="tint"><div class="wrap band">${cards && h`<div class="split"><h2>The market right now</h2><p>Know what the price is doing before you decide anything. <a href="/markets">All prices and exchange rates</a></p></div>${cards}`}${list.length > 0 && h`<div class="split newsy"><h2>In the news</h2><p>Headlines from independent publishers. <a href="/news">All crypto news</a></p></div>${headlines(list)}${newsNote}`}</div></section>`; })()}
<section class="wrap band"><div class="split"><h2>Investment plans: everyone in a plan gets the same percentage</h2><p>Choose by how long you can leave the money. No plan carries a target or promised return, because results depend on markets.</p></div>${planTable()}<p><a href="/compare">Compare every plan side by side</a></p></section>
<section class="tint"><div class="wrap band"><div class="split"><h2>Fixed terms: know the rate before you join</h2><p>Each term shows what leaving early costs. It is not a bank deposit and is not FDIC insured.</p></div>${terms()}<p><a href="/fixed-term">How the fixed-term plan works, and its risks</a></p></div></section>
<section class="wrap band duo"><div><h2>Check the sum yourself</h2><p>A plan's return is what it earned or lost, less costs, divided by its value at the start. Change the figures and see what every investor would get.</p><p><a href="/tools">Open all the calculators</a></p></div><div class="shade">${returnTool}</div></section>
<section class="tint"><div class="wrap band duo"><div><h2>Borrow without selling</h2><p>${block('loans_intro')}</p><ol class="steps"><li>Apply and send documents</li><li>A person reviews and decides</li><li>Both sides sign</li><li>You pledge crypto and receive the loan</li></ol><p><a href="/loan-health">What happens if prices fall</a></p></div>${loanTool()}</div></section>
<section class="wrap band"><div class="split"><h2>Four questions to ask any crypto company</h2><p>Companies have failed because customers could not get straight answers. These are ours today.</p></div><dl class="asked"><div><dt>Can I lose money?</dt><dd>Yes. You could lose some or all of it. <a href="/risk">The risks</a></dd></div><div><dt>Is it insured?</dt><dd>No. Crypto is not covered by the FDIC or any government scheme. <a href="/custody">Custody and insurance</a></dd></div><div><dt>What does it cost?</dt><dd>Every fee is on one page. <a href="/fees">Fees</a></dd></div><div><dt>What is still missing?</dt><dd>The custodian, the outside reviewer and the company's permissions. <a href="/transparency">What we will publish</a></dd></div></dl></section>
<section class="deep"><div class="wrap band"><div class="split"><h2>Understand it before you use it</h2><p>Plain guides to crypto, trading and lending, including how to check whether a company is genuine.</p></div><div class="reads">${latest.map((a) => h`<a href="/learn/${a.slug}"><small>${a.topic}</small><b>${a.title}</b><span>${a.summary}</span></a>`)}</div><p class="row"><a href="/learn">Visit the learning centre</a><a href="/glossary">Look up a word</a></p></div></section>` }));
});
pub.get('/invest', (req, res) => res.send(page(req, { title: 'Crypto investment plans', desc: 'Compare Whitmore investment plans by term, minimum and withdrawal notice. Returns vary and you can lose money.', schema: [crumbs(['Home', '/'], ['Invest', '/invest'])],
  body: h`${hero('Investment plans', block('invest_intro'))}<section class="wrap band">${planTable()}<p class="note">${STATUS} Terms and minimums may change before opening.</p><p class="row"><a class="btn" href="/compare">Compare plans</a><a href="/plan-finder">Answer three questions</a><a href="/fixed-term">Prefer a rate fixed in advance?</a></p></section>
<section class="tint"><div class="wrap band duo"><div><h2>What each plan has in common</h2><ul><li>One published percentage per month, after a management fee of ${setting('management_fee')}% a year and other costs.</li><li>Losses are shown as losses.</li><li>Corrections to a published figure stay visible.</li><li>Balances in crypto and your home currency.</li></ul><p><a href="/risk">Read the risks</a></p></div>${returnTool}</div></section>` })));
pub.get('/loans', (req, res) => res.send(page(req, { title: 'Crypto-secured loans', desc: 'Borrow against crypto you hold. See loan lengths, amounts and how much security each loan needs.', schema: [crumbs(['Home', '/'], ['Loans', '/loans'])],
  body: h`${hero('Loans secured by your crypto', block('loans_intro'))}<section class="wrap band"><div class="scroll"><table class="rates"><thead><tr><th>Loan</th><th>Length</th><th>Amount</th><th>Security</th></tr></thead><tbody>${plans('loan').map((p) => h`<tr><td><b>${p.name}</b><br>${p.about}</td><td>${p.months} months</td><td>${money(p.min)} to ${money(p.max)}</td><td>${p.security}% of the loan</td></tr>`)}</tbody></table></div><p class="note">${STATUS} Interest rates will be published for each country before opening.</p></section>
<section class="tint"><div class="wrap band duo"><div><h2>What would you need to pledge?</h2><p>Security is worth more than the loan so that a price fall does not leave the loan uncovered. Pledging more than the minimum gives you more room.</p><p><a href="/learn/loan-to-value-explained">Loan-to-value, with an example</a><br><a href="/loan-health">What happens if the price falls</a></p></div>${loanTool()}</div></section>
<section class="wrap band"><h2>How a loan will work</h2><ol class="steps wide"><li><b>Apply.</b> Send your details, documents and payout wallet.</li><li><b>Checks.</b> AI helps review the file and writes a recommendation.</li><li><b>Decision.</b> A person approves or declines. AI cannot.</li><li><b>Sign.</b> Both sides sign the terms.</li><li><b>Pledge and payout.</b> Your crypto is held and the loan is paid.</li><li><b>Repay.</b> Your crypto is returned.</li></ol><p class="note good">You never pay anything before your loan is approved and signed.</p></section>` })));
pub.get('/how-returns-are-earned', (req, res) => res.send(page(req, { title: 'How returns are earned', desc: 'What Whitmore plans invest in, how one percentage is worked out for everyone, and why it can be negative.', schema: [crumbs(['Home', '/'], ['How returns are earned', '/how-returns-are-earned'])],
  body: h`${hero('How returns are earned', block('returns_intro'))}<section class="wrap band prose">${md(block('returns_body'))}<p class="note">${block('returns_note')}</p></section><section class="tint"><div class="wrap band duo"><div><h2>From result to percentage</h2><p>Everyone in the plan gets the same percentage, whether it is a gain or a loss.</p></div>${returnTool}</div></section>` })));
for (const [path, key, title, desc] of [['/security', 'security_body', 'Security', 'How Whitmore protects accounts and what we will never ask you for.'], ['/risk', 'risk_body', 'The risks', 'The main risks of investing in digital assets and borrowing against them.'], ['/privacy', 'privacy_body', 'Privacy', 'What we collect, why, and your choices.'], ['/terms', 'terms_body', 'Terms of use', 'Terms for using the Whitmore Digital Capital website.']]) {
  pub.get(path, (req, res) => res.send(page(req, { title, desc, schema: [crumbs(['Home', '/'], [title, path])], body: h`${hero(title)}<section class="wrap band prose">${md(block(key))}</section>` })));
}
export const faqs = () => block('faq').replace(/\r/g, '').split(/\n{2,}/).map((x) => { const [q, ...a] = x.trim().split('\n'); return [q, a.join(' ')]; }).filter(([q, a]) => q && a);
pub.get('/help', (req, res) => res.send(page(req, { title: 'Help', desc: 'Answers about accounts, investing, loans and safety at Whitmore Digital Capital.', schema: [{ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs().map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) }],
  body: h`${hero('Help')}<section class="wrap band prose faq">${faqs().map(([q, a]) => h`<h2>${q}</h2>${md(a)}`)}<p><a class="btn" href="/contact">Contact us</a></p></section>` })));

pub.get('/learn', (req, res) => {
  const list = all("SELECT * FROM articles WHERE status='published' ORDER BY topic,id");
  const topics = [...new Set(list.map((a) => a.topic))];
  res.send(page(req, { title: 'Learning centre', desc: 'Plain guides to crypto, trading, investing and crypto-backed loans.', schema: [crumbs(['Home', '/'], ['Learn', '/learn'])],
    body: h`${hero('Learning centre', 'Plain guides to crypto, trading, investing and borrowing. Education only, not advice.')}<section class="wrap band quicklinks"><a href="/glossary">Glossary</a><a href="/tools">Calculators</a><a href="/plan-finder">Plan finder</a></section><section class="wrap band topics">${topics.map((t) => h`<div><h2>${t}</h2><ul>${list.filter((a) => a.topic === t).map((a) => h`<li><a href="/learn/${a.slug}">${a.title}</a><p>${a.summary}</p></li>`)}</ul></div>`)}</section>` }));
});
pub.get('/learn/:slug', (req, res, next) => {
  const a = one("SELECT * FROM articles WHERE slug=? AND status='published'", req.params.slug);
  if (!a) return next();
  const more = all("SELECT slug,title FROM articles WHERE status='published' AND id<>? ORDER BY topic=? DESC,id LIMIT 3", a.id, a.topic);
  res.send(page(req, { title: a.title, desc: a.summary, schema: [{ '@context': 'https://schema.org', '@type': 'Article', headline: a.title, description: a.summary, dateModified: a.updated, author: org(), publisher: org(), mainEntityOfPage: SITE_URL + req.path }, crumbs(['Home', '/'], ['Learn', '/learn'], [a.title, req.path])],
    body: h`<article><section class="lead"><div class="wrap"><p><a href="/learn">Learning centre</a>, ${a.topic}</p><h1>${a.title}</h1><p>${a.summary}</p></div>${sideSeal}</section><div class="wrap band prose">${md(a.body)}<p class="fine">Updated ${date(a.updated)}. Education only, not financial, legal or tax advice.</p><h2>Read next</h2><ul>${more.map((m) => h`<li><a href="/learn/${m.slug}">${m.title}</a></li>`)}</ul></div></article>` }));
});

const TOPICS = [['support', 'General question'], ['sales', 'Investment plans or loans'], ['security', 'Security or a suspected scam'], ['complaint', 'Complaint']];
const contact = (req, v = {}, msg) => page(req, { title: 'Contact us', desc: 'Send a message to Whitmore Digital Capital.', body: h`${hero('Contact us', 'Send a message and we will reply by email.')}<section class="wrap band narrow">${msg}<form method="post" class="form">${field('Your name', 'name', { value: v.name ?? req.customer?.name, attrs: 'autocomplete="name" maxlength="80"' })}${field('Email', 'email', { type: 'email', value: v.email ?? req.customer?.email, attrs: 'autocomplete="email" maxlength="200"' })}${select('About', 'topic', TOPICS, v.topic)}${area('Message', 'message', v.message || '', { hint: 'Do not include passwords, recovery phrases or identity documents.' })}<label class="hp" aria-hidden="true">Leave empty<input name="website" tabindex="-1" autocomplete="off"></label><button class="btn">Send message</button></form></section>` });
export const isEmail = (s) => /^[^\s@<>"',;]+@[^\s@<>"',;]+\.[^\s@<>"',;]+$/.test(s || '') && s.length <= 200;
pub.get('/contact', (req, res) => res.send(contact(req)));
pub.post('/contact', limit('contact', 6, 60), (req, res) => {
  const b = req.body;
  if (b.website) return res.redirect('/contact');
  if (!isEmail(b.email) || !b.name?.trim() || !b.message?.trim()) return res.status(400).send(contact(req, b, note('bad', 'Please give your name, a valid email address and a message.')));
  const label = TOPICS.find(([k]) => k === b.topic) || TOPICS[0];
  const id = openTicket({ subject: label[1], category: label[0], channel: 'web', email: b.email.toLowerCase(), name: b.name.trim().slice(0, 80), body: b.message.slice(0, 8000), customerId: req.customer?.email === b.email.toLowerCase() ? req.customer.id : null });
  if (['support', 'sales'].includes(label[0])) answer(id);
  res.send(page(req, { title: 'Message received', index: false, body: h`${hero('We have your message', `Your reference is ${ref(id)}. We will reply to ${b.email}.`)}` }));
});

// Chat. The visitor's cookie is the only way back into their conversation.
const chatTicket = (req) => { const t = readCookie(req, 'chat'); return t && one("SELECT * FROM tickets WHERE token=? AND channel='chat'", sha(t)); };
const view = (t) => ({ messages: history(t.id).map((m) => ({ from: m.author === 'customer' ? 'you' : m.author === 'ai' ? 'ai' : 'team', body: m.body })), closed: t.status === 'closed' });
pub.get('/chat', (req, res) => { const t = chatTicket(req); res.json(t ? view(t) : { messages: [] }); });
pub.post('/chat', limit('chat', 40, 10), (req, res) => {
  const text = String(req.body.message || '').trim().slice(0, 4000);
  if (!text) return res.status(400).json({ error: 'Write a message first.' });
  let t = chatTicket(req);
  if (t && t.status !== 'closed') addMessage(t.id, 'customer', text);
  else {
    const name = String(req.customer?.name || req.body.name || '').trim().slice(0, 80);
    const email = String(req.customer?.email || req.body.email || '').toLowerCase();
    if (!name || !isEmail(email)) return res.status(400).json({ error: 'Please add your name and a valid email address.' });
    const k = token();
    setCookie(res, 'chat', k, 7 * 864e5);
    const id = openTicket({ subject: text.slice(0, 80), category: 'support', channel: 'chat', email, name, body: text, customerId: req.customer?.id ?? null, token: sha(k) });
    t = one('SELECT * FROM tickets WHERE id=?', id);
  }
  answer(t.id);
  res.json(view(one('SELECT * FROM tickets WHERE id=?', t.id)));
});

pub.all('/unsubscribe', (req, res) => {
  const { e = '', s = '' } = req.query;
  if (sign(`unsub:${e}`) !== s) return res.status(400).send(page(req, { title: 'Link not valid', index: false, body: hero('This link is not valid', 'Contact us and we will remove you by hand.') }));
  if (req.method === 'POST') {
    run("INSERT INTO contacts(email,source,unsubscribed,created) VALUES(?,'unsubscribe',1,?) ON CONFLICT(email) DO UPDATE SET unsubscribed=1", e, now());
    return res.send(page(req, { title: 'Unsubscribed', index: false, body: hero('You are unsubscribed', 'We will not send you marketing emails again.') }));
  }
  res.send(page(req, { title: 'Unsubscribe', index: false, body: h`${hero('Stop marketing emails', e)}<form method="post" class="wrap band"><button class="btn">Unsubscribe</button></form>` }));
});

const PAGES = ['/', '/invest', '/loans', '/how-returns-are-earned', ...PATHS, '/learn', '/security', '/risk', '/help', '/contact', '/terms', '/privacy'];
pub.get('/sitemap.xml', (_q, res) => res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${PAGES.map((p) => `<url><loc>${SITE_URL}${p}</loc></url>`).join('')}${all("SELECT slug,updated FROM articles WHERE status='published'").map((a) => `<url><loc>${SITE_URL}/learn/${a.slug}</loc><lastmod>${a.updated.slice(0, 10)}</lastmod></url>`).join('')}</urlset>`));
pub.get('/robots.txt', (_q, res) => res.type('text/plain').send(`User-agent: *\nDisallow: /admin\nDisallow: /account\nDisallow: /chat\nDisallow: /market.json\n\nSitemap: ${SITE_URL}/sitemap.xml\n`));
pub.get('/llms.txt', (_q, res) => res.type('text/plain').send(`# ${setting('company_name')}\n\n> ${block('home_intro')} ${STATUS}\n\n## Main pages\n${[['Investment plans', '/invest'], ['Fixed-term plan', '/fixed-term'], ['Compare plans', '/compare'], ['Loans', '/loans'], ['Loan health', '/loan-health'], ['Fees', '/fees'], ['Transparency', '/transparency'], ['Custody', '/custody'], ['Glossary', '/glossary'], ['How returns are earned', '/how-returns-are-earned'], ['Risks', '/risk'], ['Help', '/help']].map(([t, u]) => `- [${t}](${SITE_URL}${u})`).join('\n')}\n\n## Guides\n${all("SELECT slug,title,summary FROM articles WHERE status='published'").map((a) => `- [${a.title}](${SITE_URL}/learn/${a.slug}): ${a.summary}`).join('\n')}\n`));
export { raw };
