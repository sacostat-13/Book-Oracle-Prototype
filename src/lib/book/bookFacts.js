// bookFacts.js — one or two plain sentences about a book, from its own fields.
//
// v0.75. Google's verdict on /book/throneofjade%7Cnaominovik (crawled
// 2026-11-28 on the fixed render, still "Crawled – currently not indexed") was
// on a page whose only prose was the publisher's blurb — the same words every
// retailer carries. These sentences are the cheapest text on the page that is
// ours: what the catalog knows (series and position, pages, prose and depth on
// the Oracle's 1-5 scale), said in words.
//
// No AI, no invention: every clause comes from a column, and a clause whose
// column is empty is left out rather than written as "unknown". This is not the
// editorial "why read it" line — that one is human-reviewed and comes later.

/**
 * @param {object} book   client book: { t, a, pp, c, p, s: { name, n } }
 * @param {object} opts
 * @param {Function} opts.t        i18n lookup
 *  * @param {string}   [opts.author] display author (displayAuthor(book))
 * @param {string}   [opts.genre]  first genre name, when known
 * @returns {string[]} zero, one or two sentences
 */
export function bookFactSentences(book, { t, author, genre } = {}) {
  if (!book?.t || typeof t !== 'function') return [];
  const out = [];
  const who = author || book.a;

  const series = book.s?.name || null;
  const n = book.s?.n;
  if (who) {
    if (series && n != null && Number.isFinite(Number(n))) {
      out.push(t('bookPage.facts.seriesPosition', { title: book.t, n: Number(n), series, author: who }));
    } else if (series) {
      out.push(t('bookPage.facts.series', { title: book.t, series, author: who }));
    } else if (genre) {
      out.push(t('bookPage.facts.genre', { title: book.t, author: who, genre }));
    }
  }

  const bits = [];
  const pages = Number(book.pp);
  if (Number.isFinite(pages) && pages > 0) bits.push(t('bookPage.facts.pages', { pages }));
  if (book.c >= 1 && book.c <= 5) bits.push(t('bookPage.facts.prose', { level: t(`bookPage.proseLevels.${book.c}`) }));
  if (book.p >= 1 && book.p <= 5) bits.push(t('bookPage.facts.depth', { level: t(`bookPage.depthLevels.${book.p}`) }));
  if (bits.length) {
    // " · ", not a conjunction: "prose: easy and depth: light" reads worse
    // than a list, and a separator needs no grammar in either language.
    out.push(t('bookPage.facts.glance', { list: bits.join(' · ') }));
  }
  return out;
}
