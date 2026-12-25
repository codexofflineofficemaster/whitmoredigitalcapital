# Official NOWPayments provider testing

This integration connects to NOWPayments' official provider-operated sandbox, not the internal wallet scenario simulator. The NOWPayments sandbox emulates processing and needs no real cryptocurrency. It may expose fewer currencies than the production service.

## Test setup

1. Use the reviewed code in a private development instance, or open the regular site's super-administrator dashboard after the reviewed update is deployed. The provider test records never affect customer balances. The regular site must stay in production mode, with its existing customer financial-service gates closed.
2. Use the official [NOWPayments sandbox account](https://account-sandbox.nowpayments.io/). Do not use production credentials or real funds. If the provider requires account setup, use only its designated test facility.
3. On the regular site, keep `NODE_ENV=production` and its existing strong APP_SECRET, enable administrator two-step login, and use HTTPS. For a private development instance only, use a separate database and WHITMORE_SANDBOX=1. Do not enable Whitmore's financial or identity rehearsal features on the public website.
4. Sign in as a super administrator with two-step login enabled. **Platform availability** shows which modules are open or restricted. Navigate to **Payment gateway (test)** (or /admin/sandbox/nowpayments).
5. Select Official test mode, enter the sandbox API key in the password field, then save. The stored test key is encrypted and never redisplayed. No restart is necessary. Disable the gateway or remove/replace its key from the same page. The environment variable NOWPAYMENTS_SANDBOX_API_KEY remains an optional fallback; mode must still be explicitly enabled in admin.
6. Select a test asset and a case; start the test. Refresh provider status to observe its response. Try a successful, failed, and partially paid case separately. Unsupported sandbox currencies may be rejected. If a creation request cannot be verified, start a new test rather than retrying the same ambiguous request.

Live mode is deliberately unavailable, including through direct requests, and no live credentials are requested or stored. On the regular site, only super administrators with two-step login may run these provider tests. Export or copy the test database only as sensitive encrypted material. Do not enter credentials into a public or non-encrypted remote connection.

## Connectivity check on the regular admin site

Use **Check provider connectivity** to call the public status endpoints of NOWPayments production and sandbox, without any API key. Only read-only GET requests are allowed, redirects are blocked, the check has a timeout, and only result codes and timestamps are recorded. A reachable status confirms only public service availability, not credential validity, payment creation, settlement, eligibility or live-payment readiness.

## One-time production credential verification

A super administrator with two-step login can use **Verify production credential** on the HTTPS admin dashboard. This makes only the authenticated read-only currency-list request, does not save or redisplay the key, does not access balances or payment records, and records only the result, timestamp, and currency count. It never enables real payments or transfers. A successful response verifies that this endpoint responded with currency metadata, not that Whitmore has provider approval or that real transactions can be settled.

## Existing production payment review

A super administrator with two-step login can use **Review existing payment** on the HTTPS admin site to look up an existing authorized provider reference. Enter the original quoted price and its currency for an independent comparison with the provider's record. The one-time credential is not saved; the only request is an authenticated read-only GET for that payment ID. Original numeric tokens are compared exactly, and unknown/mismatched responses are rejected rather than automatically credited. The audit record saves only the reference suffix, provider-reported status, and comparison results, not payment amounts, addresses, account information or credentials. A finished status is not independent verification of wallet settlement; no customer records are credited or changed.

## What is and is not implemented

The payment-test path contacts only the fixed official sandbox API and uses its real payment create and payment status operations. Test records keep provider payment ID, validated matching order and currency, and the observed status history. This initial integration uses authenticated polling, not callbacks. No addresses, payout requests, wallet secrets, real payments, customer information, investment returns or balance credits are sent or accepted. Results are available only to test staff; the test records are separate from the financial ledger. Real payment processing is blocked on every server, including production. Do not send cryptocurrency to a sandbox address. 

Automated tests exercise the integration with controlled HTTP responses and check the fail-closed restrictions. A real provider run still needs an authorized sandbox account/key, a test host with network access, and a successful test run. Confirm business-model eligibility with the provider before any future production review.

Provider documentation: https://documenter.getpostman.com/view/7907941/T1LSCRHC?version=latest
