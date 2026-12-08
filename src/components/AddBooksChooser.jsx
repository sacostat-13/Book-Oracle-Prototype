// src/components/AddBooksChooser.jsx — v0.71
//
// "How do I add books?" kept arriving from readers, while the app already had
// five answers scattered across the nav, Library, Wishlist, Profile and The
// Stacks. This is one door to all of them, worded by what the reader has in
// front of them rather than by the name of the mechanism: nobody knows what a
// "bulk import" is, but everybody knows whether they are holding a pile.
//
// Open by default while the shelves are nearly empty — that is when the
// question gets asked — and folded to a single button once they are not.
// Every option hands off to the existing flow; nothing here imports a book.

import { useState } from 'react';
import { useData } from '../contexts/DataContext';
import { useRouter } from '../contexts/RouterContext';
import { useT } from '../contexts/I18nContext';
import ScanModal from './ScanModal';
import BulkImport from './BulkImport';

// Below this many books across all three shelves, the chooser starts open.
export const ADD_BOOKS_OPEN_BELOW = 5;

// Nav owns the search input (desktop bar or mobile menu), so the chooser asks
// for focus instead of reaching into Nav's DOM. Listened for in Nav.jsx.
export const FOCUS_SEARCH_EVENT = 'ro:focus-search';

// One stroke icon per way of adding (design.md: no characters as icons).
const ICONS = {
  scan: <path d="M4 7V5a1 1 0 0 1 1-1h2M17 4h2a1 1 0 0 1 1 1v2M20 17v2a1 1 0 0 1-1 1h-2M7 20H5a1 1 0 0 1-1-1v-2M8 8v8M11 8v8M14 8v8M16.5 8v8" />,
  goodreads: <path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4" />,
  bulk: <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4 4" /></>,
  stacks: <><rect x="4" y="4" width="6.5" height="6.5" rx="1" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="1" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1" /></>,
};

/**
 * @param {{ target?: 'library'|'wishlist', open?: boolean, onClose?: () => void }} props
 *   On the Dashboard it manages itself (open while shelves are sparse, folded
 *   after). A shelf page passes `open` and `onClose` and its own header button
 *   opens it; `target` is where a pasted list of titles lands.
 */
export default function AddBooksChooser({ target = 'library', open: openProp, onClose }) {
  const { state, loading } = useData();
  const { go } = useRouter();
  const t = useT();

  const shelfCount =
    (state.library || []).length +
    (state.wishlist || []).length +
    (state.currentlyReading || []).length;
  const sparse = !loading && shelfCount < ADD_BOOKS_OPEN_BELOW;

  // Derived, not seeded: shelves arrive after first render (and a cached empty
  // shelf can flash first — see cached-empty-shelf postmortem), so the default
  // follows the data until the reader opens or closes it themselves.
  const [userOpen, setUserOpen] = useState(null);
  const controlled = openProp !== undefined;
  const open = controlled ? openProp : (userOpen ?? sparse);
  const [scanOpen, setScanOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);

  const options = [
    { id: 'scan', onPick: () => setScanOpen(true) },
    { id: 'goodreads', onPick: () => go('profile', { tab: 'preferences', anchor: 'goodreads' }) },
    { id: 'bulk', onPick: () => setBulkOpen((v) => !v) },
    { id: 'search', onPick: () => window.dispatchEvent(new CustomEvent(FOCUS_SEARCH_EVENT)) },
    { id: 'stacks', onPick: () => go('stacks') },
  ];

  if (!open) {
    if (controlled) return null;
    return (
      <div className="db-add db-add--folded">
        <button className="btn btn-tertiary" onClick={() => setUserOpen(true)} aria-expanded="false">
          <span className="btn btn__plus">+</span> {t('dashboard.addBooks.toggle')}
        </button>
      </div>
    );
  }

  return (
    <section className="db-add" aria-labelledby="db-add-title">
      <div className="db-add__head">
        <div>
          <h2 id="db-add-title" className="db-add__title">{t('dashboard.addBooks.title')}</h2>
          <p className="db-add__intro">
            {sparse ? t('dashboard.addBooks.introEmpty') : t('dashboard.addBooks.intro')}
          </p>
        </div>
        {(controlled || !sparse) && (
          <button
            className="btn-icon db-add__close"
            onClick={() => { setBulkOpen(false); if (controlled) onClose?.(); else setUserOpen(false); }}
            aria-label={t('dashboard.addBooks.close')}
            title={t('dashboard.addBooks.close')}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>
          </button>
        )}
      </div>

      <div className="db-add__options">
        {options.map(({ id, onPick }) => (
          <button
            key={id}
            className={`db-add__option${id === 'bulk' && bulkOpen ? ' is-active' : ''}`}
            onClick={onPick}
            aria-expanded={id === 'bulk' ? bulkOpen : undefined}
          >
            <svg className="db-add__glyph" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[id]}</svg>
            <span className="db-add__label">{t(`dashboard.addBooks.${id}`)}</span>
            <span className="db-add__sub">{t(`dashboard.addBooks.${id}Sub`)}</span>
          </button>
        ))}
      </div>

      {bulkOpen && (
        <div className="db-add__bulk">
          <BulkImport target={target} onClose={() => setBulkOpen(false)} />
        </div>
      )}

      {scanOpen && <ScanModal onClose={() => setScanOpen(false)} />}
    </section>
  );
}
