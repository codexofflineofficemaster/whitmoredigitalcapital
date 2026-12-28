/**
 * Suppliers of company and contact data. Each one is a file with the same shape, so one can be replaced without touching the rest:
 *
 *   key, name, kind        'supplier' or 'register'
 *   practice               true when it never goes online and every answer is invented
 *   can                    which jobs it does: companies, people, fill, check
 *   cost(job, want)        the most credits one request can use. It is set aside before asking
 *   search({ kind, country, title, company, words, page }, { signal })       -> { rows, credits }
 *   fill({ ref, name, company, website, country, want, pending }, { signal }) -> { fields, credits, pending }     want: ['email']
 *                          pending: the number of a paid request that is still running at the service. The next fill() gets it back and only asks for the answer
 *   check({ email }, { signal })                            -> { state, credits }      state: works, bad or unsure
 *
 * A real service also has setting (where its key is kept, encrypted), keyAt and keyHow, plan and care (shown to the team), terms (filled in when it is connected) and mostly test(), a free request that shows whether the key works.
 * hidden: a search hides part of the name, so the full details are always fetched before someone is saved. one: finding people needs a company. onlyFound: gives an address only for people from its own search.
 *
 * A row holds ref (the supplier's own number), name, company, job, country, website, type, number and profile, as far as they are known.
 * `signal` stops a request that takes too long. An error with refused=true means that nothing was used or charged. Terms, limits, the stop button and saving are in src/lead-sources.js, so a connector only asks and translates.
 */
import people from './sample-people.js';
import register from './sample-register.js';
import apollo from './apollo.js';
import seamless from './seamless.js';
import hunter from './hunter.js';
import lusha from './lusha.js';
import rocketreach from './rocketreach.js';
import pdl from './peopledatalabs.js';

const LIST = new Map([people, register, apollo, seamless, hunter, lusha, rocketreach, pdl].map((c) => [c.key, c]));
export const connectors = () => [...LIST.values()];
export const connector = (key) => LIST.get(key);
/** Adds or replaces a supplier. */
export const addConnector = (c) => LIST.set(c.key, c);
/** The services that someone connects with a key. */
export const services = () => connectors().filter((c) => c.setting);
/** Well-known services that are not connected, and why. */
export const NOT_HERE = [
  ['ZoomInfo', 'It sells API access, but signs in with two codes instead of one key, and we have not read its rules for this business yet. It can be added if you choose it.'],
  ['Cognism', 'API access comes only with its Standard and Pro packages, under a yearly contract from its sales team. It can be added once you have one.'],
  ['Snov.io', 'Its rules for email campaigns forbid loan offers, and its code of conduct forbids advertising high-risk investments.'],
  ['Clay', 'It has no way for another website to search for leads.'],
];
