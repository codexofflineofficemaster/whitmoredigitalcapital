/** One record, one page and one switch for each thing. All people, licences and figures are invented. */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { start, licence } from './sales-helper.js';
const t = await start('connected'), { one, all, run, now, setSetting, setting } = t;
const M = await import('../src/markets.js'), G = await import('../src/go-live.js'), C = await import('../src/content.js'), R = await import('../src/approvals.js'), Crm = await import('../src/crm.js');
const { spentIn } = await import('../src/spend.js'), { channelReport } = await import('../src/sources.js'), { channels, period } = await import('../src/sales-reports.js'), { audience } = await import('../src/newsletter.js'), { suppress } = await import('../src/suppression.js'), { startSeries } = await import('../src/series.js'), { parts } = await import('../src/system-state.js');
const boss = t.staff('Bea', [], 'super'), wendy = t.staff('Wendy', ['content']), ruth = t.staff('Ruth', ['rules']), sam = t.staff('Sam', ['sales']), max = t.staff('Max', ['money']), una = t.staff('Una', ['customers']), nell = t.staff('Nell', ['contacts', 'content']), tim = t.staff('Tim', ['tickets']);
after(t.stop);
const approved = (kind, title) => { const x = C.saveItem({ kind, title, product: 'education', audience: 'private', language: 'en' }, wendy); C.writeItem(x.id, { headline: title, body: 'First part.\n\nSecond part.' }, wendy); R.reviewCopy(C.latestCopy(C.getItem(x.id).copy).id, true, ruth); return x.id; };

