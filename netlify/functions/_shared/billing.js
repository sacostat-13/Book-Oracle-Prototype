// netlify/functions/_shared/billing.js
// Service-role access to public.profile_billing and profiles.subscription_status.
//
// profile_billing (schema_v28, made provider-neutral in v0.76) has RLS on and no
// client policies — only these service-role calls can read or write it. The tier
// itself stays on profiles.subscription_status, which the profiles_guard_privileged
// trigger lets only non-client roles change.

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const SERVICE_KEY  = process.env.SUPABASE_SERVICE_ROLE_KEY;

export function billingConfigured() {
  return Boolean(SUPABASE_URL && SERVICE_KEY);
}

function headers(extra = {}) {
  return {
    'Content-Type': 'application/json',
    'apikey': SERVICE_KEY,
    'Authorization': `Bearer ${SERVICE_KEY}`,
    ...extra,
  };
}

const enc = encodeURIComponent;

/** One profile_billing row by a single column, or null. Throws on HTTP failure. */
export async function getBillingBy(column, value) {
  if (!value) return null;
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/profile_billing?${column}=eq.${enc(value)}&select=*&limit=1`,
    { headers: headers() },
  );
  if (!res.ok) throw new Error(`profile_billing lookup failed: HTTP ${res.status} ${await res.text()}`);
  const rows = await res.json();
  return rows[0] || null;
}

/** Upsert (merge) the user's billing row. Throws on HTTP failure. */
export async function upsertBilling(userId, fields) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/profile_billing`, {
    method: 'POST',
    headers: headers({ 'Prefer': 'resolution=merge-duplicates,return=minimal' }),
    body: JSON.stringify({ user_id: userId, ...fields, updated_at: new Date().toISOString() }),
  });
  if (!res.ok) throw new Error(`profile_billing upsert failed: HTTP ${res.status} ${await res.text()}`);
}

export async function getSubscriptionStatus(userId) {
  const res = await fetch(
    `${SUPABASE_URL}/rest/v1/profiles?id=eq.${enc(userId)}&select=subscription_status`,
    { headers: headers() },
  );
  if (!res.ok) throw new Error(`profiles lookup failed: HTTP ${res.status}`);
  return (await res.json())[0]?.subscription_status ?? null;
}

/** Throws on HTTP failure. */
export async function setSubscriptionStatus(userId, status) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/profiles?id=eq.${enc(userId)}`, {
    method: 'PATCH',
    headers: headers({ 'Prefer': 'return=minimal' }),
    body: JSON.stringify({ subscription_status: status }),
  });
  if (!res.ok) throw new Error(`profiles update failed: HTTP ${res.status} ${await res.text()}`);
}
