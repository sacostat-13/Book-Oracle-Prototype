import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { supabase } from '../lib/api/supabase';
import { markAuthAttempt, noteAccountArrival } from '../lib/api/funnel';
import { IS_NATIVE_APP, authRedirectUrl } from '../lib/native/platform';

// v0.80: in the store apps, OAuth runs in the system browser and returns through
// a deep link (src/lib/native/nativeAuth.js). Loaded only there.
const loadNativeAuth = () => import('../lib/native/nativeAuth');

const AuthContext = createContext(null);

// Supabase enforces a minimum server-side (8 by default on this project). This
// is the client's copy, exported so the form hint, the validator and the
// account screen cannot drift apart. Raising it here does NOT raise it on the
// server — change both, in Auth → Providers → Email.
export const MIN_PASSWORD_LENGTH = 8;

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(true);
  // True from the moment Supabase reports the user arrived via a recovery link
  // until they set a new password. Kept here rather than derived from the URL:
  // the client consumes and clears the hash fragment before any component
  // mounts, so PASSWORD_RECOVERY is the only reliable signal.
  const [recoveringPassword, setRecoveringPassword] = useState(false);
  // Whose session we last saw, so a session APPEARING (sign-in, sign-up, the
  // return from Google) can be told apart from one merely restored on load or
  // refreshed on tab focus. Visitor funnel: src/lib/api/funnel.js.
  const lastUserIdRef = useRef(undefined);

  useEffect(() => {
    function noteSession(nextSession) {
      const prev = lastUserIdRef.current;
      const next = nextSession?.user?.id || null;
      lastUserIdRef.current = next;
      if (next && !prev) noteAccountArrival(nextSession.user);
    }

    supabase.auth.getSession().then(({ data }) => {
      noteSession(data.session);
      setSession(data.session);
      setLoading(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, newSession) => {
      // A recovery link signs the user in for real, so without this flag the
      // app would drop them on the dashboard and the password they came to
      // change would stay as it was.
      if (event === 'PASSWORD_RECOVERY') setRecoveringPassword(true);
      noteSession(newSession);

      // Only update session state when the user identity actually changes.
      // Supabase fires TOKEN_REFRESHED and similar events on tab focus, which
      // would otherwise trigger downstream effects (DataContext reloads, etc.)
      // and blow away in-flight UI state — open modals, bulk-import results,
      // half-typed forms.
      //
      // See: github.com/sacostat-13/Book-Oracle-Prototype/issues/6
      setSession((prev) => {
        const prevUserId = prev?.user?.id || null;
        const nextUserId = newSession?.user?.id || null;

        // No user change → keep the previous reference. The token under the
        // hood still rotates (Supabase client handles that internally), so
        // future authed requests use the fresh token. We just don't propagate
        // a new React reference upward.
        if (prevUserId === nextUserId) return prev;

        // User actually changed (sign-in, sign-out, account switch) → update.
        return newSession;
      });
    });

    return () => subscription.unsubscribe();
  }, []);

  // v0.80: the deep-link return from Google, Apple and email links in the apps.
  useEffect(() => {
    if (!IS_NATIVE_APP) return undefined;
    let cleanup = () => {};
    let cancelled = false;
    loadNativeAuth().then(({ listenForAuthCallbacks }) => {
      if (cancelled) return;
      cleanup = listenForAuthCallbacks({
        onRecovery: () => setRecoveringPassword(true),
        onError: (message) => console.warn('[auth] app callback failed:', message),
      });
    });
    return () => { cancelled = true; cleanup(); };
  }, []);

  // One path for every OAuth provider: a full-page redirect on the web, the
  // system browser in the apps.
  const signInWithProvider = async (provider) => {
    markAuthAttempt();
    if (IS_NATIVE_APP) {
      const { signInWithProviderNative } = await loadNativeAuth();
      return signInWithProviderNative(provider);
    }
    return supabase.auth.signInWithOAuth({
      provider,
      options: { redirectTo: authRedirectUrl() },
    });
  };

  const signInWithGoogle = () => signInWithProvider('google');

  // v0.80: Apple requires Sign in with Apple wherever an app offers Google, and
  // it is a private way in on the web too (Hide My Email). Needs the Apple
  // provider enabled in Supabase — apps/mobile/README.md → "Sign in with Apple".
  const signInWithApple = () => signInWithProvider('apple');

  // const signInWithFacebook = () => signInWithProvider('facebook');

  // Passwordless email sign-in — sends a one-time magic link rather than
  // requiring a password. Resolves { error } so the caller can show a
  // "check your inbox" state or surface the error inline.
  //
  // Kept alongside the password flow rather than replaced. Readers told us the
  // link was not much use as the ONLY option — leaving the inbox round-trip in
  // place as a fallback costs nothing and is the escape hatch for anyone who
  // signed up through Google and never set a password.
  const signInWithEmail = (email) => {
    markAuthAttempt();
    return supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: authRedirectUrl() },
    });
  };

  // ── Password auth ───────────────────────────────────────────────────────────
  //
  // Supabase enforces its own minimum server-side, but the client checks too so
  // the reader is told before the round-trip rather than after it. One shared
  // constant so the form hint, the validator and the account screen agree.
  const signInWithPassword = (email, password) => {
    markAuthAttempt();
    return supabase.auth.signInWithPassword({ email: email.trim(), password });
  };

  // `emailRedirectTo` matters even when confirmations are off: if the project
  // ever turns them on, an unset redirect sends people to Supabase's own host
  // instead of back here.
  const signUpWithPassword = (email, password) => {
    markAuthAttempt();
    return supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { emailRedirectTo: authRedirectUrl() },
    });
  };

  const sendPasswordReset = (email) =>
    supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: authRedirectUrl(),
    });

  // Also the path by which a Google/magic-link account gains a password for the
  // first time — updateUser sets it whether or not one existed.
  const setPassword = async (password) => {
    const result = await supabase.auth.updateUser({ password });
    if (!result.error) setRecoveringPassword(false);
    return result;
  };

  const signOut = () => supabase.auth.signOut();

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user || null,
        loading,
        signInWithGoogle,
        signInWithApple,
        // signInWithFacebook,
        signInWithEmail,
        signInWithPassword,
        signUpWithPassword,
        sendPasswordReset,
        setPassword,
        recoveringPassword,
        dismissPasswordRecovery: () => setRecoveringPassword(false),
        MIN_PASSWORD_LENGTH,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
