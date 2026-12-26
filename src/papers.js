/** Connects customer documents to investments and loans. Called once when the server starts. */
import { links } from './links.js';
import { signedInvestment } from './invest.js';
import { issueFor, signedFor, outstanding, onSigned, dropFor, fail } from './documents.js';

export function connectPapers() {
  links.papersOn = true;
  // The money system sends its own email about the next step, so the document does not send a second one.
  links.paper = (event, customerId, words, key) => issueFor(event, customerId, words, key, { quiet: true }).some((d) => d.needs_sign && d.status !== 'signed');
  links.signed = signedFor;
  links.dropPaper = dropFor;
  links.cleared = (customerId) => {
    const l = outstanding(customerId);
    if (l.length) fail(`Before this, sign these under Documents in your account: ${l.map((d) => d.title).join(', ')}.${l.some((d) => d.status === 'declined') ? ' You declined one of them, so ask us for a new copy.' : ''}`, 409);
  };
  onSigned('investment', ({ key }) => signedInvestment(key));
}
