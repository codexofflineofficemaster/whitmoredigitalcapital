/** The shared inbox, who answers, reviewed answers and the brief. Everything is invented, every AI is off, and nothing leaves this machine. */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './sales-helper.js';
import { openEverywhere } from './licence-helper.js';
const t = await start('inbox'), { one, all, run, now, setSetting } = t;
const T = await import('../src/tickets.js'), C = await import('../src/crm.js'), I = await import('../src/inbox.js'), W = await import('../src/ownership.js'), O = await import('../src/outreach.js'), G = await import('../src/outreach-gate.js'), A = await import('../src/approvals.js'), S = await import('../src/sort.js');
const boss = t.staff('Bea', [], 'super'), ruth = t.staff('Ruth', ['rules']), rolf = t.staff('Rolf', ['rules']), sam = t.staff('Sam Seller', ['sales']), kim = t.staff('Kim Seller', ['sales']), mia = t.staff('Mia', ['sales', 'sales_manage']), tom = t.staff('Tom', ['tickets']);
after(t.stop);
setSetting('crm_on', '1'); setSetting('alert_email', 'team@whitmore.example'); setSetting('sales_week_max', '50'); await openEverywhere(); setSetting('outreach_on', '1');
const tick = () => new Promise((r) => setTimeout(r, 30)), codes = (g) => g.reasons.map((r) => r.code), ticket = (id) => one('SELECT * FROM tickets WHERE id=?', id), said = (id, who) => all('SELECT * FROM messages WHERE ticket_id=? AND author=?', id, who);
let n = 0; const mail = (body, o = {}) => { const e = o.email || `p${++n}@visitor.example`; return T.openTicket({ subject: 'Email', category: 'sales', channel: 'email', email: e, name: o.name || 'Vera Visitor', body, ...o }); };
const rowOf = (id) => I.rowOf(id), later = (d) => new Date(Date.now() + d * 864e5).toISOString();
const approve = (text, product, name = 'Text') => { const { copy } = A.saveCopy({ name, product, language: 'en', text }, ruth); A.reviewCopy(copy.id, true, rolf); return A.getCopy(copy.id); };
const legal = (product, o = {}) => A.confirmRule(A.saveRule({ effect: 'allow', product, audiences: ['private', 'company'], countries: ['DE'], channels: ['email'], consent: '0', lawyer: 'Sample Lawyer', document: 'Memo', from: '2026-01-01', to: '2099-12-31', reason: 'Sample', ...o }, ruth).id, rolf);

