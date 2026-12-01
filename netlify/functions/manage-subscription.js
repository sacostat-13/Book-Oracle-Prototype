// netlify/functions/manage-subscription.js
// Returns a Paddle customer portal URL for the current reader (v0.76,
// replaces the Lemon Squeezy portal).
//
// Kept from earlier versions:
//   - v0.39: the JWT is verified against Supabase Auth; billing ids are read
//     from profile_billing (service role only); CORS is allowlisted.
//   - v0.43.1: no silent fallback page. The only correct destination is a
//     fresh, authenticated portal session; anything else is a toastable error.
//   - v0.58: `comped` (Pro with no billing) vs `no_subscription`, and a
//     permanent `subscription_missing` instead of a "try again" 502.
//
// Portal sessions are short-lived and authenticated, so one is created per
// click and never cached.
//
// Env: PADDLE_API_KEY, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY

import { corsHeaders, bearerToken, verifySupabaseJwt } from './_shared/auth.js';
import { paddleFetch } from './_shared/paddle.js';
import { billingConfigured, getBillingBy, getSubscriptionStatus } from './_shared/billing.js';

export async function handler(event) {
  const CORS = corsHeaders(event);
  const json = (statusCode, data) => ({
    statusCode,
    headers: { ...CORS, 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });

  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: CORS, body: '' };
  if (event.httpMethod !== 'POST') return json(405, { error: 'Method not allowed' });

  if (!process.env.PADDLE_API_KEY || !billingConfigured()) return json(500, { error: 'Server misconfigured' });

  const jwt = bearerToken(event);
  if (!jwt) return json(401, { error: 'unauthenticated' });
  const user = await verifySupabaseJwt(jwt);
  if (!user) return json(401, { error: 'invalid_token' });
  const userId = user.userId;

  let row = null;
  try { row = await getBillingBy('user_id', userId); }
  catch (e) { console.error('manage-subscription: billing lookup failed', e?.message); }

  // A Lemon Squeezy id left from before the switch can't open a Paddle portal.
  if (row?.billing_subscription_id && row.billing_provider !== 'paddle') {
    console.warn(`manage-subscription: user ${userId} holds a ${row.billing_provider} subscription id`);
    return json(404, {
      error: 'The subscription on file could not be found. It may have been cancelled or created in test mode.',
      code: 'subscription_missing',
    });
  }

  const subscriptionId = row?.billing_subscription_id || null;
  if (!subscriptionId) {
    let isPro = false;
    try { isPro = (await getSubscriptionStatus(userId)) === 'active'; }
    catch (e) { console.error('manage-subscription: tier lookup failed', e?.message); }
    console.warn(`manage-subscription: no subscription on file for user ${userId} (tier ${isPro ? 'active' : 'free'})`);
    return json(404, {
      error: isPro ? 'This account has Pro access with no billing attached.' : 'No subscription found for this account.',
      code: isPro ? 'comped' : 'no_subscription',
    });
  }

  try {
    // The customer id is normally stored at checkout; fetch it from the
    // subscription if it isn't. That fetch also tells us if the id is dead.
    let customerId = row.billing_customer_id || null;
    if (!customerId) {
      const sub = await paddleFetch(`/subscriptions/${encodeURIComponent(subscriptionId)}`);
      if (sub.status === 404) {
        return json(404, { error: 'The subscription on file could not be found.', code: 'subscription_missing' });
      }
      customerId = sub.data?.customer_id || null;
    }
    if (!customerId) {
      return json(502, { error: 'Could not open the billing portal. Please try again shortly.', code: 'portal_unavailable' });
    }

    const session = await paddleFetch(`/customers/${encodeURIComponent(customerId)}/portal-sessions`, {
      method: 'POST',
      body: { subscription_ids: [subscriptionId] },
    });

    if (!session.ok) {
      console.error(`manage-subscription: portal session failed (HTTP ${session.status})`, JSON.stringify(session.error || {}).slice(0, 500));
      // 404/400 here mean the ids don't exist for this key — permanent, not an outage.
      if (session.status === 404 || session.status === 400) {
        return json(404, { error: 'The subscription on file could not be found.', code: 'subscription_missing' });
      }
      return json(502, { error: 'Could not open the billing portal. Please try again shortly.', code: 'portal_unavailable' });
    }

    const url = session.data?.urls?.general?.overview;
    if (!url) {
      console.error('manage-subscription: portal session has no overview URL');
      return json(502, { error: 'Could not open the billing portal. Please try again shortly.', code: 'portal_unavailable' });
    }
    return json(200, { url });
  } catch (e) {
    console.error('manage-subscription: error', String(e));
    return json(502, { error: 'Could not open the billing portal. Please try again shortly.', code: 'portal_unavailable' });
  }
}
