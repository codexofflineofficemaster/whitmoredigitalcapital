/** Who is looking at a chat and who is typing. Kept in memory only: losing it on a restart does no harm. */
const seen = { visitor: new Map(), visitorTyping: new Map(), staff: new Map(), staffTyping: new Map() };
const LAST = { visitor: 25e3, visitorTyping: 6e3, staff: 15e3, staffTyping: 6e3 };
export const mark = (what, id) => seen[what].set(id, Date.now());
export const clear = (what, id) => seen[what].delete(id);
export const is = (what, id) => Date.now() - (seen[what].get(id) || 0) < LAST[what];
setInterval(() => { for (const m of Object.values(seen)) for (const [k, at] of m) if (Date.now() - at > 36e5) m.delete(k); }, 6e5).unref();
