/** The start page, the help on each page, the ready-made email plans and the shorter forms. Everything here is invented. */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './sales-helper.js';
const t = await start('simple'), { HELP, helpKey } = await import('../src/admin-help.js'), R = await import('../src/ready-texts.js'), A = await import('../src/approvals.js'), Q = await import('../src/sequences.js'), M = await import('../src/sales-mail.js'), C = await import('../src/content.js'), { ROLES } = await import('../src/staff-roles.js'), { checkSelling } = await import('../src/claims.js');
after(t.stop);
const boss = t.staff('Boss', [], 'super'), roles = Object.fromEntries(Object.entries(ROLES).filter(([, r]) => r.perms).map(([k, r]) => [k, t.staff(`one-${k}`, r.perms, k)]));
const main = (html) => html.slice(html.indexOf('<main')), links = (html) => [...new Set([...main(html).matchAll(/href="(\/admin[^"]*)"/g)].map((m) => m[1].replaceAll('&amp;', '&')))];

test('the start page shows each person only what they may open, and every link works', async () => {
  for (const p of [boss, roles.sales, roles.sales_manager, roles.marketing, roles.compliance]) {
    const r = await p.go('/admin/start'); assert.equal(r.status, 200, p.role);
    for (const u of links(r.text)) { const x = await p.go(u); assert.equal(x.status, 200, `${p.role} ${u}`); }
  }
  for (const p of [roles.finance, roles.support]) assert.equal((await p.go('/admin/start')).status, 403);
  const text = (await roles.sales.go('/admin/start')).text; assert.doesNotMatch(main(text), /Run an advert|Connect Apollo|Before the first sales email/); assert.match(main(text), /Send follow-up emails/); assert.match(main(text), /Find new customers/);
});
test('the list of what is missing follows the records', async () => {
  const before = (await boss.go('/admin/start')).text; assert.match(before, /Enter the postal address<\/a>/); assert.match(before, /Practice only, until a network is connected/);
  t.setSetting('postal_address', '1 Sample Street'); assert.doesNotMatch((await boss.go('/admin/start')).text, /Enter the postal address<\/a>/);
});
test('what waits is counted, and only for the person it belongs to', async () => {
  const { addPerson, addTask } = await import('../src/crm.js'), p = addPerson({ name: 'Paula', email: 'p@firm.example', source: 'Fair', line: 'company', audience: 'company', owner: roles.sales.id, inbound: true });
  addTask(p.id, 'Write to them', t.now(), { deal: p.deal, owner: roles.sales.id });
  assert.match((await roles.sales.go('/admin/start')).text, /<b>1<\/b><small>follow-ups due/); assert.doesNotMatch((await roles.sales_manager.go('/admin/start')).text, /follow-ups due/);
});
test('every help text belongs to a page that opens, and shows on it', async () => {
  for (const k of Object.keys(HELP)) { const url = k.endsWith('/') ? `${k}1` : k, r = await boss.go(url); assert.equal(r.status, 200, k); assert.ok(r.text.includes(`data-help="${k}"`), k); assert.match(r.text, /class="how"/); }
  assert.equal(helpKey('/admin/settings'), ''); assert.equal(helpKey('/admin/crm/people/7'), '/admin/crm/people/'); assert.doesNotMatch((await boss.go('/admin/settings')).text, /class="how"/);
});
test('ready-made emails pass the checks on claims for every product', () => {
  for (const [k, p] of Object.entries(R.PLANS)) for (const line of Object.keys(A.PRODUCTS)) for (const m of p.mails) { const text = R.words(m, line); assert.equal(M.letterProblem(text), '', `${k} ${line}`); assert.doesNotMatch(text, /\{about\}|undefined/); assert.match(text, /could lose/); assert.deepEqual(checkSelling(text), [], `${k} ${line}`); }
});
test('a ready-made plan is added, approved by a second person, and becomes a campaign', async () => {
  const mia = roles.sales_manager, url = '/admin/inbox/campaigns/ready'; assert.equal((await roles.sales.go(url)).status, 403); assert.equal((await mia.go(url, { plan: 'constructor', line: 'company' })).status, 400);
  assert.equal((await mia.go(url, { plan: 'question', line: 'company' })).status, 303); await mia.go(url, { plan: 'question', line: 'company' }); const all = t.all('SELECT * FROM copy_blocks'); assert.equal(all.length, 3, 'pressing twice adds nothing twice');
  assert.match((await mia.go(`${url}?line=company`)).text, /Waits for a second person/); assert.equal(R.planForm('question', 'company'), null, 'nothing is used before it is approved');
  assert.throws(() => A.reviewCopy(all[0].id, true, mia), /Someone else/); for (const c of all) A.reviewCopy(c.id, true, boss);
  assert.match((await mia.go(`${url}?line=company`)).text, /plan=question&(amp;)?line=company">Use this plan/); const page = (await mia.go('/admin/inbox/campaigns/new?plan=question&line=company')).text; assert.match(page, /value="Someone asked us a question, company accounts"/);
  const body = { task_days: 3, rest_days: 90, day_max: 25, max_bounce: 3, max_complaint: 0.08, max_optout: 5, only0: 'always', only1: 'always', only2: 'always', ...R.planForm('question', 'company') }, r = await mia.go('/admin/inbox/campaigns/new', body); assert.equal(r.status, 303);
  const c = Q.getCampaign(r.to.match(/\d+/)[0]); assert.equal(c.state, 'draft', 'it does not start by itself'); assert.deepEqual(Q.steps(c.id).map((s) => s.wait), [0, 3, 5]);
  assert.match((await mia.go(`/admin/inbox/campaigns/${c.id}`)).text, /aria-current="step">2\. Add people/);
});
test('making something asks only for what that kind needs, and keeps the answers after a mistake', async () => {
  const w = roles.marketing, form = async (k) => main((await w.go(`/admin/content/new?kind=${k}`)).text);
  assert.equal((main((await w.go('/admin/content/new')).text).match(/class="do"/g) || []).length, Object.keys(C.KINDS).length); assert.equal((await roles.compliance.go('/admin/content/new')).status, 403);
  assert.doesNotMatch(await form('newsletter'), /name="countries"|name="network"/); assert.match(await form('page'), /<select name="countries">/); assert.match(await form('post'), /name="network"/); assert.doesNotMatch(await form('guide'), /select name="product"/);
  const base = { title: 'Mine', product: 'company', audience: 'company', language: 'en' }, bad = await w.go('/admin/content', { ...base, kind: 'page', countries: '' }); assert.equal(bad.status, 400); assert.match(bad.text, /one country/); assert.match(bad.text, /value="Mine"/);
  for (const b of [{ ...base, kind: 'page', countries: 'DE' }, { ...base, kind: 'post', network: 'linkedin', countries: ['DE', 'FR'] }, { title: 'G', kind: 'guide', product: 'education', language: 'en', audience: 'private' }, { ...base, kind: 'newsletter' }, { ...base, kind: 'webinar' }, { ...base, kind: 'video' }]) { const r = await w.go('/admin/content', b); assert.equal(r.status, 303, b.kind); assert.equal((await w.go(r.to)).status, 200); }
});
