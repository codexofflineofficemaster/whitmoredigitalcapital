/** The copy of a document that people download: a PDF, or a web page file when the PDF fonts lack the letters of someone's language. */
import { createRequire } from 'node:module';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import { h, md, when, plain } from './html.js';
import { unmark } from '../public/format.js';
import { setting } from './db.js';
import { SITE_URL } from './env.js';

const fonts = path.join(path.dirname(createRequire(import.meta.url).resolve('dejavu-fonts-ttf/package.json')), 'ttf');
const REGULAR = path.join(fonts, 'DejaVuSans.ttf'), BOLD = path.join(fonts, 'DejaVuSans-Bold.ttf');
const INK = '#10282b', SOFT = '#4b6265', BRAND = '#0b5458';
const company = () => setting('legal_name') || setting('company_name');

/** The signing record as rows, used on screen and in both kinds of copy. */
export const recordRows = (d, s) => [['Signed by', s.typed_name], ...(s.capacity ? [['Role', `${s.capacity}, for ${d.company}`]] : []), ['Email', d.email], ['Signed on', when(s.signed_at)], ['Document', `${d.title}, version ${d.version}`], ['Agreed to', s.statement],
  ['Identity confirmed with', s.method], ['IP address', s.ip], ['Device', s.agent], ['Document fingerprint (SHA-256)', s.digest], ['Record fingerprint (SHA-256)', s.record], ['Reference', d.id]];

