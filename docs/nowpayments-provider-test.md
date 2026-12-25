# Official NOWPayments provider testing

This integration connects to NOWPayments' official provider-operated sandbox, not the internal wallet scenario simulator. The NOWPayments sandbox emulates processing and needs no real cryptocurrency. It may expose fewer currencies than the production service.

## Test setup

1. Pull the review branch into a separate, private development/test instance of Whitmore with its own database.
2. Use the official [NOWPayments sandbox account](https://account-sandbox.nowpayments.io/). Do not use production credentials or real funds. If the provider requires account setup, use only its designated test facility.
3. In the test server's protected environment settings (or local non-versioned .env), set:
   ```
   NODE_ENV=development
   WHITMORE_SANDBOX=1
   NOWPAYMENTS_SANDBOX_API_KEY=<your sandbox API key>
   ```
   Do not paste the key into chat, a repository, or a browser field in Whitmore. Restart the test server after configuring it.
4. Sign in as an authorized sandbox finance administrator with two-step login enabled. Navigate to **Sandbox finance → NOWPayments provider test** (or /admin/sandbox/nowpayments).
5. Select a test asset and a case; start the test. Refresh provider status to observe its response. Try a successful, failed, and partially paid case separately. Unsupported sandbox currencies may be rejected. If a creation request cannot be verified, start a new test rather than retrying the same ambiguous request.

## What is and is not implemented

The server contacts only the fixed official sandbox API and uses its real payment create and payment status operations. Test records keep provider payment ID, validated matching order and currency, and the observed status history. This initial integration uses authenticated polling, not callbacks. No addresses, payout requests, wallet secrets, real payments, customer information, investment returns or balance credits are sent or accepted. Results are available only to test staff; the test records are separate from the financial ledger and production is blocked. Do not send cryptocurrency to a sandbox address. 

Automated tests exercise the integration with controlled HTTP responses and check the fail-closed restrictions. A real provider run still needs an authorized sandbox account/key, a test host with network access, and a successful test run. Confirm business-model eligibility with the provider before any future production review.

Provider documentation: https://documenter.getpostman.com/view/7907941/T1LSCRHC?version=latest
