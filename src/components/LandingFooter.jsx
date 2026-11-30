// src/components/LandingFooter.jsx
// Footer for the Landing page and for legal pages viewed signed-out.
// Includes the ES/EN language dropdown called for in the landing guideline —
// copy still lives in the same src/i18n/*.json catalogs as the rest of the
// app, just under the `landing` key, so translators edit one place.
import { useState, useRef } from 'react';
import { RouteLink } from '../contexts/RouterContext';
import { useI18n } from '../contexts/I18nContext';
import { useClickOutside } from '../hooks/useClickOutside';

const LANGS = [
  { code: 'en', label: 'English' },
  { code: 'es', label: 'Español' },
];

export default function LandingFooter() {
  const { lang, setLang, t } = useI18n();
  const year = new Date().getFullYear();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useClickOutside(ref, () => setOpen(false));

  const legalLinks = [
    { label: t('footer.privacy') || 'Privacy Policy', route: 'privacy' },
    { label: t('footer.terms') || 'Terms of Service', route: 'terms' },
    { label: t('footer.refund') || 'Refund Policy', route: 'refund' },
    { label: t('footer.sitemap') || 'Sitemap', route: 'sitemap' },
    { label: t('footer.about') || 'About', route: 'about' },
    // The logged-out footer especially: this is the footer a crawler sees on
    // the homepage, and /genres is the page it should reach from there.
    { label: t('footer.genres') || 'Browse by genre', route: 'genres-index' },
  ];

  const current = LANGS.find((l) => l.code === lang) || LANGS[0];

  return (
    <footer className="lp-footer" role="contentinfo">
      <div className="lp-footer__inner">
        <div className="lp-footer__brand">
          <span className="lp-footer__wordmark">The <span>Books</span> Oracle</span>
          <p className="lp-footer__tagline">{t('footer.tagline')}</p>
        </div>

        <div className="lp-footer__links">
          {/* v0.75 — real links. These were <button onClick={go}>, so the
              footer a crawler sees on every signed-out page (7k book pages
              included) linked to nothing: /sitemap and /genres were reachable
              only from the sitemap file itself. RouteLink keeps in-app
              navigation and lets cmd-click open a tab. */}
          {legalLinks.map(({ label, route }) => (
            <RouteLink key={route} to={route} className="lp-footer__link">{label}</RouteLink>
          ))}
        </div>

        <div className="lp-footer__lang" ref={ref}>
          <button
            className="lp-footer__lang-trigger"
            onClick={() => setOpen((v) => !v)}
            aria-haspopup="listbox"
            aria-expanded={open}
          >
            🌐 {current.label}
          </button>
          {open && (
            <div className="lp-footer__lang-menu" role="listbox">
              {LANGS.map((l) => (
                <button
                  key={l.code}
                  role="option"
                  aria-selected={l.code === lang}
                  className={`lp-footer__lang-option${l.code === lang ? ' is-active' : ''}`}
                  onClick={() => { setLang(l.code); setOpen(false); }}
                >
                  {l.label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="lp-footer__bar">
        <span>{t('footer.copyright', { year })}</span>
      </div>
    </footer>
  );
}
