/**
 * Reviews from people who have an account with us. Nobody on the team can write, change or score one.
 * A review can be held back only for a reason on the public list, and the page says how many were, so bad reviews cannot quietly disappear.
 */
import { all, one, run, now, setting } from './db.js';
import { canSend, fill, link, queueMarketing } from './mail.js';
import { suppressed } from './suppression.js';

export const HOLD = { private: 'It shows private details about someone', abuse: 'It is abusive or threatening', spam: 'It is an advert or spam', other: 'It is not about Whitmore', returns: 'It promises or quotes a return, which we may not publish' };
export const reviewsOn = () => setting('reviews_on') === '1';
export const myReview = (customerId) => one('SELECT * FROM sales_reviews WHERE customer_id=?', customerId);
/** Any change goes back to be read again before it shows. */
export function saveReview(c, { rating, body, name }) {
  run(`INSERT INTO sales_reviews(customer_id,name,rating,body,created,updated) VALUES(?,?,?,?,?,?)
    ON CONFLICT(customer_id) DO UPDATE SET name=excluded.name,rating=excluded.rating,body=excluded.body,status='waiting',reason=NULL,reply=NULL,updated=excluded.updated`, c.id, name, rating, body, now(), now());
}
export const published = () => all("SELECT r.*,c.created joined FROM sales_reviews r JOIN customers c ON c.id=r.customer_id WHERE r.status='published' ORDER BY r.updated DESC LIMIT 200");
export function score() {
  const s = one("SELECT count(*) n,avg(rating) mean FROM sales_reviews WHERE status='published'"), by = Object.fromEntries(all("SELECT rating,count(*) n FROM sales_reviews WHERE status='published' GROUP BY rating").map((x) => [x.rating, x.n]));
  return { n: s.n, mean: s.n ? Math.round(s.mean * 10) / 10 : null, by: [5, 4, 3, 2, 1].map((r) => [r, by[r] || 0]), held: one("SELECT count(*) n FROM sales_reviews WHERE status='held'").n, waiting: one("SELECT count(*) n FROM sales_reviews WHERE status='waiting'").n };
}
/** Asks every account holder once, the same way, some time after they joined. Nobody is picked for being happy. */
export function askForReviews() {
  const days = Number(setting('reviews_ask_days'));
  if (!reviewsOn() || !(days > 0) || !canSend() || !setting('postal_address')) return;
  const t = one("SELECT * FROM templates WHERE key='review_ask'");
  for (const c of all(`SELECT * FROM customers c WHERE verified=1 AND disabled=0 AND created<=? AND NOT EXISTS(SELECT 1 FROM sales_asked WHERE customer_id=c.id) AND NOT EXISTS(SELECT 1 FROM sales_reviews WHERE customer_id=c.id) ORDER BY id LIMIT 50`, new Date(Date.now() - days * 864e5).toISOString())) {
    run('INSERT INTO sales_asked VALUES(?,?)', c.id, now());
    if (suppressed('email', c.email, 'email')) continue;
    const v = { name: c.name.split(' ')[0], link: link('/account/review') };
    queueMarketing(c.email, fill(t.subject, v), fill(t.body, v), 'You receive this because you have an account with us.');
  }
}
