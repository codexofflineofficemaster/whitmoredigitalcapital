/** Whole days in UTC, written as YYYY-MM-DD. */
export const today = () => new Date().toISOString().slice(0, 10);
export const addDays = (day, n) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
/** The same day some months later, or the last day of that month when it is shorter. */
export function addMonths(day, n) {
  const [y, m, d] = day.split('-').map(Number), last = new Date(Date.UTC(y, m + n, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
}
export const nextMonth = (day) => `${addMonths(`${day.slice(0, 7)}-01`, 1)}`;
export const months = (n) => `${n} month${Number(n) === 1 ? '' : 's'}`;
