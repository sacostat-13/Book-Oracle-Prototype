import { useEffect } from 'react';
import { useRouter } from '../contexts/RouterContext';
import { useT, useTNode } from '../contexts/I18nContext';
import Breadcrumb from '../components/Breadcrumb';
import { CAN_SELL_PRO } from '../lib/native/platform';

// Reusable section heading + body block, styled to match Profile.jsx voice
function Section({ title, children }) {
  return (
    <section className="about-section">
      <h2 className="about-section__title">{title}</h2>
      {children}
    </section>
  );
}

function Paragraph({ children }) {
  return (
    <p className="about-section__body">
      {children}
    </p>
  );
}

function VersionEntry({ title, body }) {
  return (
    <div className="about-version">
      <div className="about-version__title">{title}</div>
      <div className="about-section__body">{body}</div>
    </div>
  );
}

// A feature block (Wishlist, Library, Oracle, etc). Dedicated classes —
// not .session-prompt — so this page's typography can't drift when that
// component changes for its real home in club session discussions.
function Feature({ title, children }) {
  return (
    <div className="about-feature">
      <div className="about-feature__title">{title}</div>
      <div className="about-feature__body">{children}</div>
    </div>
  );
}

// A labeled sub-point inside a Feature (Oracle's "By genres" / "By similar
// books"). Dedicated — not .plan-step-eyebrow, a wizard-step spacing
// utility from PlanCreate that doesn't belong here.
function FeatureSub({ label, children }) {
  return (
    <div className="about-feature__sub">
      <div className="about-feature__sub-label">{label}</div>
      <div className="about-feature__sub-body">{children}</div>
    </div>
  );
}

function RoadmapTier({ heading, items }) {
  return (
    <div className="about-roadmap-tier">
      <div className="about-roadmap-tier__heading">{heading}</div>
      {items.map(({ title, body }, i) => (
        <div key={i} className="about-roadmap-item">
          <div className="about-roadmap-item__title">{title}</div>
          <div className="about-roadmap-item__body">{body}</div>
        </div>
      ))}
    </div>
  );
}

