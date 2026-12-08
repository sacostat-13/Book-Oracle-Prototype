import { useEffect, useState } from 'react';
import { useData } from '../contexts/DataContext';
import { useRouter } from '../contexts/RouterContext';
import { bookKey, findBookByTitle, buildBookPageParams } from '../lib/book/bookHelpers';
import { useT } from '../contexts/I18nContext';
import { supabase } from '../lib/api/supabase';
import ShareModal from '../components/ShareModal';
import { planShareUrl } from '../lib/share/shareService';
import Breadcrumb from '../components/Breadcrumb';
import EmptyState from '../components/EmptyState';
import Folio, { readingProgress } from '../components/Folio';
import RowMenu from '../components/shelf/RowMenu';
import { ShelfList, ShelfRow } from '../components/shelf/Shelf';
import { useConfirm } from '../components/primitives/ConfirmDialog';

export default function PlanView() {
  const { state, addToReadNext, markAsRead, deletePlan, setCurrentPlan, showToast } = useData();
  const { go, route } = useRouter();
  const t = useT();
  const confirm = useConfirm();
  const [shareOpen, setShareOpen] = useState(false); // v0.43

  const planId = route.params?.planId;

  // Try local state first. Also accept the plan object passed directly via
  // route params — this covers the case where we've just created a plan and
  // React hasn't flushed the setState from setCurrentPlan yet.
  const localPlan = (planId
    ? (state.plans || []).find((p) => p._id === planId) || state.currentPlan
    : state.currentPlan) || route.params?.plan || null;

  const [remotePlan, setRemotePlan] = useState(null);
  const [remoteOwner, setRemoteOwner] = useState(null);
  const [loadingRemote, setLoadingRemote] = useState(false);

  useEffect(() => {
    // Only fetch remotely if we have a planId and it wasn't found locally
    if (!planId || localPlan) return;
    setLoadingRemote(true);
    supabase.rpc('get_public_plan', { p_plan_id: planId })
      .then(({ data, error }) => {
        if (!error && data) {
          const content = data.plan?.content || {};
          setRemotePlan({
            ...content,
            _id: data.plan.id,
            title: data.plan.title || content.title,
            createdAt: data.plan.created_at,
          });
          setRemoteOwner(data.owner);
        }
        setLoadingRemote(false);
      });
  }, [planId, localPlan]);

  const plan = localPlan || remotePlan;
  const isSharedView = !localPlan && remotePlan;
  const cameFromList = route.params?.from === 'plan-list';
  // On a shared plan link, a logged-out visitor has no library/queue to act
  // on. Only offer per-book actions when we have a signed-in user's data.
  const canAct = !isSharedView;

  const { genresByBookId } = state;

  if (loadingRemote) return (
    <div className="loading">
      <div className="loading-spinner" />
      <div className="loading-text">{t('plans.loadingPlan')}</div>
    </div>
  );

  if (!plan) {
    return (
      <div className="container plan-page">
        <Breadcrumb
          label={t('common.breadcrumb')}
          items={[
            { key: 'home', node: <button type="button" onClick={() => go('dashboard')}>{t('nav.dashboard')}</button> },
            { key: 'plan', node: t('plans.readingPlanBreadcrumb') },
          ]}
        />
        <EmptyState
          title={t('plans.noActivePlan')}
          body={t('plans.noActivePlanText')}
          action={{ label: t('plans.createOwnPlan'), onClick: () => go('plan-create') }}
        />
      </div>
    );
  }

  function addAllToQueue() {
    let added = 0;
    for (const b of plan.books) {
      const found = findBookByTitle(b.title || b.t, state.wishlist) || { t: b.title || b.t, a: b.author || b.a };
      const k = bookKey(found);
      if (
        !state.library.some((l) => bookKey(l) === k) &&
        !state.readNext.some((l) => bookKey(l) === k)
      ) {
        addToReadNext(found);
        added++;
      }
    }
    showToast(t('plans.addedToQueue', { count: added }));
  }

  async function handleDeletePlan() {
    if (!(await confirm({ message: t('plans.deleteConfirm'), confirmLabel: t('common.delete'), danger: true }))) return;
    await deletePlan(plan._id);
    go('dashboard');
  }

  async function handleCopyPlan() {
    const copy = {
      ...plan,
      title: t('plans.copyOf', { title: plan.title || t('plans.readingPlanBreadcrumb') }),
      _id: undefined,
      createdAt: undefined,
    };
    await setCurrentPlan(copy);
    showToast(t('plans.planCopied'));
    go('dashboard');
  }

  // v0.78 (design.md, Phase 5): a passage is a sequence. A numbered list of
  // books under month headings, each with its reason in the Oracle's voice;
  // the first unread book is the current one and carries the folio when it is
  // being read. One visible action per row; the rest in its menu.
  const entries = plan.books.map((b, i) => {
    const found = findBookByTitle(b.title || b.t, state.wishlist) ||
      { t: b.title || b.t, a: b.author || b.a, d: b.description || '' };
    const k = bookKey(found);
    const isRead = state.library.some((l) => bookKey(l) === k);
    const reading = state.currentlyReading.find((l) => bookKey(l) === k) || null;
    const isQueued = state.readNext.some((l) => bookKey(l) === k);
    return { b, i, found, k, isRead, reading, isQueued, pages: b.pp || found.pp || null, month: b.month || null };
  });
  const currentIdx = entries.findIndex((e) => !e.isRead);
  const months = entries.some((e) => e.month) ? Math.max(...entries.map((e) => e.month || 1)) : 0;
  const readCount = entries.filter((e) => e.isRead).length;
  const pageMenu = [
    !isSharedView && { label: t('plans.createAnother'), onSelect: () => go('plan-create') },
    isSharedView && { label: t('plans.createOwnPlan'), onSelect: () => go('plan-create') },
    !isSharedView && { label: t('plans.deletePlan'), onSelect: handleDeletePlan, danger: true },
  ].filter(Boolean);

  return (
    <div className="container plan-page">
      <Breadcrumb
        label={t('common.breadcrumb')}
        items={[
          cameFromList
            ? { key: 'list', node: <button type="button" onClick={() => go('plan-list')}>{t('plans.listEyebrow')}</button> }
            : { key: 'home', node: <button type="button" onClick={() => go('dashboard')}>{t('nav.dashboard')}</button> },
          { key: 'plan', node: plan.title || t('plans.readingPlanBreadcrumb') },
        ]}
      />

      <header className="plan-head">
        {isSharedView && remoteOwner && (
          <p className="plan-head__by">{t('plans.byReader', { name: remoteOwner.display_name })}</p>
        )}
        <h1 className="plan-head__title">{plan.title}</h1>
        {plan.intro && <p className="plan-head__intro">{plan.intro}</p>}
        <p className="plan-head__summary">
          {[
            months > 0 ? t('plans.summaryMonths', { count: plan.books.length, months }) : t('plans.summaryBooks', { count: plan.books.length }),
            canAct && t('plans.summaryRead', { read: readCount, total: plan.books.length }),
          ].filter(Boolean).join(', ')}
        </p>
        <div className="plan-head__actions">
          {isSharedView ? (
            <button type="button" className="btn-primary" onClick={handleCopyPlan}>{t('plans.copyPlan')}</button>
          ) : canAct && (
            <button type="button" className="btn-primary" onClick={addAllToQueue}>{t('plans.addAllToQueue')}</button>
          )}
          {plan.type === 'series' && plan.seriesName && (
            <button
              type="button"
              className="btn-secondary"
              onClick={() => go('series-page', { seriesName: plan.seriesName, from: 'plan-view', fromLabel: t('plans.readingPlanBreadcrumb') })}
            >
              {t('plans.openSeries')}
            </button>
          )}
          {/* v0.43: plans are publicly reachable via get_public_plan */}
          {plan._id && (
            <button type="button" className="btn-text" onClick={() => setShareOpen(true)}>{t('share.sharePlan')}</button>
          )}
          <RowMenu label={t('plans.moreActions')} items={pageMenu} />
        </div>
      </header>

      {/* Rows are grouped by month: one list per month under its heading
          (a passage without months is one list). */}
      <div className="plan-sequence">
        {Object.values(entries.reduce((acc, e) => {
          const key = e.month || 0;
          (acc[key] ||= { month: e.month, items: [] }).items.push(e);
          return acc;
        }, {})).map((group) => (
          <section key={group.month || 0} className="plan-sequence__group">
            {group.month && <h2 className="plan-sequence__month">{t('plans.monthN', { n: group.month })}</h2>}
            <ShelfList>
              {group.items.map((e) => {
                const isCurrent = e.i === currentIdx;
                const tag = e.isRead ? t('plans.stateRead')
                  : e.reading ? t('plans.stateReading')
                  : isCurrent ? t('plans.stateNext')
                  : e.isQueued ? t('plans.stateQueued') : undefined;
                const genres = (genresByBookId[e.found.bookId] || []).map((g) => g.name).slice(0, 2);
                return (
                  <ShelfRow
                    key={e.i}
                    book={e.found}
                    lead={<span className="series-row__n">{e.i + 1}</span>}
                    onOpen={() => go('book-page', buildBookPageParams(e.found, 'plan-view', plan.title))}
                    tag={tag}
                    meta={[genres.join(', '), e.pages && t('shelf.pages', { count: e.pages })].filter(Boolean)}
                    note={e.b.reason || null}
                    after={e.reading ? <Folio progress={readingProgress(e.reading, state.editionsByBookId)} size="sm" /> : null}
                    primary={canAct && !e.isRead && !e.reading && !e.isQueued ? (
                      <button type="button" className="btn-secondary btn--sm" onClick={() => addToReadNext(e.found)}>{t('bookPage.addToNext')}</button>
                    ) : null}
                    menu={canAct && !e.isRead ? [{ label: t('bookPage.markAsRead'), onSelect: () => markAsRead(e.found) }] : []}
                  />
                );
              })}
            </ShelfList>
          </section>
        ))}
      </div>

      {/* v0.43: page-share modal */}
      {shareOpen && plan._id && (
        <ShareModal
          title={plan.title}
          text={t('share.text.planPage', { title: plan.title, count: plan.books.length })}
          url={planShareUrl(plan._id)}
          onClose={() => setShareOpen(false)}
        />
      )}
    </div>
  );
}
