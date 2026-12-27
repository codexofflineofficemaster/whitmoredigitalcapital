/**
 * Whether the website describes the service as open. A super admin decides this under Platform availability.
 * It changes words only: deposits, investments and loans each have their own switch and need a country where they are open, and the words follow those too.
 * Functions, not constants, because db.js and this file use each other.
 */
import { setting } from './db.js';
import { STATUS } from './defaults.js';
import { openAnywhere } from './markets.js';

function services() {
  return [
    ['deposits', setting('money_on') === '1' && !!setting('nowpayments_key') && openAnywhere('deposits')],
    ['investments', setting('invest_on') === '1' && openAnywhere('investments')],
    ['loans', setting('loans_on') === '1' && openAnywhere('loans')],
  ];
}
const list = (names) => names.join(', ').replace(/, ([^,]*)$/, ' and $1');

/** Never open in words while every service is switched off. */
export function siteOpen() { return setting('site_open') === '1' && services().some(([, on]) => on); }

/** One or two sentences on what can be used now. */
export function openStatus() {
  if (!siteOpen()) return STATUS;
  const on = services().filter(([, x]) => x).map(([n]) => n), off = services().filter(([, x]) => !x).map(([n]) => n);
  const rest = list(off);
  return `Whitmore Digital Capital is open for ${list(on)}.${rest ? ` ${rest[0].toUpperCase()}${rest.slice(1)} are not open yet.` : ''}`;
}

/** Page text may hold [[words before opening||words after opening]], and {{status}} for the sentence above. */
export function say(text, open = siteOpen()) {
  return String(text).replace(/\[\[((?:(?!\]\]|\|\|)[\s\S])*)\|\|((?:(?!\]\])[\s\S])*)\]\]/g, (_m, before, after) => (open ? after : before)).replaceAll('{{status}}', () => openStatus());
}
