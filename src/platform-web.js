import express from 'express';
import QRCode from 'qrcode';
import { h } from './html.js';
import { card } from './panel.js';
import { note, asset } from './views.js';
import { audit, setting, one } from './db.js';
import { releaseReview } from './release-review.js';
import { SITE_URL } from './env.js';
import { limit, need } from './auth.js';
import { sandboxEnabled } from './platform-ledger.js';
import { testEnvironment } from './nowpayments-test.js';
import { verificationCustomer, verificationAdmin } from './verification-web.js';
import { sources, listsReady } from './sanctions.js';
import { customerProducts, adminProducts } from './sandbox-products-web.js';
import { customerDocuments, adminDocuments } from './sandbox-documents-web.js';
import { customerWallet, adminWallet } from './sandbox-wallet-web.js';
import { customerReports, adminReports } from './sandbox-reports-web.js';
import { customerCompany, adminCompany } from './sandbox-company-web.js';
import { adminCRM } from './sandbox-crm-web.js';
import { moneyAdmin } from './money-web.js';
import { adminProviderTest } from './nowpayments-test-web.js';

export function platformCustomer(account,tabs) {
  customerProducts(account,tabs);
  customerDocuments(account,tabs);
  customerWallet(account,tabs);
  customerReports(account,tabs);
  customerCompany(account,tabs);
  verificationCustomer(account,tabs);
}
export function platformAdmin(admin,show) {
  moneyAdmin(admin,show);
  adminProducts(admin,show);
  adminDocuments(admin,show);
  adminWallet(admin,show);
  adminReports(admin,show);
  adminCompany(admin,show);
  adminCRM(admin,show);
  adminProviderTest(admin,show);
  // Show the actual availability of the modules without opening any services.
  admin.get('/platform-status',need('super'),(req,res)=>{
    if(!req.admin?.totp||setting('admin_2fa')==='0')return res.status(403).send('Two-step login required.');
    const sandbox=sandboxEnabled();
    const modules=[
      ['Crypto wallet and reconciliation','/admin/sandbox'],
      ['Investment and loan review','/admin/sandbox/products'],
      ['Documents and agreements','/admin/sandbox/documents'],
      ['Statements and reconciliation','/admin/sandbox/reconciliation'],
      ['Company verification','/admin/sandbox/company'],
      ['Outreach rehearsal','/admin/sandbox/crm']
    ];
    res.send(show(req,'Platform availability',h`
      ${card('Administrator access',h`<p>Enabled administrators without two-step enrolment: ${one("SELECT count(*) n FROM admins WHERE disabled=0 AND (totp IS NULL OR totp='')").n}</p><p>Unexpired administrator setup links: ${one("SELECT count(*) n FROM tokens WHERE purpose='invite' AND expires>?",Date.now()).n}</p><p>Issuing a replacement link invalidates the previous link for that account.</p>`)}
      ${card('Release checklist',h`<p>These items require production review. This list does not measure live service health.</p><ol>${releaseReview.map(([title,detail])=>h`<li><strong>${title}</strong><p>${detail}</p></li>`)}</ol>`)}
      ${card('Payment gateway',h`<p>Official NOWPayments test API: ${testEnvironment()?h`<a href="/admin/sandbox/nowpayments">Configure or run provider tests</a>`:'Unavailable on this instance'}. Live payment collection is disabled.</p>`)}
      ${card('Identity and sanctions checks',h`<p>Open to every customer. <a href="/admin/verification">Identity checks</a> and <a href="/admin/compliance">sanctions and payments</a>. Official lists: ${listsReady()?'up to date':`waiting for ${sources().filter(s=>!s.fetched||s.error).map(s=>s.name).join(', ')||'a new copy'}`}.</p>`)}
      ${card('Development modules',h`<ul class="list">${modules.map(([name,url])=>h`<li><strong>${name}</strong><p>${sandbox?h`<a href="${url}">Open internal rehearsal</a> (fictional records only)`:'Not open on this site. Internal development workflow only.'}</p></li>`)}</ul>`)}
      ${card('Customer access',h`<p>Customer deposits, withdrawals and investment services are switched on under <a href="/admin/money">Deposits and withdrawals</a>. Investments and loans are not open.</p>`)}
    `));
  });
  verificationAdmin(admin,show);
}
