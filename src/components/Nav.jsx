// src/components/Nav.jsx — The Books Oracle R2
// Grouped topbar: Logo · My Books ▾ · Social ▾ · [Oracle pill] · Search · 🔔 · User ▾
// Mobile: wordmark + ☰ → full-screen overlay menu (DS mobmenu pattern)
// Zero inline styles — all classes from layout/_nav.scss.

import { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { useData } from '../contexts/DataContext';
import { useLists } from '../hooks/useLists';
import { useClubs } from '../hooks/useClubs';
import { useRouter } from '../contexts/RouterContext';
import { useAuth } from '../contexts/AuthContext';
import { useAuthPrompt } from '../contexts/AuthPromptContext';
import { useI18n } from '../contexts/I18nContext';
import { useTheme } from '../contexts/ThemeContext';
import { useNotifications, notificationLabel, notificationRoute } from '../hooks/useNotifications';
import AnnouncementModal from './AnnouncementModal';
import { CURRENT_VERSION } from '../data/version';
import NavSearch from './NavSearch';
import ScanModal from './ScanModal';
import { useT } from '../contexts/I18nContext';
import { useClickOutside } from '../hooks/useClickOutside';
import { useScrollLock } from '../hooks/useScrollLock';
import { preloadRoute } from '../lib/router/pages';
import { CAN_SELL_PRO } from '../lib/native/platform';

// v0.79: the release notes (every release, both languages) load only when the
// what's-new modal or the announcement check needs them, not on every boot.
const loadReleases = () => import('../data/releases');
const ReleaseNotesModal = lazy(() => import('./ReleaseNotesModal'));


// ── SVG icons ─────────────────────────────────────────────────────────────────
const IconBell = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
    <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
    <path d="M13.73 21a2 2 0 0 1-3.46 0" />
  </svg>
);
const IconChevron = () => (
  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
    <path d="m6 9 6 6 6-6" />
  </svg>
);
const IconOracle = () => (
  // 4-pointed sparkle — the Oracle's sigil
  <svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <path d="M12 0 L14.5 9.5 L24 12 L14.5 14.5 L12 24 L9.5 14.5 L0 12 L9.5 9.5Z" />
  </svg>
);

// ── Logo mark (theme-aware raster logo) ──────────────────────────────────────
// Both images are always in the DOM; CSS shows only the one matching the
// current theme via the `theme-dark` / `theme-parchment` class Body carries
// (see ThemeContext.jsx). No re-render needed when the theme toggles.
const LogoMark = () => {
  const t = useT();

  return (
    <div className="nav-logo__mark btn" aria-hidden>
      <img src="/logo-dark-mode.png" alt="" className="nav-logo__img nav-logo__img--dark" />
      <img src="/logo-light-mode.png" alt="" className="nav-logo__img nav-logo__img--light" />
      <span className='nav-logo__text'>{t('app.brand')}</span>
    </div>
  )
};

