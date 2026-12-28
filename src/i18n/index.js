/**
 * The website in other languages. Templates are written in English only; finished pages are translated here, just before they are sent.
 * A page in Spanish has the address of the English page with /es in front. How it works: docs/languages.md.
 */
import fs from 'node:fs';
import express from 'express';
import { db, all, one, run, setting } from '../db.js';
import { SITE_URL } from '../env.js';
import { sha } from '../security.js';
import { dictionary, tidy } from '../../public/words.js';
import { walk } from './html.js';
import { REGIONS } from '../defaults.js';
import { h, raw } from '../html.js';

/** code: [own name, English name, locale for dates and country names]. All of them read from left to right. */
export const LANGUAGES = {
  es: ['Español', 'Spanish', 'es'], pt: ['Português', 'Portuguese (Brazil)', 'pt-BR'], fr: ['Français', 'French', 'fr'], de: ['Deutsch', 'German', 'de'],
  it: ['Italiano', 'Italian', 'it'], nl: ['Nederlands', 'Dutch', 'nl'], pl: ['Polski', 'Polish', 'pl'], tr: ['Türkçe', 'Turkish', 'tr'], id: ['Bahasa Indonesia', 'Indonesian', 'id'], vi: ['Tiếng Việt', 'Vietnamese', 'vi'],
  ja: ['日本語', 'Japanese', 'ja'], ko: ['한국어', 'Korean', 'ko'], zh: ['繁體中文', 'Chinese (traditional)', 'zh-Hant'], th: ['ไทย', 'Thai', 'th'], sv: ['Svenska', 'Swedish', 'sv'], da: ['Dansk', 'Danish', 'da'],
  nb: ['Norsk', 'Norwegian', 'nb'], fi: ['Suomi', 'Finnish', 'fi'], cs: ['Čeština', 'Czech', 'cs'], ro: ['Română', 'Romanian', 'ro'], hu: ['Magyar', 'Hungarian', 'hu'], el: ['Ελληνικά', 'Greek', 'el'], uk: ['Українська', 'Ukrainian', 'uk'],
};
db.exec(`CREATE TABLE IF NOT EXISTS translations(lang TEXT NOT NULL, english TEXT NOT NULL, text TEXT NOT NULL, by TEXT NOT NULL, checked INTEGER NOT NULL DEFAULT 0, updated TEXT NOT NULL, PRIMARY KEY(lang,english));
CREATE TABLE IF NOT EXISTS untranslated(lang TEXT NOT NULL, english TEXT NOT NULL, path TEXT NOT NULL, PRIMARY KEY(lang,english));`);
if (!all('PRAGMA table_info(customers)').some((c) => c.name === 'lang')) db.exec("ALTER TABLE customers ADD COLUMN lang TEXT NOT NULL DEFAULT ''");

const split = (s) => s.split(',').filter((l) => Object.hasOwn(LANGUAGES, l));
/** The languages visitors can choose, without English. */
export const languages = () => split(setting('languages'));
export const locale = (lang) => LANGUAGES[lang]?.[2] || 'en';
const shipped = new Map();
/** The translations that come with the website. */
export function fromFile(lang) {
  if (!shipped.has(lang)) { const f = new URL(`../../content/i18n/${lang}.json`, import.meta.url); shipped.set(lang, fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : {}); }
  return shipped.get(lang);
}
export const edits = (lang) => all('SELECT * FROM translations WHERE lang=? ORDER BY updated DESC,english', lang);

