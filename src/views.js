import { h, raw, esc } from './html.js';
import { mark, sideSeal, icon, brand } from './art.js';
import { asset } from './assets.js';
import { appHead, siteTabs } from './app-shell.js';
import { openStatus } from './opening.js';
import { setting } from './db.js';
import { SITE_URL } from './env.js';
import { humanBox, humanOn } from './human.js';
import { alternates, address, notice, languageMenu, languageScript, readyIn } from './i18n/index.js';

// Each entry: address, name, and the few words shown under it in the menu.
export const NAV = [
  ['Invest', [['/investment-options', 'Ways to invest', 'Every option, compared'], ['/invest', 'Investment plans', 'Four plans, by length'], ['/fixed-term', 'Fixed-term plan', 'A rate known at the start'], ['/compare', 'Compare plans', 'Side by side'], ['/plan-finder', 'Plan finder', 'Three questions'], ['/how-returns-are-earned', 'How returns are earned', 'And how they are lost'], ['/how-it-works', 'How it works', 'From sign-up to withdrawal'], ['/deposits-and-withdrawals', 'Deposits and withdrawals', 'Money in, money out']]],
  ['Borrow', [['/loans', 'Loans', 'Amounts, lengths, calculator'], ['/how-borrowing-works', 'How borrowing works', 'Documents to repayment'], ['/loan-health', 'Loan health', 'What a price fall does'], ['/learn/borrow-or-sell', 'Borrow or sell?', 'The two compared']]],
  ['Companies', '/companies'],
  ['Learn', [['/learn', 'Guides', 'Crypto in plain words'], ['/answers', 'Questions answered', 'Short, clear answers'], ['/help', 'Help', 'About Whitmore, by topic'], ['/tools', 'Calculators', 'Returns, terms, loans'], ['/glossary', 'Glossary', 'Look up a word'], ['/markets', 'Prices and rates', 'Live market prices'], ['/news', 'Crypto news', 'From other publishers'], ['/tax', 'Tax and records', 'What to write down'], ['/app', 'Get the app', 'iPhone, Android, computer']]],
  ['Trust', [['/about', 'About Whitmore', 'Who we are, what we do'], ['/opening', 'What you can use today', 'And how to begin'], ['/transparency', 'Transparency', 'What we publish'], ['/custody', 'Custody', 'Who holds your crypto'], ['/security', 'Security', 'How accounts are protected'], ['/avoid-scams', 'Avoid scams', 'Is it really us?'], ['/risk', 'The risks', 'How you could lose money'], ['/fees', 'Fees', 'All on one page'], ['/assets', 'Coins and networks', 'And how we choose'], ['/how-we-use-ai', 'How we use AI', 'And where it stops'], ['/who-can-join', 'Who can join', 'Who we can accept'], ['/countries', 'Country by country', 'Local crypto rules'], ['/identity-checks', 'Identity checks', 'What to have ready']]],
];
const GROUP = new Map(NAV.flatMap(([t, u]) => (typeof u === 'string' ? [] : u.map(([l]) => [l, t]))));
const TRUST = NAV.find(([t]) => t === 'Trust'), FIXED_TRUST = [...TRUST[1]];
/** Adds pages to the Trust menu, after the first entry. Called again whenever one of them appears or goes. */
export function trustMenu(list) { TRUST[1] = [FIXED_TRUST[0], ...list, ...FIXED_TRUST.slice(1)]; for (const [l] of list) GROUP.set(l, 'Trust'); }
const FOOT = [
  ['Invest and borrow', [['/investment-options', 'Ways to invest'], ['/invest', 'Investment plans'], ['/fixed-term', 'Fixed-term plan'], ['/compare', 'Compare plans'], ['/loans', 'Loans'], ['/how-borrowing-works', 'How borrowing works'], ['/companies', 'For companies'], ['/fees', 'Fees']]],
  ['Learn', [['/learn', 'Guides'], ['/answers', 'Questions answered'], ['/glossary', 'Glossary'], ['/tools', 'Calculators'], ['/markets', 'Crypto prices'], ['/news', 'Crypto news'], ['/webinars', 'Webinars'], ['/tax', 'Tax and records']]],
  ['Trust', [['/about', 'About Whitmore'], ['/opening', 'What you can use today'], ['/transparency', 'Transparency'], ['/custody', 'Custody'], ['/security', 'Security'], ['/avoid-scams', 'Avoid scams'], ['/reviews', 'Reviews'], ['/how-we-use-ai', 'How we use AI']]],
  ['Support', [['/help', 'Help'], ['/contact', 'Contact us'], ['/complaints', 'Complaints'], ['/status', 'Service status'], ['/app', 'Get the app'], ['/who-can-join', 'Who can join'], ['/countries', 'Countries'], ['/press', 'Press'], ['/site-map', 'Site map']]],
  ['Legal', [['/terms', 'Terms'], ['/privacy', 'Privacy'], ['/cookies', 'Cookies'], ['/risk', 'Risk'], ['/disclosures', 'Disclosures'], ['/aml-policy', 'Financial crime'], ['/accessibility', 'Accessibility'], ['/legal', 'All legal pages']]],
];
/** Links in the footer that show only while their page has something to read. */
const FILLED = new Map();
export const showWhen = (path, f) => FILLED.set(path, f);
const here = (req, u) => raw(req.path === u || (u === '/learn' && req.path.startsWith('/learn/')) ? 'aria-current="page"' : '');
const socials = () => setting('socials').split('\n').map((l) => l.split('|').map((x) => x.trim())).filter(([n, u]) => n && /^https:\/\/\S+$/.test(u || ''));
export const consent = (words) => h`<label class="check"><input type="checkbox" name="agree" required> <span>${words}</span></label>`;
export const signup = (req) => h`<form method="post" action="/newsletter" class="signup"><label>Email<input name="email" type="email" required autocomplete="email" maxlength="200"></label><button class="btn light">Subscribe</button>${consent(h`I agree to receive the newsletter by email and accept the <a href="/privacy">privacy notice</a> and <a href="/terms">terms</a>. I can leave at any time.`)}<label class="hp" aria-hidden="true">Leave empty<input name="website" tabindex="-1" autocomplete="off"></label>${humanBox({ late: true, req })}</form>`;
/** The trail above a page title. `hero` leaves a mark in the page, and the trail is put there once the address is known. */
const TRAIL = '<!--trail-->';
const trail = (req, title) => { const p = req.path, up = p.startsWith('/learn/') ? ['/learn', 'Guides'] : p.startsWith('/answers/') ? ['/answers', 'Questions answered'] : p.startsWith('/countries/') ? ['/countries', 'Countries'] : p.startsWith('/invest/') ? ['/invest', 'Investment plans'] : p.startsWith('/loans/') ? ['/loans', 'Loans'] : null; return h`<nav class="trail" aria-label="You are here"><a href="/">Home</a>${GROUP.get(p) && h`<span>${GROUP.get(p)}</span>`}${up && h`<a href="${up[0]}">${up[1]}</a>`}<span aria-current="page">${title}</span></nav>`.toString(); };
const ld = (o) => raw(`<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`);

