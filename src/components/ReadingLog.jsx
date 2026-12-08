// src/components/ReadingLog.jsx — The Books Oracle
// One chronological column read top to bottom, laid out like a reading diary
// (Letterboxd's diary, the StoryGraph journal): the date in its own column,
// written once per day, then a thumbnail, the line, and a meta cell (rating,
// tag). Rules separate days, not every row. On phones the date becomes a small
// heading over its day. Used by the Dashboard's My activity and Kindred reading;
// reader profiles and the changelog are meant to reuse it.
// Styles: components/_reading-log.scss.
import { useI18n } from '../contexts/I18nContext';

import { parseIsoDate, localDayKey, calendarDaysAgo } from '../lib/util/dates';
import { rowLinkProps } from '../lib/util/a11y';

// The reader's calendar day; toISOString() grouped by the UTC day, so an
// evening in Costa Rica was filed under tomorrow.
const dayKey = (d) => localDayKey(d) || 'x';

/**
 * Today and yesterday in words; after that the date itself, as a diary would
 * write it ("23 nov"), with the year once it is not this year. Relative labels
 * repeat ("2w ago" on two different days), which a log cannot afford.
 */
export function logDate(dateStr, t, lang) {
  const d = parseIsoDate(dateStr);
  if (!d) return '';
  // Calendar days, not 24-hour blocks; a future date reads as today.
  const diff = calendarDaysAgo(d);
  if (diff === 0) return t('dashboard.today');
  if (diff === 1) return t('dashboard.yesterday');
  const opts = { month: 'short', day: 'numeric' };
  if (d.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
  return d.toLocaleDateString(lang, opts);
}

export function ReadingLog({ children }) {
  return <ol className="reading-log">{children}</ol>;
}

/**
 * @param {{ date: string, prevDate?: string, thumb?: React.ReactNode,
 *           meta?: React.ReactNode, onClick?: () => void, children: React.ReactNode }} props
 */
export function LogRow({ date, prevDate, thumb, meta, onClick, children }) {
  const { t, lang } = useI18n();
  const newDay = dayKey(date) !== (prevDate ? dayKey(prevDate) : null);
  return (
    <li
      className={`reading-log__row${newDay ? ' reading-log__row--day' : ''}${onClick ? ' reading-log__row--link' : ''}`}
      {...(onClick ? rowLinkProps(onClick) : {})}
    >
      <span className="reading-log__date">{newDay ? logDate(date, t, lang) : ''}</span>
      <span className="reading-log__thumb">{thumb}</span>
      <div className="reading-log__text">{children}</div>
      <span className="reading-log__meta">{meta}</span>
    </li>
  );
}
