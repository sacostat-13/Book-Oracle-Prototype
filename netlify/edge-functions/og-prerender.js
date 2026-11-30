// v0.39: OG-tag prerendering for social/link-preview bots.
//
// The client-side useDocumentMeta() hook (src/hooks/useDocumentMeta.js) sets
// title/description/OG tags after React renders — fine for Google (which
// executes JS before indexing) but useless for the bots that generate link
// previews in Slack, Twitter/X, Facebook, Discord, WhatsApp, iMessage, etc.
// Those fetch the HTML once and never run JS, so they only ever see
// index.html's generic static <title>/description.
//
// This Edge Function intercepts requests to /book/:bookKey,
// /series/:seriesName, /l/:listId, /plans/:planId, /clubs/:clubId and
// /u/:username, checks the User-Agent against known bot patterns,
// and — only for those — fetches the real entity data and rewrites
// the <head> of the served HTML before it reaches the bot. Everything else
// (real browsers, Googlebot, any path this doesn't match) passes straight
// through untouched via context.next().
//
// v0.43: lists, plans, clubs and profiles added for Share Cards. Public
// gating is inherited from what already exists rather than re-invented:
//   - lists/plans go through the same get_public_list / get_public_plan
//     RPCs the ListView share pages use — a non-public entity returns
//     null there and we simply pass through with no OG injection.
//   - clubs are only served when visibility = 'public' (v26 column).
//   - profiles render for any username, matching /u/:username page
//     behaviour (the page itself is publicly reachable).
//
// Deliberate split from sitemap.js: this function has NO status filter
// (any book with a page renders here), while sitemap.js keeps its
// status filter to verified/oracle_categorized. Rationale: the sitemap
// invites Google to index pages, which is a stronger commitment than
// just serving a preview to someone who already has the URL.



// 2026-09-01: google-inspectiontool and googleother added explicitly. Neither
// contains the substring "bot", so both fell through to context.next() and got
// the generic index.html — including its homepage canonical. Googlebot itself
// always matched via /bot/, so indexing was never affected, but URL Inspection
// ("Test live URL") in Search Console runs as Google-InspectionTool: the page
// it showed was NOT the page the indexer sees, which makes this console lie
// about exactly the pages you go there to debug.
const BOT_UA_PATTERN = /bot|crawl|spider|slurp|google-inspectiontool|googleother|facebookexternalhit|slackbot|twitterbot|whatsapp|telegrambot|discordbot|linkedinbot|pinterest|embedly|quora link preview|w3c_validator|redditbot|skypeuripreview|vkshare|outbrain|nuzzel|flipboard|tumblr|bitlybot|applebot|semrushbot|ahrefsbot/i;

// v0.74 share tracking: which link-preview crawler is fetching a shared link
// (?s=<token>, src/lib/share/shareTracking.js). A preview fetch is the best
// available sign that a share left the modal and was actually posted. Search
// crawlers are NOT previews and return null — Googlebot following a shared
// link says nothing about the share. Order matters: Apple's Messages preview
// sends "facebookexternalhit/1.1 Facebot Twitterbot/1.0" and would otherwise
// count as Facebook.
const UNFURL_AGENTS = [
  [/facebot twitterbot/i, 'imessage'],
  [/whatsapp/i, 'whatsapp'],
  [/telegrambot/i, 'telegram'],
  [/slackbot-linkexpanding|slack-imgproxy|slackbot/i, 'slack'],
  [/discordbot/i, 'discord'],
  [/linkedinbot/i, 'linkedin'],
  [/bluesky|cardyb/i, 'bluesky'],
  [/redditbot/i, 'reddit'],
  [/twitterbot/i, 'x'],
  [/facebookexternalhit|meta-externalagent|facebot|facebookcatalog/i, 'facebook'],
  [/embedly|skypeuripreview|vkshare|pinterest|tumblr|flipboard|nuzzel|quora link preview|bitlybot|outbrain/i, 'other_preview'],
];
export function unfurlAgent(userAgent) {
  const ua = String(userAgent || '');
  for (const [re, agent] of UNFURL_AGENTS) if (re.test(ua)) return agent;
  return null;
}
export const SHARE_TOKEN_RE = /^[0-9A-Za-z]{8}$/;

// v0.61.2 — www, matching Netlify's primary domain. thebooksoracle.com 301s
// here, so the previous non-www value meant every URL emitted by this file
// redirected. Google treats a redirecting sitemap entry and a canonical that
// points at a redirect as weaker signals than the real thing, and it split
// authority across two hosts. Changing the primary domain in Netlify means
// changing this in four places: index.html, robots.txt,
// netlify/functions/sitemap.js and netlify/edge-functions/og-prerender.js.
const SITE = 'https://www.thebooksoracle.com';

// v0.63.3: the local copy of bookKey()/matchesBookKey() that used to live here
// is gone. Its own comment recorded why it was a liability — the client's author
// truncation length had already drifted from it once (assumed 10, production was
// generating 11) — and the tolerant matching it grew in response was a patch over
// the real problem, which was three implementations of one algorithm.
//
// It now lives once, in SQL: client_title_key / client_author_key /
// find_book_by_client_key, migration 20260813120000. This function and the SPA
// both call it, so there is nothing left to drift.

function normalizeSeriesName(name) {
  return (name || '')
    .toLowerCase()
    .replace(/^the\s+/, '')
    .replace(/[^a-z0-9]/g, '');
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// v0.48 Branded Link Previews: build the og:image URL for the share-card
// function's landscape OG layout (?layout=og, 1200×630). Strings are built
// server-side here (i18n-agnostic English, same convention as the rest of
// this file); share-card just renders what it's given. `origin` comes from
// the request so deploy previews render their own images.
// v0.75 — MIRRORS metaDescription() / cleanText() in src/lib/util/metaText.js.
// This file cannot import from src/, and the head served to a bot must match the
// head the SPA writes once it renders. tests/meta-text.test.js checks both.
// Was `.slice(0, 200)`: mid-word cuts ("…the British forc") and the catalog's
// double spaces, straight into the snippet.
const META_DESCRIPTION_MAX = 155;
export function metaDescription(text, max = META_DESCRIPTION_MAX) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!s) return undefined;
  if (s.length <= max) return s;
  const room = s.slice(0, max - 1);
  const cut = room.lastIndexOf(' ');
  const head = (cut > max * 0.6 ? room.slice(0, cut) : room).replace(/[\s,;:.\-–—]+$/, '');
  return head + '…';
}
function cleanText(text) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  return s || undefined;
}

function ogCardImage(origin, { ornament, eyebrow, headline, sub, cover }) {
  const params = new URLSearchParams({ layout: 'og' });
  if (ornament) params.set('ornament', ornament);
  if (eyebrow) params.set('eyebrow', eyebrow);
  if (headline) params.set('headline', headline);
  if (sub) params.set('sub', sub);
  if (cover) params.set('cover', cover);
  return `${origin}/.netlify/functions/share-card?${params.toString()}`;
}

