// book-page-seo.test.js — v0.75: book pages Google can walk and has a reason to keep.
//
// Spec: claude/seo-book-pages-v0.75-spec.md (project docs). Evidence: the
// rendered HTML of /book/throneofjade%7Cnaominovik, crawled 2026-11-28 on the
// fixed render and still "Crawled – currently not indexed": three outbound
// links, a mid-word meta description, og:type website, no series context.
//
// Covers the pure pieces (meta text, series neighbours, fact sentences, which
// books may be linked, sitemap lastmod) and the prerendered book head, run
// through the real og-prerender.js handler with Supabase stubbed.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

globalThis.Deno = { env: { get: (k) => ({ SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k' }[k]) } };

const { metaDescription, cleanText } = await import('../src/lib/util/metaText.js');
const { seriesNeighbours, toVolume } = await import('../src/lib/book/seriesNeighbours.js');
const { bookFactSentences } = await import('../src/lib/book/bookFacts.js');
const { linkableInCatalog } = await import('../src/lib/book/bookHelpers.js');
const sitemap = await import('../netlify/functions/sitemap.js');
const prerender = await import('../netlify/edge-functions/og-prerender.js');

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');

const THRONE = "Captain Will Laurence and his noble dragon Temeraire battle against Bonaparte's invading forces.  When China discovers that their rare gift, meant for Napoleon, is now in the hands of the British forces, they demand the return of the dragon.";

// ── meta description ─────────────────────────────────────────────────────────

describe('metaDescription', () => {
  const cases = [
    THRONE,
    'Short and sweet.',
    '   lots \n of\t\twhitespace   ',
    'x'.repeat(400),                       // no space to cut at
    'word '.repeat(60),
    'Ends exactly on a comma, ' + 'a'.repeat(140) + ', then more text after it',
    '',
    null,
  ];

  it('cuts on a word boundary, collapses whitespace, marks the cut', () => {
    const d = metaDescription(THRONE);
    expect(d.length).toBeLessThanOrEqual(155);
    expect(d.endsWith('…')).toBe(true);
    expect(d).not.toMatch(/\s{2}/);
    expect(d).not.toMatch(/forc…$/);
    expect(THRONE.replace(/\s+/g, ' ')).toContain(d.slice(0, -1));
  });

  it('leaves short text alone, and returns undefined for nothing', () => {
    expect(metaDescription('Short and sweet.')).toBe('Short and sweet.');
    expect(metaDescription('  ')).toBeUndefined();
    expect(metaDescription(null)).toBeUndefined();
    expect(cleanText(' a  b ')).toBe('a b');
  });

  it('the SPA and the prerender produce the same text (bot head = rendered head)', () => {
    for (const c of cases) {
      expect(prerender.metaDescription(c)).toBe(metaDescription(c));
    }
  });
});

// ── which books get an href ──────────────────────────────────────────────────

describe('linkableInCatalog', () => {
  it('links catalog rows only', () => {
    expect(linkableInCatalog({ bookId: 'b1', t: 'Uprooted', a: 'Naomi Novik' })).toBe(true);
    // Google Books top-up in "More by": no row, its URL is the not-found view.
    expect(linkableInCatalog({ t: 'League of Dragons', a: 'Naomi Novik', fromLookup: true })).toBe(false);
    expect(linkableInCatalog({ bookId: 'b2', t: 'League of Dragons', a: 'Naomi Novik', fromLookup: true })).toBe(false);
    expect(linkableInCatalog({ t: 'No id', a: 'Someone' })).toBe(false);
    // Placeholder books are noindexed; linking them is a link to a noindex page.
    expect(linkableInCatalog({ bookId: 'b3', t: 'Untitled', a: 'Rebecca Yarros' })).toBe(false);
    expect(linkableInCatalog({ bookId: 'b4', t: 'Dorayaki', a: '' })).toBe(false);
  });
});

// ── series neighbours ────────────────────────────────────────────────────────

describe('seriesNeighbours', () => {
  const seedVols = [
    { title: "His Majesty's Dragon", author: 'Naomi Novik', share_key: 'hismajestysdragon|naominovik', position_in_series: 1 },
    { title: 'Throne of Jade', author: 'Naomi Novik', share_key: 'throneofjade|naominovik', position_in_series: 2 },
    { title: 'Black Powder War', author: 'Naomi Novik', share_key: 'blackpowderwar|naominovik', position_in_series: 3 },
  ];

  it('finds prev / next and the position', () => {
    const nb = seriesNeighbours(seedVols, { keys: ['throneofjade|naominovik'] }, 9);
    expect(nb.n).toBe(2);
    expect(nb.total).toBe(9);
    expect(nb.prev.key).toBe('hismajestysdragon|naominovik');
    expect(nb.next.key).toBe('blackpowderwar|naominovik');
  });

  it('has no prev on book 1 and no next on the last held volume', () => {
    expect(seriesNeighbours(seedVols, { keys: ['hismajestysdragon|naominovik'] }).prev).toBeNull();
    expect(seriesNeighbours(seedVols, { keys: ['blackpowderwar|naominovik'] }).next).toBeNull();
  });

  it('sorts by position, unpositioned last, whatever order it was given', () => {
    const shuffled = [seedVols[2], { ...seedVols[0], position_in_series: null }, seedVols[1]];
    const nb = seriesNeighbours(shuffled, { keys: ['throneofjade|naominovik'] });
    expect(nb.prev).toBeNull();
    expect(nb.next.key).toBe('blackpowderwar|naominovik');
    expect(nb.n).toBe(2);
  });

  it('never uses the held count as "of M", and drops an impossible total', () => {
    expect(seriesNeighbours(seedVols, { keys: ['throneofjade|naominovik'] }).total).toBeNull();
    expect(seriesNeighbours(seedVols, { keys: ['blackpowderwar|naominovik'] }, 2).total).toBeNull();
  });

  it('reads the client shape too, and skips unaddressable volumes', () => {
    const client = [
      { bookId: 'x', t: "His Majesty's Dragon", a: 'Naomi Novik', s: { n: 1 } },
      { bookId: 'y', t: 'Throne of Jade', a: 'Naomi Novik', s: { n: 2 } },
    ];
    const key = toVolume(client[1]).key;
    expect(seriesNeighbours(client, { keys: [key] }).prev.t).toBe("His Majesty's Dragon");
    expect(toVolume({ title: 'x', share_key: '|nobody' })).toBeNull();
    expect(toVolume({ title: 'x', share_key: 'x|' })).toBeNull();
  });

  it('says nothing when the book is not among the volumes', () => {
    expect(seriesNeighbours(seedVols, { keys: ['someotherbook|someone'] })).toBeNull();
    expect(seriesNeighbours([], { keys: ['a|b'] })).toBeNull();
  });
});

// ── fact sentences ───────────────────────────────────────────────────────────

describe('bookFactSentences', () => {
  const en = JSON.parse(read('../src/i18n/en.json'));
  const es = JSON.parse(read('../src/i18n/es.json'));
  const tFor = (cat) => (key, vars = {}) => {
    const v = key.split('.').reduce((o, k) => (o == null ? o : o[k]), cat);
    if (typeof v !== 'string') throw new Error(`missing i18n key ${key}`);
    return v.replace(/\{(\w+)\}/g, (_, k) => String(vars[k]));
  };

  const throne = { t: 'Throne of Jade', a: 'Naomi Novik', pp: 400, c: 2, p: 2, s: { name: 'Temeraire', n: 2 } };

  it('states series position, pages, prose and depth in English', () => {
    const s = bookFactSentences(throne, { t: tFor(en) });
    expect(s).toEqual([
      'Throne of Jade is book 2 of the Temeraire series by Naomi Novik.',
      'It is 400 pages long, the prose is easy, and the read is easygoing.',
    ]);
  });

  it('and in Spanish', () => {
    const s = bookFactSentences(throne, { t: tFor(es), lang: 'es' });
    expect(s[0]).toBe('Throne of Jade es el libro 2 de la serie Temeraire, de Naomi Novik.');
    expect(s[1]).toBe('Tiene 400 páginas, la prosa es ágil y la lectura es relajada.');
  });

  it('leaves out what the row does not have, never writing "unknown"', () => {
    const bare = bookFactSentences({ t: 'Uprooted', a: 'Naomi Novik' }, { t: tFor(en), genre: 'Fantasy' });
    expect(bare).toEqual(['Uprooted is a book by Naomi Novik, shelved under Fantasy.']);
    expect(bookFactSentences({ t: 'Uprooted', a: 'Naomi Novik' }, { t: tFor(en) })).toEqual([]);
    expect(bookFactSentences({ t: 'X', a: 'Y', s: { name: 'Z', n: null } }, { t: tFor(en) }))
      .toEqual(['X is part of the Z series by Y.']);
    // No page count: the sentence starts on the prose, capitalised.
    expect(bookFactSentences({ ...throne, pp: 0, s: null, a: null }, { t: tFor(en) }))
      .toEqual(['The prose is easy and the read is easygoing.']);
    for (const line of bookFactSentences({ ...throne, pp: 0, c: 9 }, { t: tFor(en) })) {
      expect(line).not.toMatch(/undefined|null|unknown|NaN/i);
    }
  });

  it('every level label exists in both languages', () => {
    for (const cat of [en, es]) {
      for (const n of [1, 2, 3, 4, 5]) {
        expect(cat.bookPage.proseLevels[n]).toBeTruthy();
        expect(cat.bookPage.depthLevels[n]).toBeTruthy();
      }
      for (const k of ['seriesPositionOf', 'seriesPositionOnly', 'seriesPrev', 'seriesNext']) {
        expect(cat.bookPage[k]).toBeTruthy();
      }
    }
  });
});

// ── sitemap lastmod ──────────────────────────────────────────────────────────

describe('sitemap lastmod', () => {
  it('is the later of the row and the template date', () => {
    const floor = sitemap.PAGE_TEMPLATE_DATE;
    expect(sitemap.lastmodFor('2026-08-20T10:00:00+00:00')).toBe(floor);
    expect(sitemap.lastmodFor('2099-01-02T00:00:00Z')).toBe('2099-01-02');
    expect(sitemap.lastmodFor(null)).toBe(floor);
    expect(sitemap.lastmodFor('garbage')).toBe(floor);
    expect(floor).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

// ── links in the source ──────────────────────────────────────────────────────

describe('crawlable links', () => {
  it('the footer links are anchors, not buttons', () => {
    const src = read('../src/components/LandingFooter.jsx');
    expect(src).toMatch(/<RouteLink key=\{route\} to=\{route\}/);
    expect(src).not.toMatch(/lp-footer__link" onClick/);
  });

  it('BookPage strip items link catalog rows, and the breadcrumb has an href', () => {
    const src = read('../src/views/BookPage.jsx');
    expect(src).toMatch(/linkableInCatalog\(book\)/);
    expect(src).toMatch(/hrefFor\(from\) \?/);
    expect(src).not.toMatch(/openBookTab\(book, 'book-page'\)/);
  });
});

// ── prerendered book head ────────────────────────────────────────────────────

const ROW = {
  id: 'd466', title: 'Throne of Jade', author: 'Naomi Novik', description: THRONE,
  pages: 400, genre: 'Dragons', complexity: 2, depth: 2, cover_url: 'https://x/c.jpg',
  isbn: '9780345493446', status: 'verified', source: 'hardcover', series_id: 's9',
  position_in_series: 2, language: 'en', first_published_year: 2006,
};
const SERIES_ROW = { id: 's9', name: 'Temeraire', total_books: 9, status: null, publication_status: 'complete', source: 'hardcover' };
const VOLS = [
  { title: "His Majesty's Dragon", author: 'Naomi Novik', share_key: 'hismajestysdragon|naominovik', position_in_series: 1 },
  { title: 'Throne of Jade', author: 'Naomi Novik', share_key: 'throneofjade|naominovik', position_in_series: 2 },
  { title: 'Black Powder War', author: 'Naomi Novik', share_key: 'blackpowderwar|naominovik', position_in_series: 3 },
];
const SPACED = { id: 's7', name: 'JoJo\'s Bizarre Adventure: Diamond is Unbreakable', description: null, total_books: 4 };

globalThis.fetch = async (u) => {
  const url = String(u);
  const J = (d) => new Response(JSON.stringify(d), { status: 200, headers: { 'content-type': 'application/json' } });
  if (url.includes('/rpc/find_book_by_client_key')) return J([ROW]);
  if (url.includes('/books_share_key')) return J([{ share_key: 'throneofjade|naominovik' }]);
  if (url.includes('/series_volumes')) return J(VOLS);
  if (url.includes('/series?') && url.includes('id=eq.s9')) return J([SERIES_ROW]);
  if (url.includes('/series?') && url.includes('normalized_name=')) return J([SPACED]);
  return J([]);
};

const SHELL = `<!doctype html><html><head><title>The Books Oracle</title>
<meta name="description" content="generic"><meta property="og:type" content="website">
<meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
<link rel="canonical" href="https://www.thebooksoracle.com/"></head><body><div id="root">
<!--PREMOUNT--><p>…</p><!--/PREMOUNT-->
</div></body></html>`;
const ctx = { next: async () => new Response(SHELL, { status: 200, headers: { 'content-type': 'text/html' } }) };
const get = (path) => prerender.default(
  new Request('https://www.thebooksoracle.com' + path, { headers: { 'user-agent': 'Googlebot/2.1' } }),
  ctx,
);

describe('prerendered book page', async () => {
  const res = await get('/book/throneofjade%7Cnaominovik');
  const html = await res.text();
  const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const graph = ld.flatMap((n) => n['@graph'] || [n]);
  const book = graph.find((n) => n['@type'] === 'Book');
  const crumbs = graph.find((n) => n['@type'] === 'BreadcrumbList');
  const seed = JSON.parse(html.match(/id="__ENTITY__">([\s\S]*?)<\/script>/)[1]);

  it('declares og:type book, once, with book:isbn', () => {
    expect(html.match(/property="og:type"/g)).toHaveLength(1);
    expect(html).toContain('<meta property="og:type" content="book">');
    expect(html).toContain('<meta property="book:isbn" content="9780345493446">');
  });

  it('cuts the meta description on a word', () => {
    const d = html.match(/<meta name="description" content="([^"]*)"/)[1];
    expect(d).toBe(metaDescription(THRONE));
  });

  it('carries what the row knows in the Book JSON-LD', () => {
    expect(book).toMatchObject({
      url: 'https://www.thebooksoracle.com/book/throneofjade%7Cnaominovik',
      isbn: '9780345493446', numberOfPages: 400, genre: 'Dragons', inLanguage: 'en',
      datePublished: '2006', position: 2,
      isPartOf: { '@type': 'BookSeries', name: 'Temeraire' },
    });
    expect(book.description).not.toMatch(/\s{2}/);
  });

  it('adds a breadcrumb trail Home › series › book', () => {
    expect(crumbs.itemListElement.map((i) => i.name)).toEqual(['The Books Oracle', 'Temeraire', 'Throne of Jade']);
  });

  it('seeds the catalog volumes for prev / next', () => {
    expect(seed.volumes.map((v) => v.share_key)).toEqual(VOLS.map((v) => v.share_key));
    const nb = seriesNeighbours(seed.volumes, { keys: [seed.shareKey] }, seed.series.total_books);
    expect([nb.prev.t, nb.next.t, nb.n, nb.total]).toEqual(["His Majesty's Dragon", 'Black Powder War', 2, 9]);
  });
});

describe('series URL with stray whitespace', () => {
  it('301s to the clean name', async () => {
    const res = await get('/series/' + encodeURIComponent("JoJo's Bizarre Adventure: Diamond is \nUnbreakable"));
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe(
      'https://www.thebooksoracle.com/series/' + encodeURIComponent(SPACED.name),
    );
  });
});
