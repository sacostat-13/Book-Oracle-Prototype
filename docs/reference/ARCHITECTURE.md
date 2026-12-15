# Architecture

How The Books Oracle is put together: where things live, how data flows, and the
decisions behind the less obvious parts. Setup is in the [README](../../README.md);
every ranking, weight and threshold is in [MATH.md](MATH.md); release history is
in [CHANGELOG.md](../../CHANGELOG.md).

> Checked against the code and migrations at v0.79.1 (2026-12-15). Version tags say
> when something arrived. When a table here and a migration disagree, the migration wins.

**Contents:** [Shape of the app](#the-shape-of-the-app) ·
[The data provider](#the-data-provider) · [Project layout](#project-layout) ·
[Data model](#data-model) · [Server functions and jobs](#server-functions-and-scheduled-jobs) ·
[Architecture notes](#architecture-notes)

## The shape of the app

- **Frontend** — React 18 SPA built with Vite, Sass for styles, a small custom
  router with real paths (`src/contexts/RouterContext.jsx`), bilingual EN/ES
  (`src/i18n/*.json`, `src/contexts/I18nContext.jsx`). PWA via `vite-plugin-pwa`.
- **Backend** — Supabase (Postgres + auth + RLS). Writes to the shared catalog
  go through `SECURITY DEFINER` RPCs; per-user tables are protected by RLS.
- **Server functions** — `netlify/functions/*` proxy every third-party API that
  needs a secret, take payments and webhooks, and build the sitemap and share cards.
  `netlify/edge-functions/og-prerender.js` gives crawlers and link previews real HTML.
- **Catalog maintenance** — `batch-scripts/` (Node, service-role key) fill
  ISBNs, covers, genres, languages and series. Some run nightly or weekly from
  `.github/workflows/`. Read `batch-scripts/README.md` before running any.

### Providers

`src/main.jsx` nests the app in this order, and the order matters — each
provider may read the ones outside it:

```
ThemeProvider → I18nProvider → AuthProvider → DataProvider → OracleQuotaProvider → RouterProvider → ConfirmProvider → App
```

## The data provider

`DataProvider` (`src/contexts/DataContext.jsx`, about 180 lines) holds the reader's data in
one `state` object and exposes it, with every action on it, through `useData()`. Signed-in
readers load from and persist to Supabase; guests live in `localStorage`. The file itself
only wires the pieces together:

| Where | What lives there |
|---|---|
| `contexts/data/` | `defaults.js` (the state shape), `useDataLoad.js` (load and persist effects), `load.js` (`loadFromSupabase`, `savePreferences`), `cache.js` (local and session caches), `rollups.js` |
| `contexts/domains/` | One module per area, listed below |
| `lib/api/listsApi.js`, `clubsApi.js` | Supabase requests and row mapping for those two domains, with no React |
| `lib/book/bookRow.js` | `bookRowToClient`: a `books` row → the short-keyed book object (`t`, `a`, `pp`…) |
| `hooks/useLists.js`, `useClubs.js` | What views import for Anthologies and clubs. Everything else comes from `useData()` |

| Domain | Owns |
|---|---|
| `notices` | Toasts and the share moment |
| `catalog` | `upsertBookOnServer`, `cacheBookFields`, `upsertDiscoveredBook` |
| `shelves` | Wishlist and Read Next |
| `accomplishments` | The Ledger: earning, completion moments, the backfill |
| `memories` | Reading memories |
| `reading` | `markAsRead`, Currently Reading, progress (pages and minutes), editions, editing the library |
| `imports` | Goodreads and bulk adds, with the background job's progress |
| `categories` | A reader's own tags, and genre updates held in state |
| `profile` | Settings, onboarding, coach-marks, the What's New marker |
| `plans` | Passages |
| `vault` | The curated catalog |
| `lists`, `clubs` | Anthologies; clubs, discussion and polls |

### Why it is split this way

Until December 2026 all of this was one 3,613-line file with more than 80 actions. Nobody could
change one Anthology method without reading past everything else. Three decisions shaped the split:

1. **One `state` object, not a store per domain.** The session cache serialises the state
   whole, the loader fills it whole, and one finished book touches four shelves at once.
   Separate stores would mean inventing cross-store transactions to get back what one
   `setState` already gives. The split is of *behaviour*, not of state.
2. **Two kinds of domain module, on purpose.**
   - `lists` and `clubs` touch only their own slice. They were rewritten as plain factories
     (`createListActions`, `createClubActions`) over pure state transitions, and can be tested
     without React.
   - Everything else is entangled: `markAsRead` updates four shelves, earns accomplishments,
     queues the share moment and can write a memory. Those callbacks were moved **verbatim**
     into hooks, keeping every closure and dependency. Improving them while moving them would
     have made a regression impossible to tell from an intended change.
3. **`useData()` kept every name.** No view had to change for the split to land.

**The call order in `DataProvider` is the dependency graph.** Later domains receive earlier
ones' functions as arguments (`reading` is given `fireCompletionMoment` and `addReadingMemory`),
and the effects inside them must run in this sequence: load, persist, accomplishments backfill.
Don't reorder the calls to tidy them.

### Changing it safely

`tests/data-provider.test.jsx` renders the real provider against a fake Supabase that records
every request. For each action it snapshots the state, share moment, toast, console output and
requests: 196 cases, covering guests and signed-in readers, and refusals for Anthologies and
clubs.

- **Run it before and after touching any domain.** A changed snapshot is a behaviour change.
  Re-record (`npx vitest run tests/data-provider.test.jsx -u`) only when you meant it, and say
  so in the PR.
- **Moving code and changing behaviour go in separate commits.** The first should change no
  snapshot.
- **A new column a reader's shelf depends on** goes in `load.js`, with a fallback through
  `selectTolerant`: the site can deploy before its migration runs, and without the fallback one
  missing column empties the whole shelf. `currently_reading` is the worked example, two
  migrations deep.
- **A new action** goes in the domain that owns the data, and is returned through the provider's
  `value`. Add a case to the test.
- **Dates a reader sees are calendar days**: `localDayKey(new Date())`, never
  `toISOString().slice(0, 10)`, which is tomorrow in Costa Rica after 18:00.
- **Import the version from `data/version.js`, never `data/releases.js`.** The second pulls
  every release note, in both languages, into the main bundle.

Still worth doing, one domain at a time: hooks like `useLists()` for the other domains, an
`*Api.js` for each, and a guest/signed-in store pair to replace the `if (!user)` branch that
opens most actions.

## Project layout

```
├── index.html                 Vite entry (loads src/main.jsx)
├── netlify.toml               Build, functions, redirects, headers
├── vite.config.js             Vite + PWA + vitest config
├── eslint.config.mjs          Deliberately minimal lint rules (read the header)
├── netlify/
│   ├── functions/             API proxies + webhooks + sitemap + share cards
│   │   └── _shared/           Auth and helpers shared by functions
│   └── edge-functions/        og-prerender.js — HTML + OG tags for crawlers
├── supabase/
│   ├── migrations/            Supabase CLI migrations — the schema history
│   ├── SETUP.md               CLI linking and migration workflow
│   ├── fixes/ diagnostics/    One-off SQL, kept for the record
│   └── legacy/                Pre-CLI hand-applied schema_vN files (reference only)
├── design.md                  The locked design system; read before changing UI
├── batch-scripts/             Catalog maintenance (scheduled/, manual/, probes/, _shared/)
├── tests/                     vitest — batch-script logic, contracts, scoring
├── docs/                      reference/ (this file, MATH.md), specs/, sql/, audits/ — see docs/README.md
└── src/
    ├── main.jsx               Mount + providers
    ├── App.jsx                Global overlays + route switch (pages lazy-loaded)
    ├── contexts/              Auth, AuthPrompt, Data, I18n, OracleQuota, Router, Theme providers
    │   ├── data/              State shape, loading, caches, saving preferences
    │   └── domains/           One module per area of the reader's data
    ├── hooks/                 useX hooks: overlays, shelves, follows, Pro limits…
    ├── lib/                   Plain modules by domain — see src/lib/README.md
    │   ├── book/  matching/  scoring/  sources/  api/  oracle/  billing/
    │   └── achievements/  share/  genres/  device/  router/  util/
    ├── data/                  Static content: releases, moods, avatars, bundled catalog
    ├── i18n/                  en.json + es.json (keys must stay in parity)
    ├── styles/                main.scss → tokens, layout/, components/, pages/
    ├── components/            Shared UI; primitives/ = Modal, Tabs, StarRating…
    └── views/                 One file per route
```

## Data model

Migrations in `supabase/migrations/` are the authority. The first one
(`20260806212127_remote_schema.sql`) is a snapshot of the live database; everything older is in
`supabase/legacy/` for reference only.

### The reader
| Table | Purpose |
|---|---|
| `profiles` | One row per user: names, avatar, `bio`, `favorite_genres`, `subscription_status`, Oracle call counters. `preferences` (jsonb) holds `readNext`, `oracleMode`, `shelfSortMode`, goals and the like; `savePreferences()` lists its keys explicitly, so a new one must be added there. `shelf_visibility` (`public` / `followers` / `private`) decides who may read the shelves. `is_curator` marks whose wishlist feeds the Vault; it does **not** mean Pro. |
| `profile_billing` | Paddle customer and subscription ids, in provider-neutral `billing_*` columns. Server-side only. `billing_last_event_at` stops a late webhook overwriting a newer one. |
| `curator_requests` | Requests to become a curator. Granted by hand. |

### Shelves and reading
| Table | Purpose |
|---|---|
| `wishlist_items` | The wishlist. |
| `read_books` | The library: rating, notes, `read_at` (a **date**, null when the reader never gave one). `updated_at` feeds the session cache's freshness check. |
| `currently_reading` | Open books: `pages_read`, `progress_minutes` for audiobooks, and `progress_updated_at`, stamped by a trigger only when progress changes. It decides which book leads the Dashboard. |
| `reader_editions` | The edition *this* reader has: language, ISBN, translator, format, page count or duration. `currently_reading.user_page_count` is its predecessor, still written for older clients. |
| `reading_memories` | Short notes taken along the way. |
| `reading_accomplishments` | The Ledger. One row per earned `key`. |
| `plans` | Passages. `content` (jsonb) holds the sequence. |

Read Next has no table: it lives in `profiles.preferences`.

### Anthologies (tables say `lists`)
| Table | Purpose |
|---|---|
| `lists`, `list_items` | The Anthology, and its books in order with notes. **`visibility` (`private` / `followers` / `public`) is the source of truth**; `is_public` is derived from it by a trigger. |
| `list_genres`, `list_moods` | Tags used by the public directory. |
| `list_followers` | Who follows which, and `last_seen_at`. |
| `list_change_log` | Pending changes, rolled up daily into notifications. |
| `anthology_events` | Views and saves behind Anthology insights. |

### Book clubs
| Table | Purpose |
|---|---|
| `book_clubs` | `visibility` (`private` / `public`), `join_mode` (`auto` / `approval`), `max_members`, and the `join_token` for invite links. |
| `book_club_members` | Membership and role (`member` / `admin`). `added_by` is null when the reader joined by themselves. |
| `book_club_genres`, `book_club_moods` | Tags used by the directory. |
| `club_join_requests` | Pending and waitlisted requests for public clubs. |
| `book_club_sessions` | One book, a date range and admin notes. |
| `session_questions`, `session_comments` | Discussion. One comments table for everything: `question_id` set = an answer, `parent_id` set = a reply (one level, enforced by the database). |
| `club_polls`, `poll_options`, `poll_votes` | Polls; one vote per member per poll. `is_oracle_pick` marks Oracle-made ones. |

### Following and notifications
| Table | Purpose |
|---|---|
| `user_follows` | Kindred (v0.66). One direction per row; a mutual pair is a Kinship, derived and never stored. Replaced `friendships`, which was dropped. |
| `notifications` | In-app notifications, mostly written by triggers. An insert also calls the email function through a Supabase webhook. |
| `announcements` | Broadcasts, sent with `broadcast_announcement()`. |

### The Oracle
| Table | Purpose |
|---|---|
| `oracle_call_log`, `oracle_call_runs` | Every call, labelled by surface, and the grouping that charges one request once however many calls it makes. |
| `oracle_recommendations` | What was suggested, where, why, and what the reader did with it (provenance). |
| `oracle_misses` | "None of these call to me": recorded, and refunded within limits. |
| `oracle_readings` | Pro long-form readings, cached so each is paid for once. |
| `book_teasers` | The Oracle's three picks on signed-out book pages, generated once per book and language. |

### Shared catalog (public to read, written through RPCs or the service role)
| Table or view | Purpose |
|---|---|
| `books` | The catalog. `status`: `unreviewed` \| `incomplete` \| `oracle_categorized` \| `verified` \| `flagged` \| `discovered`. `complexity` and `depth` run 1–5. The `*_checked_at` and `*_source` columns record which maintenance pass looked, and when. |
| `series` | Series rows: `total_books`, `publication_status`, and the bookkeeping for volume backfills. |
| `genres` | Canonical taxonomy. `parent_id` is the **taxonomic** axis — "is this a kind of that?" — sparse and optional. Every row has a description, and that is load-bearing: the Oracle matches against it when deciding whether to reuse a genre or invent one. |
| `genre_families` | 16 curated shelves — the **browsing** axis. `genres.family_id` is total (exactly one per genre), never nests, and may disagree with `parent_id`: Irish Literature is a child of Literary Fiction and sits on the Place & Period shelf. Admin-only, so the Oracle, which creates genres nightly, cannot invent a family. |
| `book_genres` | Book ↔ genre. The only place a book's genres actually live; `books.genre` is a legacy scalar. |
| `categories`, `book_categories`, `user_book_categories` | Readers' own tags: the vocabulary, verified global links, and each reader's links. |
| `book_reports` | Issues readers report. |
| `book_merge_log` | What `merge_books()` combined, with snapshots. |
| `catalog_meta` | One version number, bumped whenever `books` changes. |
| `books_needing_curation` (view) | Books wanting genres, a description, or complexity/depth, with the reason as boolean columns. Every curation pass selects from here: selecting on `status` left 189 `verified` books permanently ineligible. |
| `books_share_key` (view) | The public address of each book. Must match `bookKey()` in JS. |
| `series_volumes`, `series_completeness` (views) | Volumes with duplicate editions folded; what each series is missing. |

`books_duplicate` and the `books_*_backup_*` tables are leftovers from past repairs. No app code
reads them.

### Growth
| Table | Purpose |
|---|---|
| `funnel_events` | Signed-out visits: landing, clicks, sign-up. Read with `supabase/diagnostics/funnel_report.sql`. No IP or user agent, and Do Not Track is honoured. |
| `shares`, `share_hits` | Each share gets an 8-character token; hits are link-preview fetches and clicks. Read with `share_report.sql`. |

Neither has API access: they are written through `log_*` RPCs and read in the SQL editor.

### RPCs

About 45 are called from the client or functions. They follow a naming pattern: `get_*` reads
something several tables wide in one request, `search_*` powers a directory or picker,
`log_*` records an event, `upsert_*` writes to the shared catalog. Find callers with
`grep -rn "rpc('" src netlify`. The ones worth knowing first:

| RPC | Purpose |
|---|---|
| `upsert_book` | The only way the client adds or enriches a catalog row. Matches on `normalized_key`, fills nulls. |
| `find_book_by_client_key` | Resolves a `/book/…` address, including those shared before v0.72.3. |
| `get_curated_catalog` | The Vault. |
| `get_oracle_quota`, `consume_oracle_call` | The quota: check before, charge after success. |
| `is_pro`, `pro_free_limit` | Who is Pro, and what Free may create. Triggers enforce the limits; `useProLimits.js` only explains them early. |
| `can_view_shelf` | The privacy rule for shelves, used by RLS. Never re-check privacy in JS. |
| `get_dashboard_clubs_summary` | All of a reader's clubs in one call. |

## Server functions and scheduled jobs

| Function | Does |
|---|---|
| `claude.js` | The Oracle proxy: verifies the session, checks the quota, allowlists models, caps sizes, charges only on success |
| `book-teaser.js` | The signed-out Oracle teaser: cached, with a daily cap |
| `hardcover.js`, `googlebooks.js`, `prh.js`, `wikipedia.js`, `goodreads-rss.js` | Book data proxies and the Goodreads import |
| `create-checkout-session.js`, `manage-subscription.js`, `paddle-webhook.js` | Payments (Paddle) |
| `send-notification-email.js` | Email, called by a Supabase webhook on `notifications` |
| `sitemap.js`, `share-card.mjs` | `/sitemap.xml`; share images |
| `catalog-crawl.mjs` | Adds well-known books to the catalog, **hourly** |
| `edge-functions/og-prerender.js` | For crawlers only (by user agent): fills in title, meta, structured data and content. Browsers pass straight through |

| GitHub workflow | When | Notes |
|---|---|---|
| `ci.yml` | Pushes to `main` and every PR | Lint, build, test, in that order: some tests read `dist/` |
| `nightly-curation.yml` | Daily, 07:00 UTC | **Spends Anthropic credit**, capped per run. Genres, complexity, depth |
| `catalog-maintenance.yml` | Mondays, 06:00 UTC | Free sources only on the schedule |
| `list-notifications.yml` | Daily, 16:00 UTC | Anthology digests |

## Architecture notes

### Book identity — why the key is not the ISBN

`compute_book_key(title, author)` decides whether two rows are the same book.
Author is the least reliable field in the catalogue, so the obvious question is
whether ISBN should replace it. It should not, for three reasons:

1. **Coverage.** A key that is NULL for part of the table cannot be the key.
   Books published before 1970 have no ISBN at all, and the catalogue carries a
   standing backlog of rows the free passes cannot resolve — that backlog is the
   subject of the `catalog-review` issue `catalog-maintenance.yml` opens.
2. **Granularity.** ISBN identifies an *edition*, not a *work*. Hardcover,
   paperback, Kindle, translation and reissue each carry their own. The app is
   about works — "have I read this?" not "have I read the 1993 Doubleday
   printing?" — so keying on ISBN would fragment the catalogue considerably
   worse than the current key does, not better.
3. **Accuracy.** ISBNs in this catalogue are sometimes wrong. Of the 17
   ISBN-sharing pairs found in v0.63.2, two are genuinely different works that
   collided on a bad number.

ISBN is therefore a *corroborating* signal, not an identity. It is used that way
in `useStacks` (ownership) and should be used that way in `upsert_book` — as a
secondary lookup when `normalized_key` misses, gated on the titles also matching,
so a bad ISBN cannot merge two unrelated books. `books_isbn_idx` already exists
for it.

There is a better signal available and currently unused: `books.hardcover_id` is
a *work-level* identifier from a source that has already done the disambiguation.
`upsert_book` accepts it, stores it and coalesces it on update, but never
searches by it, and there is no index on the column. The natural matching order
is `hardcover_id` (exact, work-level) → ISBN + title corroboration (edition-level)
→ `normalized_key` (fuzzy fallback).

The full answer is the works/editions split that OpenLibrary and Hardcover both
model, with reader shelves pointing at works. That is a large migration and is
not obviously worth it before v1.0 — the layered matching above addresses the
same failures for a fraction of the cost.

### How things flow

**API proxies.** Every key stays in `netlify/functions/`. Locally you need `netlify dev` to make
them answer.

**Lookup chain.** When the app needs metadata for a book:
1. Hardcover (best metadata + structured series)
2. OpenLibrary (broadest coverage, no auth)
3. Wikipedia (best descriptions)
4. Merge results to fill nulls

**Genres vs. categories.** Two parallel systems:
- `genres` — canonical taxonomy, the same for everyone, curated by the Oracle and by hand.
- `categories` — readers' own free-form tags.

**Categorization runs at night, not in the app.** A reader used to press a button and pay for it
from their own quota, for data everyone benefits from. Since v0.61 the nightly workflow does it
with the service role. The prompt is in `batch-scripts/manual/oracleBatch.mjs`.

**An Oracle call.** View → `lib/oracle/` builds the prompt (taste profile, mood, level, goal,
what to avoid) → `claude.js` checks the quota and calls Claude → a successful call is charged →
the picks are logged in `oracle_recommendations`, so a later "added to wishlist" or "finished"
can be traced back. If the quota can't be read, the call is refused, not given away.

**The Vault.** `get_curated_catalog()` returns every book wishlisted by a curator. It is what the
Oracle draws from when AI is off, and the source pool for generated Passages.

**Paying.** The server creates the Paddle transaction and the browser only opens it, so price and
reader can't be tampered with. The webhook is what makes someone Pro. An unknown status changes
nothing: guessing "free" once downgraded a paying reader. Register the webhook on the **www**
host: the bare domain redirects, and Paddle counts a redirect as a failed delivery.

**Privacy of shelves.** A follow is not a permission: anyone can follow anyone. What a follower
sees is decided by `profiles.shelf_visibility`, enforced in the database by `can_view_shelf()`.

**Joining a club.** By invite link (`/join/:token`, which shows the club's name before sign-in),
or from the public directory (`/clubs/discover`), where the club's `join_mode` and `max_members`
decide between joined, pending and waitlisted.

**Session progress.** Nothing is stored per session: `get_session_detail` joins the members with
their `currently_reading` row for that book.

**Discussion and polls.** `SessionDiscussion` and `ClubPolls` fetch and write through `useClubs()`;
`CommentThread` only renders. An Oracle poll is an ordinary poll whose three options came from
Claude, and the winner pre-fills the next session.

**Notification triggers must never block what they announce.** They run inside the same
transaction, so one that raises undoes the row it fired for. Until v0.79.1 four of them named
columns that didn't exist, and nobody could create or join a club, ask a question or start a
poll. Each now catches its own errors and logs a warning. Postgres doesn't check column names in
a function until it runs: after changing one, run `npx supabase db lint`.

**Multiple Passages.** `state.plans` holds them all; `state.currentPlan` is the newest, kept for
older callers.

**Activity feed.** The Dashboard builds it from state already loaded, with no extra query.

**Guests.** Signed-out state is mirrored to `localStorage` under `wishlist_oracle_state_v2`.
Nothing syncs, and Anthologies and clubs need an account.

**Session cache.** `contexts/data/cache.js` keeps the signed-in state in `sessionStorage`, so new
tabs render instantly. It is keyed by user, expires after 30 minutes, and is trusted only while
two stamps still match: `catalog_meta.version` (did the catalog change?) and a shelf stamp, the
count and newest `read_books.updated_at` (did this shelf change elsewhere?). They only decide
whether the cache is *usable*; neither overwrites state in memory, so there is no
background-refresh race. Before v0.65 only the first existed, and a date corrected outside the
tab stayed wrong for 30 minutes, even after a hard refresh.

**Styles.** `src/styles/main.scss` is the single entry point and loads every partial with `@use` (Dart Sass modules) in four layers: foundation (tokens, themes, reset, typography, global) → `layout/` → `components/` → `pages/`. Conventions — naming, state classes, tokens, breakpoints — are in [`src/styles/README.md`](../../src/styles/README.md).
