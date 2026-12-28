/** The frame around the admin panel and the customer's account: a dark side menu, a bar at the top, and on phones a drawer or a tab bar. */
import { h, raw } from './html.js';
import { mark, icon } from './art.js';
import { asset, chatWindow } from './views.js';
import { setting } from './db.js';
import { appHead } from './app-shell.js';
import { languageMenu, languageScript } from './i18n/index.js';

const head = (title) => h`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title} | ${setting('company_name')}</title><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex"><meta name="theme-color" content="#071d20">
<link rel="icon" href="/icons/icon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/icons/icon-180.png"><link rel="stylesheet" href="${asset('site.css')}"><link rel="stylesheet" href="${asset('panel.css')}">`;
/** The address of the closest link to this page, if any: under /admin/plans/new that is /admin/plans. `also` holds other addresses that a link stands for. */
const closest = (path, links, exact) => links.flatMap(([u, , , , , also = []]) => [u, ...also].map((x) => [x, u])).filter(([x]) => path === x || (!exact.includes(x) && path.startsWith(`${x}/`))).sort((a, b) => b[0].length - a[0].length)[0]?.[1];
const link = (here, [u, t, i, n, find]) => h`<a href="${u}" ${raw(u === here ? 'aria-current="page"' : '')} ${find && h`data-find="${find}"`}>${icon(i)}<span>${t}</span>${n > 0 && h`<b class="count">${n}</b>`}</a>`;
/** One group of the side menu. Closed, its heading shows how much is waiting inside. Admin has many links, so only the group in use starts open; public/rail.js then applies what the person chose. `here` is the address of the link in use. */
const group = ([t, l], here, open) => {
  const links = l.map((x) => link(here, x)), waiting = l.reduce((a, [, , , n]) => a + (n > 0 ? n : 0), 0);
  return t ? h`<details data-group="${t}" ${raw(open || l.some(([u]) => u === here) ? 'open' : '')}><summary><h2>${t}</h2>${waiting > 0 && h`<b class="count">${waiting}</b>`}</summary>${links}</details>` : links;
};
/** Admin only, and shown by public/rail.js, which makes them work: finding a page by typing, and the pages someone pinned. */
const finder = h`<div class="find-page" role="search" hidden><input type="search" id="find-page" placeholder="Find a page" aria-label="Find a page" autocomplete="off" spellcheck="false" aria-controls="found"><kbd aria-hidden="true">/</kbd></div>`;
/** What the page is for, in plain words (src/admin-help.js). public/rail.js remembers who closed it, and without it the box stays open. */
const helpBox = ({ text, steps }) => h`<section class="how" aria-label="How this works"><p><b>${text}</b></p>${steps.length > 0 && h`<ol>${steps.map((x) => h`<li>${x}</li>`)}</ol>`}<button type="button" id="how-off">Hide this</button></section><button type="button" class="linkish" id="how-on" hidden>How this works</button>`;
/** help: { key, text, steps }. groups: [heading, [[address, name, icon, number, words to find it by, other addresses], ...]]. tabs: the few links kept at the bottom of a phone. */
export function panel(req, { title, groups, user, logout, body, msg = '', actions = '', kind, tabs = null, exact = [], intro = '', help = null }) {
  const path = (req.baseUrl + req.path).replace(/\/$/, ''), client = kind === 'client', deep = client && path.split('/').slice(1), up = deep.length > 2 && `/${deep.slice(0, 2).join('/')}`;
  const here = closest(path, groups.flatMap(([, l]) => l), exact), part = here && groups.find(([, l]) => l.some(([u]) => u === here)), name = part && part[1].find(([u]) => u === here)[1];
  return h`${head(title)}${client && h`<link rel="stylesheet" href="${asset('app.css')}"><link rel="manifest" href="/manifest.webmanifest">${appHead}${languageScript(req, asset)}`}</head><body class="app ${kind}" ${raw(client && req.method === 'GET' ? 'data-live' : '')}${help && h` data-help="${help.key}"`}><a class="skip" href="#main">Skip to content</a>
<aside class="rail" id="rail"><a class="brand" href="${client ? '/account' : '/admin'}" aria-label="Whitmore, overview">${mark}<span>Whitmore <small>${client ? 'Digital Capital' : 'Admin'}</small></span></a>${!client && finder}<nav aria-label="${client ? 'Account' : 'Admin'}">${groups.filter(([, l]) => l.length).map((g) => group(g, here, client))}</nav>
<div class="foot-user"><span class="face">${user.name.split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase()}</span><div><b translate="no">${user.name}</b><small translate="no">${user.note}</small></div><form method="post" action="${logout}"><button aria-label="Log out" title="Log out">${icon('out')}</button></form></div></aside><script src="${asset('rail.js')}"></script>
<div class="stage"><header class="stage-top">${up && h`<a class="back" href="${up}" aria-label="Back">${icon('back')}</a>`}<button class="menu" id="rail-open" aria-expanded="false" aria-controls="rail" aria-label="Menu">${icon('menu')}</button><div class="where">${!client && part?.[0] && h`<p>${part[0]}${path !== here && h` / <a href="${here}">${name}</a>`}</p>`}<h1>${title}</h1></div>${!client && here && h`<button type="button" class="pin" id="pin" data-page="${here}" data-name="${name}" hidden>${icon('star')}</button>`}<div class="acts">${actions}${client && languageMenu(req)}</div></header><main id="main">${help && helpBox(help)}${intro && h`<p class="intro">${intro}</p>`}${msg}${client && req.lang && /name="amount"/.test(String(body)) && h`<p class="note">Write amounts like 1000.50, with a point before the cents.</p>`}${body}</main></div>
${tabs && h`<nav class="tabbar" aria-label="Main sections">${tabs.map((x) => link(closest(path, tabs, exact), x))}</nav>`}${client && chatWindow(req)}<script src="${asset('site.js')}" type="module"></script><script src="${asset('panel.js')}" type="module"></script>${client && h`<script src="${asset('app.js')}" type="module"></script>`}</body></html>`.toString();
}
/** Pages before login: one card on a dark page. */
export const gate = (title, body, msg = '') => h`${head(title)}</head><body class="app gate"><main id="main"><span class="brand">${mark}<span>Whitmore <small>Admin</small></span></span><section class="card"><h1>${title}</h1>${msg}${body}</section></main></body></html>`.toString();
export const card = (title, body, o = {}) => h`<section class="card ${o.cls || ''}">${title && h`<header><h2>${title}</h2>${o.more || ''}</header>`}${body}</section>`;
/** Bars for one number a day. The exact figure shows on hover and is read out as text. */
export function bars(days, name) {
  const top = Math.max(1, ...days.map((d) => d.n)), w = 10, sum = days.reduce((a, d) => a + d.n, 0);
  return h`<figure class="bars"><figcaption><span>${name}</span><b>${sum}</b></figcaption><div class="plot"><svg viewBox="0 0 ${days.length * w} 100" preserveAspectRatio="none" role="img" aria-label="${name}, last ${days.length} days: ${sum} in total, ${top} on the busiest day.">${days.map((d, i) => h`<g data-tip="${d.day}: ${d.n}"><rect class="hit" x="${i * w}" y="0" width="${w}" height="100"/><rect x="${i * w + 1.5}" y="${100 - Math.max(d.n ? 4 : 1, (d.n / top) * 96)}" width="${w - 3}" height="${Math.max(d.n ? 4 : 1, (d.n / top) * 96)}"/></g>`)}</svg></div><p><span>${days[0].day}</span><span>${days.at(-1).day}</span></p></figure>`;
}
