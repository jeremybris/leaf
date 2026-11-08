// Stepping through search matches page by page: the arrow buttons beside the search box.
//
// `matches` are in reading order. `locate(match)` says where a match lies against what is on screen now: -1 before it, 0 on it
// (on the page, or one of the two pages of a spread), 1 after it.
//  - forward: the first match after the page on screen (never one on it); past the last match the search comes round to the first
//    match of the book;
//  - backward: the last match before the page on screen (never one on it); before the first match it comes round to the last one.
// Returns the index of the match to go to, or -1 when there are no matches.
export function pageStepMatch(matches, direction, locate) {
  const count = matches?.length || 0;
  if (!count) return -1;
  if (direction > 0) {
    for (let index = 0; index < count; index++) if (locate(matches[index]) > 0) return index;
    return 0;
  }
  for (let index = count - 1; index >= 0; index--) if (locate(matches[index]) < 0) return index;
  return count - 1;
}
