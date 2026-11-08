// The size of the book covers in the library. A slider at the top of the window (left of the search) picks a place on a scale from 0 to 100 in steps of 5; the middle, 50, is the size the covers had before
// there was a slider, so a library that never touches it looks as it always did. Left of the middle the covers shrink (down to 55 % of that size), right of it they grow (up to twice that size).
// The stylesheet does the rest from one number (--cover-scale on the page), so nothing is drawn again when the slider moves, and no text changes size.

export const COVER_ZOOM_MIN = 0, COVER_ZOOM_MAX = 100, COVER_ZOOM_STEP = 5, COVER_ZOOM_DEFAULT = 50;
const SMALLEST = 0.55, LARGEST = 2;

// A place on the slider that was saved: a number, or a text that is one ("65"), rounded to a whole step and kept inside the scale; null for anything else (nothing was saved).
export function parseCoverZoom(value) {
  if (typeof value === 'string') value = /^\s*-?\d+(\.\d+)?\s*$/.test(value) ? Number(value) : null;
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.min(COVER_ZOOM_MAX, Math.max(COVER_ZOOM_MIN, Math.round(value / COVER_ZOOM_STEP) * COVER_ZOOM_STEP));
}
export const normalizeCoverZoom = value => parseCoverZoom(value) ?? COVER_ZOOM_DEFAULT;

// How many times the size of before the covers are drawn: 1 in the middle, SMALLEST at the left end, LARGEST at the right end (each half grows by the same factor from one step to the next).
export function coverScale(value) {
  const place = normalizeCoverZoom(value) / COVER_ZOOM_MAX;
  const scale = place < 0.5 ? SMALLEST ** ((0.5 - place) / 0.5) : LARGEST ** ((place - 0.5) / 0.5);
  return Math.round(scale * 1000) / 1000;
}

// On a phone the covers stand in columns of the same width, two of them at the size of before: the slider changes how many (one to three: with more the three marks of a cover would not fit on it).
export const coverColumnsOnPhones = value => Math.max(1, Math.min(3, Math.round(2 / coverScale(value))));

// What the slider tells: the size in percent of the size of before.
export const coverZoomText = value => Math.round(coverScale(value) * 100) + '%';

// A place together with the time it was chosen, as the window and the app keep it ({ value, at }; the window keeps it as a text of JSON): null when it is not one. A time that is missing or wrong is 0 (older than everything).
export function parseCoverZoomRecord(raw) {
  let record = raw;
  if (typeof record === 'string') { try { record = JSON.parse(record); } catch { return null; } }
  if (!record || typeof record !== 'object' || Array.isArray(record)) return null;
  const value = parseCoverZoom(record.value); if (value === null) return null;
  const at = Number(record.at);
  return { value, at: Number.isFinite(at) && at > 0 ? at : 0 };
}

// The window kept a place (mine) and the app kept one (kept), or one of them nothing (null): the one that was chosen last is the place. The app's wins when they were chosen at the same time (or when neither has a time).
// The answer says what has to be done with it: tell = the app has to be given it, keep = the window has to keep it. A window can be behind (the program was ended before its storage was written) and so can the app (a write that failed).
export function chooseCoverZoom(mine, kept) {
  if (!mine && !kept) return null;
  if (!kept) return { ...mine, tell: true, keep: false };
  if (!mine || kept.at >= mine.at) return { ...kept, tell: false, keep: !mine || mine.value !== kept.value || mine.at !== kept.at };
  return { ...mine, tell: true, keep: false };
}
