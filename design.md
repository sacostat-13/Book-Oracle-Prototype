# The Books Oracle — Design System (locked)

This is the locked design system for thebooksoracle.com. It records decisions that were already made and tested, so any agent auditing or changing the UI treats them as fixed, not open.

- **Product:** a dark-academia reading companion built around an AI "Oracle". React + Vite SPA, SCSS.
- **Audience:** readers, bilingual English / Latin American Spanish (Rioplatense, voseo). Every user-facing surface ships in both languages.
- **Genre:** antiquarian / printed-page. The app should read like a well-set book or a library catalogue, not a SaaS dashboard.
- **Source of truth:** `src/styles/_tokens.scss` (SCSS tokens, type ramp, breakpoint map and mixins) and `src/styles/_themes.scss` (`--ro-*` CSS custom properties per theme). This file describes those files. If the two disagree, the SCSS wins, and the disagreement is itself a finding.

---

## Typography

Three families, each with one job:

| Role | Family | Used for |
|---|---|---|
| Display | **Instrument Serif** | Page titles, `h1`/`h2`, section headings, the wordmark |
| Body | **EB Garamond** (weights 400/500/600, italic 400/500) | Running text, quotes, buttons, captions, form controls |
| Mono | **IBM Plex Mono** | Code, ISBNs and measurements only, plus ShareCard export metadata. Not for labels (see Hierarchy) |

- `$ro-font-body` is `'EB Garamond', Georgia, 'Times New Roman', serif`. **Inter is retired. Do not reintroduce a sans-serif body face.**
- The body ramp is compensated for EB Garamond's small x-height (6.0px vs Inter's 8.0px at 14px): `body` 16, `body-lg` 18, `caption` 13. Do not "fix" body copy back down to 14px.
- Type ramp roles: `display`, `h1`, `h2`, `section`, `quote`, `title`, `body-lg`, `body`, `button`, `caption`, `label`, `overline`. Use `ro-type()` or the `.t-*` utilities. Don't hardcode new `font-size: Npx` values.
- Special Elite has one remaining use in `_book-pages.scss` and is slated for removal. Don't add new uses.
- Numbers (stats, streaks, counts, page numbers) are roman with `font-variant-numeric: tabular-nums`.

### Italic has one meaning

Italic marks **works and voice**, nothing else:

- ✓ Titles of books, series and editions (`.t-booktitle`)
- ✓ The Oracle's voice (its suggestions, reasons and prompts)
- ✓ Quiet asides: empty states, `::placeholder`
- ✓ Inline `<em>` in prose
- ✗ Never: headings, author names, people's names, buttons and CTA labels, links, numbers, plan/club/session titles (those aren't works), settings labels

An italic header is a bug here, not a style.

### Accent (two-tone titles)

- Markup is `<span class="accent">`, which sets **colour only, never italic**. It lives in the i18n catalogs (`en.json`, `es.json`), not in SCSS.
- At most **one accent per page heading, on the noun**: the thing the page is about, or the object of an action page. Examples: "***Books*** I've Read", "Refund ***Policy***", "***Clubes*** de lectura".
- **No accents in repeated grids or lists** (quick links, card grids, the Oracle fork options). One accented word per page heading at most. Never combine an accent with a gradient, a stroke and italic on the same element.
- The Dashboard greeting carries no accent: a head is one colour.

---

## Colour and themes

- **Brand:** Ink `#16213A`, Gold `#C9A15B` (accent only), Parchment `#F5EFE4`.
- **Themes:** `theme-dark` is the **default**. Parchment light (`#F2E8CF` ground) is the opt-in second theme. Public marketing pages force parchment (`_landing.scss`).
- Colours come only from `--ro-*` custom properties and the semantic text tokens `--text-primary` through `--text-ghost`. **No hardcoded `rgba`/hex in component SCSS, and no unprefixed variables** (`--gold`, `--border`).
- The parchment palette is deliberate and not up for review.

---

## Shape and surfaces

- **Radius scale:** `sm 8` / `md 12` / `lg 16` / `xl 20` / `pill 999`, plus `50%` for avatars and dots. Values in between (9, 10, 13, 14px) are drift, not design.
- **Default card:** flat `var(--ro-surface)` with `var(--ro-radius-lg)` and **no stroke, no gradient**. Spacing or a hairline rule separates stacked widgets.
- **Strokes** only where an edge does real work: popovers and dropdowns, modals, the comment composer, cover art.
- **Gradients** are rare and intentional (for example the highlighted Oracle card). The old `linear-gradient(150deg, surface, surface-3)` + 1px stroke + 14px card is retired.
- **Inset cream frame** (`inset 0 0 0 4px accent, inset 0 0 0 5px accent-line`, a single mixin): at most one per viewport, reserved for the Oracle's voice or a recommended choice. It works because it's rare.
- `backdrop-filter` is limited to the nav, modal scrim, book-page header, dashboard and landing.
- Modals are always centred vertically and horizontally.

