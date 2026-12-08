// src/views/Changelog.jsx — v0.46
//
// Public, indexable changelog (docs/specs/feature-discovery-v1-spec.md, Move 3).
// The same bilingual content as the ReleaseNotesModal, but on its own crawlable
// route (/changelog) with real per-version headings — an SEO asset that
// captures product- and feature-name searches, rather than a modal buried in
// About. No login required; reads straight from releases.js.

import { useRouter } from '../contexts/RouterContext';
import { useI18n, useT } from '../contexts/I18nContext';
import { publishedReleases, CURRENT_VERSION } from '../data/releases';
import Breadcrumb from '../components/Breadcrumb';
import { parseIsoDate } from '../lib/util/dates';

export default function Changelog() {
  const { go } = useRouter();
  const { lang } = useI18n();
  const t = useT();
  const isSpanish = lang === 'es';
  const releases = publishedReleases();

  // v0.78 (design.md, Phase 8): the changelog is a log. One dated row per
  // release; the newest three open, the rest behind their title (it was
  // every release expanded, some 25,000px of page).
  const OPEN = 3;
  const fmt = (d) => parseIsoDate(d)?.toLocaleDateString(lang, { day: 'numeric', month: 'short', year: 'numeric' }) || '';

  return (
    <div className="container changelog-page">
      <Breadcrumb
        label={t('common.breadcrumb')}
        items={[
          { key: 'home', node: <button type="button" onClick={() => go('dashboard')}>{t('changelog.breadcrumb')}</button> },
          { key: 'here', node: t('changelog.eyebrow') },
        ]}
      />
      <div className="page-head">
        <h1 className="page-head__title">{t('changelog.pageTitle')}</h1>
        <p className="page-head__lead">{t('changelog.subtitle')}</p>
      </div>

      <ol className="changelog-log">
        {releases.map((r, i) => {
          const title = isSpanish ? r.titleEs : r.titleEn;
          const body = isSpanish ? r.bodyEs : r.bodyEn;
          const isCurrent = r.version === CURRENT_VERSION;
          const head = (
            <span className="changelog-log__head">
              <span className="changelog-log__date">{fmt(r.date)}</span>
              <span className="changelog-log__title">
                {title}
                <span className="changelog-log__version">
                  {r.version}{isCurrent ? `, ${t('releaseNotes.currentBadge')}` : ''}
                </span>
              </span>
            </span>
          );
          const list = (
            <ul className="changelog-log__body">
              {body.map((line, j) => <li key={j}>{line}</li>)}
            </ul>
          );
          return (
            <li key={r.version} className="changelog-log__item">
              {i < OPEN ? <>{head}{list}</> : (
                <details>
                  <summary>{head}</summary>
                  {list}
                </details>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
