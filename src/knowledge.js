/** Pages written to be found and quoted: questions with short answers, one page for each country, the people who write and check guides, and the press page. */
import { Router } from 'express';
import { h, md, date, anchor } from './html.js';
import { page, hero } from './views.js';
import { all, one, block, plans, setting } from './db.js';
import { SITE_URL } from './env.js';
import { CURRENCIES } from './defaults.js';
import { openStatus, siteOpen } from './opening.js';
import { add, addSource, crumbs, doc, related, openCountries } from './pages.js';
import { fx } from './market.js';
import { CHECKED, STANCES, RULES, CURRENCY, currencyName, name, plainName, slugOf, bySlug, regionOf } from './countries.js';

export const knowledge = Router();
const publisher = () => ({ '@type': 'Organization', name: setting('company_name'), url: SITE_URL });
const words = (s) => s.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\*\*/g, '');

// ---- People who write and check guides. Nobody is shown until the team adds a real person.
const writer = (id) => (id ? one('SELECT * FROM writers WHERE id=? AND visible=1', id) : null);
export const profileLinks = (w) => w.links.split('\n').map((x) => x.trim()).filter((x) => /^https:\/\/\S+$/.test(x));
const person = (w) => ({ '@type': 'Person', name: w.name, jobTitle: w.title, url: `${SITE_URL}/authors/${w.slug}`, sameAs: profileLinks(w).length ? profileLinks(w) : undefined });
/** The author and reviewer of a guide or an answer. A reviewer counts only for the exact text they checked. */
const people = (a) => ({ author: writer(a.author_id), reviewer: a.reviewed ? writer(a.reviewer_id) : null });
/** Added to the page's data for search engines. */
export function credit(a, url) {
  const { author, reviewer } = people(a);
  return { ...(author && { author: person(author) }), ...(reviewer && { mainEntityOfPage: { '@type': 'WebPage', '@id': url, reviewedBy: person(reviewer), lastReviewed: a.reviewed } }) };
}
export function byline(a) {
  const { author, reviewer } = people(a), who = (w) => h`<a href="/authors/${w.slug}" rel="author">${w.name}</a>, ${w.title}`;
  return (author || reviewer) && h`<div class="wrap byline">${author && h`<p>Written by ${who(author)}</p>`}${reviewer && h`<p>Checked by ${who(reviewer)}, on ${date(a.reviewed)}</p>`}</div>`;
}
knowledge.get('/authors/:slug', (req, res, next) => {
  const w = one('SELECT * FROM writers WHERE slug=? AND visible=1', req.params.slug);
  if (!w) return next();
  const work = (col, extra = '') => [...all(`SELECT slug,title,summary FROM articles WHERE status='published' AND ${col}=? ${extra} ORDER BY id`, w.id).map((a) => [`/learn/${a.slug}`, a.title, a.summary]), ...all(`SELECT slug,question,short FROM answers WHERE status='published' AND ${col}=? ${extra} ORDER BY id`, w.id).map((a) => [`/answers/${a.slug}`, a.question, a.short])];
  const list = (title, l) => l.length > 0 && h`<h2>${title}</h2><ul class="results">${l.map(([u, t, d]) => h`<li><a href="${u}">${t}</a><p>${d}</p></li>`)}</ul>`;
  res.send(page(req, { title: w.name, desc: `${w.name}, ${w.title}. ${words(w.about).slice(0, 140)}`, type: 'profile', schema: [{ '@context': 'https://schema.org', '@type': 'ProfilePage', mainEntity: { ...person(w), description: words(w.about), hasCredential: w.qualifications.split('\n').filter(Boolean).map((q) => ({ '@type': 'EducationalOccupationalCredential', name: q.trim() })) } }, crumbs(['Home', '/'], [w.name, req.path])],
    body: h`${hero(w.name, w.title)}<section class="wrap band prose">${md(w.about)}<h2>Qualifications</h2><ul>${w.qualifications.split('\n').filter((q) => q.trim()).map((q) => h`<li>${q}</li>`)}</ul>${profileLinks(w).length > 0 && h`<h2>Elsewhere</h2><ul>${profileLinks(w).map((u) => h`<li><a href="${u}" rel="noopener me" target="_blank">${new URL(u).hostname.replace(/^www\./, '')}</a></li>`)}</ul>`}${list('Written', work('author_id'))}${list('Checked', work('reviewer_id', 'AND reviewed IS NOT NULL'))}</section>` }));
});

