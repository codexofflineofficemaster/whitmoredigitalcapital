/** Reading spreadsheet files saved as CSV. */
export function parseCsv(s, sep = ',') {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; } else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ''; } else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; } else if (c !== '\r') cell += c;
  }
  row.push(cell); rows.push(row);
  return rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some(Boolean));
}
/**
 * Rows as objects, named by the first line. Spreadsheet programs in many countries write a semicolon or a tab between cells, so the first line decides.
 * Each object also has `line`, the number of the row in the sheet when no row is empty.
 */
export function parseTable(text) {
  const s = String(text || '').replace(/^\uFEFF/, ''), first = s.split('\n')[0], sep = [',', ';', '\t'].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  const [head = [], ...rows] = parseCsv(s, sep), names = head.map((x) => x.toLowerCase().replace(/[^a-z]+/g, '_').replace(/^_|_$/g, ''));
  return { names, rows: rows.map((r, i) => ({ ...Object.fromEntries(names.map((n, j) => [n, r[j] ?? ''])), line: i + 2 })) };
}
