/** The frame around the admin panel and the customer's account: a dark side menu, a bar at the top, and on phones a drawer or a tab bar. */
import { h, raw } from './html.js';
import { mark, icon } from './art.js';
import { asset, chatWindow } from './views.js';
import { setting } from './db.js';
import { appHead } from './app-shell.js';
import { languageMenu, languageScript } from './i18n/index.js';

const head = (title) => h`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title} | ${setting('company_name')}</title><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex"><meta name="theme-color" content="#071d20">
<link rel="icon" href="/icons/icon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/icons/icon-180.png"><link rel="stylesheet" href="${asset('site.css')}"><link rel="stylesheet" href="${asset('panel.css')}">`;
/** The one link that belongs to this page: the longest address that fits. `also` holds other addresses that a link stands for. */
const fit = (path, [u, , , , also = []], exact) => Math.max(0, ...[u, ...also].filter((x) => path === x || (!exact.includes(x) && path.startsWith(`${x}/`))).map((x) => x.length));
const here = (path, list, exact) => { const best = Math.max(0, ...list.map((x) => fit(path, x, exact))); return best ? list.find((x) => fit(path, x, exact) === best) : null; };
const link = (now, x) => { const [u, t, i, n] = x; return h`<a href="${u}" ${raw(now === x ? 'aria-current="page"' : '')}>${icon(i)}<span>${t}</span>${n > 0 && h`<b class="count">${n}</b>`}</a>`; };
/** groups: [heading, [[address, name, icon, number, other addresses], ...]]. tabs: the few links kept at the bottom of a phone. */
export function panel(req, { title, groups, user, logout, body, msg = '', actions = '', kind, tabs = null, exact = [], intro = '' }) {
  const path = (req.baseUrl + req.path).replace(/\/$/, ''), client = kind === 'client', deep = client && path.split('/').slice(1), up = deep.length > 2 && `/${deep.slice(0, 2).join('/')}`, now = here(path, groups.flatMap(([, l]) => l), exact);
  return h`${head(title)}${client && h`<link rel="stylesheet" href="${asset('app.css')}"><link rel="manifest" href="/manifest.webmanifest">${appHead}${languageScript(req, asset)}`}</head><body class="app ${kind}" ${raw(client && req.method === 'GET' ? 'data-live' : '')}><a class="skip" href="#main">Skip to content</a>
<aside class="rail" id="rail"><a class="brand" href="${client ? '/account' : '/admin'}" aria-label="Whitmore, overview">${mark}<span>Whitmore <small>${client ? 'Digital Capital' : 'Admin'}</small></span></a><nav aria-label="${client ? 'Account' : 'Admin'}">${groups.filter(([, l]) => l.length).map(([t, l]) => h`${t && h`<h2>${t}</h2>`}${l.map((x) => link(now, x))}`)}</nav>
<div class="foot-user"><span class="face">${user.name.split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase()}</span><div><b translate="no">${user.name}</b><small translate="no">${user.note}</small></div><form method="post" action="${logout}"><button aria-label="Log out" title="Log out">${icon('out')}</button></form></div></aside>
<div class="stage"><header class="stage-top">${up && h`<a class="back" href="${up}" aria-label="Back">${icon('back')}</a>`}<button class="menu" id="rail-open" aria-expanded="false" aria-controls="rail" aria-label="Menu">${icon('menu')}</button><h1>${title}</h1><div class="acts">${actions}${client && languageMenu(req)}</div></header><main id="main">${intro && h`<p class="intro">${intro}</p>`}${msg}${client && req.lang && /name="amount"/.test(String(body)) && h`<p class="note">Write amounts like 1000.50, with a point before the cents.</p>`}${body}</main></div>
${tabs && h`<nav class="tabbar" aria-label="Main sections">${tabs.map((x) => link(here(path, tabs, exact), x))}</nav>`}${client && chatWindow(req)}<script src="${asset('site.js')}" type="module"></script><script src="${asset('panel.js')}" type="module"></script>${client && h`<script src="${asset('app.js')}" type="module"></script>`}</body></html>`.toString();
}
/** Pages before login: one card on a dark page. */
export const gate = (title, body, msg = '') => h`${head(title)}</head><body class="app gate"><main id="main"><span class="brand">${mark}<span>Whitmore <small>Admin</small></span></span><section class="card"><h1>${title}</h1>${msg}${body}</section></main></body></html>`.toString();
export const card = (title, body, o = {}) => h`<section class="card ${o.cls || ''}">${title && h`<header><h2>${title}</h2>${o.more || ''}</header>`}${body}</section>`;
/** Bars for one number a day. The exact figure shows on hover and is read out as text. */
export function bars(days, name) {
  const top = Math.max(1, ...days.map((d) => d.n)), w = 10, sum = days.reduce((a, d) => a + d.n, 0);
  return h`<figure class="bars"><figcaption><span>${name}</span><b>${sum}</b></figcaption><div class="plot"><svg viewBox="0 0 ${days.length * w} 100" preserveAspectRatio="none" role="img" aria-label="${name}, last ${days.length} days: ${sum} in total, ${top} on the busiest day.">${days.map((d, i) => h`<g data-tip="${d.day}: ${d.n}"><rect class="hit" x="${i * w}" y="0" width="${w}" height="100"/><rect x="${i * w + 1.5}" y="${100 - Math.max(d.n ? 4 : 1, (d.n / top) * 96)}" width="${w - 3}" height="${Math.max(d.n ? 4 : 1, (d.n / top) * 96)}"/></g>`)}</svg></div><p><span>${days[0].day}</span><span>${days.at(-1).day}</span></p></figure>`;
}
