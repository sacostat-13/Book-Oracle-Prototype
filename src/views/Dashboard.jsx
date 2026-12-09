// src/views/Dashboard.jsx — The Books Oracle
// The signed-in home. Layout: a greeting with the shelf ledger, then the reading
// desk (the book in hand beside the Oracle's Spark), then the reader's widgets.
// Styles live in pages/_dashboard.scss; the system is described in design.md.

import { useMemo, useState, useCallback, useEffect, useRef } from 'react';
import { useData } from '../contexts/DataContext';
import { effectivePages, effectiveMinutes, isAudioEdition, formatMinutes } from '../lib/book/editions';
import { RowListSkeleton } from '../components/Skeleton';
import { useRouter } from '../contexts/RouterContext';
import { useT, useI18n } from '../contexts/I18nContext';
import { useAuth } from '../contexts/AuthContext';
import { useOracleQuota } from '../contexts/OracleQuotaContext';
import { callClaude } from '../lib/oracle/claudeApi';
import { bookKey, openBookTab } from '../lib/book/bookHelpers';
import { sample } from '../lib/util/random';
import { monthlyReadingStreak, streakTemperature } from '../lib/scoring/readingStreak';
import { parseIsoDate, localDayKey, calendarDaysAgo } from '../lib/util/dates';
import { rowLinkProps } from '../lib/util/a11y';
import { buildTasteProfile } from '../lib/scoring/tasteProfile';
import { suggestLevelFromTaste } from '../lib/scoring/levelNudge';
import { goalDirective, describeTasteProfile } from '../lib/oracle/tastePrompt';
import { getFollowingFeedEvents } from '../hooks/useFollows';
import { supabase } from '../lib/api/supabase';
import CoachMark from '../components/CoachMark';
import { OracleQuotaBadge } from '../components/OracleQuotaBadge';
import { logRecommendations } from '../lib/oracle/oracleProvenance';
import Avatar from '../components/Avatar';
import AddBooksChooser from '../components/AddBooksChooser';
import BookMark from '../components/BookMark';
import StarRating from '../components/primitives/StarRating';
import CoverThumb from '../components/CoverThumb';
import Folio, { readingProgress } from '../components/Folio';
import { orderByReadingActivity } from '../lib/book/readingOrder';
import { ReadingLog, LogRow } from '../components/ReadingLog';

const FEED_PAGE_SIZE = 5;

// ─── Default widget layout ────────────────────────────────────────────────────
// Currently Reading is not in this list: it is pinned to the top of the
// Dashboard and can't be hidden or moved (v0.77). It is the page's anchor, and
// readers who had switched it off lost sight of their own open books.
export const PINNED_WIDGET = 'currently-reading';

export const DEFAULT_DASHBOARD_LAYOUT = [
  { id: 'oracle-spark', visible: true },
  { id: 'quick-actions', visible: true },
  { id: 'reading-stats', visible: true },
  { id: 'reading-goal', visible: true },
  { id: 'series-progress', visible: true },
  { id: 'streak', visible: true },
  { id: 'plans', visible: true },
  { id: 'clubs', visible: true },
  { id: 'friends-feed', visible: true },
  { id: 'feed', visible: true },
];

// Widgets that read well side by side. Consecutive compact widgets share one
// responsive row (.db-row); everything else takes the full width. A compact
// widget that renders nothing simply leaves the row, and auto-fit closes the gap.
// The feeds take the full width and lay their entries out in two columns, so a
// short feed never sits beside a long one with a blank column under it.
const COMPACT_WIDGETS = new Set([
  'currently-reading', 'oracle-spark', 'reading-stats', 'reading-goal', 'series-progress', 'streak',
]);

// v0.79: "{n} books · {m} months". The months were read from plan.timeline,
// which no plan has, so every passage said "undefined months". Derived from
// the books' month numbers instead, as PlanView does; a passage without months
// gets the book count alone.
function planMetaLine(plan, t) {
  const books = plan.books || [];
  const months = books.some((b) => b.month) ? Math.max(...books.map((b) => b.month || 1)) : 0;
  return months > 0
    ? t('plans.summaryMonths', { count: books.length, months })
    : t('plans.summaryBooks', { count: books.length });
}

function groupLayout(visible) {
  const groups = [];
  for (const w of visible) {
    const last = groups[groups.length - 1];
    if (COMPACT_WIDGETS.has(w.id) && last?.row) last.ids.push(w.id);
    else groups.push({ row: COMPACT_WIDGETS.has(w.id), ids: [w.id] });
  }
  return groups;
}

// i18n strings that carry inline markup (the page-title accent) read as plain
// text where they are used as link labels.
// "Started Today" → "Started today" (es: "Empezado hace 6 días").
const lowerFirst = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const plain = (s) => String(s || '').replace(/<[^>]*>/g, '');

