// src/views/BookClubDetail.jsx — v0.31

import { useState, useEffect, useCallback } from 'react';
import { useData } from '../contexts/DataContext';
import { useClubs } from '../hooks/useClubs';
import { useRouter } from '../contexts/RouterContext';
import { useAuth } from '../contexts/AuthContext';
import { useT, useI18n } from '../contexts/I18nContext';
import { supabase } from '../lib/api/supabase';
import BookCover from '../components/BookCover';
import ClubPolls from '../components/ClubPolls';
import ShareModal from '../components/ShareModal';
import { clubShareUrl } from '../lib/share/shareService';
import { fetchTitlesByUserId, titleLabel } from '../lib/achievements/readerRanks';
import Avatar from '../components/Avatar';
import BookMark from '../components/BookMark';
import { useConfirm } from '../components/primitives/ConfirmDialog';
import Breadcrumb from '../components/Breadcrumb';
import { parseIsoDate } from '../lib/util/dates';
import { rowLinkProps } from '../lib/util/a11y';

function SessionCard({ session, onClick, t }) {
  const { lang } = useI18n();
  const now = new Date();
  // starts_at / ends_at are dates: read as the reader's calendar days.
  const start = parseIsoDate(session.starts_at) || new Date(session.starts_at);
  const endDay = parseIsoDate(session.ends_at) || new Date(session.ends_at);
  // The last day counts in full: active until 23:59:59 local, not 00:00.
  const end = new Date(endDay.getFullYear(), endDay.getMonth(), endDay.getDate(), 23, 59, 59);
  const isActive = now >= start && now <= end;
  const isPast = now > end;
  // In the app's language, not the browser's (the dates printed in English
  // for a Spanish reader on an English browser).
  const fmtDate = (d) => (parseIsoDate(d) || new Date(d)).toLocaleDateString(lang, { month: 'short', day: 'numeric', year: 'numeric' });

  return (
    <div className="session-card" {...rowLinkProps(onClick)}>
      <div className="session-card__head">
        {session.book?.cover_url && (
          <div className="session-card__cover--placeholder">
            <BookCover title={session.book.title} author={session.book.author} coverUrl={session.book.cover_url} />
          </div>
        )}
        <div className="session-card__body">
          <div className="session-card__title">{session.title}</div>
          {session.book?.author && <div className="session-card__author">{session.book.author}</div>}
        </div>
        {isActive && <span className="session-card__status session-card__status--active">{t('clubs.sessionActive')}</span>}
        {isPast && <span className="session-card__status session-card__status--past">{t('clubs.sessionPast')}</span>}
      </div>
      <div className="club-member-progress-label">
        {t('clubs.sessionDates', { start: fmtDate(session.starts_at), end: fmtDate(session.ends_at) })}
      </div>
    </div>
  );
}

