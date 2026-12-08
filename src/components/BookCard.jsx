import { useState } from 'react';
import { useData } from '../contexts/DataContext';
import { RouteLink } from '../contexts/RouterContext';
import { useT } from '../contexts/I18nContext';
import { bookKey } from '../lib/book/bookHelpers';
import { displayAuthor } from '../lib/book/bookHelpers';
import { resolveGenreNames } from '../lib/genres/genreDisplay';
import BookCover from './BookCover';
import RatingModal from './RatingModal';
import RowMenu from './shelf/RowMenu';

// The Oracle's recommendation card.
//
// v0.63.3 — the whole card used to be one big click target that opened the book
// page. Two problems with that. It was undiscoverable, because nothing said so;
// and it was hostile, because the card also holds buttons, so every near-miss
// on "Read next" navigated away from the results the reader had just spent an
// Oracle call on. A card with buttons on it should not itself be a button.
//
// The card is now inert and every action is explicit. "See more" is the
// navigation, stated rather than implied.
export default function BookCard({ book, reason, onClick }) {
  const { state, loading, addToReadNext, addToWishlist, markAsRead } = useData();
  const t = useT();
  const [rating, setRating] = useState(false);
  const [busy, setBusy] = useState(false);

  const k = bookKey(book);
  const inLib = state.library.some((b) => bookKey(b) === k);
  const inNext = state.readNext.some((b) => bookKey(b) === k);
  const inWish = state.wishlist.some((b) => bookKey(b) === k);

  // v0.15: show all Oracle genres as pills; fall back to b.g if not yet categorized.
  // v0.63: routed through resolveGenres so a card in a grid does not render the
  // legacy single genre for a beat before the real set arrives. Cards are dense
  // enough that a skeleton is noisier than a brief blank, so `pending` renders
  // nothing here rather than placeholders.
  const { names: genreLabels } = resolveGenreNames(state, loading, book);
  const isVerified = book.status === 'verified' || book.status === 'oracle_categorized';

  // Once a book is in the library the shelf questions are all answered — it is
  // read, so it cannot be queued and does not belong on a wishlist. Collapsing
  // to a single state label is more honest than three separately-disabled
  // buttons saying the same thing three ways.
  const settled = inLib;

  async function handleRead({ rating: stars, notes, readAt } = {}) {
    setBusy(true);
    try {
      await markAsRead(book, { rating: stars, notes, readAt });
    } finally {
      setBusy(false);
      setRating(false);
    }
  }

  // v0.78 (design.md, Phase 4): a result row, not a card. The Oracle's reason
  // sits right under the title in its own voice (italic serif) — it is why
  // this book is on the list. One visible action; the rest in the row menu.
  const words = [
    genreLabels.slice(0, 2).join(', '),
    book.pp && t('shelf.pages', { count: book.pp }),
    book.c && `${t('shelfFilters.complexity')}: ${t(`bookPage.proseLevels.${book.c}`)}`,
  ].filter(Boolean);
  const menu = settled ? [] : [
    !inWish && { label: t('bookPage.addToWishlist'), onSelect: () => addToWishlist(book) },
    { label: t('bookPage.alreadyRead'), onSelect: () => setRating(true) },
  ].filter(Boolean);
  const open = (e) => {
    if (!onClick) return;
    if (e && (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0)) return;
    e?.preventDefault();
    onClick(e);
  };

  return (
    <li className="book-card">
      <div className="book-card__cover">
        <BookCover title={book.t} author={book.a} coverUrl={book.coverUrl} />
      </div>
      <div className="book-card__body">
        <h3 className="book-card__title">
          <RouteLink to="book-page" params={{ bookKey: k }} onClick={open}>{book.t}</RouteLink>
        </h3>
        <p className="book-card__author">
          {displayAuthor(book)}
          {typeof book.match === 'number' && <span className="book-card__match">{t('oracle.matchPct', { pct: book.match })}</span>}
          {isVerified && <span className="book-card__match">{t('bookPage.verified')}</span>}
        </p>
        {reason && <p className="book-card__quote">{reason}</p>}
        {words.length > 0 && <p className="book-card__meta">{words.join(', ')}</p>}
        {book.d && <p className="book-card__desc">{book.d}</p>}
      </div>
      <div className="book-card__actions">
        {settled ? (
          <span className="book-card__state">{t('bookPage.inLibrary')}</span>
        ) : (
          <button
            type="button"
            className={inNext ? 'btn-secondary btn--sm' : 'btn-primary btn--sm'}
            disabled={inNext || busy}
            onClick={() => addToReadNext(book)}
          >
            {inNext ? t('bookPage.inNext') : t('bookPage.addToNext')}
          </button>
        )}
        {menu.length > 0 && <RowMenu label={t('shelf.moreActions', { title: book.t })} items={menu} />}
      </div>
      {/* v0.63.3. Marking a recommendation read goes through the same rating
          flow as finishing a book anywhere else, rather than filing it
          unrated. A book that lands in the library with no stars tells
          buildTasteProfile nothing — and a reader saying "I have read this"
          about an Oracle pick is the single most useful moment to ask, because
          it is the moment we find out whether the Oracle was right. Skipping
          still files the book; the stars are optional, as everywhere. */}
      {rating && (
        <RatingModal
          book={book}
          mode="create"
          onSave={handleRead}
          onSkip={() => { handleRead(); }}
        />
      )}
    </li>
  );
}
