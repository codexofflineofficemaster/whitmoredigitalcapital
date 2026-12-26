// What to check before opening. Shown on Platform availability. It switches nothing on.
export const releaseReview = [
  ["Release engineering","Verify clean installs and upgrades, CI, dependency and secret scans, backup restoration and rollback."],
  ["Ledger and statements","Reconcile balances, fees, reversals and exceptions to independent records. Check precision, isolation and concurrent posting."],
  ["Deposits and custody","Make one small real deposit and withdrawal. Check the address, the exact credit, a repeated message, and the company wallet against the books."],
  ["Investments","Verify eligibility, agreements, allocation, valuations, actual gains and losses, expenses, maturity and redemption."],
  ["Withdrawals","Verify limits, holds, approvals, payout confirmation, failed transfers and reversals."],
  ["Loans","Review applications, collateral, offers, disbursement, repayment schedules, delinquency and closure."],
  ["Documents","Verify signed versions, signer consent, expiry, retention and private customer downloads."],
  ["Identity and compliance","Identity checks for people and companies are open. Review the policy, evidence privacy, screening, escalation, country eligibility, monitoring and disclosures."],
  ["Operations","Verify scheduled jobs, retries, alerts, manual replay and customer notifications after confirmed events."],
  ["Customer and staff tools","Verify portfolio, activity, statements, tax records, document access, staff queues and role restrictions."],
  ["Launch and support","Review public claims, country pages, search reporting, outreach consent, booking, complaints, status reporting, security testing, incident response and release approval."],
];
