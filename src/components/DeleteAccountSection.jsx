// src/components/DeleteAccountSection.jsx — v0.80
//
// Profile → Account → Delete account. Deletes the account itself, not just its
// contents ("Reset profile" keeps the account and empties it). Required by
// Google Play and the App Store for apps that create accounts, and offered on
// the website the same way.
//
// The server cancels a live Pro subscription first (netlify/functions/
// delete-account.js), so the confirmation says so rather than asking the
// reader to cancel somewhere else.

import { useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { useRouter } from '../contexts/RouterContext';
import { useConfirm } from './primitives/ConfirmDialog';
import { supabase } from '../lib/api/supabase';
import { functionUrl } from '../lib/native/platform';

/** POST to delete-account with the reader's token. Resolves { ok, code }. */
async function requestAccountDeletion() {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) return { ok: false, code: 'unauthenticated' };
  const res = await fetch(functionUrl('delete-account'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
  });
  const json = await res.json().catch(() => ({}));
  return { ok: res.ok && json.deleted === true, code: json.code || null };
}

export default function DeleteAccountSection({ showToast, t }) {
  const { signOut } = useAuth();
  const { go } = useRouter();
  const confirm = useConfirm();
  const [busy, setBusy] = useState(false);

  async function handleDelete() {
    const ok = await confirm({
      message: t('profile.confirmDeleteAccount'),
      confirmLabel: t('profile.deleteAccount'),
      danger: true,
    });
    if (!ok) return;

    setBusy(true);
    const result = await requestAccountDeletion();
    setBusy(false);
    if (!result.ok) {
      showToast(t(result.code === 'billing_cancel_failed'
        ? 'profile.deleteAccountBillingFailed'
        : 'profile.deleteAccountFailed'), true);
      return;
    }
    // The user no longer exists, so the refresh token is dead too; signOut
    // only clears the local session.
    await signOut().catch(() => {});
    showToast(t('profile.deleteAccountDone'));
    go('dashboard');
  }

  return (
    <div className="pf-section">
      <p className="pf-section__hint">{t('profile.deleteAccountHint')}</p>
      <button className="btn-danger" onClick={handleDelete} disabled={busy}>
        {busy ? t('profile.deletingAccount') : t('profile.deleteAccount')}
      </button>
    </div>
  );
}
