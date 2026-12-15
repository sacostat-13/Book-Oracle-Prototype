// netlify/functions/paddle-webhook.js
// Receives Paddle Billing notifications and keeps profiles.subscription_status
// in step (v0.76, replaces lemon-squeezy-webhook.js).
//
// Register in Paddle → Developer tools → Notifications (or run
// `node scripts/paddle-setup.mjs --apply`):
//   URL:    https://www.thebooksoracle.com/.netlify/functions/paddle-webhook
//           (www: the bare domain redirects, and Paddle counts that as a failure)
//   Events: subscription.created, subscription.updated, subscription.activated,
//           subscription.canceled, subscription.past_due, subscription.paused,
//           subscription.resumed, subscription.trialing, transaction.completed
//
// Env: PADDLE_WEBHOOK_SECRET, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
//
// Who is this event about? In order:
//   1. data.custom_data.user_id — set server-side on the checkout transaction
//      and copied by Paddle onto the subscription it creates;
//   2. the profile_billing row holding this subscription id;
//   3. the profile_billing row holding this customer id (stored when checkout started).
//
// Ordering: Paddle doesn't guarantee delivery order. Each processed event's
// occurred_at is stored as billing_last_event_at, and anything older is skipped,
// so a late "past_due" can't overwrite a newer "active".
//
// Responses: 2xx means "done, don't resend". A failed database write returns
// 500 so Paddle retries (processing is idempotent). An event we can't tie to a
// reader returns 200 with a warning, since a retry can't fix that.

import { verifyPaddleSignature, paddleStatusToAppStatus, parseSignatureHeader } from './_shared/paddle.js';
import { billingConfigured, getBillingBy, upsertBilling, setSubscriptionStatus } from './_shared/billing.js';

const SUBSCRIPTION_EVENTS = new Set([
  'subscription.created',
  'subscription.updated',
  'subscription.activated',
  'subscription.canceled',
  'subscription.past_due',
  'subscription.paused',
  'subscription.resumed',
  'subscription.trialing',
]);

/** What this event says about the reader's subscription, or null if nothing. */
export function interpretEvent(payload) {
  const type = payload?.event_type;
  const data = payload?.data || {};

  if (SUBSCRIPTION_EVENTS.has(type)) {
    return {
      status: paddleStatusToAppStatus(data.status),
      subscriptionId: data.id || null,
      customerId: data.customer_id || null,
      userId: data.custom_data?.user_id || null,
    };
  }

  // A completed transaction that belongs to a subscription is a successful
  // payment: first charge or renewal. That means active, whatever came before.
  if (type === 'transaction.completed' && data.subscription_id) {
    return {
      status: 'active',
      subscriptionId: data.subscription_id,
      customerId: data.customer_id || null,
      userId: data.custom_data?.user_id || null,
    };
  }

  return null;
}

function rawBodyOf(event) {
  if (!event.body) return '';
  return event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body;
}

const ok = (body = { received: true }) => ({ statusCode: 200, body: JSON.stringify(body) });

export async function handler(event) {
  if (event.httpMethod !== 'POST') return { statusCode: 405, body: 'Method not allowed' };

  // Pasting into Netlify's UI easily brings quotes or a trailing space along;
  // either one breaks every signature.
  const secret = String(process.env.PADDLE_WEBHOOK_SECRET || '').trim().replace(/^["']|["']$/g, '').trim();
  if (!secret || !billingConfigured()) {
    console.error('paddle-webhook: missing PADDLE_WEBHOOK_SECRET or Supabase service env');
    return { statusCode: 500, body: 'Server misconfigured' };
  }

  const rawBody = rawBodyOf(event);
  const sigHeader = event.headers?.['paddle-signature'] || event.headers?.['Paddle-Signature'];
  if (!sigHeader) return { statusCode: 400, body: 'Missing Paddle-Signature header' };
  if (!verifyPaddleSignature(rawBody, sigHeader, secret)) {
    // Enough to tell a wrong secret from a mangled body or a stale replay.
    // Of the secret itself, only its length and last four characters.
    const { ts, h1 } = parseSignatureHeader(sigHeader);
    console.error('paddle-webhook: invalid signature', JSON.stringify({
      secretLooksLikePaddle: secret.startsWith('pdl_ntfset_'),
      secretLength: secret.length,
      secretTail: secret.slice(-4),
      signatureAgeSec: ts ? Math.round(Date.now() / 1000 - Number(ts)) : null,
      h1Count: h1.length,
      bodyBytes: Buffer.byteLength(rawBody, 'utf8'),
      base64: Boolean(event.isBase64Encoded),
    }));
    return { statusCode: 400, body: 'Invalid signature' };
  }

  let payload;
  try { payload = JSON.parse(rawBody); }
  catch { return { statusCode: 400, body: 'Invalid JSON' }; }

  const type = payload.event_type;
  const info = interpretEvent(payload);
  if (!info) {
    console.log(`paddle-webhook: ignored ${type}`);
    return ok();
  }

  try {
    // Resolve the reader.
    let row = null;
    let userId = info.userId;
    if (userId) {
      row = await getBillingBy('user_id', userId);
    } else {
      row = (await getBillingBy('billing_subscription_id', info.subscriptionId))
         || (await getBillingBy('billing_customer_id', info.customerId));
      userId = row?.user_id || null;
    }
    if (!userId) {
      console.warn(`paddle-webhook: ${type} for ${info.subscriptionId || info.customerId} matches no reader`);
      return ok({ received: true, warning: 'no user' });
    }

    // Out-of-order guard.
    const occurredAt = payload.occurred_at || new Date().toISOString();
    if (row?.billing_last_event_at && new Date(row.billing_last_event_at) > new Date(occurredAt)) {
      console.log(`paddle-webhook: skipped stale ${type} (${occurredAt}) for user ${userId}`);
      return ok({ received: true, skipped: 'stale' });
    }

    await upsertBilling(userId, {
      billing_provider: 'paddle',
      ...(info.customerId     && { billing_customer_id: info.customerId }),
      ...(info.subscriptionId && { billing_subscription_id: info.subscriptionId }),
      billing_last_event_at: occurredAt,
    });

    if (info.status) {
      await setSubscriptionStatus(userId, info.status);
      console.log(`paddle-webhook: ${type} → user ${userId} ${info.status}`);
    } else {
      console.log(`paddle-webhook: ${type} for user ${userId} carried an unmapped status; tier unchanged`);
    }
  } catch (e) {
    console.error('paddle-webhook: processing failed, asking Paddle to retry', e?.message || e);
    return { statusCode: 500, body: 'Processing failed' };
  }

  return ok();
}
