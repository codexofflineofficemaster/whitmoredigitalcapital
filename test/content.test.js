/** The content calendar, landing pages, social posts, adverts and their spending limits. All licences, rules and charges are invented, and the networks are practice ones. */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { start, licence } from './sales-helper.js';
const t = await start('content'), { one, all, run, setSetting, setting } = t;
const M = await import('../src/markets.js'), G = await import('../src/go-live.js'), R = await import('../src/approvals.js'), N = await import('../src/ad-networks.js'), C = await import('../src/content.js'), A = await import('../src/campaigns.js'), K = await import('../src/content-copy.js');
const boss = t.staff('Bea', [], 'super'), wendy = t.staff('Wendy', ['content']), ruth = t.staff('Ruth', ['rules']), rolf = t.staff('Rolf', ['rules']), adam = t.staff('Adam', ['ads', 'content']), sam = t.staff('Sam', ['sales']);
after(t.stop);
// The campaigns run in the month after next, so the tests do not depend on today's date.
const D = 864e5, T0 = Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 2, 10, 9), at = (days = 0, min = 0) => new Date(T0 + days * D + min * 60e3).toISOString(), last = at(100).slice(0, 10);
const live = () => { G.goLive(boss, G.seen(G.preview())); }, codes = (l) => l.map((x) => x.code);
const allow = (product, countries, channels, audiences = ['private', 'company']) => { const r = R.saveRule({ effect: 'allow', product, audiences, countries, channels, consent: '1', lawyer: 'Sample Lawyer', document: 'Memo', from: '2026-01-01', to: '2099-12-31', reason: 'Sample' }, ruth); R.confirmRule(r.id, rolf); return r; };
const netRule = (o) => { const r = N.saveNetworkRule({ network: 'meta', purpose: 'advert', product: 'investments', countries: ['DE'], said: 'Allowed with permission.', source: 'https://network.example.test/rule', permission: 'Letter 12, legal folder', valid_to: M.day(new Date(Date.now() + 300 * D).toISOString()), ...o }, ruth); N.confirmNetworkRule(r.id, rolf); return r; };
const approve = (number) => R.reviewCopy(C.latestCopy(number).id, true, ruth);
const PAGE = { kind: 'page', title: 'Plans in Germany', label: 'Winter 2027', product: 'investments', audience: 'private', countries: ['DE'], language: 'en' }, WORDS = { headline: 'Investment plans, explained', body: 'Everyone in a plan gets the same percentage.\n\n## How long\n\nChoose from four lengths.' };
let page;

