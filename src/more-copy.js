/** Longer starting text for plans, loans, questions and legal pages. Edited in admin under Pages, like the rest. */
export const MORE = {};
const put = (page, label, key, text) => { MORE[key] = { page, label, text: text.trim() }; };

// ---- One page for each investment plan and loan, matched by the plan's slug
put('Plan pages', 'Whitmore Flex', 'plan_flex', `
## Who it may suit

- Someone investing in digital assets for the first time with a small amount
- Someone who can leave the money for three months, and wants to see real results before choosing longer

## Who it does not suit

- Anyone who might need the money inside three months
- Anyone who would be in trouble if the value fell

## What three months means

Three months is the shortest time anyone can invest with Whitmore. It is long enough to see three monthly results, and short enough that a first try does not tie you up for a year. It is not long enough to recover from a deep fall, so invest an amount you could leave for longer if you had to.

## Why a shorter term has a price

To pay everyone at the end of three months, the plan has to hold more in assets that sell easily. That leaves less in longer arrangements, which can mean smaller gains in good periods. It does not mean smaller losses.

## At the end of the term

We would write to you before the end date. You could withdraw, start another three months or move to a longer plan. If you did nothing, the money would leave the plan and stop earning. It would not renew by itself.
`);
put('Plan pages', 'Whitmore Core', 'plan_core', `
## Who it may suit

- Someone who can leave the money alone for half a year
- Someone who wants exposure to all four activities and not a single coin

## Who it does not suit

- Anyone who might need the money inside six months
- Anyone looking for a steady monthly income, because results vary

## What six months allows

With a set term, part of the plan can go into lending and staking arrangements that take weeks to end. The mix across the four activities is meant to be balanced, so no single one decides the result.

## At the end of the term

We would write to you before the end date. You could withdraw, start again or move to another plan. If you did nothing, the money would leave the plan at the end of the term and stop earning. It would not renew by itself.
`);
put('Plan pages', 'Whitmore Growth', 'plan_growth', `
## Who it may suit

- Someone with experience of price swings, who has stayed calm through one
- Someone with other savings outside crypto
- Someone who can wait a full year, and longer if the year is a poor one

## Who it does not suit

- Anyone investing for the first time
- Anyone for whom this would be most of what they own

## Expect larger swings

This plan leans further towards long-term holdings of established digital assets. Those have fallen by half or more several times. A bad month here could be much worse than a bad month in Core.

## Why a full year

A longer term gives a position time to recover, although it may not. It also means that you cannot leave when the news is bad, which protects some people from selling at the bottom and traps others who needed the money. Be honest about which one you are.
`);
put('Plan pages', 'Whitmore Reserve', 'plan_reserve', `
## Who it may suit

- Experienced investors and companies with patient capital
- A company treasury with money it will not need for two years

## Who it does not suit

- Anyone who might need the money sooner
- A business that has not set aside at least a year of costs

## What two years allows

The longest term can hold arrangements that shorter plans cannot, including private credit that runs for a year or more. These may pay more because they are hard to leave. If a borrower fails, recovering the money can take a long time.

## A larger minimum, the same percentage

Reserve has a higher minimum because of its term, not because its investors are treated better. Everyone in it receives the same percentage for the month, whatever they put in.

## For companies

A company needs a board decision before it joins. Read [what boards should settle first](/learn/crypto-in-a-company-treasury).
`);
put('Plan pages', 'Shown on every plan page', 'plan_every', `
## The same for everyone in the plan

- One percentage a month, whether it is a gain or a loss
- A management fee of {{management_fee}}% a year, taken before the result is published along with trading and custody costs
- No fee for joining and none for leaving at the agreed time
- A monthly statement in crypto and in your home currency

## How you could lose money

- The activities could lose more than they earn
- The price of the assets held could fall sharply
- A borrower, an exchange or a custodian could fail
- In a crisis, withdrawals could be delayed

The [risk page](/risk) covers each of these. Crypto investments are not bank deposits and are not insured by the FDIC or any government scheme.

## Before you decide

1. Read [how returns are earned](/how-returns-are-earned).
2. Check that you could leave the money for the full term.
3. Imagine the amount cut in half, and ask whether you would be all right.
4. Compare it with [the other plans](/compare) and with doing nothing.
`);
put('Loan pages', 'Bridge', 'loan_bridge', `
## What it is for

A short gap with a known end. You are waiting for a house sale, an invoice or a bonus, and you know the date.

## What it is not for

Covering monthly bills. If the reason for borrowing will still be there in three months, a short loan makes it worse.

## Plan the end first

Write down where the repayment will come from, and what you will do if it arrives four weeks late. If you have no answer to the second question, choose a longer loan.
`);
put('Loan pages', 'Standard', 'loan_standard', `
## What it is for

A planned cost for a person or a family: a tax bill, a course, a repair, a move.

## What it is not for

Buying more crypto. Your security and what you bought would then fall together.

## Paying in parts

Repaying some each month lowers what you owe and raises your security level, so each part payment also moves you further from a sale.
`);
put('Loan pages', 'Extended', 'loan_extended', `
## What it is for

Larger plans that need a full year, such as a property purchase or building work.

## What it is not for

Any plan that works only if crypto rises. A year is long enough for a complete fall, and the lender will not wait for the recovery.

## Why it needs more security

A lot can happen to a price in twelve months. Starting with more security gives both sides more room. Think about pledging more than the minimum, and set aside spare crypto that you could add.
`);
put('Loan pages', 'Business', 'loan_business', `
## What it is for

Working capital for a company that holds crypto: stock, payroll timing, equipment, or a bridge to a funding round.

## What it is not for

Covering losses with no plan to end them.

## What we would look at

- Two years of accounts, or everything since the company started
- How the company earns enough to repay
- Who owns and controls it
- A board resolution to borrow and to pledge the crypto
- Other loans, and whether their terms allow this one

## A warning for directors

Crypto prices and business income can fall in the same month. Test the plan with both down by a third.
`);

