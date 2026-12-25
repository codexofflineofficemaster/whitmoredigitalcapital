# Phase 2 execution plan

**Project:** Whitmore Digital Capital  
**Baseline:** `main` at `e8568e31ed2588d758250f620fb18384f1dc2287`  
**Working branch:** `work/platform-completion`  
**Source roadmap:** `whitmore-build-plan.pdf`, prepared 25 December 2026  
**Status:** Phase 2 engineering is authorised to proceed by the project owner. The owner reports that the legal team's licensing checks are complete. This document does not independently certify licences, permissions, custody, insurance, or the legal availability of any product in any country.

## Delivery principle

Build the platform as one integrated release programme, but deliver it in testable, reviewable slices. Keep `main` unchanged until a complete slice passes review. Do not activate real-money flows merely because code exists: production activation is a separate, explicit release gate.

The current application is a Node.js 22+ / Express 5 service backed by SQLite. Its existing customer, admin, authentication, messaging, email, audit, and content systems should be extended rather than replaced. Database changes must be additive, idempotent migrations appended to `STEPS` in `src/db.js`.

## Workstreams and order

### 0. Baseline and release engineering
- Record the current main commit and preserve it as the rollback point.
- Run the complete existing test suite in a reproducible Node 22.13+ environment.
- Add CI for supported Node versions, tests, dependency and secret scanning, and build/deploy checks.
- Add a staging environment and documented backup/restore rehearsal.
- Establish a release checklist and migration/rollback procedure.

**Acceptance:** clean install and upgrade both pass; all existing tests pass; CI is green; backup restoration is demonstrated on a non-production copy.

### 1. Financial ledger foundation
- Introduce an immutable, append-only, double-entry ledger with per-asset balancing and idempotency keys.
- Store fiat in integer minor units and digital assets in integer atomic units; never use floating-point values for money.
- Separate customer liabilities, platform/custody control accounts, fees, investment pools, loan receivables, and suspense/reconciliation accounts.
- Make every posting atomic; record source, actor, external reference, timestamp, and reversal linkage.
- Never edit or delete a posted financial entry. Correct mistakes with compensating entries.
- Add reconciliation reports and exception queues before connecting external payment rails.

**Acceptance:** tests prove balanced postings, idempotent retries, concurrency safety, immutable history, exact precision, reversals, and account isolation.

### 2. Deposits and wallet operations
- Add provider-neutral deposit intents and address/payment instructions only after the chosen provider and custody model are configured.
- Verify provider callbacks cryptographically; deduplicate events; confirm network, asset, amount, confirmations, and destination.
- Credit customer balances only after verified settlement and reconciliation.
- Keep pending, confirmed, rejected, expired, and under-review states distinct.
- Do not expose private keys or signing authority to the web application.

**Acceptance:** sandbox end-to-end deposit tests, replay/tamper tests, wrong-network and underpayment tests, and ledger reconciliation all pass.

### 3. Investments and performance accounting
- Add subscription/application, suitability/eligibility gates, signed agreement version, funding, allocation, holding, maturity, redemption, and closure lifecycles.
- Calculate unit balances and net performance from recorded transactions, actual valuations, realised/unrealised gains and losses, and allocated expenses.
- Apply fees transparently and consistently; publish negative periods as well as positive ones.
- Make fixed-term maturity and early-exit rules explicit and auditable.
- Do not calculate or display projected or guaranteed returns as actual results.

**Acceptance:** independent test fixtures reconcile every customer holding to the pool and general ledger; statements match ledger balances exactly.

### 4. Withdrawals and payment approvals
- Add customer withdrawal requests, risk/eligibility checks, holds, staff review, dual approval for configured thresholds, payout submission, provider confirmation, and failure/reversal handling.
- Enforce limits, cooling-off rules, allowlists, and segregation of duties.
- A staff approval must not itself be treated as proof that funds were paid.
- Notify customers only from verified state transitions.

**Acceptance:** no single actor can request and approve their own restricted payout; duplicate callbacks cannot double-pay; all failures reconcile.

### 5. Loans end to end
- Add applications, identity/business checks, document collection, human decisioning, collateral valuation, loan offer, electronic agreement, collateral receipt, disbursement, repayment schedule, delinquency, margin/loan-health monitoring, liquidation review, and closure.
- AI may summarise or recommend; it must not autonomously approve, reject, liquidate, or move customer assets.
- Any collateral movement or liquidation requires the approved custody workflow and auditable human controls.

