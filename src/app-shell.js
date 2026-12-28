/** What makes the website an app on a phone: the bar at the bottom, the opening pictures, and the worker that keeps the design files. */
import fs from 'node:fs';
import { h } from './html.js';
import { icon } from './art.js';
import { asset, hash, stamp, PUBLIC } from './assets.js';

/** The few links kept at the bottom of a customer's phone. */
export const TABS = [['/account', 'Home', 'home'], ['/account/invest', 'Invest', 'plans'], ['/account/loans', 'Loans', 'loan'], ['/account/wallet', 'Wallet', 'wallet'], ['/account/markets', 'Markets', 'chart']];
/** The same bar on the public pages. It only shows in the installed app, to someone who is logged in. */
export const siteTabs = () => h`<nav class="tabbar site-tabs" aria-label="My account">${TABS.map(([u, t, i]) => h`<a href="${u}">${icon(i)}<span>${t}</span></a>`)}</nav>`;

// iPhone screens, made by scripts/build-phone.py. Without these the installed app opens on an empty screen.
const SCREENS = ['375x667-2', '414x896-2', '375x812-3', '414x896-3', '390x844-3', '393x852-3', '402x874-3', '420x912-3', '428x926-3', '430x932-3', '440x956-3'];
export const appHead = h`<meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Whitmore">${SCREENS.map((s) => { const [w, x, d] = s.split(/[x-]/); return h`<link rel="apple-touch-startup-image" media="(device-width:${w}px) and (device-height:${x}px) and (-webkit-device-pixel-ratio:${d})" href="/icons/start/${s}.png">`; })}`;

const KEEP = ['site.css', 'app.css', 'panel.css', 'chat.css', 'site.js', 'app.js', 'panel.js', 'rail.js', 'chat.js', 'human.js', 'shine.js', 'languages.css', 'translate.js'];
const PLAIN = ['fonts/newsreader-500.woff2', 'fonts/hanken.woff2', 'icons/grain.webp', 'icons/paper.webp', 'icons/weave.png', 'icons/seal-560.webp', 'icons/seal-840.webp', 'icons/icon.svg'];
const OFFLINE = ['offline.html', 'offline.css', 'offline.js'];
/** The worker with the exact list of files it may keep. A change in any of them gives it a new name, so phones fetch the new set. */
export const worker = () => {
  const code = fs.readFileSync(new URL('sw.js', PUBLIC), 'utf8'), name = hash([code, ...[...KEEP, ...PLAIN, ...OFFLINE].map(stamp)].join());
  return `const NAME = 'wdc-${name}', KEEP = ${JSON.stringify([...KEEP.map(asset), ...PLAIN.map((f) => `/${f}`)])}, OFFLINE = ${JSON.stringify(OFFLINE.map((f) => `/${f}`))};\n${code}`;
};
let made;
export const sendWorker = (_req, res) => res.set({ 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' }).send(made ??= worker());
