// Finds the translation of a piece of English text. Shared by the server (src/i18n) and the browser (translate.js).
const MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Sept: 8, Oct: 9, Nov: 10, Dec: 11, January: 0, February: 1, March: 2, April: 3, June: 5, July: 6, August: 7, September: 8, October: 9, November: 10, December: 11 };
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join('|');
const DATE = `(?:(?:(?:${DAYS.join('|')}) )?\\d{1,2} (?:${MONTH})(?: \\d{4})?|(?:${MONTH}) \\d{4})\\b`;
const NUMBER = '\\d{1,2}:\\d{2}|\\d+(?:[.,]\\d+)*';
const TOKEN = new RegExp(`(${DATE}|${NUMBER}|\\{[a-z]+\\})`, 'g'), VALUE = new RegExp(`${DATE}|${NUMBER}`, 'g');
const isDate = new RegExp(`^${DATE}$`), isName = /^\{[a-z]+\}$/;
const literal = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const tidy = (s) => s.replace(/\s+/g, ' ').trim();

/** The parts of a translation, where a number or name from the English text goes back in. Null when they cannot be paired. */
function pair(from, to) {
  const have = from.match(TOKEN) || [], used = new Set(), parts = to.split(TOKEN);
  for (let i = 1; i < parts.length; i += 2) {
    const at = have.findIndex((x, n) => x === parts[i] && !used.has(n));
    const again = at < 0 ? have.indexOf(parts[i]) : at;
    if (again < 0) return null;
    used.add(again); parts[i] = again;
  }
  return used.size === have.length ? parts : null;
}

/**
 * words: { English: translation }. An entry written with example figures ("3 months") also serves other figures ("12 months").
 * A name in braces, such as {name}, stands for any text, and what it stands for is translated too when it is known.
 */
export function dictionary(words, locale, extra = () => undefined) {
  const exact = new Map(), figures = new Map(), names = [], kept = new Map();
  const full = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }), short = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const month = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' });
  const week = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' });
  const day = (s) => {
    const parts = s.split(' '); if (parts.length === 2 && parts[0] in MONTHS) return month.format(new Date(Date.UTC(Number(parts[1]), MONTHS[parts[0]], 1)));
    const name = DAYS.indexOf(parts[0]); if (name >= 0) parts.shift();
    const [d, m, y] = parts, text = (y ? full : short).format(new Date(Date.UTC(Number(y) || 2028, MONTHS[m], Number(d))));
    // 2 January 2028 is a Sunday.
    return name >= 0 ? `${week.format(new Date(Date.UTC(2028, 0, 2 + name)))}, ${text}` : text;
  };
  const value = (s) => (isDate.test(s) ? day(s) : s);
  for (const [from, to] of Object.entries(words)) {
    if (!to) continue;
    exact.set(from, to);
    const tokens = from.match(TOKEN); if (!tokens) continue;
    const parts = pair(from, to); if (!parts) continue;
    if (tokens.some((t) => isName.test(t))) names.push([new RegExp(`^${from.split(TOKEN).map((p, i) => (i % 2 ? (isName.test(p) ? '(.+?)' : `(${DATE}|${NUMBER})`) : literal(p))).join('')}$`, 's'), parts, from.replace(TOKEN, '').length]);
    else { const k = from.replace(VALUE, '\u0000'); if (!figures.has(k)) figures.set(k, parts); }
  }
  // The pattern with the most fixed words is the closest one.
  names.sort((a, b) => b[2] - a[2]);
  const put = (parts, values) => parts.map((p, i) => (i % 2 ? values[p] : p)).join('');
  function look(s, deep = 0) {
    const whole = exact.get(s) ?? extra(s); if (whole !== undefined) return whole;
    const figure = figures.get(s.replace(VALUE, '\u0000')); if (figure) return put(figure, s.match(VALUE).map(value));
    if (!/\p{L}{2}/u.test(s.replace(new RegExp(DATE, 'g'), ''))) return s.replace(new RegExp(DATE, 'g'), day);
    const several = deep ? undefined : sentences(s); if (several !== undefined) return several;
    for (const [re, parts] of names) { const m = re.exec(s); if (m) return put(parts, m.slice(1).map((x) => (deep < 3 && look(x, deep + 1)) || value(x))); }
    return undefined;
  }
  /** Text made of sentences that are each known. Links are numbered per sentence, so only one of them may have any. */
  function sentences(s) {
    const list = s.split(/(?<=[.!?]) (?=[\p{Lu}<])/u); if (list.length < 2 || list.filter((x) => x.includes('<')).length > 1) return undefined;
    const done = list.map((x) => exact.get(x) ?? (figures.has(x.replace(VALUE, '\u0000')) ? put(figures.get(x.replace(VALUE, '\u0000')), x.match(VALUE).map(value)) : undefined));
    return done.includes(undefined) ? undefined : done.join(' ');
  }
  /** The translation, or undefined when there is none. */
  return (text) => {
    const s = tidy(text); if (!s) return text;
    if (kept.has(s)) return kept.get(s);
    const found = look(s);
    if (kept.size > 20000) kept.clear();
    kept.set(s, found); return found;
  };
}