**Acceptance:** full test lifecycle, missed-payment and price-shock scenarios, and reconciliation of principal, interest, fees, collateral, and repayments.

### 6. Customer documents and electronic signing
- Create versioned templates for account agreements, risk disclosures, investment subscriptions, fixed terms, loan agreements, and notices.
- Capture the exact document version, signer identity/authentication evidence, consent, timestamps, and tamper-evident document hash.
- Store signed copies in a per-customer library with access controls and export support.
- Use a signing provider only after the provider and retention requirements are selected.

**Acceptance:** signatures are bound to the exact version presented; audit evidence and customer downloads are available; revoked/expired documents cannot be mistaken for current agreements.

### 7. Identity, sanctions, compliance, and disclosures
- Integrate an approved identity/KYC and sanctions provider after vendor selection.
- Maintain review states, evidence references, screening timestamps, escalation, rescreening, and audit history.
- Apply transaction monitoring and country/product eligibility at onboarding and before relevant transactions.
- Add a verified regulatory/company disclosure area, custody details, auditor details, complaint handling, and evidence-backed statements.
- Keep sensitive identity documents out of AI prompts and general support tooling.

**Acceptance:** test cases cover pass, fail, pending, false positive, expired evidence, rescreen, restricted country, and manual escalation.

### 8. Automated operations
- Build durable jobs with retries, idempotency, dead-letter handling, alerting, and manual replay.
- Automate documents and notifications only from committed business events.
- Add scheduled reconciliations, maturity processing, repayment reminders, and approved payment orchestration.
- Keep marketing automation separate from financial transaction workflows and require consent.

**Acceptance:** jobs survive restarts, duplicate delivery is harmless, and every action is traceable to an event and actor.

### 9. Customer and staff experience
- Replace placeholder zeros and disabled controls only when backed by real ledger data and enabled product states.
- Add portfolio, activity, statements, tax records, deposits, withdrawals, investment detail, loan detail, and document library.
- Add admin queues for deposits, withdrawals, investment operations, loan reviews, identity exceptions, and reconciliations.
- Enforce least-privilege permissions and dual-control workflows.

**Acceptance:** customer pages show only that customer's ledger-backed data; staff views enforce role and assignment rules.

### 10. Marketing, search, support, and launch readiness
- Complete country pages, expert-reviewed articles, question-and-answer pages, trusted directories, and monthly search reporting.
- Add enquiry tracking, reminders, call booking, welcome journeys, webinars, and channel attribution.
- Complete independent penetration testing, fraud monitoring, off-site backup and restore, support hours, complaint process, public status page, and full test-money rehearsal.
- Release gradually with monitoring, rollback, and an explicit go-live approval.

**Acceptance:** independent security findings are resolved or formally risk-accepted; restore and incident drills pass; end-to-end rehearsal is signed off.

## External decisions and access needed before live integrations

Engineering can proceed on provider-neutral ledger, lifecycle, and test infrastructure. Live integrations must wait for confirmed choices and test credentials for:
1. Deposit/payment provider and supported chains/assets.
2. Custodian and the exact custody/control model (including who can sign and how dual approval works).
3. Withdrawal/payout provider and supported fiat/crypto rails.
4. Identity/KYC and sanctions screening provider.
5. Electronic-signature provider.
6. Accounting/reporting requirements, supported legal entities, operating countries, product permissions, and the approved public disclosure text.
7. Staging and production environment access, with secrets supplied through the deployment secret store—not chat or source control.

## Non-negotiable engineering controls

- No real customer funds or private keys in development or test.
- No fabricated balances, returns, reserves, insurance, licences, or custody claims.
- No float arithmetic for money.
- No silent edits to posted ledger records.
- No payment, investment, loan approval, collateral release, or liquidation solely on an AI decision.
- No single-person bypass of required dual approval.
- Every external event is authenticated, deduplicated, logged, and reconciled.
- Keep the existing public “not open yet” state until the full launch checklist is approved.
- Do not deploy directly from this working branch to production.

## First implementation slice

Start with the baseline test/CI gap review and the financial ledger foundation. These are prerequisites for deposits, investments, withdrawals, loans, statements, and reliable automation. The ledger is the system of record; customer screens and provider integrations must be projections/adapters around it, never independent sources of balance truth.
