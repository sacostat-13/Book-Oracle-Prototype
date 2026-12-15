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
import { useConfirm } from '../components/primitives/ConfirmDialog';
import Breadcrumb from '../components/Breadcrumb';
import { parseIsoDate } from '../lib/util/dates';
import { rowLinkProps } from '../lib/util/a11y';
import { ShelfHeader } from '../components/shelf/Shelf';
import RowMenu from '../components/shelf/RowMenu';
import { publicOrigin } from '../lib/native/platform';

/**
 * A session's window in the reader's calendar days. The last day counts in
 * full: active until 23:59:59 local, not until it begins.
 */
function sessionWindow(session) {
  const start = parseIsoDate(session.starts_at) || new Date(session.starts_at);
  const endDay = parseIsoDate(session.ends_at) || new Date(session.ends_at);
  const end = new Date(endDay.getFullYear(), endDay.getMonth(), endDay.getDate(), 23, 59, 59);
  const now = new Date();
  return { isActive: now >= start && now <= end, isPast: now > end };
}

function SessionCard({ session, onClick, t }) {
  const { lang } = useI18n();
  const { isActive, isPast } = sessionWindow(session);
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
  const { showToast } = useData();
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
  // The request failing is not the same as the club not being there.
  const [loadFailed, setLoadFailed] = useState(false);
  const [shareOpen, setShareOpen] = useState(false); // v0.43: public clubs only

  const stateClub = clubs.find((c) => c.id === clubId);

  const loadDetail = useCallback(async () => {
    if (!clubId) return;
    setLoading(true);
    const { data, error } = await supabase.rpc('get_club_detail', { p_club_id: clubId });
    setLoading(false);
    setLoadFailed(!!error);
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

  function joinUrl(token) { return `${publicOrigin()}/join/${token}`; }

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

  async function handleDelete() {
    if (!(await confirm({
      title: t('clubs.deleteClub'), message: t('clubs.deleteClubConfirm'),
      confirmLabel: t('clubs.confirmDeleteYes'), danger: true,
    }))) return;
    await deleteClub(clubId);
    go('book-clubs');
  }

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
          <div className="empty-state-title">{t(loadFailed ? 'clubs.loadFailed' : 'clubs.clubNotFound')}</div>
          <div className="empty-state-text">{t(loadFailed ? 'clubs.loadFailedText' : 'clubs.clubNotFoundText')}</div>
          {loadFailed && <button className="btn-primary" onClick={loadDetail}>{t('clubs.tryAgain')}</button>}
          <button className="btn-secondary" onClick={() => go('book-clubs')}>{t('clubs.backToClubs')}</button>
        </div>
      </>
    );
  }

  const { club, members, sessions, genres, caller_role } = detail;
  const isAdmin = caller_role === 'admin';
  const isCreator = club.created_by === user?.id;
  const activeSession = (sessions || []).find((s) => sessionWindow(s).isActive);
  const otherSessions = (sessions || []).filter((s) => s.id !== activeSession?.id);

  const clubMenu = [
    isAdmin && { label: t('clubs.regenerateLink'), onSelect: handleRegenerateToken },
    isCreator
      ? { label: t('clubs.deleteClub'), onSelect: handleDelete, danger: true }
      : { label: t('clubs.leaveClub'), onSelect: handleLeave, danger: true },
  ].filter(Boolean);

  return (
    <>
      <Breadcrumb
        label={t('common.breadcrumb')}
        items={[
          { key: 'clubs', node: <button type="button" onClick={() => go('book-clubs')}>{t('clubs.createBreadcrumb')}</button> },
          { key: 'club', node: club.name },
        ]}
      />

      {/* One primary action; everything rarer, Delete included, is in the menu. */}
      <ShelfHeader
        title={club.name}
        lead={club.description}
        actions={(
          <>
            {club.visibility === 'public' && (
              // v0.43: only public clubs have a preview and can be joined by
              // strangers. The join link is the path for private invitations.
              <button type="button" className="btn-secondary" onClick={() => setShareOpen(true)}>{t('share.shareClub')}</button>
            )}
            <button type="button" className="btn-secondary" onClick={copyJoinLink}>{linkCopied ? t('clubs.linkCopied') : t('clubs.copyJoinLink')}</button>
            {isAdmin && (
              <button type="button" className="btn-primary" onClick={() => go('session-create', { clubId })}>{t('clubs.newSession')}</button>
            )}
            <RowMenu label={t('shelf.moreActions', { title: club.name })} items={clubMenu} />
          </>
        )}
      />
      {genres?.length > 0 && (
        <div className="club-form__genre-row">
          {genres.map((g) => <span key={g.id} className="chip">{g.name}</span>)}
        </div>
      )}

      {activeSession && (
        <div className="db-section">
          <h2 className="session-section-label">
            {t('clubs.currentSession')}
          </h2>
          <SessionCard session={activeSession} onClick={() => go('session-detail', { sessionId: activeSession.id })} t={t} />
        </div>
      )}

      <section className="db-section">
        <h2 className="session-section-label">
          {activeSession ? t('clubs.otherSessions') : t('clubs.sessions')}
        </h2>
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
        <ul className="shelf-list">
          {(members || []).map((m) => {
            const isSelf = m.user_id === user?.id;
            const name = m.display_name || t('clubs.anonymousReader');
            const menu = isAdmin && !isSelf ? [
              m.role === 'member' && { label: t('clubs.makeAdmin'), onSelect: () => handlePromoteMember(m.user_id) },
              { label: t('clubs.removeMember'), onSelect: () => handleRemoveMember(m.user_id, name), danger: true },
            ].filter(Boolean) : [];
            return (
              <li key={m.id} className="shelf-row club-member">
                <Avatar displayName={name} avatarUrl={m.avatar_url} size={36} />
                <div className="shelf-row__body">
                  <span className="club-member__name">{name}</span>
                  {isSelf && <span className="club-member__you">{' '}{t('clubs.you')}</span>}
                  {/* v0.51: earned Reader Title beside the member's name */}
                  {titleLabel(titlesByUserId[m.user_id], t) && (
                    <p className="shelf-row__meta"><span>{titleLabel(titlesByUserId[m.user_id], t)}</span></p>
                  )}
                </div>
                {m.role === 'admin' && <span className="club-member__role">{t('clubs.roleAdmin')}</span>}
                <RowMenu label={t('shelf.moreActions', { title: name })} items={menu} />
              </li>
            );
          })}
        </ul>
      </section>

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
