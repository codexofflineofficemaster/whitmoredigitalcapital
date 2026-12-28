// A reply box with formatting. It sits over a plain text box and keeps the text there in step, so forms send as before.
import { FONTS, SIZES, COLORS, inline } from './format.js';
const el = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; if (text != null) x.textContent = text; return x; };
const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
/** From saved text to what the box shows. */
export const toHtml = (text) => {
  let out = '', list = '';
  const shut = () => { if (list) out += `</${list}>`; list = ''; };
  for (const l of String(text).replace(/\r/g, '').split('\n')) {
    const m = l.match(/^(?:(- )|\d+\. )(.*)/);
    if (m) { const kind = m[1] ? 'ul' : 'ol'; if (list !== kind) { shut(); out += `<${kind}>`; list = kind; } out += `<li>${inline(esc(m[2])) || '<br>'}</li>`; continue; }
    if (list && !l.trim()) { shut(); continue; }
    shut(); const head = l.match(/^#{1,4} (.+)/); out += `<div>${head ? `<strong>${inline(esc(head[1]))}</strong>` : inline(esc(l)) || '<br>'}</div>`;
  }
  shut(); return out;
};
const named = (list, v) => Object.keys(list).find((k) => list[k][1].replace(/["'\s]/g, '').toLowerCase() === String(v).replace(/["'\s]/g, '').toLowerCase());
const rgb = (v) => { const m = v.match(/^rgb\((\d+), ?(\d+), ?(\d+)\)$/); return m ? `#${m.slice(1).map((n) => Number(n).toString(16).padStart(2, '0')).join('')}` : v; };
/** From the box back to text. Every piece of a line carries its own marks, so a mark never runs past the end of a line. */
const toText = (root) => {
  const lines = [{ runs: [] }], cur = () => lines.at(-1);
  // `used`: the line exists even if it is empty. `ended`: whatever comes next starts a new line.
  const add = (o = {}) => { if (cur().used) lines.push({ runs: [], ...o }); else Object.assign(cur(), o); cur().used = true; return cur(); };
  const end = () => { if (cur().used) cur().ended = true; };
  const walk = (node, s) => {
    for (const n of node.childNodes) {
      if (n.nodeType === 3) { const t = n.data.replace(/[\u200b\n]/g, '').replace(/\u00a0/g, ' '); if (t) { if (!cur().used || cur().ended) add(); cur().runs.push({ t, s }); } continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.tagName, x = { ...s };
      if (tag === 'BR') { if (!cur().used || cur().ended) add(); cur().ended = true; continue; }
      if (/^(B|STRONG)$/.test(tag)) x.b = true; if (/^(I|EM)$/.test(tag)) x.i = true; if (tag === 'U') x.u = true; if (/^(S|STRIKE|DEL)$/.test(tag)) x.s = true;
      if (tag === 'A') x.href = n.getAttribute('href');
      if (tag === 'FONT') { if (n.face) x.font = named(FONTS, n.face); if (n.size) x.size = named(SIZES, n.size); if (n.color) x.color = named(COLORS, rgb(n.color)); }
      if (/^(UL|OL)$/.test(tag)) {
        if (cur().used && (cur().runs.length || cur().start)) add();
        [...n.children].forEach((li, k) => { add({ start: tag === 'UL' ? '- ' : `${k + 1}. ` }); walk(li, x); end(); });
        add(); end(); continue;
      }
      const block = /^(DIV|P|H[1-6]|BLOCKQUOTE)$/.test(tag); if (block && cur().runs.length) end();
      walk(n, x); if (block) end();
    }
  };
  walk(root, {});
  const mark = (runs) => {
    const put = []; for (const r of runs) { const k = JSON.stringify(r.s); if (put.at(-1)?.k === k) put.at(-1).t += r.t; else put.push({ ...r, k }); }
    return put.map(({ t, s }) => {
      const [, a, w, z] = t.match(/^(\s*)([^]*?)(\s*)$/); if (!w) return t; let o = w;
      if (s.b) o = `**${o}**`; for (const k of ['s', 'u', 'i']) if (s[k]) o = `{${k}}${o}{/${k}}`;
      if (s.href && /^(https?:\/\/|\/|mailto:)[^\s)]+$/.test(s.href)) o = `[${o.replace(/[[\]]/g, '')}](${s.href})`;
      for (const k of ['size', 'color', 'font']) if (s[k]) o = `{${k}:${s[k]}}${o}{/${k}}`;
      return a + o + z;
    }).join('');
  };
  return lines.map((l) => (l.start || '') + mark(l.runs)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
};

/** channel: where the message goes. Telegram and WhatsApp have no fonts, sizes or colours, and WhatsApp has no underline. */
export function editor(area, { onInput = () => {} } = {}) {
  const wrap = el('div', 'rich'), bar = el('div', 'rich-bar'), box = el('div', 'rich-box'), url = el('div', 'rich-url'), said = el('p', 'rich-said');
  box.contentEditable = 'true'; box.setAttribute('role', 'textbox'); box.setAttribute('aria-multiline', 'true'); box.setAttribute('aria-label', area.getAttribute('aria-label') || area.closest('label')?.firstChild.textContent.trim() || 'Message'); box.dataset.hint = area.placeholder || '';
  bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Formatting'); said.setAttribute('role', 'status'); said.hidden = true; url.hidden = true;
  let range = null; const keep = () => { const s = getSelection(); if (s.rangeCount && box.contains(s.anchorNode)) range = s.getRangeAt(0).cloneRange(); };
  const back = () => { keep(); box.focus(); if (range) { const s = getSelection(); s.removeAllRanges(); s.addRange(range); } };
  const sync = () => { box.classList.toggle('empty', !box.textContent.trim() && !box.querySelector('li')); area.value = toText(box); onInput(); };
  const cmd = (name, value) => { back(); document.execCommand('styleWithCSS', false, false); document.execCommand(name, false, value); keep(); sync(); state(); };
  // Fonts, sizes and colours are put on by hand, because the browser's own commands for them need inline styles, which this website blocks.
  const font = (attr, value) => {
    back(); const s = getSelection(); if (!s.rangeCount) return; const r = s.getRangeAt(0), wrapIn = (n) => { const f = el('font'); f.setAttribute(attr, value); n.replaceWith(f); f.append(n); return n; };
    if (r.collapsed) { const n = document.createTextNode('\u200b'); r.insertNode(n); wrapIn(n); s.collapse(n, 1); } else {
      const { startContainer: a, startOffset: from, endContainer: z, endOffset: upTo } = r, walk = document.createTreeWalker(r.commonAncestorContainer.nodeType === 3 ? r.commonAncestorContainer.parentNode : r.commonAncestorContainer, 4), list = [];
      while (walk.nextNode()) if (r.intersectsNode(walk.currentNode)) list.push(walk.currentNode);
      const done = []; for (let n of list) { if (n === z) { if (!upTo) continue; if (upTo < n.length) n.splitText(upTo); } if (n === a) { if (from >= n.length) continue; if (from) n = n.splitText(from); } if (n.data) done.push(wrapIn(n)); }
      if (done.length) s.setBaseAndExtent(done[0], 0, done.at(-1), done.at(-1).length);
    }
    keep(); sync();
  };
  const tools = [['bold', 'B', 'Bold'], ['italic', 'I', 'Italic'], ['underline', 'U', 'Underline'], ['strikeThrough', 'S', 'Strike through'], ['insertUnorderedList', '• List', 'Bulleted list']].map(([name, face, title]) => { const b = el('button', `t-${name}`, face); b.type = 'button'; b.title = title; b.setAttribute('aria-label', title); b.addEventListener('pointerdown', (e) => e.preventDefault()); b.addEventListener('click', () => cmd(name)); bar.append(b); return [b, name]; });
  const addLink = el('button', 't-link', 'Link'); addLink.type = 'button'; addLink.addEventListener('pointerdown', (e) => e.preventDefault()); bar.append(addLink);
  const choice = (title, name, list, none) => { const s = el('select', `t-${name}`); s.setAttribute('aria-label', title); s.append(new Option(title, '')); s.append(new Option('Standard', none)); for (const [t, v] of Object.values(list)) s.append(new Option(t, v)); s.addEventListener('change', () => { if (s.value) font(name, s.value); s.value = ''; }); bar.append(s); };
  choice('Font', 'face', FONTS, 'Hanken'); choice('Size', 'size', SIZES, '3'); choice('Colour', 'color', COLORS, '#10282b');
  const clean = el('button', 't-clear', 'Clear'); clean.type = 'button'; clean.title = 'Remove the formatting from what you selected, or from everything'; clean.addEventListener('pointerdown', (e) => e.preventDefault()); clean.addEventListener('click', () => { back(); const all = getSelection().isCollapsed; if (all) { getSelection().selectAllChildren(box); keep(); } cmd('removeFormat'); cmd('unlink'); if (all) { getSelection().collapseToEnd(); keep(); } }); bar.append(clean);
  const state = () => { for (const [b, name] of tools) b.setAttribute('aria-pressed', document.queryCommandState(name)); };
  document.addEventListener('selectionchange', () => { if (document.activeElement === box) { keep(); state(); } });
  // The address of a link is typed in a small row under the buttons.
  const to = el('input'), ok = el('button', '', 'Add link'); to.placeholder = 'https://'; to.setAttribute('aria-label', 'Address of the link'); ok.type = 'button'; url.append(to, ok);
  addLink.addEventListener('click', () => { keep(); url.hidden = !url.hidden; if (!url.hidden) to.focus(); });
  const link = () => { let v = to.value.trim(); if (!v) return; if (!/^(https?:\/\/|\/|mailto:)/i.test(v)) v = /^[^\s/]+@[^\s/]+$/.test(v) ? `mailto:${v}` : `https://${v}`; v = v.replace(/\s/g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29'); back(); if (getSelection().isCollapsed) cmd('insertHTML', `<a href="${esc(v)}">${esc(to.value.trim())}</a>&nbsp;`); else cmd('createLink', v); to.value = ''; url.hidden = true; };
  ok.addEventListener('click', link); to.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); link(); } if (e.key === 'Escape') { url.hidden = true; back(); } });
  box.addEventListener('input', () => { said.hidden = true; sync(); });
  box.addEventListener('paste', (e) => { e.preventDefault(); document.execCommand('insertText', false, e.clipboardData.getData('text/plain')); });
  box.addEventListener('drop', (e) => e.preventDefault());
  area.required = false; area.hidden = true; const label = area.closest('label'); wrap.append(bar, url, box, said); if (label) { label.after(wrap); label.classList.add('rich-label'); label.addEventListener('click', (e) => { e.preventDefault(); box.focus(); }); } else area.after(wrap);
  const api = {
    box, bar, get value() { return area.value; },
    set(text) { said.hidden = true; box.innerHTML = text ? toHtml(text) : ''; range = null; sync(); },
    /** Puts text in the box. Anything already typed can be brought back. */
    swap(text, words) { const was = area.value; api.set(text); if (was.trim() && was !== text) api.say(`${words} `, 'Put my text back', () => api.set(was)); },
    say(words, button, go) { said.replaceChildren(words); if (button) { const b = el('button', '', button); b.type = 'button'; b.addEventListener('click', () => { said.hidden = true; go(); box.focus(); }); said.append(b); } said.hidden = false; },
    focus() { box.focus(); const s = getSelection(); s.selectAllChildren(box); s.collapseToEnd(); },
    set disabled(v) { box.contentEditable = v ? 'false' : 'true'; wrap.classList.toggle('off', v); }, get disabled() { return box.contentEditable === 'false'; },
    set channel(c) { bar.dataset.channel = c || ''; },
  };
  document.execCommand('defaultParagraphSeparator', false, 'div'); api.channel = area.dataset.rich; api.set(area.value);
  return api;
}
/** Asks the AI for a draft of one ticket. Nothing is sent to the customer. */
export async function askDraft(id) {
  const r = await fetch(`/admin/tickets/${id}/draft`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
  if (r.redirected) { location.href = '/admin/login'; throw new Error('Please log in again.'); }
  const d = await r.json().catch(() => ({ error: 'Something went wrong. Please try again.' })); if (!r.ok) throw new Error(d.error); return d.text;
}
/** Everything in the form, such as who answered when the page was opened and which questions this settles. */
const sending = (form, act, text) => { const b = new URLSearchParams(new FormData(form)); b.set('do', act); b.set('message', text); return b; };
// On admin pages, every box marked data-rich gets the buttons.
for (const area of document.querySelectorAll('.admin textarea[data-rich]')) {
  const box = editor(area), form = area.form, ai = form.querySelector('[value=draft]'), pick = document.querySelector('#use-reply');
  // Send a reply or save a note without reloading: post it, then refresh just the message thread.
  form.addEventListener('submit', async (e) => {
    const act = e.submitter?.value;
    if (act !== 'send' && act !== 'note') return; // The AI draft and delete buttons are handled on their own.
    e.preventDefault();
    if (!area.value.trim()) { box.say('Write a message first.'); box.focus(); return; }
    const btn = e.submitter, was = btn.textContent; btn.disabled = true; btn.textContent = act === 'note' ? 'Saving...' : 'Sending...';
    try {
      const r = await fetch(location.pathname, { method: 'POST', headers: { 'x-ajax': '1' }, body: sending(form, act, area.value) });
      if (r.redirected) { location.href = '/admin/login'; return; }
      const d = await r.json().catch(() => ({ error: 'Something went wrong. Please try again.' }));
      if (!r.ok || d.error) { box.say(d.error || 'Could not send.'); }
      else if (d.reload) { box.set(''); location.assign(`${location.pathname}?ok=1`); return; } // Someone else answers now, or a question is settled: show the whole page again.
      else { if (d.rev) for (const x of document.querySelectorAll('input[name=rev]')) x.value = d.rev; const th = document.querySelector('#thread'); if (th && d.thread != null) { th.innerHTML = d.thread; th.scrollIntoView({ block: 'end' }); } box.set(''); box.say(d.ok || 'Done.'); }
    } catch { box.say('Could not reach the server. Please try again.'); }
    btn.disabled = false; btn.textContent = was;
  });
  ai?.addEventListener('click', async (e) => {
    e.preventDefault(); if (ai.disabled) return; const was = ai.textContent; ai.disabled = true; ai.textContent = 'AI is writing...';
    try { box.swap(await askDraft(form.dataset.ticket), 'The AI draft is in the box. Check it before you send it.'); if (!box.box.parentNode.querySelector('.rich-said:not([hidden])')) box.say('AI wrote this draft. Check it before you send it.'); box.focus(); } catch (x) { box.say(x.message); }
    ai.disabled = false; ai.textContent = was;
  });
  if (pick && ai) pick.addEventListener('submit', (e) => { e.preventDefault(); const o = pick.querySelector('select').selectedOptions[0]; if (o) { box.swap(o.dataset.body, 'The saved reply is in the box.'); box.focus(); } });
}
