// Pages that show books of a tab only. The Favorites tab, the tab of a library folder and the tab of the host's library each show some of the books; a page opened from one of them (a collection of series opened from a card,
// a folder opened from a folder card of the Folders layout) holds the books of that tab and not the other books of the series or the folder. The page's name carries the tab it was opened from:
//   'collection:<key>'            a collection of All Books: every book of the series
//   'collection:<key>@<tab>'      a collection opened from a tab: the books of the series that tab shows (<tab> is a tab or a page, 'Favorites', 'host', 'folder:Manga', 'folder:Manga@Favorites')
//   'folder:<path>'               a library folder's tab, or a folder of All Books: the books in the folder and the folders inside it
//   'folder:<path>@<tab>'         a folder opened from the Favorites tab or the host's tab: the books of that tab in the folder
// Every part is written with encodeURIComponent, so none of them has an '@' in it.

export function seriesView(key, scope = '') {
  return 'collection:' + encodeURIComponent(key) + (scope ? '@' + encodeURIComponent(scope) : '');
}
export function folderView(path, scope = '') {
  return 'folder:' + encodeURIComponent(path) + (scope ? '@' + encodeURIComponent(scope) : '');
}

// { head, scope } of what follows the prefix of a page's name: the part before the '@' and the tab after it ('' for none); null when it cannot be read.
function parts(rest) {
  const at = rest.indexOf('@');
  try { return { head: decodeURIComponent(at < 0 ? rest : rest.slice(0, at)), scope: at < 0 ? '' : decodeURIComponent(rest.slice(at + 1)) }; } catch { return null; }
}

// { key, scope } of a collection page (scope is '' for the collection of All Books), or null when `view` is not one or its name cannot be read.
export function parseSeriesView(view) {
  const text = String(view || '');
  if (!text.startsWith('collection:')) return null;
  const read = parts(text.slice(11));
  return read ? { key: read.head, scope: read.scope } : null;
}
// { path, scope } of a folder page (scope is '' for a library folder's tab and the folders of All Books), or null when `view` is not one or its name cannot be read.
export function parseFolderView(view) {
  const text = String(view || '');
  if (!text.startsWith('folder:')) return null;
  const read = parts(text.slice(7));
  return read ? { path: read.head, scope: read.scope } : null;
}

// The tab a page belongs to, followed through the pages it was opened from: 'Favorites' for the Favorites tab and for every page opened from it, 'host' likewise, 'folder:Manga' for the tab of that folder and the collections opened from it,
// and the name itself for any other page. It says which tab of the sidebar is the page's own, and which books the page may show.
export function scopeRoot(view) {
  let current = String(view || '');
  for (let step = 0; step < 4; step++) {
    const page = parseSeriesView(current) || parseFolderView(current);
    if (!page || !page.scope) return current;
    current = page.scope;
  }
  return current;
}
