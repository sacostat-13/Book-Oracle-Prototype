// SeriesPage.jsx — v0.24
// Dedicated series page. Entry points:
//   - BookModal series section "View series" link
//   - BookPage series block
//   - Profile stats "Series in progress" cards
//   - Reading Plans after plan creation
//
// Data sources:
//   - User's collection (state) for read/wishlist/queue status
//   - fetchSeriesBooks (Hardcover → OL) for ordered book list
//   - fetchSeriesDescriptionFromWikipedia for description
//   - Hardcover featured_series for unreleased/upcoming books

import { useEffect, useState, useMemo } from 'react';
import { useData } from '../contexts/DataContext';
import { useRouter, RouteLink } from '../contexts/RouterContext';
import { useT } from '../contexts/I18nContext';
import { useDocumentMeta } from '../hooks/useDocumentMeta';
import { bookKey, buildBookPageParams } from '../lib/book/bookHelpers';
import { fetchSeriesBooks } from '../lib/sources/enrichmentService';
import { fetchSeriesDescriptionFromWikipedia, fetchBooksInSeriesByName, normalizeSeriesName, SERIES_INDEX_FLOOR } from '../lib/api/seriesService';
import BookCover from '../components/BookCover';
import { openBookTab } from '../lib/book/bookHelpers';
import BookMark from '../components/BookMark';
import GuestShelfCta from '../components/GuestShelfCta';
import ShareModal from '../components/ShareModal';
import { seriesShareUrl } from '../lib/share/shareService';
import { metaDescription } from '../lib/util/metaText';

