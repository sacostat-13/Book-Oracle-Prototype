// src/lib/native/bootstrap.js — v0.80
//
// One-time setup when the bundle starts inside a store app. main.jsx imports
// this only when IS_NATIVE_APP is true, so none of it reaches the website.

import { App } from '@capacitor/app';
import { installShareShim } from './shareShim';

export function bootNativeApp() {
  installShareShim();
  document.documentElement.classList.add('is-native-app');

  // Android's Back button walks the app's own history; at the first screen it
  // leaves the app, as every Android app does. The router already listens to
  // popstate, so history.back() is all it needs.
  App.addListener('backButton', ({ canGoBack }) => {
    if (canGoBack) window.history.back();
    else App.exitApp();
  });
}
