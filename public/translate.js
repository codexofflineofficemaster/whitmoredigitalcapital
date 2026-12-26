// Translates what the other scripts write into the page. The page itself already arrives translated (src/i18n).
// The change is made before the browser paints, so the English is never seen.
import { dictionary, tidy } from './words.js';

const me = document.getElementById('translate'), ATTRS = ['placeholder', 'title', 'aria-label', 'alt', 'data-tip'];
if (me?.dataset.words) {
  const { words, locale } = await (await fetch(me.dataset.words)).json(), look = dictionary(words, locale);
  const off = (n) => (n.nodeType === 1 ? n : n.parentElement)?.closest('[translate="no"],script,style,textarea');
  const done = new WeakMap(), marks = new WeakMap();
  const text = (n) => {
    const s = n.data; if (!s.trim() || done.get(n) === s || off(n)) return;
    const t = look(s), out = t === undefined ? s : `${s.match(/^\s*/)[0]}${t}${s.match(/\s*$/)[0]}`;
    done.set(n, out); if (out !== s) n.data = out;
  };
  const attr = (e, k) => {
    const s = e.getAttribute(k); if (!s || off(e)) return;
    const was = marks.get(e) || {}; if (was[k] === s) return;
    const t = look(s) ?? s; marks.set(e, { ...was, [k]: t }); if (t !== s) e.setAttribute(k, t);
  };
  const tree = (n) => {
    if (n.nodeType === 3) return text(n);
    if (n.nodeType !== 1) return;
    for (const k of ATTRS) if (n.hasAttribute(k)) attr(n, k);
    const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    while (w.nextNode()) { const x = w.currentNode; if (x.nodeType === 3) text(x); else for (const k of ATTRS) if (x.hasAttribute(k)) attr(x, k); }
  };
  new MutationObserver((list) => { for (const m of list) { if (m.type === 'characterData') text(m.target); else if (m.type === 'attributes') attr(m.target, m.attributeName); else m.addedNodes.forEach(tree); } })
    .observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  tree(document.body);
  // Messages that the browser itself shows beside a form field.
  const own = HTMLInputElement.prototype.setCustomValidity;
  HTMLInputElement.prototype.setCustomValidity = function say(s) { own.call(this, s ? look(tidy(s)) ?? s : s); };
} else {
  // An English page: offer the visitor their own language, once.
  const wants = (navigator.languages || []).map((l) => l.slice(0, 2).toLowerCase()), first = wants.find((l) => l === 'en' || document.querySelector(`.langs a[data-offer][hreflang^="${l}"]`));
  const a = first && first !== 'en' && document.querySelector(`.langs a[data-offer][hreflang^="${first}"]`);
  let shown = true; try { shown = localStorage.getItem('language-offer') === '1'; } catch { /* storage is off, so do not ask on every page */ }
  if (a && !shown) {
    const p = document.createElement('p'), go = document.createElement('a'), x = document.createElement('button');
    p.className = 'lang-note'; p.lang = a.hreflang; go.href = a.href; go.textContent = a.dataset.offer; x.type = 'button'; x.textContent = '×'; x.setAttribute('aria-label', 'Close');
    const stop = () => { try { localStorage.setItem('language-offer', '1'); } catch { /* fine */ } };
    go.addEventListener('click', stop); x.addEventListener('click', () => { stop(); p.remove(); });
    p.append(go, x); document.getElementById('main')?.before(p);
  }
}
