import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { h, raw, esc } from './html.js';
import { mark, sideSeal } from './art.js';
import { STATUS } from './defaults.js';
import { setting } from './db.js';
import { SITE_URL } from './env.js';

const NAV = [
  ['Invest', [['/invest', 'Investment plans'], ['/fixed-term', 'Fixed-term plan'], ['/compare', 'Compare plans'], ['/plan-finder', 'Plan finder'], ['/how-returns-are-earned', 'How returns are earned']]],
  ['Borrow', [['/loans', 'Loans'], ['/loan-health', 'Loan health']]],
  ['Markets', [['/markets', 'Prices and rates'], ['/news', 'Crypto news']]],
  ['Companies', '/companies'],
  ['Learn', [['/learn', 'Guides'], ['/glossary', 'Glossary'], ['/tools', 'Calculators'], ['/help', 'Help']]],
  ['Trust', [['/transparency', 'Transparency'], ['/custody', 'Custody'], ['/security', 'Security'], ['/fees', 'Fees'], ['/assets', 'Supported assets'], ['/risk', 'The risks'], ['/about', 'About Whitmore']]],
];
const V = createHash('sha256').update(fs.readFileSync(new URL('../public/site.css', import.meta.url))).update(fs.readFileSync(new URL('../public/site.js', import.meta.url))).update(fs.readFileSync(new URL('../public/shine.js', import.meta.url))).digest('hex').slice(0, 8);
const here = (req, u) => raw(req.path === u || (u === '/learn' && req.path.startsWith('/learn/')) ? 'aria-current="page"' : '');
const ld = (o) => raw(`<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`);

export function page(req, { title, desc = '', body, schema = [], index = true, cls = '', chat = true }) {
  const url = SITE_URL + req.path;
  const name = setting('company_name');
  const full = title === name ? name : `${title} | ${name}`;
  return h`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${full}</title>
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="${desc}">
${index ? h`<link rel="canonical" href="${url}">` : raw('<meta name="robots" content="noindex">')}
<meta property="og:title" content="${title}"><meta property="og:description" content="${desc}"><meta property="og:url" content="${url}"><meta property="og:type" content="website">
<meta property="og:image" content="${SITE_URL}/icons/share.png"><meta name="twitter:card" content="summary_large_image"><meta name="theme-color" content="#05292c">
<link rel="icon" href="/icons/icon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/icons/icon-180.png"><link rel="manifest" href="/manifest.webmanifest">
<link rel="preload" href="/fonts/newsreader.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="/site.css?v=${V}">
${schema.map(ld)}</head><body class="${cls === 'admin' ? cls : `${cls} shine s${setting('shine')}`}"><a class="skip" href="#main">Skip to content</a>
${cls !== 'admin' && h`<p class="status">${STATUS}</p>`}
<header class="top"><a class="brand" href="/" aria-label="${name}, home">${mark}<span>Whitmore <small>Digital Capital</small></span></a>
<button class="menu" aria-expanded="false" aria-controls="nav">Menu</button>
<nav id="nav" aria-label="Main">${cls === 'admin' ? h`<a href="/">View the site</a>` : NAV.map(([t, u]) => (typeof u === 'string' ? h`<a href="${u}" ${here(req, u)}>${t}</a>` : h`<details name="nav"><summary>${t}</summary><div>${u.map(([l, n]) => h`<a href="${l}" ${here(req, l)}>${n}</a>`)}</div></details>`))}
${cls !== 'admin' && h`<a class="btn small" href="${req.customer ? '/account' : '/login'}">${req.customer ? 'My account' : 'Log in'}</a>`}</nav></header>
<main id="main">${body}</main>
${cls !== 'admin' && h`<footer><div class="wrap foot"><div><a class="brand" href="/">${mark}<span>Whitmore <small>Digital Capital</small></span></a><p>${STATUS}</p></div>
<nav aria-label="Invest and borrow"><b>Invest and borrow</b><a href="/invest">Investment plans</a><a href="/fixed-term">Fixed-term plan</a><a href="/compare">Compare plans</a><a href="/loans">Loans</a><a href="/loan-health">Loan health</a><a href="/companies">For companies</a></nav>
<nav aria-label="Learn"><b>Learn</b><a href="/learn">Guides</a><a href="/glossary">Glossary</a><a href="/tools">Calculators</a><a href="/markets">Crypto prices</a><a href="/news">Crypto news</a><a href="/how-returns-are-earned">How returns are earned</a><a href="/help">Help</a><a href="/contact">Contact</a></nav>
<nav aria-label="Trust"><b>Trust</b><a href="/transparency">Transparency</a><a href="/custody">Custody</a><a href="/security">Security</a><a href="/fees">Fees</a><a href="/risk">The risks</a><a href="/about">About Whitmore</a></nav>
<nav aria-label="Legal"><b>Legal</b><a href="/terms">Terms</a><a href="/privacy">Privacy</a><a href="/cookies">Cookies</a><a href="/complaints">Complaints</a><a href="/accessibility">Accessibility</a><button class="linkish" id="install" hidden>Install the app</button></nav></div>
<p class="wrap fine">Digital assets are volatile and you may lose some or all of your money. Crypto assets and investments are not bank deposits and are not FDIC insured. ${setting('legal_name') || name}${setting('postal_address') ? `, ${setting('postal_address')}` : ''}.</p></footer>`}
${chat && h`<button id="chat-open" class="chat-open" aria-expanded="false" aria-controls="chat">Chat with us</button><section id="chat" class="chat" hidden aria-label="Chat"><header><strong>Chat with Whitmore</strong><button class="linkish" id="chat-close">Close</button></header><div id="chat-log" role="log" aria-live="polite"></div>
<form id="chat-form"><div id="chat-who"><label>Your name<input name="name" autocomplete="name" maxlength="80"></label><label>Email<input name="email" type="email" autocomplete="email" maxlength="200"></label></div><label>Message<textarea name="message" rows="2" required maxlength="4000"></textarea></label><button class="btn small">Send</button><small>AI may answer or draft replies. Ask for a person at any time. Never share passwords or recovery phrases.</small></form></section>`}
<script src="/site.js?v=${V}" type="module"></script>${cls !== 'admin' && h`<script src="/shine.js?v=${V}" type="module"></script>`}</body></html>`.toString();
}

export const note = (kind, text) => text && h`<p class="note ${kind}" role="${kind === 'bad' ? 'alert' : 'status'}">${text}</p>`;
export const hero = (title, intro) => h`<section class="lead"><div class="wrap"><h1>${title}</h1>${intro && h`<p>${intro}</p>`}</div>${sideSeal}</section>`;
export const field = (label, name, o = {}) => h`<label>${label}${o.hint && h`<small>${o.hint}</small>`}<input name="${name}" type="${o.type || 'text'}" value="${o.value ?? ''}" ${raw(o.optional ? '' : 'required')} ${raw(o.attrs || '')}></label>`;
export const area = (label, name, value, o = {}) => h`<label>${label}${o.hint && h`<small>${o.hint}</small>`}<textarea name="${name}" rows="${o.rows || 5}" ${raw(o.optional ? '' : 'required')}>${value}</textarea></label>`;
export const select = (label, name, options, value, hint) => h`<label>${label}${hint && h`<small>${hint}</small>`}<select name="${name}">${options.map(([v, t]) => h`<option value="${v}" ${raw(String(v) === String(value) ? 'selected' : '')}>${t}</option>`)}</select></label>`;
export { esc };
