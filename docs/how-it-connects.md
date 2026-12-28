# How the parts connect

Each thing is kept in one place. Other pages show it and link to it, and never hold a second copy.

| What | Kept in | Shown on |
|---|---|---|
| Starting and stopping a service | Go live (`src/go-live.js`) | Money, Investments, Loans, Countries, the customer page |
| Everything about a country | Countries (`src/countries-web.js`), with tabs for licences and bans | The customer page |
| Licences | Licences (`licences` table) | Go live, Countries, and the public Company and permissions page, which stores only the number of the record |
| One customer | `/admin/customers/:id` (`src/customer-web.js`) | Linked from money, investments, loans, identity checks, documents and the sales record |
| Spending on adverts | `src/spend.js` | Channels and Sales reports |
| Who must get no marketing | The do-not-contact list (`src/suppression.js`) | Newsletters, email series, review requests, outreach |
| How each connected service is doing | `src/system-state.js` | The overview and System health |

- **A service in a country** needs four things: no ban, a valid licence, Go live, and the switch for the whole world. `serviceNow()` answers for all four.
- **A switch stopped by hand** stays off at the next Go live, until someone starts it again.
- **The content calendar** follows the record that was made from it. Opening, moving or cancelling a webinar changes its item. Taking a guide down hides the article. Webinars and newsletters made elsewhere show in the month as well.
- **Someone who left** and later confirms the newsletter again gets the newsletter only. Other marketing stays closed.
- **The customer page** opens for Customers, Money, Loans, Identity and Fraud. Each person sees only the parts their role covers, and only Customers can change the account.
- **A list of people** is imported once, into the customer records. Contacts no longer has an import of its own.
