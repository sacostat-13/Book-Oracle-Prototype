import { useState, useMemo, useCallback } from 'react';
import { useData } from '../contexts/DataContext';
import { bookKey } from '../lib/book/bookHelpers';
import { getPrimaryGenre } from '../lib/scoring/primaryGenre';
import AddBooksChooser from '../components/AddBooksChooser';
import CurationNotice from '../components/CurationNotice';
import RatingModal from '../components/RatingModal';
import LibraryCoverGrid from '../components/LibraryCoverGrid';
import ScrollSentinel from '../components/ScrollSentinel';
import { useI18n, useTNode } from '../contexts/I18nContext';
import { useSelection } from '../hooks/useSelection';
import SelectionBar from '../components/SelectionBar';
import { useRenderBudget } from '../hooks/useRenderBudget';
import { usePagedList } from '../hooks/usePagedList';
import EmptyState from '../components/EmptyState';
import ShelfFilters from '../components/ShelfFilters';
import { useShelfFilters } from '../hooks/useShelfFilters';
import { useShelfGrouping } from '../hooks/useShelfGrouping';
import { ShelfHeader, ShelfToolbar, ShelfSection, ShelfList, ShelfRow, NoMatch, LoadHint, bookMetaParts } from '../components/shelf/Shelf';
import { useConfirm } from '../components/primitives/ConfirmDialog';
import StarRating, { starString } from '../components/primitives/StarRating';
import { parseIsoDate } from '../lib/util/dates';

// v0.15 phase 2.5: two-dropdown filter (genres + categories) + Oracle genre grouping.
// v0.16 DS pass: migrated to .lv-* / .btn-* / .select tokens.
// v0.16 perf: chunked rendering via usePagedList + ScrollSentinel.
//   Pagination happens on the flat `filtered` array *before* grouping so that
//   groups and genreKeys grow naturally as more items load. Both list and cover
//   view modes share the same paged slice — the cover grid simply receives fewer
//   grouped items until the user scrolls further.

// v0.55.3: paginate by whole genre sections rather than a flat book slice, so
// each genre shelf renders all its titles (and a correct count) the moment it
// appears. Load this many genre sections per page.
const GENRE_PAGE_SIZE = 6;

