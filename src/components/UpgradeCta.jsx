// src/components/UpgradeCta.jsx — v0.80
//
// Every "Upgrade" / "See Pro" button in one place, because the store apps may
// not have one. Apple and Google require their own billing for subscriptions
// bought in an app, and outside the US/EU the app may not point readers to the
// website to pay either (apps/mobile/README.md → "Pro in the apps").
//
//   Web:  the button, routed to Profile → Subscription as before (v0.43.1).
//   Apps: a quiet "✦ Part of Pro" note — no price, no link, nothing to tap.
//
// Pro bought on the web still unlocks everything in the apps.

import { useT } from '../contexts/I18nContext';
import { useProLimits } from '../hooks/useProLimits';
import { CAN_SELL_PRO } from '../lib/native/platform';

/**
 * @param {{ className?: string, children: React.ReactNode }} props
 *   className — the button's classes on the web (the note has its own)
 *   children  — the button's label on the web
 */
export default function UpgradeCta({ className = 'btn-primary btn--sm', children }) {
  const t = useT();
  const { goUpgrade } = useProLimits();

  if (!CAN_SELL_PRO) {
    return <span className="pro-only-note">✦ {t('pro.partOfPro')}</span>;
  }
  return (
    <button type="button" className={className} onClick={goUpgrade}>
      {children}
    </button>
  );
}
