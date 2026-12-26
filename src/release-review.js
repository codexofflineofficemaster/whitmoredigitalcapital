// Static review scope from docs/phase-2-execution.md. No activation controls.
export const releaseReview = [
  ["Release engineering","Verify clean installs and upgrades, CI, dependency and secret scans, backup restoration and rollback."],
  ["Ledger and statements","Reconcile balances, fees, reversals and exceptions to independent records. Check precision, isolation and concurrent posting."],
  ["Deposits and custody","Payment review is read-only. Customer checkout, network selection, QR instructions, authenticated settlement, duplicate handling and reconciliation remain closed."],
  ["Investments","Verify eligibility, agreements, allocation, valuations, actual gains and losses, expenses, maturity and redemption."],
  ["Withdrawals","Verify limits, holds, approvals, payout confirmation, failed transfers and reversals."],
  ["Loans","Review applications, collateral, offers, disbursement, repayment schedules, delinquency and closure."],
  ["Documents","Verify signed versions, signer consent, expiry, retention and private customer downloads."],
  ["Identity and compliance","Identity checks for people and companies are open. Review the policy, evidence privacy, screening, escalation, country eligibility, monitoring and disclosures."],
  ["Operations","Verify scheduled jobs, retries, alerts, manual replay and customer notifications after confirmed events."],
  ["Customer and staff tools","Verify portfolio, activity, statements, tax records, document access, staff queues and role restrictions."],
  ["Launch and support","Review public claims, country pages, search reporting, outreach consent, booking, complaints, status reporting, security testing, incident response and release approval."],
];
