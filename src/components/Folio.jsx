// src/components/Folio.jsx — The Books Oracle
// The redesign's signature move (design.md, App screens): reading progress set
// as a printed page number, "p. 112 of 288", in old-style figures, over a 2px
// gold rule that fills. Audiobooks read as time: "2 h 10 of 9 h".
// Styles: components/_folio.scss.
import { useT } from '../contexts/I18nContext';
import { effectivePages, effectiveMinutes, isAudioEdition, formatMinutes } from '../lib/book/editions';

/**
 * Where a reader is in a book, from the currently_reading row and its edition.
 * `pct` is null when the length is unknown, and callers render no folio then.
 *
 * @param {object} book      client book with pagesRead / progressMinutes / userPageCount
 * @param {object} editions  state.editionsByBookId
 * @returns {{ audio: boolean, done: number, total: number|null, pct: number|null }}
 */
export function readingProgress(book, editions) {
  const ed = editions?.[book.bookId];
  const audio = isAudioEdition(ed);
  const total = audio ? effectiveMinutes(ed) : effectivePages(book, ed);
  const done = audio ? Number(book.progressMinutes) || 0 : Number(book.pagesRead) || 0;
  const pct = total ? Math.min(100, Math.round((done / total) * 100)) : null;
  return { audio, done, total, pct };
}

/**
 * @param {{ progress: ReturnType<typeof readingProgress>, size?: 'lg'|'md'|'sm' }} props
 */
export default function Folio({ progress, size = 'md' }) {
  const t = useT();
  const { audio, done, total, pct } = progress;
  if (pct === null) return null;
  return (
    <div className={`folio${size === 'sm' ? ' folio--sm' : size === 'lg' ? ' folio--lg' : ''}`}>
      <div className="folio__line">
        <span className="folio__text">
          {audio
            ? t('dashboard.crProgressAudio', { read: formatMinutes(done), total: formatMinutes(total) })
            : t('dashboard.crProgress', { read: done, total })}
        </span>
        <span className="folio__pct">{pct}%</span>
      </div>
      <div className="folio__rule" aria-hidden="true">
        <span className="folio__fill" style={{ '--folio': pct / 100 }} />
      </div>
    </div>
  );
}