// ── Utility: close-on-outside-click hook ──────────────────────────────────────
// ── Notification item ─────────────────────────────────────────────────────────
function NotifItem({ n, t, onClose, go, markOneRead, onAnnouncement }) {
  const actor = n.actor;
  const label = notificationLabel(n, t);
  const dest = notificationRoute(n);
  const clickable = n.type === 'announcement' || !!dest;

  function handleClick() {
    markOneRead(n.id);
    if (n.type === 'announcement') { onAnnouncement(n.data || {}); onClose(); }
    else if (dest) { go(dest[0], dest[1]); onClose(); }
  }

  const avatarContent = n.type === 'announcement'
    ? '✦'
    : (actor?.display_name || actor?.username || '?')[0].toUpperCase();

  return (
    <div
      className={`notif-item${n.read ? '' : ' notif-item--unread'}${clickable ? ' notif-item--clickable' : ''}`}
      onClick={clickable ? handleClick : undefined}
    >
      {actor?.avatar_url
        ? <img src={actor.avatar_url} alt="" referrerPolicy="no-referrer" className="notif-item__avatar" />
        : <div className="notif-item__avatar">{avatarContent}</div>
      }
      <div className="notif-item__body">
        <div className="notif-item__text" dangerouslySetInnerHTML={{ __html: label }} />
        <div className="notif-item__time">
          {new Date(n.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
        </div>
      </div>
    </div>
  );
}

// ── Main component ─────────────────────────────────────────────────────────────
export default function Nav({ onPreviewBook, guestMode = false }) {
  const { state, markReleasesSeen, dataHydrated } = useData();
  const { lists } = useLists();
  const { clubs } = useClubs();
  const { route, go } = useRouter();
  const { user, signOut } = useAuth();
  // v0.80: signing in opens the one sign-in window (Google, Apple, email)
  // instead of jumping straight to Google, which the iPhone app may not do.
  const { openAuth } = useAuthPrompt();
  const { lang, toggleLang, t, tNode } = useI18n();
  const { theme, toggleTheme } = useTheme();
  const { notifications, unreadCount, markAllRead, markOneRead } = useNotifications();

  const [menuOpen, setMenuOpen] = useState(false);
  const [booksOpen, setBooksOpen] = useState(false);
  const [socialOpen, setSocialOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [userOpen, setUserOpen] = useState(false);

  // v0.79: opening a menu says where the reader is about to go; start loading
  // those pages' code now, so the click itself doesn't wait for a download.
  useEffect(() => {
    if (booksOpen) ['wishlist', 'library', 'currently-reading', 'read-next', 'plan-list'].forEach(preloadRoute);
  }, [booksOpen]);
  useEffect(() => {
    if (socialOpen) ['lists', 'book-clubs', 'kindred'].forEach(preloadRoute);
  }, [socialOpen]);
  useEffect(() => {
    if (userOpen) ['profile', 'about'].forEach(preloadRoute);
  }, [userOpen]);
  const [activeAnnouncement, setActiveAnnouncement] = useState(null);
  const [releaseOpen, setReleaseOpen] = useState(false);
  // Scanning is a global affordance: a reader standing in a bookshop should
  // not have to navigate to a shelf first. Destination is chosen at the end.
  const [scanOpen, setScanOpen] = useState(false);
  // v0.70: a release flagged `major` announces itself once instead of waiting
  // to be found behind the sparkle.
  const [announceOpen, setAnnounceOpen] = useState(false);
  const announceChecked = useRef(false);
  const announcedReleaseRef = useRef(null);

  // v0.71: the dashboard's "I know the book I want" asks for the search box.
  // Desktop focuses the bar in place; below the nav breakpoint the bar is
  // hidden, so open the menu, whose head is the same search.
  useEffect(() => {
    function onFocusSearch() {
      const bar = document.querySelector('.topnav .nav-search-input');
      if (bar && bar.offsetParent !== null) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
        bar.focus();
        return;
      }
      setMenuOpen(true);
      setTimeout(() => document.querySelector('.mobile-menu .nav-search-input')?.focus(), 50);
    }
    window.addEventListener('ro:focus-search', onFocusSearch);
    return () => window.removeEventListener('ro:focus-search', onFocusSearch);
  }, []);

  // DEV only. Mirrors App.jsx's `?onboarding=reset`: visit any page with
  // `?whatsnew=reset` and the announcement opens again on the spot, without
  // touching lastSeenVersion in Supabase. Strips the param so a refresh does
  // not replay it forever.
  const [devReplayNonce, setDevReplayNonce] = useState(0);
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('whatsnew') !== 'reset') return;
    params.delete('whatsnew');
    const qs = params.toString();
    window.history.replaceState({}, '',
      window.location.pathname + (qs ? `?${qs}` : '') + window.location.hash);
    announceChecked.current = false;
    setDevReplayNonce((n) => n + 1);
  }, []);

  // v0.46: the nav "what's new" dot lights when a newer release has shipped
  // than the one the reader last opened.
  const hasUnseenRelease = state.lastSeenVersion !== CURRENT_VERSION;
  const openReleases = () => { setReleaseOpen(true); markReleasesSeen(); };

  // The unprompted what's-new modal. Deliberately narrow about when it fires:
  //
  //   - only for a signed-in, onboarded reader (guests have nowhere to put a
  //     scanned book, and onboarding already owns the screen)
  //   - only when the current release opted in with `major`
  //   - only once per reader per version — markReleasesSeen() runs on open, so
  //     dismissing and taking the CTA both count as seen
  //   - never on top of a dialog something else opened first. App.jsx's early
  //     returns already keep the password-reset gate and onboarding from
  //     co-existing with the nav, so this covers the remaining overlays
  //     (OracleGateDialog, ShareMomentModal) without a global modal manager.
  //     If a third thing ever needs to queue, that is when to build one.
  //
  // Runs on the state that arrives asynchronously from the profile, not on
  // mount, because lastSeenVersion is null on the first render of every
  // session. The ref keeps it to a single decision.
  //
  // v0.71.2: and only once that state IS the profile. On public routes Nav
  // mounts while DataContext is still loading, with `state` booted from
  // localStorage — a book page opened in a new tab read a stale
  // lastSeenVersion from there, announced, and the mark was then overwritten
  // by the Supabase load before it could persist. Every new tab, again.
  useEffect(() => {
    if (announceChecked.current) return;
    if (guestMode || !user || !dataHydrated || !state.onboarded) return undefined;
    const devReplay = import.meta.env.DEV && devReplayNonce > 0;
    if (!devReplay && state.lastSeenVersion === CURRENT_VERSION) return undefined;
    let cancelled = false;
    loadReleases().then(({ currentRelease }) => {
      if (cancelled || announceChecked.current) return;
      const release = currentRelease();
      announcedReleaseRef.current = release;
      if (!release?.major) return;
      // Any open dialog — every modal renders role="dialog" aria-modal="true"
      // (primitives/Modal, ScanModal). Not a class name: Modal's are hashed.
      if (document.querySelector('[aria-modal="true"]')) return;
      announceChecked.current = true;
      setAnnounceOpen(true);
      // The dev replay deliberately does not mark it seen, so ?whatsnew=reset
      // stays repeatable instead of being a one-shot you have to undo in SQL.
      if (!devReplay) markReleasesSeen();
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [guestMode, user, dataHydrated, state.onboarded, state.lastSeenVersion, markReleasesSeen, devReplayNonce]);

  function takeAnnouncementCta() {
    const action = announcedReleaseRef.current?.ctaAction;
    setAnnounceOpen(false);
    // Scanning is a modal, not a route — the CTA opens it directly, so the
    // reader goes from reading about it to doing it in one tap.
    if (action === 'scan') setScanOpen(true);
    // v0.71: the Pro rethink points at About → Pricing, which already honours
    // an `anchor` param (scrolls after render). Signed-in readers only ever
    // see the announcement, and About is readable by everyone.
    if (action === 'pricing' && CAN_SELL_PRO) go('about', { anchor: 'pricing' });
  }

  const booksRef = useRef(null);
  const socialRef = useRef(null);
  const bellRef = useRef(null);
  const userRef = useRef(null);

  useClickOutside(booksRef, () => setBooksOpen(false));
  useClickOutside(socialRef, () => setSocialOpen(false));
  useClickOutside(bellRef, () => setBellOpen(false));
  useClickOutside(userRef, () => setUserOpen(false));

  // Close all dropdowns on route change, unlock scroll
  useEffect(() => {
    setBooksOpen(false); setSocialOpen(false);
    setBellOpen(false); setUserOpen(false);
    setMenuOpen(false);
  }, [route.name]);

  // Counted lock shared with modals, so closing the menu can't unlock the page
  // behind a dialog that is still open.
  useScrollLock(menuOpen);

  function nav(name, params) {
    setMenuOpen(false); setBooksOpen(false); setSocialOpen(false);
    setBellOpen(false); setUserOpen(false);
    go(name, params);
  }

  function openBell() {
    const next = !bellOpen;
    setBellOpen(next);
    if (next) markAllRead();
    setSocialOpen(false); setBooksOpen(false); setUserOpen(false);
  }


  // Counts
  const readingCount = (state.currentlyReading?.length || 0) + (state.readNext?.length || 0);
  const listsCount = lists.length;
  const clubsCount = clubs.length;

  // Active-state helpers
  const booksActive = ['wishlist', 'library', 'currently-reading', 'read-next', 'plan-create', 'plan-list', 'plan-view'].includes(route.name);
  const socialActive = ['lists', 'lists-mine', 'lists-discover', 'list-detail',
    'book-clubs', 'book-club-create', 'book-club-detail', 'club-directory',
    'session-create', 'session-detail', 'kindred', 'reader-profile'].includes(route.name);

  // User display
  const userLabel = state.profile?.displayName || user?.email?.split('@')[0] || '';
  // v0.52.1: was state.profile?.avatar_url — the client profile object uses
  // camelCase (DataContext maps the column), so the nav avatar never rendered.
  const userAvatar = state.profile?.avatarUrl;
  const userInitial = userLabel?.[0]?.toUpperCase() || '?';
  const toggleLangLabel = lang === 'en' ? t('nav.switchToSpanish') : t('nav.switchToEnglish');

  // ── Guest mode: logo-only nav for unauthenticated public pages ─────────────
  // Clicking the logo sends the user back to '/' which renders the sign-in gate.
  if (guestMode) {
    return (
      <nav className="topnav" role="navigation" aria-label="Main navigation">
        <button className="nav-logo" onClick={() => go('dashboard')} aria-label="The Books Oracle — Home">
          <LogoMark />
        </button>
      </nav>
    );
  }

  return (
    <>
      {/* ════ Top bar ════════════════════════════════════════════════════════ */}
      <nav className="topnav" role="navigation" aria-label="Main navigation">

        {/* Logo */}
        <button className="nav-logo" onClick={() => nav('dashboard')} aria-label="The Books Oracle — Home">
          <LogoMark />
        </button>

        {/* ── Desktop nav groups ── */}
        <div className="nav-groups">

          {/* My Books ▾ */}
          <div className="nav-group" ref={booksRef}>
            <button
              className={`nav-group__trigger${booksActive ? ' is-active' : ''}`}
              onClick={() => { setBooksOpen(v => !v); setSocialOpen(false); setUserOpen(false); }}
              aria-haspopup="true"
              aria-expanded={booksOpen}
            >
              {t('nav.myBooks') || 'My Books'}
              {/* {readingCount > 0 && <span className="nav-group__badge">{readingCount}</span>} */}
              <span className="nav-group__caret"><IconChevron /></span>
            </button>

            {booksOpen && (
              <div className="nav-group__menu">
                <button className={`nav-group__item${route.name === 'wishlist' ? ' is-active' : ''}`} onClick={() => nav('wishlist')}>
                  {t('nav.wishlist')}
                  {state.wishlist?.length > 0 && <span className="nav-group__badge">{state.wishlist.length}</span>}
                </button>
                <button className={`nav-group__item${route.name === 'library' ? ' is-active' : ''}`} onClick={() => nav('library')}>
                  {t('nav.library')}
                  {state.library?.length > 0 && <span className="nav-group__badge">{state.library.length}</span>}
                </button>
                <div className="nav-group__divider" />
                <button className={`nav-group__item${route.name === 'currently-reading' ? ' is-active' : ''}`} onClick={() => nav('currently-reading')}>
                  {t('nav.currentlyReadingFull')}
                  {state.currentlyReading?.length > 0 && <span className="nav-group__badge">{state.currentlyReading.length}</span>}
                </button>
                <button className={`nav-group__item${route.name === 'read-next' ? ' is-active' : ''}`} onClick={() => nav('read-next')}>
                  {t('nav.readNext')}
                  {state.readNext?.length > 0 && <span className="nav-group__badge">{state.readNext.length}</span>}
                </button>
                <div className="nav-group__divider" />
                <button className={`nav-group__item${(route.name === 'plan-list' || route.name === 'plan-create' || route.name === 'plan-view') ? ' is-active' : ''}`} onClick={() => nav('plan-list')}>
                  {t('nav.plans')}
                </button>
              </div>
            )}
          </div>

          {/* Social ▾ */}
          <div className="nav-group" ref={socialRef}>
            <button
              className={`nav-group__trigger${socialActive ? ' is-active' : ''}`}
              onClick={() => { setSocialOpen(v => !v); setBooksOpen(false); setUserOpen(false); }}
              aria-haspopup="true"
              aria-expanded={socialOpen}
            >
              {t('nav.social') || 'Social'}
              <span className="nav-group__caret"><IconChevron /></span>
            </button>

            {socialOpen && (
              <div className="nav-group__menu">
                <button className={`nav-group__item${['lists', 'lists-mine', 'lists-discover', 'list-detail'].includes(route.name) ? ' is-active' : ''}`} onClick={() => nav('lists')}>
                  {t('nav.lists')}
                  {listsCount > 0 && <span className="nav-group__badge">{listsCount}</span>}
                </button>
                <button className={`nav-group__item${['book-clubs', 'book-club-detail', 'book-club-create', 'club-directory'].includes(route.name) ? ' is-active' : ''}`} onClick={() => nav('book-clubs')}>
                  {t('nav.bookClubs')}
                  {clubsCount > 0 && <span className="nav-group__badge">{clubsCount}</span>}
                </button>
                <button className={`nav-group__item${['kindred', 'reader-profile'].includes(route.name) ? ' is-active' : ''}`} onClick={() => nav('kindred')}>
                  {t('nav.kindred') || 'Kindred'}
                </button>
              </div>
            )}
          </div>

          {/* Oracle pill — distinct accent CTA */}
          <button
            className={`nav-oracle${route.name === 'oracle' ? ' is-active' : ''}`}
            onClick={() => nav('oracle')}
            onPointerEnter={() => preloadRoute('oracle')}
            aria-label="The Oracle"
          >
            <span className="nav-oracle__icon"><IconOracle /></span>
            {t('nav.oracle')}
          </button>

          {/* v0.59: The Stacks sits beside the Oracle as the second primary
              action. It's the browse-anytime destination, so it gets the same
              visual weight rather than being buried in a dropdown or at the
              bottom of the dashboard. */}
          <button
            className={`nav-stacks${route.name === 'stacks' ? ' is-active' : ''}`}
            onClick={() => nav('stacks')}
            onPointerEnter={() => preloadRoute('stacks')}
          >
            {t('nav.stacks')}
          </button>
        </div>

        <div className="nav-spacer" />

        {/* Search */}
        <div className="nav-search">
          <NavSearch onPreviewBook={onPreviewBook} />
        </div>

        {/* ── Icon cluster ── */}
        <div className="nav-icons">

          {/* Scan — global entry point */}
          {user && (
            <button
              className="nav-scan"
              onClick={() => setScanOpen(true)}
              aria-label={t('nav.scan')}
              title={t('nav.scan')}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 7V5a2 2 0 0 1 2-2h2" />
                <path d="M17 3h2a2 2 0 0 1 2 2v2" />
                <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
                <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
                <path d="M7 8v8M10 8v8M13 8v8M17 8v8" />
              </svg>
            </button>
          )}

          {/* What's new */}
          <button
            className="nav-whatsnew"
            onClick={openReleases}
            onPointerEnter={() => { import('./ReleaseNotesModal'); }}
            aria-label={t('nav.whatsNew')}
            title={t('nav.whatsNew')}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 3l1.9 4.6L18.5 9l-4.6 1.9L12 15.5 10.1 10.9 5.5 9l4.6-1.4L12 3z" />
            </svg>
            {hasUnseenRelease && <span className="nav-whatsnew__dot" aria-hidden="true" />}
          </button>

          {/* Bell */}
          {user && (
            <div style={{ position: 'relative' }} ref={bellRef}>
              <button
                className={`nav-bell${bellOpen ? ' is-open' : ''}`}
                onClick={openBell}
                aria-label={t('nav.notifications')}
              >
                <IconBell />
                {unreadCount > 0 && (
                  <span className="nav-bell__badge">{unreadCount > 9 ? '9+' : unreadCount}</span>
                )}
              </button>

              {bellOpen && (
                <div className="notif-panel">
                  <div className="notif-panel__head">{t('nav.notifications')}</div>
                  {notifications.length === 0 ? (
                    <div className="notif-panel__empty">{t('nav.noNotifications')}</div>
                  ) : (
                    <div className="notif-panel__list">
                      {notifications.map(n => (
                        <NotifItem
                          key={n.id}
                          n={n} t={t}
                          onClose={() => setBellOpen(false)}
                          go={go}
                          markOneRead={markOneRead}
                          onAnnouncement={setActiveAnnouncement}
                        />
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* User chip */}
          <div style={{ position: 'relative' }} ref={userRef}>
            <button
              className={`nav-user${userOpen ? ' is-open' : ''}`}
              onClick={() => { setUserOpen(v => !v); setBooksOpen(false); setSocialOpen(false); setBellOpen(false); }}
              aria-haspopup="true"
              aria-expanded={userOpen}
            >
              <div className="nav-user__avatar">
                {userAvatar
                  ? <img src={userAvatar} alt={userLabel} referrerPolicy="no-referrer" />
                  : userInitial
                }
              </div>
              {userLabel && <span className="nav-user__label">{userLabel}</span>}
            </button>

            {userOpen && (
              <div className="nav-group__menu nav-group__menu--right">
                <button className={`nav-group__item${route.name === 'profile' ? ' is-active' : ''}`} onClick={() => nav('profile')}>
                  {t('nav.profile')}
                </button>
                <button className={`nav-group__item${route.name === 'about' ? ' is-active' : ''}`} onClick={() => nav('about')}>
                  {t('nav.about')}
                </button>
                <div className="nav-group__divider" />
                <button className="nav-group__item" onClick={() => { toggleLang(); setUserOpen(false); }}>
                  {toggleLangLabel}
                </button>
                <button className="nav-group__item" onClick={() => { toggleTheme(); setUserOpen(false); }}>
                  {theme === 'dark' ? '☀ ' + (t('nav.parchmentMode') || 'Parchment') : '☾ ' + (t('nav.darkMode') || 'Dark mode')}
                </button>
                <div className="nav-group__divider" />
                {user
                  ? <button className="nav-group__item" onClick={() => { signOut(); setUserOpen(false); }} title={user.email}>{t('nav.signOut')}</button>
                  : <button className="nav-group__item" onClick={() => { openAuth({ mode: 'signin', from: 'nav' }); setUserOpen(false); }}>{t('nav.signIn')}</button>
                }
              </div>
            )}
          </div>
        </div>

        {/* What's new — mobile (v0.65)
            The desktop copy lives in .nav-icons, which is display:none below
            the tablet breakpoint, so upcoming releases were unreachable on a
            phone: no icon in the bar and no row in the overlay menu either.
            This is the same button with the same unseen dot, placed beside the
            hamburger rather than inside the menu so the dot stays visible
            without opening anything — which is the whole point of a dot. */}
        <button
          className="nav-whatsnew nav-whatsnew--mobile"
          onClick={openReleases}
          aria-label={t('nav.whatsNew')}
          title={t('nav.whatsNew')}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 3l1.9 4.6L18.5 9l-4.6 1.9L12 15.5 10.1 10.9 5.5 9l4.6-1.4L12 3z" />
          </svg>
          {hasUnseenRelease && <span className="nav-whatsnew__dot" aria-hidden="true" />}
        </button>

        {/* Mobile hamburger */}
        <button
          className={`nav-hamburger${menuOpen ? ' is-open' : ''}`}
          onClick={() => setMenuOpen(v => !v)}
          aria-label={menuOpen ? t('nav.closeMenu') : t('nav.openMenu')}
          aria-expanded={menuOpen}
          aria-controls="mobile-menu"
        >
          <span /><span /><span />
        </button>
      </nav>

      {/* ════ Mobile full-screen menu ════════════════════════════════════════ */}
      {menuOpen && (
        <div id="mobile-menu" className="mobile-menu" role="dialog" aria-modal="true" aria-label={t('nav.menuLabel')}>
          <div className="mobile-menu__head">
            <LogoMark />
            <div className="mobile-menu__search">
              <NavSearch onPreviewBook={onPreviewBook} compact />
            </div>
            <button
              className="btn-icon"
              onClick={() => setMenuOpen(false)}
              aria-label={t('nav.closeMenu')}
            >✕</button>
          </div>

          <div className="mobile-menu__body">
            <div className="mobile-menu__section-label">{t('nav.myBooks') || 'My Books'}</div>
            {[
              { name: 'stacks', label: t('nav.stacks') },
              { name: 'wishlist', label: t('nav.wishlist'), count: state.wishlist?.length },
              { name: 'library', label: t('nav.library'), count: state.library?.length },
              { name: 'currently-reading', label: t('nav.currentlyReadingFull'), count: state.currentlyReading?.length },
              { name: 'read-next', label: t('nav.readNext'), count: state.readNext?.length },
            ].map(({ name, label, count }) => (
              <button key={name} className={`mobile-menu__item${route.name === name ? ' is-active' : ''}`} onClick={() => nav(name)}>
                {label}
                {count > 0 && <span className="mobile-menu__badge">{count}</span>}
              </button>
            ))}
            {user && (
              <button className="mobile-menu__item" onClick={() => { setMenuOpen(false); setScanOpen(true); }}>
                {t('nav.scan')}
              </button>
            )}
            <button className={`mobile-menu__item${(route.name === 'plan-list' || route.name === 'plan-create' || route.name === 'plan-view') ? ' is-active' : ''}`} onClick={() => nav('plan-list')}>
              {t('nav.plans')}
            </button>

            <div className="mobile-menu__section-label">Social</div>
            {[
              { name: 'lists', label: t('nav.lists'), count: listsCount },
              { name: 'book-clubs', label: t('nav.bookClubs'), count: clubsCount },
              { name: 'kindred', label: t('nav.kindred') || 'Kindred', count: 0 },
            ].map(({ name, label, count }) => (
              <button key={name} className={`mobile-menu__item${route.name === name ? ' is-active' : ''}`} onClick={() => nav(name)}>
                {label}
                {count > 0 && <span className="mobile-menu__badge">{count}</span>}
              </button>
            ))}

            <div className="mobile-menu__section-label">Oracle</div>
            <button className={`mobile-menu__item${route.name === 'oracle' ? ' is-active' : ''}`} onClick={() => nav('oracle')}>
              ✦ {t('nav.oracle')}
            </button>
          </div>

          <div className="mobile-menu__foot">
            <button className="mobile-menu__item" onClick={() => nav('profile')}>{t('nav.profile')}</button>
            <button className="mobile-menu__item" onClick={() => nav('about')}>{t('nav.about')}</button>
            <div className="mobile-menu__divider" />
            <button className="mobile-menu__item" onClick={() => { toggleLang(); setMenuOpen(false); }}>{toggleLangLabel}</button>
            <button className="mobile-menu__item" onClick={() => { toggleTheme(); setMenuOpen(false); }}>
              {theme === 'dark' ? '☀ Parchment' : '☾ Dark mode'}
            </button>
            <div className="mobile-menu__divider" />
            {user
              ? <button className="mobile-menu__item" onClick={() => { signOut(); setMenuOpen(false); }} title={user.email}>{t('nav.signOut')}</button>
              : <button className="mobile-menu__item" onClick={() => { openAuth({ mode: 'signin', from: 'nav' }); setMenuOpen(false); }}>{t('nav.signIn')}</button>
            }
          </div>
        </div>
      )}

      {activeAnnouncement && (
        <AnnouncementModal announcement={activeAnnouncement} onClose={() => setActiveAnnouncement(null)} />
      )}
      <Suspense fallback={null}>
        {releaseOpen && (
          <ReleaseNotesModal onClose={() => setReleaseOpen(false)} />
        )}
        {announceOpen && (
          <ReleaseNotesModal
            announce
            onCta={takeAnnouncementCta}
            onClose={() => setAnnounceOpen(false)}
          />
        )}
      </Suspense>
      {scanOpen && <ScanModal onClose={() => setScanOpen(false)} />}
    </>
  );
}
