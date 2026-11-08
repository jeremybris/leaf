// The letters on the right of "All books" (the quick jump to titles). They are fixed to the window while the page scrolls, so they have to fit in what the
// window leaves free: below the sticky title bar and filter bar, above the progress bar at the bottom (when it shows), and, at the top of the page where they start
// lowest (level with the list), below where they begin there. Every letter is shrunk to fit rather than left to run off the screen.
export const LETTER_MAX = 25, LETTER_MIN = 11, BOTTOM_MARGIN = 12;

export function railLayout({ viewportHeight, stickyTop, pageTop = 0, covered = 0, count }) {
  const gap = count > 22 ? 1 : 2;
  const roomHigh = Math.max(0, viewportHeight - stickyTop - covered - BOTTOM_MARGIN);            // just under the header
  const roomLow = Math.max(0, viewportHeight - Math.max(stickyTop, pageTop) - covered - BOTTOM_MARGIN);  // level with the list, at the top of the page
  const follow = count * LETTER_MIN + Math.max(0, count - 1) * gap <= roomLow;   // even the smallest letters fit there: the rail may start level with the list
  const room = follow ? roomLow : roomHigh;                                      // otherwise it starts under the header from the beginning
  const letterHeight = count > 0 ? Math.max(LETTER_MIN, Math.min(LETTER_MAX, Math.floor((room - (count - 1) * gap) / count))) : LETTER_MAX;
  return {
    top: stickyTop, follow, letterHeight, gap,
    maxHeight: roomHigh,                                                         // the most it may use (beyond that it scrolls inside its own box)
    fits: count * letterHeight + Math.max(0, count - 1) * gap <= room,
  };
}
