# Whitmore Sandbox Rehearsal Checklist

**Non-production only.** All identities, documents, balances, wallet references, company owners, screening outcomes, lead fixtures, and financial results used here are fictional. Never paste xpubs, recovery phrases, private keys, actual addresses, real identity documents, provider credentials, or real customer/contact information. There is no connector to a payment service, no deploy action, and no way to send, receive or broadcast cryptocurrency from these workflows.

## Acceptance scenarios

| Workstream | Rehearsal delivered | Gate / limitation |
|---|---|---|
| Wallet availability | Admin creates disabled fixture for a broad wallet family and one of nine asset/network pairs; enabling exposes that option to authenticated test customers. | No real wallet compatibility validation, xpub parsing, address creation, API signup or credential intake. |
| Identity | Synthetic image upload, phone QR handoff, encrypted revisions, explicit legal approval and reopening for rescreen. | Manual review only; not OCR, barcode decoding, liveness or actual sanctions sourcing. |
| Deposit | Internal fictional reference; observe, confirm, reject wrong-network/underpayment/overpayment or simulate expiry; distinct staff approval and settlement. | No real transaction identifiers or externally supplied callback. |
| Withdrawal | Reserve exact fictional amount; distinct staff approve and then record fictional payout outcome; settle or release failed hold. | No payout destination or signing capability. |
| Reversal | Report post-settlement fictional reversal, propose, second reviewer posts compensating journal. | Insufficient available test balance remains an exception; never force negative balances. |
| Ledger | Per-asset smallest-unit integer arithmetic, append-only posted lines, request idempotency, hold reconciliation. | Internal test data only; not a reserves or custody audit. |
| Company | Fictional ownership/screening scenarios, manual legal checklist, suspension, two independent test members with one-time local invite, exact request approval. | Company investment/loan product approvals and actual beneficial-owner checks remain outside this rehearsal. |
| Individual investments | Latest signed fictional investment-terms version, principal hold, term, manual signed gain/loss result, separate reviewer settlement. | No actual investment return, pricing or guarantees. |
| Individual loans | Latest signed fictional loan-terms version, same-asset collateral, distinct approval/disbursement, due date, principal repayment and collateral release; fictional stress, missed-date and manual-review scenarios. | No real pricing, cross-asset valuation, interest or automated liquidation. |
| Document management | Immutable published versions and test signatures bound to document digest and account. | Not a binding electronic-signature service. |
| Reporting | Customer-specific statement JSON, internal reconciliation, test loan due-date and maturity scan, immutable dry-run job results. | Not tax documents, actual payments or externally audited reports. |
| CRM | Preset fictional sources, consent, lead stage and local preview tasks; opt-out suppresses queued previews. | No actual contact data, emails, calls, ads or outreach. |
| Production lock | Sandbox and identity rehearsals fail closed when NODE_ENV=production, even with feature switches. | Existing public closed-service notice remains intact. |

## Running the checks

Use a disposable local database and Node 22.13+; never use the live database. The dependency-free suite is `npm run test:platform`. The full application suite, including HTTP tests, is `npm test` after installing the project's normal locked dependencies. Inspect customer/admin flows on desktop and phone in a restricted staging environment, with synthetic accounts and evidence only.

The core test suite was executed on Node 24 and covered the flows above, including misuse tests. The complete Express application suite and mobile browser review still require the project's npm dependencies and a staging environment. Independent review, backup/restore exercises, legal/operational controls, accessible UI verification and approved terms remain necessary. No release is authorized by this checklist.
