import { useState, useMemo, useCallback } from 'react';
import { useData } from '../contexts/DataContext';
import { GENRES, bookKey } from '../lib/book/bookHelpers';
import { getPrimaryGenre } from '../lib/scoring/primaryGenre';
import AddBooksChooser from '../components/AddBooksChooser';
import CurationNotice from '../components/CurationNotice';
import LibraryCoverGrid from '../components/LibraryCoverGrid';
import ScrollSentinel from '../components/ScrollSentinel';
import { useT, useTNode } from '../contexts/I18nContext';
import { useSelection } from '../hooks/useSelection';
import SelectionBar from '../components/SelectionBar';
import { usePagedList } from '../hooks/usePagedList';
import EmptyState from '../components/EmptyState';
import ShelfFilters from '../components/ShelfFilters';
import { useShelfFilters } from '../hooks/useShelfFilters';
import { useShelfGrouping } from '../hooks/useShelfGrouping';
import { ShelfHeader, ShelfToolbar, ShelfSection, ShelfList, ShelfRow, NoMatch, LoadHint, bookMetaParts } from '../components/shelf/Shelf';
import { useConfirm } from '../components/primitives/ConfirmDialog';

// v0.15 phase 2.5: two-dropdown filter (genres + categories).
// v0.16 DS pass: migrated to .lv-* / .btn-* / .select tokens.
// v0.16 perf: chunked rendering via usePagedList + ScrollSentinel.

// v0.55.3: paginate by whole genre sections (see Library.jsx) so each genre
// shelf shows all its titles and a correct count immediately.
const GENRE_PAGE_SIZE = 6;

