// src/views/BookClubs.jsx — the reader's clubs.
//
// Redesigned in v0.79.1 on the shelf pieces (design.md, App screens): the
// actions sit beside the title, and the clubs are rows in one surface, not a
// stack of cards. Each row answers "what are we reading?" first.

import { useClubs } from '../hooks/useClubs';
import { useClubSummaries } from '../hooks/useClubSummaries';
import { useRouter } from '../contexts/RouterContext';
import { useAuth } from '../contexts/AuthContext';
import { useT, useTNode } from '../contexts/I18nContext';
import { rowLinkProps } from '../lib/util/a11y';
import Avatar from '../components/Avatar';
import CoverThumb from '../components/CoverThumb';
import EmptyState from '../components/EmptyState';
import { ShelfHeader } from '../components/shelf/Shelf';

const SESSION_LABEL = {
  active: 'clubs.rowReading',
  upcoming: 'clubs.rowUpNext',
  past: 'clubs.rowLastRead',
};

function ClubRow({ club, summary, onOpen }) {
  const t = useT();
  const title = summary?.current_book_title;
  const members = summary?.member_count;
  return (
    <li className="shelf-row club-row" {...rowLinkProps(onOpen)}>
      {/* No book yet: the same typeset cloth, carrying the club's initial. */}
      <CoverThumb
        book={title ? { t: title, coverUrl: summary.current_book_cover } : { t: club.name }}
        width={44}
      />
      <div className="shelf-row__body">
        <h2 className="club-row__name">{club.name}</h2>
        {title ? (
          <p className="club-row__book">
            {t(SESSION_LABEL[summary.session_status] || SESSION_LABEL.active)}{' '}
            <cite>{title}</cite>
          </p>
        ) : club.description && <p className="club-row__desc">{club.description}</p>}
        <p className="shelf-row__meta">
          {members > 0 && <span>{t(members === 1 ? 'clubs.memberCountOne' : 'clubs.memberCount', { count: members })}</span>}
          {summary && !title && <span>{t('clubs.rowNoSession')}</span>}
          {club.callerRole === 'admin' && <span>{t('clubs.rowYouRun')}</span>}
        </p>
      </div>
      {summary?.member_avatars?.length > 1 && (
        <div className="db-club-avatars__stack club-row__faces" aria-hidden="true">
          {summary.member_avatars.slice(0, 4).map((m, i) => (
            <Avatar key={i} displayName={m.display_name} avatarUrl={m.avatar_url} size={30} />
          ))}
        </div>
      )}
    </li>
  );
}

export default function BookClubs() {
  const { clubs } = useClubs();
  const { go } = useRouter();
  const { user } = useAuth();
  const t = useT();
  const tNode = useTNode();
  const summaries = useClubSummaries(user, clubs);

  const isEmpty = clubs.length === 0;
  // Clubs reading something now come first; otherwise the order stays as it is.
  const rows = [...clubs].sort((a, b) =>
    (summaries?.get(b.id)?.session_status === 'active') - (summaries?.get(a.id)?.session_status === 'active'));

  return (
    <>
      <ShelfHeader
        title={tNode('clubs.pageTitle')}
        lead={t('clubs.subtitle')}
        actions={user && (
          <>
            <button type="button" className="btn-secondary" onClick={() => go('club-directory')}>
              {t('clubs.discoverClubs')}
            </button>
            {/* The empty state carries this action itself. */}
            {!isEmpty && (
              <button type="button" className="btn-primary" onClick={() => go('book-club-create')}>
                {t('clubs.newClub')}
              </button>
            )}
          </>
        )}
      />

      {isEmpty ? (
        <EmptyState
          title={t('clubs.emptyTitle')}
          body={t('clubs.emptyText')}
          action={user ? { label: t('clubs.emptyCta'), onClick: () => go('book-club-create') } : undefined}
        />
      ) : (
        <ul className="shelf-list club-rows">
          {rows.map((club) => (
            <ClubRow
              key={club.id}
              club={club}
              summary={summaries?.get(club.id)}
              onOpen={() => go('book-club-detail', { clubId: club.id })}
            />
          ))}
        </ul>
      )}
    </>
  );
}
