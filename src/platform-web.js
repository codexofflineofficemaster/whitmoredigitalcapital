/** Brings together the pages for identity checks, money, investments and loans. */
import { verificationCustomer, verificationAdmin } from './verification-web.js';
import { moneyAdmin } from './money-web.js';
import { investAdmin } from './invest-web.js';
import { loanAdmin } from './loans-web.js';

export function platformCustomer(account,tabs) {
  verificationCustomer(account,tabs);
}
export function platformAdmin(admin,show) {
  moneyAdmin(admin,show);
  investAdmin(admin,show);
  loanAdmin(admin,show);
  verificationAdmin(admin,show);
}
