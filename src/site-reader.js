/**
 * Reads the public website of one company and finds the general email address of its office. It behaves like a polite visitor:
 * it follows robots.txt, opens at most four pages, one after another, and takes only an address like info@ on the company's own domain.
 * A website that says it wants no advertising gives nothing. Private networks are refused by fetchPage().
 */
import { fetchPage, toText } from './rates.js';

const GENERAL = /^(info|infos|information|informations|informacion|contact|contacts|contacto|contato|contatti|kontakt|hello|hallo|hola|office|buero|buro|mail|email|post|service|services|sales|vertrieb|ventas|enquiries|enquiry|inquiries|inquiry|general|team|welcome|bonjour|accueil|admin|administration|sekretariat|secretariat|reception|empfang|support|zentrale)$/i;
/** An address of an office, not of a person. */
export const isGeneral = (email) => GENERAL.test(String(email || '').split('@')[0].replace(/[._-]?(de|en|fr|es|it|uk|us|eu)$/i, ''));
/** The names in many languages under which a website says that it wants no advertising. In Germany and Austria this often stands in the legal notice. */
const NO_ADS = [/unsolicited (advert|commercial|marketing|promotional|email|e-mail)/i, /(no|not)\b[^.]{0,60}\b(marketing|sales|advertising) (emails?|e-mails?|enquir|inquir|calls)/i, /nicht ausdr(ü|ue)cklich angeforderte\w*\s+(von\s+)?werbung/i, /(widerspr\w+|untersag\w+|keine)[^.]{0,160}(werbe-?(e-?)?mails?|werbung|werbliche)/i, /(werbung|werbe-?(e-?)?mails?)[^.]{0,160}(widerspr\w+|untersagt|unerw(ü|ue)nscht)/i, /publicit[ée] non (sollicit|d[ée]sir)/i, /(publicidad|correos?) no (solicitad|desead)/i, /pubblicit[àa] non (richiest|desiderat)/i, /publicidade n[ãa]o solicitada/i];
export const wantsNoAds = (text) => NO_ADS.some((r) => r.test(text));
const base = (host) => host.toLowerCase().replace(/^www\./, '');
const sameSite = (a, b) => a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`);

/** Whether robots.txt lets a program without a group of its own read this path. The longest rule that fits decides, and at the same length the permission. */
export function allowed(robots, path) {
  const rules = []; let mine = false, inAgents = false;
  for (const raw of String(robots).split(/\r?\n/)) {
    const m = raw.replace(/#.*/, '').match(/^\s*([\w-]+)\s*:\s*(.*?)\s*$/); if (!m) continue; const k = m[1].toLowerCase(), v = m[2].slice(0, 200).replace(/\*+/g, '*');
    if (k === 'user-agent') { const me = v === '*' || v.toLowerCase() === 'sitereader'; mine = inAgents ? mine || me : me; inAgents = true; continue; }
    inAgents = false; if (mine && ['allow', 'disallow'].includes(k) && v) rules.push({ yes: k === 'allow', n: v.length, re: new RegExp(`^${v.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$')}`) });
  }
  const fit = rules.filter((r) => r.re.test(path)).sort((a, b) => b.n - a.n || b.yes - a.yes)[0]; return !fit || fit.yes;
}
const decode = (s) => String(s).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(Number(n), 0x10ffff))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(Math.min(parseInt(n, 16), 0x10ffff))).replace(/&commat;/g, '@').replace(/&period;/g, '.').replace(/&amp;/g, '&');
/** General addresses on this website's own domain, in the order in which they stand there. */
export function addressesIn(html, host) {
  const found = new Set(); for (const m of decode(html).matchAll(/[a-z0-9][a-z0-9._+-]{0,40}@[a-z0-9][a-z0-9.-]{1,80}\.[a-z]{2,20}/gi)) { const a = m[0].toLowerCase(); if (isGeneral(a) && sameSite(a.split('@')[1], base(host))) found.add(a); } return [...found];
}
const CONTACT = /contact|kontakt|contatt|contato|impressum|imprint|legal|mentions|aviso|about|ueber-uns/i;
function contactPages(html, at) {
  const out = []; for (const m of html.matchAll(/<a\b[^>]*\bhref\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]{0,200}?)<\/a>/gi)) { let u; try { u = new URL(decode(m[1]), at); } catch { continue; } if (u.protocol !== 'https:' || !sameSite(base(u.hostname), base(at.hostname)) || !(CONTACT.test(u.pathname) || CONTACT.test(toText(m[2]))) || /\.(pdf|jpe?g|png|zip|docx?)$/i.test(u.pathname)) continue; u.hash = ''; if (!out.includes(u.href)) out.push(u.href); }
  // The contact page and the legal notice say most.
  const rank = (u) => (/contact|kontakt|contatt|contato/i.test(u) ? 0 : /impressum|imprint|legal|mentions|aviso/i.test(u) ? 1 : 2); return out.sort((a, b) => rank(a) - rank(b)).slice(0, 3);
}
/** Returns { email, why }. email is '' when nothing may be taken, and why says it in words. */
export async function readOffice(website, { read = fetchPage, signal } = {}) {
  let at; try { at = new URL(String(website).replace(/^http:/i, 'https:')); } catch { return { email: '', why: 'The website address is not valid.' }; }
  const get = (u) => { signal?.throwIfAborted(); return read(u, 3, { max: 15e5, timeout: 9000 }); }, status = (e) => Number(/error (\d{3})/.exec(e.message)?.[1]) || 0;
  let robots = ''; try { robots = await get(new URL('/robots.txt', at).href); } catch (e) { const s = status(e); if (!(s >= 400 && s < 500)) return { email: '', why: 'The website could not be reached.' }; }
  if (/^\s*</.test(robots)) robots = '';
  const may = (u) => { const x = new URL(u); return allowed(robots, x.pathname + x.search); };
  if (!may(at.href)) return { email: '', why: 'The website does not let programs read it.' };
  let home; try { home = await get(at.href); } catch { return { email: '', why: 'The website could not be read.' }; }
  const pages = [home]; for (const u of contactPages(home, at)) if (may(u)) try { pages.push(await get(u)); } catch { signal?.throwIfAborted(); /* one page less */ }
  if (pages.some((p) => wantsNoAds(toText(p)))) return { email: '', why: 'The website says that it does not want advertising by email.' };
  const list = pages.flatMap((p) => addressesIn(p, at.hostname)); return list.length ? { email: list[0], why: '' } : { email: '', why: 'No general address, such as info@, stands on the website.' };
}