---

## Hierarchy and labels

- Section hierarchy uses real headings: `<h2>` in Instrument Serif **roman**, as stored in i18n (never uppercased by CSS). No glyph before a heading.
- **No eyebrows.** No small line above a heading that only announces it. Delete it and let the heading speak.
- **Labels are the body face**, a step smaller than the text they label, muted, sentence case, **untracked** (`letter-spacing: 0`, no `text-transform: uppercase`). This covers stat labels, dates, units, tags, badges, meta lines and settings labels. Dashboard placeholder: `%label`.
- Mono is for code, ISBNs and measurements, never as a "technical" costume on labels.
- ShareCard (1080×1080 export) keeps its mono metadata. It's an export format, not an app screen.
- No characters as icons (↗ ▤ ◈ ❧ ☩ ✦ after a label). Icons are SVG, one stroke weight, or there is no icon.
- No arrows glued to link text ("Full stats →"). A link names where it goes.
- No strings joined with middle dots. Use line breaks, columns or sentences.

---

## App screens (Dashboard is the reference)

The app is an *Operate* surface: the reader came to do something. The world lends type, palette, density and one signature move. It never supplies the layout or invents controls.

- **Signature move: the folio.** Reading progress is set as a printed page number, "p. 112 of 288" in EB Garamond old-style figures, over a 2px gold rule that fills. Use it wherever progress through a book appears.
- **Lead with the reader's own material.** The first screen shows the book in hand and the Oracle's next suggestion (the "desk"), not a greeting above stat cards.
- **Figures are said once.** A count appears in one place on a screen. Where it can, a figure is also the link to its shelf (the Dashboard's shelf ledger).
- **Lists before cards.** Rows divided by hairlines inside one flat surface, not a card per item. Cards (flat `--ro-surface`) group a widget's content; never a card inside a card.
- **One visible action per row.** Everything else goes in the row's menu (`RowMenu`). Remove is never a red button at rest; it is a menu item and is confirmed.
- **Navigation isn't repeated as content.** Destinations already in the nav aren't re-listed as tiles; secondary destinations get a plain link list.
- **Progress fills animate `transform: scaleX()`**, never `width`. Transitions name their properties; never `transition: all`.
- **Every control has a visible `:focus-visible` ring** (2px gold outline, 3px offset). Disabled means opacity plus `cursor: not-allowed` plus a muted colour.
- **Dates and numbers use the app language** (`toLocaleDateString(lang)`, `toLocaleString(lang)`), never the browser default.

### Shared building blocks

| Need | Use | Where |
|---|---|---|
| A quiet label | `@include tokens.ro-label($size)` | `_tokens.scss` |
| A focus ring | `@include tokens.ro-focus-ring` | `_tokens.scss` |
| Reading progress | `<Folio progress={readingProgress(book, editions)} />` | `components/Folio.jsx` |
| Dated activity | `<ReadingLog>` + `<LogRow>` | `components/ReadingLog.jsx` |
| A book with no cover | `<CoverThumb>` (typeset cover: title on a tinted cloth; initial below 56px) | `components/CoverThumb.jsx` |
| An empty space | `<EmptyState title body action />` (no ornament by default) | `components/EmptyState.jsx` |
| A page header | `.page-head` with `__title` and `__lead`; `__eyebrow` only for a real breadcrumb | `_global.scss` |
| A progress bar | `.progress__fill` with `--val` (a percentage), revealed by `clip-path` | `components/_progress.scss` |
| A shelf page | `ShelfHeader`, `ShelfToolbar`, `ShelfSection`, `ShelfList` + `ShelfRow` | `components/shelf/Shelf.jsx` |
| Secondary row actions | `<RowMenu label items />` (keyboard: arrows, Escape) | `components/shelf/RowMenu.jsx` |
| Adding books | `<AddBooksChooser target open onClose />` from a page's own button | `components/AddBooksChooser.jsx` |
| A breadcrumb | `<Breadcrumb items label />` (ordered list; separators drawn by CSS) | `components/Breadcrumb.jsx` |
| A book with no cover, large | `<BookCover>`: the same typeset cloth as CoverThumb, scaled by container units | `components/BookCover.jsx`, `_global.scss` (.placeholder) |
| A row that navigates | `{...rowLinkProps(onOpen)}` on the row (focusable, Enter/Space) | `lib/util/a11y.js` |
| An Oracle result | `<BookCard book reason />` inside `<ul className="oracle-results">`: the reason in the Oracle's voice, one action | `components/BookCard.jsx`, `pages/_oracle.scss` |
| Facts about a thing | a `<dl>` of rows (label left, value right), not tiles or pills | `pages/_book.scss` (.bp-details), `pages/_profile.scss` (.pf-stats) |

The type ramp's `label` and `overline` roles are the same quiet body-face label, and the `button` role is roman.

## Layout and responsive

- The breakpoint map is `$ro-bp` (five tiers, including `tablet: 768` and `midnav: 1180`) with the mixins `ro-up` / `ro-down` / `ro-between`. Use them. No new hardcoded `@media` widths.
- Content grids prefer `auto-fill` / `auto-fit minmax()` over fixed column counts.
- Prose line length should be 60–75 characters.
- **Spanish runs ≥25% longer than English** in short strings. Labels, buttons and tracked text have to survive the Spanish copy, including accented capitals (Á, Ó, Ñ).

---

## Motion

- GSAP + Lenis on the landing page (scroll-linked `GoldThread` motif).
- Every animation honours `prefers-reduced-motion: reduce`: travel becomes a short opacity cross-fade, and information and haptics are kept.

---

## Voice and copy

- **The Oracle offers guidance, never ownership.** Copy preserves the reader's agency. ✓ "From your own shelf, the Oracle found tonight's book." ✗ "You didn't choose — the Oracle chose for you."
- No invented metrics, testimonials or counts.
- No "Unlock / Discover / Elevate" SaaS verbs and no tricolon padding.
- Spanish is Rioplatense (vos), not neutral or Spain Spanish.

---

## Do not touch

1. **Landing page architecture and copy** (`src/views/Landing.jsx`, `_landing-story.scss`): a three-act scroll narrative (`GoldThread → ActSpread → RiteSuggestion → RitePath → RiteRecord → Companions → Offering → Questions → Claim`). It uses its own `--lps-serif` / `--lps-mono` and has no sans-serif. It is the reference the app pages converge *toward*.
2. **The parchment palette.**
3. **The brand mark and wordmark** (`docs/brand/`, regenerated by `docs/brand/src/build.py`).
4. **i18n strings beyond casing and accent placement.** Copy changes go through the owner.

---

## Known debt (confirm progress, don't treat as new findings)

These were measured in the September 2026 originality audit (v2). An audit should report whether each has moved:

- ~488 hardcoded `font-size: Npx` values bypassing the type ramp (clustered at 10–14px)
- ~90 ad-hoc `border-radius` values bypassing the radius scale
- 19 hardcoded `@media` widths vs 4 uses of the breakpoint mixins
- 8 different `letter-spacing` values for tracked text
- Mono overlines and tracked-caps labels outside the Dashboard (`%eyebrow`-style labels in `_book-pages.scss`, `_social.scss`, `_clubs.scss`, `_misc.scss`, `.pf-overline`, footer column heads)
- Special Elite's last use

---

## Testing standard

Every visual change is checked in **both themes × both languages**: four screenshots, not one. Check populated states, not just empty ones. A signed-in session is needed for Dashboard, BookPage, Library and ShareCard.

---

## Exports

No generated token exports. **Don't emit `tokens.css`, Tailwind `@theme`, DTCG `tokens.json` or shadcn variables for this project.** The tokens already exist in `src/styles/_tokens.scss` and `src/styles/_themes.scss`, and a second copy would create the exact drift this system exists to prevent. Changes to tokens are made there.

## Provenance

Written by hand by the project owner from the project's own brand kit (Oct 2026) and the originality audit v2 (Sep 2026). Updated Dec 2026 after the Hallmark audit and the Impeccable-led Dashboard redesign (labels, app-screen rules, the folio). Not extracted from any third-party site.

## Changelog of the system

- v0.78 (Phases 2–8): no corner brackets anywhere on working pages; dates from date columns are always the reader's local calendar day (`parseIsoDate`, `localDayKey`); a passage is a sequence on shelf rows, an anthology a captioned cover grid; the changelog a log.
- v0.78 (Phases 2–4): modals have no corner brackets unless a caller opts in; glyph icons removed from every UI string (en/es); series titles are roman, book titles italic; one quota pattern on Oracle pages (the badge).
