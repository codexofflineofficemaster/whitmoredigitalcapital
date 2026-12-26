# Deposits and withdrawals

This is real money, through the live NOWPayments API. NOWPayments has closed its sandbox, so testing means a small real payment.

## Set up and test with $1

1. In NOWPayments: add a payout wallet, create an API key, and create an IPN secret.
2. Admin, Deposits and withdrawals, NOWPayments connection: enter both and press Check and save. They are stored encrypted. Never send them by chat or email.
3. The same page then lists the smallest deposit NOWPayments accepts for each coin. Pick one marked Yes.
4. Under Rules, switch deposits on. This opens them to **every** customer who confirms their email and turns on two-step login. Switch them off after the test if the business is not open.
5. Log in as a customer, open Wallet, Deposit, and send the exact amount shown.

If you are the only staff member, choose "One person can do both" under Rules, or you cannot finish your own approved withdrawal.

## Deposits are automatic

When NOWPayments reports `finished`, the exact amount in `actually_paid` is added once, in the coin that was sent. The NOWPayments fee is not taken from the customer. If your payout wallet uses another coin, the company carries the price change between the two.

- A signed message is only a hint. The amount and status always come from our own request to NOWPayments. Without the IPN secret we check every two minutes.
- The ledger key is the NOWPayments payment number, so repeats do nothing.
- Too little, an unreadable amount, or a second payment to the same address goes to a person, who can add exactly what NOWPayments reports or close it. Nobody can type an amount.
- A refund after crediting raises an alert. Nothing is taken back automatically.
- Switching deposits off does not stop payments already on their way, or withdrawals.

## Withdrawals are manual

Request (amount held, two-step code needed) → approve → pay from the company wallet, outside this software → paste the transaction ID and press Completed. The customer can cancel until approval. Rejecting returns the money and shows the reason.

## The ledger

`src/ledger.js` holds real money only. Entries cannot be changed or deleted, and a balance is always the sum of entries. The practice ledger (`src/platform-ledger.js`) is separate and customers never see it on the live website. The staff page checks the books each time it opens.
