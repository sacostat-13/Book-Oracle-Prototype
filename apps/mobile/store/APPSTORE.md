# Publishing The Books Oracle on the App Store (iPhone)

The iPhone app is the same as Android (`apps/mobile`, Capacitor): the screens ship inside it and talk to
`https://www.thebooksoracle.com`. The Xcode project is `ios/App`. No Mac needed: the *Books Oracle app (iOS)*
workflow builds, signs and uploads to TestFlight on a GitHub Mac.

Same Apple Developer account as ServiVecino (Individual, Simon Acosta Torres), so the yearly fee, the Team ID,
the App Store Connect API key and the Apple Distribution certificate are all **reused**. What's new for this
app is its App ID, its provisioning profile and its App Store Connect record.

Path: **identifier → profile → secrets → app in App Store Connect → TestFlight → App Store**.

## 1. Identifier (once)

developer.apple.com → *Certificates, IDs & Profiles → Identifiers → +* → App IDs → App:
Bundle ID **explicit** `com.thebooksoracle.app`, description `The Books Oracle`, tick **Sign in with Apple**
(no Push Notifications). If you already made it for the website's Sign in with Apple
(`../README.md` → *Sign in with Apple*), it's the same one.

## 2. Provisioning profile (once)

*Profiles → +* → **App Store Connect** → App ID `com.thebooksoracle.app` → the **existing** Apple Distribution
certificate (the one ServiVecino's `DIST_CERT_P12_BASE64` holds) → name **exactly** `Books Oracle App Store`
→ download the `.mobileprovision`. In Git Bash: `base64 -w0 Books_Oracle_App_Store.mobileprovision > profile.b64`.

The workflow refuses a profile with any other name, because the Xcode project asks for that one.

## 3. GitHub secrets and variables (once)

Book-Oracle-Prototype → *Settings → Secrets and variables → Actions*. Secrets are per repository and GitHub
never shows them again, so copy the ServiVecino values from your files in ServiVecino's `apps/vecino/signing/`
(or your password manager), not from that repo's settings.

| Tab | Name | Value | Where from |
|---|---|---|---|
| Secrets | `ASC_KEY_P8_BASE64` | App Store Connect API key (`.p8`) in base64 | **reuse** ServiVecino |
| Secrets | `ASC_KEY_ID` | its Key ID | **reuse** |
| Secrets | `ASC_ISSUER_ID` | Issuer ID | **reuse** |
| Secrets | `DIST_CERT_P12_BASE64` | Apple Distribution `.p12` in base64 | **reuse** |
| Secrets | `DIST_CERT_PASSWORD` | its password | **reuse** |
| Secrets | `ORACLE_PROFILE_BASE64` | `profile.b64` from step 2 | **new** |
| Variables | `APPLE_TEAM_ID` | Team ID | **reuse** |
| Variables | `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (+ affiliate ids) | same as Netlify | shared with Android (`PLAY.md`) |

The profile's secret has its own name (`ORACLE_PROFILE_BASE64`, not `PROFILE_BASE64`) so the two apps can't
be mixed up if the secrets ever live side by side.

**The certificate expires a year after it was made.** When it does, both apps stop building: make a new one
(ServiVecino's `APPSTORE.md`, *Certificado y perfil de distribución*), regenerate **both** profiles with it,
and update `DIST_CERT_P12_BASE64`, `DIST_CERT_PASSWORD` and each repo's profile secret.

Each run uses a macOS runner. This repository is public, so its runner minutes are free; a run takes about
10–15 minutes.

## 4. Create the app in App Store Connect

*Apps → + → New App*: iOS, name **The Books Oracle**, primary language **English (U.S.)**, Bundle ID
`com.thebooksoracle.app`, SKU `books-oracle-ios`, full access. Then add the **Spanish (Mexico)** localization
(the closest App Store has to Latin American Spanish).

| | English (U.S.) | Spanish (Mexico) |
|---|---|---|
| Subtitle (30) | Your next book, foretold | Tu próximo libro, presagiado |
| Promotional text | Ask the Oracle what to read next, from your own shelves. | Preguntale al Oráculo qué leer después, desde tus propios estantes. |
| Description | the full description in `PLAY.md` | la descripción completa de `PLAY.md` |
| Keywords (100) | reading,books,library,wishlist,book club,tbr,recommendations,dark academia,isbn,reading tracker | lectura,libros,biblioteca,lista de deseos,club de lectura,recomendaciones,dark academia,isbn |

- **Category:** Books (secondary: Lifestyle)
- **Support URL:** https://www.thebooksoracle.com/about · **Privacy policy:** https://www.thebooksoracle.com/privacy
- **Price:** Free. **Availability:** all countries, or start with the ones you're targeting.
- **Age rating:** answer the questionnaire honestly. Book clubs and profiles are user-generated content, which
  usually puts the app at 13+ or higher.
- **Screenshots:** required for *iPhone 6.9″* (1320×2868 or 1290×2796). Take them from the TestFlight build,
  in both languages, with a demo account.
- **App icon:** comes from the build (`ios/App/App/Assets.xcassets/AppIcon`); it appears once you pick a build.
- **No Pro, prices or website checkout** anywhere in the listing or screenshots (`../README.md` → *Pro in the apps*).

### App Privacy

Same as Play's *Data safety* (`PLAY.md`). Everything collected is **linked to the user**, used for **App
Functionality** (and Product Personalization for reading data), **no tracking**:

- Contact info: name, email address
- User content: other user content (library, notes, club posts), photos (avatar)
- Identifiers: user ID
- Usage data: product interaction (Oracle usage)
- Purchases: purchase history (Pro status bought on the website)

*Does the app track?* → **No**.

### Notes for App Review

Use the review account from `PLAY.md` and this note:

> The Books Oracle is a reading companion. Sign in with the email and password provided (Sign in tab), or with
> Sign in with Apple. In the menu (☰): Oracle recommends books from the reader's wishlist; Scan books reads a
> book's ISBN barcode with the camera; Book Clubs are under Social. Account deletion: Profile → Account → Delete
> account. The app sells nothing: some features are part of a Pro membership that readers may already have
> from our website; the app does not offer or link to purchases.

## 5. TestFlight

1. GitHub → *Actions → Books Oracle app (iOS) → Run workflow*. When it finishes, the build appears in
   App Store Connect → *TestFlight* (first as *Processing*).
2. **Internal testing (you):** *Internal Testing → +* group "Team", add yourself. Available at once, no review.
   Install **TestFlight** on your iPhone and accept.
3. **External testing (readers):** *External Testing → +* group "Readers" → add the build → fill in *Test
   Information* (what to test, feedback email, review account) → *Submit for review*. The first build gets a
   short Apple review. Then *Enable public link* and share it.

TestFlight builds expire after 90 days.

## 6. App Store

Unlike Play, there's no 14-day test. When TestFlight looks good: in version 1.0 pick the build, *Version
Release → Manually release this version*, add the review notes above → *Submit for Review*. Once approved,
*Release This Version*.

## Every new version

Bump `version` in `apps/mobile/package.json` → *Run workflow* → TestFlight → new version in App Store Connect
→ review → release. Changes in `netlify/` or Supabase don't need a build.

## Testing in Xcode (optional, on a Mac)

`npm ci && npm run ios` in `apps/mobile` opens Xcode. Pick your team under *Signing & Capabilities* (Debug uses
automatic signing) and plug in the iPhone.
