import fs from 'node:fs';
const read = (folder) => {
  const dir = new URL(`../content/${folder}/`, import.meta.url);
  return fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort().map((f) => {
    const [, head, body] = fs.readFileSync(new URL(f, dir), 'utf8').match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
    return { file: f.replace('.md', ''), ...Object.fromEntries(head.split('\n').map((l) => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1).trim()])), body: body.trim() };
  });
};
export const loadArticles = () => read('articles').map(({ file, ...a }) => ({ no: parseInt(file, 10), slug: file.replace(/^\d+-/, ''), ...a }));
/** Questions with one short answer each, for search engines and AI tools to quote. */
export const loadAnswers = () => read('answers').map(({ file, title, ...a }) => ({ slug: file.replace(/^\d+-/, ''), question: title, ...a }));
/** Long pages. Each file becomes a page at its `route`, with a heading, introduction and text that admin can edit. */
export const longPages = read('pages').map((p) => ({ ...p, key: `page_${p.file.replace(/-/g, '_')}`, related: (p.related || '').split(/,\s*/).filter(Boolean) }));
export const pageBlocks = Object.fromEntries(longPages.flatMap((p) => [
  [`${p.key}_heading`, { page: p.title, label: 'Heading', text: p.heading }],
  [`${p.key}_intro`, { page: p.title, label: 'Introduction', text: p.intro }],
  [`${p.key}_text`, { page: p.title, label: 'Main text', text: p.body }],
]));
