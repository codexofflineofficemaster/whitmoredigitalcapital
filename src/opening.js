/**
 * What the website says about what can be used now. The words follow the services: when Go live opens one, it is named here by itself.
 * A text says what is true today. It never says that something is planned, comes later or is not ready, and what is missing is left out until it is there.
 * A super admin decides under Go live whether the website speaks of open services. That changes words only: each service has its own switch and needs a country where it is open.
 * Functions, not constants, because db.js and this file use each other.
 */
import { setting } from './db.js';
import { STATUS } from './defaults.js';
import { openAnywhere, serviceOpen } from './markets.js';
import { items, pageLive, shown } from './proof.js';

/** Key, name while it is open, name while it is closed, and whether it is switched on. */
function services() {
  return [
    ['deposits', 'deposits', 'deposits', setting('money_on') === '1' && !!setting('nowpayments_key') && openAnywhere('deposits')],
    ['investments', 'investments', 'investments', setting('invest_on') === '1' && openAnywhere('investments')],
    ['loans', 'loans', 'loan applications', setting('loans_on') === '1' && openAnywhere('loans')],
  ];
}
const list = (names, word) => names.join(', ').replace(/, ([^,]*)$/, ` ${word} $1`);

/** Never open in words while every service is switched off. */
export function siteOpen() { return setting('site_open') === '1' && services().some(([, , , on]) => on); }

/** One or two sentences on what can be used now. */
export function openStatus() {
  if (!siteOpen()) return STATUS;
  const on = services().filter((s) => s[3]).map((s) => s[1]), off = services().filter((s) => !s[3]).map((s) => s[2]);
  return `Whitmore Digital Capital is open for ${list(on, 'and')}.${off.length ? ` It takes no ${list(off, 'or')} today.` : ''}`;
}
/** The names of the services that someone in this country can use now. */
export const servicesIn = (country) => (siteOpen() ? list(services().filter(([key, , , on]) => on && serviceOpen(key, country).allowed).map((s) => s[1]), 'and') : '');

/** Sentences about the company that follow what the team has published under Compliance and proof pages. */
const PUBLISHED = {
  status: openStatus,
  licences: () => (licenceShown() ? 'The licences and registrations of the company are on the [company and permissions](/compliance) page, with links to the public registers.' : 'Whitmore has not published a licence for any country.'),
  custodian: () => (hasFirm('Custodian') ? 'Our custodian is named on the [company and permissions](/compliance) page, with what it does and what it does not cover.' : 'Whitmore has not named an outside custodian. Take that into account before you transfer crypto.'),
  officer: () => (pageLive('/compliance') && items('company')[0]?.data.officer ? 'The compliance officer responsible for the programme is named on the [company and permissions](/compliance) page.' : ''),
};
export const licenceShown = () => pageLive('/compliance') && shown('licence').length > 0;
export const hasFirm = (...roles) => pageLive('/compliance') && shown('partner').some((x) => roles.includes(x.data.role));

/** Page text may hold {{status}}, {{licences}}, {{custodian}} and {{officer}} for the sentences above, and [[words while closed||words while open]]. */
export function say(text, open = siteOpen()) {
  return String(text).replace(/\[\[((?:(?!\]\]|\|\|)[\s\S])*)\|\|((?:(?!\]\])[\s\S])*)\]\]/g, (_m, before, after) => (open ? after : before)).replace(/\{\{(status|licences|custodian|officer)\}\}/g, (_m, k) => PUBLISHED[k]());
}

/** Words that make a page read as unfinished. Used by the tests, and to find such words in texts that the team changed. */
export const UNFINISHED = /coming soon|under construction|watch this space|stay tuned|\bnot (?:\w+ ){0,2}yet\b(?! appointed)|\bbefore (?:we )?open(?:ing)?\b|\bwhen (?:we|it|whitmore|the service|the plan|plans|loans) opens?\b|\bonce (?:we|it|plans|loans) (?:are|is) open\b|\b(?:we|whitmore) (?:do not )?plans? to\b|\bplanned (?:coins?|network|use|terms|levels|minimum)\b|\bbeing studied\b|\bis (?:building|preparing)\b|\bstill (?:missing|to come)\b|\bopening stages\b|\bwill (?:be (?:published|named|announced|listed|available|stated)|open|publish|work)\b/i;