// isAuthed/authPending/dataReady mirror BookPage and ListView. This route is
// in App.jsx's PUBLIC_ROUTES as of 2026-08-24 — before that every /series/ URL
// in the sitemap led a visitor from Google straight into the sign-in gate.
export default function SeriesPage({ isAuthed = true, authPending = false, dataReady = true }) {
  const { state, addToWishlist, addToReadNext, markAsRead, removeFromLibrary } = useData();
  const { route, go } = useRouter();
  const t = useT();

  const seriesName = route.params?.seriesName;
  const from      = route.params?.from      || 'dashboard';
  const fromLabel = route.params?.fromLabel || (t('about.featureDashboardTitle'));

  const [seriesBooks,    setSeriesBooks]    = useState([]);
  const [description,    setDescription]    = useState(null);
  const [loading,        setLoading]        = useState(true);
  const [actionLoading,  setActionLoading]  = useState(null); // bookKey being actioned
  // Whether the list came from our own catalog. A catalog list is authoritative
  // — it was reached through series_id, not a name match — so it skips the
  // name-corroboration guard below that exists to catch upstream mismatches.
  const [fromCatalog,    setFromCatalog]    = useState(false);
  // How many volumes the CATALOG holds, kept separately from what is rendered.
  // The rendered list can include upstream rows and the reader's own shelf; the
  // prerendered page a crawler sees cannot -- it has no upstream path. Indexing
  // has to be decided on the number both sides can see, or a page ends up
  // noindex for the bot and indexable for the renderer, which is the bot/human
  // divergence this page has already been fixed for twice.
  const [catalogCount,   setCatalogCount]   = useState(null);
  const [shareOpen,      setShareOpen]      = useState(false);
  // 'reading' | 'publication'. Only offered when every volume is dated and the
  // two orders actually differ — see pubOrder below.
  const [order,          setOrder]          = useState('reading');

  // v0.39: SEO/share title+description for this series. Not set in App.jsx's
  // generic route-title effect — this is the only place this page's title
  // /description gets set.
  //
  // 2026-09-08: this page also owns its CANONICAL, because the URL spelling is
  // not canonical on its own. normalizeSeriesName() strips a leading "the ", so
  // /series/Chronicles of Narnia and /series/The Chronicles of Narnia resolve to
  // one series row and serve the same list -- both are in the last 28 days of
  // Search Console, and each was telling Google it was the canonical one. The
  // catalog's own series.name is the tiebreak.
  //
  // Only trusted when the list came from the CATALOG. An upstream list carries
  // whatever name Hardcover or OpenLibrary used, which is not ours to declare
  // canonical -- and upstream is the path taken whenever the catalog holds 0 or
  // 1 book, currently two thirds of the series that rank. Falling back to the
  // requested pathname is exactly today's behaviour, so this can only improve
  // on it, never regress.
  const catalogSeriesName = fromCatalog ? seriesBooks[0]?.s?.name : null;
  useDocumentMeta({
    title: seriesName ? `${seriesName} series — The Books Oracle` : 'Series — The Books Oracle',
    // v0.75: same cut as the prerender (lib/util/metaText.js).
    description: metaDescription(description),
    canonicalPath: catalogSeriesName
      ? `/series/${encodeURIComponent(catalogSeriesName)}`
      : (typeof window !== 'undefined' ? window.location.pathname : undefined),
    // Asserting the floor while the catalog is still loading would ship a
    // noindex on a page that is about to be fine. Only decide once it answers.
    noindex: catalogCount != null && catalogCount < SERIES_INDEX_FLOOR,
  });

  // ── Fetch series data ───────────────────────────────────────────────────────
  useEffect(() => {
    if (!seriesName) { setLoading(false); return; }
    let cancelled = false;
    setLoading(true);

    // CATALOG FIRST, upstream only as a top-up.
    //
    // Until 2026-08-24 this called fetchSeriesBooks() — Hardcover, then
    // OpenLibrary — and never touched the catalog, while og-prerender.js served
    // crawlers a list built from books.position_in_series. Two sources behind
    // one URL is a cloaking exposure, and it is also just wrong: the ordering
    // Google indexed was not the ordering a reader saw.
    //
    // Upstream still runs when the catalog holds 0 or 1 book for the series, so
    // a thin series is still padded rather than looking broken. It cannot
    // OVERWRITE a real catalog list.
    setDescription(null);
    setOrder('reading');
    (async () => {
      let catalogBooks = [];
      let seriesRow = null;
      try {
        const res = await fetchBooksInSeriesByName(seriesName);
        catalogBooks = res.books || [];
        seriesRow = res.series || null;
      } catch { /* fall through to upstream */ }
      if (cancelled) return;
      setCatalogCount(catalogBooks.length);

      if (catalogBooks.length > 1) {
        setSeriesBooks(catalogBooks);
        setFromCatalog(true);
        setLoading(false);
      } else {
        let upstream = [];
        try { upstream = await fetchSeriesBooks(seriesName) || []; } catch { /* keep catalog */ }
        if (cancelled) return;
        const useUpstream = upstream.length > catalogBooks.length;
        setSeriesBooks(useUpstream ? upstream : catalogBooks);
        setFromCatalog(!useUpstream && catalogBooks.length > 0);
        setLoading(false);
      }

      // The description, in order of who wrote it.
      //
      // Until 2026-09-30 this page read ONLY Wikipedia and never looked at
      // series.description — so every description written for the catalog
      // (seriesDescriptions.mjs, the Oracle pass, the editorial top-series
      // pass) reached Googlebot through og-prerender and no human reader.
      //
      //   manual / oracle / wikipedia / NULL (hand-written, "precious")
      //                     → shown as-is, no Wikipedia call at all
      //   composed          → a placeholder assembled from catalog facts; true
      //                       but thin, so Wikipedia's prose wins when it exists
      //                       and the placeholder is only the fallback.
      const catalogDesc = seriesRow?.description?.trim() || null;
      const catalogIsPlaceholder = seriesRow?.description_source === 'composed';
      if (catalogDesc && !catalogIsPlaceholder) {
        if (!cancelled) setDescription({ description: catalogDesc });
        return;
      }

      // Wikipedia. The author used to come only from the reader's own shelves,
      // which are EMPTY for a signed-out visitor — so the one visitor this page
      // now exists for got the least corroborated lookup. Prefer the catalog's
      // own author and fall back to the shelves.
      const shelfAuthor = [...state.library, ...state.wishlist, ...state.readNext]
        .find((b) => b.s?.name === seriesName)?.a;
      const author = catalogBooks[0]?.a || shelfAuthor;
      let wiki = null;
      try {
        wiki = await fetchSeriesDescriptionFromWikipedia(seriesName, author);
      } catch { /* description is optional */ }
      if (cancelled) return;
      if (wiki) setDescription(wiki);
      else if (catalogDesc) setDescription({ description: catalogDesc });
    })();

    return () => { cancelled = true; };
    // The three shelves are read once, only to find an author to hand to
    // Wikipedia. Listing them would re-fetch the series and its description
    // every time any book anywhere in the collection changed — a network call
    // per shelf mutation, to arrive at the same answer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seriesName]);

  // ── Build merged ordered entry list ────────────────────────────────────────
  // Merge fetched books with collection books so every entry has status info.
  const entries = useMemo(() => {
    const collectionBooks = [...state.wishlist, ...state.library, ...state.readNext]
      .filter((b) => b.s?.name === seriesName);

    const seen = new Set();
    const merged = [];

    // Validate fetched books actually belong to this series.
    // Hardcover search can match a different series with a similar name.
    //
    // Two fixes, 2026-08-24:
    //  1. A CATALOG list is exempt. It was reached via series_id, so a name
    //     comparison can only lose — the canonical series.name may legitimately
    //     differ from the name in the URL.
    //  2. The local normalize() is gone in favour of normalizeSeriesName(),
    //     which is the one the SQL side uses. The local copy did NOT strip a
    //     leading "the ", so "The Godfather" failed a check "Godfather" passed
    //     — and a failed check discards the ENTIRE list, leaving only the
    //     reader's own shelf books. Signed out, that is an empty page.
    const fetchedSeriesName = seriesBooks[0]?.s?.name;
    const validSeriesBooks = fromCatalog
      ? seriesBooks
      : (fetchedSeriesName &&
         normalizeSeriesName(fetchedSeriesName) === normalizeSeriesName(seriesName)
          ? seriesBooks
          : []);

    // Start from fetched (ordered) list
    for (const b of validSeriesBooks) {
      const k = bookKey(b);
      if (seen.has(k)) continue;
      seen.add(k);
      // Overlay collection data if present
      const coll = collectionBooks.find((c) => bookKey(c) === k);
      merged.push(coll ? { ...b, ...coll, s: b.s } : b);
    }
    // Add collection books not in fetched list
    for (const b of collectionBooks) {
      const k = bookKey(b);
      if (seen.has(k)) continue;
      seen.add(k);
      merged.push(b);
    }

    // SECOND NET: collapse anything still sharing a position.
    //
    // series_volumes dedupes the CATALOG path in SQL (migration 20260908120000).
    // This list can also carry upstream rows -- Hardcover/OpenLibrary run
    // whenever the catalog holds 0 or 1 book, which is exactly the thin series
    // -- and shelf rows, and neither is deduped by anything but bookKey. An
    // omnibus and a single volume, or two editions whose author strings differ
    // by a period, still arrive as two "BOOK 2"s.
    //
    // A reader's own copy wins the collapse so their read/queued state survives
    // it. Unnumbered entries are never collapsed: with no position there is
    // nothing saying they are the same volume.
    const inCollection = (x) => collectionBooks.some((c) => bookKey(c) === bookKey(x));
    const atPosition = new Map();
    const deduped = [];
    for (const b of merged) {
      const n = b.s?.n;
      if (n == null) { deduped.push(b); continue; }
      const at = atPosition.get(n);
      if (at === undefined) { atPosition.set(n, deduped.length); deduped.push(b); continue; }
      // The reader's copy wins, but it carries no year of its own — keep the
      // catalog row's, or one shelf row silently disables publication order.
      if (!inCollection(deduped[at]) && inCollection(b)) deduped[at] = { ...b, fy: b.fy ?? deduped[at].fy };
    }

    // `??`, not `||`. Position 0 is the prequel numbering convention (book 0
    // of a series), and `0 || 999` sends it to the BOTTOM of a list whose
    // entire purpose is reading order -- the one ordering error a reader
    // reads as the page being broken.
    return deduped.sort((a, b) => (a.s?.n ?? 999) - (b.s?.n ?? 999));
  }, [seriesBooks, fromCatalog, state.library, state.wishlist, state.readNext, seriesName]);

  // ── Series metadata ─────────────────────────────────────────────────────────
  const firstBook = entries[0];
  const author    = firstBook?.a || '';
  // series.total_books is how many volumes the series HAS; entries.length is how
  // many we hold. They are different facts and printing only the first is how
  // the Crescent City page came to say "3" above a list of one book -- on the
  // site's highest-impression URL, for the query "how many books in crescent
  // city series". Both are kept, and the label below says so when they differ.
  const knownTotal = entries[0]?.s?.total || null;
  const total      = knownTotal || entries.length || null;
  const isPartial  = knownTotal != null && entries.length > 0 && entries.length < knownTotal;
  const publicationStatus = [...state.library, ...state.wishlist]
    .find((b) => b.s?.name === seriesName)?.s?.publicationStatus || 'unknown';

  const readCount   = entries.filter((b) => state.library.some((l) => bookKey(l) === bookKey(b))).length;
  const queuedCount = entries.filter((b) => state.readNext.some((l) => bookKey(l) === bookKey(b))).length;

  const progressPct = total ? Math.round((readCount / total) * 100) : 0;

  // ── Publication order ───────────────────────────────────────────────────────
  // Same rule as the prerender (og-prerender.js, "Publication order"): only
  // when EVERY listed volume is dated. An order with gaps is an ordering of
  // the rows we happened to date, presented as the series'. And only when it
  // differs from reading order — otherwise the toggle would switch nothing.
  const pubOrder = useMemo(() => {
    if (entries.length < 2 || !entries.every((b) => Number.isInteger(b.fy))) return null;
    const sorted = entries
      .map((b, i) => ({ b, i }))
      .sort((x, y) => (x.b.fy - y.b.fy) || (x.i - y.i))
      .map((x) => x.b);
    return sorted.some((b, i) => b !== entries[i]) ? sorted : null;
  }, [entries]);
  const shownEntries = order === 'publication' && pubOrder ? pubOrder : entries;

  // ── Status for a single book ─────────────────────────────────────────────────
  function bookStatus(b) {
    const k = bookKey(b);
    if (state.library.some((l)  => bookKey(l) === k)) return 'read';
    if (state.readNext.some((l) => bookKey(l) === k)) return 'queued';
    if (state.wishlist.some((l) => bookKey(l) === k)) return 'wishlisted';
    return 'none';
  }

  // ── Actions ─────────────────────────────────────────────────────────────────
  async function handleAction(b, action) {
    const k = bookKey(b);
    setActionLoading(k);
    try {
      if (action === 'wishlist') await addToWishlist(b);
      if (action === 'queue')    await addToReadNext(b);
      if (action === 'read')     await markAsRead(b);
      if (action === 'remove')   await removeFromLibrary(b);
    } finally {
      setActionLoading(null);
    }
  }

  // ── Guard ────────────────────────────────────────────────────────────────────
  if (!seriesName) {
    return (
      <div className="empty-state lv-empty">
        <div className="ornament"><BookMark animate /></div>
        <div className="empty-state-title">{t('seriesPage.notFound')}</div>
        <button className="btn-primary" onClick={() => go(from)}>{t('onboarding.back')}</button>
      </div>
    );
  }

  return (
    <div className="series-page">
      {/* Breadcrumb */}
      <div className="breadcrumb">
        <a onClick={() => go(from)}>{fromLabel}</a>
        {' · '}
        <span className="lv-hl-muted">{seriesName}</span>
      </div>

      {/* Hero */}
      <div className="series-page-hero">
        <div className="page-head__eyebrow">
          {t('seriesPage.seriesLabel')}
          {publicationStatus === 'ongoing' && (
            <span className="series-page-status-pill series-page-status-ongoing">
              {t('seriesPage.statusOngoing')}
            </span>
          )}
          {publicationStatus === 'complete' && (
            <span className="series-page-status-pill series-page-status-complete">
              {t('seriesPage.statusComplete')}
            </span>
          )}
        </div>

        <h1 className="series-page-title">{seriesName}</h1>
        {author && <div className="series-page-author">{author}</div>}

        {/* Progress bar — personal, so only for a signed-in reader. "0 of 7"
            read is not a fact about the series. */}
        {isAuthed && total && total > 0 && (
          <div className="series-page-progress">
            <div className="series-page-progress-bar">
              <div
                className="series-page-progress-fill"
                style={{ '--sp-pct': `${progressPct}%` }}
              />
            </div>
            <div className="series-page-progress-label">
              {t('seriesPage.readCount', { read: readCount, total })}
              {queuedCount > 0 && (
                <span className="lv-hl-muted">
                  · {t('seriesPage.queued', { count: queuedCount })}
                </span>
              )}
              {readCount === total && (
                <span className="sp-read-label">
                  {t('seriesPage.finished')}
                </span>
              )}
            </div>
          </div>
        )}

        {/* CTAs */}
        <div className="series-page-ctas">
          {authPending ? null : !isAuthed ? (
            // Same shape as BookPage's action block: the page is fully readable
            // signed out, and the only thing behind the wall is DOING something
            // with it. 2026-11-10: that used to be a link to this same page
            // (it reloaded). Now it opens sign-up, keeps book 1, and brings the
            // new reader back here with it on their wishlist — where the
            // progress bar starts counting.
            <GuestShelfCta
              book={entries[0] || null}
              cta="series_start"
              label={entries.length > 0 ? t('growth.series.start') : t('growth.bar.start')}
              context={t('growth.auth.startSeries', { series: seriesName })}
              hint={t('growth.series.hint')}
              returnTo={{ name: 'series-page', params: { seriesName: route.params?.seriesName || seriesName } }}
            />
          ) : (
          <button
            className="btn-primary"
            onClick={() => go('plan-create', { seriesName, from: 'series-page', fromLabel: seriesName })}
          >
            {t('seriesPage.createPlan')}
          </button>
          )}
          {/* Signed-in only: for a visitor, GuestShelfCta above IS this action. */}
          {isAuthed && readCount === 0 && entries.length > 0 && (
            <button
              className="btn-primary"
              onClick={() => handleAction(entries[0], 'wishlist')}
              disabled={actionLoading === bookKey(entries[0])}
            >
              {t('seriesPage.addFirstBook')}
            </button>
          )}
          {/* Share — signed out too. A series page is public, and "here is the
              order to read these in" is the most forwardable thing on the site.
              The unfurl is the branded series card from og-prerender. */}
          {entries.length > 0 && (
            <button className="btn-tertiary" onClick={() => setShareOpen(true)}>
              ↗ {t('share.shareSeries')}
            </button>
          )}
        </div>
      </div>

      {/* Description */}
      {description?.description && (
        <div className="series-page-description">
          <div className="bp-section__label">
            {t('seriesPage.about')}
            {description.wikipediaUrl && (
              <>
                {' · '}
                <a
                  href={description.wikipediaUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="sp-purchase-link"
                >
                  wikipedia ↗
                </a>
              </>
            )}
          </div>
          <p >
            {description.description}
          </p>
        </div>
      )}

      {/* Books */}
      <div className="series-page-books">
        <div className="bp-section__label">
          {t('seriesPage.booksInSeries')}
          {total && (
            <span className="lv-hl-muted">
              · {isPartial ? t('seriesPage.inCatalog', { n: entries.length, total }) : total}
            </span>
          )}
        </div>

        {pubOrder && (
          <div className="series-page-order" role="group" aria-label={t('seriesPage.orderLabel')}>
            {['reading', 'publication'].map((o) => (
              <button
                key={o}
                type="button"
                className={`series-page-order__btn${order === o ? ' is-active' : ''}`}
                aria-pressed={order === o}
                onClick={() => setOrder(o)}
              >
                {t(o === 'reading' ? 'seriesPage.readingOrder' : 'seriesPage.publicationOrder')}
              </button>
            ))}
          </div>
        )}

        {loading && (
          <div className="loading">
            <div className="loading-spinner" />
            <div className="loading-text">{t('common.loading')}</div>
          </div>
        )}

        {!loading && entries.length === 0 && (
          <p >
            {t('seriesPage.noBooks')}
          </p>
        )}

        <div className="series-page-book-list">
          {shownEntries.map((b) => {
            const k = bookKey(b);
            const status = bookStatus(b);
            const isActioning = actionLoading === k;
            const position = b.s?.n;

            return (
              <div key={k} className={`series-page-book ${status}`}>
                {/* Cover */}
                <div
                  className="series-page-book-cover"
                  onClick={() => openBookTab(b, 'series-page')}
                  
                >
                  <BookCover title={b.t} author={b.a} coverUrl={b.coverUrl} />
                  {status === 'read' && (
                    <div className="series-page-book-read-badge">✓</div>
                  )}
                </div>

                {/* Info */}
                <div className="series-page-book-info">
                  <div className="series-page-book-position">
                    {position ? t('seriesPage.bookN', { n: position }) : '—'}
                  </div>
                  <RouteLink
                    className="series-page-book-title"
                    to="book-page"
                    params={{ bookKey: bookKey(b) }}
                    navParams={buildBookPageParams(b, 'series-page', seriesName)}
                  >
                    {b.t}
                  </RouteLink>
                  {(b.pp || b.fy) && (
                    <div className="series-page-book-pages">
                      {[b.fy, b.pp && `${b.pp} ${t('profile.statPages')}`].filter(Boolean).join(' · ')}
                    </div>
                  )}

                  {/* Status badge + actions */}
                  <div className="series-page-book-actions">
                    {isAuthed && dataReady && status === 'read' && (
                      <>
                        <span className="series-page-book-badge series-page-book-badge--read">
                          {b.dateRead
                            ? new Date(b.dateRead).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
                            : (t('navSearch.statusRead'))}
                        </span>
                        <button
                          className="li-action danger"
                          onClick={() => handleAction(b, 'remove')}
                          disabled={isActioning}
                        >
                          {t('common.remove')}
                        </button>
                      </>
                    )}
                    {isAuthed && dataReady && status === 'queued' && (
                      <>
                        <span className="series-page-book-badge series-page-book-badge--queued">
                          {t('navSearch.statusQueued')}
                        </span>
                        <button
                          className="li-action success"
                          onClick={() => handleAction(b, 'read')}
                          disabled={isActioning}
                        >
                          {t('bookPage.markAsRead')}
                        </button>
                      </>
                    )}
                    {isAuthed && dataReady && status === 'wishlisted' && (
                      <>
                        <span className="series-page-book-badge series-page-book-badge--wishlist">
                          {t('seriesPage.wishlisted')}
                        </span>
                        <button
                          className="li-action"
                          onClick={() => handleAction(b, 'queue')}
                          disabled={isActioning}
                        >
                          + {t('readNext.eyebrow')}
                        </button>
                      </>
                    )}
                    {isAuthed && dataReady && status === 'none' && (
                      <>
                        <button
                          className="li-action"
                          onClick={() => handleAction(b, 'wishlist')}
                          disabled={isActioning}
                        >
                          + {t('navSearch.statusWishlist')}
                        </button>
                        <button
                          className="li-action success"
                          onClick={() => handleAction(b, 'read')}
                          disabled={isActioning}
                        >
                          ✓ {t('navSearch.statusRead')}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {shareOpen && (
        <ShareModal
          title={seriesName}
          text={t('share.text.seriesPage', { series: catalogSeriesName || seriesName, count: total || entries.length })}
          url={seriesShareUrl(catalogSeriesName || seriesName)}
          onClose={() => setShareOpen(false)}
        />
      )}
    </div>
  );
}
