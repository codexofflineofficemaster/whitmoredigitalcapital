/**
 * Company accounts. The login that opened the account asks for a step, and other named people agree to it from their own accounts.
 * Our team confirms each approver first. Nothing that moves the company's money runs before enough people have agreed.
 */
import { all, one, run, now, audit } from './db.js';
import { fail, atomic, rehearse } from './ledger.js';
import { asCompany, staff, log, tell, UUID } from './money.js';

const WAIT = 7 * 864e5;
/** Every step a company can ask for: kind -> (company, details, requestId) => runs it. Filled by the parts that own the steps. */
export const STEPS = {
  approver_remove: (company, d) => atomic(() => drop(company, d.person)),
  rule: (company, d) => atomic(() => run('INSERT INTO company_rules VALUES(?,?) ON CONFLICT(company_id) DO UPDATE SET needed=excluded.needed', company, checkRule(company, d.needed))),
};
export const approvers = (company) => all('SELECT a.*,c.name,c.email,c.disabled FROM company_approvers a JOIN customers c ON c.id=a.person_id WHERE a.company_id=? ORDER BY a.created', company);
const active = (company) => approvers(company).filter((a) => a.status === 'active' && !a.disabled);
/** How many people must agree, counting the person who asks. Never fewer than two. */
export const needed = (company) => one('SELECT needed FROM company_rules WHERE company_id=?', company)?.needed || 2;
/** True when the company has enough confirmed people for its own rule. */
export const companyReady = (company) => active(company).length + 1 >= needed(company);
function checkRule(company, n) { const v = Number(n); if (!Number.isInteger(v) || v < 2 || v > active(company).length + 1) fail(`Choose from 2 to ${Math.max(2, active(company).length + 1)} people. Add approvers first if you want more.`); return v; }
function drop(company, person) {
  if (!one("SELECT 1 FROM company_approvers WHERE company_id=? AND person_id=? AND status<>'removed'", company, person)) fail('That person is not an approver.', 404);
  run("UPDATE company_approvers SET status='removed',updated=? WHERE company_id=? AND person_id=?", now(), company, person); log(`company:${company}`, 'system', `removed approver ${person}`);
}

// ---- People
const isCompany = (id) => { const c = one('SELECT * FROM customers WHERE id=?', id); if (c?.kind !== 'company') fail('This is for company accounts.', 404); return c; };
/** Says the same thing whether or not the address has an account, so it cannot be used to find out who is a customer. */
export function invite(company, email) {
  const c = isCompany(company), p = one("SELECT * FROM customers WHERE email=? AND kind='person' AND disabled=0", String(email || '').trim().toLowerCase());
  if (approvers(company).filter((a) => a.status !== 'removed').length >= 10) fail('A company can have up to 10 approvers.');
  if (!p?.verified) return;
  atomic(() => {
    const old = one('SELECT status FROM company_approvers WHERE company_id=? AND person_id=?', company, p.id);
    if (old && old.status !== 'removed') return;
    run("INSERT INTO company_approvers VALUES(?,?,'invited',NULL,?,?) ON CONFLICT(company_id,person_id) DO UPDATE SET status='invited',confirmed_by=NULL,updated=excluded.updated", company, p.id, now(), now());
    log(`company:${company}`, `customer:${company}`, `invited approver ${p.id}`);
    tell(p.id, `${c.company} asks you to approve its payments`, `**${c.company}** wants to add you as an approver. You would agree to payments, investments and loans of the company from your own account. If you do not know this company, decline.`, '/account/company');
  });
}
export const invitations = (person) => all("SELECT a.*,c.company,c.name FROM company_approvers a JOIN customers c ON c.id=a.company_id WHERE a.person_id=? AND a.status<>'removed' ORDER BY a.created", person);
export const respond = (person, company, yes) => atomic(() => {
  const a = one('SELECT * FROM company_approvers WHERE company_id=? AND person_id=?', company, person);
  if (a?.status !== 'invited') fail('This invitation is no longer open.', 409);
  if (yes && !one('SELECT totp FROM customers WHERE id=?', person).totp) fail('Turn on two-step login in Settings first. Approvers need it.');
  run('UPDATE company_approvers SET status=?,updated=? WHERE company_id=? AND person_id=?', yes ? 'accepted' : 'removed', now(), company, person);
  log(`company:${company}`, `customer:${person}`, yes ? 'accepted the invitation' : 'declined the invitation');
});
/** Our team checks that the company really gave this person the power to act, for example with a board resolution. */
export const confirmApprover = (admin, company, person, yes) => atomic(() => {
  const who = staff(admin), a = one('SELECT * FROM company_approvers WHERE company_id=? AND person_id=?', company, person);
  if (!a || (yes ? a.status !== 'accepted' : a.status === 'removed')) fail('This approver is not waiting for you.', 409);
  run('UPDATE company_approvers SET status=?,confirmed_by=?,updated=? WHERE company_id=? AND person_id=?', yes ? 'active' : 'removed', admin, now(), company, person);
  log(`company:${company}`, `admin:${admin}`, `${yes ? 'confirmed' : 'removed'} approver ${person}`); audit(who, yes ? 'Confirmed a company approver' : 'Removed a company approver', `company ${company}, person ${person}`);
  tell(company, yes ? 'An approver was confirmed' : 'An approver was removed', `**${one('SELECT name FROM customers WHERE id=?', person).name}** ${yes ? 'can now approve steps of your company' : 'can no longer approve steps of your company'}.`, '/account/company');
});
export const approverQueue = () => all("SELECT a.*,p.name,p.email,c.company,c.email company_email FROM company_approvers a JOIN customers p ON p.id=a.person_id JOIN customers c ON c.id=a.company_id WHERE a.status IN ('accepted','active') ORDER BY a.status,a.updated");

