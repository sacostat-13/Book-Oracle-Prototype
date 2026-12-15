# The Books Oracle for Android and iPhone

The web app (`src/` at the repo root), **packaged inside the app** with Capacitor. It does not load
thebooksoracle.com: the screens ship in the app, and only the Netlify functions, Supabase and the share-card
art go over the internet. That is what makes it an app rather than a wrapped website, which is what Google and
above all Apple (guideline 4.2) look for. Same setup as ServiVecino's `apps/vecino`.

- App ID / package: `com.thebooksoracle.app` · name under the icon: **Books Oracle**
- iPhone only (no iPad), portrait. Android 8 and later.
- Store guides: [`store/PLAY.md`](store/PLAY.md) · [`store/APPSTORE.md`](store/APPSTORE.md)

## What is different inside the app

All of it lives in `src/lib/native/` and is switched on by `IS_NATIVE_APP` (`platform.js`). On the website
none of it runs.

| | Website | Apps |
|---|---|---|
| Functions | `/.netlify/functions/…` | `https://www.thebooksoracle.com/.netlify/functions/…` via `functionUrl()`. CORS admits `https://localhost` (Android) and `capacitor://localhost` (iOS) — `_shared/auth.js` |
| Shared links | from the address bar | always `www.thebooksoracle.com` (`publicOrigin()`) |
| Google / Apple sign-in | full-page redirect | system browser, back through `com.thebooksoracle.app://auth-callback` (`nativeAuth.js`) |
| Email links (magic link, confirm, reset) | back to the site | back to the app through the same callback |
| Share sheet | Web Share API | `@capacitor/share` behind `navigator.share` (`shareShim.js`) — Android's web view has none |
| Pro | sold with Paddle | **not sold** — see below |
| Home when signed out | Landing | the sign-in screen (Landing shows prices) |
| Updates | service worker + update toast | the stores. No service worker in the app |
| Share-card art (`public/cards/`, 87 MB) | local | loaded from the site (`siteAssetUrl()`) |

**Rules that keep installed apps working** (they keep calling the live site, sometimes for years):

1. Never remove `https://localhost` / `capacitor://localhost` from `DEFAULT_ORIGINS` in `netlify/functions/_shared/auth.js`.
2. Don't rename or remove a function, or a field the client reads, while an app version that uses it is in the stores.
   Add a new one next to it instead.
3. A new `fetch` to a function goes through `functionUrl()`. `tests/native-app.test.js` fails on a literal
   `'/.netlify/functions/…'` in `src/`.
4. A new Capacitor plugin goes in **both** `package.json` files (root: so the web build bundles its JS;
   `apps/mobile`: so `cap sync` adds its native half).

## Pro in the apps

Apple and Google require their own billing for digital subscriptions bought inside an app. Outside the US
(Apple) and the US/EU/UK/Australia/Japan (Google, with a 10% fee), an app may not even point readers to the
website to pay. So in the apps:

- No upgrade buttons, prices, pricing section or Paddle. Every "Upgrade" goes through `UpgradeCta`, which shows a
  quiet *✦ Part of Pro* note instead (`CAN_SELL_PRO` in `platform.js`).
- Pro bought on the website works in the app — every store allows that.
- **Review risk:** Apple's guideline 3.1.3(b) expects features sold on other platforms to also be offered as
  in-app purchases. If App Review rejects on that, the two ways out are (a) hide the *Part of Pro* notes too, so
  the app shows nothing about Pro to Free readers, or (b) add Apple/Google subscriptions (RevenueCat makes it
  manageable) that set the same `subscription_status` Paddle sets.

## One-time setup outside the stores

### Supabase → Authentication → URL Configuration → Redirect URLs

Add `com.thebooksoracle.app://auth-callback`. Without it Supabase sends app sign-ins back to the website.

### Sign in with Apple (website and apps)

App Store guideline 4.8 requires it in the iPhone app because it offers Google. It's also live on the website
from v0.80, so do this **before deploying v0.80** — until it's done, *Continue with Apple* shows Supabase's
"provider is not enabled" error.

1. developer.apple.com → *Identifiers → +* → **App IDs** → `com.thebooksoracle.app`, description *The Books
   Oracle*, tick **Sign in with Apple**. (Same App ID the iPhone app uses; see `store/APPSTORE.md`.)
2. *Identifiers → +* → **Services IDs** → `com.thebooksoracle.web`, description *The Books Oracle (web)*.
   Open it, tick **Sign in with Apple** → *Configure* → primary App ID `com.thebooksoracle.app`,
   domain `wwkqgnbnacajeqpdedbp.supabase.co`, return URL
   `https://wwkqgnbnacajeqpdedbp.supabase.co/auth/v1/callback`.
3. *Keys → +* → **Sign in with Apple** → configure with `com.thebooksoracle.app` → download
   `AuthKey_XXXXXXXXXX.p8` (once only) and note its Key ID. Keep it with the other keys, outside the repo.
4. Supabase → Authentication → Providers → **Apple**: enable. *Client IDs*: `com.thebooksoracle.web` **first**
   (the web flow uses the first entry). *Secret Key*: generate it with the tool on Supabase's
   [Apple sign-in page](https://supabase.com/docs/guides/auth/social-login/auth-apple) from the `.p8`, Key ID,
   Team ID and Services ID (use Chrome or Firefox, not Safari).
5. **The secret expires after 6 months.** Set a reminder: regenerate it from the same `.p8` and paste it again
   before it lapses, or every Apple sign-in fails.
6. Optional: *Services → Sign in with Apple for Email Communication* → add `thebooksoracle.com` and the address
   Supabase sends from, so mail reaches readers who chose *Hide My Email*.

Test it on the website: Sign in → *Continue with Apple*.

### Account deletion

Both stores require deleting the account from inside the app. *Profile → Account → Delete account* calls
`netlify/functions/delete-account.js`, which cancels a live Paddle subscription first and then deletes the auth
user; the database cascades the rest. Run `npm run push:db` for
`20261215130000_account_deletion_fk.sql` before testing it, and try it once with a throwaway account.

Known gaps: deleting an account also closes the clubs that reader runs (`book_clubs.created_by` cascades), and
Apple's Sign in with Apple token is not revoked on deletion (Apple asks for it; Supabase doesn't keep the token
needed to do it).

## Build

GitHub Actions, run by hand from *Actions* (they only show up there once this is on `main`):

- **Android** — `.github/workflows/oracle-android.yml` → signed `.aab` for Play + a signed `.apk` to try first.
- **iPhone** — `.github/workflows/oracle-ios.yml` → builds on a GitHub Mac, signs and uploads to TestFlight.

The version shown in the stores is `apps/mobile/package.json` (or the workflow's *version* input). Bump it only
when a build goes to the stores. Build numbers rise on their own (run number + 100).

Locally (Node 24; Android Studio, or Xcode on a Mac):

```bash
cd apps/mobile
npm ci
npm run android   # or: npm run ios
```

`build-web.mjs` needs `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in the root `.env.local`.

Icons and launch screens come from `docs/brand/svg`; regenerate with `./make-assets.sh` after changing the mark.

Signing keys (`signing/`) never go in the repository.
