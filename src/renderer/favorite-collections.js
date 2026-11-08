// Favorite collections (1.9.11): a collection — a series Leaf forms from the names of books ("Batman 1", "Batman 2"), or one the person made — can be a favorite like a book can. The Favorites tab and the Favorites filter of
// All Books then show the collection itself as one card, and its books are not hearted. What a favorite is: a key, "s:" and the series key (collections.js), or "u:" and the id of a collection of the person's (user-collections.js);
// the computer that has the library keeps them for each profile (favorite-collections.cjs) and sends the ones of the profile that is reading. The functions here are plain rules; src.js draws and asks.
export const SERIES = 's:';
export const COLLECTION = 'u:';
export const seriesFavoriteKey = key => SERIES + key;
export const collectionFavoriteKey = id => COLLECTION + id;

// The keys the computer sent (a list), as the Set the page keeps; anything that is not a key is let go.
export const adoptFavoriteCollections = list => new Set((Array.isArray(list) ? list : []).filter(key => typeof key === 'string' && key.length > 2 && (key.startsWith(SERIES) || key.startsWith(COLLECTION))));

// Whether the series with this key was made a favorite.
export const isFavoriteSeries = (favorites, key) => Boolean(favorites && favorites.size > 0 && key && favorites.has(SERIES + key));
// Whether the collection of the person's with this id was made a favorite.
export const isFavoriteCollection = (favorites, id) => Boolean(favorites && favorites.size > 0 && id && favorites.has(COLLECTION + id));

// The books of a list grouped for the Favorites tab or the Favorites filter when a filter is on and the other books are shown one by one: only the series that are favorites become collection cards (`group` is
// groupIntoCollections, `split` the series that were split apart, `seriesOf` the series of a book); a favorite series of fewer than two books in the list is shown as the books it has.
export function groupFavoriteSeries(books, favorites, split, seriesOf, group) {
  const chosen = [], rest = [];
  for (const book of books || []) (isFavoriteSeries(favorites, seriesOf(book)?.key) ? chosen : rest).push(book);
  const grouped = group(chosen, split);
  return { collections: grouped.collections, singles: [...grouped.singles, ...rest] };
}

// The collections of the person's that are favorites, for the list of the favorites (alphabetical, as `collections` is): all of them, or — with other filters on — those with a book that passes them (`booksOf(collection)`
// are its books, `passes(book)` whether one passes the other filters; both left out: all of them).
export function favoritePosters(collections, favorites, { booksOf = null, passes = null } = {}) {
  if (!favorites || favorites.size === 0) return [];
  return (collections || []).filter(collection => isFavoriteCollection(favorites, collection.id) && (!passes || !booksOf || booksOf(collection).some(passes)));
}
