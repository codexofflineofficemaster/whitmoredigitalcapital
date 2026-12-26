/** The email series and their starting text. {{status}} is the same opening notice as on the website, so these stay true when it changes. */
export const SERIES = {
  newsletter: {
    name: 'New newsletter readers', when: 'Starts when someone confirms the newsletter.', why: 'You receive this because you subscribed on our website.',
    steps: [
      { wait: 0, subject: 'Welcome to Whitmore', body: 'Hello,\n\nThank you for subscribing. You will hear from us when a guide, a page or a new stage is finished. There are no price tips.\n\n{{status}}\n\nA good place to begin is [the risks]({{site}}/risk). It takes a few minutes and explains how someone could lose money.' },
      { wait: 4, subject: 'Three guides to read first', body: 'Hello,\n\nIf you read only three of our guides, we suggest these:\n\n- [Crypto risks]({{site}}/learn/crypto-risks)\n- [How investment returns work]({{site}}/learn/how-investment-returns-work)\n- [What is a crypto-backed loan?]({{site}}/learn/what-is-a-crypto-backed-loan)\n\nThe rest are in the [learning centre]({{site}}/learn).' },
      { wait: 7, subject: 'How to check a crypto company', body: 'Hello,\n\nBefore you trust any company with your crypto, including us, it helps to know what to ask.\n\n- [How to check a company]({{site}}/learn/check-a-company)\n- [Who holds your crypto]({{site}}/learn/who-holds-your-crypto)\n- [How to spot a scam]({{site}}/avoid-scams)\n\nThis is the last of our welcome emails. From now on you get only the newsletter.' },
    ],
  },
  account: {
    name: 'New account holders', when: 'Starts when a customer confirms their email address.', why: 'You receive this because you opened an account with us.',
    steps: [
      { wait: 0, subject: 'Your account is ready', body: 'Hello {{name}},\n\nYour email address is confirmed and your account is ready.\n\n{{status}}\n\nOne thing is worth doing now: [turn on two-step login]({{site}}/account/settings). It protects your account with a code from your phone.' },
      { wait: 3, subject: 'How the plans work', body: 'Hello {{name}},\n\nEveryone in a plan gets the same percentage, worked out from what the plan earned or lost after costs. A month can be negative.\n\n- [Compare the plans]({{site}}/compare)\n- [How returns are earned, and lost]({{site}}/how-returns-are-earned)\n- [Fees]({{site}}/fees)' },
      { wait: 5, subject: 'Questions? Talk to a person', body: 'Hello {{name}},\n\nIf something is not clear, you can [book a call]({{site}}/book-a-call) or reply to this email. A person will answer.\n\nThis is the last of our welcome emails.' },
    ],
  },
  enquiry: {
    name: 'After a sales question', when: 'Starts when someone asks about plans or loans. Stops when they book a call, become a customer or are closed.', why: 'You receive this because you sent us a question.',
    steps: [
      { wait: 2, subject: 'Did we answer your question?', body: 'Hello {{name}},\n\nYou wrote to us a couple of days ago. If anything is still open, reply to this email and tell us.\n\nMany answers are also on the [help page]({{site}}/help).' },
      { wait: 5, subject: 'Would a call be easier?', body: 'Hello {{name}},\n\nSome questions are quicker to talk through. You can [choose a time for a call]({{site}}/book-a-call) that suits you.\n\nIf you have what you need, there is nothing to do. This is our last email about your question.' },
    ],
  },
};
