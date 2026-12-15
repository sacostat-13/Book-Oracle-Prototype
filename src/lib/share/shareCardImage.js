// src/lib/share/shareCardImage.js — v0.43
//
// Builds the URL for the server-rendered share-card PNG and fetches it as a
// File for the native share sheet. Pairs with netlify/functions/share-card.js.
//
// The function is i18n-agnostic: we resolve the card copy here (via the same
// momentCopy() used by the on-screen ShareCard) so the server just renders the
// finished strings + cover into the brand template.

import { momentCopy } from '../../components/ShareCard';
import { functionUrl } from '../native/platform';

const FN = functionUrl('share-card');

// Build the image URL for a moment. `t` is the I18n translate fn.
export function momentCardUrl(moment, t, lang) {
  const copy = momentCopy(moment, t, lang);
  const q = new URLSearchParams();
  if (copy.ornament) q.set('ornament', copy.ornament);
  if (copy.eyebrow)  q.set('eyebrow', copy.eyebrow);
  if (copy.headline) q.set('headline', copy.headline);
  if (copy.sub)      q.set('sub', copy.sub);
  if (copy.coverUrl) q.set('cover', copy.coverUrl);
  // Framed moments pass their asset-folder slug so the function loads that frame
  // (+ art, or the reader's cover for book_completed).
  if (copy.frameSlug) q.set('frame', copy.frameSlug);
  if (copy.box) q.set('box', `${copy.box.x},${copy.box.y},${copy.box.w},${copy.box.h}`);
  // Caption only when the headline isn't the book title itself (mirrors
  // ShareCard's showBookCaption rule).
  if (copy.title && !copy.headlineIsBook) {
    q.set('captionTitle', copy.title);
    if (copy.author) q.set('captionAuthor', copy.author);
  }
  return `${FN}?${q.toString()}`;
}

// Fetch the rendered PNG as a File (for navigator.share / download).
export async function momentCardFile(moment, t, lang, filename = 'books-oracle-card.png') {
  const res = await fetch(momentCardUrl(moment, t, lang));
  if (!res.ok) throw new Error(`share-card ${res.status}`);
  const blob = await res.blob();
  return new File([blob], filename, { type: 'image/png' });
}
