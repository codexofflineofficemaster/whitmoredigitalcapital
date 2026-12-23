import fs from 'node:fs';
const dir = new URL('../content/articles/', import.meta.url);
export function loadArticles() {
  return fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort().map((f) => {
    const [, head, body] = fs.readFileSync(new URL(f, dir), 'utf8').match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
    const meta = Object.fromEntries(head.split('\n').map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1).trim()]));
    return { no: parseInt(f, 10), slug: f.replace(/^\d+-/, '').replace('.md', ''), ...meta, body: body.trim() };
  });
}
