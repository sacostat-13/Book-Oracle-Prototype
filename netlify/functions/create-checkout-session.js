// netlify/functions/create-checkout-session.js
// Paddle checkout (v0.76, replaces Lemon Squeezy).
//
// The server creates the Paddle transaction and the client only opens it
// (Paddle.Checkout.open({ transactionId })). Keeping creation server-side
// keeps the same guarantees the LS version had:
//   - the price comes from an allowlist (monthly | annual), never the client;
//   - user_id in custom_data comes from the VERIFIED Supabase session, so
//     nobody can attach another reader's id to their own payment;
//   - a reader who is already Pro can't start a second subscription.
//
// The Paddle customer is found-or-created by the reader's email and its id is
// stored in profile_billing up front, so the webhook can still match the
// reader if an event ever arrives without custom_data.
//
// Env: PADDLE_API_KEY, PADDLE_PRICE_ID_MONTHLY (or PADDLE_PRICE_ID),
//      PADDLE_PRICE_ID_ANNUAL (optional), SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY

import { corsHeaders, bearerToken, verifySupabaseJwt } from './_shared/auth.js';
import { paddleFetch, priceIdFor, paddleStatusToAppStatus } from './_shared/paddle.js';
import { billingConfigured, getBillingBy, upsertBilling, getSubscriptionStatus, setSubscriptionStatus } from './_shared/billing.js';

async function findOrCreateCustomer(email, userId) {
  const found = await paddleFetch(`/customers?email=${encodeURIComponent(email)}`);
  if (found.ok && Array.isArray(found.data) && found.data[0]?.id) return found.data[0].id;

  const created = await paddleFetch('/customers', {
    method: 'POST',
    body: { email, custom_data: { user_id: userId } },
  });
  if (created.ok && created.data?.id) return created.data.id;

  console.error('create-checkout-session: customer create failed', created.status, JSON.stringify(created.error || {}).slice(0, 500));
  return null;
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

  // Monthly is the default and the headline; annual exists only once its
  // price id is configured. Allowlisted, never echoed.
  let requested = {};
  try { requested = JSON.parse(event.body || '{}'); } catch { requested = {}; }
  const plan = requested?.plan === 'annual' ? 'annual' : 'monthly';
  const priceId = priceIdFor(plan);

  if (!process.env.PADDLE_API_KEY || !billingConfigured()) {
    console.error('create-checkout-session: missing PADDLE_API_KEY or Supabase service env');
    return json(500, { error: 'Server misconfigured' });
  }
  if (!priceId) {
    if (plan === 'annual') return json(400, { error: 'Annual billing is not available.', code: 'annual_unavailable' });
    console.error('create-checkout-session: PADDLE_PRICE_ID_MONTHLY is not set');
    return json(500, { error: 'Server misconfigured' });
  }

  const jwt = bearerToken(event);
  if (!jwt) return json(401, { error: 'unauthenticated' });
  const user = await verifySupabaseJwt(jwt);
  if (!user) return json(401, { error: 'invalid_token' });
  const { userId, email } = user;
  if (!email) return json(400, { error: 'This account has no email address.', code: 'no_email' });

  // v0.43.2 rule, kept: refuse a second subscription for a reader who is already Pro.
  try {
    if ((await getSubscriptionStatus(userId)) === 'active') {
      return json(409, { error: 'You already have an active subscription.', code: 'already_subscribed' });
    }
  } catch (e) {
    // A status-lookup hiccup shouldn't block a legitimate checkout.
    console.warn('create-checkout-session: status check failed, continuing', e?.message);
  }

  const customerId = await findOrCreateCustomer(email, userId);
  if (!customerId) return json(502, { error: 'Checkout is temporarily unavailable. Please try again later.' });

  // Ask Paddle, not just our own row, whether this customer already pays.
  // Found in the v0.76 live test: the webhook hadn't landed, the profile still
  // said Free, and Upgrade offered a second subscription. If Paddle has a live
  // one, record it, set the tier, and refuse the new checkout. This also heals
  // the account when a webhook is lost.
  const live = await paddleFetch(
    `/subscriptions?customer_id=${encodeURIComponent(customerId)}&status=active,trialing,past_due,paused`,
  );
  if (live.ok && Array.isArray(live.data) && live.data.length) {
    const sub = live.data[0];
    const status = paddleStatusToAppStatus(sub.status) || 'active';
    try {
      await upsertBilling(userId, {
        billing_provider: 'paddle',
        billing_customer_id: customerId,
        billing_subscription_id: sub.id,
      });
      await setSubscriptionStatus(userId, status);
      console.warn(`create-checkout-session: user ${userId} already has ${sub.id} (${sub.status}) in Paddle; tier set to ${status} (webhook missed?)`);
    } catch (e) {
      console.error('create-checkout-session: could not record existing subscription', e?.message);
    }
    return json(409, { error: 'You already have an active subscription.', code: 'already_subscribed' });
  }
  if (!live.ok) {
    console.warn(`create-checkout-session: existing-subscription check failed (HTTP ${live.status}), continuing`, JSON.stringify(live.error || {}).slice(0, 300));
  }

  // Remember the customer now. A row left over from Lemon Squeezy loses its
  // LS subscription id: that id means nothing to Paddle.
  try {
    const existing = await getBillingBy('user_id', userId);
    await upsertBilling(userId, {
      billing_provider: 'paddle',
      billing_customer_id: customerId,
      ...(existing && existing.billing_provider !== 'paddle' && { billing_subscription_id: null }),
    });
  } catch (e) {
    console.warn('create-checkout-session: could not store customer id, continuing', e?.message);
  }

  const txn = await paddleFetch('/transactions', {
    method: 'POST',
    body: {
      items: [{ price_id: priceId, quantity: 1 }],
      customer_id: customerId,
      custom_data: { user_id: userId },
      collection_mode: 'automatic',
    },
  });

  if (!txn.ok || !txn.data?.id) {
    // Most likely a stale price id (archived/deleted, or from the other
    // environment) or a missing default payment link in Paddle → Checkout
    // settings. Both are config problems: log loudly, toast cleanly.
    console.error(`create-checkout-session: transaction create failed (HTTP ${txn.status})`, JSON.stringify(txn.error || {}).slice(0, 800));
    return json(502, { error: 'Checkout is temporarily unavailable. Please try again later.' });
  }

  return json(200, { transactionId: txn.data.id });
}