export default function Wishlist({ onOpenBook }) {
  const {
    state,
    addToReadNext,
    removeFromWishlist,
    seedWishlistIfNeeded,
    showToast,
    getCategoriesForBook,
    startReading,
  } = useData();
  const t = useT();
  const confirm = useConfirm();
  const tNode = useTNode();
  const [addOpen, setAddOpen] = useState(false);
  const [viewMode, setViewMode] = useState(() => {
    try { return localStorage.getItem('wishlist_view_mode') || 'list'; } catch { return 'list'; }
  });

  function switchViewMode(mode) {
    setViewMode(mode);
    try { localStorage.setItem('wishlist_view_mode', mode); } catch { }
  }

  const wl = state.wishlist;
  const { genresByBookId } = state;

  // useCallback so the grouping memo below can depend on it honestly rather
  // than on `genresByBookId` as a stand-in for it.
  const primaryGenreOf = useCallback(
    (b) => getPrimaryGenre(b, genresByBookId[b.bookId], 'Uncategorized'),
    [genresByBookId]
  );

  // v0.62: filter state, options and the filtered result all live in
  // useShelfFilters now — Library.jsx held an identical copy of what used to be
  // here. See docs/specs/shelf-filters-v1-spec.md.
  const filters = useShelfFilters(wl, { genresByBookId, getCategoriesForBook, storageKey: 'wishlist_filters' });
  const { filtered, resetKey } = filters;

  // formGenres is kept for any child that needs it (manual-add form etc.)
  const formGenres = useMemo(
    () => [...new Set([...GENRES, ...wl.map((b) => b.g).filter(Boolean)])].sort(),
    [wl]
  );
  void formGenres; // consumed by child components, not directly in this JSX

  const sel = useSelection(wl);

  // v0.67 — sectioning moved to useShelfGrouping. Each level of filtering
  // reveals the next level of grouping: unfiltered groups by family, a family
  // filter groups by genre, a genre filter shows a flat list. Sections were
  // keyed on the PRIMARY genre before, so filtering to Science Fiction still
  // produced an "Adventure" heading — the reader had already said what they
  // wanted and we regrouped their answer by a different axis.
  const { mode: groupMode, keys: allGenreKeys, grouped, labels: groupLabels } =
    useShelfGrouping(filtered, { genresByBookId, genre: filters.values.genre, primaryGenreOf });

  // Paginate over whole genre sections — each loaded section is complete.
  const { visible: genreKeys, hasMore, loadMore } = usePagedList(
    allGenreKeys, resetKey, { pageSize: GENRE_PAGE_SIZE }
  );

  const shownCount = useMemo(
    () => genreKeys.reduce((n, g) => n + grouped[g].length, 0),
    [genreKeys, grouped]
  );

  const handleLoadMore = useCallback(() => loadMore(), [loadMore]);

  // Human-readable list of what is currently narrowing the shelf, for the
  // empty state. Built here rather than in the hook because it needs t().
  const activeFilterSummary = useMemo(() => {
    const v = filters.values;
    const parts = [];
    if (v.pages !== 'all') {
      parts.push(Number(v.pages) === 501
        ? t('shelfFilters.pagesOver').replace('{n}', 500)
        : t('shelfFilters.pagesUnder').replace('{n}', v.pages));
    }
    if (v.complexity.length) parts.push(`${t('shelfFilters.complexity')} ${[...v.complexity].sort().join(', ')}`);
    if (v.depth.length) parts.push(`${t('shelfFilters.depth')} ${[...v.depth].sort().join(', ')}`);
    if (v.gender !== 'all') parts.push(t(`shelfFilters.author_${v.gender}`));
    return parts.join(', ');
  }, [filters.values, t]);


  const lead = wl.length === 1 ? t('shelf.countOne') : t('shelf.count', { count: wl.length });

  function rowFor(b, i) {
    const k = bookKey(b);
    const inNext = state.readNext.some((r) => bookKey(r) === k);
    const inReading = (state.currentlyReading || []).some((r) => bookKey(r) === k);
    const tag = inReading ? t('shelf.tagReading') : inNext ? t('shelf.tagQueued') : b.manuallyAdded ? t('shelf.tagAddedByYou') : null;
    const open = () => onOpenBook?.(b);
    const menu = [
      !inReading && !inNext && { label: t('shelf.addToReadNext'), onSelect: () => addToReadNext(b) },
      {
        label: t('shelf.removeFromWishlist'),
        danger: true,
        onSelect: async () => {
          if (await confirm({ message: t('wishlist.confirmRemove', { title: b.t }), confirmLabel: t('common.remove'), danger: true })) removeFromWishlist(b);
        },
      },
    ].filter(Boolean);
    return (
      <ShelfRow
        key={`${k}-${i}`}
        book={b}
        onOpen={open}
        tag={tag}
        meta={bookMetaParts(b, genresByBookId[b.bookId], t)}
        // One visible action: start the book, or open it if it is already open.
        primary={inReading
          ? <button type="button" className="btn-tertiary btn--sm" onClick={open}>{t('shelf.open')}</button>
          : <button type="button" className="btn-tertiary btn--sm" onClick={() => startReading(b)}>{t('shelf.startReading')}</button>}
        menu={menu}
        selection={sel.active ? { active: true, selected: !!(b.bookId && sel.selected.has(b.bookId)), onToggle: () => sel.toggle(b.bookId) } : undefined}
      />
    );
  }

  return (
    <>
      <ShelfHeader
        title={tNode('wishlist.pageTitle')}
        lead={wl.length > 0 ? lead : null}
        actions={(
          <button type="button" className="btn-primary" aria-expanded={addOpen} onClick={() => setAddOpen((v) => !v)}>
            {t('shelf.addBooks')}
          </button>
        )}
      />

      {addOpen && (
        <div className="shelf-add">
          <AddBooksChooser target="wishlist" open onClose={() => setAddOpen(false)} />
        </div>
      )}

      {wl.length > 0 && (
        <ShelfToolbar
          filters={filters}
          context="wishlist"
          viewMode={viewMode}
          onViewMode={switchViewMode}
          selection={sel}
        />
      )}

      <CurationNotice books={wl} />
      <SelectionBar
        count={sel.count}
        selectedBooks={sel.selectedBooks}
        onExit={sel.exit}
        onSelectAll={sel.selectAll}
        onClearAll={sel.clearAll}
        context="wishlist"
      />

      {wl.length === 0 ? (
        <EmptyState
          title={t('wishlist.emptyTitle')}
          body={t('wishlist.emptyText')}
          action={{ label: t('shelf.addBooks'), onClick: () => setAddOpen(true) }}
        >
          <div className="empty-state-action">
            <button
              type="button"
              className="btn-text"
              onClick={async () => {
                if (await confirm(t('wishlist.confirmSeedVault'))) {
                  seedWishlistIfNeeded();
                  showToast(t('wishlist.seedVaultToast'));
                }
              }}
            >
              {t('shelf.browseCurated')}
            </button>
          </div>
        </EmptyState>
      ) : filtered.length === 0 ? (
        <NoMatch filters={filters} summary={activeFilterSummary} />
      ) : viewMode === 'covers' ? (
        <>
          <LibraryCoverGrid
            grouped={grouped}
            genreKeys={genreKeys}
            labels={groupLabels}
            showHeads={groupMode !== 'flat'}
            onOpenBook={onOpenBook}
            selectionMode={sel.active}
            selected={sel.selected}
            onToggle={sel.toggle}
          />
          <ScrollSentinel onVisible={handleLoadMore} enabled={hasMore} />
          {hasMore && <LoadHint shown={shownCount} total={filtered.length} />}
        </>
      ) : (
        <>
          {genreKeys.map((g) => (
            <ShelfSection key={g} label={groupMode !== 'flat' ? groupLabels[g] : null} count={grouped[g].length}>
              <ShelfList>{grouped[g].map(rowFor)}</ShelfList>
            </ShelfSection>
          ))}
          <ScrollSentinel onVisible={handleLoadMore} enabled={hasMore} />
          {hasMore && <LoadHint shown={shownCount} total={filtered.length} />}
        </>
      )}
    </>
  );
}