function injectMeta(html, {
  title,
  description,
  image,
  imageWidth,
  imageHeight,
  url,
  jsonLd,
  // v0.75 — `book` on book pages, with book:* properties (isbn, release date).
  // Every page used to declare og:type website, a book included.
  ogType = 'website',
  ogExtra = [],
  // v0.67 — a genre page below the index floor is reachable and linked but not
  // advertised. index.html ships a static robots meta with
  // max-image-preview/max-snippet; that is stripped below along with everything
  // else this function restates, so a noindex page has to emit its own — and a
  // page that does NOT set this keeps the permissive default it always had.
  noindex = false,
}) {
  const tags = [
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(description || '')}">`,
    `<meta property="og:title" content="${escapeHtml(title)}">`,
    `<meta property="og:description" content="${escapeHtml(description || '')}">`,
    `<meta property="og:url" content="${escapeHtml(url)}">`,
    `<meta property="og:type" content="${escapeHtml(ogType)}">`,
    ...ogExtra
      .filter(([, v]) => v != null && v !== '')
      .map(([k, v]) => `<meta property="${escapeHtml(k)}" content="${escapeHtml(v)}">`),
    image ? `<meta property="og:image" content="${escapeHtml(image)}">` : '',
    image && imageWidth ? `<meta property="og:image:width" content="${imageWidth}">` : '',
    image && imageHeight ? `<meta property="og:image:height" content="${imageHeight}">` : '',
    `<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}">`,
    `<meta name="twitter:title" content="${escapeHtml(title)}">`,
    `<meta name="twitter:description" content="${escapeHtml(description || '')}">`,
    image ? `<meta name="twitter:image" content="${escapeHtml(image)}">` : '',
    `<link rel="canonical" href="${escapeHtml(url)}">`,
    // Emitted ONLY for noindex. index.html ships
    // `index, follow, max-image-preview:large, max-snippet:-1` and every other
    // prerendered page should keep it untouched — restating it here would put
    // two robots tags on ~1,700 pages, the exact duplication the strip below
    // exists to prevent.
    noindex ? `<meta name="robots" content="noindex, follow">` : '',
    jsonLd ? `<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>` : '',
  ].filter(Boolean).join('\n    ');

  // Strip everything from index.html that this function is about to restate.
  //
  // Originally this only had to remove <title> and the description meta,
  // because index.html carried nothing else. v0.61.2 gave it a full static
  // head — og:*, twitter:*, canonical, hreflang — and appending on top of that
  // left every entity page serving TWO og:title tags, TWO canonicals, and an
  // hreflang set pointing at the homepage. Bots usually take the first tag they
  // see, which would have been the generic homepage one on all ~1,700 pages:
  // strictly worse than before the static head existed.
  //
  // hreflang goes too. The homepage genuinely is available in both languages
  // at the same URL; a book page inheriting that claim says nothing true.
  let out = html
    .replace(/<title>.*?<\/title>/is, '')
    .replace(/<meta\s+name="description"[^>]*>/i, '')
    .replace(/<meta\s+property="og:(?:title|description|url|image|image:width|image:height|image:alt|type)"[^>]*>/gi, '')
    .replace(/<meta\s+property="book:[^"]*"[^>]*>/gi, '')
    .replace(/<meta\s+name="twitter:(?:card|title|description|image)"[^>]*>/gi, '')
    .replace(/<link\s+rel="canonical"[^>]*>/gi, '')
    .replace(/<link\s+rel="alternate"\s+hreflang="[^"]*"[^>]*>/gi, '');

  // Strip the static robots meta only when this page is replacing it. Leaving
  // both would serve `index, follow` and `noindex` on the same page, and a bot
  // taking the first tag it sees would index the thin page anyway.
  if (noindex) out = out.replace(/<meta\s+name="robots"[^>]*>/gi, '');

  // Function form: titles/descriptions containing `$&` or `$'` must not be expanded.
  return out.replace('</head>', () => `    ${tags}\n  </head>`);
}


// ── v0.61.3: BODY injection ───────────────────────────────────────────────────
//
// injectMeta() only ever rewrote <head>. That was fine while index.html shipped
// an empty <div id="root">: every entity page was thin, but thin in the same
// way an empty page is thin.
//
// v0.61.2 put real fallback copy inside #root to make the HOMEPAGE indexable —
// and because the SPA serves that same index.html for every route, all ~1,700
// book and series URLs in the sitemap started serving byte-identical body copy.
// Google handles 1,700 duplicates worse than 1,700 blanks.
//
// So the fallback is now swapped for per-entity content on the routes this
// function already understands. It is written between explicit HTML comment
// markers in index.html rather than matched by a div regex, because the block
// will be edited by people who have no reason to know this function exists.
//
// ON DYNAMIC RENDERING: this runs for bots only, like everything else here.
// The injected content states the same facts the React page renders — title,
// author, description, series order — so it is within what Google tolerates,
// but their guidance treats dynamic rendering as a workaround rather than a
// destination. The real fix is server rendering these routes. Revisit if the
// app ever grows an SSR story.
const PREMOUNT_RE = /<!--PREMOUNT-->[\s\S]*?<!--\/PREMOUNT-->/;

function injectBody(html, blockHtml) {
  if (!PREMOUNT_RE.test(html)) return html; // markers gone — leave it alone
  // Function form for the same `$&` reason as injectSeed below.
  return html.replace(PREMOUNT_RE, () => `<div class="pre-mount">${blockHtml}</div>`);
}

// 2026-10-07 — THE ENTITY SEED.
//
// The PREMOUNT block above lives inside #root, so React replaces it on mount
// and what Google indexes is whatever the SPA renders next. For a book page
// that was a client-side lookup (lookUpByShareKey) and, until it answered, a
// skeleton -- or, when it failed, "Book not found" -- under the placeholder
// title "Book — The Books Oracle". Search Console's crawled HTML for
// /book/bemyalibi%7C showed exactly that, and 866 unrelated book and genre
// pages that rendered the same way were folded into one duplicate cluster
// ("Duplicate, Google chose different canonical"). See
// claude/seo-canonical-and-quality-v1-spec.md, Phase 0.5.
//
// So the row this function already resolved is handed to the SPA as JSON, in
// <head> where React never touches it. BookPage / GenrePage read it
// synchronously (src/lib/book/entitySeed.js) and render the real page on their
// first pass, with no request in the way. It is the same data the page would
// have fetched -- the same facts as the PREMOUNT body -- so nothing a crawler
// is shown differs from what a reader is shown.
//
// `<` is escaped so a description containing "</script>" cannot end the tag
// early; U+2028/2029 for old JSON-in-script parsers.
function injectSeed(html, seed) {
  if (!seed || !/<\/head>/i.test(html)) return html;
  const json = JSON.stringify(seed)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
  // Function form: a string replacement would expand `$&`, `$'` etc. if a
  // description happened to contain them.
  return html.replace(/<\/head>/i, () => `<script type="application/json" id="__ENTITY__">${json}</script>\n</head>`);
}

// A book page is not worth indexing when we cannot say who wrote it, or when
// the title is a publisher's placeholder. MIRRORS isPlaceholderBook() in
// src/lib/book/bookHelpers.js -- the SPA sets the same noindex once it renders, and
// a bot/renderer disagreement on robots is the divergence this file keeps
// fixing. sitemap.js already omits keys with an empty author half.
function isPlaceholderBook(title, author, shareKey) {
  if (shareKey && shareKey.endsWith('|')) return true;
  if (!author || /^\s*unknown author\s*$/i.test(author)) return true;
  if (/^\s*untitled\s*$/i.test(title || '')) return true;
  return false;
}

// Internal links are the point of this as much as the prose. Google discovers
// and weighs deep pages through links from other pages; 1,700 orphans reachable
// only from a sitemap is a much weaker position than 1,700 pages that reference
// each other by series and genre.
// v0.63.3: takes the precomputed share_key from public.books_share_key rather
// than recomputing it. This was the last copy of the algorithm in this file,
// and it generated the internal links Google follows — drift here meant
// advertising 404s to a crawler, the same failure sitemap.js had.
function bookLink(row) {
  const key = row?.share_key;
  // Title half must be non-empty — see the note in sitemap.js. "|author" is a
  // key that find_book_by_client_key deliberately refuses to resolve.
  if (!key || key.startsWith('|')) return null;
  return `/book/${encodeURIComponent(key)}`;
}

// A page count, or null when the row has none. Never a zero and never a guess:
// "0 pages" on a volume row reads as a broken page, and an invented number on a
// list whose entire claim is accuracy is worse than a missing one.
function pageCount(b) {
  const n = Number(b?.pages);
  return Number.isFinite(n) && n > 0 ? n : null;
}
const fmtNum = (n) => Number(n).toLocaleString('en-US');

// First-publication year, or null. Same rule as pageCount: omitted, never
// guessed. The column is the WORK's year (migration 20260930120000), and
// series_volumes already reports the earliest across collapsed editions.
function pubYear(b) {
  const n = Number(b?.first_published_year);
  return Number.isInteger(n) && n !== 0 ? n : null;
}

