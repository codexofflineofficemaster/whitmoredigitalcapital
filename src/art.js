// Run scripts/build-art.js after changing this file. scripts/build-seal.py turns the rosette into the lit seal on the home page.
import { raw } from './html.js';
/** The engraved rosette used on banknotes and share certificates, drawn from sine waves. */
function ring(r, amp, waves, turns, phase, n = 420) {
  let d = '';
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * Math.PI * 2 * turns;
    const q = r + amp * Math.sin((waves / turns) * t + phase);
    d += `${i ? 'L' : 'M'}${(500 + q * Math.cos(t)).toFixed(1)} ${(500 + q * Math.sin(t)).toFixed(1)}`;
  }
  return d;
}
const layer = (cls, list) => `<g class="${cls}">${list.map((d) => `<path d="${d}"/>`).join('')}</g>`;
const many = (k, f) => Array.from({ length: k }, (_, i) => f(i / k));
export const rosetteSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1000 1000" fill="none" stroke-width="1.1"><style>g{opacity:.72}.r1{stroke:#8fe3cf}.r2{stroke:#ffb49c}.r3{stroke:#f1fff9}.disc{fill:#12716f}.seal{stroke:#fff;stroke-width:3.2;opacity:1}</style>
${layer('r1', many(9, (p) => ring(430, 46, 36, 1, p * 6.283)))}
${layer('r2', many(8, (p) => ring(318, 62, 18, 1, p * 6.283)))}
${layer('r3', many(8, (p) => ring(205, 48, 12, 1, p * 6.283)))}
${layer('r1', many(6, (p) => ring(118, 24, 9, 1, p * 6.283)))}
<circle class="disc" cx="500" cy="500" r="86"/><g class="seal" transform="translate(446 456) scale(2.25)">${wPaths()}</g></svg>`;
export const seal = raw('<div class="seal"><img src="/icons/seal-840.webp" alt="" width="840" height="840"></div>');
export const sideSeal = raw('<div class="seal side" aria-hidden="true"></div>');
function wPaths() {
  return '<path d="M2 4 15 36 24 14"/><path d="M24 14 33 36 46 4"/><path d="M10 4 19.500 27"/><path d="M38 4 28.500 27"/>';
}
export const mark = raw(`<svg class="mark" viewBox="0 0 48 40" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3.600" stroke-linecap="square" stroke-linejoin="miter">${wPaths()}</svg>`);
export const iconSvg = (size, pad) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100"><rect width="100" height="100" fill="#0b5458"/><g transform="translate(${pad} ${50 - (40 * (100 - 2 * pad)) / 96}) scale(${(100 - 2 * pad) / 48})" fill="none" stroke="#fff" stroke-width="3.600" stroke-linecap="square">${wPaths()}</g></svg>`;
/** Line icons, 24 by 24, drawn for this project. */
const ICONS = {
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l1.500 2h-15zM10 21h4', grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z', x: 'M6 6l12 12M18 6L6 18', back: 'M15 5l-7 7 7 7', dots: 'M12 4.200a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM12 17.800a1 1 0 1 0 0 2 1 1 0 0 0 0-2z', send: 'M4 12l16-8-6 16-3-7z',
  chat: 'M4 5h16v11H10l-5 4v-4H4zM8 9.500h8M8 12.500h5', ticket: 'M4 7h16v3.500a1.500 1.500 0 0 0 0 3V17H4v-3.500a1.500 1.500 0 0 0 0-3zM14 7v10', reply: 'M10 6L4 11l6 5v-3c5 0 8 1.500 10 5 0-6-4-10-10-10z', people: 'M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM2.500 20c.5-4 3-6 6.500-6s6 2 6.500 6M16 4.500a3.500 3.500 0 0 1 0 6M18 14.500c2 .8 3.200 2.700 3.500 5.500',
  plans: 'M4 20V10M10 20V4M16 20v-8M21 20H3', scale: 'M12 4v16M7 20h10M5 7h14M5 7l-3 7h6zM19 7l-3 7h6z', page: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6', chart: 'M3 17l5-6 4 3 8-9M15 5h5v5', book: 'M12 6c-2-1.500-5-2-8-2v14c3 0 6 .5 8 2 2-1.500 5-2 8-2V4c-3 0-6 .5-8 2zM12 6v14', news: 'M4 6h16v12H4zM4 7l8 6 8-6', contacts: 'M5 4h14v16H5zM12 12a2.200 2.200 0 1 0 0-4.400 2.200 2.200 0 0 0 0 4.400zM8.500 16.500c.4-2 1.700-3 3.500-3s3.100 1 3.500 3', mail: 'M4 4h16v16H4zM4 14h4l1.500 2.500h5L16 14h4', spark: 'M12 3l2 6.500L20.500 12 14 14.500 12 21l-2-6.500L3.500 12 10 9.500z', gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM9 19.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z',
  shield: 'M12 3l8 3v6c0 5-3.500 8-8 9-4.500-1-8-4-8-9V6zM8.500 12l2.500 2.500 4.500-5', pulse: 'M3 12h4l3-7 4 14 3-7h4', list: 'M8 6h12M8 12h12M8 18h12M3.500 6h1M3.500 12h1M3.500 18h1', me: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.500 20.500c.8-4 3.600-6 7.500-6s6.700 2 7.500 6', home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', loan: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v10M15 9.500c-.5-1-1.500-1.500-3-1.500-3.800 0-3.800 4 0 4s3.800 4 0 4c-1.500 0-2.500-.5-3-1.500', wallet: 'M4 6h14v3M4 6v13h16V9H4M16 14h.01', out: 'M10 4H5v16h5M14 8l4 4-4 4M18 12H9', menu: 'M4 7h16M4 12h16M4 17h16', phone: 'M8 3h8v18H8zM11 18h2', check: 'M5 12.500l4.500 4.500L19 7.500', lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3', down: 'M12 4v12M7 11l5 5 5-5M5 20h14', up: 'M12 20V8M7 13l5-5 5 5M5 4h14',
};
export const icon = (k) => raw(`<svg class="i" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round"><path d="${ICONS[k]}"/></svg>`);
