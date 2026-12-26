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

# Investments, loans, companies and statements

Everything here starts switched off. A super admin opens each part in the admin panel.

## Investments (`src/invest.js`, admin: Investments)

- Investment plans take USDT only. Plan results are counted in US dollars, so another coin would count a price change twice. Fixed terms take any coin.
- Money joins a plan on the first day of the next month. It can be cancelled free of charge until then.
- Each month follows the published result after costs, up or down. A month without a published result stays open and is never treated as zero. A plan pays out only after its last month is published.
- A corrected result is posted as one difference, and the first figure stays on record. After a payout, a mistake against the customer is paid. One in their favour is not taken back.
- A fixed term is offered only when it has a rate (admin: Plans and loans). The customer keeps the rate of the day they joined. The return is rate x months / 12, without compounding. Leaving early follows the days set on the plan.

## Loans (`src/loans.js`, admin: Loans, permission "Loan applications, documents and payouts")

1. The customer applies and uploads documents. Files are encrypted with `APP_SECRET`, so keep that secret with the backups.
2. AI writes a summary if a provider is chosen and the customer agreed. It cannot decide anything.
3. A person approves, asks for more, or declines. A declined customer can ask once for a different person.
4. The customer pledges crypto. The pledge is locked and cannot be withdrawn.
5. A second person pays out. The loan arrives as USDT in the customer's balance, less the arrangement fee. It leaves only through an ordinary withdrawal, with the same checks.
6. Interest is simple, by the day, on what is still owed. Payments cover interest first. The pledge comes back when nothing is owed.

The security is checked every minute with a price that is at most ten minutes old. Customers are warned at the warning level. A sale can be recorded only at the sale level, after the warning time has passed, or a week after an unpaid end. The software never sells anything: staff sell outside it and record the result.

A loan is offered only when it has an interest rate (admin: Plans and loans).

## Companies (`src/company.js`)

A company invites approvers who have their own personal account. Staff confirm each one under Deposits and withdrawals. Withdrawals, investments, pledges and repayments then need at least two people, counting the one who asks. A request closes after 7 days.

## Portfolio, statements and tax (`src/statements.js`)

All figures come from ledger entries, with the price and exchange rate kept with each entry. Where no price was kept, the page says so.

## Connecting the other parts (`src/links.js`)

`links.results` gives the published plan results, and `links.paper` / `links.signed` connect the agreements. Whoever connects them also sets `links.resultsOn` and `links.papersOn`. Investment plans stay closed until results are connected. Until agreements are connected, fixed terms and loans go ahead without a signature, and the admin pages say so.
