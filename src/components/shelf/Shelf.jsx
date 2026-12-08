// src/components/shelf/Shelf.jsx — The Books Oracle
// The building blocks of the four shelf pages (Wishlist, Library, Read Next,
// Currently Reading): redesign Phase 1, see docs/redesign/PLAN.md.
//
//   ShelfHeader   title, one count line, the page's actions on the right
//   ShelfToolbar  filters, the List/Covers switch and Select, on one line
//   ShelfSection  a group heading ("Everything else  12") and its rows
//   ShelfRow      cover, italic title, author, a quiet meta line, ONE visible
//                 action, and a RowMenu for everything else
//   NoMatch       the empty state when filters hide every book
//   LoadHint      "Showing 30 of 120 books" under a paged shelf
//
// Styles: components/_shelf.scss.
import { useT } from '../../contexts/I18nContext';
import CoverThumb from '../CoverThumb';
import EmptyState from '../EmptyState';
import ShelfFilters from '../ShelfFilters';
import RowMenu from './RowMenu';
import { UNFILED_LABEL } from '../../hooks/useShelfGrouping';

export function ShelfHeader({ title, lead, actions }) {
  return (
    <header className="shelf-head">
      <div className="shelf-head__text">
        <h1 className="page-head__title">{title}</h1>
        {lead && <p className="shelf-head__lead">{lead}</p>}
      </div>
      {actions && <div className="shelf-head__actions">{actions}</div>}
    </header>
  );
}

function ViewSwitch({ value, onChange }) {
  const t = useT();
  const opts = [
    { id: 'list', label: t('wishlist.viewList'), icon: <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" /> },
    {
      id: 'covers',
      label: t('wishlist.viewCovers'),
      icon: (
        <>
          <rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" />
          <rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" />
        </>
      ),
    },
  ];
  return (
    <div className="view-switch" role="group" aria-label={t('shelf.viewLabel')}>
      {opts.map((o) => (
        <button
          key={o.id}
          type="button"
          className={`view-switch__btn${value === o.id ? ' is-active' : ''}`}
          aria-pressed={value === o.id}
          onClick={() => onChange(o.id)}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">{o.icon}</svg>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/**
 * @param {{ filters: object, context: string, viewMode?: string, onViewMode?: (m: string) => void,
 *           selection?: { active: boolean, enter: () => void, exit: () => void } }} props
 */
export function ShelfToolbar({ filters, context, viewMode, onViewMode, selection }) {
  const t = useT();
  return (
    <div className="shelf-toolbar">
      <div className="shelf-toolbar__filters">
        <ShelfFilters state={filters} context={context} />
      </div>
      <div className="shelf-toolbar__view">
        {onViewMode && <ViewSwitch value={viewMode} onChange={onViewMode} />}
        {selection && (
          <button
            type="button"
            className={`btn-tertiary btn--sm${selection.active ? ' is-active' : ''}`}
            aria-pressed={selection.active}
            onClick={() => (selection.active ? selection.exit() : selection.enter())}
          >
            {selection.active ? t('common.cancel') : t('lists.selectMode')}
          </button>
        )}
      </div>
    </div>
  );
}

export function ShelfSection({ label, count, children }) {
  const t = useT();
  return (
    <section className="shelf-section">
      {label && (
        <h2 className="shelf-section__head">
          {label === UNFILED_LABEL ? t('shelf.unfiled') : label} <span className="shelf-section__count">{count}</span>
        </h2>
      )}
      {children}
    </section>
  );
}

/**
 * The parts of a book's meta line, each its own span: genres, pages, year.
 * Separate spans spaced by CSS rather than a string joined with middle dots.
 */
export function bookMetaParts(b, genres, t) {
  const parts = [];
  const names = (genres || []).map((g) => g.name).slice(0, 2);
  if (names.length) parts.push(names.join(', '));
  else if (b.g && b.g !== 'Uncategorized') parts.push(b.g);
  if (b.pp) parts.push(t('shelf.pages', { count: b.pp }));
  if (b.fy) parts.push(String(b.fy));
  return parts;
}

/**
 * @param {{
 *   book: object,
 *   onOpen?: () => void,
 *   lead?: React.ReactNode,       // e.g. a queue number, before the cover
 *   meta?: React.ReactNode[],     // quiet meta line parts
 *   tag?: string,                 // a state the row is in ("Reading")
 *   primary?: React.ReactNode,    // the one visible action
 *   menu?: { label: string, onSelect: () => void, danger?: boolean }[],
 *   note?: React.ReactNode,       // a line in the Oracle's voice (a passage's reason)
 *   after?: React.ReactNode,      // e.g. a Folio for the book being read
 *   selection?: { active: boolean, selected: boolean, onToggle: () => void },
 * }} props
 */
export function ShelfRow({ book: b, onOpen, lead, meta, tag, primary, menu, selection, note, after }) {
  const t = useT();
  const selecting = selection?.active;
  const rowClick = selecting ? selection.onToggle : undefined;
  return (
    <li
      className={`shelf-row${selecting ? ' shelf-row--selecting' : ''}${selection?.selected ? ' is-selected' : ''}`}
      onClick={rowClick}
    >
      {selecting && (
        <span className="shelf-row__check" aria-hidden="true">
          {selection.selected && (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6"><path d="M20 6 9 17l-5-5" /></svg>
          )}
        </span>
      )}
      {lead != null && <span className="shelf-row__lead">{lead}</span>}
      <CoverThumb book={b} width={44} onClick={selecting ? undefined : onOpen} />
      <div className="shelf-row__body">
        <h3 className="shelf-row__title">
          {selecting ? (
            // The label forwards its click to the checkbox, which toggles; stop
            // it reaching the row as well, or one click would toggle twice.
            <label className="shelf-row__title-link" onClick={(e) => e.stopPropagation()}>
              <input
                type="checkbox"
                className="shelf-row__checkbox"
                checked={!!selection.selected}
                onChange={selection.onToggle}
                onClick={(e) => e.stopPropagation()}
              />
              {b.t}
            </label>
          ) : (
            <button type="button" className="shelf-row__title-link" onClick={onOpen}>{b.t}</button>
          )}
        </h3>
        {b.a && <p className="shelf-row__author">{b.a}</p>}
        {(meta?.length > 0 || tag) && (
          <p className="shelf-row__meta">
            {tag && <span className="shelf-row__tag">{tag}</span>}
            {meta?.map((m, i) => <span key={i}>{m}</span>)}
          </p>
        )}
        {note && <p className="shelf-row__note">{note}</p>}
        {after}
      </div>
      {!selecting && (primary || menu?.length > 0) && (
        <div className="shelf-row__actions">
          {primary}
          <RowMenu label={t('shelf.moreActions', { title: b.t })} items={menu} />
        </div>
      )}
    </li>
  );
}

export function ShelfList({ children }) {
  return <ul className="shelf-list">{children}</ul>;
}

export function NoMatch({ filters, summary }) {
  const t = useT();
  return (
    <EmptyState
      title={t('shelf.noMatchTitle')}
      body={filters.activeCount > 0
        ? t('shelfFilters.noMatchFilters').replace('{list}', summary)
        : t('shelf.noMatchPlain')}
      action={filters.activeCount > 0 ? { label: t('shelfFilters.clear'), onClick: filters.clearAdvanced } : undefined}
    />
  );
}

export function LoadHint({ shown, total }) {
  const t = useT();
  return <p className="shelf-load-hint">{t('shelf.loadHint', { shown, total })}</p>;
}
