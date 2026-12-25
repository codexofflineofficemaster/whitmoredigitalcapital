# Whitmore: self-managed Phase 2 foundation

## Status

This branch is a development foundation, not a financial launch. The existing public closed notice is unchanged. No actual crypto address is generated, no real balance is credited, and no transaction is signed or broadcast. Nothing in this branch certifies licensing, custody, security, insurance, investment returns or regulatory compliance.

## Architecture selection

The owner prefers no paid processor or KYC service. Keep accounting and identity review within Whitmore. Keep blockchain observation separate from the journal and private-key custody separate from the web application.

- Blockonomics documents non-custodial BTC, BCH and ERC-20 USDT and a 1% fee after the initial ten transactions: https://help.blockonomics.co/support/solutions/articles/33000315426-what-is-blockonomics-
- BTCPay Server is an open-source self-hosted option focused on Bitcoin with community-supported altcoins: https://docs.btcpayserver.org/FAQ/General/ and https://docs.btcpayserver.org/FAQ/Altcoin/
- Bitcart is a candidate for broader self-hosted payment processing (BTC, BCH, LTC, ETH, TRX, XMR, USDT and other supported assets). It has no processing subscription; network fees and infrastructure still cost money. See https://docs.bitcart.ai/ and https://docs.bitcart.ai/guides/default-nodes-your-own-node. To avoid external RPC providers, operate the required full nodes/indexers and disable defaults/seed-service dependencies. Verify per-network support, licences, security, maintenance and actual token contracts before adopting. It is not a custodian and does not replace Whitmore's legal duties.

No single implementation supports every present and future crypto asset or fiat currency. Asset + network + token contract (where applicable) is the identity of a live asset. Never infer a network from a ticker. The first sandbox catalogue models units for nine asset/network pairs; it is **not** an availability claim. A small read-only local EVM observer validates chain ID, receipt, canonical inclusion, confirmations, direct native transfer or a specified token contract and transfer event. It is not a deposit engine, doesn't handle internal traces, and has not been exercised against a real node. Only local development IDs and loopback endpoints are allowed, and no observer output writes to the journal.

## Local rehearsal

Use Node >=22.13 and an isolated disposable database. Use synthetic images only.

```sh
npm ci
npm run test:platform   # core SQLite and crypto tests; no npm packages needed
npm test                # includes full app regression and HTTP integration tests
```

For a manual staging rehearsal, set NODE_ENV=development, a dedicated DATA_DIR, WHITMORE_SANDBOX=1, WHITMORE_KYC_ENABLED=1 and a strong APP_SECRET. Generate a separate 32-byte random key out of band for WHITMORE_KYC_KEY (64 hex digits). Do not commit or paste keys to chat. Use a staging SITE_URL with HTTPS accessible to the phone, behind restricted access. Use two different test finance staff accounts and a legal team member with the explicit kyc_review permission and working two-step login. Financial simulator and identity rehearsal are always blocked under NODE_ENV=production. Never point the sandbox at a production or shared customer database. Use only fictional accounts and images.

### Identity review

Customer: verify email, enable two-step login, open Identity verification, acknowledge the notice, select document type, photograph/upload the required images on desktop or phone. The page QR links only to the same secure page; the phone must authenticate as the same customer. Supported JPEG/PNG images are limited to 5 MB each. No raw identity data is sent to external APIs or AI. Images are encrypted under a separate AES-256-GCM key with authenticated record metadata. Evidence revisions are retained and decisions record the exact revision IDs. These are uploaded photographs, not validated document barcodes, OCR, face matching or verified liveness. Review staff manually inspect images and complete all checklist items using approved screening sources before submitting an approval. Non-legal admin roles, including super admins without explicit legal permission, cannot access evidence.

