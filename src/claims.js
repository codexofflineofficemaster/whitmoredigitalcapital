/**
 * Statements this site must not make. Checked on every page edit, article, plan, email design,
 * team reply and AI reply. A sentence that denies the claim ("returns are not guaranteed") is fine.
 */
import { unmark } from '../public/format.js';
import { say } from './opening.js';
const RULES = [
  [/\bfdic\b/i, 'FDIC cover. Crypto assets are not FDIC insured.'],
  [/\b(sipc|federally insured|government[- ]backed|fully (insured|backed))\b/i, 'insurance or government backing.'],
  [/\bguarante\w*/i, 'a guarantee. Returns, approvals and prices cannot be guaranteed.'],
  [/\brisk[- ]?free|\bno risk\b|\bzero risk\b|\bcannot lose\b|\bcan't lose\b/i, 'no risk. Customers can lose money.'],
  [/\b(licen[cs]ed|regulated|registered|authori[sz]ed|approved|chartered)\s+(by|with)\b/i, 'licensing. Licences are described only after they are checked in the public registers.'],
  [/\b(national bank|occ[- ]charter\w*|sec[- ]registered|registered investment advis\w+)\b/i, 'licensing. Licences are described only after they are checked in the public registers.'],
  [/\bfirst\b[^.!?]{0,40}\b(crypto|loan|lending|ai)\b[^.!?]{0,30}\bplatform\b/i, 'being first. Other crypto loan platforms exist.'],
  [/\bfixed[- ]deposits?\b|\bsavings account|\b(as safe as|safer than) a bank\b/i, 'a bank product. Crypto plans are not bank deposits.'],
  [/\b(earn|return|profit|yield)\w*\b[^.!?]{0,30}\b\d+(\.\d+)?\s?%/i, 'a specific return. Returns are shown only from published results.'],
  [/\b(send|transfer|deposit)\b[^.!?]{0,60}\b(wallet|address|bitcoin|btc|usdc|usdt|eth)\b|\b(must|need to|have to|please|first)\s+pay\b/i, 'asking for a payment. Deposits start only inside the account, and borrowers never pay before approval.'],
];
const DENIES = /\b(no|not|never|none|neither|nor|without|cannot|don't|doesn't|isn't|aren't|won't|can't|nobody|avoid|beware|scam\w*|warning)\b/i;
export function checkClaims(...texts) {
  const found = new Set();
  // Words that change at opening are read both ways.
  const all = texts.join('\n'), both = all.includes('[[') ? `${say(all, false)}\n${say(all, true)}` : all;
  for (const s of unmark(both).replace(/(?<=\w)\*\*(?=\w)/g, '').replace(/<[^>]+>/g, ' ').split(/(?<=[.!?])\s+|\n+/)) {
    for (const [re, why] of RULES) {
      const m = s.match(re);
      if (!m) continue;
      const denied = /no risk|zero risk|cannot lose|can't lose/i.test(m[0]) ? false : DENIES.test(s);
      if (!denied) found.add(`This reads as claiming ${why} Text: "${s.trim().slice(0, 140)}"`);
    }
  }
  return [...found];
}
/** For text about other people and companies, such as a regulator's rules or a reviewer's own licence. Licences may be described there, but not as ours. */
export const checkOthers = (...texts) => checkClaims(...texts).filter((x) => !/^This reads as claiming licensing/.test(x) || /\b(whitmore|we|our|ours|us)\b/i.test(x.slice(x.indexOf('Text:'))));
