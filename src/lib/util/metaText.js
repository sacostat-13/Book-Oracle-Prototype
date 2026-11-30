// metaText.js — text for <meta name="description"> and its og/twitter twins.
//
// v0.75. Book and series pages cut their description with .slice(0, 200), so
// the snippet Google was handed ended mid-word ("…in the hands of the British
// forc") and kept the catalog's double spaces. Search snippets are ~155
// characters; past that Google truncates on its own, and does it more neatly.
//
// MIRRORED in netlify/edge-functions/og-prerender.js (metaDescription there):
// the edge function cannot import from src/, and the bot head and the
// rendered head must say the same thing. tests/meta-text.test.js runs both
// over the same inputs.

export const META_DESCRIPTION_MAX = 155;

/**
 * Collapse whitespace, then cut at the last word boundary that fits, adding an
 * ellipsis only when something was cut. Returns undefined for empty input, so
 * callers can pass it straight to useDocumentMeta (which skips falsy values).
 */
export function metaDescription(text, max = META_DESCRIPTION_MAX) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!s) return undefined;
  if (s.length <= max) return s;
  const room = s.slice(0, max - 1); // leave a character for the ellipsis
  const cut = room.lastIndexOf(' ');
  // A single unbroken run (a URL, a CJK paragraph) has no space to cut at;
  // a hard cut is the only honest option there.
  const head = (cut > max * 0.6 ? room.slice(0, cut) : room).replace(/[\s,;:.\-–—]+$/, '');
  return head + '…';
}

/** Whitespace-collapsed full text, for JSON-LD `description`. */
export function cleanText(text) {
  const s = String(text ?? '').replace(/\s+/g, ' ').trim();
  return s || undefined;
}