// ---- Looking up
const COUNTRY = new Map(), english = new Intl.DisplayNames(['en'], { type: 'region' });
for (const c of Object.values(REGIONS).flat()) { COUNTRY.set(english.of(c), c); COUNTRY.set(`the ${english.of(c)}`, c); }
for (const [n, c] of [['Hong Kong', 'HK'], ['Macao', 'MO'], ['Myanmar', 'MM'], ['Bosnia and Herzegovina', 'BA'], ['Antigua and Barbuda', 'AG'], ['St Kitts and Nevis', 'KN'], ['St Lucia', 'LC'], ['St Vincent and the Grenadines', 'VC'], ['Trinidad and Tobago', 'TT'], ['Türkiye', 'TR']]) COUNTRY.set(n, c);
const books = new Map();
/** Called after an edit, so that the next page uses it. */
export const refresh = (lang) => { books.delete(lang); covered.clear(); };
function book(lang) {
  if (!books.has(lang)) {
    const words = { ...fromFile(lang), ...Object.fromEntries(edits(lang).map((x) => [x.english, x.text])) };
    const lands = new Intl.DisplayNames([locale(lang)], { type: 'region' });
    const say = dictionary(words, locale(lang), (s) => (COUNTRY.has(s) ? lands.of(COUNTRY.get(s)) : undefined));
    books.set(lang, { say, words, client: null, missed: new Set() });
  }
  return books.get(lang);
}
/** One piece of text. Returns the English when it has not been translated. */
export const say = (lang, text) => (lang ? book(lang).say(text) ?? text : text);
/** Says whether a sentence has a translation, or needs none. */
export const known = (lang) => (s) => same(s) || book(lang).say(s) !== undefined;
export const inBook = (lang, s) => Object.hasOwn(book(lang).words, s);
/** Text that is the same in every language: figures, codes and coin symbols. */
const same = (s) => !/\p{Ll}/u.test(s.replace(/<[^>]*>/g, ''));
/** The words of a page title come before the name of the company. */
const heading = (look, s) => { const i = s.lastIndexOf(' | '); if (i < 0) return undefined; const a = look(s.slice(0, i)); return a === undefined ? undefined : `${a}${s.slice(i)}`; };

/** Addresses on our own pages that have no other language: files, staff pages and what machines call. */
const OUTSIDE = /^\/(?:admin|hooks|healthz|icons|fonts)(?:\/|$)|^\/[^?#]*\.(?:css|js|png|svg|json|txt|xml|webmanifest|ics|pdf)(?:[?#]|$)/;
const prefixed = (lang, u) => (u.startsWith('/') && !u.startsWith('//') && !OUTSIDE.test(u) && !new RegExp(`^/${lang}(?:[/?#]|$)`).test(u) ? `/${lang}${u === '/' ? '' : u}` : u);
/** The address of a page in a language. English has no prefix. */
export const address = (lang, u) => (lang ? prefixed(lang, u) : u);
const links = (lang) => (open) => (/^<(?:a|form|button)\b/i.test(open) && !/\shreflang=/.test(open) ? open.replace(/\s(href|action|formaction)="([^"]*)"/g, (m, k, u) => (u.startsWith('/') ? ` ${k}="${prefixed(lang, u)}"` : u.startsWith(`${SITE_URL}/`) ? ` ${k}="${SITE_URL}${prefixed(lang, u.slice(SITE_URL.length))}"` : m)) : open);

/** Data for search engines. A block with a sentence that has no translation is left out. */
function data(lang, text) {
  let whole = true;
  const SAY = new Set(['name', 'headline', 'description', 'text']);
  const visit = (v, k) => {
    if (Array.isArray(v)) return v.map((x) => visit(x, k));
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([a, b]) => [a, a === 'inLanguage' ? locale(lang) : visit(b, a)]));
    if (typeof v !== 'string') return v;
    // The company is the same one in every language.
    if (k === '@id' && v.includes('#')) return v;
    if (v.startsWith(`${SITE_URL}/`) && !OUTSIDE.test(v.slice(SITE_URL.length))) return SITE_URL + prefixed(lang, v.slice(SITE_URL.length));
    if (!SAY.has(k)) return v;
    const t = book(lang).say(v); if (t === undefined && !same(v) && v !== setting('company_name')) whole = false;
    return t ?? v;
  };
  try { const d = visit(JSON.parse(text)); return whole ? JSON.stringify(d).replace(/</g, '\\u003c') : '{}'; } catch { return '{}'; }
}

/** A finished page in another language. missed collects the sentences that stay in English. */
export function translate(lang, html, missed = () => {}) {
  const b = book(lang);
  return walk(html, (s, kind) => {
    const t = b.say(s) ?? heading(b.say, s);
    if (t === undefined && !same(s)) missed(s, kind);
    return t;
  }, { tag: links(lang), script: (x) => data(lang, x) }).replace('<html lang="en">', `<html lang="${locale(lang)}">`);
}

