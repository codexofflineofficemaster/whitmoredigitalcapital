# Official NOWPayments provider testing

This integration connects to NOWPayments' official provider-operated sandbox, not the internal wallet scenario simulator. The NOWPayments sandbox emulates processing and needs no real cryptocurrency. It may expose fewer currencies than the production service.

## Test setup

1. Pull the review branch into a separate, private development/test instance of Whitmore with its own database.
2. Use the official [NOWPayments sandbox account](https://account-sandbox.nowpayments.io/). Do not use production credentials or real funds. If the provider requires account setup, use only its designated test facility.
3. Run a separate private test instance with `NODE_ENV=development`, `WHITMORE_SANDBOX=1`, a separate database, a strong random `APP_SECRET` (32+ characters), and a loopback-only or protected HTTPS listener. The encryption key must stay stable across test restarts.
4. Sign in as a super administrator with two-step login enabled. Navigate to **Payment gateway (test)** (or /admin/sandbox/nowpayments).
5. Select Official test mode, enter the sandbox API key in the password field, then save. The stored test key is encrypted and never redisplayed. No restart is necessary. Disable the gateway or remove/replace its key from the same page. The environment variable NOWPAYMENTS_SANDBOX_API_KEY remains an optional fallback; mode must still be explicitly enabled in admin.
6. Select a test asset and a case; start the test. Refresh provider status to observe its response. Try a successful, failed, and partially paid case separately. Unsupported sandbox currencies may be rejected. If a creation request cannot be verified, start a new test rather than retrying the same ambiguous request.

Live mode is deliberately unavailable, including through direct requests, and no live credentials are requested or stored. Export or copy the test database only as sensitive encrypted material. Do not enter credentials into a public or non-encrypted remote connection.

## What is and is not implemented

The server contacts only the fixed official sandbox API and uses its real payment create and payment status operations. Test records keep provider payment ID, validated matching order and currency, and the observed status history. This initial integration uses authenticated polling, not callbacks. No addresses, payout requests, wallet secrets, real payments, customer information, investment returns or balance credits are sent or accepted. Results are available only to test staff; the test records are separate from the financial ledger and production is blocked. Do not send cryptocurrency to a sandbox address. 

Automated tests exercise the integration with controlled HTTP responses and check the fail-closed restrictions. A real provider run still needs an authorized sandbox account/key, a test host with network access, and a successful test run. Confirm business-model eligibility with the provider before any future production review.

Provider documentation: https://documenter.getpostman.com/view/7907941/T1LSCRHC?version=latest
