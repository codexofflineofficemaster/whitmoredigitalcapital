/** Steps to go live: what counts as done, who may sign, and that the website cannot open before the needed steps are finished. Everything here is invented. */
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { start, licence } from './sales-helper.js';
const t = await start('launch', { gate: true }), { run, now, setSetting, one } = t, L = await import('../src/launch.js'), G = await import('../src/go-live.js'), M = await import('../src/markets.js');
const boss = t.staff('Bea', [], 'super'), ruth = t.staff('Ruth', ['rules'], 'compliance'), sam = t.staff('Sam', ['sales'], 'sales'), wendy = t.staff('Wendy', ['content', 'ads'], 'marketing');
after(t.stop);
const at = (key) => L.look(L.STEPS.find((s) => s.key === key)), day = now().slice(0, 10), signing = (key, o = {}) => ({ do: 'sign', person: 'Dana Example, lawyer', proof: 'Letter of 3 May, in the safe', day, sure: '1', seen: L.seen(L.STEPS.find((s) => s.key === key)), ...o });
const well = (key) => run('INSERT INTO health(key,ok_at) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET ok_at=excluded.ok_at,error=NULL', key, now());

test('every step is complete, and its page opens', async () => {
  assert.equal(new Set(L.STEPS.map((s) => s.key)).size, L.STEPS.length); run("UPDATE admins SET perms='[\"kyc_review\"]' WHERE id=?", boss.id);
  for (const s of L.STEPS) { assert.ok(s.title && s.why && s.do.length && L.WHO[s.who] && L.STAGES[s.stage] && ['check', 'record', 'word'].includes(s.how), s.key); assert.equal(typeof s.done === 'function', s.how !== 'word', s.key); assert.equal((await boss.go(s.url.split('#')[0])).status, 200, `${s.key} ${s.url}`); }
  run("UPDATE admins SET perms='[]' WHERE id=?", boss.id);
});
test('people see the list only when they work on it, and links only to pages they may open', async () => {
  assert.equal((await sam.go('/admin/launch')).status, 403); assert.equal((await sam.go('/admin/launch/figures', signing('figures'))).status, 403);
  for (const p of [boss, ruth, wendy]) { const r = await p.go('/admin/launch?show=all'); assert.equal(r.status, 200); for (const u of new Set([...r.text.matchAll(/class="btn small[^"]*" href="(\/admin[^"#]*)/g)].map((x) => x[1]))) assert.equal((await p.go(u)).status, 200, `${p.name} ${u}`); }
  assert.match((await boss.go('/admin')).text, /needed steps are done/); assert.doesNotMatch((await sam.go('/admin')).text, /needed steps are done/);
});
test('the retired licence and lawyer section is absent from the checklist and launch requirements', async () => {
  const removed = ['licences', 'licences-real', 'licences-shown', 'closed-countries', 'legal-pages', 'agreements', 'aml-officer', 'country-pages'];
  assert.equal(Object.hasOwn(L.STAGES, 'law'), false);
  assert.equal(L.list().some((step) => removed.includes(step.key)), false);
  for (const url of ['/admin/launch', '/admin/launch?show=all']) {
    const page = await boss.go(url);
    assert.equal(page.status, 200);
    assert.doesNotMatch(page.text, /Licences and the lawyer/);
    for (const key of removed) assert.ok(!page.text.includes(`id="${key}"`), key);
  }
  assert.equal((await boss.go('/admin/launch/legal-pages', { do: 'sign' })).status, 404);
});
test('one authorized admin satisfies both money and loan staffing in single-person mode', async () => {
  const previous = t.setting('money_two_person');
  try {
    setSetting('money_two_person', '1');
    assert.equal(at('two-money').done, false);
    setSetting('money_two_person', '0');
    assert.equal(at('two-money').done, true);
    assert.doesNotMatch((await boss.go('/admin/launch')).text, /id="two-money"/);
    run('UPDATE admins SET disabled=1 WHERE id=?', boss.id);
    assert.equal(at('two-money').done, false);
  } finally {
    run('UPDATE admins SET disabled=0 WHERE id=?', boss.id);
    setSetting('money_two_person', previous);
  }
});
test('the NOWPayments written acceptance form is retired without removing payment setup', async () => {
  for (const url of ['/admin/launch', '/admin/launch?show=all']) {
    const page = await boss.go(url);
    assert.equal(page.status, 200);
    assert.doesNotMatch(page.text, /payments-yes|Ask NOWPayments to accept your business in writing/);
    if (url.includes('show=all')) {
      assert.match(page.text, /id="payments"/);
      assert.match(page.text, /id="wallet"/);
    }
  }
  assert.equal((await boss.go('/admin/launch/payments-yes', { do: 'sign' })).status, 404);
});
test('a step follows its own record, and says that a person entered it', async () => {
  assert.equal(at('legal-name').done, false); setSetting('legal_name', 'Sample Holdings'); assert.equal(at('legal-name').done, true);
  const p = (await boss.go('/admin/launch?show=all')).text; assert.match(p, /Filled in\. The site cannot tell whether it is right/);
  assert.doesNotMatch((await boss.go('/admin/launch')).text, /id="legal-name"/, 'the short list leaves out what is done');
  setSetting('smtp_host', 'mail.example.test'); setSetting('smtp_from', 'a@example.test'); assert.equal(at('email').done, false, 'set up is not the same as working'); well('mail'); assert.equal(at('email').done, true);
});
test('someone signs for work done elsewhere, and it opens again when the figures change', async () => {
  const url = '/admin/launch/figures'; assert.equal((await wendy.go(url, signing('figures'))).status, 403); assert.equal(at('figures').done, false);
  for (const o of [{ person: '' }, { proof: 'x' }, { day: '2999-01-01' }, { day: 'soon' }, { sure: '' }]) assert.equal((await boss.go(url, signing('figures', o))).status, 400, JSON.stringify(o));
  assert.match((await boss.go(url, signing('figures', { sure: '' }))).text, /Letter of 3 May/, 'nothing has to be typed twice');
  assert.equal((await boss.go(url, signing('figures'))).status, 303); assert.equal(at('figures').done, true);
  const p = (await boss.go('/admin/launch?show=all')).text; assert.match(p, /Signed by Bea\. Done by Dana Example, lawyer/); assert.match(p.split('id="figures"')[1].split('</summary>')[0], /^(?!.*Checked by the site)/s);
  const old = signing('figures'); setSetting('loan_fee', '3.125'); assert.equal(at('figures').done, false); assert.equal(at('figures').again, true); assert.equal((await boss.go(url, old)).status, 409, 'they had read the old figures');
  assert.equal((await boss.go(url, signing('figures'))).status, 303); assert.equal((await boss.go(url, { do: 'undo' })).status, 303); assert.equal(at('figures').done, false); assert.throws(() => run('DELETE FROM launch_signs'), /immutable/);
  assert.equal((await boss.go('/admin/launch/legal-name', signing('figures'))).status, 400, 'nobody can sign for what the site reads itself'); assert.equal((await boss.go('/admin/launch/nothing', { do: 'undo' })).status, 404);
});
test('a service that nobody has a licence for asks for nothing', () => {
  assert.equal(at('loan-rates').must, true); M.recordLicence(M.readLicence(licence('DE', ['investments'])).value, ruth);
  assert.equal(at('loan-rates').must, false); assert.equal(at('payments').must, false); assert.equal(at('returns').must, true);
});
test('Go live stays closed until every needed step is done, and then opens', async () => {
  const code = () => G.seen(G.preview()); assert.throws(() => G.goLive(boss, code()), /not finished yet/);
  const page = (await boss.go('/admin/go-live?confirm=1')).text; assert.match(page, /left before the website can open/); assert.doesNotMatch(page, /Confirm and go live/); assert.equal((await boss.go('/admin/go-live', { do: 'live', sure: '1', seen: code() })).status, 409); assert.equal(one('SELECT count(*) n FROM market_services').n, 0);
  run("INSERT INTO proof_items(kind,data,status,published,created,updated) VALUES('company',?,'published',?,?,?)", JSON.stringify({ registered_name: 'Sample Holdings', number: '1', country: 'Germany', address: 'x' }), now(), now(), now());
  for (const [k, v] of Object.entries({ postal_address: '1 Sample Street', alert_email: 'a@example.test', imap_host: 'mail.example.test', turnstile_on: '1', turnstile_site: 'x', turnstile_secret: 'x', support_hours: JSON.stringify({ tz: 'UTC', days: { 1: ['09:00', '17:00'] }, closed: [] }), offsite_bucket: 'b', offsite_secret: 's', offsite_code_ok: '1', offsite_on: '1' })) setSetting(k, v);
  well('inbox'); for (const kind of ['copy', 'test']) run("INSERT INTO backup_runs(kind,status,started) VALUES(?,'ok',?)", kind, now()); for (const k of ['ofac', 'uk', 'eu', 'un']) run('INSERT INTO sanctions_sources(key,tried,fetched) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET fetched=excluded.fetched', k, now(), now());
  run("UPDATE admins SET perms='[\"kyc_review\"]' WHERE id=?", boss.id); run("UPDATE plans SET data=json_set(data,'$.rate','5') WHERE kind='fixed'");
  for (const s of L.STEPS.filter((x) => x.how === 'word' && x.must)) if (at(s.key).must && !at(s.key).done) assert.equal((await boss.go(`/admin/launch/${s.key}`, signing(s.key))).status, 303, s.key);
  assert.deepEqual(L.left().map((s) => s.key), []); assert.match((await boss.go('/admin/launch')).text, /Everything needed is done/); assert.match((await boss.go('/admin/go-live?confirm=1')).text, /Confirm and go live/);
  assert.equal((await boss.go('/admin/go-live', { do: 'live', sure: '1', seen: code() })).status, 303); assert.equal(M.serviceOpen('investments', 'DE').allowed, true); assert.doesNotMatch((await boss.go('/admin')).text, /needed steps are done/);
  M.recordLicence(M.readLicence(licence('FR', ['investments'])).value, ruth); G.goLive(boss, code()); assert.equal(M.serviceOpen('investments', 'FR').allowed, true, 'what is open can be brought up to date');
  G.closeAll(boss); assert.deepEqual(G.stepsLeft(), []); G.goLive(boss, code());
  assert.equal(M.serviceOpen('loans', 'DE').allowed, false);
  assert.equal(M.serviceOpen('investments', 'IT').allowed, false);
});
test('the retired outreach tasks are absent from both checklists', async () => {
  assert.ok(!L.STEPS.some((step) => ['outreach-licence', 'outreach-rule'].includes(step.key)));
  for (const url of ['/admin/launch', '/admin/launch?show=all', '/admin/start']) {
    const page = await boss.go(url);
    assert.equal(page.status, 200);
    assert.doesNotMatch(page.text, /Enter the licences for writing to people|Write down what the lawyer allows|Show the licences on the website/);
    if (url === '/admin/launch?show=all') assert.match(page.text, /Set up the free lead sources/);
  }
});
test('the start page for sales uses the same steps', async () => { const p = (await boss.go('/admin/start')).text; assert.match(p, /Have one email approved/); assert.match(p, /Press Go live/); assert.equal(L.salesSteps().length, 5); });