// ---- Questions, one block for each topic
const ask = (label, key, text) => put('Help', `${label} (question on one line, answer below, blank line between)`, key, text);
ask('Your account', 'faq_account', `
How do I open an account?
Choose "Create an account", give your name, email, country and home currency, and choose a password of at least 12 characters. Then confirm your email address.

Does an account cost anything?
No. Opening and keeping an account is free.

I did not get the confirmation email.
Check your spam folder. You can ask for a new one from your account page.

I forgot my password.
Use "Forgot your password?" on the login page. The link works for one hour.

How do I turn on two-step login?
Log in, open your account and choose two-step login. You need an authenticator app on your phone. Our guide on [two-step login](/learn/two-step-login) shows each step.

Can I change my home currency?
Yes, at any time, under Settings in your account.

How do I close my account?
Log in, open Settings and choose Close my account. It is deleted straight away and cannot be brought back. We keep complaints, and anything the law requires. You can download your information first, on the same page.

Is there an app?
The website installs as an app on phones and computers. See [get the app](/app).
`);
ask('Investing', 'faq_invest', `
Which plan is best?
None is best for everyone. Start with when you need the money back. The [plan finder](/plan-finder) narrows the list with three questions.

What return can I expect?
We do not give a figure, because nobody knows it. Each plan publishes what it earned or lost each month, after costs.

Can a plan lose money?
Yes. If it does, everyone in it has the same percentage loss for that month.

What does Whitmore invest in?
Four activities: digital asset investments, institutional lending, staking and quantitative strategies. See [how returns are earned](/how-returns-are-earned).

Do larger investors get a better percentage?
No. Everyone in a plan receives the same percentage.

Are returns paid out or kept in the plan?
They stay in the plan and change your balance until the end of the term.

What is the shortest time I can invest?
{{min_months}} months. No plan or fixed term is shorter than that.

Can I hold more than one plan?
[[Yes, once plans open. Many people||Yes. Many people]] match each one to a different date.

Can I join in the middle of a month?
Money joins at the start of the next month, so that nobody shares in a result they were not part of.

Is there a joining fee or an exit fee?
There is no joining fee. Leaving at the agreed time is free. Only the fixed-term plan has a cost for leaving early.
`);
ask('Fixed-term plan', 'faq_fixed', `
What is the fixed-term plan?
You commit crypto for 3 to 24 months at a rate published before you join. It is not a bank deposit and is not insured. The coin can fall in price, and payment depends on Whitmore being able to pay.

What is the rate?
It will be published before the plan opens. We do not show a rate that nobody can join at.

Can I leave a fixed term early?
Not in the first {{min_months}} months. After that you can leave a longer term by giving up some of the return. The amount for each term is on the [fixed-term](/fixed-term) page.

What happens when a fixed term ends?
We write to you first. You then have 10 days to withdraw or choose a new term. It never renews by itself.

Can the rate change during my term?
No. The rate you join at stays until your term ends.

Is it like a bank certificate of deposit?
It has a set term and rate, but it is not a bank deposit, it is not insured, and the risk is much higher.
`);
ask('Loans', 'faq_loans', `
How much could I borrow?
It depends on the value of the crypto you pledge. A loan of $10,000 at 150% security needs $15,000 of crypto. Try the [loan calculator](/loans).

What interest rate would I pay?
[[Rates will be published for each country before loans open. The rate on the calculator is only an example.||Each loan shows its rate before you apply. The rate on the calculator is only an example.]]

How long does a decision take?
[[We will publish target times before loans open. A person makes every decision.||It depends on the documents. A person makes every decision, and your account shows each step.]]

Will you check my credit record?
Where the law expects it, yes. The agreement and the application will tell you which records are checked.

Can I repay early?
Yes. You pay interest only for the days you have used.

Do I still own my crypto?
Your agreement will say who legally owns it during the loan, and whether it can be used. Do not sign any loan, here or elsewhere, that is unclear about this.

Can my crypto be sold while I am asleep?
Yes, if the security falls to {{loan_sale}}% or less. Leave a wide margin and set your own price alerts.

What happens if the price falls during my loan?
We warn you at {{loan_warn}}% security so you can add crypto or repay part of the loan. If the price keeps falling, some of your crypto may be sold. The [loan health](/loan-health) page shows the levels.

Can I borrow with a poor credit history?
Possibly. The decision looks mainly at how you will repay and at the security. No one is approved automatically.
`);
ask('Deposits and withdrawals', 'faq_money', `
Can I deposit now?
No. There is no deposit address. If someone gives you one in our name, it is a scam.

Which coins will you accept?
[[We plan to accept Bitcoin, Ether, dollar coins such as USDT and USDC, and other large coins. The full list, with the network for each, is on the [planned coins](/assets) page.||Your wallet shows the coins you can use today, such as Bitcoin, Ether, USDT and USDC. The [coins page](/assets) also lists the ones we plan to add.]] No company can take every coin, so [tell us](/contact) if yours is missing.

Can I use my bank account?
[[That will depend on your country. Each method will be listed before opening.||You deposit in crypto, and you can withdraw to your bank account.]]

How long will a withdrawal take?
A person approves each one, then the network has to confirm it. [[Target times will be published before opening.||Your wallet shows each step.]]

I used the wrong network. Can you get it back?
Sometimes, often not. Contact the company you sent it to straight away, and read [choosing the right network](/learn/choosing-the-right-network).

Why must a person approve my withdrawal?
Crypto transfers cannot be reversed. A short check is the last chance to stop a thief.
`);
ask('Safety and trust', 'faq_safety', `
How do I know a message is from Whitmore?
Log in and look for it in your account. See [how to check a message](/avoid-scams).

Is Whitmore licensed?
Details of the company's permissions will be published only when they can be checked in the public registers. Until then the service stays closed to money.

Who holds the crypto?
The custodian has not been announced. [[It will be named on the [custody](/custody) page before opening.||It will be named on the [custody](/custody) page.]]

What happens if Whitmore fails?
You could face delays and losses. The [custody](/custody) page explains what decides the outcome.

Do you sell my data?
No.

Do you use AI?
Yes, to answer questions and to read files. People make every decision about loans, withdrawals and results. See [how we use AI](/how-we-use-ai).

How do I report a scam that uses your name?
Use the [contact page](/contact) and choose "Security or a suspected scam".
`);
ask('Companies', 'faq_company', `
Can a company open an account?
Yes. Choose "A company" when you register.

Which documents will we need?
Incorporation documents, directors, owners of 25% or more, proof of address and a decision by the board. See [identity checks](/identity-checks).

Can several people use one company account?
At the start each company account has one login. More than one login for a company is planned.

Will we get records for our accountant?
Yes. [[Monthly statements and a file that opens in a spreadsheet are planned for opening.||Your account has monthly statements and a file that opens in a spreadsheet.]]
`);