// ---- Pages that are ready in another language
/** Shown in English on purpose until a lawyer has approved the text and its translation. */
export const LEGAL = ['/terms', '/privacy', '/cookies', '/disclosures', '/aml-policy', '/acceptable-use', '/electronic-documents', '/accessibility', '/complaints'];
const covered = new Map();
/** How much of the main part of a page has a translation, from 0 to 1. */
export function coverage(lang, body) {
  let have = 0, not = 0;
  walk(String(body), (s, kind) => { if (kind === 'text' && !same(s)) { if (book(lang).say(s) === undefined) not += s.length; else have += s.length; } return undefined; });
  return have + not ? have / (have + not) : 1;
}
const READY = 0.9;
/** The languages in which search engines may list a page. The answer is kept for ten minutes. */
export function readyIn(path, body) {
  if (!languages().length) return [];
  const old = covered.get(path); if (old && old.until > Date.now()) return old.list;
  if (covered.size > 5000) covered.clear();
  const text = typeof body === 'function' ? body() : body, list = languages().filter((l) => coverage(l, text) >= READY);
  covered.set(path, { list, until: Date.now() + 6e5 });
  return list;
}
/** The lines in the head of a page that tell search engines about its other languages. */
export const alternates = (path, body) => {
  const list = readyIn(path, body); if (!list.length) return '';
  return [['en', path], ...list.map((l) => [locale(l), prefixed(l, path)]), ['x-default', path]].map(([l, p]) => `<link rel="alternate" hreflang="${l}" href="${SITE_URL}${p}">`).join('');
};
/** The note above a page that is not in English. */
export function notice(req, body) {
  if (!req.lang) return '';
  const legal = LEGAL.includes(req.path), part = coverage(req.lang, body);
  if (part < READY) return legal ? 'This page is in English for now. The English text is the one that counts.' : 'Part of this page is still in English.';
  return setting('languages_checked').split(',').includes(req.lang) ? '' : 'This page was translated with AI and has not been checked by a person. If something differs, the English version counts.';
}

