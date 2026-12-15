// src/views/SessionCreate.jsx — v0.31

import { useState } from 'react';
import { useData } from '../contexts/DataContext';
import { useClubs } from '../hooks/useClubs';
import { useRouter } from '../contexts/RouterContext';
import { useT, useTNode } from '../contexts/I18nContext';
import { supabase } from '../lib/api/supabase';
import { lookupByTitle } from '../lib/sources/bookLookup';
import BookThumb from '../components/BookThumb';
import Breadcrumb from '../components/Breadcrumb';
import { localDayKey } from '../lib/util/dates';
import { publicOrigin } from '../lib/native/platform';

// v0.31 note: inputStyle/labelStyle objects (built from dead --paper/--gilt
// tokens) removed in favor of the real .field-label / .input classes, matching
// the same fix applied to EditSessionModal in SessionDetail.jsx.

export default function SessionCreate() {
  const { state, showToast, upsertBookOnServer, showShareMoment } = useData();
  const { clubs } = useClubs();
  const { go, route } = useRouter();
  const t = useT();
  const tNode = useTNode();

  const clubId = route.params?.clubId;
  const club = clubs.find((c) => c.id === clubId);
  // The reader's calendar day; toISOString() gave tomorrow after 18:00 in Costa Rica.
  const today = localDayKey(new Date());
  const fourWeeks = localDayKey(new Date(Date.now() + 28 * 24 * 60 * 60 * 1000));

  const prefillTitle = route.params?.prefillTitle || '';
  const prefillAuthor = route.params?.prefillAuthor || '';

  const [bookQuery, setBookQuery] = useState(prefillTitle);
  const [bookResults, setBookResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [selectedBook, setSelectedBook] = useState(prefillTitle ? { t: prefillTitle, a: prefillAuthor, coverUrl: null, bookId: null } : null);
  const [adminNotes, setAdminNotes] = useState('');
  const [startsAt, setStartsAt] = useState(today);
  const [endsAt, setEndsAt] = useState(fourWeeks);
  const [saving, setSaving] = useState(false);

  async function searchBooks(q) {
    if (!q.trim()) { setBookResults([]); return; }
    setSearching(true);
    const vaultHits = (state.vault || []).filter((b) => b.t.toLowerCase().includes(q.toLowerCase()) || b.a?.toLowerCase().includes(q.toLowerCase())).slice(0, 5);
    if (vaultHits.length >= 3) { setBookResults(vaultHits); setSearching(false); return; }
    try {
      const remote = await lookupByTitle(q);
      const combined = [...vaultHits];
      if (remote && !vaultHits.find((b) => b.t.toLowerCase() === remote.t.toLowerCase())) combined.push(remote);
      setBookResults(combined.slice(0, 6));
    } catch { setBookResults(vaultHits); }
    setSearching(false);
  }

  async function handleSubmit() {
    if (!selectedBook || !startsAt || !endsAt || !clubId) return;
    if (endsAt < startsAt) { showToast(t('sessions.endDateError'), true); return; }
    setSaving(true);
    let bookId = selectedBook.bookId;
    if (!bookId) bookId = await upsertBookOnServer(selectedBook, 'discovered');
    if (!bookId) { showToast(t('sessions.saveBookError'), true); setSaving(false); return; }
    const { data, error } = await supabase.from('book_club_sessions').insert({
      club_id: clubId, book_id: bookId, admin_notes: adminNotes.trim() || null, starts_at: startsAt, ends_at: endsAt,
    }).select().single();
    setSaving(false);
    if (error) { console.error('SessionCreate failed', error); showToast(t('sessions.saveError'), true); return; }
    // v0.43: public clubs get a share moment on session creation — the card
    // invites people in, and og-prerender renders the club's link preview.
    if (club?.visibility === 'public') {
      showShareMoment({
        type: 'session_created',
        clubName: club.name,
        bookTitle: selectedBook.t,
        bookAuthor: selectedBook.a || '',
        coverUrl: selectedBook.coverUrl || null,
        url: `${publicOrigin()}/clubs/${clubId}`,
      });
    }
    go('session-detail', { sessionId: data.id });
  }

  return (
    <>
      <Breadcrumb
        label={t('common.breadcrumb')}
        items={[
          { key: 'clubs', node: <button type="button" onClick={() => go('book-clubs')}>{t('clubs.createBreadcrumb')}</button> },
          club && { key: 'club', node: <button type="button" onClick={() => go('book-club-detail', { clubId })}>{club.name}</button> },
          { key: 'here', node: t('sessions.breadcrumbNew') },
        ]}
      />
      <div className="page-head">
        <h1 className="page-head__title">{tNode('sessions.createPageTitle')}</h1>
      </div>

      <div className="session-form">
        <div>
          <label className="field-label">{t('sessions.fieldBook')}</label>
          {selectedBook ? (
            <div className="session-form__book-row">
              <BookThumb book={selectedBook} size={32} />
              <div className="session-form__book-wrap">
                <div className="session-form__book-title">{selectedBook.t}</div>
                {selectedBook.a && <div className="session-form__book-author">{selectedBook.a}</div>}
              </div>
              <button className="li-action" onClick={() => { setSelectedBook(null); setBookQuery(''); setBookResults([]); }}>{t('sessions.changeBook')}</button>
            </div>
          ) : (
            <div className="session-form__dropdown">
              <input className="input" placeholder={t('sessions.fieldBookPlaceholder')} value={bookQuery} onChange={(e) => { setBookQuery(e.target.value); searchBooks(e.target.value); }} autoFocus />
              {(bookResults.length > 0 || searching) && (
                <div className="session-form__search-results">
                  {searching && <div className="ldetail-empty">{t('sessions.searching')}</div>}
                  {bookResults.map((b, i) => (
                    <div key={b.bookId || i} className="ldetail-pick-row"
                      onClick={() => { setSelectedBook(b); setBookResults([]); setBookQuery(''); }}
                      onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(176,140,63,0.06)'}
                      onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                    >
                      <BookThumb book={b} size={28} />
                      <div>
                        <div className="ldetail-pick-title">{b.t}</div>
                        {b.a && <div className="ldetail-pick-author">{b.a}</div>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="db-stats-grid">
          <div>
            <label className="field-label">{t('sessions.fieldStarts')}</label>
            <input type="date" className="input" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
          </div>
          <div>
            <label className="field-label">{t('sessions.fieldEnds')}</label>
            <input type="date" className="input" value={endsAt} min={startsAt} onChange={(e) => setEndsAt(e.target.value)} />
          </div>
        </div>

        <div>
          <label className="field-label">
            {t('sessions.fieldNotes')}{' '}
            <span className="club-form__optional">{t('sessions.fieldNotesOptional')}</span>
          </label>
          <textarea className="textarea" placeholder={t('sessions.fieldNotesPlaceholder')} value={adminNotes} onChange={(e) => setAdminNotes(e.target.value)} rows={4} />
        </div>

        <div className="club-form__actions">
          <button className="btn-secondary" onClick={() => go('book-club-detail', { clubId })}>{t('sessions.cancel')}</button>
          <button className="btn-primary" onClick={handleSubmit} disabled={!selectedBook || !startsAt || !endsAt || saving}>
            {saving ? t('sessions.creating') : t('sessions.createButton')}
          </button>
        </div>
      </div>
    </>
  );
}
