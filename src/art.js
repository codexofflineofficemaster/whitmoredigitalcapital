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
export const rosette = raw('<img class="rosette" src="/icons/seal-1500.webp" srcset="/icons/seal-840.webp 840w, /icons/seal-1500.webp 1500w" sizes="(max-width: 640px) 560px, min(900px, 74vw)" alt="" width="900" height="900" fetchpriority="high">');
function wPaths() {
  return '<path d="M2 4 15 36 24 14"/><path d="M24 14 33 36 46 4"/><path d="M10 4 19.500 27"/><path d="M38 4 28.500 27"/>';
}
export const mark = raw(`<svg class="mark" viewBox="0 0 48 40" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3.600" stroke-linecap="square" stroke-linejoin="miter">${wPaths()}</svg>`);
export const iconSvg = (size, pad) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100"><rect width="100" height="100" fill="#0b5458"/><g transform="translate(${pad} ${50 - (40 * (100 - 2 * pad)) / 96}) scale(${(100 - 2 * pad) / 48})" fill="none" stroke="#fff" stroke-width="3.600" stroke-linecap="square">${wPaths()}</g></svg>`;