export default function About() {
  const { go, route } = useRouter();
  const t = useT();
  const tNode = useTNode();

  // Deep-link support: #about&pricing scrolls to the pricing section.
  useEffect(() => {
    const anchor = route.params?.anchor;
    if (!anchor) return;
    // Wait a tick for the page to render before scrolling.
    const id = setTimeout(() => {
      const el = document.getElementById(anchor);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
    return () => clearTimeout(id);
  }, [route.params?.anchor]);

  return (
    <>
      <div className="page-head">
        <Breadcrumb
          label={t('common.breadcrumb')}
          items={[
            { key: 'home', node: <button type="button" onClick={() => go('dashboard')}>{t('about.breadcrumb')}</button> },
            { key: 'here', node: t('about.eyebrow') },
          ]}
        />
        {/* Was `t('about.eyebrow', { accent: … })`, which was wrong three ways:
            it used the eyebrow string ("About") as the title template, that
            string has no {accent} placeholder so the value was dropped, and
            `t()` stringifies element vars anyway. The heading rendered as the
            bare word "About". `about.pageTitle` already carries the full
            phrase with its own <em class="accent"> markup. */}
        <h1 className="page-head__title">
          {tNode('about.pageTitle')}
        </h1>
        <p className="page-head__lead">{t('about.subtitle')}</p>
      </div>

      <div className="about-container">
        <Section title={t('about.originHeading')}>
          <Paragraph>{t('about.originBody1')}</Paragraph>
          <Paragraph>{t('about.originBody2')}</Paragraph>
          <Paragraph>{t('about.originBody3')}</Paragraph>
        </Section>

        <Section title={t('about.evolutionHeading')}>
          <VersionEntry
            title={t('about.evolutionItem1Title')}
            body={t('about.evolutionItem1Body')}
          />
          <VersionEntry
            title={t('about.evolutionItem2Title')}
            body={t('about.evolutionItem2Body')}
          />
          <VersionEntry
            title={t('about.evolutionItem3Title')}
            body={t('about.evolutionItem3Body')}
          />
        </Section>

        <Section title={t('about.featuresHeading')}>
          <Paragraph>{t('about.featuresIntro')}</Paragraph>

          <Feature title={t('about.featureWishlistTitle')}>
            {t('about.featureWishlistBody')}
          </Feature>

          <Feature title={t('about.featureLibraryTitle')}>
            {t('about.featureLibraryBody')}
          </Feature>

          <Feature title={t('about.featureReadNextTitle')}>
            {t('about.featureReadNextBody')}
          </Feature>

          <Feature title={t('about.featureCurrentlyReadingTitle')}>
            {t('about.featureCurrentlyReadingBody')}
          </Feature>

          <Feature title={t('about.featureStacksTitle')}>
            {t('about.featureStacksBody')}
          </Feature>

          <Feature title={t('about.featureOracleTitle')}>
            {t('about.featureOracleBody')}
            <FeatureSub label={t('about.featureOracleCategoriesTitle')}>
              {t('about.featureOracleCategoriesBody')}
            </FeatureSub>
            <FeatureSub label={t('about.featureOracleSimilarTitle')}>
              {t('about.featureOracleSimilarBody')}
            </FeatureSub>
            <p className="about-feature__body" style={{ marginTop: 'var(--ro-space-4)' }}>
              {t('about.featureOracleModes')}
            </p>
          </Feature>

          <Feature title={t('about.featurePlansTitle')}>
            {t('about.featurePlansBody')}
          </Feature>

          <Feature title={t('about.featureListsTitle')}>
            {t('about.featureListsBody')}
          </Feature>

          <Feature title={t('about.featureClubsTitle')}>
            {t('about.featureClubsBody')}
          </Feature>

          <Feature title={t('about.featureDiscussionTitle')}>
            {t('about.featureDiscussionBody')}
          </Feature>

          <Feature title={t('about.featureDashboardTitle')}>
            {t('about.featureDashboardBody')}
          </Feature>
        </Section>

        <Section title={t('about.roadmapHeading')}>
          <Paragraph>{t('about.roadmapBody')}</Paragraph>

          <RoadmapTier
            heading={t('about.roadmapTierNearHeading')}
            items={[
              { title: t('about.roadmapTierNear1Title'), body: t('about.roadmapTierNear1Body') },
              { title: t('about.roadmapTierNear2Title'), body: t('about.roadmapTierNear2Body') },
            ]}
          />

          <RoadmapTier
            heading={t('about.roadmapTierMedHeading')}
            items={[
              { title: t('about.roadmapTierMed1Title'), body: t('about.roadmapTierMed1Body') },
              { title: t('about.roadmapTierMed2Title'), body: t('about.roadmapTierMed2Body') },
            ]}
          />

          <RoadmapTier
            heading={t('about.roadmapTierFutureHeading')}
            items={[
              { title: t('about.roadmapTierFuture1Title'), body: t('about.roadmapTierFuture1Body') },
            ]}
          />
        </Section>

        <Section title={t('about.feedbackHeading')}>
          <Paragraph>{t('about.feedbackBody')}</Paragraph>
        </Section>

        {/* ── Pricing ──────────────────────────────────────────────────────
            v0.80: web only. The store apps may not show prices or point to
            the web checkout (CAN_SELL_PRO in src/lib/native/platform.js). */}
        {CAN_SELL_PRO && (
        <div id="pricing" style={{ scrollMarginTop: '5rem' }}>
          <Section title={t('about.pricingHeading')}>
            <div className="pf-overline pf-overline--gold">
              {t('about.pricingEyebrow')}
            </div>
            <div className="about-credits-grid">
              {/* Free */}
              <div className="about-credit-card">
                <div className="pf-overline">{t('about.pricingFreeTitle')}</div>
                <div className="pf-author-line">
                  <span className="pf-stat-value pf-stat-value--lg">{t('about.pricingFreePrice')}</span>
                  <span className="pf-author-count">{t('about.pricingFreePeriod')}</span>
                </div>
                <ul className="legal-list">
                  {['pricingFreeFeature1', 'pricingFreeFeature2', 'pricingFreeFeature3', 'pricingFreeFeature4', 'pricingFreeFeature5'].map((k) => (
                    <li key={k} className="legal-list__item">
                      {t(`about.${k}`)}
                    </li>
                  ))}
                </ul>
              </div>
              {/* Pro */}
              <div className="about-credit-card about-credit-card--gold">
                <div className="pf-overline pf-overline--gold">{t('about.pricingProTitle')}</div>
                <div className="pf-author-line">
                  <span className="pf-stat-value pf-stat-value--lg">{t('about.pricingProPrice')}</span>
                  <span className="pf-author-count">{t('about.pricingProPeriod')}</span>
                </div>
                <ul className="legal-list">
                  {['pricingProFeature1', 'pricingProFeature2', 'pricingProFeature6', 'pricingProFeature3', 'pricingProFeature4', 'pricingProFeature7', 'pricingProFeature5'].map((k) => (
                    <li key={k} className="legal-list__item">
                      {t(`about.${k}`)}
                    </li>
                  ))}
                </ul>
                <button className="btn-primary about-credit-card__cta" onClick={() => go('profile', { scrollTo: 'subscription' })}>
                  {t('about.pricingProCta')}
                </button>
              </div>
            </div>
            <div className="about-section__body about-pricing-note">
              {t('about.pricingNote')}
            </div>
          </Section>
        </div>
        )}

        {/* ── Legal ──────────────────────────────────────────────────────── */}
        <Section title={t('about.legalHeading')}>
          <div className="about-links">
            {[['privacy', t('about.privacyLink')], ['terms', t('about.termsLink')], ['refund', t('about.refundLink')]].map(([route, label]) => (
              <a key={route} onClick={() => go(route)} className="footer-link lv-hl">
                {label}
              </a>
            ))}
          </div>
        </Section>

        {/* v0.13: current version + "what's new" entry point. The footer
            keeps its own state for the modal; About stays simple. The
            content is fully bilingual via i18n, sourced from releases.js.
            v0.46: also link out to the public, indexable /changelog page. */}
        {/* v0.78: the version block repeated the changelog link below it. */}
        <div className="about-links">
          <a onClick={() => go('changelog')} className="footer-link lv-hl">
            {t('changelog.aboutLink')}
          </a>
        </div>
      </div>
    </>
  );
}