test('words need a second person, carry the risk text and never claim a licence', async () => {
  for (const [body, lang] of [['Guaranteed results.', 'en'], ['Whitmore is licensed in Germany.', 'en'], ['Rendimiento garantizado para todos.', 'es'], ['Whitmore ist in Deutschland lizenziert. Ohne Risiko.', 'de']]) assert.ok(C.wordProblems(body, lang).length, body);
  for (const l of Object.keys(K.LANGS)) for (const p of Object.keys(R.PRODUCTS)) for (const long of [true, false]) assert.deepEqual(C.wordProblems(K.riskText(p, l, long), l), [], `${l} ${p}`);
  assert.throws(() => C.saveItem({ ...PAGE, countries: ['DE', 'ES'] }, wendy), /one country/);
  const r = await wendy.go('/admin/content', PAGE); assert.equal(r.status, 303); page = C.getItem(r.to.match(/\d+/)[0]); const url = `/admin/content/${page.id}`;
  assert.equal((await sam.go('/admin/content')).status, 403);
  const bad = await wendy.go(url, { do: 'words', headline: 'Plans', body: 'Whitmore is licensed in Germany.' }); assert.equal(bad.status, 400); assert.match(bad.text, /Leave licences out/);
  assert.equal((await wendy.go(url, { do: 'words', ...WORDS })).status, 303); page = C.getItem(page.id); const c = C.latestCopy(page.copy); assert.match(c.text, /You could lose some or all of the money/); assert.deepEqual(C.words(c.text, page), WORDS);
  assert.equal((await wendy.go(url, { do: 'approve', copy: c.id })).status, 403); assert.equal((await ruth.go(url, { do: 'approve', copy: c.id + 9 })).status, 409, 'only the version that was read');
  assert.equal((await ruth.go(url, { do: 'approve', copy: c.id })).status, 303); assert.equal(C.stage(C.getItem(page.id)), 'approved');
});
test('a page cannot open without a licence, an approval and Go live, and closes by itself when one ends', async () => {
  const url = `/admin/content/${page.id}`, visit = async () => fetch(`${t.base}/p/${page.slug}`);
  const no = await wendy.go(url, { do: 'schedule', at: '' }); assert.equal(no.status, 409); assert.match(no.text, /No licence for/); assert.equal((await visit()).status, 404);
  for (const c of ['DE', 'ES', 'FR']) M.recordLicence(M.readLicence(licence(c)).value, ruth); live(); assert.deepEqual([setting('ads_on'), setting('social_on'), setting('outreach_on')], ['0', '0', '1'], 'practice networks never count as connected');
  assert.ok(codes(C.problems(page).list).includes('rule_missing')); const rule = allow('investments', ['DE', 'ES', 'FR'], ['page', 'advert', 'social']);
  assert.equal((await wendy.go(url, { do: 'schedule', at: '' })).status, 303); const r = await visit(), html = await r.text(); assert.equal(r.status, 200);
  assert.match(html, /Investment plans, explained/); assert.match(html, /You could lose some or all/); assert.match(html, /private people, in this country: Germany/); assert.match(html, /Sample Regulator, SAMPLE-DE/); assert.match(html, /noindex/);
  // Saving new words leaves the approved version in place.
  C.writeItem(page.id, { ...WORDS, headline: 'A new headline' }, wendy); assert.match(await (await visit()).text(), /Investment plans, explained/);
  R.withdrawRule(rule.id, ruth, 'Memo withdrawn'); assert.equal((await visit()).status, 404); allow('investments', ['DE', 'ES', 'FR'], ['page', 'advert', 'social']); assert.equal((await visit()).status, 200);
  M.setBan('DE', true, { reason: 'The law changed there.', source: 'https://regulator.example.test/1' }, boss); assert.equal((await visit()).status, 404); M.setBan('DE', false, { reason: 'The law changed back.', source: 'https://regulator.example.test/1' }, boss); assert.equal((await visit()).status, 404, 'Go live has to be pressed again'); live(); assert.equal((await visit()).status, 200);
});
test('versions for other audiences are copies that need their own approval, and can be compared', async () => {
  const y = C.copyItem(page.id, { audience: 'company', countries: ['ES'], title: 'Plans for companies in Spain' }, wendy); assert.equal(C.stage(y), 'review'); assert.notEqual(y.copy, page.copy); assert.equal(C.stage(C.getItem(page.id)), 'published');
  const z = C.copyItem(page.id, { language: 'de', title: 'Pläne in Deutschland' }, wendy); assert.equal(C.stage(z), 'idea', 'words do not come along to another language');
  const cmp = (await wendy.go('/admin/content/compare?label=winter-2027')).text; assert.ok(cmp.includes('Plans for companies in Spain') && cmp.includes('Plans in Germany') && cmp.includes('Spain'));
  C.writeItem(z.id, { headline: 'Anlagepläne', body: 'Alle in einem Plan erhalten denselben Prozentsatz.' }, wendy); const pre = await wendy.go(`/admin/content/${z.id}/preview`); assert.equal(pre.status, 200); assert.match(pre.text, /lang="de"/); assert.match(pre.text, /Privatpersonen/); assert.match(pre.text, /not approved yet/);
  assert.match((await wendy.go('/admin/content')).text, /Pläne in Deutschland/);
});
test('a post follows the network rule, goes out once, and a failing network does not hold up another', async () => {
  const make = (o) => { const x = C.saveItem({ kind: 'post', title: 'Post', product: 'education', audience: 'private', countries: ['DE'], language: 'en', network: 'linkedin', ...o }, wendy); C.writeItem(x.id, { headline: 'What is staking?', body: 'A short explanation.' }, wendy); approve(C.getItem(x.id).copy); return x.id; };
  const a = make(), b = make({ network: 'x' }), inv = make({ product: 'investments' }); assert.throws(() => C.schedule(a, null, wendy), /Social posts are not live/);
  setSetting('social_on', '1'); allow('education', ['DE'], ['social']); assert.throws(() => C.schedule(a, null, wendy), /Nobody has recorded and confirmed what LinkedIn allows/);
  for (const network of ['linkedin', 'x']) netRule({ network, purpose: 'post', product: 'education' });
  netRule({ network: 'linkedin', purpose: 'post' }); assert.throws(() => C.schedule(inv, null, wendy), /in every country/, 'money products need a network that can limit a post to countries');
  let sent = 0; const down = N.practice('linkedin'); N.connect('linkedin', { ...down, publish: async () => { sent++; throw new Error('Connection lost'); } });
  C.schedule(a, null, wendy); C.schedule(b, null, wendy); await C.publishDue(); assert.equal(C.getItem(a).state, 'unknown'); assert.equal(C.getItem(b).state, 'published'); assert.ok(N.practiceThing(`content-${b}`).live);
  await C.publishDue(); assert.equal(sent, 1, 'nothing is sent twice without a person'); assert.ok(N.held('linkedin'));
  C.settlePost(a, false, wendy); C.schedule(a, null, wendy); await C.publishDue(); assert.equal(C.getItem(a).state, 'scheduled', 'it waits while the network is down');
  N.connect('linkedin', down); N.setConnection('linkedin', { live: true, budget: 0 }, adam); await C.publishDue(); assert.equal(C.getItem(a).state, 'published');
  await C.takeDown(b, wendy); assert.equal(N.practiceThing(`content-${b}`).live, false);
  run("UPDATE content_items SET state='sending' WHERE id=?", a); C.contentRestart(); assert.equal(C.getItem(a).state, 'unknown'); C.settlePost(a, true, wendy);
});
test('a guide and a newsletter go to the tools that exist, and a video is confirmed by a person', async () => {
  const make = (kind) => { const x = C.saveItem({ kind, title: `Sample ${kind}`, product: 'education', audience: 'private', language: 'en' }, wendy); C.writeItem(x.id, { headline: `About ${kind}`, body: 'First part.\n\nSecond part.' }, wendy); approve(C.getItem(x.id).copy); return x.id; };
  const g = make('guide'), n = make('newsletter'), v = make('video'); C.schedule(g, null, wendy); C.schedule(n, null, wendy); await C.publishDue();
  assert.equal(one("SELECT status FROM articles WHERE title='About guide'").status, 'published'); assert.equal(one("SELECT status FROM newsletters WHERE subject='About newsletter'").status, 'draft', 'a person still sends it');
  assert.throws(() => C.doneByHand(v, 'nowhere', wendy)); C.doneByHand(v, 'https://video.example.test/1', wendy); assert.equal(C.getItem(v).state, 'published');
});
test('AI writes only from checked sources, and the person who asked cannot approve it', async () => {
  const x = C.saveItem({ ...PAGE, title: 'AI page' }, wendy); await assert.rejects(C.draftItem(x.id, { sources: [] }, wendy), /checked source/);
  C.addSource({ title: 'Sample source', url: 'https://source.example.test/1', body: 'Plans run from three to twenty-four months.', checked: '1' }, wendy); const [s] = C.sources(); let asked;
  await assert.rejects(C.draftItem(x.id, { sources: s.id }, wendy, async () => ({ headline: 'H', body: 'Guaranteed profit.', used: [s.id] })), /cannot say/); await assert.rejects(C.draftItem(x.id, { sources: s.id }, wendy, async () => ({ headline: 'H', body: 'Text.', used: [99] })), /which source/);
  const c = await C.draftItem(x.id, { sources: s.id }, wendy, async (_p, system) => { asked = system; return { headline: 'How long plans run', body: 'From three to twenty-four months.', used: [s.id] }; }); assert.match(asked, /three to twenty-four months/); assert.equal(C.draftOf(c.id)[0].title, 'Sample source'); assert.throws(() => R.reviewCopy(c.id, true, wendy), /Someone else/);
  assert.match((await wendy.go(`/admin/content/${x.id}`)).text, /with AI/);
});
test('a comment is checked, becomes one ticket, and AI does not answer it', async () => {
  const raw = JSON.stringify({ id: 'e1', name: 'Fay Follower', text: 'How does this work?', link: 'https://network.example.test/c/1' }), sig = N.practiceSign('meta', raw), v = N.practice('meta').verify;
  assert.throws(() => C.receive('meta', raw, 'wrong', v), /signature/); const id = C.receive('meta', raw, sig, v); assert.equal(C.receive('meta', raw, sig, v), null); assert.equal(all("SELECT * FROM tickets WHERE channel='social'").length, 1); assert.equal(one("SELECT count(*) n FROM messages WHERE ticket_id=? AND author='ai'", id).n, 0);
  const { sendReply } = await import('../src/tickets.js'), before = one('SELECT count(*) n FROM outbox').n; sendReply(one('SELECT * FROM tickets WHERE id=?', id), 'agent', 'Answered there.', sam.id); assert.equal(one('SELECT count(*) n FROM outbox').n, before, 'no email to nobody'); assert.equal((await boss.go(`/admin/tickets/${id}`)).status, 200);
});

