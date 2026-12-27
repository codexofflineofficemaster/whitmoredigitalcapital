/**
 * Sorts what people write, with plain rules that work while every AI is off. Rules about stopping, complaints and safety always win over what an AI thinks.
 * A person can correct the label. When in doubt a message is a question, so that somebody reads it.
 */
export const LABELS = { interested: 'Interested', question: 'Question', not_now: 'Not now', wrong_person: 'Wrong person', stop: 'Stop', complaint: 'Complaint', booking: 'Call booked' };
/** Why AI stops until a person has looked. pause: selling stops as well. */
export const RISKS = {
  human: { name: 'They asked for a person', pause: false }, complaint: { name: 'Complaint', pause: true }, legal: { name: 'Legal question', pause: true }, tax: { name: 'Tax question', pause: true },
  distress: { name: 'They seem in distress, confused or pressured', pause: true }, money: { name: 'Money was already sent', pause: true }, fraud: { name: 'Suspected fraud', pause: true },
};
const words = (s) => new RegExp(`(?<![\\p{L}\\p{N}])(?:${s})(?![\\p{L}\\p{N}])`, 'iu');
const STOP = words("unsubscribe|remove me|take me off|stop (?:emailing|mailing|contacting|writing|calling|texting|messaging|sending)|(?:do not|don't|dont|never) (?:e-?mail|contact|call|write|text|message)(?: to)? (?:me|us)|no more (?:e-?mails|messages|calls)|leave me alone|dar(?:me)? de baja|no me (?:contacte[ns]?|escrib[ae]n?|llame[ns]?)|cancelar (?:a )?inscriç[ãa]o|n[ãa]o me (?:contacte[m]?|escreva[m]?|ligue[m]?)|d[ée]sabonne[rz]?(?:-moi)?|d[ée]sinscri\\w+|ne (?:me|m')\\s?(?:contactez|[ée]crivez|appelez) plus|abmelden|abbestellen|nicht mehr (?:kontaktieren|schreiben|anrufen)|keine (?:weiteren )?(?:e-?mails|nachrichten)");
/** The same words alone, or in a short answer to one of our own sales emails. */
const SHORT_STOP = words('stop|remove|opt[ -]?out|baja|parar|arr[êe]te[rz]?|stopp');
const FORMAL = words('(?:this is|make|file|raise|lodge|submit|have|my|a) (?:a )?(?:formal |official )?complaint|(?:want|wish|like|need|going) to complain|presentar una queja|fazer uma reclama[çc][ãa]o|d[ée]poser une r[ée]clamation|beschwerde einreichen');
const RULES = [
  ['distress', words("suicid\\w*|kill myself|end my life|want to die|hurt myself|can(?:no|')t cope|desperate|lost everything|(?:i am|i'm|feel(?:ing)?|so|very) (?:confused|pressured|scared)|pressur(?:ed|ing) me|suicidio|selbstmord")],
  ['fraud', words("scam\\w*|fraud\\w*|phishing|impersonat\\w*|hacked|stole|stolen|estafa|fraude|golpe|arnaque|betrug")],
  ['money', words("(?:sent|transferred|paid|deposited|wired)\\b[^.!?\\n]{0,40}(?:money|btc|bitcoin|usdt|usdc|eth|crypto|funds|coins|dollars|euros|pounds|[$€£]\\s?\\d+|\\d+\\s?(?:usd|eur|gbp|usdt|btc|eth))|(?:money|funds|payment|deposit|withdrawal|coins|crypto)\\b[^.!?\\n]{0,25}(?:not arrived|never arrived|missing|gone|stuck|disappeared)")],
  ['complaint', words("complaints?|complain(?:ing)?|ombudsman|report you|queja|reclama[çc][ãa]o|r[ée]clamation|beschwerde")],
  ['legal', words("lawyer|attorney|solicitor|lawsuit|sue (?:you|whitmore)|court|legal (?:action|advice|question)|subpoena|abogado|advogado|avocat|anwalt")],
  ['tax', words("tax(?:es|able|ation)?|impuestos?|impostos?|imp[ôo]ts?|steuern?")],
  ['human', words("human|real person|(?:speak|talk) (?:to|with) (?:a |an |some)?(?:one|body|person|agent|adviser|advisor)|a person|an agent|call me back")],
];
const WRONG = words("wrong (?:person|address|number)|not the right (?:person|contact)|no longer (?:work|with)|left the company|not responsible for|nobody (?:here )?by that name|persona equivocada|pessoa errada|mauvaise personne|falsche person");
const LATER = words("not (?:right )?now|not interested|no,? thanks?(?: you)?|maybe later|(?:later|next|after the) (?:this )?(?:week|month|quarter|year|summer|holidays)|too busy|no (?:budget|time)|not at the moment|ahora no|agora n[ãa]o|pas maintenant|kein interesse|jetzt nicht|no me interesa");
const YES = words("interested|sounds good|tell me more|send (?:me )?(?:more|details|information)|let'?s (?:talk|meet)|sign me up|yes,? please|i would like to (?:invest|borrow|join|start|book)|how (?:do|can) i (?:start|join|apply|begin)|me interesa|tenho interesse|int[ée]ress[ée]e?|interessiert");
const LINES = [['loans', words('loans?|borrow(?:ing)?|pr[ée]stamos?|empr[ée]stimos?|pr[êe]t|kredit')], ['partners', words('partner(?:ship)?|(?:as|an) advis[eo]r|refer clients')], ['company', words('company account|business account|corporate account|treasury')], ['investments', words('invest\\w*|(?:fixed|investment) (?:term|plan)s?|plans?|returns?|inversi[óo]n|investimento|anlage')]];
/** The product someone writes about, or ''. */
export const lineIn = (text) => LINES.find(([, re]) => re.test(text))?.[0] || '';
/** reply: it answers one of our own sales emails. Returns { label, risk, formal, sure }. sure: AI may not change the label. */
export function sort(text, { reply = false } = {}) {
  const s = String(text || '').trim(), short = s.split(/\s+/).length <= 6;
  const risk = RULES.find(([, re]) => re.test(s))?.[0] || '', formal = FORMAL.test(s);
  if (STOP.test(s) || (short && (/^\W*stop\W*$/i.test(s) || (reply && SHORT_STOP.test(s))))) return { label: 'stop', risk, formal, sure: true };
  if (risk === 'complaint' || formal) return { label: 'complaint', risk: 'complaint', formal, sure: true };
  if (WRONG.test(s)) return { label: 'wrong_person', risk, formal, sure: false };
  if (LATER.test(s)) return { label: 'not_now', risk, formal, sure: false };
  return { label: YES.test(s) ? 'interested' : 'question', risk, formal, sure: false };
}
/** Sentences that ask something. */
export const questionsIn = (text) => (String(text || '').match(/[^.!?\n]*\?+/g) || []).map((q) => q.trim()).filter((q) => q.split(/\s+/).length > 1).slice(0, 10).map((q) => q.slice(0, 400));