// ---- Questions
const answers = () => all("SELECT * FROM answers WHERE status='published' ORDER BY topic,id");
add('/answers', 'Questions answered', 'Clear, short answers to common questions about crypto loans, investment plans, safety and tax, with the full explanation behind each one.', () => {
  const groups = Object.entries(Object.groupBy(answers(), (a) => a.topic));
  return h`${hero('Questions answered', block('answers_intro'))}<section class="wrap band"><nav class="chips" aria-label="Topics">${groups.map(([t]) => h`<a href="#${anchor(t)}">${t}</a>`)}</nav></section><section class="wrap band topics">${groups.map(([t, l]) => h`<div><h2 id="${anchor(t)}">${t}</h2><ul>${l.map((a) => h`<li><a href="/answers/${a.slug}">${a.question}</a><p>${a.short}</p></li>`)}</ul></div>`)}</section><section class="tint"><div class="wrap band"><p>Questions about your account or our plans are on the <a href="/help">help page</a>.</p></div></section>`;
});
knowledge.get('/answers/:slug', (req, res, next) => {
  const a = one("SELECT * FROM answers WHERE slug=? AND status='published'", req.params.slug);
  if (!a) return next();
  const c = credit(a, SITE_URL + req.path), more = [...a.related.split(/,\s*/).filter(Boolean), ...all("SELECT slug FROM answers WHERE status='published' AND id<>? AND topic=? ORDER BY id LIMIT 3", a.id, a.topic).map((x) => `/answers/${x.slug}`)];
  res.send(page(req, { title: a.question, desc: a.short, type: 'article', schema: [{ '@context': 'https://schema.org', '@type': 'FAQPage', url: SITE_URL + req.path, inLanguage: 'en', dateModified: a.updated, datePublished: a.published || undefined, publisher: publisher(), ...(c.author && { author: c.author }), ...(c.mainEntityOfPage && { reviewedBy: c.mainEntityOfPage.reviewedBy, lastReviewed: a.reviewed }), mainEntity: [{ '@type': 'Question', name: a.question, acceptedAnswer: { '@type': 'Answer', text: words(a.short) } }] }, crumbs(['Home', '/'], ['Questions answered', '/answers'], [a.question, req.path])],
    body: h`<article>${hero(a.question)}<section class="wrap band short"><p class="note"><b>Short answer.</b> ${a.short}</p>${byline(a)}</section>${doc(a.body, h`<p class="fine">Updated ${date(a.updated)}. Education only, not financial, legal or tax advice.</p>`)}</article>${related(more)}` }));
});

// ---- Countries
/** What a country page says about local rules: the team's own words if there are any, or what the site came with. */
export function rulesFor(c) {
  const own = one('SELECT * FROM country_notes WHERE code=?', c);
  if (own) return { ...own, own: true, sources: own.sources.split('\n').map((l) => l.split('|').map((x) => x.trim())).filter(([n, u]) => n && /^https:\/\/\S+$/.test(u || '')) };
  return RULES[c] ? { ...RULES[c], checked: CHECKED } : null;
}
const isOpen = (c) => Object.values(openCountries()).flat().includes(c);
/** Search engines get only pages with checked local facts, and never a page for a country where crypto services are not allowed. */
const offered = (r) => !!r && r.stance !== 'barred';

