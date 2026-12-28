import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './sales-helper.js';
const t = await start('roles'), { ROLES, access } = await import('../src/staff-roles.js'), { PERMS } = await import('../src/defaults.js');
after(() => t.stop());
const boss = t.staff('Boss', [], 'super'), saved = (email) => t.one('SELECT * FROM admins WHERE email=?', email);
const PAGES = { sales: '/admin/crm/deals', sales_manage: '/admin/leads/costs', tickets: '/admin/replies', customers: '/admin/customers', content: '/admin/pages', ads: '/admin/adverts', money: '/admin/money', loans: '/admin/loans', fraud: '/admin/fraud', rules: '/admin/licences', settings: '/admin/settings', audit: '/admin/activity', kyc_review: '/admin/verification', super: '/admin/team' };
// Compliance reads the adverts, because it approves their words.
const SEES = { compliance: ['ads'] };

test('named roles use permissions that exist, and none opens identity documents', () => {
  for (const r of Object.values(ROLES)) for (const p of r.perms || []) assert.ok(p in PERMS && p !== 'kyc_review', p);
});
test('a super admin adds sales staff, who get only what the role gives', async () => {
  const page = await boss.go('/admin/team'); assert.match(page.text, /<option value="sales"[^>]*>Sales staff/); assert.match(page.text, /Add a team member/);
  await boss.go('/admin/team', { do: 'add', name: 'Sal', email: 'sal@example.test', role: 'sales', perms: ['money', 'settings', 'kyc_review'] });
  const a = saved('sal@example.test'); assert.equal(a.role, 'sales'); assert.deepEqual(JSON.parse(a.perms), ['sales'], 'ticks sent along are ignored');
  await boss.go('/admin/team', { do: 'save', id: a.id, role: 'support' }); assert.deepEqual(JSON.parse(saved('sal@example.test').perms), ROLES.support.perms);
  await boss.go('/admin/team', { do: 'save', id: a.id, role: 'admin', perms: ['audit', 'nothing'] }); assert.deepEqual(JSON.parse(saved('sal@example.test').perms), ['audit']);
});
test('an unknown role never gives more than the ticks', () => {
  for (const r of ['owner', 'constructor', '', undefined]) assert.deepEqual(access(r, 'sales'), { role: 'admin', perms: ['sales'] });
});
for (const [key, r] of Object.entries(ROLES).filter(([, x]) => x.perms)) test(`${r.name}: opens its own pages, is refused the others, and cannot change the team`, async () => {
  const p = t.staff(`role-${key}`, r.perms, key), home = await p.go('/admin'); assert.equal(home.status, 200); assert.ok(home.text.includes(r.name)); assert.match((await p.go('/admin/me')).text, new RegExp(r.name));
  for (const [perm, url] of Object.entries(PAGES)) assert.equal((await p.go(url)).status, r.perms.includes(perm) || SEES[key]?.includes(perm) ? 200 : 403, url);
  assert.equal((await p.go('/admin/team', { do: 'add', name: 'X', email: `x-${key}@example.test`, role: 'super' })).status, 403); assert.equal(saved(`x-${key}@example.test`), undefined);
});
