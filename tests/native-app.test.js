// @vitest-environment jsdom
// native-app.test.js — v0.80: the store apps (apps/mobile).
//
// The packaged interface runs from https://localhost / capacitor://localhost,
// so the pieces that decide where requests and links go must behave exactly as
// before on the web, and the deep-link parser must read both shapes Supabase
// can send back. Plus the server half: CORS has to admit the app origins.

import { describe, it, expect, vi } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';

vi.mock('@capacitor/app', () => ({ App: { addListener: vi.fn(), exitApp: vi.fn() } }));
vi.mock('@capacitor/browser', () => ({ Browser: { open: vi.fn(), close: vi.fn() } }));

const platform = await import('../src/lib/native/platform.js');
const { parseAuthCallback } = await import('../src/lib/native/nativeAuth.js');

describe('platform on the web', () => {
  it('is not the app and can sell Pro', () => {
    expect(platform.IS_NATIVE_APP).toBe(false);
    expect(platform.CAN_SELL_PRO).toBe(true);
  });

  it('keeps function calls same-origin', () => {
    expect(platform.functionUrl('claude')).toBe('/.netlify/functions/claude');
  });

  it('builds links and redirects from the address bar', () => {
    expect(platform.publicOrigin()).toBe(window.location.origin);
    expect(platform.authRedirectUrl()).toBe(window.location.origin);
    expect(platform.siteAssetUrl('/cards/x/frame.png')).toBe('/cards/x/frame.png');
  });
});

describe('parseAuthCallback', () => {
  const base = 'com.thebooksoracle.app://auth-callback';

  it('ignores anything that is not our callback', () => {
    expect(parseAuthCallback('https://www.thebooksoracle.com/#access_token=x')).toBeNull();
    expect(parseAuthCallback(undefined)).toBeNull();
  });

  it('reads implicit-flow tokens and the link type from the hash', () => {
    const cb = parseAuthCallback(`${base}#access_token=AT&refresh_token=RT&expires_in=3600&type=recovery`);
    expect(cb).toMatchObject({ accessToken: 'AT', refreshToken: 'RT', code: null, type: 'recovery', error: null });
  });

  it('reads a PKCE code from the query', () => {
    expect(parseAuthCallback(`${base}?code=abc123`)).toMatchObject({ code: 'abc123', accessToken: null });
  });

  it('reads an error from either place', () => {
    expect(parseAuthCallback(`${base}?error=access_denied&error_description=User+cancelled`).error).toBe('User cancelled');
    expect(parseAuthCallback(`${base}#error=server_error`).error).toBe('server_error');
  });
});

describe('server side', () => {
  it('lets the app origins through CORS', async () => {
    const { corsHeaders } = await import('../netlify/functions/_shared/auth.js');
    for (const origin of ['https://localhost', 'capacitor://localhost']) {
      expect(corsHeaders({ headers: { origin } })['Access-Control-Allow-Origin']).toBe(origin);
    }
  });
});

describe('no relative function URLs left in the bundle', () => {
  // A literal '/.netlify/functions/…' in src/ works on the web and silently
  // fails in the apps. Use functionUrl() from src/lib/native/platform.js.
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(`${dir}/${e.name}`) : /\.(jsx?|mjs)$/.test(e.name) ? [`${dir}/${e.name}`] : []);

  it('every call goes through functionUrl()', () => {
    const offenders = walk('src').filter((f) => f !== 'src/lib/native/platform.js')
      .filter((f) => /['"`]\/\.netlify\/functions\//.test(readFileSync(f, 'utf8')));
    expect(offenders).toEqual([]);
  });
});
