// src/lib/native/platform.js — v0.80
//
// The same bundle runs in two places:
//
//   1. The browser (thebooksoracle.com). Functions are same-origin, links are
//      built from the address bar, Paddle sells Pro.
//   2. The store apps (apps/mobile). The interface is PACKAGED inside the app
//      and served from the phone — https://localhost on Android,
//      capacitor://localhost on iOS — so nothing relative points at the site:
//      functions, shared links and auth redirects all need the real origin.
//
// Every place that cares asks this module instead of reading
// window.location.origin itself. Same pattern as ServiVecino's
// src/acceso/native.js, where it has held up through two store releases.

import { Capacitor } from '@capacitor/core';
import { SITE_ORIGIN } from '../util/siteUrl';

const BUNDLED_ORIGINS = ['https://localhost', 'capacitor://localhost', 'http://localhost'];

/** 'web' | 'android' | 'ios' */
export const PLATFORM = Capacitor.getPlatform();

/**
 * True inside the store apps. Checks the origin too, so a future app that opens
 * the live site (like ServiVecino's caseta) would correctly count as the web.
 */
export const IS_NATIVE_APP = Capacitor.isNativePlatform() && (() => {
  try { return BUNDLED_ORIGINS.includes(window.location.origin); } catch { return false; }
})();

/**
 * Can this build sell Pro? Not in the store apps: Apple and Google require
 * their own billing for digital subscriptions bought in an app, and outside the
 * US/EU the app may not point readers to the website to pay either. Pro bought
 * on the web still works in the app — that is allowed everywhere.
 * See apps/mobile/README.md → "Pro in the apps".
 */
export const CAN_SELL_PRO = !IS_NATIVE_APP;

/** Where Supabase sends the reader back to after Google, Apple or an email link. */
export const AUTH_CALLBACK_URL = 'com.thebooksoracle.app://auth-callback';

/** Redirect target for every Supabase auth call. */
export function authRedirectUrl() {
  return IS_NATIVE_APP ? AUTH_CALLBACK_URL : window.location.origin;
}

/** Absolute URL of a Netlify function: same-origin on the web, the live site in the apps. */
export function functionUrl(name) {
  return `${IS_NATIVE_APP ? SITE_ORIGIN : ''}/.netlify/functions/${name}`;
}

/** Origin for links readers share. Never localhost. */
export function publicOrigin() {
  return IS_NATIVE_APP ? SITE_ORIGIN : window.location.origin;
}

/**
 * A file from public/ that the apps do not carry (the share-card art is 87 MB),
 * loaded from the live site instead. Unchanged on the web.
 * @param {string} path  root-relative, e.g. '/cards/wishlist/frame.png'
 */
export function siteAssetUrl(path) {
  return IS_NATIVE_APP ? `${SITE_ORIGIN}${path}` : path;
}