// `withPages` is opt-in rather than automatic because only the series page has
// a reason to carry it. `malazan book of the fallen page count` and `red rising
// series page count by book` are in the 28-day query export, and the answer is
// already in the column; the book page's "More <genre>" list answers nothing of
// the kind and does not need the noise.
function listItems(rows, { withPages = false, withYears = false, numbered = true } = {}) {
  return rows.map((b) => {
    const pos = numbered && b.position_in_series != null ? `${Number(b.position_in_series)}. ` : '';
    const pp = withPages ? pageCount(b) : null;
    const yr = withYears ? pubYear(b) : null;
    const tail = `${yr ? ` (${yr})` : ''}` +
      `${b.author ? ` — ${escapeHtml(b.author)}` : ''}` +
      `${pp ? ` · ${escapeHtml(fmtNum(pp))} pages` : ''}`;
    const href = bookLink(b);
    // An unaddressable row is listed without a link rather than dropped: the
    // title is still useful context, and a dead href is not.
    if (!href) {
      return `<li>${escapeHtml(pos)}${escapeHtml(b.title)}${tail}</li>`;
    }
    return `<li>${escapeHtml(pos)}<a href="${escapeHtml(href)}">${escapeHtml(b.title)}</a>${tail}</li>`;
  }).join('');
}

