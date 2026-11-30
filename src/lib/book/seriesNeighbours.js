// seriesNeighbours.js — "Book N of M", and the volumes either side.
//
// v0.75. The series block on a book page drew one dot per volume, each a link,
// until the series passed six books; then it switched to a progress track with
// no links at all. Temeraire has nine, so /book/throneofjade%7Cnaominovik
// linked to none of its own series. Previous / next are the two links a reader
// actually wants from a series volume ("what comes after X" is in the query
// export), and they exist at every series length.
//
// Built from CATALOG volumes only (series_volumes: duplicate editions already
// collapsed, the same source as SeriesPage, og-prerender.js and sitemap.js).
// The dot strip also merges Hardcover's list, whose entries may have no row;
// a prev/next link to one would be a link to the not-found view.

import { bookKey } from './bookHelpers';

/**
 * Normalise a volume from either source to { t, key, n }.
 *   - seed (og-prerender.js): { title, author, share_key, position_in_series }
 *   - client (rowToSeriesBook): { t, a, bookId, s: { n } }
 * Returns null for a volume that cannot be addressed.
 */
export function toVolume(v) {
  if (!v) return null;
  if (v.share_key !== undefined || v.title !== undefined) {
    const key = v.share_key;
    if (!key || key.startsWith('|') || key.endsWith('|')) return null;
    return { t: v.title, key, n: v.position_in_series ?? null };
  }
  if (!v.t || !v.a) return null;
  return { t: v.t, key: bookKey(v), n: v.s?.n ?? null };
}

/**
 * Where the current book sits in its series, and its neighbours.
 *
 * @param {Array}  volumes   raw volumes (either shape), in reading order
 * @param {object} current   { keys: string[] } — every key this book answers to
 *                           (the canonical share key and the client bookKey can
 *                           differ in a legacy spelling; either is a match)
 * @param {number|null} total  series.total_books, when known
 * @returns {{ n: number|null, total: number|null, prev: object|null, next: object|null } | null}
 *          null when the book is not among the volumes (nothing true to say)
 */
export function seriesNeighbours(volumes, current, total = null) {
  const vols = (volumes || []).map(toVolume).filter(Boolean);
  // A positioned list sorted by position; unpositioned volumes keep their order
  // after it. Same rule as fetchBooksInSeriesByName (nullsFirst: false).
  const sorted = [...vols].sort((a, b) => (a.n ?? Infinity) - (b.n ?? Infinity));

  const keys = new Set((current?.keys || []).filter(Boolean));
  const idx = sorted.findIndex((v) => keys.has(v.key));
  if (idx === -1) return null;

  const here = sorted[idx];
  // Position: the stored one, never the array index — a catalog missing book 1
  // would otherwise call book 2 "Book 1".
  const n = here.n != null && Number.isFinite(Number(here.n)) ? Number(here.n) : null;

  // "of M": the series' own total when it is plausible, else nothing. The count
  // we happen to hold is NOT the size of the series (66% of series pages hold
  // one book — 2026-09-08 diagnostic), so it is never used as M.
  const m = Number(total);
  const ofTotal = Number.isInteger(m) && m > 0 && (n == null || m >= n) ? m : null;

  return {
    n,
    total: ofTotal,
    prev: idx > 0 ? sorted[idx - 1] : null,
    next: idx < sorted.length - 1 ? sorted[idx + 1] : null,
  };
}