test('Go live is the one place for switches, and a switch stopped by hand stays off', async () => {
  M.recordLicence(M.readLicence(licence('DE')).value, boss); G.goLive(boss, G.seen(G.preview())); assert.equal(setting('invest_on'), '1');
  assert.equal((await ruth.go('/admin/go-live', { do: 'stop', key: 'invest_on' })).status, 403); assert.equal((await boss.go('/admin/go-live', { do: 'stop', key: 'invest_on' })).status, 303); assert.equal(setting('invest_on'), '0');
  assert.equal(G.serviceNow('investments', 'DE').code, 'switched_off'); assert.match((await boss.go('/admin/countries/DE')).text, /switched off everywhere/);
  G.goLive(boss, G.seen(G.preview())); assert.equal(setting('invest_on'), '0', 'the next Go live does not start it again');
  assert.equal((await boss.go('/admin/go-live', { do: 'start', key: 'invest_on' })).status, 303); assert.equal(setting('invest_on'), '1');
  for (const u of ['/admin/money', '/admin/investments', '/admin/loans']) { const p = (await boss.go(u)).text; assert.match(p, /href="\/admin\/go-live"/, u); if (u !== '/admin/money') assert.doesNotMatch(p, /name="on"/, u); }
  await boss.go('/admin/money/rules', { on: '1', two_person: '1' }); assert.notEqual(setting('money_on'), '1', 'the money page cannot open deposits');
});
test('everything about a country is on one page', async () => {
  const p = (await boss.go('/admin/countries/DE')).text; for (const x of [/SAMPLE-DE/, /Investments/, /New accounts/, /Its page on the website/]) assert.match(p, x);
  const open = () => !setting('countries_off').split(',').includes('DE'); assert.equal(open(), true); await boss.go('/admin/countries/DE/joining', { open: '0' }); assert.equal(open(), false); await boss.go('/admin/countries/DE/joining', { open: '1' }); assert.equal(open(), true);
  const banned = M.BANNED_AT_START[0]; await boss.go(`/admin/countries/${banned}/joining`, { open: '1' }); assert.equal(M.excluded(banned), true, 'opening registration never lifts a ban');
  assert.equal((await tim.go('/admin/countries')).status, 403); assert.equal((await nell.go('/admin/countries/DE/joining', { open: '0' })).status, 403);
});
test('the customer page shows each person only what their role covers', async () => {
  const id = t.customer({ email: 'cara@example.test', name: 'Cara Customer' }), url = `/admin/customers/${id}`;
  const money = (await max.go(url)).text; assert.match(money, /Withdrawals/); assert.doesNotMatch(money, /Close this account/); assert.doesNotMatch(money, /<h2>Loans<\/h2>/); assert.equal((await max.go(url, { do: 'disable' })).status, 403);
  const care = (await una.go(url)).text; assert.match(care, /Close this account/); assert.doesNotMatch(care, /<h2>Withdrawals<\/h2>/); assert.equal((await tim.go(url)).status, 403); assert.equal((await una.go('/admin/customers/999')).status, 404);
  const p = Crm.addPerson({ name: 'Cara Customer', email: 'cara@example.test', source: 'Referral', line: 'investments', owner: sam.id }); run('UPDATE crm_people SET customer_id=? WHERE id=?', id, p.id);
  assert.match((await boss.go(url)).text, new RegExp(`/admin/crm/people/${p.id}`)); assert.equal((await una.go(`${url}/notes`, { note: 'Prefers email' })).status, 302); assert.match((await una.go(url)).text, /Prefers email/);
});
test('advert spending is one figure: reported by the network before typed in', () => {
  const month = now().slice(0, 7), last = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5), 0)).toISOString().slice(0, 10);
  run('INSERT INTO sales_spend VALUES(?,?,?)', month, 'google_ads', 310); run('INSERT INTO sales_spend VALUES(?,?,?)', month, 'partner', 200);
  assert.deepEqual(spentIn(`${month}-01`, last), { google_ads: { cost: 310, basis: 'typed' }, partner: { cost: 200, basis: 'typed' } });
  const one_ = channelReport([month]).rows.find((x) => x.channel === 'partner').spend, two = channels(period(`${month}-01`, last)).rows.find((x) => x.channel === 'partner').cost; assert.equal(one_, 200); assert.equal(two, 200);
});
test('a webinar, a guide and a newsletter stay tied to the calendar', async () => {
  const w = approved('webinar', 'How plans work'), at = (await wendy.go(`/admin/content/${w}`, { do: 'webinar' })); assert.equal(at.status, 303); const item = C.getItem(w), web = one('SELECT * FROM sales_webinars WHERE id=?', Number(item.ref)); assert.equal(web.title, 'How plans work'); assert.equal(web.status, 'draft'); assert.throws(() => C.setUpWebinar(w, wendy), /already/);
  const starts = `${new Date(Date.now() + 9 * 864e5).toISOString().slice(0, 10)}T10:00`, form = { title: web.title, speaker: 'Dana Example, analyst', about: web.about, minutes: '45', starts };
  assert.match((await boss.go(`/admin/webinars/${web.id}`)).text, /in the content calendar/); assert.equal((await sam.go(`/admin/webinars/${web.id}`, { ...form, do: 'open' })).status, 302); assert.equal(C.getItem(w).state, 'published'); assert.match(C.getItem(w).link, /webinars\/how-plans-work/); assert.equal(C.getItem(w).publish_at, one('SELECT starts FROM sales_webinars WHERE id=?', web.id).starts);
  await assert.rejects(C.takeDown(w, wendy), /under Webinars/); await sam.go(`/admin/webinars/${web.id}/do`, { do: 'cancel', sure: 'on' }); assert.equal(C.getItem(w).state, 'withdrawn');
  const g = approved('guide', 'What a plan is'); C.schedule(g, null, wendy); await C.publishDue(); const a = Number(C.getItem(g).ref); assert.equal(one('SELECT status FROM articles WHERE id=?', a).status, 'published');
  await C.takeDown(g, wendy); assert.equal(one('SELECT status FROM articles WHERE id=?', a).status, 'draft', 'taking it down hides the guide itself'); assert.equal(C.getItem(g).state, 'withdrawn');
  const n = approved('newsletter', 'News for March'); C.schedule(n, null, wendy); await C.publishDue(); const id = Number(C.getItem(n).ref); assert.match((await nell.go(`/admin/content/${n}`)).text, /A draft\. A person sends it/); assert.match((await nell.go(`/admin/newsletters/${id}`)).text, /in the content calendar/);
  await nell.go(`/admin/newsletters/${id}`, { do: 'delete' }); assert.equal(C.getItem(n).ref, null); assert.equal(C.getItem(n).state, 'open');
  run("INSERT INTO newsletters(subject,body,status,send_at,created,updated) VALUES('Sent on its own','x','scheduled',?,?,?)", now(), now(), now()); assert.match((await wendy.go('/admin/content')).text, /Sent on its own/);
});
test('someone who asked us to stop gets no marketing from any list, and can come back to the newsletter only', () => {
  const add = (e, when) => run("INSERT INTO contacts(email,source,created,confirmed) VALUES(?,'site',?,?) ON CONFLICT(email) DO UPDATE SET confirmed=excluded.confirmed", e, when, when), has = (e) => audience().some((x) => x.email === e), old = '2026-01-01T00:00:00.000Z';
  add('a@example.test', old); add('b@example.test', old); assert.ok(has('a@example.test')); suppress('email', 'a@example.test', { reason: 'Asked us to stop', source: 'Email reply' });
  assert.ok(!has('a@example.test')); assert.ok(has('b@example.test')); assert.equal(startSeries('enquiry', 'a@example.test', 'A'), false); assert.equal(startSeries('newsletter', 'a@example.test', 'A'), false);
  add('a@example.test', new Date(Date.now() + 1000).toISOString()); assert.ok(has('a@example.test'), 'they confirmed the newsletter again'); assert.equal(startSeries('enquiry', 'a@example.test', 'A'), false);
});
test('the overview and System health show the same problems', async () => {
  run("INSERT INTO health(key,error,error_at) VALUES('sanctions','The list did not answer',?) ON CONFLICT(key) DO UPDATE SET error=excluded.error", now());
  const bad = parts(boss).filter((x) => !x.ok), [home, state] = [(await boss.go('/admin')).text, (await boss.go('/admin/health')).text]; assert.ok(bad.some((x) => x.name === 'Sanctions lists'));
  for (const x of bad) { assert.ok(home.includes(`${x.name}: `), x.name); assert.ok(state.includes(x.name), x.name); }
});
test('every link in the admin menu opens, and older addresses still lead somewhere', async () => {
  const menu = [...(await boss.go('/admin')).text.matchAll(/<a href="(\/admin\/[\w/-]+)"/g)].map((x) => x[1]); assert.equal(menu.length > 30, true);
  for (const u of new Set(menu)) assert.ok([200, 302, 303].includes((await boss.go(u)).status), u);
  assert.equal((await boss.go('/admin/platform-status')).to, '/admin/go-live');
});
