// src/lib/native/nativeAuth.js — v0.80
//
// Sign-in inside the store apps. Two things differ from the web:
//
//   1. Google refuses OAuth inside an app's web view ("disallowed_useragent"),
//      and Apple's sheet expects a real browser too. So the provider page opens
//      in the system browser (Custom Tab / SFSafariViewController) via
//      @capacitor/browser, and Supabase sends the reader back to
//      com.thebooksoracle.app://auth-callback, which the OS hands to the app.
//   2. Email links (magic link, confirm, password reset) use the same callback,
//      so tapping one in a mail app opens the app signed in.
//
// The callback carries either #access_token=… (implicit flow, this project's
// default) or ?code=… (PKCE). Both are handled. Every redirect URL must be in
// Supabase → Authentication → URL Configuration → Redirect URLs; see
// apps/mobile/README.md.
//
// Only imported from code paths that already checked IS_NATIVE_APP, so the
// plugins stay out of the web bundle's critical path.

import { App } from '@capacitor/app';
import { Browser } from '@capacitor/browser';
import { supabase } from '../api/supabase';
import { AUTH_CALLBACK_URL } from './platform';

/**
 * Pull tokens, code, type and error out of a callback URL. Pure, for tests.
 * @param {string} url
 * @returns {{ accessToken: string|null, refreshToken: string|null, code: string|null,
 *             type: string|null, error: string|null } | null}  null when not ours
 */
export function parseAuthCallback(url) {
  if (typeof url !== 'string' || !url.startsWith(AUTH_CALLBACK_URL)) return null;
  const hashAt = url.indexOf('#');
  const queryAt = url.indexOf('?');
  const hash = new URLSearchParams(hashAt >= 0 ? url.slice(hashAt + 1) : '');
  const query = new URLSearchParams(
    queryAt >= 0 ? url.slice(queryAt + 1, hashAt > queryAt ? hashAt : undefined) : '',
  );
  const pick = (k) => hash.get(k) || query.get(k) || null;
  return {
    accessToken: hash.get('access_token'),
    refreshToken: hash.get('refresh_token'),
    code: query.get('code'),
    type: pick('type'),
    error: pick('error_description') || pick('error'),
  };
}

/** Open Google or Apple in the system browser. Resolves { error }. */
export async function signInWithProviderNative(provider) {
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: { redirectTo: AUTH_CALLBACK_URL, skipBrowserRedirect: true },
  });
  if (error || !data?.url) return { error: error || new Error('no_oauth_url') };
  await Browser.open({ url: data.url, presentationStyle: 'popover' });
  return { error: null };
}

/**
 * Finish sign-in whenever the OS opens the app with our callback.
 * @param {{ onRecovery: () => void, onError?: (message: string) => void }} handlers
 * @returns {() => void} cleanup
 */
export function listenForAuthCallbacks({ onRecovery, onError }) {
  const handle = async ({ url }) => {
    const cb = parseAuthCallback(url);
    if (!cb) return;
    Browser.close().catch(() => {}); // already closed on Android; harmless
    if (cb.error) { onError?.(cb.error); return; }
    let result = { error: null };
    if (cb.accessToken && cb.refreshToken) {
      result = await supabase.auth.setSession({ access_token: cb.accessToken, refresh_token: cb.refreshToken });
    } else if (cb.code) {
      result = await supabase.auth.exchangeCodeForSession(cb.code);
    }
    if (result.error) { onError?.(result.error.message); return; }
    // setSession reports SIGNED_IN, never PASSWORD_RECOVERY, so the reset
    // screen has to be raised from the link's own type.
    if (cb.type === 'recovery') onRecovery();
  };
  const pending = App.addListener('appUrlOpen', handle);
  return () => { pending.then((h) => h.remove()).catch(() => {}); };
}