const titleOf = (c) => `Crypto rules in ${name(c)}`;
const descOf = (c, r) => (!r ? `What Whitmore offers in ${name(c)} today, and how to check a crypto company there.` : r.stance === 'barred' ? `Crypto services are banned or not permitted in ${name(c)}. What the rules say.` : `Who regulates crypto in ${name(c)}, how to check a company there, and what Whitmore offers today.`);
const amount = (n, code) => new Intl.NumberFormat('en-US', { style: 'currency', currency: code, maximumFractionDigits: 0 }).format(n);
const ask = (c, r) => [
  [`Can I invest or borrow with Whitmore in ${name(c)}?`, `${siteOpen() ? (r?.stance === 'barred' ? 'No.' : openStatus()) : 'Not today. Whitmore is not open for investments, deposits or loans in any country.'} ${r?.stance === 'barred' ? `The rules in ${name(c)} do not allow crypto services to the public, so do not expect a service there while that is the case.` : `Services ${siteOpen() ? '' : 'will '}open country by country, after local rules have been checked. Some may never be available in ${name(c)}.${siteOpen() ? ' Your account shows what you can use.' : ''}`}`],
  [`Does Whitmore have a licence in ${name(c)}?`, `Whitmore does not claim a licence, registration or approval in ${name(c)}. If that changes, the details will be on the [transparency page](/transparency), and you should compare them with the public register before you rely on them.`],
  [`Is crypto protected by a government scheme in ${name(c)}?`, 'Do not count on it. Deposit protection is made for ordinary money in banks. Nothing at Whitmore is covered by a government scheme, and you could lose some or all of what you invest.'],
];
const checks = (c, r) => `## How to check a crypto company in ${name(c)}

1. Get its full legal name and the country where it is registered.
2. ${r && !/^Not /.test(r.regulator) ? `Look for it in the public register or list of the ${r.regulator.replace(/^the /i, '')}. Type the address of the regulator yourself.` : 'Find the financial regulator or central bank through the official website of the government, and look for the company there.'}
3. Compare the website and contact details with the ones you were given.
4. Check that the permission covers the service you want. Money laundering registration is not permission to sell investments.
5. Do not pay to have money released, and never share a recovery phrase.

[The full checklist, with registers in several countries](/learn/check-a-company)`;
const text = (c, r) => [`## The rules in ${name(c)}`, r ? r.rules : `We have not checked the local rules in ${name(c)} yet, so this page does not describe them. Ask the financial regulator or the central bank before you use any crypto service there, including ours${siteOpen() ? '' : ' when it opens'}.`, r?.stance === 'barred' ? '' : checks(c, r)].filter(Boolean).join('\n\n');

add('/countries', 'Country by country', 'Who regulates crypto in each country, how to check a company there, and what Whitmore offers today.', () => h`${hero('Crypto rules, country by country', block('countries_intro'))}<section class="wrap band"><p class="note">${openStatus()} A page about a country does not mean that a service is available or permitted there.</p><div class="lands">${Object.entries(openCountries()).map(([r, l]) => h`<div><h2>${r}</h2><ul class="countries">${l.map((c) => [plainName(c), c, rulesFor(c)]).sort((a, b) => a[0].localeCompare(b[0])).map(([n, c, x]) => h`<li><a href="/countries/${slugOf(c)}">${n}</a><small>${x ? STANCES[x.stance] : 'Not checked yet'}</small></li>`)}</ul></div>`)}</div></section>${related(['/who-can-join', '/learn/check-a-company', '/tax', '/avoid-scams'])}`);
knowledge.get('/countries/:slug', (req, res, next) => {
  const c = bySlug.get(req.params.slug);
  if (!c || !isOpen(c)) return next();
  const r = rulesFor(c), rate = fx()?.perUsd[CURRENCY[c]], qa = ask(c, r), cur = CURRENCY[c], least = Math.min(...plans('invest').map((p) => p.minimum));
  const facts = [['Crypto rules', r ? STANCES[r.stance] : 'Not checked yet'], ['Regulator', r?.regulator], ['Money', currencyName(c)], ['Account balances', CURRENCIES.includes(cur) ? `Can be shown in ${cur}` : 'Shown in another currency, such as USD']].filter(([, v]) => v);
  const near = openCountries()[regionOf(c)].filter((x) => x !== c && offered(rulesFor(x))).sort((a, b) => (plainName(a) < plainName(c)) - (plainName(b) < plainName(c)) || plainName(a).localeCompare(plainName(b))).slice(0, 6);
  res.send(page(req, { title: titleOf(c), desc: descOf(c, r), index: offered(r), schema: [{ '@context': 'https://schema.org', '@type': 'WebPage', name: titleOf(c), url: SITE_URL + req.path, inLanguage: 'en', about: { '@type': 'Country', name: plainName(c) }, publisher: publisher(), lastReviewed: r?.checked, citation: r?.sources.map(([, u]) => u) }, { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: qa.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: words(a) } })) }, crumbs(['Home', '/'], ['Countries', '/countries'], [plainName(c), req.path])],
    body: h`${hero(titleOf(c), descOf(c, r))}<section class="wrap band"><dl class="factbar">${facts.map(([t, d]) => h`<div><dt>${t}</dt><dd>${d}</dd></div>`)}</dl><p class="note ${r?.stance === 'barred' ? 'warn' : ''}">${siteOpen() ? (r?.stance === 'barred' ? h`<b>Do not expect a service from Whitmore in ${name(c)}.</b> The rules there do not allow it.` : openStatus()) : h`<b>Whitmore is not open in ${name(c)}.</b> It accepts no investments, deposits or loans in any country today, and does not claim a licence in ${name(c)}.`}${siteOpen() && ` Whitmore does not claim a licence in ${name(c)}.`}</p></section>
${doc(text(c, r), r && h`<h3>Where this comes from</h3><ul>${r.sources.map(([n, u]) => h`<li><a href="${u}" rel="noopener" target="_blank">${n}</a></li>`)}</ul><p class="fine">Checked ${date(r.checked)}. Rules change, so confirm them with the regulator. General information, not legal advice.</p>`)}
${rate > 0 && cur !== 'USD' && r?.stance !== 'barred' && h`<section class="tint"><div class="wrap band duo"><div><h2>Our ${siteOpen() ? 'smallest amount' : 'planned minimum'} in ${cur}</h2><p>Plans are priced in US dollars. A change in the exchange rate alone can raise or lower your result at home.</p></div><div class="tool"><p class="answer"><b>${amount(least * rate, cur)}</b><span>is about ${amount(least, 'USD')}, the smallest ${siteOpen() ? '' : 'planned '}amount.</span></p><p class="fine">European Central Bank rate of ${date(fx().day)}.${siteOpen() ? '' : ' Nothing can be invested yet.'}</p></div></div></section>`}
<section class="wrap band duo top-align"><div><h2>Questions from ${name(c)}</h2><p>See also <a href="/who-can-join">who can join</a> and <a href="/tax">tax and records</a>.</p></div><div class="qa">${qa.map(([q, a]) => h`<details><summary>${q}</summary>${md(a)}</details>`)}</div></section>
${near.length > 0 && h`<section class="tint"><div class="wrap band"><h2>Other countries in ${regionOf(c) === 'Americas' ? 'the Americas' : regionOf(c)}</h2><p class="chips">${near.map((x) => h`<a href="/countries/${slugOf(x)}">${plainName(x)}</a>`)}</p><p><a href="/countries">All countries</a></p></div></section>`}` }));
});