test('sorting reads plain words, and stop, complaints and safety win', () => {
  const is = (s, label, risk = '', o) => { const r = S.sort(s, o); assert.deepEqual([r.label, r.risk], [label, risk], s); };
  is('Please stop emailing me', 'stop'); is('STOP', 'stop'); is('Unsubscribe', 'stop'); is('Bitte nicht mehr schreiben', 'stop'); is('no me contacten', 'stop'); is('remove', 'stop', '', { reply: true });
  is('Can I stop my plan early?', 'question'); is('How do I opt out of the monthly statement on paper?', 'question'); is('How does a stop loss work?', 'question');
  is('I want to make a complaint about my loan', 'complaint', 'complaint'); is('This is a scam', 'question', 'fraud'); is('I sent the money yesterday and it has not arrived', 'question', 'money'); is('Do I pay tax on this?', 'question', 'tax'); is('My lawyer will write to you', 'question', 'legal'); is('I feel so confused and pressured', 'question', 'distress'); is('Can I talk to a person?', 'question', 'human');
  is('Not now, maybe next year', 'not_now'); is('You have the wrong person', 'wrong_person'); is('Sounds good, tell me more', 'interested'); is('What is the shortest fixed term?', 'question');
  assert.equal(S.lineIn('How do your loans work?'), 'loans'); assert.equal(S.lineIn('Hello there'), ''); assert.deepEqual(S.questionsIn('Hi. What are the fees? And how long does it take? Thanks.'), ['What are the fees?', 'And how long does it take?']);
});
test('contact form, chat and booked meeting arrive in one inbox, each with a person and a deal', async () => {
  run("UPDATE sales_leads SET stage='new'");
  const form = await fetch(`${t.base}/contact`, { method: 'POST', redirect: 'manual', headers: { origin: t.base }, body: new URLSearchParams({ name: 'Fiona Form', email: 'fiona@visitor.example', category: 'sales', topic: 'sales', subject: 'Loans', message: 'How do your loans work?', body: 'How do your loans work?', agree: 'on' }) }); assert.ok(form.status < 400, `${form.status}`);
  const chat = T.openTicket({ subject: 'Chat', category: 'support', channel: 'chat', email: 'carl@visitor.example', name: 'Carl Chat', body: 'I want to invest. What plans are there?' });
  const { lead } = { lead: Number(run("INSERT INTO sales_leads(email,name,kind,stage,channel,campaign,created,updated) VALUES('cora@visitor.example','Cora Call','company','call','direct','',?,?)", now(), now()).lastInsertRowid) }; const cols = all('PRAGMA table_info(sales_calls)').filter((c) => c.notnull && c.dflt_value === null && !c.pk).map((c) => c.name);
  const v = { lead_id: lead, starts: later(2), minutes: 30, topic: 'Company account', status: 'booked', created: now(), token: 'tok', zone: 'UTC' }, use = [...new Set([...cols, 'topic', 'status'])]; run(`INSERT INTO sales_calls(${use}) VALUES(${use.map(() => '?')})`, ...use.map((k) => v[k] ?? 'x'));
  I.gather(); await tick();
  const f = one("SELECT i.* FROM inbox i JOIN tickets t ON t.id=i.ticket_id WHERE t.email='fiona@visitor.example'"), c = rowOf(chat), call = one('SELECT * FROM inbox WHERE call_id IS NOT NULL');
  for (const x of [f, c, call]) assert.ok(x?.person_id && x.deal_id, JSON.stringify(x)); assert.equal(C.getDeal(f.deal_id).line, 'loans'); assert.equal(C.getDeal(c.deal_id).line, 'investments'); assert.equal(call.label, 'booking');
  const page = await sam.go('/admin/inbox'); assert.equal(page.status, 200); for (const w of ['Fiona Form', 'Carl Chat', 'Cora Call', 'Contact form', 'Website chat', 'Booked meeting']) assert.ok(page.text.includes(w), w);
  assert.equal((await tom.go('/admin/inbox')).status, 403); I.gather(); assert.equal(one('SELECT count(*) n FROM inbox').n, 3, 'reading again adds nothing');
  for (const x of [f, c, call]) assert.equal((await sam.go(`/admin/inbox/${x.id}`)).status, 200);
});
test('an ordinary support question stays with support', () => { const id = T.openTicket({ subject: 'Login', category: 'support', channel: 'email', email: 'nobody@visitor.example', name: 'Ned', body: 'I forgot my password.' }); assert.equal(rowOf(id), undefined); });
test('take over silences AI everywhere at once, and two people cannot both take it', async () => {
  const id = mail('Tell me about loans', { email: 'two@visitor.example', name: 'Two Ways' }), r = rowOf(id), chat = T.openTicket({ subject: 'Chat', category: 'support', channel: 'chat', email: 'two@visitor.example', name: 'Two Ways', body: 'Also here about loans' }); assert.equal(rowOf(chat).deal_id, r.deal_id);
  C.transfer(r.deal_id, { kind: 'ai' }, C.getDeal(r.deal_id).owner_rev); const a = W.active({ ticket: id }); assert.equal(a.kind, 'ai'); T.sendReply(ticket(id), 'ai', 'An automatic answer.'); assert.equal(one('SELECT status FROM outbox WHERE ai_ticket=?', id).status, 'queued');
  const [x, y] = await Promise.all([sam, kim].map((s) => s.go(`/admin/inbox/${r.id}`, { do: 'take', rev: a.rev }))); assert.deepEqual([x.status, y.status].sort(), [303, 404].sort(), `${x.status} ${y.status}`);
  const now_ = W.active({ ticket: id }), winner = x.status === 303 ? sam : kim, loser = winner === sam ? kim : sam; assert.equal(now_.id, winner.id); assert.equal(W.active({ ticket: chat }).id, winner.id, 'the chat too'); assert.equal(one('SELECT status FROM outbox WHERE ai_ticket=?', id).status, 'skipped'); assert.match(W.mayAnswer({ ticket: id }, { kind: 'ai' }), /person/);
  assert.equal((await loser.go(`/admin/inbox/${r.id}`, { do: 'reply', body: 'Me too', rev: now_.rev })).status, 404, 'a colleague does not see it');
  assert.equal((await winner.go(`/admin/inbox/${r.id}`, { do: 'reply', body: 'Hello, I can help with that.', rev: a.rev })).status, 409, 'an old page'); assert.equal((await winner.go(`/admin/inbox/${r.id}`, { do: 'reply', body: 'Hello, I can help with that.', rev: now_.rev })).status, 303); assert.equal(said(id, 'agent').length, 1);
  assert.equal((await winner.go(`/admin/inbox/${r.id}`, { do: 'back', goal: '', until: later(5).slice(0, 10), rev: now_.rev })).status, 400); assert.equal((await winner.go(`/admin/inbox/${r.id}`, { do: 'back', goal: 'Send the fee list', limits: 'No rates', summary: 'Wants 10,000', until: later(200).slice(0, 10) })).status, 400, 'too long');
  assert.equal((await winner.go(`/admin/inbox/${r.id}`, { do: 'back', goal: 'Send the fee list', limits: 'No rates', summary: 'Wants 10,000', until: later(5).slice(0, 10), rev: now_.rev })).status, 303); const back = W.active({ ticket: id }); assert.equal(back.kind, 'ai'); assert.equal(back.handback.goal, 'Send the fee list'); assert.equal(W.mayAnswer({ ticket: id }, { kind: 'ai' }), '');
  run('UPDATE ai_handbacks SET until=?', later(-1)); assert.match(W.mayAnswer({ ticket: id }, { kind: 'ai' }), /ended/); W.endHandbacks(); assert.equal(W.active({ ticket: id }).kind, 'person', 'AI does not go on by itself'); assert.ok(one("SELECT 1 FROM crm_tasks WHERE title LIKE 'The time given to AI%'"));
});
test('stop, distress, complaint and a new question each do the right thing with every AI off', async () => {
  const stop = mail('Please stop writing to me about loans'), s = rowOf(stop); assert.equal(s.label, 'stop'); assert.ok(C.getPerson(s.person_id).opted_out);
  const sad = mail('I lost everything and I feel pressured about this loan'), d = rowOf(sad); assert.equal(d.risk, 'distress'); assert.ok(C.getPerson(d.person_id).paused); assert.ok(ticket(sad).hold); assert.throws(() => W.giveBack({ ticket: sad }, boss, { goal: 'x', until: later(3) }), /paused/);
  const bad = mail('This is a formal complaint about my loan'); assert.equal(ticket(bad).category, 'complaint'); assert.ok(C.getPerson(rowOf(bad).person_id).paused); assert.equal((await mia.go(`/admin/inbox/${rowOf(bad).id}`)).status, 404, 'complaints are handled in their own place');
  const fraud = mail('Somebody stole my loan money, this is fraud'); assert.equal(ticket(fraud).category, 'security');
  const ask = mail('What does a loan cost? How long does it take?'), q = rowOf(ask); assert.equal(q.label, 'question'); assert.equal(I.openQuestions(null, ask).length, 2); assert.equal(C.getDeal(q.deal_id).stage, 'new', 'the country is not known yet');
  const first = I.openQuestions(null, ask)[0].id, r = await sam.go(`/admin/inbox/${q.id}`, { do: 'reply', body: 'There is no fee to apply.', done: first }); assert.equal(r.status, 303, r.text.match(/note bad[^<]*<?[^<]*/)?.[0]); assert.deepEqual(I.openQuestions(null, ask).map((x) => x.text), ['How long does it take?']);
  assert.equal((await sam.go(`/admin/inbox/${q.id}`, { do: 'reply', body: 'Guaranteed returns with no risk.' })).status, 400);
});
test('a person corrects a label, and stop counts for real', async () => {
  const id = mail('Hmm, loans'), r = rowOf(id); assert.equal((await sam.go(`/admin/inbox/${r.id}`, { do: 'label', label: 'not_now' })).status, 303); assert.equal(rowOf(id).label, 'not_now'); assert.equal(rowOf(id).label_by, 'Sam Seller'); assert.equal((await sam.go(`/admin/inbox/${r.id}`, { do: 'label', label: 'booking' })).status, 400);
  await I.sortWithAi(rowOf(id), async () => assert.fail('a person already decided')); await sam.go(`/admin/inbox/${r.id}`, { do: 'label', label: 'stop' }); assert.ok(C.getPerson(r.person_id).opted_out);
});
test('AI sorts only when it may, and never learns the name', async () => {
  const id = mail('I would rather you did something else with loans', { name: 'Secret Name' }); setSetting('anthropic_on', '1'); let asked = 0; const ask = async (_p, _s, m) => { asked++; assert.ok(!JSON.stringify(m).includes('Secret')); return { label: 'stop' }; };
  await I.sortWithAi(rowOf(id), ask); assert.equal(asked, 0, 'manual mode'); G.setMode('company', 'all', 'assisted'); await I.sortWithAi(rowOf(id), ask); assert.equal(asked, 1); assert.equal(rowOf(id).label, 'stop'); assert.ok(!C.getPerson(rowOf(id).person_id).opted_out, 'a person decides about a stop that only AI saw'); assert.ok(ticket(id).hold);
  setSetting('anthropic_on', '0'); G.setMode('company', 'all', 'manual');
});
test('a reviewed answer goes out by itself only when AI-run, clear, allowed and still in AI hands', async () => {
  legal('loans'); const c = approve('Hello {{name}}, the shortest loan runs three months. The value of your collateral can fall.', 'loans', 'Shortest loan'); I.saveAnswer({ number: c.number, phrases: 'shortest loan\nminimum term' }, mia);
  const ready = async (body, mode, o = {}) => { const id = mail('Hello, loans please', { name: 'Rita Reader', ...o }), r = rowOf(id); run("UPDATE crm_people SET country='DE' WHERE id=?", r.person_id); C.transfer(r.deal_id, { kind: 'ai' }, C.getDeal(r.deal_id).owner_rev); await tick(); G.setMode('company', 'all', mode); T.addMessage(id, 'customer', body); await tick(); return id; };
  const q = 'What is the shortest loan?', none = await ready(q, 'manual'); assert.equal(said(none, 'ai').length + said(none, 'draft').length, 0);
  const help = await ready(q, 'assisted'); assert.equal(said(help, 'ai').length, 0); assert.match(said(help, 'draft')[0].body, /^Hello Rita, the shortest loan/);
  const auto = await ready(q, 'ai'); assert.equal(said(auto, 'ai').length, 1, said(auto, 'note').map((m) => m.body).join()); await I.followUp(auto); assert.equal(said(auto, 'ai').length, 1, 'never twice'); assert.equal(one("SELECT count(*) n FROM outreach_items WHERE deal_id=? AND state='sent'", rowOf(auto).deal_id).n, 1); assert.match(one('SELECT text FROM outbox WHERE ai_ticket=?', auto).text, /written by AI/); assert.equal(I.openQuestions(null, auto).length, 0);
  const two = await ready(`${q} And what does it cost?`, 'ai'); assert.equal(said(two, 'ai').length, 0); assert.match(said(two, 'note').at(-1).body, /more than one thing/); const odd = await ready('What colour is your logo?', 'ai'); assert.equal(said(odd, 'ai').length, 0);
  const risky = await ready('What is the shortest loan? I already sent money yesterday.', 'ai'); assert.equal(said(risky, 'ai').length, 0); G.stopNow('all', 'Test', 'x'); const halt = await ready(q, 'ai'); assert.equal(said(halt, 'ai').length, 0); assert.match(said(halt, 'note').at(-1).body, /stopped/); run("UPDATE sales_stops SET restarted=?", now()); G.setMode('company', 'all', 'manual');
});
test('the brief has the question, what was sent, what is open and what may not be said', async () => {
  const id = mail('Can I repay a loan early? What does it cost?', { email: 'brief@visitor.example', name: 'Bruno Brief' }), r = rowOf(id); await sam.go(`/admin/inbox/${r.id}`, { do: 'reply', body: 'Yes, at any time.', done: I.openQuestions(null, id)[0].id }); I.addToBrief((p) => ({ open: p.id === r.person_id ? [{ text: 'Asked last week: is there a fee?' }] : [] }));
  const m = C.bookMeeting({ person: r.person_id, deal: r.deal_id, host: sam.id, starts: later(1), minutes: 30, topic: 'Loan' }, sam), page = await sam.go(`/admin/crm/brief/meeting/${m}`); assert.equal(page.status, 200); for (const w of ['Can I repay a loan early?', 'Yes, at any time.', 'What does it cost?', 'is there a fee?', 'What may not be said', 'guaranteed']) assert.ok(page.text.includes(w), w);
  assert.deepEqual(I.brief('meeting', m).open.map((x) => x.text), ['What does it cost?', 'Asked last week: is there a fee?']); assert.equal((await kim.go(`/admin/crm/brief/meeting/${m}`)).status, 404); const call = one('SELECT call_id FROM inbox WHERE call_id IS NOT NULL').call_id; assert.equal((await mia.go(`/admin/crm/brief/call/${call}`)).status, 200);
});
test('nobody answers: first the owner, then the managers, and AI does not start', () => {
  setSetting('support_hours', ''); setSetting('smtp_host', 'mail.invalid'); setSetting('smtp_from', 'sales@whitmore.example'); run("DELETE FROM outbox"); const id = mail('Is a loan possible?'), r = rowOf(id); C.transfer(r.deal_id, { kind: 'person', id: sam.id }, C.getDeal(r.deal_id).owner_rev); run("UPDATE inbox SET raised='x' WHERE id<>?", r.id); run('DELETE FROM outbox');
  const to = () => all("SELECT recipient FROM outbox WHERE kind='note' AND subject LIKE ?", `%WDC-${id}%`).map((x) => x.recipient); I.chase(); assert.deepEqual(to(), []); run('UPDATE tickets SET updated=? WHERE id=?', new Date(Date.now() - 5 * 36e5).toISOString(), id); I.chase(); I.chase(); assert.deepEqual(to(), ['sam seller@example.test']);
  run('UPDATE inbox SET reminded=? WHERE ticket_id=?', new Date(Date.now() - 5 * 36e5).toISOString(), id); I.chase(); I.chase(); assert.deepEqual(to(), ['sam seller@example.test', 'mia@example.test']); assert.equal(said(id, 'ai').length, 0); setSetting('smtp_host', ''); setSetting('smtp_from', '');
});
test('merging two records keeps the conversations together', () => {
  const a = mail('Loans?', { email: 'm1@visitor.example', name: 'Max Merge' }), b = mail('Loans again?', { email: 'm2@visitor.example', name: 'Max Merger' }), x = rowOf(a), y = rowOf(b); C.merge(x.person_id, y.person_id, mia); assert.equal(rowOf(b).person_id, x.person_id); assert.equal(rowOf(b).deal_id, x.deal_id);
});
test('the pages work for each role, and only a manager changes reviewed answers', async () => {
  assert.equal((await sam.go('/admin/inbox/answers')).status, 200); assert.equal((await sam.go('/admin/inbox/answers', { number: '1', phrases: 'x' })).status, 403); assert.equal((await mia.go('/admin/inbox/answers', { number: '999', phrases: 'x' })).status, 400); for (const s of ['open', 'mine', 'all']) assert.equal((await sam.go(`/admin/inbox?show=${s}&label=question`)).status, 200); assert.equal((await sam.go('/admin/inbox/99999')).status, 404);
});