Before production enablement: approve a specific privacy notice and lawful basis, document data minimization/retention/deletion and access requests, restrict review workstations and downloads, choose actual screening sources, secure backups and test recovery/key rotation, review upload parser and image safety, perform independent penetration and privacy tests. A fictional company review and two-member wallet approval rehearsal exists; no actual company ID evidence or real beneficial-owner or representative process is implemented. Close-account requests with evidence or journal records require a formal retention review, rather than destructive deletion. Customers can retrieve their evidence files individually from the authenticated workflow and metadata through their data export. The legal team must define how retained historical revisions and disabled accounts' data are delivered or deleted. The current code deliberately avoids automated KYC decisions.

### Financial simulator

Staff creates and enables a fictional wallet category and asset/network pair. Customers can choose only enabled fixtures; there are no live keys, addresses, connections or credentials. A deposit fixture must pass an exact transfer observation and confirmation before reviewer A approves and reviewer B settles. Exception, expiry and reversal scenarios are recorded without automatic credit. A confirmed post-settlement reversal is flagged, not silently reversed. A withdrawal fixture requires a separate synthetic payout outcome before staff settlement. Only then does a positive sandbox credit exist. Withdrawal requests immediately reserve the exact amount; they cannot exceed available funds or use another network's funds. Two reviewers release a settled test withdrawal; rejection returns the hold. The journal has atomic double-entry transactions, BigInt smallest-unit maths, unique request keys, per-asset balancing, and posted-entry modification triggers. These controls do not replace a production audit or reconciliation service. Simulated records and routes have no real money or signer integration. Test investments reserve principal for 3/6/12/24 months, with a manually proposed signed test result at maturity (loss, zero, gain) and a separate reviewer settling it. Test same-asset loans have a deliberately simplified 50% loan-to-collateral ratio, zero interest and fees, distinct approval and disbursement reviewers, principal repayments and automatic collateral release at full repayment. This is not production product pricing, valuation, underwriting or liquidation logic. No customer-visible real result or offer is generated. Sandbox document publishing creates immutable numbered versions with SHA-256 fingerprints. Authenticated customers with two-step login can acknowledge test-only text and type their account name; a signature record binds the exact version and fingerprint. This is not a legally binding electronic signature workflow. Production requires approved actual legal texts, jurisdiction-specific consent and signature policy, evidence exports and independent review.

## Remaining delivery and release gates

1. Implement verified company onboarding, beneficial-owner checks and documented ongoing screening/review.
2. Provision independently managed watch-only receive wallets and a separate offline/hardware or multi-signature signing and recovery process. Never put seed phrases/private keys into the web service, database or repository.
3. Connect separately configured node/processor adapters per asset, including canonical block confirmation and reorg handling, unique chain event IDs, reconciliation, non-custodial address issuance, payout authorization, review of destination/network, fee/accounting treatment, wallet and reserve reconciliation. Independently test every supported network on testnet. No manual production balance override.
4. Implement real investments and loan lifecycle using separately approved product economics, real realized results (including losses), collateral valuation, maturity rules, loan repayment and statements. Add company approval controls, versioned documents and evidence-signing.
5. Obtain approved public legal/custody/insurance/disclosure wording and evidence; maintain claims guard. Marketing, tax/reporting, accessibility, localization and operational observability remain project deliverables.
6. Obtain passing full test suite, browser/mobile review, security review, backup/restore drill, test-chain rehearsal, reconciliation and legal/operations sign-off before any production rollout. Do not turn the public launch notice off before these gates.

Customer test statements and internal reconciliation report posted journals, per-asset sums, outstanding holds and exceptions. Durable local dry-run jobs produce snapshots and maturity/exception queues with idempotency, retries and immutable completed results. They do not contact external systems. Fictional company cases have preset ownership and screening scenarios; explicit legal review requires complete checks and current eligibility, one-use synthetic membership codes link distinct verified test members, and two active members must approve the exact wallet request before it is created. Rescreening and member revocation invalidate unexecuted approvals. Company investment/loan multi-approver workflows are not implemented; individual product workflows stay sandbox-only.

No paid API subscription has been added.
