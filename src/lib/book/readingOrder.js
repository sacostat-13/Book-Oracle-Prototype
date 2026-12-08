// src/lib/book/readingOrder.js — which open book is the one in hand.
//
// The book whose progress was logged most recently is the one being actively
// read, so it leads: on the Dashboard desk and at the top of Currently Reading.
// Books with no logged progress yet (just started, or rows from before
// 20261208120000) fall back to when they were put on the shelf, then to the
// start date, so an un-migrated database keeps the old order.
import { parseIsoDate } from '../util/dates';

/** Epoch ms of a book's latest reading activity, or 0 when unknown. */
export function lastReadingActivity(book) {
  const d = parseIsoDate(book?.progressUpdatedAt)
    || parseIsoDate(book?.addedToShelfAt)
    || parseIsoDate(book?.startedAt);
  return d ? d.getTime() : 0;
}

/** A new array, most recently active first. */
export function orderByReadingActivity(books) {
  return [...(books || [])].sort((a, b) => lastReadingActivity(b) - lastReadingActivity(a));
}