// ---- Press
/** Directory and profile pages that the team marked as live. They tell search engines that these profiles are ours. */
export const listed = () => all("SELECT url FROM listings WHERE status='live' ORDER BY id").map((l) => l.url).filter((u) => /^https:\/\/\S+$/.test(u));
add('/press', 'Press', 'Facts, descriptions and logos for journalists and directories that write about Whitmore Digital Capital.', () => h`${hero('For journalists and directories', 'Facts you can check, wording you can use, and our logo.')}${doc(block('press_body'))}<section class="tint"><div class="wrap band"><h2>Logo</h2><ul class="logos">${[['icon.svg', 'Symbol, SVG'], ['icon-512.png', 'Symbol, PNG, 512 pixels'], ['share.png', 'Name and symbol, PNG']].map(([f, t]) => h`<li><img src="/icons/${f}" alt="" width="160" height="160" loading="lazy"><a href="/icons/${f}" download>${t}</a></li>`)}</ul><h2>Contact</h2><p>Send your question and your deadline from the <a href="/contact">contact page</a>.</p></div></section>`);

addSource(() => [
  ...answers().map((a) => ({ path: `/answers/${a.slug}`, kind: 'Question', group: 'Questions', title: a.question, desc: a.short, text: a.body, day: a.updated.slice(0, 10) })),
  ...Object.values(openCountries()).flat().map((c) => { const r = rulesFor(c); return { path: `/countries/${slugOf(c)}`, kind: 'Country', group: 'Countries', title: titleOf(c), desc: descOf(c, r), text: `${text(c, r)}\n\n${ask(c, r).map(([q, a]) => `${q}\n${a}`).join('\n\n')}`, day: r?.checked.slice(0, 10), index: offered(r) }; }).sort((a, b) => a.title.localeCompare(b.title)),
  ...all('SELECT * FROM writers WHERE visible=1').map((w) => ({ path: `/authors/${w.slug}`, kind: 'Person', group: 'People', title: w.name, desc: `${w.name}, ${w.title}.`, text: w.about })),
]);