// ---- Steps that need agreement
export const request = (id) => { const r = one('SELECT * FROM company_requests WHERE id=?', id); return r && { ...r, votes: all('SELECT v.*,c.name FROM company_votes v JOIN customers c ON c.id=v.person_id WHERE v.request_id=? ORDER BY v.created', id) }; };
export const requests = (company, max = 50) => all('SELECT id FROM company_requests WHERE company_id=? ORDER BY created DESC LIMIT ?', company, max).map((r) => request(r.id));
/** What this person can still answer, for every company they act for. */
export const waitingFor = (person) => all("SELECT r.id,c.company FROM company_requests r JOIN customers c ON c.id=r.company_id JOIN company_approvers a ON a.company_id=r.company_id AND a.person_id=? AND a.status='active' WHERE r.status='waiting' AND NOT EXISTS(SELECT 1 FROM company_votes v WHERE v.request_id=r.id AND v.person_id=?) ORDER BY r.created", person, person).map((r) => ({ ...request(r.id), company: r.company }));
const perform = (r) => asCompany(r.company_id, () => STEPS[r.kind](r.company_id, JSON.parse(r.details), r.id));
/** Puts a step in front of the approvers, after trying it out, so that nobody agrees to something that cannot work. */
export function ask(company, kind, details, words, id) {
  isCompany(company);
  if (!Object.hasOwn(STEPS, kind)) fail('Unknown step.', 500);
  if (!UUID.test(String(id))) fail('Please start again.');
  if (!companyReady(company)) fail('Your company needs more confirmed approvers first. Add them on the Company approvals page.');
  const old = request(id);
  if (old) return old.company_id === company ? old : fail('Please start again.', 409);
  rehearse(() => perform({ id, company_id: company, kind, details: JSON.stringify(details) }));
  atomic(() => {
    run('INSERT INTO company_requests(id,company_id,kind,details,words,created,updated) VALUES(?,?,?,?,?,?,?)', id, company, kind, JSON.stringify(details), words, now(), now());
    run('INSERT INTO company_votes VALUES(?,?,1,?)', id, company, now()); log(id, `customer:${company}`, `asked: ${words}`);
    const name = one('SELECT company FROM customers WHERE id=?', company).company;
    for (const a of active(company)) tell(a.person_id, `${name} needs your approval`, `**${words}**\n\nOpen your account to agree or decline. The request closes after 7 days.`, '/account/company');
  });
  return request(id);
}
export function vote(person, id, agree) {
  const r = request(id);
  if (!r || !one("SELECT 1 FROM company_approvers WHERE company_id=? AND person_id=? AND status='active'", r.company_id, person)) fail('Request not found.', 404);
  if (r.status !== 'waiting') fail('This request is already closed.', 409);
  if (r.votes.some((v) => v.person_id === person)) fail('You have already answered this request.', 409);
  // Only people who are still approvers count, so removing someone also removes an agreement they gave earlier.
  const people = new Set([r.company_id, ...active(r.company_id).map((a) => a.person_id)]), last = agree && r.votes.filter((v) => v.agree && people.has(v.person_id)).length + 1 >= needed(r.company_id);
  // The step carries the number of the request, so doing it a second time after a crash changes nothing.
  if (last) perform(r);
  atomic(() => {
    run('INSERT INTO company_votes VALUES(?,?,?,?)', id, person, agree ? 1 : 0, now()); log(id, `customer:${person}`, agree ? 'agreed' : 'declined');
    if (last || !agree) {
      run('UPDATE company_requests SET status=?,updated=? WHERE id=?', last ? 'done' : 'declined', now(), id);
      tell(r.company_id, last ? 'Your request was agreed' : 'Your request was declined', `**${r.words}**\n\n${last ? 'Enough approvers agreed, so it has been carried out.' : 'An approver declined, so nothing was done.'}`, '/account/company');
    }
  });
  return request(id);
}
export const withdrawRequest = (company, id) => atomic(() => {
  const r = request(id);
  if (!r || r.company_id !== company) fail('Request not found.', 404);
  if (r.status !== 'waiting') fail('This request is already closed.', 409);
  run("UPDATE company_requests SET status='withdrawn',updated=? WHERE id=?", now(), id); log(id, `customer:${company}`, 'withdrawn');
});
/** Every hour: a request nobody finished closes after a week. */
export const requestsDue = () => run("UPDATE company_requests SET status='expired',updated=? WHERE status='waiting' AND created<?", now(), new Date(Date.now() - WAIT).toISOString());
/** One line for a page to use: a person's step runs now, a company's step goes to its approvers. Returns the page to open next. */
export function step(customer, kind, details, words, id, done) {
  if (customer.kind !== 'company') { STEPS[kind](customer.id, details, id); return done; }
  ask(customer.id, kind, details, words, id); return '/account/company?asked=1';
}
