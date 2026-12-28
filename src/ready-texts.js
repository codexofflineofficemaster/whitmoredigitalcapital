/** Ready-made email plans for campaigns. Each email is only a suggestion: it is saved under Approved words, and a second person has to approve it before anyone receives it.
 * No rate, no licence, no promise and no deadline, because src/claims.js refuses those. Say only what is true for whoever is added to such a campaign. */
import { PRODUCTS, saveCopy, print } from './approvals.js';
import { all } from './db.js';

const RISK = { investments: 'Crypto prices can fall, and you could lose some or all of your money.', loans: 'If crypto prices fall, you could lose the crypto that secures a loan.', company: 'Crypto prices can fall, and your company could lose some or all of its money.', partners: 'Crypto prices can fall, and your clients could lose some or all of their money.', education: 'Crypto prices can fall, and anyone who buys crypto could lose some or all of their money.' };
const ABOUT = { investments: 'our investment plans', loans: 'loans secured by crypto', company: 'company accounts', partners: 'working with us as a partner', education: 'how crypto works' };
const mail = (name, wait, subject, ...lines) => ({ name, wait, subject, lines });
export const PLANS = {
  question: { name: 'Someone asked us a question', when: 'For people who wrote to you and have not decided anything yet.', mails: [
    mail('Thank you', 0, 'Your question about {about}', 'Hello {{name}},', 'Thank you for your interest in {about}. If anything is still open, simply answer this email. A person on our team reads it.', 'You decide in your own time. We never ask for a password, a recovery phrase or a payment by email.'),
    mail('What people ask', 3, 'What people often ask about {about}', 'Hello {{name}},', 'Before people decide, they often ask three things: what it costs, what can go wrong, and how to stop again. You can ask us the same, and we will answer each one plainly.', 'Which of the three matters most to you?'),
    mail('Last email', 5, 'Shall we leave it here?', 'Hello {{name}},', 'We have not heard from you, and that is fine. This is the last email about {about} for now.', 'If you would like to go on later, answer this email and we will pick it up from there.')] },
  meeting: { name: 'After a meeting', when: 'For people you met or spoke with, to keep things moving.', mails: [
    mail('Thank you', 0, 'Thank you for your time', 'Hello {{name}},', 'Thank you for talking with us about {about}. If you thought of another question since then, answer this email and we will help.'),
    mail('Next step', 4, 'Would another conversation help?', 'Hello {{name}},', 'Would it help to go through {about} once more, perhaps with a colleague of yours? Tell us two times that suit you, and we will send an invitation.')] },
  event: { name: 'After a webinar or an event', when: 'For people who came to a talk or met you at an event, and agreed to hear from you.', mails: [
    mail('Thank you', 0, 'Thank you for joining us', 'Hello {{name}},', 'Thank you for joining us. If something about {about} was not clear, answer this email and we will explain it.'),
    mail('One question', 4, 'What would you like to know next?', 'Hello {{name}},', 'What would you like to know next about {about}? One line is enough, and we will send you what we have on it.')] },
  quiet: { name: 'They went quiet', when: 'For people who were interested some time ago, and then stopped answering.', mails: [
    mail('Hello again', 0, 'Are you still interested in {about}?', 'Hello {{name}},', 'Some time ago you were interested in {about}. Is that still so? If it is, tell us what changed, and we will start from there.', 'If not, one word is enough, and we will not write about it again.')] },
};
export const words = (m, product) => { const f = (s) => s.replaceAll('{about}', ABOUT[product]); return `Subject: ${f(m.subject)}\n\n${[...m.lines.map(f), RISK[product]].join('\n\n')}`; };
/** Each email of a plan for one product, with the newest saved text of exactly these words, or of a later version of it. */
export function planState(key, product) {
  const list = PLANS[key].mails.map((m) => {
    const text = words(m, product), first = all('SELECT number FROM copy_blocks WHERE print=? AND product=? ORDER BY id DESC LIMIT 1', print(text), product)[0], copies = first ? all('SELECT * FROM copy_blocks WHERE number=? ORDER BY version DESC', first.number) : [];
    return { ...m, text, copy: copies.find((c) => c.state === 'approved') || copies.find((c) => c.state === 'review') };
  });
  return { list, state: list.every((m) => m.copy?.state === 'approved') ? 'ready' : list.every((m) => m.copy) ? 'review' : 'new' };
}
/** Saves the emails of a plan that are not there yet. They wait for a second person. */
export function addPlan(key, product, admin) {
  if (!Object.hasOwn(PLANS, key) || !Object.hasOwn(PRODUCTS, product)) throw Object.assign(new Error('Choose a plan and a product.'), { status: 400 });
  for (const m of planState(key, product).list) if (!m.copy) { const r = saveCopy({ name: `${PLANS[key].name}: ${m.name}`, product, language: 'en', text: m.text }, admin); if (r.claims) throw Object.assign(new Error(r.claims[0]), { status: 400 }); }
}
/** What the form of a new campaign starts with. */
export function planForm(key, product) {
  if (!Object.hasOwn(PLANS, key) || !Object.hasOwn(PRODUCTS, product)) return null;
  const { list, state } = planState(key, product); if (state !== 'ready') return null;
  return { name: `${PLANS[key].name}, ${PRODUCTS[product].name.toLowerCase()}`, line: product, audience: { company: 'company', partners: 'adviser' }[product] || 'private', ...Object.fromEntries(list.flatMap((m, i) => [[`copy${i}`, m.copy.number], [`wait${i}`, m.wait]])) };
}