/** The messaging apps that are connected and set to show on the website, under Messaging apps in admin. */
export const appLinks = () => [
  setting('whatsapp_number') && setting('whatsapp_public') === '1' && { key: 'whatsapp', name: 'WhatsApp', id: setting('whatsapp_number'), url: `https://wa.me/${setting('whatsapp_number').replace(/\D/g, '')}` },
  setting('telegram_bot') && setting('telegram_public') === '1' && { key: 'telegram', name: 'Telegram', id: `@${setting('telegram_bot')}`, url: `https://t.me/${setting('telegram_bot')}` },
].filter(Boolean);
const appIcons = (cls) => { const l = appLinks(); return l.length > 0 && h`<div class="${cls}">${l.map((a) => h`<a href="${a.url}" rel="noopener" target="_blank" aria-label="Chat with us on ${a.name}" title="Chat with us on ${a.name}">${brand(a.key)}</a>`)}</div>`; };

/** The chat window. It works on the public website and inside the customer's account. */
export const chatWindow = (req) => h`<link rel="stylesheet" href="${asset('chat.css')}">${appIcons('chat-apps')}<button id="chat-open" class="chat-open" aria-expanded="false" aria-controls="chat" aria-label="Chat with us"><span class="talks">${icon('chat')}</span><span class="shut">${icon('x')}</span><i hidden></i></button>
<section id="chat" class="chat" hidden aria-label="Chat"><header class="chat-head"><span class="face" id="chat-face">${mark}</span><template id="chat-mark">${mark}</template><div><b id="chat-title">Whitmore</b><small id="chat-sub"></small></div><details class="chat-menu" hidden><summary aria-label="Chat options">${icon('dots')}</summary><div><button type="button" id="chat-person">Ask for a person</button><button type="button" id="chat-end">End this chat</button></div></details><button type="button" id="chat-close" aria-label="Close the chat window">${icon('x')}</button></header>
<div id="chat-log" role="log" aria-live="polite" tabindex="0" aria-label="Messages"></div><form id="chat-form"><p class="oops" role="alert" hidden></p><button type="button" id="chat-new" hidden>Start a new chat</button>${humanOn() && !req.customer && h`<span class="human" id="chat-human" data-key="${setting('turnstile_site')}" hidden></span>`}<div><textarea name="message" rows="1" maxlength="4000" aria-label="Message" placeholder="Write a message"></textarea><button class="go" aria-label="Send">${icon('send')}</button></div><p>Never share passwords or recovery phrases. ${humanOn() && 'Cloudflare checks that new visitors are people. '}By chatting you accept our <a href="/terms">terms</a> and <a href="/privacy">privacy notice</a>.</p></form></section><script src="${asset('chat.js')}" type="module"></script>`;