// ---- What the browser needs
// Scripts for customers, and the parts of the server that write into the chat window. The team's own tools stay in English.
const PUBLIC = new URL('../../public/', import.meta.url), TEAM = new Set(['words.js', 'editor.js', 'chat-app.js', 'sw.js']);
const CLIENT = [...fs.readdirSync(PUBLIC).filter((f) => f.endsWith('.js') && !TEAM.has(f)).map((f) => new URL(f, PUBLIC)), ...['chat.js', 'conversation.js', 'hours.js'].map((f) => new URL(`../${f}`, import.meta.url))];
const shape = (s) => tidy(s.replace(/\\(['"`])/g, '$1').replace(/\\n/g, ' ').replace(/\{[a-z]+\}|\d+(?:[.,:]\d+)*/g, '\u0000'));
let spoken;
/** Every piece of text in the scripts, so that the browser gets only the sentences it can meet. */
const inScripts = () => (spoken ??= new Set(CLIENT.flatMap((f) => [...fs.readFileSync(f, 'utf8').matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|`((?:[^`\\]|\\.)*)`/g)].map((m) => shape((m[1] ?? m[2] ?? m[3]).replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, '{x}'))))));
function client(lang) {
  const b = book(lang);
  if (!b.client) {
    const plans = new Set(all('SELECT name FROM plans').map((p) => p.name));
    const words = Object.fromEntries(Object.entries(b.words).filter(([k]) => inScripts().has(shape(k)) || plans.has(k) || /^Fixed term, /.test(k) || (/\{[a-z]+\}/.test(k) && [...inScripts()].some((s) => s.length > 12 && shape(k).includes(s)))));
    const json = JSON.stringify({ locale: locale(lang), lang, words });
    b.client = { json, stamp: sha(json).replace(/[^a-z0-9]/gi, '').slice(0, 10) };
  }
  return b.client;
}
export const wordsAddress = (lang) => `/words/${lang}.json?v=${client(lang).stamp}`;

// ---- The middleware
export const i18n = express.Router();
i18n.get('/words/:lang.json', (req, res, next) => {
  if (!languages().includes(req.params.lang)) return next();
  res.set('Cache-Control', req.query.v ? 'public, max-age=31536000, immutable' : 'no-cache').type('application/json').send(client(req.params.lang).json);
});
/** Notes an English sentence on a public page, for the languages page in admin. Pages that can show something about a person are left out. */
const PERSONAL = /^\/(?:account|search|newsletter|unsubscribe|call|meeting|webinars\/place|verify|reset|login|register|forgot|chat|contact)(?:\/|$)/;
const remember = (lang, path, s) => {
  const b = book(lang); if (PERSONAL.test(path) || b.missed.has(s) || b.missed.size > 5000) return; b.missed.add(s);
  run('INSERT OR IGNORE INTO untranslated VALUES(?,?,?)', lang, s, path);
};
/** Takes /es off the address, so that every route works as in English, and translates what is sent back. */
export function speak(req, res, next) {
  const m = req.url.match(/^\/([a-z]{2})(?=[/?]|$)/), lang = m && languages().includes(m[1]) ? m[1] : '';
  req.lang = lang;
  if (!lang) return next();
  const rest = req.url.slice(3), url = rest.startsWith('/') ? rest : `/${rest}`;
  if (url.startsWith('//')) return res.redirect('/');
  if (OUTSIDE.test(url)) return res.redirect(301, url);
  req.url = url;
  const send = res.send.bind(res), redirect = res.redirect.bind(res), path = url.replace(/\?.*$/, '');
  res.set('Content-Language', locale(lang));
  res.send = (body) => {
    res.send = send;
    if (typeof body !== 'string' || !/^\s*<!doctype html/i.test(body)) return send(body);
    // A fault in a translation must never take a page away.
    try { return send(translate(lang, body, res.statusCode === 200 && req.method === 'GET' ? (s) => remember(lang, path, s) : undefined)); } catch (e) { console.error('Translation:', e); return send(body); }
  };
  res.redirect = (a, b) => { const [code, to] = b === undefined ? [302, a] : typeof a === 'number' ? [a, b] : [b, a]; return redirect(code, prefixed(lang, to)); };
  next();
}
/** Someone who is logged in keeps their language, also when they open a link without it. */
export function keepLanguage(req, res, next) {
  const c = req.customer;
  if (!c || req.method !== 'GET' || !/^\/account(\/|$)/.test(req.path) || !(req.get('accept') || '').includes('text/html')) return next();
  if (req.lang) { if (c.lang !== req.lang) run('UPDATE customers SET lang=? WHERE id=?', req.lang, c.id); return next(); }
  if (req.query.lang === 'en') { run("UPDATE customers SET lang='' WHERE id=?", c.id); return next(); }
  if (c.lang && languages().includes(c.lang)) return res.redirect(prefixed(c.lang, req.originalUrl));
  next();
}

// ---- The language menu
/** [code for the html tag, own name, address, is it this one] for every language of the page that is open. */
export function choices(req) {
  const list = languages(); if (!list.length) return [];
  const full = ((req.baseUrl || '') + req.path).replace(/(.)\/$/, '$1'), own = req.method === 'GET' ? full : full.startsWith('/account') ? '/account' : '/';
  return [['en', 'English', full.startsWith('/account') ? `${own}?lang=en` : own, !req.lang], ...list.map((l) => [locale(l), LANGUAGES[l][0], prefixed(l, own), req.lang === l])];
}

const OFFER = 'Read this page in English', offer = (code) => { const l = languages().find((x) => locale(x) === code); return l && say(l, OFFER) !== OFFER && say(l, OFFER); };
export function languageMenu(req) {
  const list = choices(req); if (!list.length) return '';
  const [code] = list.find((x) => x[3]);
  return h`<details class="langs" name="nav"><summary aria-label="Language"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="7.500"/><path d="M2.500 10h15M10 2.500c5 5 5 10 0 15M10 2.500c-5 5-5 10 0 15"/></svg><span translate="no">${code.slice(0, 2).toUpperCase()}</span></summary><div translate="no">${list.map(([c, name, u, on]) => h`<a href="${u}" hreflang="${c}" lang="${c}" ${offer(c) && h`data-offer="${offer(c)}"`} ${raw(on ? 'aria-current="true"' : '')}>${name}</a>`)}</div></details>`;
}
/** In the head: the script that translates what other scripts write, and offers visitors their own language. */
export function languageScript(req, asset) {
  if (!languages().length) return '';
  return h`<link rel="stylesheet" href="${asset('languages.css')}"><script src="${asset('translate.js')}" type="module" ${raw(req.lang ? `data-words="${wordsAddress(req.lang)}"` : '')} id="translate"></script>${req.lang && h`<link rel="preload" href="${wordsAddress(req.lang)}" as="fetch" crossorigin>`}`;
}

// ---- Emails
/** An email to a customer goes out in the language they use on the website. */
export const languageOf = (email) => { const l = one('SELECT lang FROM customers WHERE email=?', String(email).toLowerCase())?.lang || ''; return languages().includes(l) ? l : ''; };
