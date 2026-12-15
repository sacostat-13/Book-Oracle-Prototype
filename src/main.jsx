import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import { AuthProvider } from './contexts/AuthContext';
import { DataProvider } from './contexts/DataContext';
import { RouterProvider } from './contexts/RouterContext';
import { I18nProvider } from './contexts/I18nContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { OracleQuotaProvider } from './contexts/OracleQuotaContext';
import PWAUpdatePrompt from './components/PWAUpdatePrompt.jsx';
import { ConfirmProvider } from './components/primitives/ConfirmDialog.jsx';
import './styles/main.scss';
// Side-effect import: must register beforeinstallprompt before any view mounts.
import './lib/device/installPrompt';
import { captureIncomingShare } from './lib/share/shareTracking';
import { IS_NATIVE_APP } from './lib/native/platform';

// v0.74: read ?s= (a shared link's token) and take it out of the address
// before RouterProvider reads the URL. See src/lib/share/shareTracking.js.
captureIncomingShare();

// v0.80: the store apps (apps/mobile) get the native share sheet and Android's
// Back button. They have no service worker: the interface ships inside the app
// and updates through the stores, so PWAUpdatePrompt is web-only.
if (IS_NATIVE_APP) {
  import('./lib/native/bootstrap')
    .then((m) => m.bootNativeApp())
    .catch((e) => console.error('[native] bootstrap failed', e));
}

// v0.76: Paddle sends readers to the default payment link (/profile) with
// ?_ptxn=txn_… (payment recovery, update payment method). Paddle.js opens that
// checkout by itself once initialised, so load it only when the link asks.
if (!IS_NATIVE_APP && new URLSearchParams(window.location.search).has('_ptxn')) {
  import('./lib/billing/paddle')
    .then((m) => m.loadPaddle())
    .catch((e) => console.error('[paddle] could not open the linked checkout', e));
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ThemeProvider>
      <I18nProvider>
        <AuthProvider>
          <DataProvider>
            <OracleQuotaProvider>
              <RouterProvider>
                <ConfirmProvider>
                  <App />
                </ConfirmProvider>
              </RouterProvider>
            </OracleQuotaProvider>
          </DataProvider>
        </AuthProvider>
        {!IS_NATIVE_APP && <PWAUpdatePrompt />}
      </I18nProvider>
    </ThemeProvider>
  </React.StrictMode>
);