const spans = (line) => unmark(line).replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, t, u) => `${t} (${u.startsWith('/') ? SITE_URL + u : u})`).split(/(\*\*.+?\*\*)/).filter(Boolean).map((x) => (/^\*\*.+\*\*$/.test(x) ? [x.slice(2, -2), true] : [x, false]));
function pdf(d, s) {
  return new Promise((done, stop) => {
    const p = new PDFDocument({ size: 'A4', margins: { top: 64, bottom: 64, left: 60, right: 60 }, bufferPages: true, info: { Title: d.title, Author: company(), CreationDate: new Date(s?.signed_at || d.created) } }), out = [];
    p.on('data', (x) => out.push(x)); p.on('end', () => done(Buffer.concat(out))); p.on('error', stop);
    p.registerFont('r', REGULAR); p.registerFont('b', BOLD);
    const width = p.page.width - 120, room = (n) => { if (p.y + n > p.page.height - 64) p.addPage(); };
    const text = (line, o = {}) => { const l = spans(line); l.forEach(([t, bold], i) => p.font(bold ? 'b' : 'r').text(t, { width: o.indent ? width - o.indent : width, lineGap: 2.5, continued: i < l.length - 1 })); };
    const heading = (t, size = 12.5) => { room(56); p.moveDown(0.7).font('b').fontSize(size).fillColor(BRAND).text(t, 60, p.y, { width }); p.moveDown(0.3).fontSize(9.5).fillColor(INK); };
    const rows = (list) => { for (const [a, b] of list) {
      p.fontSize(9.5); const w = 150, tall = Math.max(p.font('b').heightOfString(a, { width: w }), p.font('r').heightOfString(b, { width: width - w - 14 })) + 10; room(tall);
      const y = p.y; p.moveTo(60, y).lineTo(60 + width, y).lineWidth(0.5).strokeColor('#d5e0db').stroke();
      p.font('b').fillColor(SOFT).text(a, 60, y + 5, { width: w }); p.font('r').fillColor(INK).text(b, 60 + w + 14, y + 5, { width: width - w - 14 }); p.x = 60; p.y = y + tall;
    } p.moveDown(0.5); };
    p.font('b').fontSize(10).fillColor(BRAND).text(setting('company_name'));
    p.moveDown(0.8).fontSize(20).fillColor(INK).text(d.title, { width }); p.moveDown(0.2).font('r').fontSize(9.5).fillColor(SOFT).text(`Version ${d.version}. ${s ? `Signed on ${when(s.signed_at)}.` : d.needs_sign ? 'Not signed.' : `Sent on ${when(d.created)}.`}`); p.fillColor(INK);
    for (const b of d.body.split(/\n{2,}/)) {
      const lines = b.trim().split('\n'); if (!lines[0]) continue;
      const head = lines[0].match(/^#{2,3} (.+)/);
      if (head) { heading(plain(head[1])); lines.shift(); if (!lines.length) continue; }
      if (lines.length > 2 && lines.every((l) => l.startsWith('|'))) {
        const cells = lines.map((l) => l.slice(1, -1).split('|').map((c) => spans(c.trim()).map(([t]) => t).join('')));
        rows([...(cells[0].some(Boolean) ? [cells[0]] : []), ...cells.slice(2)].map(([a, ...rest]) => [a, rest.join('  ')])); continue;
      }
      p.x = 60; p.fontSize(9.5);
      for (const l of lines) {
        const item = l.match(/^(-|\d+\.) (.+)/); room(26);
        if (item) { const y = p.y; p.font('r').text(item[1] === '-' ? '•' : item[1], 62, y); p.y = y; p.x = 80; text(item[2], { indent: 20 }); p.x = 60; } else text(l);
      }
      p.moveDown(0.5);
    }
    if (s) {
      p.addPage(); heading('Signature', 15);
      p.moveDown(0.6).font('r').fontSize(20).fillColor(INK).text(s.typed_name, { width }); p.moveTo(60, p.y + 3).lineTo(320, p.y + 3).lineWidth(0.8).strokeColor(SOFT).stroke(); p.moveDown(0.5).fontSize(9.5).fillColor(SOFT).text('Signed electronically by typing this name'); heading('Signing record'); rows(recordRows(d, s));
    }
    const pages = p.bufferedPageRange();
    for (let i = 0; i < pages.count; i++) { p.switchToPage(i); p.page.margins.bottom = 0; p.font('r').fontSize(8).fillColor(SOFT).text(`${d.title.slice(0, 50)}, version ${d.version}. Reference ${d.id}. Page ${i + 1} of ${pages.count}`, 60, p.page.height - 40, { width, align: 'center', lineBreak: false }); }
    p.end();
  });
}
const web = (d, s) => h`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${d.title}</title><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:16px/1.6 system-ui,sans-serif;color:#10282b;max-width:760px;margin:40px auto;padding:0 20px}h2{color:#0b5458;font-size:19px;margin:28px 0 6px}table{border-collapse:collapse;width:100%}td,th{text-align:left;vertical-align:top;border-top:1px solid #d5e0db;padding:7px 14px 7px 0;overflow-wrap:anywhere}small{color:#4b6265}.sig{font-size:26px;border-bottom:1px solid #4b6265;display:inline-block;padding:0 40px 4px 0}@media print{body{margin:0}}</style></head><body><small>${company()}</small><h1>${d.title}</h1><p><small>Version ${d.version}. Reference ${d.id}</small></p>${md(d.body.replace(/\]\(\//g, `](${SITE_URL}/`))}${s && h`<h2>Signature</h2><p class="sig">${s.typed_name}</p><h2>Signing record</h2><table>${recordRows(d, s).map(([a, b]) => h`<tr><th>${a}</th><td>${b}</td></tr>`)}</table>`}</body></html>`.toString();

let probe;
/** The PDF fonts hold Latin, Greek and Cyrillic letters. */
export function pdfCanShow(text) {
  if (!/^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Common}\p{Script=Inherited}]*$/u.test(text)) return false;
  probe ??= new PDFDocument({ autoFirstPage: false }).font(REGULAR)._font.font;
  return [...text].every((c) => c === '\n' || probe.hasGlyphForCodePoint(c.codePointAt(0)));
}
/** Gives back { name, type, body } for a download. */
export async function documentFile(d, s) {
  const name = `whitmore-${d.slug}-v${d.version}${s ? '-signed' : ''}`;
  return pdfCanShow([d.title, d.body, company(), ...(s ? recordRows(d, s).flat() : [])].join('\n')) ? { name: `${name}.pdf`, type: 'application/pdf', body: await pdf(d, s) } : { name: `${name}.html`, type: 'text/html; charset=utf-8', body: web(d, s) };
}
