// netlify/functions/_shared/paddle.js
// Paddle Billing helpers shared by create-checkout-session, manage-subscription
// and paddle-webhook (v0.76, replaces Lemon Squeezy).
//
// The environment follows the API key. Paddle sandbox keys start `pdl_sdbx_`,
// live keys `pdl_live_`. Deriving the API host from the key means a sandbox key
// can never be sent to the live API (or the reverse) because two env vars
// disagreed — the same class of mismatch that produced the LS "test-mode
// subscription seen through a live key" 404s handled in v0.58.
//
// Required env vars (server):
//   PADDLE_API_KEY          — Paddle → Developer tools → Authentication
//   PADDLE_WEBHOOK_SECRET   — the notification destination's secret key
//   PADDLE_PRICE_ID_MONTHLY — pri_… for $5.99/month (PADDLE_PRICE_ID accepted as a fallback)
//   PADDLE_PRICE_ID_ANNUAL  — optional; unset = no annual option
//
// Files in _shared/ are bundled into importing functions, not deployed as endpoints.

import { createHmac, timingSafeEqual } from 'node:crypto';

export function paddleApiBase(apiKey = process.env.PADDLE_API_KEY) {
  return String(apiKey || '').startsWith('pdl_sdbx_')
    ? 'https://sandbox-api.paddle.com'
    : 'https://api.paddle.com';
}

export function priceIdFor(plan) {
  return plan === 'annual'
    ? process.env.PADDLE_PRICE_ID_ANNUAL || null
    : process.env.PADDLE_PRICE_ID_MONTHLY || process.env.PADDLE_PRICE_ID || null;
}

/**
 * Thin wrapper over the Paddle API. Never throws on an HTTP error: returns
 * { ok, status, data, error } so callers decide what a 404 means.
 */
export async function paddleFetch(path, { method = 'GET', body, apiKey = process.env.PADDLE_API_KEY } = {}) {
  const res = await fetch(paddleApiBase(apiKey) + path, {
    method,
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try { json = await res.json(); } catch { json = null; }
  return { ok: res.ok, status: res.status, data: json?.data ?? null, error: json?.error ?? null };
}

/** `ts=1671552777;h1=abc…[;h1=def…]` → { ts, h1: [...] }. Several h1 values appear while a secret is being rotated. */
export function parseSignatureHeader(header) {
  const out = { ts: null, h1: [] };
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k === 'ts') out.ts = v;
    else if (k === 'h1' && v) out.h1.push(v);
  }
  return out;
}

/**
 * Paddle signs `${ts}:${rawBody}` with HMAC-SHA256 using the destination's
 * secret key. The raw body must be the exact bytes received — never a
 * re-serialised JSON.parse result. A timestamp older than `toleranceSec`
 * is rejected so a captured request can't be replayed later.
 */
export function verifyPaddleSignature(rawBody, header, secret, { toleranceSec = 300, now = Date.now() } = {}) {
  try {
    const { ts, h1 } = parseSignatureHeader(header);
    if (!ts || h1.length === 0 || !secret) return false;
    const tsNum = Number(ts);
    if (!Number.isFinite(tsNum)) return false;
    if (Math.abs(now / 1000 - tsNum) > toleranceSec) return false;
    const expected = Buffer.from(
      createHmac('sha256', secret).update(`${ts}:${rawBody}`).digest('hex'),
      'utf8',
    );
    return h1.some((sig) => {
      const got = Buffer.from(sig, 'utf8');
      return got.length === expected.length && timingSafeEqual(got, expected);
    });
  } catch {
    return false;
  }
}

/**
 * Paddle subscription status → profiles.subscription_status.
 * Returns null for anything unrecognised: the caller leaves the tier alone
 * rather than guessing (the LS mapper defaulted to 'free', which is how a
 * successful payment once downgraded a reader — see v0.43.1).
 */
export function paddleStatusToAppStatus(status) {
  switch (status) {
    case 'active':
    case 'trialing':
      return 'active';
    case 'past_due':
    case 'paused':
      return 'past_due';
    case 'canceled':
      return 'cancelled';
    default:
      return null;
  }
}