// ---- Press page, and the introductions of the question and country pages
put('Press', 'Main text', 'press_body', `
## In one sentence

[[Whitmore Digital Capital is building a service for||Whitmore Digital Capital is a service for]] digital asset investment plans, fixed terms and loans secured by crypto, for people and companies.

## In one paragraph

[[Whitmore Digital Capital is preparing investment plans||Whitmore Digital Capital offers investment plans]] that share their actual results, fixed terms with a rate published in advance, and loans secured by crypto. [[The website, customer accounts, guides and calculators are open. Investments, deposits and loans are not open yet. The company has said that it will publish its permissions, custodian and outside reviewer before it takes any money.||{{status}} The [transparency page](/transparency) lists what the company has published and what is still missing.]]

## Please get these right

[[- The service is not open for investments, deposits or loans yet.||- {{status}}]]
- Returns vary, are not guaranteed, and customers can lose money.
- Plans are not bank deposits and are not insured by the FDIC or any government scheme.
- Whitmore Digital Capital does not claim a licence in any country at this time.

## Using our material

You may quote our [guides](/learn) and [answers](/answers) with a link to the page. Please do not change the logo or suggest that we support a product.
`);
put('Questions answered', 'Introduction', 'answers_intro', 'Short, direct answers to questions people ask about crypto, loans and investing. The full explanation follows each one.');
put('Countries', 'Introduction', 'countries_intro', 'Who regulates crypto where you live, how to check a company there, and what Whitmore offers today.');
