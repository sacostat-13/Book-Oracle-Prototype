import { useState } from 'react';
import { useData } from '../contexts/DataContext';
import { useRouter } from '../contexts/RouterContext';
import { useI18n, useTNode } from '../contexts/I18nContext';
import { bookKey } from '../lib/book/bookHelpers';
import CoverThumb from '../components/CoverThumb';
import Folio, { readingProgress } from '../components/Folio';
import { ShelfHeader } from '../components/shelf/Shelf';
import RowMenu from '../components/shelf/RowMenu';
import RatingModal from '../components/RatingModal';
import ProgressUpdateModal from '../components/ProgressUpdateModal';
import EmptyState from '../components/EmptyState';
import { useConfirm } from '../components/primitives/ConfirmDialog';
import { orderByReadingActivity } from '../lib/book/readingOrder';

export default function CurrentlyReading({ onOpenBook }) {
  const { state, removeFromCurrentlyReading, finishReading, updateReadingProgress } = useData();
  const { go } = useRouter();
  const { t, lang } = useI18n();
  const confirm = useConfirm();
  const tNode = useTNode();
  const [finishing, setFinishing] = useState(null);
  const [updatingProgress, setUpdatingProgress] = useState(null);
  const { currentlyReading } = state;

  // "6 days ago" in the app's words; past a month, the date in the app's language.
  function startedLabel(startedAt) {
    const start = new Date(startedAt);
    const diff = Math.floor((Date.now() - start) / 86400000);
    if (diff === 0) return t('dashboard.today').toLowerCase();
    if (diff === 1) return t('dashboard.yesterday').toLowerCase();
    if (diff < 31) return t('dashboard.daysAgo', { count: diff }).replace(/^./, (c) => c.toLowerCase());
    return start.toLocaleDateString(lang, { day: 'numeric', month: 'short', year: 'numeric' });
  }

  // Most recently started first, the same order as the Dashboard desk.
  // Same order as the Dashboard desk: most recently logged first.
  const orderedBooks = orderByReadingActivity(currentlyReading);

  async function handleFinish({ rating, notes, readAt }) {
    if (!finishing) return;
    await finishReading(finishing, { rating, notes, readAt });
    setFinishing(null);
  }

  async function handleProgressSave(pagesRead, userPageCount) {
    if (!updatingProgress) return;
    await updateReadingProgress(updatingProgress, pagesRead, userPageCount);
    setUpdatingProgress(null);
  }

  return (
    <>
      <ShelfHeader
        title={tNode('currentlyReading.pageTitle')}
        lead={currentlyReading.length === 0
          ? null
          : currentlyReading.length === 1
            ? t('currentlyReading.subtitleOne')
            : t('currentlyReading.subtitleMany', { count: currentlyReading.length })}
      />

      {currentlyReading.length === 0 ? (
        <EmptyState
          title={t('currentlyReading.emptyTitle')}
          body={t('currentlyReading.emptyText')}
        >
          <div className="empty-state-action">
            <button type="button" className="btn-secondary" onClick={() => go('read-next')}>{t('nav.readNext')}</button>
            <button type="button" className="btn-secondary" onClick={() => go('wishlist')}>{t('nav.wishlist')}</button>
          </div>
        </EmptyState>
      ) : (
        // Redesign Phase 1: each book as a desk card, the same as the
        // Dashboard's book in hand: cover, title, author, folio, started, and
        // the two things you do with a book you are reading.
        <div className="shelf-desk">
          {orderedBooks.map((b) => {
            const open = () => onOpenBook?.(b);
            return (
              <article className="shelf-desk__card" key={bookKey(b)}>
                <CoverThumb book={b} width={96} onClick={open} />
                <div className="shelf-desk__body">
                  <h2 className="shelf-desk__title">
                    <button type="button" className="shelf-row__title-link" onClick={open}>{b.t}</button>
                  </h2>
                  {b.a && <p className="shelf-desk__author">{b.a}</p>}
                  <Folio progress={readingProgress(b, state.editionsByBookId)} />
                  {b.startedAt && (
                    <p className="shelf-desk__since">
                      {t('dashboard.crStarted', { when: startedLabel(b.startedAt) })}
                    </p>
                  )}
                  <div className="shelf-desk__actions">
                    <button type="button" className="btn-primary btn--sm" onClick={() => setUpdatingProgress(b)}>
                      {t('shelf.updateProgress')}
                    </button>
                    <button type="button" className="btn-tertiary btn--sm" onClick={() => setFinishing(b)}>
                      {t('shelf.finished')}
                    </button>
                    <RowMenu
                      label={t('shelf.moreActions', { title: b.t })}
                      items={[{
                        label: t('shelf.removeFromReading'),
                        danger: true,
                        onSelect: async () => {
                          if (await confirm({ message: t('currentlyReading.confirmRemove', { title: b.t }), confirmLabel: t('common.remove'), danger: true })) {
                            removeFromCurrentlyReading(b);
                          }
                        },
                      }]}
                    />
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {finishing && (
        <RatingModal
          book={finishing}
          mode="finish"
          onSave={handleFinish}
          onSkip={() => {
            finishReading(finishing);
            setFinishing(null);
          }}
        />
      )}

      {updatingProgress && (
        <ProgressUpdateModal
          book={updatingProgress}
          onSave={handleProgressSave}
          onClose={() => setUpdatingProgress(null)}
        />
      )}
    </>
  );
}
