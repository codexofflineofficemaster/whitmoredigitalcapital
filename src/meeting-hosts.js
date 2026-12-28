/** What each salesperson handles: the products and countries. New deals are shared out by it, see planner.js. */
import { one, run, now } from './db.js';
import { PRODUCTS } from './approvals.js';
import { COUNTRIES } from './markets.js';

const list = (s) => { try { const x = JSON.parse(s); return Array.isArray(x) ? x : []; } catch { return []; } };
/** Nothing ticked means everything. */
export function host(id) { const x = one('SELECT lines,countries FROM meeting_hosts WHERE admin_id=?', id); return { admin_id: id, lines: list(x?.lines), countries: list(x?.countries) }; }
export function saveHost(id, b) {
  const pick = (v, may) => JSON.stringify([...new Set([v || []].flat())].filter(may));
  run('INSERT INTO meeting_hosts(admin_id,lines,countries,updated) VALUES(?,?,?,?) ON CONFLICT(admin_id) DO UPDATE SET lines=excluded.lines,countries=excluded.countries,updated=excluded.updated', id, pick(b.lines, (x) => Object.hasOwn(PRODUCTS, x)), pick(b.countries, (x) => COUNTRIES.includes(x)), now());
}
