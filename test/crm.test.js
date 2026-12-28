/** Companies, people, deals, ownership, calendar, duplicates and the move from the old enquiries. All people are invented. */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './sales-helper.js';
const t = await start('crm'), { one, all, run, setting, now } = t;
await (await import('./licence-helper.js')).openEverywhere();
const C = await import('../src/crm.js'), S = await import('../src/sales.js'), K = await import('../src/calls.js'), W = await import('../src/crm-web.js');
const boss = t.staff('Bea', [], 'super'), mia = t.staff('Mia', ['sales', 'sales_manage']), sam = t.staff('Sam', ['sales']), eve = t.staff('Eve', ['sales']);
after(t.stop);
const ago = (d) => new Date(Date.now() - d * 864e5).toISOString(), ahead = (h) => { const d = new Date(Date.now() + h * 36e5); d.setUTCMinutes(0, 0, 0); return d.toISOString(); };
const lead = (o) => S.leadFrom({ src: { channel: 'website', campaign: '' }, ...o, event: 'Wrote to us' }).id;

test('the old enquiries are copied, compared line by line and switched, without losing or doubling anything', async () => {
  const cust = t.customer({ email: 'ben@example.test', name: 'Ben Berg', country: 'FR' });
  const a = lead({ email: 'anna@example.test', name: 'Anna Apfel', phone: '+49 151 1111111', interest: 'a loan' }), b = lead({ email: 'ben@example.test', name: 'Ben Berg' }), c = lead({ email: 'cy@example.test', name: 'Cy Closed' });
  run("UPDATE sales_leads SET customer_id=?,stage='account' WHERE email='ben@example.test'", cust); run("UPDATE sales_leads SET stage='closed' WHERE email='cy@example.test'"); run("UPDATE sales_leads SET owner=? WHERE email='anna@example.test'", sam.id);
  const id = one("SELECT id FROM sales_leads WHERE email='anna@example.test'").id; run("INSERT INTO contacts(email,source,created,unsubscribed) VALUES('cy@example.test','news',?,1)", now()); S.addTask(id, 'Call Anna', ago(1), sam.id); assert.ok(a !== b && b !== c);
  assert.equal((await sam.go('/admin/crm/move')).status, 403); const page = await mia.go('/admin/crm/move', { do: 'copy' }); assert.equal(page.status, 200); assert.ok(!page.text.includes('Differs')); assert.equal(C.switched(), false);
  const n = () => ['crm_people', 'crm_deals', 'crm_events', 'crm_tasks', 'crm_refs'].map((x) => one(`SELECT count(*) n FROM ${x}`).n), first = n(); await mia.go('/admin/crm/move', { do: 'copy' }); assert.deepEqual(n(), first, 'a second copy adds nothing'); assert.equal(first[0], 3);
  assert.equal((await mia.go('/admin/crm/move', { do: 'switch' })).to, '/admin/crm/deals?ok=1'); assert.ok(C.switched());
  const anna = one("SELECT * FROM crm_people WHERE name='Anna Apfel'"), d = C.openDeal(anna.id); assert.equal(d.line, 'loans'); assert.equal(d.owner_id, sam.id); assert.ok(C.getPerson(one("SELECT id FROM crm_people WHERE name='Cy Closed'").id).opted_out); assert.equal(one("SELECT country FROM crm_people WHERE name='Ben Berg'").country, 'FR');
  assert.equal((await sam.go(`/admin/sales/${id}`)).to, `/admin/crm/people/${anna.id}`); assert.equal((await sam.go('/admin/sales')).to, '/admin/crm/deals');
  lead({ email: 'new@example.test', name: 'Nia New' }); C.syncLeads(); assert.ok(one("SELECT 1 FROM crm_people WHERE name='Nia New'"), 'later enquiries arrive too');
});
test('one daily page shows follow-ups with a button, and the overview shows them too', async () => {
  const p = one("SELECT * FROM crm_people WHERE name='Anna Apfel'"); C.addTask(p.id, 'Send Anna the fees', ago(1), { owner: sam.id }); for (const u of ['/admin/today', '/admin']) assert.match((await sam.go(u)).text, /Send Anna the fees/, u);
  const id = one("SELECT id FROM crm_tasks WHERE title='Send Anna the fees'").id; assert.equal((await sam.go(`/admin/crm/tasks/${id}`, { back: '/admin/today' })).to, '/admin/today'); assert.ok(!(await sam.go('/admin/today')).text.includes('Send Anna the fees')); assert.equal(C.joinLists(), true);
});
test('the same contact is found again; the same address with another name waits for a person', async () => {
  const sheet = 'name,email,phone,company,country\nOla Orr,ola@example.test,,Orr Ltd,Germany\nOLA ORR,ola@example.test,,,\nBad Row,,,,\nZed Zoo,zed@example.test,,,Atlantis\n', v = { source: 'Sample list', line: 'company', audience: 'company', sheet };
  assert.equal((await sam.go('/admin/crm/import', v)).status, 403); assert.match((await mia.go('/admin/crm/import', v)).text, /1 added, 1 found again, 2 skipped/); assert.match((await mia.go('/admin/crm/import', v)).text, /0 added, 2 found again/);
  assert.equal(C.duplicates().length, 0); const x = C.addPerson({ name: 'Olaf Orr', email: 'ola@example.test', source: 'Fair', line: 'company' }); const pair = C.duplicates(); assert.equal(pair.length, 1); assert.equal(pair[0].why, 'Same email address'); assert.ok(x.fresh);
  assert.equal((await mia.go('/admin/crm/duplicates')).status, 200); assert.equal((await mia.go('/admin/crm/duplicates', { a: pair[0].a, b: pair[0].b, do: 'merge' })).status, 303); assert.equal(C.duplicates().length, 0);
  assert.equal(C.getPerson(pair[0].b).id, pair[0].a, 'the old number still leads there'); assert.equal((await mia.go(`/admin/crm/people/${pair[0].b}`)).to, `/admin/crm/people/${pair[0].a}`); assert.equal(C.dealsOf(pair[0].a).length, 1); assert.equal(C.getDeal(x.deal).person_id, pair[0].a);
});
test('two people who take a deal at the same moment: one gets it, and the other is told', async () => {
  const p = C.addPerson({ name: 'Rae Race', email: 'rae@example.test', country: 'DE', source: 'Fair', inbound: true }), d = C.getDeal(p.deal), body = { do: 'take', rev: d.owner_rev };
  const r = await Promise.all([sam.go(`/admin/crm/deals/${d.id}`, body), eve.go(`/admin/crm/deals/${d.id}`, body)]); assert.equal(r.filter((x) => x.status === 303).length, 1); assert.equal(C.getDeal(d.id).owner_rev, d.owner_rev + 1);
  const [mine, other] = C.getDeal(d.id).owner_id === sam.id ? [sam, eve] : [eve, sam]; assert.equal((await other.go(`/admin/crm/people/${p.id}`)).status, 404); assert.equal((await other.go(`/admin/crm/deals/${d.id}`, { do: 'move', stage: 'talking' })).status, 404); assert.ok(!(await other.go('/admin/crm/deals?view=list')).text.includes('Rae Race')); assert.ok((await mine.go('/admin/crm/deals')).text.includes('Rae Race'));
  assert.throws(() => C.transfer(d.id, { kind: 'person', id: other.id }, d.owner_rev + 1, other), /sales manager/); assert.equal((await mia.go('/admin/crm/deals/bulk', { owner: '', deal: [`${d.id}:${d.owner_rev + 1}`] })).status, 303); assert.equal(C.getDeal(d.id).owner_kind, null);
  assert.equal((await other.go('/admin/crm/new', { name: 'Rae Race', email: 'rae@example.test', line: 'education', audience: 'private', source: 'x' })).status, 303);
});
test('stages move only when their condition is met, from the board as well', async () => {
  const p = C.addPerson({ name: 'Stu Stage', email: 'stu@example.test', source: 'Fair', line: 'loans', owner: sam.id, inbound: true }), url = `/admin/crm/deals/${p.deal}`, drop = async (stage, why = '') => { const r = await sam.go(url, { do: 'move', stage, why }, { 'x-ajax': '1' }); return [r.status, JSON.parse(r.text).error]; };
  assert.match((await drop('talking'))[1], /country/); run("UPDATE crm_people SET country='NP' WHERE id=?", p.id); assert.equal((await drop('talking'))[0], 200); assert.match((await drop('qualified'))[1], /banned/); run("UPDATE crm_people SET country='DE' WHERE id=?", p.id); assert.equal((await drop('qualified'))[0], 200);
  assert.equal((await drop('account'))[0], 409); assert.equal((await drop('customer'))[0], 409); assert.equal((await drop('closed'))[0], 409); assert.equal((await drop('closed', 'No need now'))[0], 200); assert.equal(one('SELECT count(*) n FROM crm_moves WHERE deal_id=?', p.deal).n, 4);
  const cold = C.addPerson({ name: 'Cole Cold', email: 'cole@example.test', country: 'DE', source: 'List', owner: sam.id }); assert.throws(() => C.move(cold.deal, 'talking', { admin: sam }), /may not contact/);
});
test('meeting, handover and a first deposit: one customer, counted once', async () => {
  const p = C.addPerson({ name: 'Hal Hand', email: 'hal@example.test', country: 'DE', source: 'Fair', line: 'investments', owner: sam.id, inbound: true }), url = `/admin/crm/people/${p.id}`, when = ahead(30); C.move(p.deal, 'qualified', { admin: sam });
  const m = C.bookMeeting({ person: p.id, deal: p.deal, host: sam.id, starts: when, minutes: 30, topic: 'Plans' }, sam); assert.throws(() => C.bookMeeting({ person: p.id, deal: p.deal, host: sam.id, starts: new Date(Date.parse(when) + 9e5).toISOString(), minutes: 30 }, sam), /already has/); C.bookMeeting({ person: p.id, deal: p.deal, host: eve.id, starts: when, minutes: 30 }, eve);
  assert.throws(() => C.meetingOutcome(m, 'done', 'x', sam), /not started/); run('UPDATE crm_meetings SET starts=? WHERE id=?', ago(0.1), m); assert.equal((await sam.go(url, { do: 'outcome', meeting: m, status: 'done', notes: 'Wants a plan.' })).status, 303); C.move(p.deal, 'decision', { admin: sam });
  assert.equal((await sam.go(`/admin/crm/deals/${p.deal}`, { do: 'handover', to: mia.id, summary: 'Wants a small plan.', open: 'Which currency?' })).status, 303);
  const c = t.customer({ email: 'hal@example.test', name: 'Hal Hand' }); C.linkAccount(one('SELECT * FROM customers WHERE id=?', c)); assert.equal(C.getDeal(p.deal).stage, 'account'); assert.equal(C.getPerson(p.id).customer_id, c);
  assert.equal(S.becameCustomer({ customerId: c }), true); assert.equal(S.becameCustomer({ customerId: c }), false); C.syncLeads(); C.syncLeads();
  assert.equal(C.getDeal(p.deal).stage, 'customer'); assert.equal(one("SELECT count(*) n FROM crm_moves WHERE deal_id=? AND stage='customer'", p.deal).n, 1); assert.match((await mia.go(url)).text, /Handed over to Mia/);
});
test('two members of staff can each have a call at the same time', () => {
  assert.equal(typeof K.hosts, 'function'); const at = ahead(50); run("INSERT INTO sales_calls(lead_id,zone,starts,minutes,status,host,created) SELECT id,'Europe/Berlin',?,30,'booked',?,? FROM sales_leads LIMIT 1", at, sam.id, now());
  assert.equal(C.hostFree(sam.id, at, 30), false); assert.equal(C.hostFree(eve.id, at, 30), true); assert.throws(() => run("INSERT INTO sales_calls(lead_id,zone,starts,minutes,status,host,created) SELECT id,'Europe/Berlin',?,30,'booked',?,? FROM sales_leads LIMIT 1", at, sam.id, now()));
});
test('every page opens, an export needs a manager and a reason, and saved views stay private', async () => {
  const p = one("SELECT id FROM crm_people WHERE name='Hal Hand'").id, firm = one('SELECT id FROM crm_companies').id;
  assert.equal((await mia.go('/admin/crm')).to, '/admin/crm/deals'); for (const u of ['/deals', '/deals?view=list', '/deals?line=loans&owner=none&q=a&stage=new', '/people', '/people?q=hal@example.test', `/people/${p}`, `/people/${p}?check=email&deal=${one('SELECT id FROM crm_deals WHERE person_id=?', p).id}`, '/new', '/companies', `/companies/${firm}`, '/calendar', '/calendar?week=2027-03-28', '/duplicates', '/import', '/move']) { const r = await mia.go(`/admin/crm${u}`); assert.equal(r.status, 200, `${u} ${r.to || ''}`); assert.ok(!/undefined|\[object/.test(r.text), u); }
  for (const u of ['/deals', '/people', '/companies', '/calendar']) assert.equal((await sam.go(`/admin/crm${u}`)).status, 200, u); for (const u of ['/duplicates', '/import']) assert.equal((await sam.go(`/admin/crm${u}`)).status, 403, u);
  assert.equal((await sam.go('/admin/crm/export', { reason: 'I want it' })).status, 403); assert.equal((await mia.go('/admin/crm/export', { reason: '' })).status, 400); assert.match((await mia.go('/admin/crm/export', { reason: 'Yearly review' })).text, /Hal Hand/); assert.ok(one("SELECT 1 FROM audit WHERE action='Exported deals' AND who='Mia'"));
  await sam.go('/admin/crm/views', { name: 'My loans', query: 'line=loans&evil=1' }); assert.match((await sam.go('/admin/crm/deals')).text, /line=loans">My loans/); assert.ok(!(await eve.go('/admin/crm/deals')).text.includes('My loans'));
  assert.equal((await boss.go('/admin/settings')).status, 200); assert.equal((await mia.go('/admin/calls')).status, 200);
});
test('a record can be saved, exported for its owner and deleted, and does not come back', async () => {
  const p = one("SELECT * FROM crm_people WHERE name='Anna Apfel'"), url = `/admin/crm/people/${p.id}`; assert.equal((await sam.go(url, { do: 'save', name: 'Anna Apfel', country: 'DE', audience: 'private', zone: 'Nowhere' })).status, 400); assert.equal((await sam.go(url, { do: 'save', name: 'Anna Apfel', country: 'DE', audience: 'private', zone: 'Europe/Berlin', company: 'Apfel GmbH' })).status, 303);
  assert.equal((await sam.go(url, { do: 'note', body: 'Prefers mornings' })).status, 303); assert.equal((await sam.go(url, { do: 'task', title: 'Write', due: ahead(48).slice(0, 10) })).status, 303);
  assert.equal(C.crmData('anna@example.test')[0].addresses.length, 2); assert.equal((await sam.go(url, { do: 'delete', sure: '1' })).status, 403); assert.equal((await mia.go(url, { do: 'delete', sure: '1' })).status, 303); C.syncLeads({ force: true }); assert.ok(!one("SELECT 1 FROM crm_people WHERE name='Anna Apfel'")); W.remindRecords(); assert.equal(setting('crm_on'), '1');
});
