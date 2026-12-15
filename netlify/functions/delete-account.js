// netlify/functions/delete-account.js — v0.80
//
// Deletes the signed-in reader's account and everything in it. Google Play and
// the App Store both require apps that create accounts to delete them from
// inside the app; this is that, and the website uses it too
// (Profile → Account → Delete account).
//
// Order matters:
//   1. A live Paddle subscription is cancelled immediately first, so no one is
//      billed for an account that no longer exists. If that fails, nothing is
//      deleted and the reader is told to try again.
//   2. The auth user is deleted with the admin API. Every table that holds the
//      reader's rows references auth.users (or profiles) ON DELETE CASCADE, and
//      shared rows they only touched (a book they verified, a join request they
//      resolved) are ON DELETE SET NULL — see
//      supabase/migrations/20261215130000_account_deletion_fk.sql.
//
// Both steps are awaited before returning (a Netlify function's work stops at
// the response).
//
// Env: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, PADDLE_API_KEY (only if the
// reader has a subscription)

import { corsHeaders, bearerToken, verifySupabaseJwt } from './_shared/auth.js';
import { paddleFetch } from './_shared/paddle.js';
import { billingConfigured, getBillingBy } from './_shared/billing.js';

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

/** Paddle statuses that still bill or can resume billing. */
const LIVE_STATUSES = new Set(['active', 'trialing', 'past_due', 'paused']);

/**
 * Cancel the reader's Paddle subscription, if they have a live one.
 * @returns {Promise<{ ok: boolean, detail?: string }>}
 */
async function cancelLiveSubscription(userId) {
  const row = await getBillingBy('user_id', userId);
  const subscriptionId = row?.billing_provider === 'paddle' ? row.billing_subscription_id : null;
  if (!subscriptionId) return { ok: true };
  if (!process.env.PADDLE_API_KEY) return { ok: false, detail: 'PADDLE_API_KEY missing' };

  const id = encodeURIComponent(subscriptionId);
  const sub = await paddleFetch(`/subscriptions/${id}`);
  if (sub.status === 404) return { ok: true }; // nothing left to cancel
  if (!sub.ok) return { ok: false, detail: `lookup HTTP ${sub.status}` };
  if (!LIVE_STATUSES.has(sub.data?.status)) return { ok: true };

  const cancel = await paddleFetch(`/subscriptions/${id}/cancel`, {
    method: 'POST',
    body: { effective_from: 'immediately' },
  });
  return cancel.ok ? { ok: true } : { ok: false, detail: `cancel HTTP ${cancel.status}` };
}

/** Delete the auth user; the database cascades the rest. */
async function deleteAuthUser(userId) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
    method: 'DELETE',
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
  });
  if (res.ok || res.status === 404) return { ok: true };
  return { ok: false, detail: `HTTP ${res.status} ${(await res.text()).slice(0, 300)}` };
}

export async function handler(event) {
  const CORS = corsHeaders(event);
  const json = (statusCode, data) => ({
    statusCode,
    headers: { ...CORS, 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });

  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: CORS, body: '' };
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });
  if (!SUPABASE_URL || !SERVICE_KEY || !billingConfigured()) return json(500, { error: 'Server misconfigured' });

  const user = await verifySupabaseJwt(bearerToken(event));
  if (!user) return json(401, { error: 'unauthenticated' });

  try {
    const billing = await cancelLiveSubscription(user.userId);
    if (!billing.ok) {
      console.error(`delete-account: could not cancel subscription for ${user.userId}: ${billing.detail}`);
      return json(502, { error: 'Could not cancel the subscription first.', code: 'billing_cancel_failed' });
    }

    const removed = await deleteAuthUser(user.userId);
    if (!removed.ok) {
      console.error(`delete-account: auth delete failed for ${user.userId}: ${removed.detail}`);
      return json(502, { error: 'Could not delete the account.', code: 'delete_failed' });
    }

    console.log(`delete-account: deleted ${user.userId}`);
    return json(200, { deleted: true });
  } catch (e) {
    console.error('delete-account: error', String(e));
    return json(502, { error: 'Could not delete the account.', code: 'delete_failed' });
  }
}
