// src/lib/util/dates.js — date helpers that respect the reader's local calendar.
//
// `new Date('2026-10-05')` is parsed as UTC midnight, which in Costa Rica
// (UTC-6) is 18:00 on Oct 4 — so a book finished on the 5th was displayed as
// finished on the 4th. Postgres `date` columns (read_books.read_at and friends)
// arrive as bare "YYYY-MM-DD" strings, so anything that displays one must parse
// it as a local calendar day. Use parseIsoDate for that.

/**
 * Parse an ISO date or timestamp. A bare "YYYY-MM-DD" becomes local midnight of
 * that calendar day; anything longer is handed to `Date` unchanged.
 *
 * @param {string | null | undefined} value
 * @returns {Date | null} null for empty or unparseable input
 */
export function parseIsoDate(value) {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
  const date = match
    ? new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
    : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * The local calendar day of a date or timestamp, as "YYYY-MM-DD". Groups a
 * reading log by the reader's day; `toISOString()` grouped by the UTC day, so
 * an evening in Costa Rica landed on tomorrow.
 *
 * @param {string | Date | null | undefined} value
 * @returns {string} '' for empty or unparseable input
 */
export function localDayKey(value) {
  const d = value instanceof Date ? value : parseIsoDate(value);
  if (!d || Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Whole calendar days between a date and today, by the reader's calendar:
 * finished at 23:00 last night is 1 ("yesterday"), not 0. Never negative, so a
 * date in the future (clock skew, a typo) reads as today rather than "-1 days".
 *
 * @param {string | Date | null | undefined} value
 * @returns {number | null} null for empty or unparseable input
 */
export function calendarDaysAgo(value) {
  const d = value instanceof Date ? value : parseIsoDate(value);
  if (!d || Number.isNaN(d.getTime())) return null;
  const today = new Date();
  const a = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  const b = Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.max(0, Math.round((a - b) / 86400000));
}
