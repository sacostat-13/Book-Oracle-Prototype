// src/views/Privacy.jsx — v0.37 · visit statistics + public Oracle teaser 2026-11-10
import { useRouter } from '../contexts/RouterContext';
import { useT, useTNode, useI18n } from '../contexts/I18nContext';
import Breadcrumb from '../components/Breadcrumb';

function S({ title, children }) {
  return (
    <div className="legal-section">
      <h2 className="legal-section__title">{title}</h2>
      <div className="legal-section__body">{children}</div>
    </div>
  );
}
function P({ children }) { return <p >{children}</p>; }

export default function Privacy() {
  const { go } = useRouter();
  const t = useT();
  const tNode = useTNode();

  return (
    <>
      <Breadcrumb
        label={t('common.breadcrumb')}
        items={[
          { key: 'about', node: <button type="button" onClick={() => go('about')}>{t('nav.about')}</button> },
          { key: 'here', node: t('privacy.breadcrumbs') },
        ]}
      />
      <div className="page-head">
        <h1 className="page-head__title">{tNode('privacy.title')}</h1>
        <p className="page-head__lead">{t('privacy.lastUpdated')}</p>
      </div>
      <div className="legal-page">
        <S title={t('privacy.whoWeAreTitle')}>
          <p>{tNode('privacy.whoWeArePara1')}</p>
        </S>
        <S title={tNode('privacy.whatDataWeCollectTitle')}>
          <p>{tNode('privacy.whatDataWeCollectPara1')}</p>
          <p> {tNode('privacy.whatDataWeCollectPara2')}</p>
          <p>{tNode('privacy.whatDataWeCollectPara3')}</p>
          <p> {tNode('privacy.whatDataWeCollectPara4')}</p >
          <p>{tNode('privacy.whatDataWeCollectPara5')}</p >
          {/* v0.58: recommendation history (schema_v45). Kept distinct from the
              usage-data paragraph above on purpose — that record holds no
              content, this one holds book titles, and collapsing them would
              contradict a promise already made to users. */}
          <p>{tNode('privacy.whatDataWeCollectPara6')}</p>
          {/* 2026-11-10: visitor funnel (src/lib/api/funnel.js). Every claim in
              this paragraph is enforced in code — keep them in step. */}
          <p>{tNode('privacy.whatDataWeCollectPara7')}</p>
          {/* v0.74: share tracking (src/lib/share/shareTracking.js, og-prerender
              unfurls). Every claim here is enforced in code — keep in step. */}
          <p>{tNode('privacy.whatDataWeCollectPara8')}</p>
        </S>
        <S title={t('privacy.whatDataWeDoNotCollectTitle')}>
          <p>{tNode('privacy.whatDataWeDoNotCollectPara1')}</p>
        </S>
        <S title={t('privacy.howDoWeUseYourDataTitle')}>
          <p>{tNode('privacy.howDoWeUseYourDataPara1')}</p>
          <p>{tNode('privacy.howDoWeUseYourDataPara2')}</p>
          {/* 2026-11-10: the book-page Oracle teaser (netlify/functions/book-teaser.js). */}
          <p>{tNode('privacy.howDoWeUseYourDataPara3')}</p>

        </S>
        <S title={t('privacy.dataStorageTitle')}>
          <p>{tNode('privacy.dataStoragePara1')}</p>
        </S>
        <S title={t('privacy.thirdPartyTitle')}>
          <p>{tNode('privacy.thirdPartyPara1')}</p>
        </S>
        <S title={t('privacy.yourRightsTitle')}>
          <p>{tNode('privacy.yourRightsPara1')}</p>
        </S>
        <S title={t('privacy.cookiesTitle')}>
          <p>{tNode('privacy.cookiesPara1')}</p>
        </S>
        <S title={t('privacy.childrenTitle')}>
          <p>{tNode('privacy.childrenPara1')}</p>
        </S>
        <S title={t('privacy.changesTitle')}>
          <p>{tNode('privacy.changesPara1')}</p>
        </S>
      </div>
    </>
  );
}
