// src/views/BookClubCreate.jsx — v0.31
// v0.40: visibility (private/public), join_mode, max_members, mood tags.

import { useState } from 'react';
import { useData } from '../contexts/DataContext';
import { useClubs } from '../hooks/useClubs';
import { useRouter } from '../contexts/RouterContext';
import { useT, useTNode } from '../contexts/I18nContext';
// Was a local copy of the v0.38 onboarding taxonomy. Lifted to data/moods.js
// when Curated Lists became the third surface to need it — three hand-kept
// copies of the same list is how they stop matching.
import { MOODS, moodTitleKey } from '../data/moods';
import { useProLimits } from '../hooks/useProLimits';
import ProGate from '../components/ProGate';
import ChipToggleGroup from '../components/primitives/ChipToggleGroup';
import Breadcrumb from '../components/Breadcrumb';

export default function BookClubCreate() {
  const { state, showToast } = useData();
  const { createClub } = useClubs();
  const { go } = useRouter();
  const t = useT();
  const tNode = useTNode();
  // v0.72: Free readers own one club. The form is replaced rather than
  // disabled — filling it in only to be refused at the end is the worst order.
  const { canCreate } = useProLimits();
  const gated = !canCreate('clubs');

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [selectedGenreIds, setSelectedGenreIds] = useState([]);
  const [selectedMoods, setSelectedMoods] = useState([]);
  const [visibility, setVisibility] = useState('private');
  const [joinMode, setJoinMode] = useState('auto');
  const [maxMembers, setMaxMembers] = useState('');
  const [saving, setSaving] = useState(false);

  const genres = state.genres || [];
  const isPublic = visibility === 'public';

  async function handleSubmit() {
    if (!name.trim()) return;
    setSaving(true);
    const parsedMax = maxMembers.trim() ? Math.max(1, parseInt(maxMembers, 10) || 0) || null : null;
    const club = await createClub({
      name: name.trim(),
      description: description.trim() || undefined,
      genreIds: selectedGenreIds,
      moods: isPublic ? selectedMoods : [],
      visibility,
      joinMode: isPublic ? joinMode : 'auto',
      maxMembers: isPublic ? parsedMax : null,
    });
    setSaving(false);
    if (club) go('book-club-detail', { clubId: club.id });
    else showToast(t('clubs.createError'), true);
  }

  return (
    <>
      <Breadcrumb
        label={t('common.breadcrumb')}
        items={[
          { key: 'clubs', node: <button type="button" onClick={() => go('book-clubs')}>{t('clubs.createBreadcrumb')}</button> },
          { key: 'here', node: t('clubs.createNewBreadcrumb') },
        ]}
      />
      <div className="page-head">
        <h1 className="page-head__title">{tNode('clubs.createPageTitle')}</h1>
        <p className="club-form__desc">
          {t('clubs.createSubtitle')}
        </p>
      </div>

      {gated ? <ProGate feature="clubs" /> : (
      <div className="club-form">
        <div>
          <label className="field-label">{t('clubs.fieldName')}</label>
          <input
            className="input"
            placeholder={t('clubs.fieldNamePlaceholder')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleSubmit()}
            autoFocus maxLength={120}
          />
        </div>

        <div>
          <label className="field-label">
            {t('clubs.fieldDescription')}{' '}
            <span className="club-form__optional">({t('clubs.fieldOptional')})</span>
          </label>
          <textarea
            className="textarea"
            placeholder={t('clubs.fieldDescPlaceholder')}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
          />
        </div>

        {genres.length > 0 && (
          <div>
            <label className="field-label">
              {t('clubs.fieldGenres')}{' '}
              <span className="club-form__optional">({t('clubs.fieldOptional')})</span>
            </label>
            <ChipToggleGroup
              className="club-form__genre-row"
              label={t('clubs.fieldGenres')}
              options={genres.map((g) => ({ value: g.id, label: g.name }))}
              value={selectedGenreIds}
              onChange={setSelectedGenreIds}
            />
          </div>
        )}

        {/* v0.40: visibility — private (invite-only) vs public (discoverable) */}
        <div>
          <label className="field-label">{t('clubs.fieldVisibility')}</label>
          <div className="club-form__genre-row">
            <button
              type="button" onClick={() => setVisibility('private')}
              className={`chip${!isPublic ? ' chip--active' : ''}`}
            >
              {t('clubs.visibilityPrivate')}
            </button>
            <button
              type="button" onClick={() => setVisibility('public')}
              className={`chip${isPublic ? ' chip--active' : ''}`}
            >
              {t('clubs.visibilityPublic')}
            </button>
          </div>
          <p className="club-form__desc">
            {isPublic ? t('clubs.visibilityPublicHint') : t('clubs.visibilityPrivateHint')}
          </p>
        </div>

        {isPublic && (
          <>
            <div>
              <label className="field-label">{t('clubs.fieldJoinMode')}</label>
              <div className="club-form__genre-row">
                <button
                  type="button" onClick={() => setJoinMode('auto')}
                  className={`chip${joinMode === 'auto' ? ' chip--active' : ''}`}
                >
                  {t('clubs.joinModeAuto')}
                </button>
                <button
                  type="button" onClick={() => setJoinMode('approval')}
                  className={`chip${joinMode === 'approval' ? ' chip--active' : ''}`}
                >
                  {t('clubs.joinModeApproval')}
                </button>
              </div>
              <p className="club-form__desc">
                {joinMode === 'auto' ? t('clubs.joinModeAutoHint') : t('clubs.joinModeApprovalHint')}
              </p>
            </div>

            <div>
              <label className="field-label">
                {t('clubs.fieldMaxMembers')}{' '}
                <span className="club-form__optional">({t('clubs.fieldOptional')} — {t('clubs.maxMembersUnlimitedHint')})</span>
              </label>
              <input
                className="input"
                type="number" min="1" inputMode="numeric"
                placeholder={t('clubs.maxMembersPlaceholder')}
                value={maxMembers}
                onChange={(e) => setMaxMembers(e.target.value)}
              />
              <p className="club-form__desc">{t('clubs.maxMembersHint')}</p>
            </div>

            <div>
              <label className="field-label">
                {t('clubs.fieldMoods')}{' '}
                <span className="club-form__optional">({t('clubs.fieldOptional')})</span>
              </label>
              <ChipToggleGroup
                className="club-form__genre-row"
                label={t('clubs.fieldMoods')}
                options={MOODS.map((id) => ({ value: id, label: t(moodTitleKey(id)) }))}
                value={selectedMoods}
                onChange={setSelectedMoods}
              />
            </div>
          </>
        )}

        <div className="club-form__actions">
          <button className="btn-secondary" onClick={() => go('book-clubs')}>{t('clubs.cancel')}</button>
          <button className="btn-primary" onClick={handleSubmit} disabled={!name.trim() || saving}>
            {saving ? t('clubs.creating') : t('clubs.createButton')}
          </button>
        </div>
      </div>
      )}
    </>
  );
}
