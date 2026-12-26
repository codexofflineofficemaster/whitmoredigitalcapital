# Deposits and withdrawals (test money)

Everything here uses the test ledger and the NOWPayments **sandbox**. There is no live mode in the code. The public "not open yet" notice stays.

## Switch it on

1. In the server's environment file set `WHITMORE_SANDBOX=1`, `WHITMORE_KYC_ENABLED=1` and `WHITMORE_KYC_KEY` (64 hex characters), then restart.
2. Admin, Payment gateway (test): enter the NOWPayments sandbox API key and choose official test mode.
3. Admin, Deposits and withdrawals, Rules and connection:
   - Test accounts: on the live website (`NODE_ENV=production`) only these customers can see any test money page. Empty means nobody.
   - IPN secret: optional. With it, NOWPayments tells us at once at `/hooks/nowpayments`. Without it, we check every two minutes.
4. The test customer needs a confirmed email, two-step login and an approved (fictional) identity check.

## Deposits are automatic

The customer picks a coin and a US dollar amount and gets an address. When NOWPayments reports `finished`, the exact amount in `actually_paid` is added once. The NOWPayments fee is not taken from the customer.

- A signed message is only a hint. The amount and status always come from our own request to NOWPayments.
- The ledger key is the NOWPayments payment number, so repeats do nothing.
- Too little, an unreadable amount, or a second payment to the same address goes to a person. Staff can add exactly what NOWPayments reports or close it. They cannot type an amount.
- A refund after crediting raises an alert. Nothing is taken back automatically.

## Withdrawals are manual

Request (amount held) → approve → pay from the company wallet, outside this software → paste the transaction ID and press Completed. The customer can cancel until approval. Rejecting returns the money and shows the reason. By default the person who approves cannot also complete; a super admin can change that.

## Before real money

A separate live ledger, a tested live provider connection, and the release checklist in `release-review.md`. Test balances must never be carried over.