export function page(req, { title, desc = '', body, schema = [], index = true, cls = '', chat = true, type = 'website' }) {
  const at = req.path.replace(/(.)\/+$/, '$1'), url = SITE_URL + address(req.lang, at);
  // A page that is still mostly in English is not offered to search engines in another language.
  if (index && req.lang && !readyIn(req.path, body).includes(req.lang)) index = false;
  const mixed = cls !== 'admin' && notice(req, body);
  const name = setting('company_name');
  const full = title === name ? `${name} | Crypto investment plans and crypto-backed loans` : `${title} | ${name}`;
  return h`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${full}</title>
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="description" content="${desc}">
${index ? h`<link rel="canonical" href="${url}">${raw(alternates(at, body))}<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1">${setting('google_tag') && h`<meta name="google-site-verification" content="${setting('google_tag')}">`}${setting('bing_tag') && h`<meta name="msvalidate.01" content="${setting('bing_tag')}">`}` : raw('<meta name="robots" content="noindex">')}
<meta property="og:title" content="${title}"><meta property="og:description" content="${desc}"><meta property="og:url" content="${url}"><meta property="og:type" content="${type}"><meta property="og:site_name" content="${name}">${!req.lang && raw('<meta property="og:locale" content="en_US">')}
<meta property="og:image" content="${SITE_URL}/icons/share.png"><meta property="og:image:alt" content="${name}"><meta name="twitter:card" content="summary_large_image"><meta name="theme-color" content="#05292c">
<link rel="icon" href="/icons/icon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/icons/icon-180.png"><link rel="manifest" href="/manifest.webmanifest">${appHead}
<link rel="preload" href="/fonts/newsreader-500.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="${asset('site.css')}">${cls !== 'admin' && h`<link rel="stylesheet" href="${asset('app.css')}">`}
${cls !== 'admin' && languageScript(req, asset)}${schema.map(ld)}</head><body class="${cls === 'admin' ? cls : `${cls} shine s${setting('shine')}`}"><a class="skip" href="#main">Skip to content</a>
<header class="top"><a class="brand" href="/" aria-label="${name}, home">${mark}<span>Whitmore <small>Digital Capital</small></span></a>
<button class="menu" aria-expanded="false" aria-controls="nav">Menu</button>
<nav id="nav" aria-label="Main">${cls === 'admin' ? h`<a href="/">View the site</a>` : NAV.map(([t, u]) => (typeof u === 'string' ? h`<a href="${u}" ${here(req, u)}>${t}</a>` : h`<details name="nav"><summary>${t}</summary><div class="${u.length > 9 ? 'three' : u.length > 5 ? 'two' : ''}">${u.map(([l, n, d]) => h`<a href="${l}" ${here(req, l)}><b>${n}</b><small>${d}</small></a>`)}</div></details>`))}
${cls !== 'admin' && h`<a class="find-link" href="/search" ${here(req, '/search')}><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="8.500" cy="8.500" r="5.500"/><path d="M13 13l5 5"/></svg><span>Search</span></a>${languageMenu(req)}<a class="btn small" href="${req.customer ? '/account' : '/login'}">${req.customer ? 'My account' : 'Log in'}</a>`}</nav></header>
${mixed && h`<p class="lang-note"><span>${mixed}</span> <a href="${req.path}" hreflang="en">Read it in English</a></p>`}<main id="main">${body}</main>
${cls !== 'admin' && h`<footer><div class="wrap news-in"><div><h2>The Whitmore newsletter</h2><p>New guides, new pages and news about our services. No price tips. After a short welcome, no more than two emails a month.</p></div>${signup(req)}</div>
<div class="wrap foot"><div><a class="brand" href="/">${mark}<span>Whitmore <small>Digital Capital</small></span></a><p>${openStatus()}</p><p class="row"><button class="linkish" id="install" hidden>Install the app</button>${socials().map(([n, u]) => h`<a href="${u}" rel="noopener me" target="_blank">${n}</a>`)}</p>${appIcons('foot-apps')}</div>
${FOOT.map(([t, u]) => h`<nav aria-label="${t}"><b>${t}</b>${u.filter(([l]) => FILLED.get(l)?.() ?? true).map(([l, n]) => h`<a href="${l}">${n}</a>`)}</nav>`)}</div>
<div class="wrap fine"><p>Digital assets are volatile and you may lose some or all of your money. Crypto assets and investments are not bank deposits and are not FDIC insured. Nothing on this website is an offer or personal advice.</p><p>&copy; ${new Date().getUTCFullYear()} ${setting('legal_name') || name}. <a href="#main">Back to top</a></p></div></footer>
<aside class="cookie" id="cookie" aria-label="Cookies" hidden><p><b>Only the cookies we need.</b> They keep you logged in and let you return to a chat. No tracking or advertising. <a href="/cookies">Cookies</a></p><button class="btn small">Got it</button></aside>`}
${chat && chatWindow(req)}${req.customer && cls !== 'admin' && siteTabs()}
<script src="${asset('site.js')}" type="module"></script>${cls !== 'admin' && h`<script src="${asset('app.js')}" type="module"></script>`}${humanOn() && !req.customer && h`<script src="${asset('human.js')}" type="module"></script>`}${cls !== 'admin' && h`<script src="${asset('shine.js')}" type="module"></script>`}</body></html>`.toString().replace(TRAIL, () => (index ? trail(req, title) : ''));
}

export const note = (kind, text) => text && h`<p class="note ${kind}" role="${kind === 'bad' ? 'alert' : 'status'}">${text}</p>`;
export const hero = (title, intro) => h`<section class="lead"><div class="wrap">${raw(TRAIL)}<h1>${title}</h1>${intro && h`<p>${intro}</p>`}</div>${sideSeal}</section>`;
export const field = (label, name, o = {}) => h`<label>${label}${o.hint && h`<small>${o.hint}</small>`}<input name="${name}" type="${o.type || 'text'}" value="${o.value ?? ''}" ${raw(o.optional ? '' : 'required')} ${raw(o.attrs || '')}></label>`;
export const area = (label, name, value, o = {}) => h`<label>${label}${o.hint && h`<small>${o.hint}</small>`}<textarea name="${name}" rows="${o.rows || 5}" ${raw(o.optional ? '' : 'required')} ${o.rich !== undefined && h`data-rich="${o.rich}"`}>${value}</textarea></label>`;
export const select = (label, name, options, value, hint) => h`<label>${label}${hint && h`<small>${hint}</small>`}<select name="${name}">${options.map(([v, t]) => h`<option value="${v}" ${raw(String(v) === String(value) ? 'selected' : '')}>${t}</option>`)}</select></label>`;
export { esc, asset };