function resolveLayout(saved) {
  if (!saved || !Array.isArray(saved)) return DEFAULT_DASHBOARD_LAYOUT;
  // Saved layouts from before v0.77 still carry the pinned widget, sometimes
  // switched off. It is dropped here and rendered first regardless.
  const kept = saved.filter((w) => w.id !== PINNED_WIDGET);
  const savedIds = new Set(kept.map((w) => w.id));
  const merged = [...kept];
  for (const w of DEFAULT_DASHBOARD_LAYOUT) {
    if (!savedIds.has(w.id)) merged.push({ ...w });
  }
  return merged;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
// Local calendar day (dates.js); toISOString() grouped by the UTC day.
function dayKey(d) { return localDayKey(d) || 'x'; }

function relativeDay(dateStr, t) {
  if (!dateStr) return '';
  // Calendar days, not 24-hour blocks: finished at 23:00 last night is
  // "yesterday" this morning (dates.js).
  const diff = calendarDaysAgo(dateStr);
  if (diff == null) return '';
  if (diff === 0) return t('dashboard.today');
  if (diff === 1) return t('dashboard.yesterday');
  if (diff < 7) return t('dashboard.daysAgo', { count: diff });
  if (diff < 30) return t('dashboard.weeksAgo', { count: Math.floor(diff / 7) });
  return t('dashboard.monthsAgo', { count: Math.floor(diff / 30) });
}

function buildFeed(state) {
  const events = [];
  const lib = state.library || [];
  const wl = state.wishlist || [];
  const plans = state.plans || [];

  for (const b of lib) {
    if (b.dateRead) events.push({ type: 'finished', date: b.dateRead, book: b, key: 'f-' + bookKey(b) });
    if (b.startedAt) events.push({ type: 'started', date: b.startedAt, book: b, key: 's-' + bookKey(b) });
  }
  for (const b of state.currentlyReading || []) {
    if (b.startedAt) events.push({ type: 'started', date: b.startedAt, book: b, key: 'cs-' + bookKey(b) });
  }
  // Group wishlist additions by day
  const byDay = {};
  for (const b of wl) {
    if (b.addedAt) { const k = dayKey(b.addedAt); (byDay[k] = byDay[k] || { date: b.addedAt, books: [] }).books.push(b); }
  }
  for (const [k, { date, books }] of Object.entries(byDay)) {
    events.push({ type: 'wishlisted', date, books, key: 'w-' + k });
  }
  for (const p of plans) {
    if (p.createdAt) events.push({ type: 'plan', date: p.createdAt, plan: p, key: 'p-' + (p._id || p.createdAt) });
  }
  return events.sort((a, b) => (parseIsoDate(b.date) || 0) - (parseIsoDate(a.date) || 0));
}

// ─── Sparkle SVG icon (Oracle sigil) ─────────────────────────────────────────
const IconSparkle = ({ size = 11 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <path d="M12 0 L14.5 9.5 L24 12 L14.5 14.5 L12 24 L9.5 14.5 L0 12 L9.5 9.5Z" />
  </svg>
);

// ─── Widget heading ──────────────────────────────────────────────
// A real <h2> in Instrument Serif roman. No glyph and no overline: the heading
// carries the section on its own.
function WidgetTitle({ label }) {
  return <h2 className="db-widget-title">{label}</h2>;
}

// ─── Widget shell ─────────────────────────────────────────────────────────────
// `actions` sit on the heading's line, at the right (Kindred's refresh).
function WidgetShell({ label, className, actions, children }) {
  return (
    <section className={`db-section${className ? ' ' + className : ''}`}>
      {label && (actions
        ? <div className="db-section__head"><WidgetTitle label={label} /><div className="db-section__actions">{actions}</div></div>
        : <WidgetTitle label={label} />)}
      {children}
    </section>
  );
}

// ─── Currently Reading ────────────────────────────────────────────────────────
// The book in hand leads the page. Progress is set as a folio, the page number a
// printed book carries ("p. 112 of 288"), over a hairline rule that fills.

// Only the lead book (the most recently started) sits on the desk beside the
// Spark, so the two cards keep one height however many books are open. The
// rest go to "Also reading", a full-width list right under the desk.
function CurrentlyReadingWidget({ book: b, editions, onOpenBook, go, t }) {
  // Pinned, so it shows with nothing open too: an empty desk is information.
  if (!b) {
    return (
      <WidgetShell label={t('dashboard.currentlyReading')} className="db-section--desk">
        <div className="db-book db-book--empty">
          <p className="db-book__empty">{t('dashboard.crEmpty')}</p>
          <button type="button" className="btn-tertiary btn--sm db-book__open" onClick={() => go('read-next')}>
            {t('dashboard.crEmptyAction')}
          </button>
        </div>
      </WidgetShell>
    );
  }
  const open = () => onOpenBook?.(b);
  const started = b.startedAt || b.started_at;
  return (
    <WidgetShell label={t('dashboard.currentlyReading')} className="db-section--desk">
      <article className="db-book">
        <CoverThumb book={b} width={84} onClick={open} />
        <div className="db-book__body">
          <h3 className="db-book__title">
            <button type="button" className="db-book__title-link" onClick={open}>{b.t}</button>
          </h3>
          {b.a && <p className="db-book__author">{b.a}</p>}
          <Folio progress={readingProgress(b, editions)} />
          {started && (
            <p className="db-book__since">{t('dashboard.crStarted', { when: lowerFirst(relativeDay(started, t)) })}</p>
          )}
          <button type="button" className="btn-tertiary btn--sm db-book__open" onClick={open}>
            {t('dashboard.crContinue')}
          </button>
        </div>
      </article>
    </WidgetShell>
  );
}

function AlsoReadingWidget({ books, editions, onOpenBook, t }) {
  if (!books?.length) return null;
  return (
    <WidgetShell label={t('dashboard.alsoReading')}>
      <ul className="db-also">
        {books.map((b, i) => {
          const open = () => onOpenBook?.(b);
          return (
            <li key={b.bookId || i} className="db-also__item">
              <CoverThumb book={b} width={44} onClick={open} />
              <div className="db-also__body">
                <h3 className="db-also__title">
                  <button type="button" className="db-book__title-link" onClick={open}>{b.t}</button>
                </h3>
                {b.a && <p className="db-also__author">{b.a}</p>}
                <Folio progress={readingProgress(b, editions)} size="sm" />
              </div>
            </li>
          );
        })}
      </ul>
    </WidgetShell>
  );
}

// ─── Oracle Spark ─────────────────────────────────────────────────────────────
function OracleSparkWidget({ wishlist, go, t, profile, tasteProfile }) {
  const { quota, refresh: refreshQuota, confirmOracleCall } = useOracleQuota();
  const [state, setState] = useState('idle');
  const [result, setResult] = useState(null);

  const hasWishlist = (wishlist || []).length > 0;
  const quotaEmpty = !quota?.unlimited && quota?.calls_remaining === 0;

  async function draw() {
    if (!hasWishlist || quotaEmpty) return;
    // v0.58: the Spark sits on the dashboard and is the most likely first
    // Oracle call anyone makes, so it is the most important one to explain
    // before it happens.
    if (!(await confirmOracleCall('spark'))) return;
    setState('loading'); setResult(null);
    try {
      // sample() copies before shuffling — `wishlist` is state.wishlist, and the
      // old in-place .sort() reordered the reader's real wishlist on every draw.
      const titles = sample(wishlist, 20)
        .map((b) => `"${b.t}" by ${b.a}`).join('\n');
      // v0.38: fold onboarding personalization into the Spark prompt when present —
      // favorite genres bias the pick, current mood shapes the "reason" framing.
      const favGenres = profile?.favoriteGenres || [];
      const mood = profile?.currentMood || [];
      // v0.50: stated reading level + goal join the Spark personalization.
      //
      // v0.63.3: so does the taste profile. Spark was the only Oracle surface
      // that never saw genre affinity — it knew the reader's STATED favourite
      // genres but not which genres they actually rate highly, which is the
      // difference between what someone says they like and what they finish at
      // five stars. It is one line of prompt and the widget already had the
      // library loaded upstream.
      const tasteSummary = describeTasteProfile(tasteProfile);
      const personalization = [
        tasteSummary || null,
        favGenres.length > 0 ? `Reader's favorite genres: ${favGenres.join(', ')}. Lean toward these when a good option exists, but don't force it.` : null,
        mood.length > 0 ? `Reader says they're currently in the mood for: ${mood.join(', ')}. Frame the pick and reason with this in mind.` : null,
        profile?.readingLevel != null ? `Reader's stated reading level: ${profile.readingLevel}/5 (1=casual page-turners, 5=experimental prose).` : null,
        goalDirective(profile?.goal),
      ].filter(Boolean).join(' ');
      const raw = await callClaude(
        `${personalization ? personalization + '\n\n' : ''}From this wishlist, pick ONE book that would most pleasantly surprise me right now. Return ONLY JSON: { title, author, reason }. The reason is one plain sentence (max 25 words) naming what in my reading or this wishlist the pick connects to. Be specific; no grand or mystical phrasing.\n\n${titles}`,
        'You are the Oracle of a reading app: you offer guidance, the reader chooses. Return only valid JSON, no markdown.',
        { source: 'spark' } // v0.58: history label (schema_v44)
      );
      if (!raw) { setState('error'); return; }
      const parsed = JSON.parse(raw.replace(/```json|```/g, '').trim());
      const match = (wishlist || []).find((b) =>
        b.t?.toLowerCase().replace(/[^a-z0-9]/g, '') === parsed.title?.toLowerCase().replace(/[^a-z0-9]/g, '')
      );
      // v0.58 provenance. Spark is logged but is NOT comparable to the other
      // surfaces: it recommends from the reader's own wishlist, so the book was
      // already chosen once by them. Its "accept" is picking the book up, not
      // adding it, and it has no rejection to observe — the metrics queries
      // exclude surface = 'spark' for that reason. Logged anyway so the
      // exclusion is a decision made against data rather than a gap.
      // Logging is bookkeeping: if it fails, the reader still gets the pick
      // their call paid for. It used to throw into the catch below and replace
      // a good result with "Something went wrong."
      let sparkRecId = null;
      try {
        [sparkRecId] = await logRecommendations('spark', [parsed]);
      } catch (logErr) {
        console.error('Spark: logRecommendations failed', logErr);
      }
      setResult({ ...parsed, book: match || null, recommendationId: sparkRecId ?? null });
      setState('result');
    } catch (e) {
      setState(e?.code === 'quota_exceeded' ? 'quota' : 'error');
    } finally {
      // The call may have been spent even when parsing failed afterwards, so
      // the badge refreshes either way.
      refreshQuota?.();
    }
  }

  return (
    <WidgetShell label={t('dashboard.widgetSpark')} className="db-section--desk">
      <div className="db-spark">
        {state === 'idle' && (
          <>
            <p className="db-spark__prompt">{t('dashboard.sparkSub')}</p>
            {/* v0.58: Spark was the ONLY Oracle surface with no quota badge —
                Ask, Similar, Categories and the Oracle fork all carry one. It
                is also the most prominent and the most likely first Oracle
                call anyone makes, and its copy ("one book from your wishlist")
                reads like a local shuffle of a list you already own. Drawing
                from your own shelf does not make it free: the pick and the
                reason are still written by the Oracle. Say so where the button
                is, not only in the first-use dialog. */}
            {hasWishlist && !quotaEmpty && (
              <div className="db-spark__cost">
                <OracleQuotaBadge />
              </div>
            )}
            <div className="db-spark__actions">
              {quotaEmpty ? (
                <>
                  <span className="db-spark__empty-text">{t('oracle.quotaWallTitle')}</span>
                  <button className="btn-tertiary btn--sm" onClick={() => go('profile', { scrollTo: 'subscription' })}>
                    {t('dashboard.aiQuotaUpgrade')}
                  </button>
                </>
              ) : !hasWishlist ? (
                <button className="btn-tertiary" onClick={() => go('wishlist')}>
                  {t('dashboard.sparkNoWishlist')}
                </button>
              ) : (
                <button className="btn-accent db-spark__draw" onClick={draw}>
                  <IconSparkle size={12} /> {t('dashboard.sparkButton')}
                </button>
              )}
            </div>
          </>
        )}

        {state === 'loading' && (
          <div className="db-spark__loading">
            <div className="loading-spinner" />
            <span className="db-spark__loading-label">{t('dashboard.sparkDrawing')}</span>
          </div>
        )}

        {state === 'result' && result && (
          <div className="db-spark__result">
            {result.book && (
              <CoverThumb book={result.book} width={64} onClick={() => result.book && openBookTab(result.book, 'dashboard')} />
            )}
            <div className="db-spark__result-meta">
              <h3 className="db-spark__result-title">
                {result.book ? (
                  <button type="button" className="db-spark__result-link"
                    onClick={() => openBookTab(result.book, 'dashboard')}>
                    {result.title}
                  </button>
                ) : result.title}
              </h3>
              <div className="db-spark__result-author">{result.author}</div>
              {result.reason && (
                <p className="db-spark__result-reason">"{result.reason}"</p>
              )}
              <button className="btn-tertiary btn--sm"
                onClick={() => { setState('idle'); setResult(null); }}>
                {t('dashboard.sparkTryAgain')}
              </button>
            </div>
          </div>
        )}

        {(state === 'error' || state === 'quota') && (
          <div className="db-spark__empty">
            <span className="db-spark__empty-text">
              {state === 'quota' ? t('oracle.quotaWallTitle') : t('dashboard.sparkError')}
            </span>
            <button className="btn-tertiary btn--sm"
              onClick={() => state === 'quota' ? go('profile', { scrollTo: 'subscription' }) : setState('idle')}>
              {state === 'quota' ? t('dashboard.aiQuotaUpgrade') : t('dashboard.sparkRetry')}
            </button>
          </div>
        )}
      </div>
    </WidgetShell>
  );
}

// ─── Reading Stats ─────────────────────────────────────────────────────────────
// `editions` is the reader's reader_editions map, passed in rather than read
// from context because this widget already takes its data as props and a second
// source of truth inside it would be the thing that drifts.
function ReadingStatsWidget({ library, editions, currentlyReading, go, t, lang }) {
  const now = new Date();
  const year = now.getFullYear();
  const total = library.length;
  const thisYearCount = library.filter(
    (b) => b.dateRead && parseIsoDate(b.dateRead)?.getFullYear() === year
  ).length;
  const twelveAgo = new Date(now.getFullYear(), now.getMonth() - 11, 1);
  const recent = library.filter((b) => b.dateRead && parseIsoDate(b.dateRead) >= twelveAgo);
  const pace = recent.length > 0 ? (recent.length / 12).toFixed(1) : null;
  // v0.65: count the pages the reader actually read, not the pages the
  // catalog's edition has. A reader working through Spanish translations was
  // credited with English page counts — the same mismatch the progress bar
  // had, in the one number the Dashboard presents as an achievement.
  const pages = library.reduce(
    (sum, b) => (isAudioEdition(editions?.[b.bookId]) ? sum : sum + (effectivePages(b, editions?.[b.bookId]) || 0)),
    0
  );

  // v0.65.1 — hours listened, and the reason it is a SEPARATE number.
  //
  // Until now this widget summed effectivePages over the whole library. An
  // audiobook has no page count, contributed zero, and a reader who finished
  // forty of them was shown a pages total that said they had read nothing.
  // That is the bug; the tile is the fix.
  //
  // It is not fixed by giving audiobooks a page count. There is no honest
  // pages-per-hour rate, and a fabricated one would be indistinguishable here
  // from a counted page — see docs/specs/audiobook-progress-v1-spec.md. Two units,
  // two tiles, and `pages` now explicitly SKIPS audio editions rather than
  // relying on them happening to be null.
  //
  // Finished books count their full duration; a book in progress counts how far
  // the reader has got. The first is an approximation (abandoned at 80% and
  // marked read counts 100%) and is documented as one in the spec.
  const finishedMinutes = library.reduce(
    (sum, b) => sum + (effectiveMinutes(editions?.[b.bookId]) || 0),
    0
  );
  const inProgressMinutes = (currentlyReading || []).reduce(
    (sum, b) => (isAudioEdition(editions?.[b.bookId]) ? sum + (Number(b.progressMinutes) || 0) : sum),
    0
  );
  const listened = finishedMinutes + inProgressMinutes;

  // One list, said once. "This year" only appears when it says something the
  // total does not (it repeated the total for anyone whose reads all fall in
  // the current year).
  const rows = [
    { label: t('dashboard.statsBooksRead'), value: total.toLocaleString(lang) },
    thisYearCount > 0 && thisYearCount !== total && { label: t('dashboard.statsThisYear'), value: thisYearCount.toLocaleString(lang) },
    { label: t('dashboard.statsPerMonth'), value: pace != null ? Number(pace).toLocaleString(lang, { maximumFractionDigits: 1 }) : '—' },
    { label: t('dashboard.statsPages'), value: pages > 0 ? pages.toLocaleString(lang) : '—' },
    // Rendered only when there is something to show. A reader who listens to
    // nothing should not be told they have listened to nothing.
    listened > 0 && { label: t('dashboard.statsListened'), value: formatMinutes(listened) },
  ].filter(Boolean);

  return (
    <WidgetShell label={t('dashboard.statsWidgetTitle')}>
      <div className="db-panel">
        <dl className="db-stats">
          {rows.map((r) => (
            <div key={r.label} className="db-stats__row">
              <dt className="db-stats__label">{r.label}</dt>
              <dd className="db-stats__value">{r.value}</dd>
            </div>
          ))}
        </dl>
        <button className="db-link" onClick={() => go('profile')}>
          {t('dashboard.statsWidgetSeeAll')}
        </button>
      </div>
    </WidgetShell>
  );
}

// ─── Reading Goal ─────────────────────────────────────────────────────────────
function ReadingGoalWidget({ library, genresByBookId, readingGoalCount, setReadingGoalCount, t }) {
  const [editing, setEditing] = useState(false);
  const [input, setInput] = useState('');

  const now = new Date();
  const year = now.getFullYear();
  const target = readingGoalCount;
  const done = library.filter((b) => b.dateRead && parseIsoDate(b.dateRead)?.getFullYear() === year).length;
  const daysInYear = ((year % 4 === 0 && year % 100 !== 0) || year % 400 === 0) ? 366 : 365;
  const yearFrac = (Math.floor((now - new Date(year, 0, 1)) / 86400000) + 1) / daysInYear;
  const expected = target ? Math.round(target * yearFrac) : 0;
  const delta = target ? done - expected : 0;
  const pct = target ? Math.min(100, Math.round((done / target) * 100)) : 0;
  const reached = target && done >= target;

  // v0.59: books imported from Goodreads usually carry no finish date —
  // Goodreads only records one when the reader dated the shelving themselves.
  // Undated books are correctly excluded from the year count, but a reader who
  // just imported 500 books and sees "0 of 30" has no way to tell that apart
  // from a broken import. Say so, but only when it's actually relevant.
  const undatedCount = library.filter((b) => !b.dateRead).length;
  const showUndatedNote = undatedCount > 0 && done < target;

  // v0.42-ish: yearly genre breakdown — same source of truth as Profile's
  // all-time "Top genres" (state.genresByBookId), but scoped to books read
  // this year and capped to 3, to sit compactly under the goal bar.
  const topGenres = useMemo(() => {
    const counts = {};
    for (const b of library) {
      if (!b.dateRead || parseIsoDate(b.dateRead)?.getFullYear() !== year) continue;
      for (const g of (genresByBookId?.[b.bookId] || [])) {
        counts[g.name] = (counts[g.name] || 0) + 1;
      }
    }
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(([name, count]) => ({ name, count }));
  }, [library, genresByBookId, year]);
  const genreBarColors = ['--ro-burgundy', '--ro-forest', '--ro-gold'];

  function save() {
    const n = parseInt(input, 10);
    if (n > 0 && n <= 9999) setReadingGoalCount(n);
    setEditing(false);
  }

  return (
    <WidgetShell label={t('dashboard.goalWidgetTitle')}>
      <div className="db-goal">
        {editing ? (
          <div className="db-goal__edit-form">
            <input
              className="input db-goal__input"
              type="number" min="1" max="9999"
              placeholder={t('dashboard.goalWidgetPlaceholder')}
              defaultValue={target || ''}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && save()}
              autoFocus
            />
            <button className="btn-primary btn--sm" onClick={save}>{t('dashboard.goalWidgetSave')}</button>
            <button className="btn-tertiary btn--sm" onClick={() => setEditing(false)}>{t('common.cancel')}</button>
          </div>
        ) : !target ? (
          // No goal yet: still show the year's count, so the card says
          // something true before it asks for anything.
          <>
            <div className="db-goal__count">
              <span className="db-goal__done">{done}</span>{' '}
              <span className="db-goal__target">{t('dashboard.goalWidgetSoFar', { year })}</span>
            </div>
            <p className="db-goal__intro">{t('dashboard.goalWidgetIntro')}</p>
            <button className="btn-tertiary btn--sm db-goal__set" onClick={() => { setInput(''); setEditing(true); }}>
              {t('dashboard.goalWidgetSet')}
            </button>
          </>
        ) : (
          <>
            <div className="db-goal__head">
              <div className="db-goal__count">
                <span className="db-goal__done">{done}</span> <span className="db-goal__target">/ {target}</span>
              </div>
              <button className="db-goal__edit"
                onClick={() => { setInput(String(target)); setEditing(true); }}>
                {t('dashboard.goalWidgetEdit')}
              </button>
            </div>
            <div className="db-goal__track">
              <div
                className={`db-goal__fill${reached ? ' db-goal__fill--reached' : ''}`}
                style={{ '--goal-pct': pct / 100 }}
              />
              {!reached && (
                <div className="db-goal__tick"
                  style={{ '--goal-tick': `${Math.min(100, Math.round(yearFrac * 100))}%` }}
                />
              )}
            </div>
            <div className={`db-goal__status${reached || delta > 0 ? ' db-goal__status--ahead' : delta === 0 ? ' db-goal__status--neutral' : ''}`}>
              {reached
                ? t('dashboard.goalWidgetDone')
                : delta > 0
                  ? t('dashboard.goalWidgetAhead', { n: delta })
                  : delta < 0
                    ? t('dashboard.goalWidgetBehind', { n: Math.abs(delta) })
                    : t('dashboard.goalWidgetProgress', { done, target })}
            </div>
            {showUndatedNote && (
              <div className="db-goal__undated">
                {t('dashboard.goalWidgetUndated', { count: undatedCount })}
              </div>
            )}
          </>
        )}

        {topGenres.length > 0 && (
          <div className="db-goal__genres">
            <div className="db-goal__genres-label">{t('dashboard.goalWidgetGenresTitle')}</div>
            {topGenres.map((g, i) => (
              <div key={g.name} className="db-goal__genre-row">
                <div className="db-goal__genre-head">
                  <span className="db-goal__genre-name">{g.name}</span>
                  <span className="db-goal__genre-count">{g.count}</span>
                </div>
                <div className="db-goal__genre-track">
                  <div
                    className="db-goal__genre-fill"
                    style={{
                      '--genre-pct': g.count / topGenres[0].count,
                      '--genre-color': `var(${genreBarColors[i % genreBarColors.length]})`,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </WidgetShell>
  );
}

// ─── Series in Progress ────────────────────────────────────────────────────────
function SeriesProgressWidget({ library, wishlist, readNext, go, t }) {
  // A book can sit on several shelves (read, and still on the wishlist or in
  // Read Next); count each book once. The library lookup is a Set, not a
  // library.some() scan per book per render.
  const libraryKeys = new Set(library.map(bookKey));
  const seen = new Set();
  const allBooks = [...library, ...(wishlist || []), ...(readNext || [])].filter((b) => {
    const k = bookKey(b);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const seriesMap = {};
  for (const b of allBooks) {
    if (!b.s?.name) continue;
    const n = b.s.name;
    if (!seriesMap[n]) seriesMap[n] = { name: n, total: b.s.total || null, read: 0, coverUrl: null };
    if (libraryKeys.has(bookKey(b))) {
      seriesMap[n].read++;
      if (!seriesMap[n].coverUrl && b.coverUrl) seriesMap[n].coverUrl = b.coverUrl;
    }
  }
  const inProgress = Object.values(seriesMap)
    .filter((s) => s.read > 0 && s.total && s.read < s.total)
    .sort((a, b) => b.read - a.read).slice(0, 4);

  if (!inProgress.length) return null;

  return (
    <WidgetShell label={t('dashboard.seriesWidgetTitle')}>
      <div className="db-series-list">
        {inProgress.map((s) => {
          const pct = Math.round((s.read / s.total) * 100);
          return (
            <div key={s.name} className="db-series-row"
              {...rowLinkProps(() => go('series-page', { seriesName: s.name, from: 'dashboard', fromLabel: t('dashboard.eyebrow') }))}>
              {s.coverUrl && <img src={s.coverUrl} alt={s.name} className="db-series-cover" />}
              <div className="db-series-body">
                <div className="db-series-title">{s.name}</div>
                <div className="db-series-track">
                  <div className="db-series-fill" style={{ '--series-pct': pct / 100 }} />
                </div>
                <div className="db-series-meta">
                  {t('dashboard.seriesWidgetRead', { read: s.read, total: s.total })}
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </WidgetShell>
  );
}

// ─── Reading Streak ────────────────────────────────────────────────────────────
// Consecutive months with a finished book. The counting rule (including the
// current-month grace period) lives in lib/scoring/readingStreak.js — see docs/reference/MATH.md.
function StreakWidget({ library, t, lang }) {
  const { months, includesCurrentMonth, lastFinishedOn } = monthlyReadingStreak(library);
  if (!lastFinishedOn) return null;

  const lastDate = parseIsoDate(lastFinishedOn);
  const statusKey = months === 0
    ? 'dashboard.streakWidgetNone'
    : includesCurrentMonth ? 'dashboard.streakWidgetActive' : 'dashboard.streakWidgetAtRisk';

  return (
    <WidgetShell label={t('dashboard.streakWidgetTitle')}>
      <div className="db-streak">
        <div className="db-streak__num-col">
          <div className={`db-streak__num db-streak__num--${streakTemperature(months)}`}>{months}</div>
          <div className="db-streak__unit">
            {t(months === 1 ? 'dashboard.streakUnitMonth' : 'dashboard.streakUnitMonthPlural')}
          </div>
        </div>
        <div>
          <div className="db-streak__label">{t(statusKey)}</div>
          {lastDate && (
            <div className="db-streak__sub">
              {t('dashboard.streakWidgetLastRead', {
                date: lastDate.toLocaleDateString(lang, { month: 'short', day: 'numeric' }),
              })}
            </div>
          )}
        </div>
      </div>
    </WidgetShell>
  );
}

// ─── Reading Plans ─────────────────────────────────────────────────────────────
function PlansWidget({ plans, go, t }) {
  if (!plans?.length) return null;
  return (
    <WidgetShell label={t('dashboard.readingPlans')}>
      <div className="db-plans-list">
        {plans.map((plan, i) => (
          <div key={plan._id || i}
            className={`db-plan-row${i === 0 ? ' db-plan-row--current' : ''}`}
            {...rowLinkProps(() => go('plan-view', { planId: plan._id }))}>
            <div className="db-plan-body">
              {i === 0 && <div className="db-plan-current-label">{t('dashboard.currentPlanLabel')}</div>}
              <div className="db-plan-title">{plan.title || t('dashboard.untitledPlan')}</div>
              <div className="db-plan-meta">
                {planMetaLine(plan, t)}
              </div>
            </div>
            <div className="db-plan-cta">{t('dashboard.viewPlan')}</div>
          </div>
        ))}
      </div>
    </WidgetShell>
  );
}

// ─── Book Clubs ────────────────────────────────────────────────────────────────

function ClubsWidget({ clubs, summary, go, t }) {
  if (!clubs?.length) return null;
  // summary === null while the get_dashboard_clubs_summary RPC is still loading —
  // fall back to the plain name/member-count row for that brief window rather
  // than blocking the whole widget.
  const summaryById = new Map((summary || []).map((s) => [s.id, s]));

  return (
    <WidgetShell label={t('dashboard.yourClubs')}>
      <div className="db-clubs-list">
        {clubs.map((c) => {
          const s = summaryById.get(c.id);
          const hasBook = s?.current_book_title;
          return (
            <div key={c.id} className="db-club-row"
              {...rowLinkProps(() => go('book-club-detail', { clubId: c.id }))}>

              {hasBook && (
                <CoverThumb book={{ coverUrl: s.current_book_cover, t: s.current_book_title }} width={44} />
              )}

              <div className="db-club-body">
                <div className="db-club-row__head">
                  <div className="db-club-title">{c.name}</div>
                  {s?.session_number && s.session_status && (
                    <span className={`db-club-session-badge db-club-session-badge--${s.session_status}`}>
                      {t('dashboard.clubSession', { n: s.session_number })}
                    </span>
                  )}
                </div>
                <div className="db-club-meta">
                  {hasBook
                    ? t('dashboard.clubReadingMeta', { title: s.current_book_title })
                    : (s?.member_count
                      ? t('dashboard.clubMemberCount', { count: s.member_count })
                      : (c.memberCount ? t('dashboard.clubMemberCount', { count: c.memberCount }) : ''))}
                </div>
                {s?.member_avatars?.length > 0 && (
                  <div className="db-club-avatars">
                    <div className="db-club-avatars__stack">
                      {s.member_avatars.slice(0, 3).map((m, i) => (
                        <Avatar key={i} displayName={m.display_name} avatarUrl={m.avatar_url} />
                      ))}
                    </div>
                    {s.member_count > 3 && (
                      <span className="db-club-avatars__more">
                        {t('dashboard.clubReadingAlong', { count: s.member_count - 3 })}
                      </span>
                    )}
                  </div>
                )}
              </div>

              <div className="db-club-cta">{t('dashboard.viewPlan')}</div>
            </div>
          );
        })}
      </div>
    </WidgetShell>
  );
}

// ─── More to explore ───────────────────────────────────────────────────────────
// The places a reader goes less often. Library, Wishlist, Passages and Clubs are
// already one tap away in the shelf ledger at the top, so they are not repeated
// here. A plain list of links: each one names where it goes and why.
function QuickActionsWidget({ go, t }) {
  const actions = [
    { key: 'ctaOracle', route: 'oracle' },
    { key: 'ctaPlan', route: 'plan-create' },
    // v0.62.2: the Stacks, curated Lists and the club directory were only
    // reachable from the nav before they were listed here.
    { key: 'ctaStacks', route: 'stacks' },
    { key: 'ctaList', route: 'lists' },
    { key: 'ctaClubs', route: 'club-directory' },
  ];
  return (
    <WidgetShell label={t('dashboard.widgetQuickActions')}>
      <ul className="db-links">
        {actions.map(({ key, route }) => (
          <li key={route}>
            <button type="button" className="db-links__item" onClick={() => go(route)}>
              <span className="db-links__label">{plain(t(`dashboard.${key}`))}</span>
              <span className="db-links__sub">{t(`dashboard.${key}Sub`)}</span>
            </button>
          </li>
        ))}
      </ul>
    </WidgetShell>
  );
}

// ─── Reading log (My activity, Kindred reading) ───────────────────────────────
// One chronological column read top to bottom, laid out like a reading diary
// (Letterboxd's diary, the StoryGraph journal): the date in its own column,
// written once per day, then the book, then the rating. Columns use the width;
// the order never wraps sideways.
function BookLine({ verb, b, t }) {
  return (
    <p className="reading-log__line">
      <span className="reading-log__verb">{verb}</span>{' '}
      <cite className="reading-log__title">{b.t}</cite>
      {b.a && <span className="reading-log__author"> {t('dashboard.feedBy')} {b.a}</span>}
    </p>
  );
}

function feedRowProps(ev, { onOpenBook, go, t }) {
  if (ev.type === 'plan') {
    const { plan } = ev;
    return {
      // v0.62.2: go('plan-view') needs the planId, or the URL never moves.
      onClick: () => go('plan-view', { planId: plan._id }),
      thumb: null,
      meta: null,
      body: (
        <>
          <p className="reading-log__line">
            <span className="reading-log__verb">{t('dashboard.feedPlanCreated')}</span>{' '}
            <span className="reading-log__name">{plan.title || t('dashboard.untitledPlan')}</span>
          </p>
          <p className="reading-log__sub">
            {planMetaLine(plan, t)}
          </p>
        </>
      ),
    };
  }
  if (ev.type === 'wishlisted' && ev.books.length > 1) {
    const { books } = ev;
    return {
      onClick: null,
      thumb: null,
      meta: null,
      body: (
        <>
          <p className="reading-log__line">
            <span className="reading-log__verb">{t('dashboard.feedAddedMany', { count: books.length })}</span>
          </p>
          <div className="reading-log__covers">
            {books.slice(0, 8).map((b, i) => (
              <CoverThumb key={i} book={b} width={30} height={45} onClick={(e) => { e.stopPropagation(); onOpenBook?.(b); }} />
            ))}
            {books.length > 8 && <span className="reading-log__more">+{books.length - 8}</span>}
          </div>
        </>
      ),
    };
  }
  const b = ev.type === 'wishlisted' ? ev.books[0] : ev.book;
  const verb = ev.type === 'finished' ? t('dashboard.feedFinished')
    : ev.type === 'started' ? t('dashboard.feedStarted')
      : t('dashboard.feedAddedOne');
  return {
    onClick: () => onOpenBook?.(b),
    thumb: <CoverThumb book={b} width={30} height={45} />,
    meta: ev.type === 'finished'
      ? (b.rating ? <StarRating className="reading-log__stars" value={b.rating} showEmpty /> : b.g ? <span className="reading-log__tag">{b.g}</span> : null)
      : null,
    body: <BookLine verb={verb} b={b} t={t} />,
  };
}

function FeedWidget({ state, onOpenBook, go, t, lang, title }) {
  const [visibleCount, setVisibleCount] = useState(FEED_PAGE_SIZE);
  const events = useMemo(() => buildFeed(state), [state]);
  const visible = events.slice(0, visibleCount);
  const hasMore = visibleCount < events.length;

  return (
    <WidgetShell label={title || t('dashboard.recentActivity')}>
      {events.length === 0 ? (
        <div className="feed-empty">
          <div className="feed-empty__ornament"><BookMark animate /></div>
          <p className="feed-empty__text">
            {t('dashboard.emptyFeedText')}<br />{t('dashboard.emptyFeedSub')}
          </p>
        </div>
      ) : (
        <>
          <ReadingLog>
            {visible.map((ev, i) => {
              const row = feedRowProps(ev, { onOpenBook, go, t });
              return (
                <LogRow key={ev.key} date={ev.date} prevDate={visible[i - 1]?.date}
                  thumb={row.thumb} meta={row.meta} onClick={row.onClick} t={t} lang={lang}>
                  {row.body}
                </LogRow>
              );
            })}
          </ReadingLog>
          {hasMore && (
            <button className="db-link feed-load-more"
              onClick={() => setVisibleCount((c) => c + FEED_PAGE_SIZE)}>
              {t('dashboard.showMore', { count: Math.min(FEED_PAGE_SIZE, events.length - visibleCount) })}
            </button>
          )}
        </>
      )}
    </WidgetShell>
  );
}

// ─── AI Quota Bar ─────────────────────────────────────────────────────────────
function AIQuotaBar({ go, t, lang }) {
  const { quota, loading } = useOracleQuota();
  if (loading || !quota) return null;

  const isPro = quota.subscription_status === 'active';
  const isDay = quota.period === 'day';

  // v0.58: an unlimited quota has no bar to draw. This used to fall through to
  // the clamping below, where `calls_limit ?? 5` turned null into 5 and
  // `Math.min(calls_used, limit)` turned a used-count of 32 into 5 — so an
  // unmetered account read "5 of 5 used" forever and looked walled when
  // nothing was blocking it. Branch out before the clamp, not after.
  if (quota.unlimited) {
    return (
      <div className="db-ai">
        <div className="db-ai__head">
          <h2 className="db-ai__label">{t('dashboard.aiQuotaTitle')}</h2>
          <span className="db-ai__usage">{t('dashboard.aiQuotaUnlimited')}</span>
        </div>
      </div>
    );
  }

  const isEmpty = quota.calls_remaining === 0;
  // v0.43.1: clamp to the CURRENT tier's limit. After a Pro→Free downgrade
  // calls_used can legitimately exceed the free limit (e.g. 14 used, limit 5)
  // — showing "14 of 5" reads as a bug, so the display caps at the limit.
  const limit = quota.calls_limit ?? 5;
  const usedDisplay = Math.min(quota.calls_used ?? 0, limit);
  // A limit of 0 (an account with no allowance) is a full bar, not NaN.
  const pct = limit > 0 ? Math.min(100, Math.round(((quota.calls_used ?? 0) / limit) * 100)) : 100;
  const resetDate = quota.reset_at
    ? quota.reset_at.toLocaleDateString(lang, { month: 'long', day: 'numeric' })
    : null;

  return (
    <div className="db-ai">
      <div className="db-ai__head">
        <h2 className="db-ai__label">{t('dashboard.aiQuotaTitle')}</h2>
        <span className="db-ai__usage">
          {t(isDay ? 'dashboard.aiQuotaPro' : 'dashboard.aiQuotaFree', {
            used: usedDisplay,
            limit,
            // The message is chosen by the period, so the word must be too: an
            // active subscriber on a monthly period read "daily calls".
            type: isDay ? t('dashboard.aiQuotaTypeDaily') : t('dashboard.aiQuotaTypeMonthly'),
          })}
        </span>
      </div>
      <div className="db-ai__track">
        <div
          className={`db-ai__fill${isEmpty ? ' db-ai__fill--empty' : ''}`}
          style={{ '--ai-pct': Math.max(pct, 1) / 100 }}
        />
      </div>
      <div className="db-ai__note">
        <span>{quota.welcome ? t('dashboard.aiQuotaWelcome', { limit }) : t('dashboard.aiQuotaIncludes')}</span>
        {resetDate && <span>{t('dashboard.aiQuotaResetsOn', { date: resetDate })}</span>}
        {!isPro && (
          <button className="db-link" onClick={() => go('profile', { scrollTo: 'subscription' })}>
            {t('dashboard.aiQuotaUpgrade')}
          </button>
        )}
      </div>
    </div>
  );
}

// ─── Friends Feed ──────────────────────────────────────────────────────────────
function FriendAvatar({ friend, size = 30 }) {
  // v0.52: no-referrer + error fallback, same fixes as the shared Avatar
  // (this one keeps its own db-ff-avatar styling so it stays local).
  const [imgFailed, setImgFailed] = useState(false);
  const label = friend?.display_name || friend?.username || '?';
  const vars = { '--ff-sz': `${size}px`, fontSize: size * 0.42 };
  if (friend?.avatar_url && !imgFailed) {
    return <img src={friend.avatar_url} alt={label} referrerPolicy="no-referrer" onError={() => setImgFailed(true)} className="db-ff-avatar" style={vars} />;
  }
  return (
    <div className="db-ff-avatar db-ff-avatar--fallback" style={vars}>
      {label[0].toUpperCase()}
    </div>
  );
}

function FriendsFeedWidget({ userId, hasFriends, go, t, lang, scope = 'both' }) {
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    if (!userId || !hasFriends) return;
    setLoading(true);
    // scope comes from the reader's preference: 'follows' | 'mutuals' | 'both'.
    // Muted follows are dropped inside the query for every scope — that is what
    // separates a mute from an unfollow.
    setFailed(false);
    try { const evs = await getFollowingFeedEvents(userId, { scope }); setEvents(evs); setUpdatedAt(new Date()); }
    catch (e) {
      // A network failure used to become an unhandled rejection and the
      // widget simply stayed as it was. Say so, and keep Refresh working.
      console.error('Kindred reading: getFollowingFeedEvents failed', e);
      setFailed(true);
    }
    finally { setLoading(false); }
  }, [userId, hasFriends, scope]);

  useEffect(() => { load(); }, [load]);

  const relTime = updatedAt
    ? updatedAt.toLocaleTimeString(lang, { hour: 'numeric', minute: '2-digit' })
    : null;

  if (!hasFriends) {
    return (
      <WidgetShell label={t('dashboard.widgetFriendsFeed')}>
        <div className="db-ff-empty">
          <p className="db-ff-empty-text">{t('dashboard.friendsFeedNoFriends')}</p>
          <button className="btn-tertiary btn--sm" onClick={() => go('kindred')}>
            {t('profile.viewKindred')}
          </button>
        </div>
      </WidgetShell>
    );
  }

  return (
    <WidgetShell label={t('dashboard.widgetFriendsFeed')} actions={(
      <>
        {relTime && !loading && (
          <span className="db-ff-time">
            {t('dashboard.friendsFeedUpdated', { time: relTime })}
          </span>
        )}
        <button className="db-ff-refresh" onClick={load} disabled={loading}>
          {loading ? t('common.loading') : t('dashboard.friendsFeedRefresh')}
        </button>
      </>
    )}>

      {loading && events.length === 0 ? (
        <RowListSkeleton count={3} />
      ) : failed && events.length === 0 ? (
        <p className="db-ff-empty-text">{t('dashboard.friendsFeedError')}</p>
      ) : events.length === 0 ? (
        <p className="db-ff-empty-text">{t('dashboard.friendsFeedEmpty')}</p>
      ) : (
        <ReadingLog>
          {events.map((ev, i) => {
            // getFollowingFeedEvents names the person `reader`; this widget read
            // `friend`, so every row showed "?" with an empty avatar.
            const person = ev.reader || ev.friend;
            const friendLabel = person?.display_name || (person?.username ? `@${person.username}` : '?');
            const verb = ev.type === 'finished' ? t('dashboard.friendsFeedFinished') : t('dashboard.friendsFeedStarted');
            const openFriend = (e) => { e.stopPropagation(); if (person?.username) go('friend-profile', { username: person.username }); };
            const openBook = () => ev.book?.t && openBookTab(ev.book, 'dashboard');
            return (
              <LogRow key={ev.key} date={ev.date} prevDate={events[i - 1]?.date} t={t} lang={lang}
                onClick={openBook}
                thumb={ev.book ? <CoverThumb book={ev.book} width={30} height={45} /> : null}
                meta={ev.type === 'finished' && ev.book?.rating
                  ? <StarRating className="reading-log__stars" value={ev.book.rating} showEmpty /> : null}>
                <p className="reading-log__line">
                  <button type="button" className="reading-log__person" onClick={openFriend}>
                    <FriendAvatar friend={person} size={22} />
                    <span className="reading-log__name">{friendLabel}</span>
                  </button>{' '}
                  <span className="reading-log__verb">{verb}</span>{' '}
                  <cite className="reading-log__title">{ev.book?.t}</cite>
                </p>
              </LogRow>
            );
          })}
        </ReadingLog>
      )}
    </WidgetShell>
  );
}

// ─── Widget Settings ──────────────────────────────────────────────────────────
const WIDGET_LABELS = {
  'oracle-spark': 'widgetSpark',
  'quick-actions': 'widgetQuickActions',
  'reading-stats': 'widgetStats',
  'reading-goal': 'widgetGoal',
  'series-progress': 'widgetSeries',
  'streak': 'widgetStreak',
  'plans': 'widgetPlans',
  'clubs': 'widgetClubs',
  'friends-feed': 'widgetFriendsFeed',
  'feed': 'widgetMyFeed',
};

function WidgetSettings({ layout, onClose, onChange, t }) {
  const [local, setLocal] = useState(layout);
  const panelRef = useRef(null);

  // A modal dialog: focus moves in when it opens, Escape closes it, Tab stays
  // inside it, and focus returns to the Customize button when it closes.
  useEffect(() => {
    const opener = document.activeElement;
    const panel = panelRef.current;
    panel?.focus();
    function onKey(e) {
      if (e.key === 'Escape') { e.preventDefault(); onClose(); return; }
      if (e.key !== 'Tab' || !panel) return;
      const items = panel.querySelectorAll('button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])');
      if (!items.length) return;
      const first = items[0]; const last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === panel)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (opener && typeof opener.focus === 'function') opener.focus();
    };
  }, [onClose]);

  function toggle(id) {
    setLocal((l) => l.map((w) => w.id === id ? { ...w, visible: !w.visible } : w));
  }
  function move(id, dir) {
    setLocal((l) => {
      const idx = l.findIndex((w) => w.id === id);
      if (idx < 0) return l;
      const next = [...l]; const swap = idx + dir;
      if (swap < 0 || swap >= next.length) return l;
      [next[idx], next[swap]] = [next[swap], next[idx]];
      return next;
    });
  }
  function save() { onChange(local); onClose(); }

  return (
    <div className="db-settings-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="db-settings" ref={panelRef} role="dialog" aria-modal="true"
        aria-labelledby="db-settings-title" tabIndex={-1}>
        <div className="db-settings__head">
          <div>
            <h2 className="db-settings__title" id="db-settings-title">{t('dashboard.widgetSettingsTitle')}</h2>
            <div className="db-settings__sub">{t('dashboard.widgetSettingsSub')}</div>
          </div>
          <button className="btn-icon" onClick={onClose} aria-label={t('common.close')}>✕</button>
        </div>

        <div className="db-settings__list">
          {local.map((w, i) => (
            <div key={w.id} className={`db-settings__row${w.visible ? '' : ' db-settings__row--hidden'}`}>
              <button
                className={`db-settings__toggle${w.visible ? ' db-settings__toggle--on' : ''}`}
                onClick={() => toggle(w.id)}
                aria-pressed={w.visible}
                title={w.visible ? t('dashboard.widgetHide') : t('dashboard.widgetShow')}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
                  {w.visible && <path d="M20 6 9 17l-5-5" />}
                </svg>
              </button>
              <span className="db-settings__name">
                {t(`dashboard.${WIDGET_LABELS[w.id] || w.id}`)}
              </span>
              <div className="db-settings__moves">
                <button className="db-settings__move" onClick={() => move(w.id, -1)} disabled={i === 0} title={t('dashboard.widgetMoveUp')} aria-label={t('dashboard.widgetMoveUp')}>↑</button>
                <button className="db-settings__move" onClick={() => move(w.id, 1)} disabled={i === local.length - 1} title={t('dashboard.widgetMoveDown')} aria-label={t('dashboard.widgetMoveDown')}>↓</button>
              </div>
            </div>
          ))}
        </div>

        <button className="btn-primary btn--block" onClick={save}>
          {t('dashboard.widgetDone')}
        </button>
      </div>
    </div>
  );
}

// ─── Main Dashboard ───────────────────────────────────────────────────────────
// ── Level growth nudge (v0.50) ────────────────────────────────────────────────
// Compares the earned complexity signal (avg complexity of 4-5★ rated books,
// min 5 samples) against the stated reading level. One step up at a time,
// always opt-in, dismissible per suggested level so it never nags.
function LevelNudge({ state, t }) {
  const { setProfile } = useData();
  const suggested = useMemo(() => {
    const tp = buildTasteProfile(state.library, state.genresByBookId, state.profile);
    return suggestLevelFromTaste(tp);
  }, [state.library, state.genresByBookId, state.profile]);

  if (!suggested) return null;
  if ((state.profile.levelNudgeDismissed || 0) >= suggested) return null;

  const currentName = t(`onboarding.levels.${state.profile.readingLevel}.title`);
  const nextName = t(`onboarding.levels.${suggested}.title`);

  return (
    <div className="db-level-nudge">
      <div className="db-level-nudge__body">
        <div className="db-level-nudge__title">{t('dashboard.levelNudgeTitle')}</div>
        <p className="db-level-nudge__text">
          {t('dashboard.levelNudgeBody', { current: currentName, next: nextName })}
        </p>
      </div>
      <div className="db-level-nudge__actions">
        <button
          className="btn-primary btn--sm"
          onClick={() => setProfile({ readingLevel: suggested, levelNudgeDismissed: suggested })}
        >
          {t('dashboard.levelNudgeAccept', { next: nextName })}
        </button>
        <button
          className="btn-tertiary btn--sm"
          onClick={() => setProfile({ levelNudgeDismissed: suggested })}
        >
          {t('dashboard.levelNudgeDismiss')}
        </button>
      </div>
    </div>
  );
}

export default function Dashboard({ onOpenBook }) {
  const { state, setDashboardLayout, setReadingGoalCount, dismissCoachmark } = useData();
  const { go } = useRouter();
  const { user } = useAuth();
  const { t, lang } = useI18n();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [friendCount, setFriendCount] = useState(0);
  const [clubsSummary, setClubsSummary] = useState(null); // null = not loaded yet

  // v0.43.1: static supabase import — the dynamic import('../lib/api/supabase')
  // pattern resolved to a namespace without `supabase` in the prod bundle
  // (chunk/SW interop), silently breaking the friend count and clubs summary.
  useEffect(() => {
    if (!user) return;
    // v0.66: "Do I follow anyone" decides whether the feed widget has anything
    // to say, and that is one direction of user_follows.
    supabase.from('user_follows').select('followee_id', { count: 'exact', head: true })
      .eq('follower_id', user.id).then(({ count, error }) => {
        if (error) { console.error('Dashboard: follow count failed', error); return; }
        setFriendCount(count || 0);
      });
  }, [user]);

  useEffect(() => {
    if (!user || !(state.clubs || []).length) { setClubsSummary([]); return; }
    supabase.rpc('get_dashboard_clubs_summary').then(({ data, error }) => {
      if (error) { console.error('get_dashboard_clubs_summary failed', error); setClubsSummary([]); return; }
      setClubsSummary(data || []);
    });
  }, [user, state.clubs]);

  const layout = useMemo(() => resolveLayout(state.dashboardLayout), [state.dashboardLayout]);
  // v0.63.3: memoised here rather than inside the Spark widget so it is not
  // rebuilt on every dashboard render for a feature that fires on a click.
  const tasteProfile = useMemo(
    () => buildTasteProfile(state.library, state.genresByBookId, state.profile),
    [state.library, state.genresByBookId, state.profile]
  );
  // The book whose progress was logged most recently is the one in hand; it
  // takes the desk and the rest go under Also reading (readingOrder.js).
  const reading = useMemo(() => orderByReadingActivity(state.currentlyReading), [state.currentlyReading]);
  const firstName = (state.profile?.displayName || state.profile?.display_name || '').split(' ')[0];
  // The level's name, not its number: "4 reader" said nothing.
  const level = state.profile?.readingLevel;
  const levelTitle = level ? t(`onboarding.levels.${level}.title`) : null;

  function renderWidget(id) {
    switch (id) {
      case 'currently-reading': return <CurrentlyReadingWidget key={id} book={reading[0]} editions={state.editionsByBookId} onOpenBook={onOpenBook} go={go} t={t} />;
      case 'oracle-spark': return <OracleSparkWidget key={id} wishlist={state.wishlist} go={go} t={t} profile={state.profile} tasteProfile={tasteProfile} />;
      case 'quick-actions': return <QuickActionsWidget key={id} go={go} t={t} />;
      case 'reading-stats': return <ReadingStatsWidget key={id} library={state.library || []} editions={state.editionsByBookId} currentlyReading={state.currentlyReading || []} go={go} t={t} lang={lang} />;
      case 'reading-goal': return <ReadingGoalWidget key={id} library={state.library || []} genresByBookId={state.genresByBookId || {}} readingGoalCount={state.readingGoalCount} setReadingGoalCount={setReadingGoalCount} t={t} />;
      case 'series-progress': return <SeriesProgressWidget key={id} library={state.library || []} wishlist={state.wishlist} readNext={state.readNext} go={go} t={t} />;
      case 'streak': return <StreakWidget key={id} library={state.library || []} t={t} lang={lang} />;
      case 'plans': return <PlansWidget key={id} plans={state.plans || []} go={go} t={t} />;
      case 'clubs': return <ClubsWidget key={id} clubs={state.clubs || []} summary={clubsSummary} go={go} t={t} />;
      case 'friends-feed': return <FriendsFeedWidget key={id} userId={user?.id} hasFriends={friendCount > 0} go={go} t={t} lang={lang} scope={state.profile?.feedScope || 'both'} />;
      case 'feed': return <FeedWidget key={id} state={state} onOpenBook={onOpenBook} go={go} t={t} lang={lang} title={t('dashboard.widgetMyFeed')} />;
      default: return null;
    }
  }

  // ── The shelf ledger: the reader's four shelves as figures, each a door. ──
  // Replaces the five stat tiles and the Wishlist / Library quick actions,
  // which said the same thing twice.
  const ledger = [
    // Shown whenever something is open, so the count is there even for readers
    // who switched the Currently Reading widget off.
    reading.length > 0 && { value: reading.length, label: t('dashboard.glanceReading'), route: 'currently-reading' },
    { value: state.library?.length || 0, label: t('dashboard.glanceRead'), route: 'library' },
    { value: (state.wishlist || []).length, label: t('dashboard.glanceWishlist'), route: 'wishlist' },
    { value: (state.plans || []).length, label: t('dashboard.readingPlans'), route: 'plan-list' },
    { value: (state.clubs || []).length, label: t('dashboard.glanceClubs'), route: 'book-clubs' },  ].filter(Boolean);

  // The pinned widget leads, so by default the first row is still the reading
  // desk: the book in hand beside the Oracle's Spark.
  const groups = groupLayout([{ id: PINNED_WIDGET, visible: true }, ...layout.filter((w) => w.visible)]);

  return (
    <div className="db-page">
      {/* ── Greeting and shelf ledger ── */}
      <header className="db-hero">
        <div className="db-hero__text">
          <h1 className="db-hero__title">
            {firstName ? `${t('dashboard.greeting')}${firstName}` : t('dashboard.greetingBack')}
          </h1>
          {levelTitle && <p className="db-hero__level">{t('dashboard.levelLine', { level: levelTitle })}</p>}
        </div>

        <nav className="db-ledger" aria-label={t('dashboard.ledgerLabel')} style={{ '--ledger-n': ledger.length }}>
          {ledger.map((item) => (
            <button key={item.route} type="button" className="db-ledger__item" onClick={() => go(item.route)}>
              <span className="db-ledger__value">{item.value.toLocaleString(lang)}</span>
              <span className="db-ledger__label">{item.label}</span>
            </button>
          ))}
        </nav>

        <div className="db-hero__tools">
          <button
            className="db-hero__settings"
            onClick={() => { dismissCoachmark('dashboard-customize'); setSettingsOpen(true); }}
            title={t('dashboard.widgetSettingsTitle')}
            aria-label={t('dashboard.widgetSettingsTitle')}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden>
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </button>
          {/* v0.46: one-time hint — dashboard customization is easy to miss */}
          <CoachMark
            id="dashboard-customize"
            placement="bottom"
            className="coachmark--dash"
            title={t('coachmark.dashboardTitle')}
            body={t('coachmark.dashboardBody')}
          />
        </div>
      </header>

      {/* v0.71: one door to every way of adding books — open while the
          shelves are nearly empty, a single button after that. */}
      <AddBooksChooser />

      {/* v0.50: level growth nudge — the Oracle notices when your rated
          reading has outgrown your stated level, and asks before changing it. */}
      <LevelNudge state={state} t={t} />

      {/* Widgets, in the reader's order. Consecutive compact widgets share a row;
          by default the first row is the reading desk: the book in hand beside
          the Oracle's Spark. */}
      <div className="db-widgets">
        {groups.map((g) => {
          const block = g.row
            ? <div key={g.ids.join('+')} className="db-row">{g.ids.map(renderWidget)}</div>
            : renderWidget(g.ids[0]);
          if (!g.ids.includes('currently-reading') || reading.length < 2) return block;
          return [
            block,
            <AlsoReadingWidget key="also-reading" books={reading.slice(1)} editions={state.editionsByBookId} onOpenBook={onOpenBook} t={t} />,
          ];
        })}
      </div>

      {/* Oracle allowance, last: account information, not reading. */}
      <AIQuotaBar go={go} t={t} lang={lang} />

      {/* Widget settings */}
      {settingsOpen && (
        <WidgetSettings
          layout={layout}
          onClose={() => setSettingsOpen(false)}
          onChange={setDashboardLayout}
          t={t}
        />
      )}
    </div>
  );
}
