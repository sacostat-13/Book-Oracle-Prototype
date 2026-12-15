# Publishing The Books Oracle on Google Play

App: **The Books Oracle** · package `com.thebooksoracle.app` · developer Simon Acosta Torres

Same Play Console account as ServiVecino: the US$25 registration is per account, not per app, so there is
nothing new to pay. Play accepts **App Bundles (.aab)**; the *Books Oracle app (Android)* workflow builds one,
signed with the upload key, plus a signed `.apk` to install on your phone first.

## 1. Once: an upload key for this app

Use a new key rather than ServiVecino's, so one app's key never touches the other. In Git Bash, in a folder
outside the repo (or `apps/mobile/signing/`, which `.gitignore` excludes):

```bash
keytool -genkeypair -v -keystore books-oracle-upload.jks -alias books-oracle -keyalg RSA -keysize 2048 -validity 10000 \
  -dname "CN=Simon Acosta Torres, C=CR"
base64 -w0 books-oracle-upload.jks > books-oracle-upload.jks.b64
```

`keytool` asks for a keystore password; when it asks for a key password, use the same one. Keep the `.jks` and
the password in your password manager too. It is the **upload key**: Play signs the published app with its own
key (Play App Signing), so if this one is lost you ask Play Console for an upload-key reset and keep the app.

## 2. Once: GitHub secrets and variables

Book-Oracle-Prototype → *Settings → Secrets and variables → Actions*. GitHub never shows a secret again after
saving, so these are copied from your own files, not from the ServiVecino repo.

| Tab | Name | Value | Shared with iOS |
|---|---|---|---|
| Secrets | `ORACLE_KEYSTORE_BASE64` | contents of `books-oracle-upload.jks.b64` | |
| Secrets | `ORACLE_KEYSTORE_PASSWORD` | the keystore password | |
| Secrets | `ORACLE_KEY_ALIAS` | `books-oracle` | |
| Secrets | `ORACLE_KEY_PASSWORD` | the key password (same as above) | |
| Variables | `VITE_SUPABASE_URL` | same as Netlify | ✓ |
| Variables | `VITE_SUPABASE_PUBLISHABLE_KEY` | same as Netlify (`sb_publishable_…`, public by design) | ✓ |
| Variables | `VITE_AMAZON_AFFILIATE_TAG` | same as Netlify (optional) | ✓ |
| Variables | `VITE_BOOKSHOP_AFFILIATE_ID` | same as Netlify (optional) | ✓ |

No Firebase this time: the app has no push notifications.

## 3. Build

GitHub → *Actions → Books Oracle app (Android) → Run workflow* (it appears once this is merged to `main`).
The run's artifact `books-oracle-<version>-<code>` holds:

- `books-oracle-….aab` → what you upload to Play.
- `books-oracle-…-test.apk` → install it on your Android and check sign-in (email, Google), a book page, the
  ISBN scanner, sharing a card and *Delete account* with a throwaway account.

## 4. Create the app in Play Console

*Create app* → name **The Books Oracle**, default language **English (United States) – en-US**, **App**,
**Free**. Then *Store presence → Main store listing → Manage translations → Spanish (Latin America) – es-419*.

### Store listing

| | English | Español (es-419) |
|---|---|---|
| Name (30) | The Books Oracle | The Books Oracle |
| Short description (80) | Your reading companion: find your next book from your own shelves and taste. | Tu compañera de lectura: encontrá tu próximo libro en tus estantes y tu gusto. |

**Full description, English**

> The Books Oracle is a reading companion for people who keep more books than they can read.
>
> Keep your library and your wishlist in one place: add books by title, import from Goodreads, or scan the
> barcode on the back cover.
>
> When you can't choose, ask the Oracle. It looks at your shelves, the genres you love and how adventurous you
> feel tonight, and lays out a few books from your own wishlist, each with a reason. The choice stays yours.
>
> Plan your reading in Passages, collect themed Anthologies, follow other readers and run a book club with
> discussion questions and polls.
>
> In English and Spanish, in a dark-academia design with a parchment mode. No ads.

**Descripción completa, español**

> The Books Oracle es una compañera de lectura para quienes guardan más libros de los que pueden leer.
>
> Tené tu biblioteca y tu lista de deseos en un solo lugar: agregá libros por título, importalos de Goodreads o
> escaneá el código de barras de la contratapa.
>
> Cuando no sabés cuál elegir, consultá al Oráculo. Mira tus estantes, los géneros que te gustan y cuán
> aventurero te sentís esta noche, y te muestra algunos libros de tu propia lista, cada uno con su porqué. La
> elección sigue siendo tuya.
>
> Planificá tus lecturas en Pasajes, reuní Antologías temáticas, seguí a otros lectores y armá un club de
> lectura con preguntas y votaciones.
>
> En inglés y español, con diseño dark academia y modo pergamino. Sin anuncios.