export default async (request, context) => {
  const userAgent = request.headers.get('user-agent') || '';
  const isBot = BOT_UA_PATTERN.test(userAgent);

  // This will print every single time the function triggers
  // Not a bot, or Netlify somehow routed a path this function isn't scoped
  // to — just pass through untouched.
  if (!isBot) return context.next();

  const url = new URL(request.url);
  // v0.61.2: added the VITE_ fallback, same fix as sitemap.js. Every other
  // Supabase consumer in netlify/functions reads `SUPABASE_URL ||
  // VITE_SUPABASE_URL`; these two read only the short name. If Netlify has just
  // VITE_SUPABASE_URL set, this returns context.next() on every request and
  // NO entity page ever gets its OG tags injected — every book, series, list
  // and plan shared to Slack or WhatsApp falls back to the generic site
  // preview. Silent by construction: passing through is also the correct
  // behaviour for a non-public entity, so the failure looks like normal
  // operation. The log line distinguishes them.
  const supabaseUrl = Deno.env.get('SUPABASE_URL') || Deno.env.get('VITE_SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) {
    console.error('[og-prerender] DEGRADED: no Supabase credentials — serving generic previews for every entity page.');
    return context.next();
  }

  const restHeaders = {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
  };

  // POST to a PostgREST RPC endpoint. Returns the parsed JSON result or
  // null on any failure — callers treat null as "not public / not found"
  // and pass through untouched.
  async function callRpc(name, args) {
    try {
      const res = await fetch(`${supabaseUrl}/rest/v1/rpc/${name}`, {
        method: 'POST',
        headers: { ...restHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  // v0.74: a link-preview crawler fetching a shared link. Counted before any
  // entity lookup — a preview of a page that later fails to resolve still means
  // the link was posted. Awaited: work after the response is not guaranteed to
  // finish. log_share_hit accepts 'unfurl' only from the service role.
  const shareToken = url.searchParams.get('s');
  if (shareToken && SHARE_TOKEN_RE.test(shareToken)) {
    const agent = unfurlAgent(userAgent);
    if (agent) await callRpc('log_share_hit', { p_share: shareToken, p_kind: 'unfurl', p_agent: agent });
  }

  // Shared tail for every match: get the SPA HTML, inject, respond.
  // v0.61.3: `body` is optional. Branches that pass one get the #root fallback
  // replaced with entity content; branches that don't (lists, plans, clubs,
  // profiles) keep the generic block. That is deliberate — those are private-
  // by-default share targets that the sitemap never invites Google to index,
  // so there is nothing to gain from describing them in crawlable HTML.
  async function respond(meta, body, seed) {
    const response = await context.next();
    const html = await response.text();
    const injected = injectSeed(injectMeta(html, meta), seed);
    return new Response(body ? injectBody(injected, body) : injected, response);
  }

  try {
    const bookMatch = url.pathname.match(/^\/book\/([^/]+)$/);
    const seriesMatch = url.pathname.match(/^\/series\/([^/]+)$/);
    const listMatch = url.pathname.match(/^\/l\/([^/]+)$/);
    const planMatch = url.pathname.match(/^\/plans\/([^/]+)$/);
    const clubMatch = url.pathname.match(/^\/clubs\/([^/]+)$/);
    const profileMatch = url.pathname.match(/^\/u\/([^/]+)$/);
    // v0.68 — the genre surface, all three shapes.
    //
    // /genres was previously left to pass through, on the reasoning that it is
    // "static enough to need no prerender". It is not static: its sixteen links
    // come from a fetch at runtime, so a crawler that does not execute JS saw an
    // empty shell — on the page sitemap.js submits at priority 0.8 and describes
    // as "the hub every genre page hangs off". The top of an internal link graph
    // is the last page that should depend on JavaScript.
    // The index floor, in the THIRD of three places it is written down — the
    // others are INDEX_FLOOR in src/lib/api/genreService.js (which GenrePage uses
    // for its client-side noindex) and a local const in
    // netlify/functions/sitemap.js (which uses it to decide what to submit).
    // All three must agree: a URL in the sitemap that answers with noindex is a
    // contradiction Search Console reports as an error. It was a bare `5` here
    // until v0.68, which is the version of this that is easiest to miss.
    const INDEX_FLOOR = 5;

    // Books on one or more genres, deduped, newest-cover-first — as TWO
    // QUERIES, which is the entire point of this helper.
    //
    // v0.67 asked `book_genres_view?select=book_id,title,author`. That view has
    // NO title and NO author column: it is book_genres joined to genres, and it
    // carries the GENRE's name and description, not the book's. PostgREST
    // answered 400 "column book_genres_view.title does not exist" on every
    // request, the caller did `bRes.ok ? await bRes.json() : []`, and every
    // prerendered genre page shipped with an empty book list — for two weeks,
    // silently, because an empty list and a rejected query look identical.
    //
    // That is the SIXTH time this codebase has turned a failed request into an
    // ordinary empty result, and the second time specifically on this view:
    // genreService.js carries a fifteen-line comment about the same trap, ending
    // "it will happen a third time." It did. Hence: one place, loud on failure,
    // and a probe whose stub rejects unknown columns the way PostgREST does.
    async function booksForGenres(genreIds, label) {
      if (!genreIds || !genreIds.length) return [];
      const linkRes = await fetch(
        `${supabaseUrl}/rest/v1/book_genres?genre_id=in.(${genreIds.join(',')})` +
        `&select=book_id&order=book_id&limit=400`,
        { headers: restHeaders }
      );
      if (!linkRes.ok) {
        console.warn(`[og-prerender] book_genres query failed: ${linkRes.status} ${label}`);
        return [];
      }
      const ids = [...new Set((await linkRes.json()).map((r) => r.book_id).filter(Boolean))].slice(0, 24);
      if (!ids.length) return [];
      const bookRes = await fetch(
        `${supabaseUrl}/rest/v1/books?id=in.(${ids.join(',')})&select=id,title,author,cover_url`,
        { headers: restHeaders }
      );
      if (!bookRes.ok) {
        console.warn(`[og-prerender] books hydrate failed: ${bookRes.status} ${label}`);
        return [];
      }
      return (await bookRes.json()).filter((b) => b && b.title);
    }

    const genresHub = url.pathname === '/genres';
    const familyMatch = url.pathname.match(/^\/genres\/([^/]+)$/);
    const genreMatch = url.pathname.match(/^\/genre\/([^/]+)$/);

    // Breadcrumbs, shared by both entity shapes below. Google reads these to
    // draw the hierarchy in the result itself, which for a three-level browse
    // surface is most of the point of having the hierarchy.
    const crumbs = (trail) => ({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: trail.map((c, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        name: c.name,
        item: SITE + c.path,
      })),
    });

    // ── /genres — the sixteen-shelf hub ──────────────────────────────────
    if (genresHub) {
      const [famRes, genRes] = await Promise.all([
        fetch(
          `${supabaseUrl}/rest/v1/genre_families?select=id,slug,name,description&order=sort_order.asc`,
          { headers: restHeaders }
        ),
        fetch(
          `${supabaseUrl}/rest/v1/genres?select=name,normalized_name,family_id,usage_count` +
          `&order=usage_count.desc&limit=200`,
          { headers: restHeaders }
        ),
      ]);
      const fams = famRes.ok ? await famRes.json() : [];
      const gens = genRes.ok ? await genRes.json() : [];
      if (fams.length) {
        // Each shelf lists its three most-read genres inline. Sixteen links was
        // the minimum; sixteen shelves times three is a hub that hands the
        // crawler ~64 destinations on one fetch, which is what makes the pages
        // below it discoverable without waiting for a sitemap crawl.
        const topFor = (famId) => gens.filter((g) => g.family_id === famId).slice(0, 3);
        const body = [
          `<h1>Every shelf in the library</h1>`,
          `<p>Sixteen families, and every genre on them. Start broad and narrow, or go straight to the one you already know you want.</p>`,
          `<ul>${fams.map((f) => {
            const top = topFor(f.id);
            return `<li><a href="/genres/${encodeURIComponent(f.slug)}">${escapeHtml(f.name)}</a>` +
              `${f.description ? ` — ${escapeHtml(f.description)}` : ''}` +
              (top.length
                ? ` <span>${top.map((g) =>
                    `<a href="/genre/${encodeURIComponent(g.normalized_name)}">${escapeHtml(g.name)}</a>`
                  ).join(' · ')}</span>`
                : '') +
              `</li>`;
          }).join('')}</ul>`,
          `<p><a href="/">The Books Oracle</a></p>`,
        ].join('');

        return respond({
          // v0.68 — branded preview card. Every other entity page on the site
          // has had one since v0.48; the genre surface shipped without, so a
          // shelf pasted into Slack or WhatsApp was a bare grey text row next to
          // a book link that renders a card. Nothing to do with ranking — it is
          // the difference between a link that gets clicked and one that does
          // not.
          image: ogCardImage(url.origin, {
            ornament: '☩',
            eyebrow: 'Browse by genre',
            headline: 'Every shelf in the library',
            sub: `${fams.length} shelves · ${gens.length} genres`,
          }),
          imageWidth: 1200,
          imageHeight: 630,
          title: 'Browse by genre — what to read | The Books Oracle',
          description:
            'Sixteen shelves and every genre on them — fantasy, horror, gothic, crime, poetry and more. Find your next book by the kind of book it is.',
          url: SITE + url.pathname,
          jsonLd: [
            {
              '@context': 'https://schema.org',
              '@type': 'CollectionPage',
              name: 'Browse by genre',
              mainEntity: {
                '@type': 'ItemList',
                itemListElement: fams.map((f, i) => ({
                  '@type': 'ListItem',
                  position: i + 1,
                  name: f.name,
                  url: `${SITE}/genres/${encodeURIComponent(f.slug)}`,
                })),
              },
            },
            crumbs([{ name: 'The Books Oracle', path: '/' }, { name: 'Genres', path: '/genres' }]),
          ],
        }, body);
      }
    }

    // ── Family page ──────────────────────────────────────────────────────
    // Sixteen hubs, each linking down to ~10 genre pages. This is the internal
    // link graph the 2026-08-24 postmortem found entirely absent — every
    // prerendered page then carried exactly one link, `<a href="/">`.
    if (familyMatch) {
      const slug = decodeURIComponent(familyMatch[1]);
      const famRes = await fetch(
        `${supabaseUrl}/rest/v1/genre_families?slug=eq.${encodeURIComponent(slug)}` +
        `&select=id,name,description&limit=1`,
        { headers: restHeaders }
      );
      const fam = famRes.ok ? (await famRes.json())[0] : null;
      if (fam) {
        const gRes = await fetch(
          `${supabaseUrl}/rest/v1/genres?family_id=eq.${fam.id}` +
          `&select=id,name,normalized_name,description,usage_count&order=usage_count.desc&limit=40`,
          { headers: restHeaders }
        );
        const genres = gRes.ok ? await gRes.json() : [];

        // v0.68 — books, not just sub-genre links. The page shipped as a list of
        // ten links and no book, which is a menu rather than an answer to "what
        // to read in horror" — the query this page is the best-placed one on the
        // site to win. `genre_id=in.()` over the shelf's genres, deduped, because
        // a book carries several genres and they are often on the same family.
        let books = [];
        if (genres.length) {
          books = await booksForGenres(genres.map((g) => g.id), `family="${slug}"`);
        }

        // Books BEFORE the annotated genre list, mirroring the client DOM after
        // the v0.68 reorder. The two do not have to agree — a crawler reads the
        // whole document either way — but when they disagree it is because
        // someone changed one and forgot the other, and the prerendered body is
        // the half nobody looks at.
        const body = [
          `<h1>${escapeHtml(fam.name)}</h1>`,
          books.length
            ? `<h2>Books across every ${escapeHtml(fam.name)} genre</h2><ul>${books.map((b) =>
                `<li>${escapeHtml(b.title)}${b.author ? ` — ${escapeHtml(b.author)}` : ''}</li>`).join('')}</ul>`
            : '',
          genres.length
            ? `<h2>Every genre on this shelf</h2><ul>${genres.map((g) =>
                `<li><a href="/genre/${encodeURIComponent(g.normalized_name)}">${escapeHtml(g.name)}</a>` +
                `${g.description ? ` — ${escapeHtml(g.description)}` : ''}</li>`).join('')}</ul>`
            : '',
          fam.description ? `<p>${escapeHtml(fam.description)}</p>` : '',
          `<p><a href="/genres">All sixteen shelves</a> · <a href="/">The Books Oracle</a></p>`,
        ].filter(Boolean).join('');

        return respond({
          // MUST MATCH src/views/FamilyPage.jsx's useDocumentMeta call.
          //
          // THE COLLISION. Six of the sixteen families share a name with a genre
          // on them — horror, fantasy, science fiction, gothic, romance,
          // adventure — so /genres/horror and /genre/horror are one character
          // apart and both plausibly "horror books". Left alone they compete for
          // the same query and Google picks one, usually the weaker.
          //
          // The family wins the intent phrase ("what to read") because it spans
          // every sub-genre AND now carries books; the genre page keeps the
          // plain noun. Deliberately NOT a cross-page canonical: these are not
          // duplicates — different content, different jobs — and Google ignores
          // a canonical between pages it can see are different, so it would buy
          // nothing and hide the hierarchy the breadcrumbs state honestly.
          image: ogCardImage(url.origin, {
            ornament: '☩',
            eyebrow: 'A shelf',
            headline: fam.name,
            sub: `${genres.length} ${genres.length === 1 ? 'genre' : 'genres'}`,
            // The first covered book on the shelf, so the card shows a book
            // rather than only type. undefined when the wall is empty — the
            // card layout handles its absence, an empty string does not.
            cover: (books.find((b) => b.cover_url) || {}).cover_url || undefined,
          }),
          imageWidth: 1200,
          imageHeight: 630,
          title: `${fam.name} — what to read | The Books Oracle`,
          description: (fam.description || `Every genre on the ${fam.name} shelf.`).slice(0, 200),
          url: SITE + url.pathname,
          jsonLd: [
            {
              '@context': 'https://schema.org',
              '@type': 'CollectionPage',
              name: fam.name,
              ...(fam.description ? { description: fam.description.slice(0, 300) } : {}),
              // mainEntity/ItemList, not hasPart: ItemList is the shape Google
              // documents for a list page, and it is the one that can carry
              // position. hasPart parsed but told it nothing about order.
              mainEntity: {
                '@type': 'ItemList',
                itemListElement: genres.slice(0, 20).map((g, i) => ({
                  '@type': 'ListItem',
                  position: i + 1,
                  name: g.name,
                  url: `${SITE}/genre/${encodeURIComponent(g.normalized_name)}`,
                })),
              },
            },
            crumbs([
              { name: 'The Books Oracle', path: '/' },
              { name: 'Genres', path: '/genres' },
              { name: fam.name, path: url.pathname },
            ]),
          ],
        }, body);
      }
    }

    // ── Genre page ───────────────────────────────────────────────────────
    if (genreMatch) {
      const slug = decodeURIComponent(genreMatch[1]);
      const gRes = await fetch(
        `${supabaseUrl}/rest/v1/genres?normalized_name=eq.${encodeURIComponent(slug)}` +
        `&select=id,name,description,usage_count,family_id,genre_families(slug,name)&limit=1`,
        { headers: restHeaders }
      );
      const genre = gRes.ok ? (await gRes.json())[0] : null;
      if (genre) {
        // Books and sibling genres in parallel — the links ARE the page's
        // entire point: a genre page that lists no books and no siblings is the
        // thin page Search Console declined in August.
        const [books, sRes] = await Promise.all([
          booksForGenres([genre.id], `genre="${slug}"`),
          genre.family_id
            ? fetch(
                `${supabaseUrl}/rest/v1/genres?family_id=eq.${genre.family_id}&id=neq.${genre.id}` +
                `&select=name,normalized_name&order=usage_count.desc&limit=24`,
                { headers: restHeaders }
              )
            : Promise.resolve(null),
        ]);
        const siblings = sRes && sRes.ok ? await sRes.json() : [];
        const fam = genre.genre_families || null;

        const body = [
          // `genre.name`, not "<name> books" — the client renders the bare
          // name and Google runs the JS, so the rendered h1 is the bare name
          // whatever this says. "books" earns its keyword in the <title>, the
          // h2 and the description, where nothing overwrites it.
          `<h1>${escapeHtml(genre.name)}</h1>`,
          genre.description ? `<p>${escapeHtml(genre.description)}</p>` : '',
          fam ? `<p>On the <a href="/genres/${encodeURIComponent(fam.slug)}">${escapeHtml(fam.name)}</a> shelf.</p>` : '',
          books.length
            ? `<h2>Books shelved as ${escapeHtml(genre.name)}</h2><ul>${books.map((b) =>
                `<li>${escapeHtml(b.title)}${b.author ? ` — ${escapeHtml(b.author)}` : ''}</li>`).join('')}</ul>`
            : '',
          siblings.length
            ? `<h2>Related genres</h2><ul>${siblings.map((g) =>
                `<li><a href="/genre/${encodeURIComponent(g.normalized_name)}">${escapeHtml(g.name)}</a></li>`).join('')}</ul>`
            : '',
          `<p><a href="/genres">All sixteen shelves</a> · <a href="/">The Books Oracle</a></p>`,
        ].filter(Boolean).join('');

        return respond({
          // MUST MATCH src/views/GenrePage.jsx. The plain noun, not the intent
          // phrase — the family page owns that; see the collision note above.
          image: ogCardImage(url.origin, {
            ornament: '☩',
            eyebrow: fam ? fam.name : 'A genre',
            headline: genre.name,
            sub: `${genre.usage_count || 0} ${(genre.usage_count || 0) === 1 ? 'book' : 'books'}`,
            cover: (books.find((b) => b.cover_url) || {}).cover_url || undefined,
          }),
          imageWidth: 1200,
          imageHeight: 630,
          title: `${genre.name} books | The Books Oracle`,
          description: (genre.description || `Books shelved as ${genre.name}.`).slice(0, 200),
          url: SITE + url.pathname,
          // Under the floor this page is reachable and linked but not
          // advertised — and the sitemap agrees, because a submitted URL that
          // answers with noindex is a contradiction Google reports as an error.
          noindex: (genre.usage_count || 0) < INDEX_FLOOR,
          jsonLd: [
            {
              '@context': 'https://schema.org',
              '@type': 'CollectionPage',
              name: `${genre.name} books`,
              ...(genre.description ? { description: genre.description.slice(0, 300) } : {}),
              mainEntity: {
                '@type': 'ItemList',
                itemListElement: books.slice(0, 20).map((b, i) => ({
                  '@type': 'ListItem',
                  position: i + 1,
                  item: {
                    '@type': 'Book',
                    name: b.title,
                    ...(b.author ? { author: { '@type': 'Person', name: b.author } } : {}),
                  },
                })),
              },
            },
            crumbs([
              { name: 'The Books Oracle', path: '/' },
              { name: 'Genres', path: '/genres' },
              ...(fam ? [{ name: fam.name, path: `/genres/${encodeURIComponent(fam.slug)}` }] : []),
              { name: genre.name, path: url.pathname },
            ]),
          ],
        }, body, {
          // 2026-10-07 — see injectSeed. The shape fetchGenre() in
          // src/lib/api/genreService.js returns, so GenrePage renders its heading,
          // description and related genres on the first pass instead of
          // "Consulting the shelf…" (the same text on every genre page, which
          // is how /genre/sapphicfantasy came to be filed as a duplicate of
          // /genre/questfantasy). The book shelf still loads client-side.
          kind: 'genre',
          key: slug,
          row: {
            id: genre.id,
            name: genre.name,
            normalized_name: slug,
            description: genre.description,
            usage_count: genre.usage_count,
            family_id: genre.family_id,
            family: fam ? { slug: fam.slug, name: fam.name } : null,
            siblings,
          },
        });
      }
    }
    if (bookMatch) {
      const wantedKey = decodeURIComponent(bookMatch[1]);

      // v0.39.11: no status filter here. sitemap.js keeps its status filter
      // (verified/oracle_categorized) because the sitemap invites Google to
      // *index* pages, which is a stronger commitment than serving a link
      // preview to someone who already has the URL. If a page renders for a
      // signed-in visitor (all book pages do, regardless of status), it
      // should render a proper preview when shared — otherwise link
      // unfurls look broken for legitimately-reachable content. Deliberate
      // split: sitemap strict, OG-prerender permissive.
      //
      // v0.63.3: was a paginated scan of the whole `books` table, recomputing
      // the key per row, because there was no way to query by it. There is now
      // — find_book_by_client_key (migration 20260813120000) holds the same
      // matching logic in SQL, indexed on the title half, and the SPA calls the
      // very same function. One definition, three callers, no drift.
      //
      // The scan is gone rather than kept as a fallback on purpose: a silent
      // fallback would hide a broken migration until someone noticed link
      // previews had quietly stopped working.
      const res = await fetch(`${supabaseUrl}/rest/v1/rpc/find_book_by_client_key`, {
        method: 'POST',
        headers: { ...restHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({ _key: wantedKey }),
      });

      let match = null;
      if (res.ok) {
        const rows = await res.json();
        match = Array.isArray(rows) ? rows[0] : rows;
      } else {
        console.log(`[og-prerender] lookup failed ${res.status} | wanted=${wantedKey}`);
      }

      console.log(`[og-prerender] wanted=${wantedKey} | match=${!!match}${match ? ` (${match.title} by ${match.author})` : ''}`);

      if (!match) return context.next();

      const response = await context.next();
      const html = await response.text();
      // v0.39.11: null-safe author fallback — some catalog rows have null
      // authors (seen in earlier diagnostic candidate list). "Untitled" is
      // never right for the book title, but "Unknown author" is a reasonable
      // fallback for a missing author in the OG title string.
      const authorDisplay = match.author || 'Unknown author';
      // ── Body content + internal links ──────────────────────────────────
      // Two extra reads, bots only. Series siblings first (strongest possible
      // relation between two book pages), then same-genre neighbours to give
      // standalone books something to link to as well.
      let siblings = [];
      let neighbours = [];
      let seriesName = null;
      let seriesRow = null;

      // 2026-10-07: the canonical comes from the ROW, not from the request.
      // find_book_by_client_key accepts any author-prefix length and both `|`
      // and `%7C`, so every spelling Google ever saw used to answer with itself
      // as canonical. books_share_key holds the one key sitemap.js submits.
      // Started here, awaited below, so it overlaps the series/genre reads.
      const shareKeyReq = fetch(
        `${supabaseUrl}/rest/v1/books_share_key?select=share_key&id=eq.${encodeURIComponent(match.id)}&limit=1`,
        { headers: restHeaders }
      ).then(async (r) => (r.ok ? (await r.json())[0]?.share_key || null : null))
        .catch(() => null);

      if (match.series_id) {
        const [sRes, bRes] = await Promise.all([
          // 2026-10-07: the fields the SPA's series block needs, so the seed
          // can carry them (same select as attachSeries in src/lib/book/shareKey.js).
          fetch(`${supabaseUrl}/rest/v1/series?select=id,name,total_books,status,publication_status,source&id=eq.${encodeURIComponent(match.series_id)}&limit=1`, { headers: restHeaders }),
          // status filter added 2026-08-24 to match sitemap.js and the series
          // branch below. All three must list the same rows.
          // 2026-09-08: series_volumes, not books_share_key -- one row per
          // volume, duplicate editions collapsed. Must stay the same source as
          // the series branch below and seriesService.fetchBooksInSeriesByName;
          // all three list the volumes of a series and all three must agree.
          fetch(`${supabaseUrl}/rest/v1/series_volumes?select=title,author,share_key,position_in_series&series_id=eq.${encodeURIComponent(match.series_id)}&status=in.(verified,oracle_categorized)&order=position_in_series.asc&limit=30`, { headers: restHeaders }),
        ]);
        if (sRes.ok) {
          seriesRow = (await sRes.json())[0] || null;
          seriesName = seriesRow?.name || null;
        }
        if (bRes.ok) {
          siblings = await bRes.json();
        } else {
          // See the series branch below for the full version of this lesson.
          // Until 2026-08-24 this query selected position_in_series and filtered
          // on series_id, NEITHER of which the view had — so it 400d on every
          // book page ever prerendered, and the "in reading order" list that is
          // the main internal link out of a book page was never rendered once.
          console.warn(`[og-prerender] sibling query failed: ${bRes.status} book="${match.title}" — no series links on this page.`);
        }
      } else if (match.genre) {
        const nRes = await fetch(
          `${supabaseUrl}/rest/v1/books_share_key?select=title,author,share_key&genre=eq.${encodeURIComponent(match.genre)}` +
          `&status=in.(verified,oracle_categorized)&title=neq.${encodeURIComponent(match.title)}&limit=8`,
          { headers: restHeaders }
        );
        if (nRes.ok) {
          neighbours = await nRes.json();
        } else {
          // Same story, different column: this one filters on `genre`, which
          // the view also lacked. Standalone books got no outbound links at all.
          console.warn(`[og-prerender] neighbour query failed: ${nRes.status} genre="${match.genre}" — no genre links on this page.`);
        }
      }

      // 2026-10-07: canonical from the row's own key (see shareKeyReq above).
      // Falls back to the requested key only if books_share_key could not be
      // read -- today's behaviour, so the fallback cannot regress anything.
      const shareKey = (await shareKeyReq) || wantedKey;
      const canonicalUrl = `${SITE}/book/${encodeURIComponent(shareKey)}`;
      const placeholder = isPlaceholderBook(match.title, match.author, shareKey);

      // 2026-09-29: built AFTER the series lookup (it used to run before it), so
      // the JSON-LD below can carry isPartOf. Nothing above depends on it.
      const injectedMeta = injectMeta(html, {
        noindex: placeholder,
        title: `${match.title} by ${authorDisplay} — The Books Oracle`,
        description: metaDescription(match.description),
        ogType: 'book',
        ogExtra: [
          ['book:isbn', match.isbn || null],
          ['book:release_date', pubYear(match) ? String(pubYear(match)) : null],
        ],
        // v0.48: branded 1200×630 card (cover + title on the ink/gold frame)
        // instead of the raw cover — raw covers are portrait and crop badly
        // in landscape unfurls, and carried no branding.
        image: ogCardImage(url.origin, {
          ornament: 'book', // drawn as the open-book mark by share-card.mjs
          headline: match.title,
          sub: `by ${authorDisplay}`,
          cover: match.cover_url || undefined,
        }),
        imageWidth: 1200,
        imageHeight: 630,
        url: canonicalUrl,
        // v0.75: a @graph — the Book plus its BreadcrumbList (Home › series ›
        // book), the same trail the page's breadcrumb now links. The Book node
        // also carries what the row already had and the head never said: url,
        // isbn, page count, genre, language, first-publication year.
        jsonLd: {
          '@context': 'https://schema.org',
          '@graph': [{
          '@type': 'Book',
          '@id': `${canonicalUrl}#book`,
          url: canonicalUrl,
          name: match.title,
          ...(match.isbn ? { isbn: match.isbn } : {}),
          ...(pageCount(match) ? { numberOfPages: pageCount(match) } : {}),
          ...(match.genre ? { genre: match.genre } : {}),
          ...(match.language ? { inLanguage: match.language } : {}),
          ...(pubYear(match) ? { datePublished: String(pubYear(match)) } : {}),
          ...(match.author ? {
            author: {
              '@type': 'Person',
              name: match.author
            }
          } : {}),
          ...(cleanText(match.description) ? {
            description: cleanText(match.description).slice(0, 500)
          } : {}),
          ...(match.cover_url ? {
            image: match.cover_url
          } : {}),
          // 2026-09-29: the series relation, as schema.org models it — a Book that
          // isPartOf a BookSeries, at a position. The body already said
          // "<series> series" in prose; this is the same fact in the form
          // Google reads structurally, and it links to the canonical
          // /series/:name page (same encoding as sitemap.js).
          ...(seriesName ? {
            isPartOf: {
              '@type': 'BookSeries',
              name: seriesName,
              url: `${SITE}/series/${encodeURIComponent(seriesName)}`,
            },
            ...(match.position_in_series != null ? {
              position: Number(match.position_in_series)
            } : {}),
          } : {}),
          }, {
            '@type': 'BreadcrumbList',
            itemListElement: [
              { '@type': 'ListItem', position: 1, name: 'The Books Oracle', item: `${SITE}/` },
              ...(seriesName ? [{
                '@type': 'ListItem', position: 2, name: seriesName,
                item: `${SITE}/series/${encodeURIComponent(seriesName)}`,
              }] : []),
              { '@type': 'ListItem', position: seriesName ? 3 : 2, name: match.title, item: canonicalUrl },
            ],
          }],
        },
      });
      const bookBody = [
        `<p class="eyebrow">${escapeHtml(match.genre || 'The Books Oracle')}</p>`,
        `<h1>${escapeHtml(match.title)}</h1>`,
        `<p>by ${escapeHtml(authorDisplay)}${seriesName ? ` · ${escapeHtml(seriesName)} series` : ''}</p>`,
        match.description ? `<p>${escapeHtml(match.description.slice(0, 600))}</p>` : '',
        siblings.length > 1
          ? `<h2>${escapeHtml(seriesName || 'This series')} in reading order</h2><ul>${listItems(siblings)}</ul>`
          : '',
        neighbours.length
          ? `<h2>More ${escapeHtml(match.genre)}</h2><ul>${listItems(neighbours)}</ul>`
          : '',
        `<p><a href="/">The Books Oracle</a> — reading tracker and book recommendations drawn from your own shelf.</p>`,
      ].filter(Boolean).join('');

      // The seed: exactly the columns rowToBook() in src/lib/book/shareKey.js reads,
      // plus the series fields attachSeries() reads -- not the whole row.
      const injected = injectSeed(injectedMeta, {
        kind: 'book',
        key: wantedKey,
        shareKey,
        row: {
          id: match.id,
          title: match.title,
          author: match.author,
          description: match.description,
          pages: match.pages,
          genre: match.genre,
          complexity: match.complexity,
          depth: match.depth,
          cover_url: match.cover_url,
          isbn: match.isbn,
          status: match.status,
          source: match.source,
          series_id: match.series_id,
          position_in_series: match.position_in_series,
        },
        series: seriesRow,
        // v0.75: the catalog volumes read above, so BookPage can render
        // "Book N of M" and previous / next on its first pass (see
        // src/lib/book/seriesNeighbours.js). Only the columns it reads.
        ...(siblings.length ? {
          volumes: siblings.map((v) => ({
            title: v.title,
            author: v.author,
            share_key: v.share_key,
            position_in_series: v.position_in_series,
          })),
        } : {}),
      });

      return new Response(injectBody(injected, bookBody), response);
    }

    if (seriesMatch) {
      const seriesName = decodeURIComponent(seriesMatch[1]);
      const normalized = normalizeSeriesName(seriesName);
      const res = await fetch(
        `${supabaseUrl}/rest/v1/series?select=id,name,description,total_books&normalized_name=eq.${encodeURIComponent(normalized)}&limit=1`, {
          headers: restHeaders
        }
      );
      if (!res.ok) return context.next();
      const rows = await res.json();
      const match = rows[0];
      if (!match) return context.next();

      // v0.75: a URL that spells the series with stray whitespace — Google holds
      // "/series/…is \nUnbreakable" from before migration 20261130120000 cleaned
      // series.name — is the same page under another address. 301 it to the
      // clean one. Only whitespace differences: "the X" vs "X" is a canonical
      // matter, left to the canonical tag as before.
      if (seriesName !== match.name && seriesName.replace(/\s+/g, ' ').trim() === match.name) {
        return new Response(null, {
          status: 301,
          headers: { Location: `${SITE}/series/${encodeURIComponent(match.name)}` },
        });
      }

      // v0.61.3: fetch the books, in order. "<series> reading order" is the
      // query these pages can realistically win — high intent, thin
      // competition, and the answer is already in position_in_series. Serving
      // a page titled after the series with none of its books on it was
      // leaving the entire point of the page unsaid.
      let volumes = [];
      const vUrl =
        // 2026-09-08: series_volumes. See the note on the siblings query above.
        // `pages` is on the view (migration 20260908120000 selects it, and the
        // edition tie-break orders by it) — added here 2026-09-15 for the page
        // count line. If it ever leaves the view this query 400s, and the else
        // branch below is what says so out loud.
        `${supabaseUrl}/rest/v1/series_volumes?select=title,author,share_key,position_in_series,description,pages,cover_url,first_published_year` +
        `&series_id=eq.${encodeURIComponent(match.id)}` +
        // Match the sitemap. It emits /series/:name from rows with these two
        // statuses, so the page behind those URLs must list the same rows --
        // otherwise a crawler is invited to a list containing books the rest
        // of the app treats as unverified.
        `&status=in.(verified,oracle_categorized)` +
        `&order=position_in_series.asc&limit=60`;
      const vRes = await fetch(vUrl, { headers: restHeaders });
      if (vRes.ok) {
        volumes = await vRes.json();
      } else {
        // SAY SO. Until 2026-08-24 this was `if (vRes.ok) volumes = ...` with
        // no else, and the view was missing three of the columns selected
        // above. Every series page shipped to Googlebot as a heading with no
        // list under it, for as long as v0.61.3 has been live, and nothing
        // anywhere said a word. A 400 is not an empty series.
        //
        // Third time this exact shape has cost a release (postmortem
        // 2026-08-17 #1; v0.64 getJson). The page still renders -- a heading
        // beats a 500 -- but the log line is the difference between finding
        // this in a minute and finding it in Search Console two months later.
        console.warn(
          `[og-prerender] series volume query failed: ${vRes.status} ` +
          `series="${match.name}" — the page will render with NO book list. ` +
          `Check that series_volumes exists and exposes series_id, position_in_series and description.`
        );
      }

      const first = volumes[0];
      const seriesDesc = match.description
        || (first?.description ? first.description.slice(0, 300) : null)
        || `Every book in the ${match.name} series, in reading order.`;

      // The count, stated as a sentence.
      //
      // "how many books are in the dragonlance series", "how many godfather
      // books are there", "how many books in crescent city series" are among
      // the queries these pages are already matched to. A bare number in a
      // heading is not an extractable answer to any of them, so the fact goes
      // in a sentence before the list.
      //
      // total_books is how many volumes the series HAS; volumes.length is how
      // many the catalog holds after series_volumes collapses editions. When
      // they differ, say both -- claiming "All 2 books" for Crescent City,
      // which has three, is the failure this whole change is about, and
      // overclaiming is worse than a short list because it is checkably wrong.
      const held = volumes.length;
      const known = Number(match.total_books) || null;
      const partial = known != null && held > 0 && held < known;
      const countSentence = known
        ? `There ${known === 1 ? 'is' : 'are'} ${known} book${known === 1 ? '' : 's'} in the ${match.name} series.`
        : held
          ? `The ${match.name} series has ${held} book${held === 1 ? '' : 's'}.`
          : '';
      const listHeading = partial
        ? `${held} of ${known} books, in reading order`
        : `All ${held} book${held === 1 ? '' : 's'}, in reading order`;

      // The page-count sentence.
      //
      // `malazan book of the fallen page count` and `red rising series page
      // count by book` are in the 28-day query export, and `pages` has been on
      // series_volumes the whole time — the page simply never said it. Per
      // volume it goes in the <li>; the total goes here.
      //
      // ONLY WHEN EVERY LISTED VOLUME HAS ONE. A total summed over the rows
      // that happen to carry a page count is not the total of the list above
      // it, and printing it as one is the same overclaim as "All 2 books" for
      // a trilogy: checkably wrong, on a page whose only asset is being right
      // about counts. When one row is missing its number there is no total.
      //
      // And it is phrased about THE BOOKS LISTED HERE, never the series, for
      // the same reason the count sentence keeps `held` and `known` apart:
      // when the shelf is partial the sum is a sum of what we hold, and
      // nothing more.
      const pageCounts = volumes.map(pageCount);
      const allPaged = held > 0 && pageCounts.every((n) => n != null);
      const totalPages = allPaged ? pageCounts.reduce((a, b) => a + b, 0) : null;
      const pagesSentence = !totalPages
        ? ''
        : partial
          ? `The ${held} book${held === 1 ? '' : 's'} listed here total ${fmtNum(totalPages)} pages.`
          : `All ${held} book${held === 1 ? '' : 's'} total ${fmtNum(totalPages)} pages.`;

      // Publication order.
      //
      // `dragonlance publication order`, `dragonlance chronology`, `hellboy
      // chronological order` — the one family of series queries the page could
      // not answer at any length until books had a year (20260930120000).
      //
      // Same honesty rule as the page total: ONLY when every listed volume is
      // dated. A publication order with holes in it is an ordering of the rows
      // we happen to have dated, and it would be stated as the series'.
      //
      // When the two orders agree, a second identical list is noise — the fact
      // worth stating is that they agree, as a sentence a searcher can lift.
      // When they differ (prequels, Narnia, Dragonlance), the second list is the
      // whole answer and gets its own heading.
      const years = volumes.map(pubYear);
      const allDated = held > 1 && years.every((y) => y != null);
      const byYear = allDated
        ? volumes
            .map((v, i) => ({ v, i }))
            .sort((a, b) => (pubYear(a.v) - pubYear(b.v)) || (a.i - b.i))
            .map((x) => x.v)
        : null;
      const ordersDiffer = !!byYear && byYear.some((v, i) => v !== volumes[i]);
      const firstYear = allDated ? Math.min(...years) : null;
      const lastYear = allDated ? Math.max(...years) : null;
      const yearsSentence = !allDated
        ? ''
        : ordersDiffer
          ? `Published between ${firstYear} and ${lastYear}. The publication order differs from the reading order — both are below.`
          : `Published between ${firstYear} and ${lastYear}, in the same order they are meant to be read.`;

      const seriesBody = [
        `<p class="eyebrow">Series</p>`,
        `<h1>${escapeHtml(match.name)} series in reading order</h1>`,
        countSentence ? `<p>${escapeHtml(countSentence)}</p>` : '',
        yearsSentence ? `<p>${escapeHtml(yearsSentence)}</p>` : '',
        `<p>${escapeHtml(seriesDesc)}</p>`,
        held
          ? `<h2>${escapeHtml(listHeading)}</h2><ul>${listItems(volumes, { withPages: true, withYears: true })}</ul>`
          : '',
        ordersDiffer
          ? `<h2>${escapeHtml(match.name)} in publication order</h2><ol>${listItems(byYear, { withYears: true, numbered: false })}</ol>`
          : '',
        pagesSentence ? `<p>${escapeHtml(pagesSentence)}</p>` : '',
        `<p><a href="/">The Books Oracle</a> — track the series you are partway through, and see what to read next.</p>`,
      ].filter(Boolean).join('');

      // The canonical is built from the CATALOG's name, not from the spelling
      // that was requested. normalizeSeriesName() strips a leading "the ", so
      // /series/Chronicles of Narnia and /series/The Chronicles of Narnia both
      // resolve here to one series and served byte-identical bodies, each
      // naming ITSELF canonical -- a duplicate pair per spelling. Both of those
      // URLs are in the Search Console Pages export for the last 28 days.
      const canonicalPath = `/series/${encodeURIComponent(match.name)}`;

      // The index floor, in the SECOND of three places -- see the note on
      // SERIES_INDEX_FLOOR in src/lib/api/seriesService.js for why it is 2 and what
      // the other two are. `held` is the catalog count after series_volumes
      // collapses editions, which is the same number SeriesPage decides on.
      const SERIES_INDEX_FLOOR = 2;

      return respond({
        // Front-load the words people actually type. "X series — The Books
        // Oracle" said nothing a searcher was looking for.
        title: `${match.name} series in order — every book | The Books Oracle`,
        description: metaDescription(seriesDesc),
        // Branded 1200×630 card, same function as books/lists/plans (v0.48).
        // Series were the one public surface still unfurling as a bare link —
        // and they are the pages people actually arrive on from search.
        image: ogCardImage(url.origin, {
          ornament: 'book',
          eyebrow: 'Series · in reading order',
          headline: match.name,
          sub: [
            known ? `${known} ${known === 1 ? 'book' : 'books'}` : (held ? `${held} ${held === 1 ? 'book' : 'books'}` : null),
            first?.author || null,
            allDated ? (firstYear === lastYear ? String(firstYear) : `${firstYear}–${lastYear}`) : null,
          ].filter(Boolean).join(' · '),
          cover: (volumes.find((v) => v.cover_url) || {}).cover_url || undefined,
        }),
        imageWidth: 1200,
        imageHeight: 630,
        url: SITE + canonicalPath,
        noindex: held < SERIES_INDEX_FLOOR,
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': 'BookSeries',
          name: match.name,
          ...(match.description ? { description: match.description.slice(0, 300) } : {}),
          ...(volumes.length ? {
            hasPart: volumes.map((b) => ({
              '@type': 'Book',
              name: b.title,
              ...(b.author ? { author: { '@type': 'Person', name: b.author } } : {}),
              ...(b.position_in_series != null ? { position: Number(b.position_in_series) } : {}),
              // schema.org/Book.numberOfPages. Omitted rather than zeroed when
              // the row has none — same rule as `url` below.
              ...(pageCount(b) ? { numberOfPages: pageCount(b) } : {}),
              // schema.org/CreativeWork.datePublished — a year alone is valid ISO 8601.
              ...(pubYear(b) ? { datePublished: String(pubYear(b)) } : {}),
              // v0.63.3: omit `url` rather than emit a broken one — structured
              // data pointing at a 404 is worse for SEO than structured data
              // with one fewer field.
              ...(bookLink(b) ? { url: SITE + bookLink(b) } : {}),
            })),
          } : {}),
        },
      }, seriesBody);
    }

    // ── Lists: /l/:listId (public share links) ────────────────────────────
    if (listMatch) {
      const data = await callRpc('get_public_list', { p_list_id: decodeURIComponent(listMatch[1]) });
      if (!data || !data.list) return context.next();
      const { list, owner, books = [] } = data;
      const firstCover = books.find((e) => e.book?.cover_url)?.book?.cover_url;
      const curator = owner?.display_name;
      return respond({
        title: `${list.title} — a reading list on The Books Oracle`,
        description: list.description
          ? list.description.slice(0, 200)
          : `${books.length} books${curator ? `, curated by ${curator}` : ''}.`,
        // v0.48: branded card — first cover (when any) + list title/count.
        image: ogCardImage(url.origin, {
          eyebrow: 'A reading list',
          headline: list.title,
          sub: `${books.length} ${books.length === 1 ? 'book' : 'books'}${curator ? ` · curated by ${curator}` : ''}`,
          cover: firstCover || undefined,
        }),
        imageWidth: 1200,
        imageHeight: 630,
        url: SITE + url.pathname,
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': 'ItemList',
          name: list.title,
          numberOfItems: books.length,
          ...(list.description ? { description: list.description.slice(0, 300) } : {}),
        },
      });
    }

    // ── Plans: /plans/:planId ──────────────────────────────────────────────
    // /plans/new (the create page) hits this matcher too — the RPC just
    // returns null for a non-uuid id and we pass through. Cheap enough to
    // not special-case, but skip the obvious static route to save the call.
    if (planMatch && planMatch[1] !== 'new') {
      const data = await callRpc('get_public_plan', { p_plan_id: decodeURIComponent(planMatch[1]) });
      if (!data || !data.plan) return context.next();
      const { plan, owner } = data;
      const content = plan.content || {};
      const books = content.books || [];
      const title = plan.title || content.title || 'A reading plan';
      const curator = owner?.display_name;
      return respond({
        title: `${title} — a reading plan on The Books Oracle`,
        description: content.intro
          ? content.intro.slice(0, 200)
          : `${books.length} books${content.timeline ? ` over ${content.timeline} months` : ''}${curator ? `, by ${curator}` : ''}.`,
        // v0.48: branded card. Plan content carries no cover URLs, so this is
        // the text-only centered layout — still fully branded, no bare unfurl.
        image: ogCardImage(url.origin, {
          ornament: '✺',
          eyebrow: 'A reading plan',
          headline: title,
          sub: `${books.length} ${books.length === 1 ? 'book' : 'books'}${content.timeline ? ` over ${content.timeline} months` : ''}${curator ? ` · by ${curator}` : ''}`,
        }),
        imageWidth: 1200,
        imageHeight: 630,
        url: SITE + url.pathname,
      });
    }

    // ── Clubs: /clubs/:clubId (public clubs only) ─────────────────────────
    // Static club routes (/clubs/new, /clubs/discover) fall into this
    // matcher; the eq filter simply finds no row and we pass through.
    if (clubMatch && clubMatch[1] !== 'new' && clubMatch[1] !== 'discover') {
      const res = await fetch(
        `${supabaseUrl}/rest/v1/book_clubs?select=name,description,visibility&id=eq.${encodeURIComponent(decodeURIComponent(clubMatch[1]))}&limit=1`,
        { headers: restHeaders }
      );
      if (!res.ok) return context.next();
      const club = (await res.json())[0];
      // Service role bypasses RLS, so visibility must be enforced here:
      // private clubs get no preview, exactly like a private list/plan.
      if (!club || club.visibility !== 'public') return context.next();
      return respond({
        title: `${club.name} — a book club on The Books Oracle`,
        description: club.description ? club.description.slice(0, 200) : 'Join this book club on The Books Oracle.',
        url: SITE + url.pathname,
      });
    }

    // ── Profiles: /u/:username ────────────────────────────────────────────
    if (profileMatch) {
      const username = decodeURIComponent(profileMatch[1]).toLowerCase();
      const res = await fetch(
        `${supabaseUrl}/rest/v1/profiles?select=username,display_name,avatar_url&username=eq.${encodeURIComponent(username)}&limit=1`,
        { headers: restHeaders }
      );
      if (!res.ok) return context.next();
      const profile = (await res.json())[0];
      if (!profile) return context.next();
      const name = profile.display_name || profile.username;
      return respond({
        title: `${name} (@${profile.username}) — The Books Oracle`,
        description: `${name}'s reading profile on The Books Oracle.`,
        image: profile.avatar_url || undefined,
        url: SITE + url.pathname,
      });
    }
  } catch (err) {
    console.error('og-prerender failed', err);
    // Fall through to the unmodified response on any error — a missing
    // OG tag is much better than a broken page for a bot or a real user.
  }

  return context.next();
};

// netlify.toml ALSO registers this function at `/*`, and that is what has
// actually been routing the genre paths since v0.67 — this list did not mention
// them. Two declarations of one function's routes is a standing invitation for
// them to disagree, and a path present in only one of them works by accident.
// Kept in step deliberately; if the toml entry is ever narrowed, this is the
// list that has to be right.
export const config = {
  path: [
    '/book/*', '/series/*', '/l/*', '/plans/*', '/clubs/*', '/u/*',
    '/genres', '/genres/*', '/genre/*',
  ],
};