export default function BookClubDetail() {
  const { state, showToast } = useData();
  const { clubs, deleteClub, leaveClub, regenerateJoinToken } = useClubs();
  const { go, route } = useRouter();
  const { user } = useAuth();
  const t = useT();
  const confirm = useConfirm();

  const clubId = route.params?.clubId;
  const [detail, setDetail] = useState(null);
  // v0.51: member user id -> worn Reader Title key (decoration only)
  const [titlesByUserId, setTitlesByUserId] = useState({});
  const [loading, setLoading] = useState(true);
  const [linkCopied, setLinkCopied] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [shareOpen, setShareOpen] = useState(false); // v0.43: public clubs only

  const stateClub = clubs.find((c) => c.id === clubId);

  const loadDetail = useCallback(async () => {
    if (!clubId) return;
    setLoading(true);
    const { data, error } = await supabase.rpc('get_club_detail', { p_club_id: clubId });
    setLoading(false);
    if (error) { console.error('get_club_detail failed', error); return; }
    setDetail(data);
  }, [clubId]);

  useEffect(() => { loadDetail(); }, [loadDetail]);

  // v0.51: resolve members' worn titles in one batch once the roster arrives
  useEffect(() => {
    const ids = (detail?.members || []).map((m) => m.user_id);
    if (ids.length === 0) return;
    let cancelled = false;
    fetchTitlesByUserId(ids).then((map) => { if (!cancelled) setTitlesByUserId(map); });
    return () => { cancelled = true; };
  }, [detail]);

  function joinUrl(token) { return `${window.location.origin}/join/${token}`; }

  async function copyJoinLink() {
    const token = detail?.club?.join_token || stateClub?.joinToken;
    if (!token) return;
    await navigator.clipboard.writeText(joinUrl(token));
    setLinkCopied(true);
    setTimeout(() => setLinkCopied(false), 2000);
  }

  async function handleRegenerateToken() {
    if (!(await confirm(t('clubs.confirmRegenerate')))) return;
    const newToken = await regenerateJoinToken(clubId);
    if (newToken) {
      setDetail((d) => d ? { ...d, club: { ...d.club, join_token: newToken } } : d);
      showToast(t('clubs.regeneratedToast'));
    }
  }

  async function handleRemoveMember(userId, displayName) {
    if (!(await confirm({ message: t('clubs.confirmRemoveMember', { name: displayName }), confirmLabel: t('common.remove'), danger: true }))) return;
    await supabase.from('book_club_members').delete().eq('club_id', clubId).eq('user_id', userId);
    await loadDetail();
  }

  async function handlePromoteMember(userId) {
    await supabase.from('book_club_members').update({ role: 'admin' }).eq('club_id', clubId).eq('user_id', userId);
    await loadDetail();
  }

  async function handleLeave() {
    if (!(await confirm({ message: t('clubs.confirmLeaveText'), danger: true }))) return;
    await leaveClub(clubId);
    go('book-clubs');
  }

  async function handleDelete() { await deleteClub(clubId); go('book-clubs'); }

  if (loading) {
    return (
      <div className="loading">
        <div className="loading-spinner" />
        <div className="loading-text">{t('clubs.loadingClub')}</div>
      </div>
    );
  }

  if (!detail) {
    return (
      <>
        <Breadcrumb
        label={t('common.breadcrumb')}
        items={[
          { key: 'clubs', node: <button type="button" onClick={() => go('book-clubs')}>{t('clubs.createBreadcrumb')}</button> },
        ]}
      />
        <div className="empty-state">
          <div className="ornament"><BookMark animate /></div>
          <div className="empty-state-title">{t('clubs.clubNotFound')}</div>
          <div className="empty-state-text">{t('clubs.clubNotFoundText')}</div>
          <button className="btn-secondary" onClick={() => go('book-clubs')}>{t('clubs.backToClubs')}</button>
        </div>
      </>
    );
  }

  const { club, members, sessions, genres, caller_role } = detail;
  const isAdmin = caller_role === 'admin';
  const isCreator = club.created_by === user?.id;
  const now = new Date();
  const activeSession = (sessions || []).find((s) => { const start = new Date(s.starts_at); const end = new Date(s.ends_at); return now >= start && now <= end; });
  const otherSessions = (sessions || []).filter((s) => s.id !== activeSession?.id);

  return (
    <>
      <Breadcrumb
        label={t('common.breadcrumb')}
        items={[
          { key: 'clubs', node: <button type="button" onClick={() => go('book-clubs')}>{t('clubs.createBreadcrumb')}</button> },
          { key: 'club', node: club.name },
        ]}
      />

      <div className="page-head">
        <h1 className="page-head__title">{club.name}</h1>
        {club.description && <p className="club-form__desc">{club.description}</p>}
        {genres?.length > 0 && (
          <div className="club-form__genre-row">
            {genres.map((g) => <span key={g.id} className="chip">{g.name}</span>)}
          </div>
        )}
      </div>

      <div className="bp-actions">
        <button className="btn-tertiary btn--sm" onClick={copyJoinLink}>{linkCopied ? t('clubs.linkCopied') : t('clubs.copyJoinLink')}</button>
        {/* v0.43: share — only public clubs render a link preview / are
            joinable by strangers, so gate the button on visibility. The
            join link above stays the path for private invitations. */}
        {club.visibility === 'public' && (
          <button className="btn-tertiary btn--sm" onClick={() => setShareOpen(true)}>
            {t('share.shareClub')}
          </button>
        )}
        {isAdmin && (
          <>
            <button className="btn-primary btn--sm" onClick={() => go('session-create', { clubId })}>{t('clubs.newSession')}</button>
            <button className="btn-secondary btn--sm" onClick={handleRegenerateToken}>{t('clubs.regenerateLink')}</button>
          </>
        )}
        {!isCreator && <button className="btn-secondary btn--sm" onClick={handleLeave}>{t('clubs.leaveClub')}</button>}
      </div>

      {activeSession && (
        <div className="db-section">
          <h2 className="session-section-label">
            {t('clubs.currentSession')}
          </h2>
          <SessionCard session={activeSession} onClick={() => go('session-detail', { sessionId: activeSession.id })} t={t} />
        </div>
      )}

      <section className="db-section">
        <div className="club-card__head">
          <h2 className="session-section-label">
            {activeSession ? t('clubs.pastSessions') : t('clubs.sessions')}
          </h2>
          {isAdmin && <button className="btn-tertiary btn--sm" onClick={() => go('session-create', { clubId })}>{t('clubs.newSessionBtn')}</button>}
        </div>
        {(activeSession ? otherSessions : sessions).length === 0 ? (
          <div className="session-no-comments">
            {isAdmin ? t('clubs.noSessionsAdmin') : t('clubs.noSessions')}
          </div>
        ) : (
          <div className="pf-series-list">
            {(activeSession ? otherSessions : sessions).map((s) => (
              <SessionCard key={s.id} session={s} onClick={() => go('session-detail', { sessionId: s.id })} t={t} />
            ))}
          </div>
        )}
      </section>

      <ClubPolls
        clubId={clubId} clubName={club.name}
        clubGenres={(genres || []).map((g) => g.name)}
        isAdmin={isAdmin}
        recentBooks={(sessions || []).slice(0, 5).map((s) => ({ title: s.book?.title, author: s.book?.author })).filter((b) => b.title)}
        onCreateSession={(winnerOption) => go('session-create', { clubId, prefillTitle: winnerOption.label, prefillAuthor: winnerOption.book_author })}
      />

      <section className="db-section">
        <h2 className="session-section-label">
          {t('clubs.membersSection', { count: members?.length ?? 0 })}
        </h2>
        <div className="pf-series-list">
          {(members || []).map((m) => {
            const isSelf = m.user_id === user?.id;
            return (
              <div key={m.id} className="session-card__head">
                <Avatar displayName={m.display_name} avatarUrl={m.avatar_url} />
                <div className="session-card__body">
                  <span className="club-member-row__display">{m.display_name || t('clubs.anonymousReader')}</span>
                  {/* v0.51: earned Reader Title beside the member's name */}
                  {titleLabel(titlesByUserId[m.user_id], t) && (
                    <span className="reader-title reader-title--inline">{titleLabel(titlesByUserId[m.user_id], t)}</span>
                  )}
                  {isSelf && <span className="lv-hl-muted">{' '}{t('clubs.you')}</span>}
                </div>
                <span className={`club-card__badge${m.role === 'admin' ? ' club-card__badge--active' : ''}`}>
                  {m.role === 'admin' ? t('clubs.roleAdmin') : t('clubs.roleMember')}
                </span>
                {isAdmin && !isSelf && (
                  <div className="club-card__actions">
                    {m.role === 'member' && <button className="btn-text" onClick={() => handlePromoteMember(m.user_id)}>{t('clubs.makeAdmin')}</button>}
                    <button className="btn-text" onClick={() => handleRemoveMember(m.user_id, m.display_name)}>{t('clubs.removeMember')}</button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {isCreator && (
        <>
          <hr className="session-divider" />
          <section className="db-section">
            <div className="session-section-label t-error">
              {t('clubs.dangerZone')}
            </div>
            {!confirmDelete ? (
              <button className="btn-danger btn--sm" onClick={() => setConfirmDelete(true)}>{t('clubs.deleteClub')}</button>
            ) : (
              <div className="bp-actions">
                <span className="clubs-empty-text">{t('clubs.deleteClubConfirm')}</span>
                <button className="btn-danger btn--sm" onClick={handleDelete}>{t('clubs.confirmDeleteYes')}</button>
                <button className="btn-text" onClick={() => setConfirmDelete(false)}>{t('clubs.cancel')}</button>
              </div>
            )}
          </section>
        </>
      )}

      {/* v0.43: page-share modal (public clubs only — button is gated above) */}
      {shareOpen && (
        <ShareModal
          title={club.name}
          text={t('share.text.club', { name: club.name })}
          url={clubShareUrl(club.id)}
          onClose={() => setShareOpen(false)}
        />
      )}
    </>
  );
}