Don't mention Pro, its price or the website's checkout anywhere in the listing (Play's payments policy; see
`../README.md` → *Pro in the apps*).

- **App icon (512×512):** `public/icons/icon-512.png` won't do (transparent corners). Export
  `docs/brand/svg/app-icon-fullbleed.svg` at 512: `rsvg-convert -w 512 -h 512 docs/brand/svg/app-icon-fullbleed.svg > icon-512-play.png`
- **Feature graphic (1024×500):** needed. `public/brand/og-image.png` (1200×630) is a good starting point.
- **Phone screenshots:** 2–8, from the test APK, in both languages: Dashboard, the Oracle's answer, a book page,
  the scanner, a book club. Use a demo account, never real readers' data.
- **Category:** Books & Reference · **Email:** support@thebooksoracle.com · **Website:** https://www.thebooksoracle.com

### App content (Policy → App content)

| Section | Answer |
|---|---|
| Privacy policy | https://www.thebooksoracle.com/privacy |
| App access | **All or some functionality is restricted** → add the review account (below) |
| Ads | **No** (bookshop links are not ads) |
| Content rating | IARC questionnaire, category *Reference, News, or Educational*. Violence, sex, language, drugs, gambling: **No**. Users interact / share content: **Yes** (book clubs, profiles). |
| Target audience | **13–15, 16–17, 18+** (the privacy policy says the app is not for under-13s) |
| News app | No |
| Health, financial features, government | No |
| Data deletion | URL: https://www.thebooksoracle.com/privacy (explains *Profile → Account → Delete account*) · in the app: same path |

### Data safety

Collected: **Yes**. Shared: **No** (Supabase, Netlify, Anthropic and Paddle process data on your behalf as
service providers). Encrypted in transit: **Yes**. Deletion can be requested: **Yes**.

| Play data type | What it is here | Required | Purposes |
|---|---|---|---|
| Personal info → Name | display name, Google/Apple name | No | App functionality, Account management |
| Personal info → Email address | sign-in email | Yes | App functionality, Account management |
| Personal info → User IDs | account id, username | Yes | App functionality, Account management |
| Photos and videos → Photos | avatar from Google, if any | No | App functionality |
| App activity → Other user-generated content | library, wishlist, ratings, notes, club posts, Anthologies | Yes | App functionality, Personalization |
| App activity → App interactions | Oracle usage log, recommendations offered and taken | Yes | App functionality, Analytics |
| Financial info → Purchase history | Pro subscription status (bought on the website) | No | App functionality |

Not collected: location, contacts, device IDs, camera images (the ISBN scanner reads the barcode on the phone
and keeps nothing), browsing history, diagnostics. No advertising, no tracking.

### Review account

Create one just for Google (and Apple): sign up with email and password on the website, finish onboarding, add
10–15 books to the library and wishlist, create one Anthology and one club. Then in *App access*:

> Sign in with this email and password (Sign in tab). In the menu (☰): Oracle recommends books from the
> wishlist, Scan books reads the barcode on a book, Book Clubs are under Social. Profile → Account → Delete
> account deletes the account; please don't delete this one.

## 5. Closed test (new personal account rule)

Personal Play accounts created after 13 November 2023 must run a **closed test with at least 12 testers for 14
days in a row** before asking for production — once per app, so ServiVecino's test doesn't count here.

1. *Testing → Closed testing → Create track* → an email list of 15–20 readers (more than 12 in case some drop).
2. *Create release* → upload the `.aab` → release notes in both languages → *Review and roll out*.
3. Send the opt-in link. Each tester accepts, installs, and **stays in** for the 14 days.
4. Avoid new releases on that track during the 14 days unless something is broken.
5. Day 15: *Dashboard → Apply for production* and answer the questionnaire (who tested, how, what changed).

The **internal testing** track (up to 100 emails, available in minutes) is for your own checks and doesn't
count toward the 14 days.

## Every new version

Bump `version` in `apps/mobile/package.json` → *Run workflow* → upload the `.aab` to the track → roll out.
A change in `src/` reaches phones only this way; changes in `netlify/` or Supabase don't need a build.
