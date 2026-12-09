// src/lib/router/pages.js — one registry of the lazily loaded pages.
//
// App.jsx builds each lazy page from this map, and preloadRoute() calls the
// same importer ahead of a click, so the chunk is already in the module cache
// when React asks for it (import() is memoised). Keyed by route name
// (RouterContext) so a link can preload what it points at.

export const PAGE_IMPORTS = {
  'stacks': () => import('../../views/Stacks'),
  'wishlist': () => import('../../views/Wishlist'),
  'library': () => import('../../views/Library'),
  'read-next': () => import('../../views/ReadNext'),
  'currently-reading': () => import('../../views/CurrentlyReading'),
  'profile': () => import('../../views/Profile'),
  'reader-profile': () => import('../../views/ReaderProfile'),
  'kindred': () => import('../../views/Kindred'),
  'about': () => import('../../views/About'),
  'changelog': () => import('../../views/Changelog'),
  'privacy': () => import('../../views/Privacy'),
  'terms': () => import('../../views/Terms'),
  'refund': () => import('../../views/Refund'),
  'not-found': () => import('../../views/NotFound'),
  'sitemap': () => import('../../views/SitemapPage'),
  'oracle': () => import('../../views/OracleFork'),
  'oracle-categories': () => import('../../views/OracleCategories'),
  'oracle-similar': () => import('../../views/OracleSimilar'),
  'oracle-ask': () => import('../../views/OracleAsk'),
  'plan-create': () => import('../../views/PlanCreate'),
  'plan-list': () => import('../../views/PlanList'),
  'plan-view': () => import('../../views/PlanView'),
  'list-view': () => import('../../views/ListView'),
  'lists-mine': () => import('../../views/Lists'),
  'lists': () => import('../../views/CuratedLists'),
  'lists-discover': () => import('../../views/ListDirectory'),
  'list-detail': () => import('../../views/ListDetail'),
  'series-page': () => import('../../views/SeriesPage'),
  'book-clubs': () => import('../../views/BookClubs'),
  'club-directory': () => import('../../views/ClubDirectory'),
  'book-club-create': () => import('../../views/BookClubCreate'),
  'book-club-detail': () => import('../../views/BookClubDetail'),
  'session-create': () => import('../../views/SessionCreate'),
  'session-detail': () => import('../../views/SessionDetail'),
  'join-club': () => import('../../views/JoinClub'),
  'genres-index': () => import('../../views/GenresIndex'),
  'family-page': () => import('../../views/FamilyPage'),
  'genre-page': () => import('../../views/GenrePage'),
};

const started = new Set();

/** Start loading a page's code without rendering it. Safe to call often. */
export function preloadRoute(name) {
  const load = PAGE_IMPORTS[name];
  if (!load || started.has(name)) return;
  started.add(name);
  // A failed preload is not an error: the real navigation retries the import.
  load().catch(() => started.delete(name));
}

/**
 * After the first screen settles, quietly load the pages the nav leads to,
 * one at a time and only when the browser is idle. They are small (1-17 KB
 * compressed), so the first click on any of them finds the code already
 * here. Skipped when the reader asked to save data or is on 2G.
 */
export function preloadNavPages(names) {
  if (typeof window === 'undefined') return;
  const conn = navigator.connection;
  if (conn && (conn.saveData || /(^|-)2g$/.test(conn.effectiveType || ''))) return;
  const idle = window.requestIdleCallback || ((cb) => setTimeout(cb, 200));
  const queue = [...names];
  const next = () => {
    const name = queue.shift();
    if (!name) return;
    preloadRoute(name);
    idle(next, { timeout: 3000 });
  };
  setTimeout(() => idle(next, { timeout: 3000 }), 1500);
}

