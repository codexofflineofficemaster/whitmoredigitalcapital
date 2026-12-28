/** What was spent on adverts, in US dollars. The one place that adds it up, so every report shows the same figure. */
import { all } from './db.js';
import { isReal } from './ad-networks.js';
import { addDays } from './worktime.js';

const AD = { google: 'google_ads', meta: 'meta_ads' };
/** The part of a month's amount that falls into the period. Whole days, because nobody types in more than a month. */
function typedIn(from, to) {
  const out = {};
  for (const x of all('SELECT * FROM sales_spend WHERE month BETWEEN ? AND ?', from.slice(0, 7), to.slice(0, 7))) {
    const first = `${x.month}-01`, next = new Date(Date.UTC(+x.month.slice(0, 4), +x.month.slice(5), 1)).toISOString().slice(0, 10), size = (Date.parse(next) - Date.parse(first)) / 864e5;
    const a = from > first ? from : first, b = addDays(to, 1) < next ? addDays(to, 1) : next;
    out[x.channel] = (out[x.channel] || 0) + x.amount * Math.max(0, (Date.parse(b) - Date.parse(a)) / 864e5) / size;
  }
  return out;
}
/**
 * For each channel: { cost, basis }. from and to are days, both included.
 * What a network reported counts before what somebody typed in for the same channel, so nothing counts twice. Practice adverts are never counted.
 */
export function spentIn(from, to) {
  const out = Object.fromEntries(Object.entries(typedIn(from, to)).map(([c, cost]) => [c, { cost, basis: 'typed' }])), ads = {};
  for (const x of all('SELECT c.network,s.spent FROM ad_spend s JOIN ad_campaigns c ON c.id=s.campaign_id WHERE s.day BETWEEN ? AND ?', from, to)) if (isReal(x.network)) { const c = AD[x.network] || 'ads'; ads[c] = (ads[c] || 0) + x.spent / 100; }
  for (const [c, cost] of Object.entries(ads)) out[c] = { cost, basis: 'reported' };
  return out;
}
