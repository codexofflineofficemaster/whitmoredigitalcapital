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
export const seal = raw('<div class="seal"><img src="/icons/seal-840.webp" srcset="/icons/seal-560.webp 560w, /icons/seal-840.webp 840w" sizes="(max-width:640px) 190px, 44vw" alt="" width="840" height="840" fetchpriority="low"></div>');
export const sideSeal = raw('<div class="seal side" aria-hidden="true"></div>');
function wPaths() {
  return '<path d="M2 4 15 36 24 14"/><path d="M24 14 33 36 46 4"/><path d="M10 4 19.500 27"/><path d="M38 4 28.500 27"/>';
}
export const mark = raw(`<svg class="mark" viewBox="0 0 48 40" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="3.600" stroke-linecap="square" stroke-linejoin="miter">${wPaths()}</svg>`);
export const iconSvg = (size, pad) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 100 100"><rect width="100" height="100" fill="#0b5458"/><g transform="translate(${pad} ${50 - (40 * (100 - 2 * pad)) / 96}) scale(${(100 - 2 * pad) / 48})" fill="none" stroke="#fff" stroke-width="3.600" stroke-linecap="square">${wPaths()}</g></svg>`;
/** Line icons, 24 by 24, drawn for this project. */
const ICONS = {
  star: 'M12 3.500l2.600 5.400 5.900.8-4.300 4.100 1 5.900L12 16.900l-5.200 2.800 1-5.900L3.500 9.700l5.900-.8z', calendar: 'M4 6h16v14H4zM4 10.500h16M8 3.500V8M16 3.500V8', video: 'M3 6h12v12H3zM15 10.500l6-3.500v10l-6-3.500', target: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 12h.01', steps: 'M4 6h16v5H4zM4 15h10v4H4zM18 14v6M15 17h6',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l1.500 2h-15zM10 21h4', grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z', x: 'M6 6l12 12M18 6L6 18', back: 'M15 5l-7 7 7 7', dots: 'M12 4.200a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2zM12 17.800a1 1 0 1 0 0 2 1 1 0 0 0 0-2z', send: 'M4 12l16-8-6 16-3-7z',
  chat: 'M4 5h16v11H10l-5 4v-4H4zM8 9.500h8M8 12.500h5', ticket: 'M4 7h16v3.500a1.500 1.500 0 0 0 0 3V17H4v-3.500a1.500 1.500 0 0 0 0-3zM14 7v10', reply: 'M10 6L4 11l6 5v-3c5 0 8 1.500 10 5 0-6-4-10-10-10z', people: 'M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM2.500 20c.5-4 3-6 6.500-6s6 2 6.500 6M16 4.500a3.500 3.500 0 0 1 0 6M18 14.500c2 .8 3.200 2.700 3.500 5.500',
  plans: 'M4 20V10M10 20V4M16 20v-8M21 20H3', scale: 'M12 4v16M7 20h10M5 7h14M5 7l-3 7h6zM19 7l-3 7h6z', page: 'M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h6', chart: 'M3 17l5-6 4 3 8-9M15 5h5v5', book: 'M12 6c-2-1.500-5-2-8-2v14c3 0 6 .5 8 2 2-1.500 5-2 8-2V4c-3 0-6 .5-8 2zM12 6v14', news: 'M4 6h16v12H4zM4 7l8 6 8-6', contacts: 'M5 4h14v16H5zM12 12a2.200 2.200 0 1 0 0-4.400 2.200 2.200 0 0 0 0 4.400zM8.500 16.500c.4-2 1.700-3 3.500-3s3.100 1 3.500 3', mail: 'M4 4h16v16H4zM4 14h4l1.500 2.500h5L16 14h4', spark: 'M12 3l2 6.500L20.500 12 14 14.500 12 21l-2-6.500L3.500 12 10 9.500z', gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM9 19.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z',
  shield: 'M12 3l8 3v6c0 5-3.500 8-8 9-4.500-1-8-4-8-9V6zM8.500 12l2.500 2.500 4.500-5', pulse: 'M3 12h4l3-7 4 14 3-7h4', list: 'M8 6h12M8 12h12M8 18h12M3.500 6h1M3.500 12h1M3.500 18h1', me: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.500 20.500c.8-4 3.600-6 7.500-6s6.700 2 7.500 6', home: 'M4 11l8-7 8 7v9h-5v-6H9v6H4z', loan: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v10M15 9.500c-.5-1-1.500-1.500-3-1.500-3.800 0-3.800 4 0 4s3.800 4 0 4c-1.500 0-2.500-.5-3-1.500', wallet: 'M4 6h14v3M4 6v13h16V9H4M16 14h.01', out: 'M10 4H5v16h5M14 8l4 4-4 4M18 12H9', menu: 'M4 7h16M4 12h16M4 17h16', phone: 'M8 3h8v18H8zM11 18h2', check: 'M5 12.500l4.500 4.500L19 7.500', lock: 'M6 11h12v9H6zM8.500 11V8a3.500 3.500 0 0 1 7 0v3', down: 'M12 4v12M7 11l5 5 5-5M5 20h14', up: 'M12 20V8M7 13l5-5 5 5M5 4h14',
};
export const icon = (k) => raw(`<svg class="i" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.700" stroke-linecap="round" stroke-linejoin="round"><path d="${ICONS[k]}"/></svg>`);
/** The marks of the messaging apps, in their own colours. Shapes from Simple Icons, which are in the public domain. */
const BRANDS = {
  whatsapp: 'M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z',
  telegram: 'M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z',
};
export const brand = (k) => raw(`<svg class="brand-${k}" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><path d="${BRANDS[k]}"/></svg>`);
