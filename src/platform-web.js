import { h } from './html.js';
import { card } from './panel.js';
import { setting, one } from './db.js';
import { releaseReview } from './release-review.js';
import { need } from './auth.js';
import { verificationCustomer, verificationAdmin } from './verification-web.js';
import { sources, listsReady } from './sanctions.js';
import { connected, depositsOpen } from './money.js';
import { investOpen } from './invest.js';
import { loansOpen } from './loans.js';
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
  // Show the actual availability of the modules without opening any services.
  admin.get('/platform-status',need('super'),(req,res)=>{
    if(!req.admin?.totp||setting('admin_2fa')==='0')return res.status(403).send('Two-step login required.');
    res.send(show(req,'Platform availability',h`
      ${card('Administrator access',h`<p>Enabled administrators without two-step enrolment: ${one("SELECT count(*) n FROM admins WHERE disabled=0 AND (totp IS NULL OR totp='')").n}</p><p>Unexpired administrator setup links: ${one("SELECT count(*) n FROM tokens WHERE purpose='invite' AND expires>?",Date.now()).n}</p><p>Issuing a replacement link invalidates the previous link for that account.</p>`)}
      ${card('Release checklist',h`<p>These items require production review. This list does not measure live service health.</p><ol>${releaseReview.map(([title,detail])=>h`<li><strong>${title}</strong><p>${detail}</p></li>`)}</ol>`)}
      ${card('Real money services',h`<ul class="list">${[['Deposits',depositsOpen(),'/admin/money'],['Withdrawals to a bank',setting('bank_on')==='1','/admin/money'],['Investments',investOpen(),'/admin/investments'],['Loans',loansOpen(),'/admin/loans']].map(([name,on,url])=>h`<li><a href="${url}">${name}</a><b>${on?'On':'Off'}</b></li>`)}</ul>${!connected()&&h`<p>Deposits need your NOWPayments API key first. <a href="/admin/money">Enter it here</a>.</p>`}`)}
      ${card('Identity and sanctions checks',h`<p>Open to every customer. <a href="/admin/verification">Identity checks</a> and <a href="/admin/compliance">sanctions and payments</a>. Official lists: ${listsReady()?'up to date':`waiting for ${sources().filter(s=>!s.fetched||s.error).map(s=>s.name).join(', ')||'a new copy'}`}.</p>`)}
    `));
  });
  verificationAdmin(admin,show);
}
