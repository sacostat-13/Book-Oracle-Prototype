import { useState, useMemo } from 'react';
import { useData } from '../contexts/DataContext';
import { useRouter } from '../contexts/RouterContext';
import { bookKey, findBookByTitle } from '../lib/book/bookHelpers';
import { fetchSeriesBooks } from '../lib/sources/enrichmentService';
import { callClaude, QuotaExceededError, parseJSONResponse } from '../lib/oracle/claudeApi';
import { useT, useTNode, useI18n, langDirective } from '../contexts/I18nContext';
import Breadcrumb from '../components/Breadcrumb';
import BookLoader from '../components/BookLoader';
import { useOracleQuota } from '../contexts/OracleQuotaContext';
import { goalDirective } from '../lib/oracle/tastePrompt';
import GenreSelect from '../components/GenreSelect';
import ProGate from '../components/ProGate';
import { useProLimits } from '../hooks/useProLimits';
import { levelPlanSteps } from '../lib/scoring/levelPlan';

// v0.78: level names and blurbs come from onboarding.levels.* (one source,
// both languages); this file used to keep its own English copy.

export default function PlanCreate() {
  const { state, setCurrentPlan, showToast, vault, loadVault } = useData();
  const { go, route } = useRouter();
  const t = useT();
  const tNode = useTNode();
  const { lang } = useI18n();
  const { handleQuotaError, onCallSucceeded, confirmOracleCall } = useOracleQuota();
  const { canCreate } = useProLimits();
  const [type, setType] = useState(null);
  const [target, setTarget] = useState(route.params?.seriesName || null);

  // GenreSelect keys on normalized_name; a Passage's `target` is the genre NAME,
  // because that is what the prompt interpolates and what the catalogue filter
  // compares against. Bridge here rather than changing either — the stored
  // plans already hold names.
  const planGenreOptions = useMemo(
    () => (state.genres || []).map((g) => ({
      norm: g.normalizedName,
      name: g.name,
      familySlug: g.familySlug,
      familyName: g.familyName,
      familySort: g.familySort,
    })),
    [state.genres]
  );
  const genreNameByNorm = useMemo(
    () => new Map(planGenreOptions.map((o) => [o.norm, o.name])),
    [planGenreOptions]
  );
  const targetNorm = useMemo(
    () => planGenreOptions.find((o) => o.name === target)?.norm || 'all',
    [planGenreOptions, target]
  );
  const [timeline, setTimeline] = useState(6);
  const [seriesSearch, setSeriesSearch] = useState('');
  const [seriesSearchResult, setSeriesSearchResult] = useState(null);
  const [seriesSearchLoading, setSeriesSearchLoading] = useState(false);
  const [generating, setGenerating] = useState(false);

  // Build series lists from the user's own collection only.
  // in-progress: at least one read, series not complete
  // wishlisted: none read yet, has books in wishlist/readNext
  const { inProgressSeries, wishlistedSeries } = useMemo(() => {
    const seriesMap = {};
    for (const b of [...state.wishlist, ...state.readNext, ...state.library]) {
      if (!b.s?.name) continue;
      const n = b.s.name;
      if (!seriesMap[n]) seriesMap[n] = { name: n, total: b.s.total || null, readCount: 0, totalKnown: 0, latestReadAt: null };
      seriesMap[n].totalKnown++;
      const isRead = state.library.some((l) => bookKey(l) === bookKey(b));
      if (isRead) {
        seriesMap[n].readCount++;
        const readAt = b.dateRead || b.read_at;
        if (readAt && (!seriesMap[n].latestReadAt || readAt > seriesMap[n].latestReadAt))
          seriesMap[n].latestReadAt = readAt;
      }
    }
    const all = Object.values(seriesMap);
    const inProgress = all
      .filter((s) => s.readCount > 0 && (s.total == null || s.readCount < s.total))
      .sort((a, b) => (b.latestReadAt || '') > (a.latestReadAt || '') ? 1 : -1);
    const wishlisted = all
      .filter((s) => s.readCount === 0)
      .sort((a, b) => a.name.localeCompare(b.name));
    return { inProgressSeries: inProgress, wishlistedSeries: wishlisted };
  }, [state.wishlist, state.readNext, state.library]);
  const knownSeries = [...inProgressSeries, ...wishlistedSeries];

  // If we arrived with seriesName param, auto-select type=series
  useState(() => {
    if (route.params?.seriesName && !type) setType('series');
  }, []);

  async function doSeriesSearch() {
    const q = seriesSearch.trim();
    if (!q) return;
    setSeriesSearchLoading(true);
    setSeriesSearchResult(null);
    const books = await fetchSeriesBooks(q);
    setSeriesSearchLoading(false);
    if (books.length === 0) {
      setSeriesSearchResult({ found: false, q });
    } else {
      const actualName = books[0].s.name;
      setTarget(actualName);
      setSeriesSearchResult({ found: true, name: actualName, books });
    }
  }

  async function buildSeriesPlan(seriesName) {
    const sources = [...(vault || []), ...state.wishlist, ...state.library, ...state.readNext];
    const seen = new Set();
    let entries = [];
    for (const b of sources) {
      if (!b.s || b.s.name !== seriesName) continue;
      const k = bookKey(b);
      if (seen.has(k)) continue;
      seen.add(k);
      entries.push(b);
    }
    const olBooks = await fetchSeriesBooks(seriesName);
    for (const ob of olBooks) {
      if (!entries.some((e) => bookKey(e) === bookKey(ob))) entries.push(ob);
    }
    entries.sort((a, b) => (a.s?.n || 999) - (b.s?.n || 999));
    const unread = entries.filter((b) => !state.library.some((l) => bookKey(l) === bookKey(b)));
    const readCount = entries.length - unread.length;
    const totalPages = unread.reduce((s, b) => s + (b.pp || 0), 0);
    const pagesNote = totalPages > 0 ? ` ${t('plans.gen.pagesAhead', { pages: totalPages.toLocaleString(lang) })}` : '';
    const books = unread.map((b, i) => ({
      month: i + 1,
      title: b.t,
      author: b.a,
      pp: b.pp || null,
      reason: b.s?.n ? t('plans.gen.seriesBookN', { n: b.s.n, series: seriesName }) : t('plans.gen.seriesContinues', { series: seriesName }),
    }));
    return {
      title: t('plans.gen.seriesTitle', { series: seriesName }),
      intro: readCount > 0
        ? `${t('plans.gen.seriesIntroStarted', { read: readCount, left: books.length })}${pagesNote}`
        : `${t('plans.gen.seriesIntroNew', { series: seriesName })}${pagesNote}`,
      books,
      timeline: books.length,
      seriesName,
      type: 'series',
    };
  }

  function buildFallbackPlan(poolBooks) {
    // poolBooks is the candidate pool — prefer Vault (curated), fall back to
    // bundled ALL_BOOKS for guest sessions or if Vault hasn't loaded.
    const candidates = poolBooks && poolBooks.length > 0 ? poolBooks : (vault || []);

    if (type === 'level') {
      const start = state.profile.readingLevel || 1;
      const end = target;
      // Month-by-month climb in complexity: lib/scoring/levelPlan.js (MATH §9).
      const steps = levelPlanSteps({ candidates, start, end, timeline, alreadyRead: state.library })
        .map((s) => ({ ...s, reason: t('plans.gen.levelReason', { level: end }) }));
      return {
        title: t('plans.gen.levelTitle', { start, end }),
        intro: t('plans.gen.levelIntro', { months: timeline }),
        books: steps.map((s) => ({ month: s.month, title: s.t, author: s.a, reason: s.reason })),
        timeline,
        type: 'level',
      };
    }
    const pool = candidates.filter((b) => b.g === target).sort((a, b) => (a.c || 3) - (b.c || 3));
    const steps = pool.slice(0, timeline).map((b, i) => ({
      month: i + 1,
      title: b.t,
      author: b.a,
      reason: i === 0 ? t('plans.gen.genreFirst') :
        i === pool.length - 1 ? t('plans.gen.genreLast') :
          t('plans.gen.genreMiddle'),
    }));
    return {
      title: t('plans.gen.genreTitle', { genre: target }),
      intro: t('plans.gen.genreIntro', { months: timeline }),
      books: steps,
      timeline,
      type: 'experience',
    };
  }

  async function generate() {
    // v0.72: checked before the Oracle is paid, not after — the insert trigger
    // would refuse the plan, and the reader would have spent a call on it.
    if (!canCreate('plans')) return;
    // v0.58: series plans are assembled from catalog data, not from Anthropic
    // (see buildSeriesPlan) — only the themed path spends a call.
    if (type !== 'series' && !(await confirmOracleCall('plan'))) return;
    setGenerating(true);

    try {
      if (type === 'series') {
        const plan = await buildSeriesPlan(target);
        // v0.62.2: was `await setCurrentPlan(plan); go('plan-view');` —
        // discarding the return value and then navigating without a planId, so
        // /plans/:planId got no param and the URL stayed on /plans/new. The
        // themed path below already did this correctly; the series path added
        // in v0.58 didn't follow it.
        const saved = await setCurrentPlan(plan);
        go('plan-view', { planId: saved?._id, plan: saved });
        return;
      }

      // Prefer the Vault (curated catalog from DB) over the bundled ALL_BOOKS
      // for the AI prompt context. This keeps the curated set as the source
      // of truth even as the bundled file ages.
      const catalogSource = vault && vault.length > 0 ? vault : ((await loadVault()) || []);

      const libraryContext = state.library.slice(-30).map((b) => `- ${b.t} by ${b.a}`).join('\n') || '(none)';
      // v0.50: mood + goal color the plan without changing its skeleton.
      const moodLine = (state.profile.currentMood || []).length > 0
        ? `Reader's stated current mood: ${state.profile.currentMood.join(', ')}. Let it color the picks where it doesn't fight the plan's goal.\n`
        : '';
      const personalContext = `${goalDirective(state.profile.goal) ? goalDirective(state.profile.goal) + '\n' : ''}${moodLine}`;
      let prompt;
      if (type === 'level') {
        prompt = `A reader at level ${state.profile.readingLevel || 1}/5 wants to reach level ${target}/5 over ${timeline} months.

Reading levels are based on prose complexity:
1 = casual/page-turners
2 = mid-difficulty
3 = literary
4 = challenging (Faulkner, Han Kang)
5 = experimental (Donoso, Lispector)

${moodLine}Books they've read recently:
${libraryContext}

Available books from the curated catalog (title | author | genre | prose complexity 1-5):
${catalogSource.map((b) => `${b.t} | ${b.a} | ${b.g} | c=${b.c}`).join('\n')}

Build a ${timeline}-month plan that gradually escalates from level ${state.profile.readingLevel || 1} to level ${target}. One book per month. Each step should be a meaningful but achievable jump.

Return ONLY valid JSON in this exact format:
{
  "title": "short evocative title for this plan",
  "intro": "one sentence explaining the journey",
  "books": [
    {"month": 1, "title": "exact title from list", "reason": "why this book at this stage"}
  ]
}`;
      } else {
        // Filter catalog by Oracle genre (genresByBookId) first, fall back to b.g for untagged books.
        const { genresByBookId } = state;
        const matchingBooks = catalogSource.filter((b) => {
          const genres = genresByBookId[b.bookId] || [];
          if (genres.length > 0) return genres.some((g) => g.name === target);
          return b.g === target; // legacy fallback
        });

        const matchingList = matchingBooks
          .map((b) => `${b.t} | ${b.a} | c=${b.c || '?'} | p=${b.p || '?'} | ${b.d || ''}`)
          .join('\n');

        const relatedList = catalogSource
          .filter((b) => {
            const genres = genresByBookId[b.bookId] || [];
            return genres.length > 0
              ? genres.every((g) => g.name !== target)
              : b.g !== target;
          })
          .slice(0, 30)
          .map((b) => `${b.t} | ${b.a} | ${b.g || 'unknown'}`)
          .join('\n');

        const catalogNote = matchingBooks.length > 0
          ? `Available books from the curated catalog matching this genre (title | author | prose complexity 1-5 | genre depth 1-5 | description):\n${matchingList}\n\nAlso available from related genres:\n${relatedList}`
          : `The curated catalog does not contain books tagged as "${target}". You MUST recommend books from outside the catalog that genuinely belong to this genre. Do NOT fall back to gothic, horror, or unrelated genres just because they appear in the catalog below.\n\nCatalog shown for context only (do not use these for the plan):\n${relatedList}`;

        prompt = `A reader at level ${state.profile.readingLevel || 1}/5 wants to get deeply experienced in the genre: "${target}". Timeline: ${timeline} months.

${personalContext}Books they've read recently:
${libraryContext}

${catalogNote}

Build a ${timeline}-month tour of this genre. Start with the most accessible foundational works and progress to deeper, more challenging, or more representative texts. One book per month. Every recommended book MUST belong to the "${target}" genre.

Return ONLY valid JSON in this exact format:
{
  "title": "short evocative title for this plan",
  "intro": "one sentence explaining the journey",
  "books": [
    {"month": 1, "title": "exact title", "author": "author name", "reason": "why this book at this stage"}
  ]
}`;
      }

      let response = null;
      try {
        response = await callClaude(
          prompt,
          `You are a literary curator building personalized reading plans. Always return valid JSON. ${langDirective(lang)} Any natural-language field in the JSON (title, intro, reason) MUST be in that language; book titles and author names stay in their original language.`,
          { source: 'plan' } // v0.58: history label (schema_v44)
        );
        onCallSucceeded?.();
      } catch (err) {
        if (err instanceof QuotaExceededError) {
          handleQuotaError(err);
          showToast(t('oracle.quotaWallTitle'), true);
          return;
        }
        throw err;
      }
      let plan = response ? parseJSONResponse(response) : null;
      if (!plan?.books?.length) {
        showToast(t('planCreate.fallbackToast'), true);
        plan = buildFallbackPlan(catalogSource);
      }
      plan.books = plan.books.slice(0, timeline);
      plan.timeline = timeline;
      plan.type = type;
      const saved = await setCurrentPlan(plan);
      go('plan-view', { planId: saved?._id, plan: saved });
    } finally {
      setGenerating(false);
    }
  }

  const crumb = (
    <Breadcrumb
      label={t('common.breadcrumb')}
      items={[
        { key: 'home', node: <button type="button" onClick={() => go('dashboard')}>{t('nav.dashboard')}</button> },
        { key: 'here', node: t('plans.createPlanBreadcrumb') },
      ]}
    />
  );

  if (generating) {
    return (
      <div className="container plan-create">
        {crumb}
        <BookLoader text={t('plans.create.composing')} spread />
      </div>
    );
  }

  const canGenerate = type && target && (type === 'series' || timeline);
  const userLevel = state.profile.readingLevel || 1;
  const Choice = ({ selected, onClick, title, sub }) => (
    <button type="button" className={`choice ${selected ? 'selected' : ''}`} aria-pressed={selected} onClick={onClick}>
      <span className="choice-title">{title}</span>
      {sub && <span className="choice-sub">{sub}</span>}
    </button>
  );

  // v0.78 (design.md, Phase 5): one column, a heading per step, no card per
  // field and no numbered eyebrows. Each step appears once the one before it
  // is answered.
  return (
    <div className="container plan-create">
      {crumb}
      <div className="page-head">
        <h1 className="page-head__title">{tNode('plans.createPageTitle')}</h1>
        <p className="page-head__lead">{t('plans.createSubtitle')}</p>
      </div>

      {!canCreate('plans') && <ProGate feature="plans" />}

      <section className="plan-step">
        <h2 className="plan-step__title">{t('plans.create.goalTitle')}</h2>
        <div className="choice-grid">
          {['level', 'experience', 'series'].map((v) => (
            <Choice
              key={v}
              selected={type === v}
              onClick={() => { setType(v); setTarget(null); }}
              title={t(`plans.create.goal_${v}`)}
              sub={t(`plans.create.goal_${v}_sub`)}
            />
          ))}
        </div>
      </section>

      {type === 'level' && (
        <section className="plan-step">
          <h2 className="plan-step__title">{t('plans.create.levelTitle')}</h2>
          <div className="choice-grid">
            {[3, 4, 5].filter((l) => l > userLevel).map((l) => (
              <Choice
                key={l}
                selected={target === l}
                onClick={() => setTarget(l)}
                title={t('plans.create.levelChoice', { n: l, name: t(`onboarding.levels.${l}.title`) })}
                sub={t(`onboarding.levels.${l}.sub`)}
              />
            ))}
          </div>
        </section>
      )}

      {type === 'experience' && (
        <section className="plan-step">
          <h2 className="plan-step__title">{t('plans.create.genreTitle')}</h2>
          {/* v0.67: GenreSelect, not a native <select> of the whole taxonomy.
              Families are headings only: a Passage tours ONE genre. */}
          <GenreSelect
            value={targetNorm}
            onChange={(norm) => setTarget(norm === 'all' ? null : (genreNameByNorm.get(norm) || null))}
            options={planGenreOptions}
            allLabel={t('plans.create.chooseGenre')}
            placeholder={t('oracle.categoriesSearchGenres')}
            selectableFamilies={false}
          />
          {target && (() => {
            const g = (state.genres || []).find((x) => x.name === target);
            return g?.description ? <p className="plan-step__note">{g.description}</p> : null;
          })()}
        </section>
      )}

      {type === 'series' && (
        <section className="plan-step">
          <h2 className="plan-step__title">{t('plans.create.seriesTitle')}</h2>
          {inProgressSeries.length > 0 && (
            <>
              <h3 className="plan-step__sub">{t('plans.create.seriesInProgress')}</h3>
              <div className="choice-grid">
                {inProgressSeries.map((sr) => (
                  <Choice key={sr.name} selected={target === sr.name} onClick={() => setTarget(sr.name)}
                    title={sr.name} sub={t('plans.summaryRead', { read: sr.readCount, total: sr.total || sr.totalKnown })} />
                ))}
              </div>
            </>
          )}
          {wishlistedSeries.length > 0 && (
            <>
              <h3 className="plan-step__sub">{t('plans.create.seriesOnWishlist')}</h3>
              <div className="choice-grid">
                {wishlistedSeries.map((sr) => (
                  <Choice key={sr.name} selected={target === sr.name} onClick={() => setTarget(sr.name)}
                    title={sr.name} sub={t('plans.create.seriesOnListCount', { count: sr.totalKnown })} />
                ))}
              </div>
            </>
          )}
          <h3 className="plan-step__sub">{t('plans.create.seriesSearch')}</h3>
          <div className="plan-step__search">
            <input
              type="text"
              className="input"
              placeholder={t('plans.create.seriesPlaceholder')}
              value={seriesSearch}
              onChange={(e) => setSeriesSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && doSeriesSearch()}
            />
            <button type="button" className="btn-secondary" onClick={doSeriesSearch}>{t('common.search')}</button>
          </div>
          {seriesSearchLoading && <p className="plan-step__note">{t('plans.create.searching')}</p>}
          {seriesSearchResult?.found === false && (
            <p className="plan-step__note">{t('plans.create.noMatch', { q: seriesSearchResult.q })}</p>
          )}
          {seriesSearchResult?.found && (
            <p className="plan-step__note">
              {t('plans.create.found', { count: seriesSearchResult.books.length, series: seriesSearchResult.name })}{' '}
              {seriesSearchResult.books.slice(0, 5).map((b) => b.t).join(', ')}{seriesSearchResult.books.length > 5 ? '…' : ''}
            </p>
          )}
          {target && <p className="plan-step__note">{t('plans.create.seriesPacing')}</p>}
        </section>
      )}

      {((type === 'level' && target) || (type === 'experience' && target)) && (
        <section className="plan-step">
          <h2 className="plan-step__title">{t('plans.create.timelineTitle')}</h2>
          <div className="choice-grid choice-grid--short">
            {[3, 6, 9, 12].map((m) => (
              <Choice key={m} selected={timeline === m} onClick={() => setTimeline(m)} title={t('plans.create.monthsN', { count: m })} />
            ))}
          </div>
        </section>
      )}

      <div className="plan-create__actions">
        <button type="button" className="btn-primary" disabled={!canGenerate || !canCreate('plans')} onClick={generate}>
          {t('plans.create.generate')}
        </button>
        <button type="button" className="btn-text" onClick={() => go('dashboard')}>{t('common.cancel')}</button>
      </div>
    </div>
  );
}
