/**
 * The AI roles of the sales department. They are jobs inside this program, each with its own switch, provider and monthly limit.
 * Every role starts switched off with a limit of zero. The strictest mode under Stop sending still counts on top.
 */
import { all, one, run, now, lock, setting, audit } from './db.js';
import { PROVIDERS } from './defaults.js';
import { askJson } from './ai.js';
import { during, price, searchPrice } from './ai-usage.js';

const wrong = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
/** prompt: the role suggests next steps with words that the team can change, and a new version has to pass the fixed conversations first. link: where a role without AI does its work. */
export const ROLES = {
  manager: { name: 'Sales manager', ai: true, prompt: true, job: 'sales', does: 'Suggests the next step for deals that stand still. Planning the day and sharing out work follow plain rules and need no AI.', person: 'Starting a campaign, changing limits or budgets' },
  qualifier: { name: 'Qualifier', ai: true, prompt: true, job: 'sales', does: 'Sorts messages that the rules are not sure about, and suggests a stage or a question to ask.', person: 'Confirming eligibility, or refusing someone' },
  writer: { name: 'Writer', ai: true, prompt: true, job: 'sales', does: 'Suggests a campaign with approved emails that fits a deal, and drafts pages, posts and adverts from checked sources.', person: 'Sending or publishing' },
  helper: { name: 'Meeting helper', ai: true, job: 'sales', does: 'Turns rough notes into a summary. The one-page brief needs no AI.', person: 'Holding the meeting, and checking the notes' },
  analyst: { name: 'Advert and content analyst', ai: true, job: 'marketing', does: 'Suggests changes to adverts and their limits.', person: 'Any change to a live advert or budget' },
  conversation: { name: 'Conversation assistant', does: 'Sends reviewed answers when the mode is AI-run. It chooses them by phrases, so it costs nothing. The assistant of the website is set under AI.', person: 'Advice, complaints, legal and tax questions, money already sent, distress', link: '/admin/inbox/answers' },
  researcher: { name: 'Researcher', ai: true, job: 'sales', does: 'Searches the web for companies, when a person asks for it or a saved search is due. It is never asked about people.', person: 'A new data source, and who is written to' },
  scheduler: { name: 'Scheduler', does: 'Offers free times, books, moves and reminds, by plain rules.', person: 'Exceptions to working hours', link: '/admin/meetings' },
  checker: { name: 'Checker', does: 'Runs every rule on every message, and cannot be switched off.', person: 'Nobody can overrule it in the moment. The rule or the text has to change first.', link: '/admin/outreach' },
};
const must = (role) => ROLES[role]?.ai ? ROLES[role] : wrong('That role does not use AI.', 404);
export function roleOf(role) {
  const r = must(role), row = one('SELECT * FROM ai_roles WHERE role=?', role), provider = PROVIDERS[row?.provider] ? row.provider : setting(`job_${r.job}_provider`);
  return { role, ...r, live: row?.live === 1, budget: row?.budget ?? 0, warned: row?.warned || '', provider, own: row?.provider || '', model: setting(`${provider}_model`) };
}
const month = () => now().slice(0, 7);
/** US cents this month. */
export const spent = (role) => one('SELECT coalesce(sum(cost),0) n FROM ai_usage WHERE role=? AND substr(created,1,7)=?', role, month()).n;
/** Why this role may not ask a provider now, or ''. */
export function roleWaits(role, { test = false } = {}) {
  const r = roleOf(role);
  if (!test && !r.live) return `The AI role "${r.name}" is switched off.`;
  if (setting(`${r.provider}_on`) !== '1' || !setting(`${r.provider}_key`)) return `${PROVIDERS[r.provider]} is not connected.`;
  if (!price(r.provider)) return `Nobody entered what ${PROVIDERS[r.provider]} costs, so the limit cannot be counted.`;
  if (!(r.budget > 0)) return `The AI role "${r.name}" has no monthly limit yet, so it may not spend anything.`;
  if (spent(role) >= r.budget) return `The AI role "${r.name}" has used its limit for this month.`;
  if (!test && r.prompt) { const p = livePrompt(role); if (!p || p.tested !== `${r.provider} ${r.model}`) return `The instructions of "${r.name}" have not passed the test conversations with this model yet.`; }
  return '';
}
export { searchPrice as webPrice };
export const livePrompt = (role) => one("SELECT * FROM ai_prompts WHERE role=? AND state='live'", role);
/** Asks the provider of this role and keeps a record. key: a name for this one question, so that a repeat does not ask twice by mistake. */
export async function askAs(role, { key, mode = 'assisted', refs = [], person = null, deal = null, prompt = null, test = false, ask = askJson } = {}, system, messages, needs = []) {
  const no = roleWaits(role, { test }); if (no) wrong(no, 409); const r = roleOf(role);
  const id = Number(run("INSERT INTO ai_runs(key,role,mode,prompt,provider,model,refs,result,person_id,deal_id,created) VALUES(?,?,?,?,?,?,?,'asking',?,?,?)", key, role, test ? 'test' : mode, prompt, r.provider, r.model, JSON.stringify(refs), person, deal, now()).lastInsertRowid);
  try {
    const out = await during({ role, run: id }, () => ask(r.provider, system, messages, needs));
    run("UPDATE ai_runs SET output=?,result='done' WHERE id=?", lock(JSON.stringify(out).slice(0, 20000)), id); return { run: id, out };
  } catch (e) { run("UPDATE ai_runs SET result='failed',why=? WHERE id=?", String(e.message).slice(0, 300), id); throw e; } finally { warn(r); }
}
function warn(r) {
  if (r.warned === month() || spent(r.role) < r.budget * 0.8) return;
  run('UPDATE ai_roles SET warned=? WHERE role=?', month(), r.role); audit(null, 'An AI role has used 80% of its limit', r.name);
}
let n = 0;
/** For the parts that ask with askJson(provider, system, messages, needs): the same call, inside the switch and the limit of a role. waits() says why it would refuse. */
export const askFor = (role) => Object.assign(async (_provider, system, messages, needs) => (await askAs(role, { key: `${role} ${now()} ${process.pid}.${++n}` }, system, messages, needs)).out, { waits: () => roleWaits(role) });

export function saveRole(role, { live, provider = '', dollars }, admin) {
  const r = must(role), cents = Math.round(Number(dollars) * 100); if (admin.role !== 'super') wrong('Only a super admin can change an AI role.', 403);
  if (String(dollars ?? '').trim() === '' || !(cents >= 0 && cents <= 1e7)) wrong('Give a monthly limit in US dollars, from 0 to 100000.'); if (provider && !Object.hasOwn(PROVIDERS, provider)) wrong('Choose a provider.');
  run('INSERT INTO ai_roles(role,live,provider,budget,updated) VALUES(?,?,?,?,?) ON CONFLICT(role) DO UPDATE SET live=excluded.live,provider=excluded.provider,budget=excluded.budget,updated=excluded.updated', role, live === '1' ? 1 : 0, provider, cents, now());
  audit(admin, 'Changed an AI role', `${r.name}: ${live === '1' ? 'on' : 'off'}, $${(cents / 100).toFixed(2)} a month`);
}
export const runs = (limit = 50) => all('SELECT r.*,(SELECT sum(cost) FROM ai_usage u WHERE u.run_id=r.id) cost FROM ai_runs r ORDER BY r.id DESC LIMIT ?', limit);
