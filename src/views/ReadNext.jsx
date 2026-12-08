import { useData } from '../contexts/DataContext';
import { useRouter } from '../contexts/RouterContext';
import { useT, useTNode } from '../contexts/I18nContext';
import { bookKey } from '../lib/book/bookHelpers';
import EmptyState from '../components/EmptyState';
import { ShelfHeader, ShelfList, ShelfRow, bookMetaParts } from '../components/shelf/Shelf';

// Redesign Phase 1: the queue as a numbered list, one visible action per book
// (start it), the rest in the row menu. The number is the order, so it leads.
export default function ReadNext({ onOpenBook }) {
  const { state, markAsRead, removeFromReadNext, startReading } = useData();
  const { go } = useRouter();
  const t = useT();
  const tNode = useTNode();

  // Books actively being read are shown in Currently Reading, not here.
  const readingKeys = new Set((state.currentlyReading || []).map(bookKey));
  const queue = state.readNext.filter((b) => !readingKeys.has(bookKey(b)));

  return (
    <>
      <ShelfHeader
        title={tNode('readNext.pageTitle')}
        lead={queue.length === 0 ? null : queue.length === 1 ? t('readNext.subtitleOne') : t('readNext.subtitle', { count: queue.length })}
      />

      {queue.length === 0 ? (
        <EmptyState
          title={t('readNext.emptyTitle')}
          body={t('readNext.emptyText')}
          action={{ label: t('readNext.openOracle'), onClick: () => go('oracle') }}
        />
      ) : (
        <ShelfList>
          {queue.map((b, i) => (
            <ShelfRow
              key={`${bookKey(b)}-${i}`}
              book={b}
              lead={i + 1}
              onOpen={() => onOpenBook?.(b)}
              meta={bookMetaParts(b, state.genresByBookId?.[b.bookId], t)}
              primary={<button type="button" className="btn-tertiary btn--sm" onClick={() => startReading(b)}>{t('shelf.startReading')}</button>}
              menu={[
                { label: t('shelf.markRead'), onSelect: () => markAsRead(b) },
                { label: t('shelf.removeFromReadNext'), danger: true, onSelect: () => removeFromReadNext(b) },
              ]}
            />
          ))}
        </ShelfList>
      )}
    </>
  );
}
