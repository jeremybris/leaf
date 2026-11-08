// Collections the person makes (⋮ on a cover > Add to Collection): what the Collections page, the Add to Collection menu, Remove from and the pop-up of all collections are made from. A collection is { id, name, createdAt, updatedAt, bookIds };
// they come from the library (see src/main/user-collections.cjs) and are not the series "collections" of All Books.
export const MENU_COLLECTIONS = 5;
const VIEW_PREFIX = 'ucoll:';

export const collectionView = id => VIEW_PREFIX + id;
export const collectionIdOfView = view => (typeof view === 'string' && view.startsWith(VIEW_PREFIX) ? view.slice(VIEW_PREFIX.length) : null);
export const findCollection = (collections, id) => (Array.isArray(collections) ? collections : []).find(collection => collection.id === id) || null;
export const collectionHas = (collection, bookId) => !!collection && Array.isArray(collection.bookIds) && collection.bookIds.includes(bookId);

const byName = (a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true, sensitivity: 'base' }) || String(a.id).localeCompare(String(b.id));

// The folders of the Collections tab, and the pop-up's list: alphabetical.
export const collectionsByName = collections => (Array.isArray(collections) ? collections : []).slice().sort(byName);

// The collections a book is in, alphabetical (the "Remove from" submenu lists these).
export const collectionsWithBook = (collections, bookId) => collectionsByName(collections).filter(collection => collectionHas(collection, bookId));

// More collections than the short list holds: the Add to Collection submenu then starts with "View All Collections" (a pop-up with all of them).
export const needsViewAll = (collections, limit = MENU_COLLECTIONS) => (Array.isArray(collections) ? collections : []).length > limit;

// The menu's short list: the collections that changed last, the latest first (at most `limit`; fewer when there are fewer, none when there are none).
export const recentCollections = (collections, limit = MENU_COLLECTIONS) =>
  (Array.isArray(collections) ? collections : []).slice().sort((a, b) => (Number(b.updatedAt) || 0) - (Number(a.updatedAt) || 0) || (Number(b.createdAt) || 0) - (Number(a.createdAt) || 0) || byName(a, b)).slice(0, limit);

// The books of a collection that are in the library (a book taken out of the library, or hidden behind its marked up copy, is not counted).
export const collectionBooks = (books, collection) => { const ids = new Set(collection?.bookIds || []); return books.filter(book => ids.has(book.id)); };
