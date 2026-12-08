import BookCover from './BookCover';
import StarRating from './primitives/StarRating';
import { ShelfSection } from './shelf/Shelf';

/**
 * LibraryCoverGrid — the Covers view of the Wishlist and the Library.
 *
 * Redesign Phase 1: the title and author sit under each cover instead of in a
 * hover overlay (a phone has no hover, and a shelf you can only read by
 * pointing at it is not a shelf). Same grid and gutter on both shelves; group
 * headings come from ShelfSection, like the List view.
 *
 * v0.67 — `labels` maps section key → heading text (the key is a family slug
 * or a normalized genre name). `showHeads` is false when the shelf is filtered
 * to a single genre, where a heading would only repeat the filter.
 */
export default function LibraryCoverGrid({ grouped, genreKeys, onOpenBook, selectionMode = false, selected = new Set(), onToggle, labels = null, showHeads = true }) {
  if (genreKeys.length === 0) return null;

  return (
    <div className="cover-grid-shelves">
      {genreKeys.map((genre) => (
        <ShelfSection key={genre} label={showHeads ? (labels ? labels[genre] : genre) : null} count={grouped[genre].length}>
          <ul className="shelf-covers">
            {grouped[genre].map((b, i) => {
              const isSelected = selectionMode && b.bookId && selected.has(b.bookId);
              const act = () => (selectionMode ? onToggle?.(b.bookId) : onOpenBook?.(b));
              return (
                <li
                  className={`shelf-cover${isSelected ? ' is-selected' : ''}`}
                  key={`${b.bookId || b.t}-${i}`}
                  onClick={act}
                >
                  {selectionMode && (
                    <span className="shelf-cover__check" aria-hidden="true">
                      {isSelected && (
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6"><path d="M20 6 9 17l-5-5" /></svg>
                      )}
                    </span>
                  )}
                  <div className="shelf-cover__img">
                    <BookCover title={b.t} author={b.a} coverUrl={b.coverUrl} />
                  </div>
                  <h3 className="shelf-cover__title">
                    <button
                      type="button"
                      className="shelf-cover__link"
                      aria-pressed={selectionMode ? !!isSelected : undefined}
                      onClick={(e) => { e.stopPropagation(); act(); }}
                    >
                      {b.t}
                    </button>
                  </h3>
                  {b.a && <p className="shelf-cover__author">{b.a}</p>}
                  {b.rating ? <StarRating as="div" className="shelf-cover__rating" value={b.rating} showEmpty /> : null}
                </li>
              );
            })}
          </ul>
        </ShelfSection>
      ))}
    </div>
  );
}
