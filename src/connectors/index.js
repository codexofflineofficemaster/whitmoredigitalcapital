/**
 * Suppliers of company and contact data. Each one is a file with the same shape, so one can be replaced without touching the rest:
 *
 *   key, name, kind        'supplier' or 'register'
 *   practice               true when it never goes online and every answer is invented
 *   can                    which jobs it does: companies, people, fill, check
 *   cost(job, want)        the most credits one request can use. It is set aside before asking
 *   search({ kind, country, words }, { signal })            -> { rows, credits }
 *   fill({ ref, name, company, country, want }, { signal }) -> { fields, credits }     want: ['email', 'phone']
 *   check({ email }, { signal })                            -> { state, credits }      state: works, bad or unsure
 *
 * A row holds ref (the supplier's own number), name, company, job, country, website, type, number and profile, as far as they are known.
 * `signal` stops a request that takes too long. An error with refused=true means that nothing was used or charged. Terms, limits, the stop button and saving are in src/lead-sources.js, so a connector only asks and translates.
 */
import people from './sample-people.js';
import register from './sample-register.js';

const LIST = new Map([people, register].map((c) => [c.key, c]));
export const connectors = () => [...LIST.values()];
export const connector = (key) => LIST.get(key);
/** Adds or replaces a supplier. */
export const addConnector = (c) => LIST.set(c.key, c);
