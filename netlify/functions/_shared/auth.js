// netlify/functions/_shared/auth.js
// Shared security helpers for Netlify functions.
//
// verifySupabaseJwt(jwt)
//   Verifies the token's signature/expiry by asking Supabase Auth itself
//   (GET /auth/v1/user). This is algorithm-agnostic (works with HS256 and
//   the newer asymmetric keys) and needs no extra npm dependencies.
//   Returns { userId, email } on success, or null on any failure.
//   NEVER trust a bare-decoded `sub` claim — anyone can forge one.
//
// corsHeaders(event)
//   Returns CORS headers restricted to an allowlist of origins instead of '*'.
//   Same-origin requests (the website) don't need CORS at all, so the
//   allowlist matters for local dev and the store apps (v0.80).
//
// Files in _shared/ are bundled into importing functions by esbuild but are
// not deployed as endpoints themselves.

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;

// Fallback chain updated for the new API keys (v0.60.4).
//
// Supabase is retiring the legacy `anon` and `service_role` JWTs. The last two
// entries below name keys that will stop existing, so without the publishable
// entries this chain would have silently emptied once legacy keys are disabled
// — and `verifySupabaseJwt` failing open-ended is not a failure mode worth
// discovering in production.
//
// The service key stays first because /auth/v1/user needs a key with at least
// anon rights and this function already holds the secret one; nothing here
// depends on elevated privileges beyond that.
//
// NOTE: `SUPABASE_SERVICE_ROLE_KEY` is a variable NAME, not a claim about the
// key type. After the 2026 rotation it holds an `sb_secret_…` value. The name
// was kept deliberately: thirteen call sites across functions, edge functions
// and batch scripts read it, and renaming them all mid-incident would have
// risked more than the inaccurate label costs.
const SUPABASE_KEY =
  process.env.SUPABASE_SECRET_KEY ||
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.SUPABASE_PUBLISHABLE_KEY ||
  process.env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY;

const DEFAULT_ORIGINS = [
  'https://readingoracle.com',
  'https://www.readingoracle.com',
  'https://thebooksoracle.com',
  'https://www.thebooksoracle.com',
  'http://localhost:8888', // netlify dev
  'http://localhost:5173', // vite dev
  // v0.80: the store apps serve the packaged interface from the phone itself
  // (apps/mobile). Android's web view is https://localhost, iOS's is
  // capacitor://localhost. Without these every function call from the apps
  // fails its preflight. Installed apps keep calling the live site, so never
  // remove these while an app version that uses them is in the stores.
  'https://localhost',
  'capacitor://localhost',
];

// Optional override / extension via env: comma-separated list.
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean)
  .concat(DEFAULT_ORIGINS);

export function corsHeaders(event) {
  const origin = event?.headers?.origin || event?.headers?.Origin || '';
  const allowed = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Vary': 'Origin',
  };
}

export function bearerToken(event) {
  const h = event?.headers?.authorization || event?.headers?.Authorization || '';
  return h.startsWith('Bearer ') ? h.slice(7) : null;
}

export async function verifySupabaseJwt(jwt) {
  if (!jwt || !SUPABASE_URL || !SUPABASE_KEY) return null;
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
      headers: {
        apikey: SUPABASE_KEY,
        Authorization: `Bearer ${jwt}`,
      },
    });
    if (!res.ok) return null;
    const user = await res.json();
    if (!user?.id) return null;
    return { userId: user.id, email: user.email || null };
  } catch (e) {
    console.error('verifySupabaseJwt failed:', String(e));
    return null;
  }
}
