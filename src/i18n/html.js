/**
 * Translates finished HTML. Each block of text (a paragraph, a button, a table cell) is looked up as a whole sentence.
 * Links and bold inside it become <a>, <b> and so on in the order they appear, so a translation can move them.
 * Anything inside translate="no" is left alone: names, messages people wrote, signed documents.
 */
import { esc } from '../html.js';
import { tidy } from '../../public/words.js';

const INLINE = new Set(['a', 'b', 'strong', 'em', 'i', 'u', 's', 'small', 'span', 'code', 'br', 'font', 'time', 'sup', 'sub', 'abbr', 'mark', 'svg', 'img', 'kbd']);
const VOID = new Set(['br', 'img', 'input', 'meta', 'link', 'hr', 'source', 'col', 'wbr']);
const OPAQUE = new Set(['script', 'style', 'textarea', 'svg', 'template', 'noscript']);
const TOKEN = /<!--[\s\S]*?-->|<!doctype[^>]*>|<(\/?)([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', copy: '©', nbsp: '\u00a0', middot: '·', rarr: '→', larr: '←', times: '×', ndash: '–', mdash: '—', hellip: '…', reg: '®' };
export const decode = (s) => s.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (m, d, x, n) => (d ? String.fromCodePoint(Number(d)) : x ? String.fromCodePoint(parseInt(x, 16)) : NAMED[n] ?? m));
const ATTRS = /\s(placeholder|title|aria-label|alt|data-name|data-tip|label)="([^"]*)"/g;

function parse(html) {
  const root = { kids: [], open: '', close: '' }, stack = [root];
  const top = () => stack.at(-1), text = (s) => s && top().kids.push({ text: s });
  let at = 0, m;
  TOKEN.lastIndex = 0;
  while ((m = TOKEN.exec(html))) {
    text(html.slice(at, m.index)); at = TOKEN.lastIndex;
    const [all, end, name] = m;
    if (!name) { top().kids.push({ raw: all }); continue; }
    const tag = name.toLowerCase();
    if (end) {
      const i = stack.findLastIndex((n) => n.tag === tag);
      if (i > 0) { stack[i].close = all; stack.length = i; } else top().kids.push({ raw: all });
      continue;
    }
    const node = { tag, open: all, kids: [], close: '' };
    top().kids.push(node);
    if (OPAQUE.has(tag)) {
      const stop = new RegExp(`</${tag}\\s*>`, 'gi'); stop.lastIndex = at;
      const e = stop.exec(html), till = e ? e.index : html.length;
      node.inner = html.slice(at, till); node.close = e ? e[0] : ''; at = e ? stop.lastIndex : html.length; TOKEN.lastIndex = at;
    } else if (!VOID.has(tag) && !all.endsWith('/>')) stack.push(node);
  }
  text(html.slice(at));
  return root;
}
const letters = (n) => (n < 26 ? '' : String.fromCharCode(96 + Math.floor(n / 26))) + String.fromCharCode(97 + (n % 26));
const fixed = (n) => /\stranslate="no"/.test(n.open || '');
const inline = (n) => n.text !== undefined || (INLINE.has(n.tag) && !fixed(n) && n.kids.every(inline));
// Commas between links do not make a sentence.
const solid = (n) => n.text !== undefined && /\p{L}/u.test(decode(n.text));

/** Walks every sentence of a page. on(english) returns the translation, or undefined. tag(open) may change a tag. */
export function walk(html, on, { tag = (s) => s, script } = {}) {
  // What a search result or a shared link shows. Other meta tags hold no sentences.
  const SHOWN = /^<meta (?:name="description"|property="og:(?:title|description)") /;
  const attrs = (s) => tag((SHOWN.test(s) ? s.replace(/\scontent="([^"]*)"/, (m, v) => { const t = on(tidy(decode(v)), 'attribute'); return t === undefined ? m : ` content="${esc(t)}"`; }) : s).replace(ATTRS, (m, k, v) => { if (!v.trim()) return m; const t = on(tidy(decode(v)), 'attribute'); return t === undefined ? m : ` ${k}="${esc(t)}"`; }));
  const asIs = (n) => n.text ?? n.raw ?? `${tag(n.open)}${n.inner ?? n.kids.map(asIs).join('')}${n.close}`;
  /** One sentence: text with inline tags inside. */
  function sentence(run) {
    const tags = [];
    const key = (n) => {
      if (n.text !== undefined) return decode(n.text);
      const id = letters(tags.length); tags.push(n);
      return n.inner !== undefined || VOID.has(n.tag) ? `<${id}/>` : `<${id}>${n.kids.map(key).join('')}</${id}>`;
    };
    const whole = run.map(key).join(''), said = on(tidy(whole), 'text');
    if (said === undefined) return run.map((n) => (n.text !== undefined ? n.text : `${attrs(n.open)}${n.inner ?? n.kids.map(asIs).join('')}${n.close}`)).join('');
    const seen = new Set();
    let out = esc(said).replace(/&lt;(\/?)([a-z]{1,2})(\/?)&gt;/g, (m, end, id, alone) => {
      const n = tags[tags.findIndex((_, i) => letters(i) === id)]; if (!n) return m;
      if (end) return n.close; seen.add(id);
      return alone ? `${attrs(n.open)}${n.inner ?? ''}${n.close}` : attrs(n.open);
    });
    const lead = whole.match(/^\s*/)[0] ? ' ' : '', tail = whole.match(/\s*$/)[0] ? ' ' : '';
    return `${lead}${out}${tail}`;
  }
  function group(run) {
    if (!run.length) return '';
    if (!run.some(solid)) return run.map(node).join('');
    // Icons before and after the words are not part of the sentence.
    let a = 0, z = run.length; const bare = (n) => n.text !== undefined ? !n.text.trim() : n.inner !== undefined || VOID.has(n.tag);
    while (a < z && bare(run[a])) a++; while (z > a && bare(run[z - 1])) z--;
    return `${run.slice(0, a).map(node).join('')}${sentence(run.slice(a, z))}${run.slice(z).map(node).join('')}`;
  }
  function kids(n) {
    let out = '', run = [];
    for (const k of n.kids) { if (inline(k)) run.push(k); else { out += group(run); run = []; out += node(k); } }
    return out + group(run);
  }
  function node(n) {
    if (n.text !== undefined) return n.text;
    if (n.raw !== undefined) return n.raw;
    if (fixed(n)) return asIs(n);
    if (n.tag === 'script') return `${n.open}${/ld\+json/.test(n.open) && script ? script(n.inner) : n.inner}${n.close}`;
    if (n.tag === 'template') return `${n.open}${walk(n.inner, on, { tag, script })}${n.close}`;
    if (n.inner !== undefined) return `${attrs(n.open)}${n.inner}${n.close}`;
    return `${attrs(n.open)}${kids(n)}${n.close}`;
  }
  return kids(parse(html));
}
