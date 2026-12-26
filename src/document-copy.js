/**
 * Starting wording for customer documents. These are drafts for a lawyer to check, like the legal pages.
 * They are added once, for a document code that has no version yet. After that the wording is changed in admin, as a new version.
 * Words in double braces are filled in when a document is sent. The list of names is in documents.js.
 */
const PARTIES = `## Who this is between

| | |
| --- | --- |
| Customer | {{account_name}} |
| Signed by | {{customer_name}} |
| Email | {{email}} |
| Country | {{country}} |
| Company | {{legal_name}} ("Whitmore", "we") |
| Date sent | {{date}} |`;

export const DOCUMENTS = [
  { slug: 'account-agreement', title: 'Account agreement', event: 'signup', audience: 'all', body: `${PARTIES}

## 1. What this agreement covers

This agreement covers your Whitmore account: opening it, using it and closing it. It sits alongside the [terms of use](/terms) and the [privacy notice](/privacy). Each investment and each loan has its own agreement, which you sign separately. If a separate agreement says something different about that investment or loan, the separate agreement applies.

## 2. When money services start

Signing this agreement does not open an investment or a loan, and it does not oblige us to offer you one. Deposits, investments, withdrawals and loans are available only once we have opened them for your account.

## 3. What you confirm

- You are 18 or over
- You live in a country where we offer accounts
- The details you gave us are true, and you will tell us when they change
- You act for yourself, or for the company named above, which has given you permission to act
- The money and crypto you use belong to you, or to that company, and do not come from crime

## 4. Identity checks

We must know who our customers are. We may ask for identity documents, proof of address and the source of your funds, at the start or later. We may pause a service until the check is finished.

## 5. Instructions

We act on instructions given from your logged-in account. Keep your password and two-step codes to yourself. Tell us at once if you think someone else has used your account.

## 6. Crypto transfers

A transfer on a blockchain usually cannot be reversed. You are responsible for the coin, the network and the address you choose. If crypto reaches us on a network or in a coin we do not support, we may be unable to recover it.

## 7. Balances, conversions and withdrawals

A balance shown in ordinary money, such as US dollars, is an amount that Whitmore owes you. It is not a bank account. If you convert one balance into another, you accept the rate and any fee shown before you confirm.

You ask for a withdrawal in your account. A member of our team checks it, approves it and pays it by hand, so it is not instant. We may refuse or delay a withdrawal when the law requires it, when a check is not finished, or when we suspect fraud. We will tell you the reason unless the law stops us.

## 8. Fees

The fees of an investment or a loan are in its own agreement, and we do not change them for an agreement you have already signed unless you agree. Withdrawals and conversions can also have a fee, which may include the cost of the network or bank. Those fees can change. The one that applies is shown before you confirm.

## 9. No deposit insurance

Your account is not a bank account. Crypto assets and investments are not bank deposits, and no government scheme covers them.

## 10. No advice

We do not tell you what is right for you. Take independent financial, legal and tax advice if you are unsure.

## 11. Documents and signatures

You agree to receive documents in your account and by email, and to sign them online. The [electronic documents page](/electronic-documents) explains how this works and how to change your mind.

## 12. Closing the account

You can ask to close your account at any time. An investment or loan that is still running must be settled first, under its own agreement. We may close or pause the account if you break this agreement or if the law requires it. We will give notice and a reason where we can.

## 13. Our responsibility

Nothing here limits a responsibility that cannot be limited by law, including for fraud, or takes away your rights as a consumer where you live.

## 14. Changes

If we change this agreement we will send you the new version to sign. The version you signed stays in your account.

## 15. Complaints, law and courts

Please use the [complaints process](/complaints) first. The law and courts that apply will be stated in the version of this agreement in force when money services open to you. You keep the protection of the consumer laws where you live.` },

  { slug: 'risk-disclosure', title: 'Risk disclosure', event: 'signup', audience: 'all', body: `${PARTIES}

## Read this before you invest or borrow

By signing, you confirm that you have read each point and had the chance to ask questions. Signing does not commit you to invest or borrow.

## 1. You could lose money

You could lose some or all of the money you put in. No return is guaranteed, and a month can be negative. Do not use money you cannot afford to lose.

## 2. Prices move quickly

Digital assets can fall fast and by a large amount. Bitcoin has fallen by more than 70% from a high several times. Smaller assets have gone to zero.

## 3. Results are not promised

Results depend on what the investments actually earn or lose, after fees and costs. Past results do not show what will happen next.

## 4. A fixed rate can still lose you money

A fixed rate depends on Whitmore being able to pay it. If it is paid in a coin whose price falls, you can end with more coins that are worth less.

## 5. Your money may be locked

Every plan has a term of at least {{min_months}} months. You may be unable to leave early, or leaving may cost you. In stressed markets, withdrawals may take longer or be paused.

## 6. No deposit insurance

Crypto assets and investments are not bank deposits, and no government scheme protects you if things go wrong. This is also true of a balance shown in ordinary money. It is an amount Whitmore owes you, so you could lose it if Whitmore fails.

## 7. Companies can fail

Whitmore, a custodian, an exchange or a borrower could fail. Customers of failed crypto companies have waited years and recovered only part of what they were owed.

## 8. Borrowing against crypto

If the price of the crypto you pledge falls far enough, some or all of it may be sold to repay the loan. This can happen quickly, at a poor price, and at night. The sale may create a tax bill, and it may not cover the whole debt.

## 9. Transfers are final

A transfer to a wrong address or network usually cannot be reversed. Networks can be congested, halted or attacked.

## 10. Stablecoins

A stablecoin aims to hold its value and may not. Several have failed, some within days.

## 11. Laws, tax and currency

Laws differ by country and can change. You are responsible for your own tax. Changes in exchange rates can lower your result in your home currency.

## 12. Fraud

We never ask for your password, your two-step code or your wallet recovery phrase. If someone does so in our name, stop and [tell us](/contact).` },

  { slug: 'company-authority', title: 'Company authority', event: 'signup', audience: 'company', body: `${PARTIES}

## 1. Permission to act

{{customer_name}} confirms that {{account_name}} has given them permission to open and use this account, to give instructions from it, and to sign documents for the company.

## 2. The company

The company confirms that:

- It exists and is allowed to hold digital assets, invest and borrow under its own rules
- The decision to open this account was properly made
- The details given about the company and its owners are true and complete

## 3. Owners and controllers

The company will name the people who own or control it when we ask, and will tell us when they change.

## 4. More than one approver

The company may add other people who must approve withdrawals and other actions. Until it does, we act on the instructions of the person named above.

## 5. Ending this permission

The company must tell us at once if this person may no longer act for it. Until we have confirmed that message, we may rely on their instructions.

## 6. Proof

We may ask for the company's registration papers and for the minutes or letter that gives this permission.` },

  { slug: 'investment-agreement', title: 'Investment agreement', event: 'investment', audience: 'all', body: `${PARTIES}

## Your investment

| | |
| --- | --- |
| Plan | {{plan}} |
| Amount | {{amount}} |
| Term | {{term}} |
| Starts | {{start}} |
| Ends | {{end}} |
| Fee | {{fee}} |
| How your result is worked out | {{result}} |

## 1. What you agree to

You ask us to place the amount above in the plan above for the whole term. The [account agreement](/account/documents) and the risk disclosure you signed also apply.

## 2. When it starts

The amount is set aside when you choose the plan, and the investment starts as shown in the table once you sign. If you do not sign within 14 days, it is cancelled and the amount goes back to your available balance. If the table shows a later start, you can cancel until that day.

## 3. Your result

Your result is worked out as shown in the table. Unless the table states a fixed rate, it can be negative, and you may get back less than you put in. No return is guaranteed.

Your investment stays in the coin or currency shown as the amount. Each percentage is applied to that amount, and you are paid back in the same coin or currency. If its own price falls, what you get back is worth less, even after a good result.

If a published result turns out to be wrong, we correct it and keep the first figure on record.

## 4. Fees and costs

The fee is shown in the table. Trading, network, custody and borrowing costs of the plan are taken off before your result is worked out. Each result shows what was taken off.

## 5. Leaving early

You cannot leave in the first {{min_months}} months. After that, leaving early is possible only if your plan allows it, at the cost shown on the plan page on the date you signed.

## 6. At the end

On the end date we add the amount you put in, plus the gain or less the loss, to the balance of your account. You can then ask for a withdrawal, which can have its own fee. The investment is not renewed unless you ask for it.

## 7. Delays

If a market, network, custodian or bank stops working normally, we may need longer to settle. We will tell you and settle as soon as we reasonably can.

## 8. Risk

You could lose some or all of this amount. It is not a bank deposit, and no government scheme covers it.` },

  { slug: 'loan-agreement', title: 'Loan agreement', event: 'loan', audience: 'all', body: `${PARTIES}

## Your loan

| | |
| --- | --- |
| Loan | {{loan}} |
| Amount you borrow | {{amount}} |
| Crypto you pledge | {{collateral}} |
| Term | {{term}} |
| Interest | {{interest}} |
| Fee | {{fee}} |
| How you repay | {{repayment}} |
| Starts | {{start}} |
| Final repayment | {{end}} |

## 1. What you agree to

We lend you the amount above. You repay it, with the interest and fee above, on the dates above. You never pay us anything before the loan is approved and signed.

## 2. The crypto you pledge

You pledge the crypto above as security. It stays pledged until the loan is repaid in full. You confirm that it is yours and that nobody else has a claim on it. You cannot withdraw it or use it for another loan while it is pledged.

## 3. Payout

We pay out the loan once you have signed this agreement, a member of our team has approved it, and the pledged crypto is in place.

## 4. If the price falls

We compare the value of the pledged crypto with what you owe.

- **Warning.** If the value falls to {{loan_warn}}% of what you owe, we send you a warning. You then have {{loan_hours}} hours to add crypto or repay part of the loan.
- **Sale.** If the value falls to {{loan_sale}}% of what you owe, we may sell enough of the pledged crypto to repay the loan. In a fast fall this can happen before the {{loan_hours}} hours have passed. We may also sell if the value is still at or below {{loan_warn}}% when the {{loan_hours}} hours are over.

After a sale, anything left over is yours. If the sale does not cover the debt, you still owe the rest.

## 5. Late or missed payments

If you miss a payment we will contact you and give you a chance to put it right. If the loan has ended and is still unpaid 7 days later, we may sell pledged crypto to cover what is due. We do not add a charge that is not shown in this agreement.

## 6. Paying early

You may repay all or part of the loan early. Interest is charged only for the days you had the money. The fee is not paid back.

## 7. When it is repaid

Once everything is repaid, we release the pledged crypto to the balance of your account.

## 8. Tax

Selling pledged crypto may create a tax bill for you. Ask a tax adviser.

## 9. Think before you sign

Do not sign unless you understand what happens when prices fall, and are sure you can repay. You could lose the crypto you pledge.` },
];
