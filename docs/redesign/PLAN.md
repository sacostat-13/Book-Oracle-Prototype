# Site redesign plan

**Branch:** `design/dashboard-impeccable` (PR #23). Every phase lands on this branch as its own run of commits.
**Started:** 2026-12-07, with the Dashboard (done, under review).
**Source of truth:** `design.md` at the repo root. Every phase that settles a new rule writes it there before moving on.

## Goal

Every signed-in page reads as one product: built for this app, not assembled from defaults. It should be clear on first look and comfortable in both themes, both languages and both widths.

The Dashboard is the reference. It gives us:
- the reading desk
- the folio ("p. 112 of 288")
- the shelf ledger
- body-face labels
- the reading log
- one two-column grid
- lists before cards

The landing page and ShareCard exports are out of scope (see "Not in this plan").

## Tools and what each one is for

| Tool | Role |
|---|---|
| **Impeccable** | Direction. For each page, pick the mode and then run the matching passes: `critique` to score it, `distill` to cut what it doesn't need, `layout`, `typeset`, `clarify` for copy, `polish` at the end. Modes: **Operate** (shelves, Profile, clubs, settings), **Read** (About, legal, changelog), **Persuade** (landing, held). |
| **Hallmark sloplint** | The mechanical gate. Run it on the compiled CSS plus the page's JSX before and after each phase, and report the change in findings in the commit. Floor findings block the phase. |
| **Capture harness** (`/home/claude/cap`) | Before/after screenshots with stubbed Supabase and populated fixtures: 2 themes × 2 languages × 1440/390, plus empty states. |
| **Playwright CLI** (on Simon's machine) | Final check with the real signed-in account before each checkpoint. Fixture data can't catch everything. |
| **`/impeccable init`** (on Simon's machine) | Writes `PRODUCT.md` once, so later Impeccable runs share the brief. |
| TasteSkill | Held for a future landing refresh (Persuade). Not used on app pages. |
| Awesome Design | Reference reading only (its editorial and publication systems). Never installed as a style: our look is locked in `design.md`. |

## The loop, per page

1. **Before.** Capture the page in every combination (populated and empty) and run sloplint. Write a 4-line read: what the page is for, what works, what reads as generated, what's broken.
2. **Direction.** Choose the Impeccable mode and name the page's one job. List what the page must show on its first screen.
3. **Build.** Work in this order: shared components first, then the page's own SCSS and JSX, then i18n in both catalogs.
4. **After.** Recapture, rerun sloplint, `eslint src`, `vite build`.
5. **Commit.** One commit per page or per closely related group. The message records the sloplint change and any bugs found.
6. **Checkpoint.** Simon reviews the screenshots and checks the page signed in (Playwright CLI) before the next phase starts.

**Exit criteria for a page:**
- no Floor findings
- no hardcoded English in the Spanish UI
- dates and numbers in the app language
- every control has a focus ring
- populated and empty states both checked
- `design.md` updated if a new rule came up

## Phase 0: Foundations (before any page)

Shared pieces every page uses. Doing them first means no page gets fixed twice.

- **Labels.** Move `%label` and `%focus-ring` out of `_dashboard.scss` into a shared partial. Replace mono, uppercase or tracked labels in shared components: `_cards`, `_forms`, `_shelf-filters`, `_oracle-quota`, `_badges`, `_progress`, `_share` (UI only, not exports), plus footer column heads.
- **Page header.** One `PageHeader` component: breadcrumb in the body face (no mono, no middle dots), the h1 with at most one accent on the noun, and a count line.
- **Buttons.** `.btn-accent` and the nav Oracle button become roman. Check every button variant for its focus ring and its disabled state (opacity alone isn't enough).
- **Inputs.** Focus is drawn with `outline`, not `border`.
- **Folio and the reading log** become shared components. Book pages, Library and Profile will reuse them.
- **Cover placeholder.** Replace the generic book icon with a typeset placeholder (the title set on a tinted cover), so books without covers still read as books.
- **Empty states.** One pattern: a line of Oracle voice plus one action. No ornament stack.
- **Shared Dashboard classes.** ReaderProfile and the club forms still borrow `db-cr-*` and `db-stats-grid`. Rehome them in their own files.

## Phase 1: Shelves (Operate). Wishlist, Library, Read Next, Currently Reading

These four share `LibraryCoverGrid`, `ShelfFilters`, `SelectionBar`, `EmptyState` and the grouping hooks. Redesigning one alone would make it diverge from the others.

**One job:** find a book on your shelf and act on it.

- **Header.** "Wishlist" plus "12 books" and one primary action, **Add books** (Bulk import moves inside it). No "FILTER" eyebrow.
- **Toolbar.** One line: search, genre, more filters, the List/Covers switch (sentence case), Select. On phones it collapses behind a Filters button.
- **Rows.**
  - Cover (or the typeset placeholder), *italic title*, author, then one quiet meta line: genre, pages, year.
  - **One visible action per row**, chosen by the shelf: Wishlist → "Start reading", Library → your rating, Read Next → "Start". Everything else (Read Next, Remove, Move to…) sits in a row menu.
  - Remove is never red at rest. It stays a calm menu item until the confirmation step. Today the Wishlist shows 36 buttons for 12 books; this brings it to 12.
- **Group labels.** Body face, sentence case: "Everything else (12)". No middle dots.
- **Covers view.** Same grid and gutter as the Dashboard, consistent cover proportions, title and author under each cover.
- **The Oracle at the top of the Wishlist.** A single line: "Let the Oracle choose from these 12", linked to the Spark draw. One per page, in the Oracle's voice. The Wishlist is what the Spark reads, so this ties them together.
- **Currently Reading page.** Same desk card as the Dashboard (folio, Continue reading), one per book, in a single column.
- **Library.** The rating sits in the row's meta position: stars, or "Rate" when there's none.
- **Selection mode.** The bar is pinned to the bottom with the count and actions; its labels use the body face.

## Phase 2: Book page and its family (Read plus Operate)

**Done in v0.78** (branch `design/phases-2-4`).

BookPage (1,764 lines), SeriesPage, GenrePage, FamilyPage. Styles: `_book-pages` (3,144 lines, the largest file), `_bookpage-extensions`.

- Lead with the book: cover, title, author, then your state with it (folio if reading, rating if read, "Start reading" if wishlisted).
- Description and Oracle notes in Read mode: measure 60–75 characters, EB Garamond at a comfortable size.
- Metadata (pages, year, ISBN) is one quiet definition list. ISBN is the one place mono belongs.
- Series: a numbered list of volumes, with your state on each.
- Last remaining Special Elite use (`_book-pages.scss:207`): remove it.
- Split `_book-pages.scss` along the way (the code standard is under about 1–2K lines per file).

## Phase 3: Profile and social (Operate)

**Done in v0.78** (branch `design/phases-2-4`).

Profile (1,963 lines, the largest view), ReaderProfile, Kindred.

- Profile tabs become sentence-case labels. Overview leads with the year (folio-style progress toward the goal) and the Reading Sky.
- Settings sections: one column, grouped, each with a heading and plain labels.
- Kindred and reader pages use the reading log component for activity.
- Fix the `reader`/`friend` naming wherever else it's read.

## Phase 4: The Oracle (Operate, in the Oracle's voice)

**Done in v0.78** (branch `design/phases-2-4`).

OracleFork, OracleAsk, OracleSimilar, OracleCategories, Stacks.

- The Oracle's voice (italic serif) belongs to its prompts and reasons only. Controls stay roman.
- One quota display pattern (the badge). The quota bar duplicates it today.
- Results are a list of books with the reason under each, not a card grid.
- The Stacks: the cover wall stays (it's that page's whole point); only its labels and controls change.

## Phase 5: Passages and Anthologies (Operate)

**Done in v0.78** (branch `design/phases-2-4`).

PlanCreate, PlanView, PlanList, Lists, ListView, ListDetail, ListDirectory, CuratedLists.

- A Passage is a sequence: a numbered list of books with a folio for the current one.
- An Anthology is a set: a covers grid with the curator's line under the title.
- The create flows become one column with step headings, no card per field.

## Phase 6: Book clubs (Operate)

**Done in v0.78** (branch `design/phases-2-4`).

BookClubs, BookClubDetail, BookClubCreate, SessionDetail, SessionCreate, ClubDirectory, JoinClub. Styles: `_clubs` (21 mono uses, 14 uppercase).

- A club page leads with the current session: book, folio for the group, next date.
- Polls and the discussion use the reading log pattern.
- Session badges as sentence-case tags (already done on the Dashboard).

## Phase 7: Onboarding, scanner and modals

**Done in v0.78** (branch `design/phases-2-4`).

`_onboarding`, `_scan`, `RatingModal`, `ConfirmDialog`, `BulkImport`, `CoachMark`.

- Onboarding steps: one question per screen, in the Oracle's voice, with plain choices.
- The scanner stays theme-independent (dark camera view), per its spec. Only labels and focus change.
- Modals: centred; title as an h2; one primary action.

## Phase 8: Read pages

**Done in v0.78** (branch `design/phases-2-4`).

About, Terms, Privacy, Refund, Changelog, Sitemap, NotFound.

- Read mode: measure, heading rhythm, no cards.
- Changelog as a log (date column, entries), reusing the reading log layout.
- The About page's accent stays (it's one of the four kept on purpose).

## Not in this plan

- **Landing page and `_landing-story.scss`.** Locked in `design.md` as the reference. A future refresh would be its own Persuade project.
- **ShareCard exports.** An export format with its own mono metadata.
- **Brand mark and wordmark.** The footer wordmark is fixed in Phase 0 to match the brand kit, but the mark itself doesn't change.

## Order and checkpoints

| # | Phase | Checkpoint |
|---|---|---|
| 0 | Foundations | Dashboard plus one shelf page still look right; sloplint shows the shared-component findings gone |
| 1 | Shelves | Wishlist and Library signed in, populated and empty |
| 2 | Book page family | A book you're reading, one you've read, one on your wishlist, a series |
| 3 | Profile and social | Your profile, a reader you follow, Kindred |
| 4 | Oracle | Each Oracle entry point, with and without quota |
| 5 | Passages and Anthologies | Create one of each |
| 6 | Book clubs | A club with an active session |
| 7 | Onboarding, scanner, modals | A new account from scratch |
| 8 | Read pages | Both languages |

## Risks

- **One long-lived branch.** PR #23 grows with every phase, and nothing ships until the end. Merging `main` into the branch at each checkpoint keeps the conflicts small. Fixes needed in production (like the Kindred "?" bug) get their own small branch off `main`.
- **Shared classes.** Several pages borrow other pages' classes. Phase 0 rehomes the known ones, and every phase greps for its classes outside its own files before deleting anything.
- **Populated states.** Fixtures can't hold every real shape of data. Playwright CLI with the real account is the final check.
- **i18n.** Every new or changed string goes into both catalogs in the same commit, with voseo in Spanish.
- **Release notes.** One bilingual `releases.js` entry for the whole redesign when it ships. No entries per phase.
