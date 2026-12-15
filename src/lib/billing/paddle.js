// src/lib/billing/paddle.js — v0.76
//
// Loads Paddle.js on demand and opens checkouts the server created.
// Nothing here can choose a price or a user: create-checkout-session builds
// the transaction, and this module only opens it by id.
//
// VITE_PADDLE_CLIENT_TOKEN is a client-side token (Paddle → Developer tools →
// Authentication → Client-side tokens), safe to ship. `test_…` tokens belong
// to the sandbox and switch Paddle.js to it; `live_…` tokens to production.
//
// Paddle links (payment-recovery emails, "update payment method") land on the
// default payment link with ?_ptxn=txn_…. Paddle.js opens that checkout by
// itself when it initialises, so main.jsx loads this module whenever _ptxn is
// in the address. Set the default payment link in Paddle → Checkout →
// Checkout settings to https://www.thebooksoracle.com/profile.

const PADDLE_JS = 'https://cdn.paddle.com/paddle/v2/paddle.js';
const CLIENT_TOKEN = import.meta.env.VITE_PADDLE_CLIENT_TOKEN || '';

const listeners = new Set();
let loading = null;

export function paddleConfigured() {
  return Boolean(CLIENT_TOKEN);
}

/** Subscribe to Paddle.js events (checkout.completed, checkout.closed, …). Returns an unsubscribe. */
export function onPaddleEvent(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function hasPendingPaddleTransaction(search = typeof window !== 'undefined' ? window.location.search : '') {
  try { return new URLSearchParams(search).has('_ptxn'); } catch { return false; }
}

function checkoutTheme() {
  try {
    return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  } catch { return 'dark'; }
}

export function loadPaddle() {
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    if (!CLIENT_TOKEN) {
      reject(new Error('VITE_PADDLE_CLIENT_TOKEN is not set'));
      return;
    }
    const init = () => {
      try {
        const Paddle = window.Paddle;
        if (!Paddle) throw new Error('Paddle global missing after load');
        if (CLIENT_TOKEN.startsWith('test_')) Paddle.Environment.set('sandbox');
        Paddle.Initialize({
          token: CLIENT_TOKEN,
          checkout: { settings: { displayMode: 'overlay', theme: checkoutTheme(), allowLogout: false } },
          eventCallback: (ev) => {
            // Breadcrumbs for support: event names only, no customer data.
            if (ev?.name) console.log('[paddle]', ev.name, ev.error ? ev.error : '');
            listeners.forEach((fn) => { try { fn(ev); } catch (e) { console.error('[paddle] listener failed', e); } });
          },
        });
        resolve(Paddle);
      } catch (e) {
        reject(e);
      }
    };
    const script = document.createElement('script');
    script.src = PADDLE_JS;
    script.async = true;
    script.onload = init;
    script.onerror = () => reject(new Error('paddle.js failed to load'));
    document.head.appendChild(script);
  });
  // A failed load (offline, blocker) may succeed on the next click.
  loading.catch(() => { loading = null; });
  return loading;
}

/** Closes the overlay if one is open. Safe to call when Paddle.js never loaded. */
export function closePaddleCheckout() {
  try { window.Paddle?.Checkout?.close(); } catch { /* nothing open */ }
}

/** Opens the overlay checkout for a transaction created by create-checkout-session. */
export async function openPaddleCheckout(transactionId, { locale } = {}) {
  const Paddle = await loadPaddle();
  Paddle.Checkout.open({
    transactionId,
    settings: {
      displayMode: 'overlay',
      theme: checkoutTheme(),
      allowLogout: false,
      ...(locale && { locale }),
    },
  });
}