export default function Library({ onOpenBook }) {
  const { state, removeFromLibrary, updateReadBook, getCategoriesForBook } = useData();
  const { t, lang } = useI18n();
  const confirm = useConfirm();
  const tNode = useTNode();
  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [viewMode, setViewMode] = useState(() => {
    try { return localStorage.getItem('library_view_mode') || 'list'; } catch { return 'list'; }
  });

  const { genresByBookId } = state;
  const lib = state.library;

  // v0.59.1: was 'Imported', which named where the book came from rather than
  // what it is — and disagreed with the Wishlist, which already used
  // 'Uncategorized'. Same fallback on both shelves now.
  // useCallback so the grouping memo below can depend on it honestly rather
  // than on `genresByBookId` as a stand-in for it.
  const primaryGenreOf = useCallback(
    (b) => getPrimaryGenre(b, genresByBookId[b.bookId], 'Uncategorized'),
    [genresByBookId]
  );

  // v0.62: filter state, options and the filtered result all live in
  // useShelfFilters now — Wishlist.jsx held an identical copy of what used to be
  // here. See docs/specs/shelf-filters-v1-spec.md.
  const filters = useShelfFilters(lib, { genresByBookId, getCategoriesForBook, storageKey: 'library_filters' });
  const { filtered, resetKey } = filters;

  const sel = useSelection(lib);

  // v0.67 — sectioning moved to useShelfGrouping. Each level of filtering
  // reveals the next level of grouping: unfiltered groups by family, a family
  // filter groups by genre, a genre filter shows a flat list. Sections were
  // keyed on the PRIMARY genre before, so filtering to Science Fiction still
  // produced an "Adventure" heading — the reader had already said what they
  // wanted and we regrouped their answer by a different axis.
  const { mode: groupMode, keys: allGenreKeys, grouped, labels: groupLabels } =
    useShelfGrouping(filtered, { genresByBookId, genre: filters.values.genre, primaryGenreOf });

  // Paginate over whole genre sections. Each loaded section is complete, so a
  // shelf never shows a partial "· 3" that later becomes "· 48".
  const { visible: genreKeys, hasMore, loadMore } = usePagedList(
    allGenreKeys, resetKey, { pageSize: GENRE_PAGE_SIZE }
  );

  // Books rendered so far (sum across visible genre sections) — for the hint.
  const shownCount = useMemo(
    () => genreKeys.reduce((n, g) => n + grouped[g].length, 0),
    [genreKeys, grouped]
  );

  // v0.79: draw the first rows now and the rest right after (useRenderBudget).
  const rowBudget = useRenderBudget(40);
  const sectionRows = useMemo(() => {
    let left = rowBudget;
    return genreKeys.map((g) => {
      const rows = grouped[g].slice(0, Math.max(0, left));
      left -= rows.length;
      return rows;
    });
  }, [genreKeys, grouped, rowBudget]);

  // Stable loadMore reference for the sentinel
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


  function switchViewMode(mode) {
    setViewMode(mode);
    try { localStorage.setItem('library_view_mode', mode); } catch { }
  }

  async function handleSaveRating({ rating, notes, readAt }) {
    if (!editing) return;
    await updateReadBook(editing, { rating, notes, readAt });
    setEditing(null);
  }

  const lead = allGenreKeys.length === 1
    ? t('shelf.libraryLeadOne', { count: lib.length })
    : t('shelf.libraryLead', { count: lib.length, genres: allGenreKeys.length });

  function rowFor(b, i) {
    const open = () => onOpenBook?.(b);
    const meta = [
      b.dateRead && t('shelf.readOn', { date: parseIsoDate(b.dateRead)?.toLocaleDateString(lang, { month: 'short', year: 'numeric' }) }),
      ...bookMetaParts(b, genresByBookId[b.bookId], t),
      b.notes && t('shelf.tagHasNotes'),
      b.fromGoodreads && t('shelf.tagFromGoodreads'),
    ].filter(Boolean);
    return (
      <ShelfRow
        key={`${bookKey(b)}-${i}`}
        book={b}
        onOpen={open}
        meta={meta}
        // One visible action: your rating, which opens the rating and notes.
        primary={(
          <button
            type="button"
            className={b.rating ? 'shelf-rating' : 'btn-tertiary btn--sm'}
            onClick={(e) => { e.stopPropagation(); setEditing(b); }}
            aria-label={b.rating ? `${t('shelf.editRating')}: ${starString(b.rating)}` : t('shelf.rate')}
          >
            {b.rating ? <StarRating value={b.rating} showEmpty /> : t('shelf.rate')}
          </button>
        )}
        menu={[
          { label: t('shelf.editRating'), onSelect: () => setEditing(b) },
          {
            label: t('shelf.removeFromLibrary'),
            danger: true,
            onSelect: async () => {
              if (await confirm({ message: t('library.confirmRemove', { title: b.t }), confirmLabel: t('common.remove'), danger: true })) removeFromLibrary(b);
            },
          },
        ]}
        selection={sel.active ? { active: true, selected: !!(b.bookId && sel.selected.has(b.bookId)), onToggle: () => sel.toggle(b.bookId) } : undefined}
      />
    );
  }

  return (
    <>
      <ShelfHeader
        title={tNode('library.pageTitle')}
        lead={lib.length > 0 ? lead : null}
        actions={(
          <button type="button" className="btn-primary" aria-expanded={addOpen} onClick={() => setAddOpen((v) => !v)}>
            {t('shelf.addBooks')}
          </button>
        )}
      />

      {addOpen && (
        <div className="shelf-add">
          <AddBooksChooser target="library" open onClose={() => setAddOpen(false)} />
        </div>
      )}

      {lib.length > 0 && (
        <ShelfToolbar
          filters={filters}
          context="library"
          viewMode={viewMode}
          onViewMode={switchViewMode}
          selection={sel}
        />
      )}

      <CurationNotice books={lib} />
      <SelectionBar
        count={sel.count}
        selectedBooks={sel.selectedBooks}
        onExit={sel.exit}
        onSelectAll={sel.selectAll}
        onClearAll={sel.clearAll}
        context="library"
      />

      {lib.length === 0 ? (
        <EmptyState
          title={t('library.emptyTitle')}
          body={t('library.emptyText')}
          action={{ label: t('shelf.addBooks'), onClick: () => setAddOpen(true) }}
        />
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
          {genreKeys.map((g, i) => sectionRows[i].length > 0 && (
            <ShelfSection key={g} label={groupMode !== 'flat' ? groupLabels[g] : null} count={grouped[g].length}>
              <ShelfList>{sectionRows[i].map(rowFor)}</ShelfList>
            </ShelfSection>
          ))}
          <ScrollSentinel onVisible={handleLoadMore} enabled={hasMore} />
          {hasMore && <LoadHint shown={shownCount} total={filtered.length} />}
        </>
      )}

      {editing && (
        <RatingModal
          book={editing}
          initialRating={editing.rating}
          initialNotes={editing.notes}
          initialReadAt={editing.dateRead}
          mode="edit"
          onSave={handleSaveRating}
          onSkip={() => setEditing(null)}
        />
      )}
    </>
  );
}