let camp; const state = () => A.getCampaign(camp).state, there = () => N.practiceThing(`ad-${camp}`), tick = (d = 0, m = 0) => A.watchAdverts(at(d, m)), pay = (c, d = 0) => N.charge(`ad-${camp}`, c, at(d));
test('Google does not take adverts for loans, and every other network waits for a recorded rule', async () => {
  const rule = { network: 'google', purpose: 'advert', product: 'loans', countries: ['DE'], said: 'Loans are fine now.', source: 'https://network.example.test/rule', permission: 'Letter 13', valid_to: M.day(new Date(Date.now() + 30 * D).toISOString()) };
  assert.match(N.networkBlocks('google', 'advert', 'loans', ['DE']), /not allowed/); assert.throws(() => N.saveNetworkRule(rule, ruth), /not allowed/); assert.throws(() => N.saveNetworkRule({ ...rule, product: 'investments', permission: '' }, ruth), /in writing/); assert.throws(() => N.saveNetworkRule({ ...rule, product: 'investments', countries: ['QA'] }, ruth), /banned/);
  const r = N.saveNetworkRule({ ...rule, product: 'investments' }, ruth); assert.throws(() => N.confirmNetworkRule(r.id, ruth), /Someone else/); assert.notEqual(N.networkBlocks('google', 'advert', 'investments', ['DE']), '', 'one person is not enough');
  assert.notEqual(N.networkBlocks('meta', 'advert', 'investments', ['DE']), ''); assert.throws(() => run('DELETE FROM network_rules'));
  assert.equal((await ruth.go('/admin/adverts/rules')).status, 200); assert.equal((await adam.go('/admin/adverts/rules', { ...rule })).status, 403);
});
test('a campaign starts only when everything is in place', async () => {
  assert.equal((await wendy.go('/admin/adverts', { do: 'new' })).status, 403); assert.equal((await adam.go('/admin/adverts', { do: 'max', max: '500' })).status, 403);
  const r = await adam.go('/admin/adverts', { do: 'new', name: 'Winter', network: 'meta', page_id: page.id, daily: '100', monthly: '250', starts: M.day(), ends: last }); assert.equal(r.status, 303); camp = Number(r.to.match(/\d+/)[0]); const url = `/admin/adverts/${camp}`;
  assert.equal((await adam.go(url, { do: 'words', headline: 'Plans, explained', body: 'See how our plans work.' })).status, 303); const ad = A.adverts(camp)[0], c = C.latestCopy(ad.copy); assert.match(c.text, /Your capital is at risk\.$/); assert.equal((await adam.go(url, { do: 'start', sure: '1' })).status, 409);
  assert.equal((await ruth.go(`${url}?advert=${ad.id}`, { do: 'approve', copy: c.id })).status, 303);
  const first = codes(A.campaignProblems(A.getCampaign(camp), { at: at() })); assert.deepEqual(first, ['ads_off', 'network_rule']); setSetting('ads_on', '1'); netRule({}); assert.deepEqual(A.campaignProblems(A.getCampaign(camp), { at: at() }), []);
  await assert.rejects(A.start(camp, adam, at()), /not set/, 'no company budget, no adverts'); A.setCompanyMax(100000, boss); N.setConnection('meta', { live: true, budget: 50000 }, adam);
  await A.start(camp, adam, at()); assert.equal(state(), 'running'); assert.equal(there().cap, 10000); assert.equal(there().country, 'DE'); assert.match(there().adverts[0].link, /\/p\/plans-in-germany-de-\d+\?utm_source=meta&utm_medium=paid_social&utm_campaign=winter/); assert.equal((await adam.go(url)).status, 200); assert.match((await adam.go(`${url}?try=1`)).text, /80% of the daily limit/);
});
test('it warns at 80%, stops at 100%, rests until the next day and ends at the monthly limit', async () => {
  const warned = () => all('SELECT text FROM ad_alerts WHERE campaign_id=?', camp).map((x) => x.text).join(' ');
  pay(7999); await tick(0, 5); assert.equal(state(), 'running'); assert.equal(warned(), ''); pay(1); await tick(0, 6); assert.equal(state(), 'running'); assert.match(warned(), /80% of the daily limit/); await tick(0, 7); assert.equal(all('SELECT 1 FROM ad_alerts').length, 1, 'one warning a day');
  pay(1999); await tick(0, 8); assert.equal(state(), 'running'); assert.ok(there().live); pay(1); await tick(0, 9); assert.equal(state(), 'resting'); assert.equal(there().live, false); await tick(0, 10); assert.equal(state(), 'resting');
  await tick(1); assert.equal(state(), 'running'); assert.ok(there().live); pay(10000, 1); await tick(1, 5); assert.equal(state(), 'resting'); await tick(2); assert.equal(state(), 'running'); assert.equal(there().cap, 5000, 'only what is left of the month');
  pay(5000, 2); await tick(2, 5); assert.equal(state(), 'stopped'); assert.equal(there().live, false); assert.match(A.getCampaign(camp).why, /monthly limit of the campaign is used up: \$250\.00 of \$250\.00/); await tick(25); assert.equal(state(), 'stopped', 'a person has to start it again');
  assert.equal(A.spending(A.getCampaign(camp), at(2)).month, 25000);
});
test('the budgets of the network and the company also stop it', async () => {
  A.setLimits(camp, { daily: 40000, monthly: 90000 }, adam); await A.start(camp, adam, at(2, 10)); assert.equal(there().cap, 30000, 'today so far, and what the network has left'); pay(25000, 2); await tick(2, 15); assert.equal(state(), 'stopped'); assert.match(A.getCampaign(camp).why, /budget of the network/);
  N.setConnection('meta', { live: true, budget: 900000 }, adam); await A.start(camp, adam, at(3)); A.setCompanyMax(50000, boss); await tick(3, 1); assert.equal(state(), 'stopped'); assert.match(A.getCampaign(camp).why, /budget of the company/); A.setCompanyMax(500000, boss);
  assert.equal(A.decide({ today: 0, month: 0, network: 0, company: 0 }, { today: 1, month: 1, network: 1, company: 0 }).state, 'stopped', 'zero allows nothing');
});
test('it stops when an approval, a stop button or Go live is taken away, and keeps trying until the network confirms', async () => {
  const O = await import('../src/outreach-gate.js'); await A.start(camp, adam, at(3, 5)); O.stopNow('channel:advert', 'Test stop', 'Sam');
  const good = N.practice('meta'); N.connect('meta', { ...good, pause: async () => { throw new Error('No answer'); } }); await tick(3, 6); assert.equal(state(), 'stopped'); assert.equal(A.getCampaign(camp).remote, 1); assert.ok(there().live); assert.match((await adam.go(`/admin/adverts/${camp}`)).text, /has not confirmed that the adverts stopped/);
  N.connect('meta', good); await tick(3, 7); assert.equal(there().live, false); assert.equal(A.getCampaign(camp).remote, 0); O.restart(O.stops()[0].id, 'ok', 'Bea');
  N.setConnection('meta', { live: true, budget: 900000 }, adam); await A.start(camp, adam, at(3, 10)); G.closeAll(boss); assert.equal(setting('ads_on'), '0'); await tick(3, 11); assert.equal(there().live, false); assert.equal(state(), 'stopped'); live(); setSetting('ads_on', '1');
});
test('without figures from the network it stops after three hours, and a pause during a start wins', async () => {
  await A.start(camp, adam, at(4)); const good = N.practice('meta'); N.connect('meta', { ...good, report: async () => [{ day: 'x', spent: -1 }] }); await tick(4, 170); assert.equal(state(), 'running'); await tick(4, 185); assert.equal(state(), 'stopped'); assert.match(A.getCampaign(camp).why, /three hours/); assert.equal(there().live, false);
  let release; N.connect('meta', { ...good, put: async (...a) => { await new Promise((r) => { release = r; }); return good.put(...a); } }); N.setConnection('meta', { live: true, budget: 900000 }, adam); const starting = A.start(camp, adam, at(4, 200)); await new Promise((r) => { setImmediate(r); }); await A.pause(camp, adam); release(); await starting; assert.equal(state(), 'stopped'); assert.equal(there().live, false); N.connect('meta', good);
});
test('AI suggests, and only a person changes anything', async () => {
  const before = A.getCampaign(camp), ask = async () => ({ ideas: [{ kind: 'limits', why: 'Few clicks', daily: 2000, monthly: 20000 }, { kind: 'limits', why: 'More', daily: 5, monthly: 99999999 }, { kind: 'advert', why: 'Clearer', headline: 'Sure profit', body: 'Guaranteed.' }] });
  assert.equal(await A.askIdeas(camp, ask), 1, 'one is over the company budget, one makes a claim'); assert.equal(A.getCampaign(camp).daily, before.daily); const [i] = A.ideas(camp); assert.equal((await ruth.go(`/admin/adverts/${camp}`, { do: 'yes', idea: i.id })).status, 403); assert.equal((await adam.go(`/admin/adverts/${camp}`, { do: 'yes', idea: i.id })).status, 303); assert.equal(A.getCampaign(camp).daily, 2000); assert.equal((await adam.go(`/admin/adverts/${camp}`, { do: 'yes', idea: i.id })).status, 409);
  assert.equal(A.cents('1,250.5'), 125050); assert.equal(A.cents('1e5'), null); assert.equal(A.cents('-5'), null); assert.equal((await adam.go('/admin/adverts')).status, 200);
});
