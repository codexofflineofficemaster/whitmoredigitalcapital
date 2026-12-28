/** The roles a team member can have. A named role always gives exactly its own permissions (see PERMS in defaults.js).
 * 'admin' uses the ticks on the Team page, and 'super' has everything. No named role opens identity documents: that needs its own tick. */
import { PERMS } from './defaults.js';

export const ROLES = {
  sales: { name: 'Sales staff', perms: ['sales'], can: 'Their own deals and the shared queue, finding new customers, sales conversations in the inbox, meetings, webinars and reviews' },
  sales_manager: { name: 'Sales manager', perms: ['sales', 'sales_manage'], can: 'Everything sales staff have, for every deal, and assigning, connecting lead services and their limits, imports and exports' },
  support: { name: 'Support staff', perms: ['tickets', 'customers'], can: 'The inbox, live chat, complaints, saved replies and customer accounts' },
  marketing: { name: 'Marketing staff', perms: ['content', 'ads'], can: 'Website pages, articles, the content calendar, and adverts with their spending limits (real money). No private conversations' },
  finance: { name: 'Finance staff', perms: ['money', 'loans', 'fraud'], can: 'Deposits, withdrawals, investments and loans (real money), fraud alerts, and those parts of a customer page' },
  compliance: { name: 'Compliance staff', perms: ['rules'], can: 'Licences, legal approvals, wording, consent and the outreach log, and reading adverts to approve their words. Identity documents need the Admin role with that box ticked' },
  admin: { name: 'Admin', can: 'Only what you tick' },
  super: { name: 'Super admin', can: 'Everything, and the team itself. Identity documents still need their own tick' },
};
export const roleName = (a) => (Object.hasOwn(ROLES, a.role) ? ROLES[a.role].name : ROLES.admin.name);
/** What a form may save: a role that exists, and its permissions. Ticks count only for the two admin roles. */
export function access(role, ticks) {
  const key = Object.hasOwn(ROLES, role) ? role : 'admin';
  return { role: key, perms: ROLES[key].perms || [ticks || []].flat().filter((p) => Object.hasOwn(PERMS, p)) };
}
