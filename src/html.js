class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Raw(s);
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const out = (v) => (v instanceof Raw ? v.s : Array.isArray(v) ? v.map(out).join('') : v === false || v == null ? '' : esc(v));
/** Tagged template: every value is escaped unless it is itself `h` output or `raw()`. */
export const h = (s, ...v) => new Raw(s.reduce((a, x, i) => a + out(v[i - 1]) + x));

const inline = (s) => esc(s)
  .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
  .replace(/\[([^\]]+)\]\(((?:https?:\/\/|\/|mailto:)[^\s)]+)\)/g, '<a href="$2">$1</a>');
/** Small, safe Markdown: headings, lists, tables, paragraphs, bold and links. HTML in the source is shown as text. */
export const anchor = (t) => t.toLowerCase().replace(/\(.*?\)/g, '').trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
export const headings = (src) => String(src).split('\n').filter((l) => l.startsWith('## ')).map((l) => l.slice(3).trim());
export function md(src) {
  return raw(String(src).replace(/\r/g, '').split(/\n{2,}/).map((b) => {
    const lines = b.trim().split('\n');
    if (!lines[0]) return '';
    const head = lines[0].match(/^(#{2,3}) (.+)/);
    if (head) return `<h${head[1].length} id="${anchor(head[2])}">${inline(head[2])}</h${head[1].length}>${lines.length > 1 ? md(lines.slice(1).join('\n')) : ''}`;
    if (lines.every((l) => /^- /.test(l))) return `<ul>${lines.map((l) => `<li>${inline(l.slice(2))}</li>`).join('')}</ul>`;
    if (lines.every((l) => /^\d+\. /.test(l))) return `<ol>${lines.map((l) => `<li>${inline(l.replace(/^\d+\. /, ''))}</li>`).join('')}</ol>`;
    if (lines.length > 2 && lines.every((l) => l.startsWith('|'))) {
      const cells = (l) => l.slice(1, -1).split('|').map((c) => c.trim()), names = cells(lines[0]);
      // On a phone, wide tables show each row as a block, with the column names from data-name.
      const row = (l, t) => `<tr>${cells(l).map((c, i) => `<${t}${t === 'td' && i ? ` data-name="${esc(names[i])}"` : ''}>${inline(c)}</${t}>`).join('')}</tr>`;
      return `<div class="scroll"><table${names.length > 2 ? ' class="wide"' : ''}><thead>${row(lines[0], 'th')}</thead><tbody>${lines.slice(2).map((l) => row(l, 'td')).join('')}</tbody></table></div>`;
    }
    return `<p>${lines.map(inline).join('<br>')}</p>`;
  }).join('\n'));
}
export const plain = (s) => String(s).replace(/\*\*/g, '').replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1: $2');
export const money = (n, cur = 'USD') => new Intl.NumberFormat('en-US', { style: 'currency', currency: cur, maximumFractionDigits: 0 }).format(n);
export const date = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
export const when = (iso) => `${date(iso)}, ${iso.slice(11, 16)} UTC`;
