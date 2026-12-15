// src/lib/share/shareService.js — v0.43
//
// Small helpers shared by ShareModal (page shares) and ShareMomentModal
// (action shares). URL building lives here so the share URLs stay in one
// place and always match the routes og-prerender covers.

import { bookKey } from '../book/bookHelpers';
import { SITE_ORIGIN } from '../util/siteUrl';
import { publicOrigin } from '../native/platform';

// window.location.origin stays primary so deploy previews share preview links
// rather than production ones. v0.61.2 only changes the SSR/no-window fallback,
// which was the apex — a host that 301s, so every share link built without a
// window carried a redirect. SITE_ORIGIN keeps it in step with everything else.
//
// v0.80: in the store apps window.location.origin is the phone itself
// (https://localhost), so publicOrigin() swaps in the live site there.
export const SHARE_ORIGIN =
  typeof window !== 'undefined' ? publicOrigin() : SITE_ORIGIN;

export function bookShareUrl(book) {
  return `${SHARE_ORIGIN}/book/${encodeURIComponent(bookKey(book))}`;
}

export function seriesShareUrl(seriesName) {
  return `${SHARE_ORIGIN}/series/${encodeURIComponent(seriesName)}`;
}

export function listShareUrl(listId) {
  return `${SHARE_ORIGIN}/l/${listId}`;
}

export function planShareUrl(planId) {
  return `${SHARE_ORIGIN}/plans/${planId}`;
}

export function clubShareUrl(clubId) {
  return `${SHARE_ORIGIN}/clubs/${clubId}`;
}

export function profileShareUrl(username) {
  return `${SHARE_ORIGIN}/u/${encodeURIComponent(username)}`;
}

export function sessionShareUrl(sessionId) {
  return `${SHARE_ORIGIN}/sessions/${sessionId}`;
}

// Native share with clipboard fallback.
// Returns 'shared' | 'cancelled' | 'copied' | 'failed' so callers can pick the
// right toast. v0.74: 'cancelled' was reported as 'shared' — harmless for a
// toast, wrong for share tracking, which must not count a closed sheet.
export async function shareOrCopy({ title, text, url }) {
  if (navigator.share) {
    try {
      await navigator.share({ title, text, url });
      return 'shared';
    } catch (err) {
      // AbortError = user closed the share sheet — not a failure, do nothing.
      if (err?.name === 'AbortError') return 'cancelled';
      // Fall through to clipboard on anything else.
    }
  }
  try {
    await navigator.clipboard.writeText(url || text);
    return 'copied';
  } catch {
    return 'failed';
  }
}

// Whether this browser can share an image file via the native sheet
// (mobile Safari/Chrome mostly). Used to decide between a "Share image"
// button and a "Download image" button.
export function canShareFile(file) {
  return !!(navigator.canShare && file && navigator.canShare({ files: [file] }));
}

// Social intent URLs for the page-share modal (used where there's no
// native share sheet, i.e. desktop).
export function twitterIntent({ text, url }) {
  return `https://twitter.com/intent/tweet?text=${encodeURIComponent(text || '')}&url=${encodeURIComponent(url)}`;
}

export function whatsappIntent({ text, url }) {
  return `https://wa.me/?text=${encodeURIComponent(`${text ? text + ' ' : ''}${url}`)}`;
}

export function telegramIntent({ text, url }) {
  return `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text || '')}`;
}
