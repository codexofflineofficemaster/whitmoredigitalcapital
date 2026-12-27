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

/**
 * Words that sell. On top of the rules above: a promise, a rate or a licence in the other languages of our texts, and pressure and invented reviews in all of them.
 * They are looked for in every text, whatever language it says it is in. A second person still reads everything, because no list finds every wording.
 */
const SELLS = [
  [/garant/i, 'a guarantee'],
  [/sin (ningún )?riesgo|sem (qualquer )?risco|sans (aucun )?risque|ohne (jedes )?risiko|risikofrei|risikolos/i, 'no risk'],
  [/(rend|ertr[aä]g|ganan|gain|lucro|retorno|zins|inter[eé]s|juros|intérêt)[^.!?]{0,40}\d\s?%|\d\s?%[^.!?]{0,40}(rend|ertr[aä]g|ganan|gain|lucro|retorno|zins|juros|intérêt)|\d\s?%\s*(a|per|each|al|por|ao|par|pro|im)\s*(year|month|annum|año|mes|ano|mês|an|mois|jahr|monat)(?!\p{L})|\d\s?%[^.!?]{0,10}\bAP[RY]\b|\bAP[RY]\b[^.!?]{0,20}\d/iu, 'a specific rate or return'],
  [/licencia|licenciad|licença|agré[ée](?!able)|lizenz|zugelassen|reguliert|regulad[oa]|régulé|autorizad|autorisé/i, 'a licence'],
];
const PRESSES = [
  [/\blast chance\b|\bact (now|fast|today)\b|\bhurry\b|\b(only today|today only)\b|\b(offer|deal|rate|chance)s? (ends?|expires?|closes?)\b|\bends (today|tonight|tomorrow|soon)\b|\blimited (time|places|spots|offer)\b|\b(only|just) \d+ (places|spots|seats|days|hours) left\b|\bbefore it('s| is) too late\b|\b(don't|do not) miss\b/i, 'a deadline or pressure'],
  [/última oportunidad|act[uú]e (ya|ahora)|s[oó]lo hoy|oferta (termina|caduca|acaba|expira)|plazas limitadas|tiempo limitado|últim[oa]s (plazas|horas|días)|dese prisa|no (se )?lo pierda|última (oportunidade|chance)|(só|somente|apenas) hoje|vagas limitadas|tempo limitado|últim[oa]s (vagas|dias)|não perca|aja (já|agora)/i, 'a deadline or pressure'],
  [/dernière chance|aujourd'hui seulement|seulement aujourd'hui|offre (se termine|expire|prend fin)|places limitées|durée limitée|derni[eè]res (places|heures)|dépêchez|ne manquez pas|agissez (vite|maintenant)|letzte (chance|plätze|stunden|tage)|nur (noch )?heute|angebot (endet|läuft|gilt nur)|begrenzte (plätze|zeit)|beeilen sie|jetzt (handeln|zugreifen)|nicht verpassen/i, 'a deadline or pressure'],
  [/★|\b(5|five)[- ]stars?\b|\b(customers?|clients?|investors?) (say|says|said|love|loves|rated?)\b|\b(customer|client) (reviews?|testimonials?)\b|clientes (dicen|opinan|dizem)|testimoni|depoimento|testemunho|(5|cinco) estrel|clients (disent|témoignent)|témoignage|avis (de |d')?(nos )?clients?|(5|cinq) étoiles|kunden (sagen|berichten)|kundenstimme|kundenbewertung|erfahrungsbericht|(5|fünf) sterne/i, 'a review. Real ones are shown on the reviews page only'],
];
const DENIED = /(?<![\p{L}'])(no|not|never|none|nicht|kein\p{L}*|nunca|ningún|ninguna|não|nenhum\p{L}*|ne|n'\p{L}+|pas|aucune?|without)(?![\p{L}])/iu;
export function checkSelling(...texts) {
  const out = checkClaims(...texts);
  for (const s of unmark(texts.join('\n')).split(/(?<=[.!?])\s+|\n+/)) for (const [re, what] of [...SELLS, ...PRESSES]) {
    // A denial excuses only a guarantee, a risk or a licence ("returns are not guaranteed"), and has to stand outside the words that were found. "No fees and 12% a year" is still a rate.
    const m = s.match(re); if (m && !(['a guarantee', 'no risk', 'a licence'].includes(what) && DENIED.test(s.replace(m[0], ' ')))) out.push(`This reads as claiming ${what}. Text: "${s.trim().slice(0, 140)}"`);
  }
  return [...new Set(out)];
}
