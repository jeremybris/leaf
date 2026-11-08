// How All Books is laid out (the "Books" button between the filter button and the order button, with its own menu): as books ("Books", the
// list with its letters, filters and orders that was always there) or as the folders they are in ("Folders", the folder cards and
// "Books in this folder" that a library's tab shows). The choice is remembered with the filters and the order, so it is the same when
// the app is opened again.

export const SHELF_MODES = [['books', 'Books'], ['folders', 'Folders']];
export const DEFAULT_SHELF = 'books';
export const validShelf = mode => SHELF_MODES.some(([key]) => key === mode) ? mode : DEFAULT_SHELF;
export const shelfLabel = mode => (SHELF_MODES.find(([key]) => key === validShelf(mode)) || SHELF_MODES[0])[1];

// The folder All Books opens on when it shows folders: the top ('' — a card for each library folder) when there are several library
// folders, the one library folder itself when there is only one (its folders and books are all the books there are, so the card that
// would stand alone is skipped). `rootNames` are the names the library folders go by (what a book's `folder` begins with).
export function allBooksFolderRoot(rootNames) {
  const names = [...new Set((Array.isArray(rootNames) ? rootNames : []).map(name => String(name || '')).filter(Boolean))];
  return names.length === 1 ? names[0] : '';
}
