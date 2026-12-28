import test from 'node:test';
import assert from 'node:assert/strict';
import { MENU } from '../src/admin-menu.js';
import { start } from './sales-helper.js';

const t = await start('menu');
// Loaded after start(), which chooses the throwaway database.
const { panel } = await import('../src/panel.js');
test.after(() => t.stop());
const GROUPS = [['', [['/x', 'Overview', 'home']]], ['Support', [['/x/chat', 'Live chat', 'chat', 2], ['/x/tickets', 'Tickets', 'ticket', 3]]], ['Sales', [['/x/crm', 'Customer records', 'people', 0]]], ['Hidden', []]];
const page = (path, kind) => panel({ baseUrl: '', path, method: 'GET', query: {}, headers: {} }, { title: 'T', groups: GROUPS, user: { name: 'A B', note: '' }, logout: '/out', body: '', kind, exact: ['/x'] });
const group = (html, name) => html.match(new RegExp(`<details data-group="${name}"\\s*(open)?\\s*>(.*?)</details>`, 's'));

test('only the admin group in use starts open, and a closed group shows what is waiting', () => {
  const html = page('/x/crm/people', 'admin');
  assert.equal(group(html, 'Sales')[1], 'open'); assert.equal(group(html, 'Support')[1], undefined);
  assert.match(group(html, 'Support')[2], /<summary><h2>Support<\/h2><b class="count">5<\/b><\/summary>/);
  assert.match(group(html, 'Sales')[2], /<summary><h2>Sales<\/h2><\/summary>/);
  assert.equal(group(html, 'Hidden'), null, 'a group with no links is left out');
  assert.ok(html.indexOf('href="/x"') < html.indexOf('<details data-group'), 'the overview stays outside the groups');
});
test('only the closest link is marked, and the top of the page says where it is', () => {
  const groups = [['', [['/x', 'Overview', 'home']]], ['Calls', [['/x/phone', 'Calls', 'chat', 0, 'sms'], ['/x/phone/settings', 'Phone settings', 'gear']]]];
  const at = (path) => panel({ baseUrl: '', path, method: 'GET', query: {}, headers: {} }, { title: 'T', groups, user: { name: 'A B', note: '' }, logout: '/out', body: '', kind: 'admin', exact: ['/x'] });
  const html = at('/x/phone/settings'); assert.equal(html.match(/ aria-current="page"/g).length, 1); assert.match(html, /href="\/x\/phone\/settings" aria-current/);
  assert.match(html, /<div class="where"><p>Calls<\/p><h1>T/); assert.match(at('/x/phone/12'), /<p>Calls \/ <a href="\/x\/phone">Calls<\/a><\/p>/); assert.match(html, /data-find="sms"/);
});
test('customers get folding groups that start open, without the admin tools', () => {
  const html = page('/x/crm', 'client');
  assert.equal(group(html, 'Sales')[1], 'open'); assert.equal(group(html, 'Support')[1], 'open'); assert.doesNotMatch(html, /find-page|id="pin"/);
});
test('every page is in the admin menu once, in a group that is not too long', () => {
  const all = MENU.flatMap(([, l]) => l.map(([u]) => u)); assert.equal(new Set(all).size, all.length);
  for (const [name, l] of MENU) assert.ok(l.length <= 9, `${name} has ${l.length} links`);
});
test('the admin menu opens the group in use, and every link in it works', async () => {
  const { go } = t.staff('menu-all', ['kyc_review'], 'super'), { text } = await go('/admin/settings');
  assert.equal(group(text, 'Settings')[1], 'open'); assert.equal(group(text, 'Sales')[1], undefined); assert.match(text, /src="\/rail\.js/);
  for (const [, l] of MENU) for (const [u] of l) assert.equal((await go(u)).status, 200, u);
});
test('someone sees only the pages they may open', async () => {
  const { text } = await t.staff('menu-tickets', ['tickets']).go('/admin');
  assert.match(group(text, 'Conversations')[2], /\/admin\/tickets/); assert.equal(group(text, 'Money and products'), null); assert.doesNotMatch(text, /href="\/admin\/team"/);
});
