// tests/paddle-billing.test.js — v0.76
//
// Lemon Squeezy → Paddle. Three kinds of check:
//   - webhook signatures: valid, tampered, replayed, rotated secrets;
//   - status mapping and which events change the tier (an unknown status must
//     never downgrade a reader — the v0.43.1 bug);
//   - nothing in the shipped code still points at Lemon Squeezy.

import { describe, it, expect } from 'vitest';
import { createHmac } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import {
  verifyPaddleSignature,
  parseSignatureHeader,
  paddleStatusToAppStatus,
  paddleApiBase,
} from '../netlify/functions/_shared/paddle.js';
import { interpretEvent } from '../netlify/functions/paddle-webhook.js';

const SECRET = 'pdl_ntfset_test_secret';
const sign = (body, ts, secret = SECRET) =>
  `ts=${ts};h1=${createHmac('sha256', secret).update(`${ts}:${body}`).digest('hex')}`;

describe('Paddle webhook signature', () => {
  const body = JSON.stringify({ event_type: 'subscription.created', data: { id: 'sub_1' } });
  const now = 1_764_540_000_000;
  const ts = Math.floor(now / 1000);

  it('accepts a correct signature', () => {
    expect(verifyPaddleSignature(body, sign(body, ts), SECRET, { now })).toBe(true);
  });

  it('rejects a tampered body', () => {
    expect(verifyPaddleSignature(body.replace('sub_1', 'sub_2'), sign(body, ts), SECRET, { now })).toBe(false);
  });

  it('rejects the wrong secret', () => {
    expect(verifyPaddleSignature(body, sign(body, ts, 'other'), SECRET, { now })).toBe(false);
  });

  it('rejects a replay older than five minutes', () => {
    expect(verifyPaddleSignature(body, sign(body, ts - 301), SECRET, { now })).toBe(false);
  });

  it('accepts any h1 while a secret is being rotated', () => {
    const good = sign(body, ts).split(';h1=')[1];
    const header = `ts=${ts};h1=${'0'.repeat(64)};h1=${good}`;
    expect(parseSignatureHeader(header).h1).toHaveLength(2);
    expect(verifyPaddleSignature(body, header, SECRET, { now })).toBe(true);
  });

  it('rejects missing or malformed headers', () => {
    expect(verifyPaddleSignature(body, '', SECRET, { now })).toBe(false);
    expect(verifyPaddleSignature(body, `ts=${ts}`, SECRET, { now })).toBe(false);
    expect(verifyPaddleSignature(body, 'h1=abc', SECRET, { now })).toBe(false);
    expect(verifyPaddleSignature(body, sign(body, ts), '', { now })).toBe(false);
  });
});

describe('Paddle status → tier', () => {
  it('maps every Paddle subscription status', () => {
    expect(paddleStatusToAppStatus('active')).toBe('active');
    expect(paddleStatusToAppStatus('trialing')).toBe('active');
    expect(paddleStatusToAppStatus('past_due')).toBe('past_due');
    expect(paddleStatusToAppStatus('paused')).toBe('past_due');
    expect(paddleStatusToAppStatus('canceled')).toBe('cancelled');
  });

  it('never turns an unknown status into a downgrade', () => {
    expect(paddleStatusToAppStatus('paid')).toBeNull();
    expect(paddleStatusToAppStatus(undefined)).toBeNull();
  });

  it('picks the API host from the key', () => {
    expect(paddleApiBase('pdl_sdbx_apikey_x')).toBe('https://sandbox-api.paddle.com');
    expect(paddleApiBase('pdl_live_apikey_x')).toBe('https://api.paddle.com');
  });
});

describe('interpretEvent', () => {
  it('reads a subscription event', () => {
    expect(interpretEvent({
      event_type: 'subscription.canceled',
      data: { id: 'sub_1', status: 'canceled', customer_id: 'ctm_1', custom_data: { user_id: 'u1' } },
    })).toEqual({ status: 'cancelled', subscriptionId: 'sub_1', customerId: 'ctm_1', userId: 'u1' });
  });

  it('treats a completed subscription transaction as active, using the subscription id', () => {
    expect(interpretEvent({
      event_type: 'transaction.completed',
      data: { id: 'txn_1', status: 'completed', subscription_id: 'sub_1', customer_id: 'ctm_1', custom_data: { user_id: 'u1' } },
    })).toEqual({ status: 'active', subscriptionId: 'sub_1', customerId: 'ctm_1', userId: 'u1' });
  });

  it('ignores one-off transactions and unrelated events', () => {
    expect(interpretEvent({ event_type: 'transaction.completed', data: { id: 'txn_1' } })).toBeNull();
    expect(interpretEvent({ event_type: 'customer.updated', data: {} })).toBeNull();
  });
});

describe('Lemon Squeezy is gone from shipped code', () => {
  const files = [
    'netlify/functions/create-checkout-session.js',
    'netlify/functions/manage-subscription.js',
    'netlify/functions/paddle-webhook.js',
    'src/views/Profile.jsx',
    'netlify.toml',
  ];

  // Comments may say what was replaced; code, config and hosts may not.
  it.each(files)('%s uses no Lemon Squeezy env var, host, global or column', (f) => {
    expect(readFileSync(f, 'utf8')).not.toMatch(/LEMON_?SQUEEZY_|lemonsqueezy\.com|window\.LemonSqueezy|lemon\.js|\bls_(subscription|customer)_id/i);
  });

  it('the LS webhook endpoint is removed', () => {
    expect(existsSync('netlify/functions/lemon-squeezy-webhook.js')).toBe(false);
  });

  it('the CSP allows Paddle', () => {
    const toml = readFileSync('netlify.toml', 'utf8');
    expect(toml).toMatch(/script-src[^;]*https:\/\/cdn\.paddle\.com/);
    expect(toml).toMatch(/frame-src[^;]*paddle\.com/);
  });

  it.each(['en', 'es'])('legal copy (%s) names Paddle, not Lemon Squeezy', (lang) => {
    const text = readFileSync(`src/i18n/${lang}.json`, 'utf8');
    expect(text).not.toMatch(/lemon\s?squeezy/i);
    expect(text).toMatch(/Paddle/);
  });
});
