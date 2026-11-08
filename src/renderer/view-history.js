// The pages that were shown before the one that is shown: what the big arrow at the top left of a collection or a folder goes back to (src.js).
// A page is { view, shelf }: the name of the view (state.view: 'Home', 'All books', 'folder:...', 'collection:...') and, for All books and folders, the layout it had (list or folders).

import { parseSeriesView, parseFolderView, folderView } from './view-scope.js';

export function createViewHistory({ limit = 60 } = {}) {
  const stack = [];
  return {
    // The page that is being left. A page that is already the last one is not put twice.
    push(page) {
      if (!page || typeof page.view !== 'string' || !page.view) return;
      const last = stack.at(-1); if (last && last.view === page.view && last.shelf === (page.shelf ?? null)) return;
      stack.push({ view: page.view, shelf: page.shelf ?? null }); while (stack.length > limit) stack.shift();
    },
    // The page to go back to from `current`: the last one that was shown and still exists (`exists(view)`), skipping the ones that are this very page; when there is none, the page above this one (`fallback(view)`), or null.
    // What is taken from the history is not kept: going back is a step back, not a new page.
    back(current, { exists = () => true, fallback = () => null } = {}) {
      while (stack.length) { const entry = stack.pop(); if (entry.view === current || !exists(entry.view)) continue; return entry; }
      const parent = fallback(current); return parent && parent.view && parent.view !== current ? { view: parent.view, shelf: parent.shelf ?? null } : null;
    },
    size: () => stack.length,
  };
}

// The page above a collection or a folder, for when there is no history to go back through (Leaf opened straight on it): a collection of series is in the tab it was opened from (view-scope.js: All books, the Favorites tab, the tab of a folder or of the host), a collection of yours is in the Collections page,
// a folder is in the folder above it (in the layout it was seen in), a folder of the top level is in All books; a folder opened from the Favorites tab or the host's tab is in that tab at the top.
export function backFallback(view, shelf = null) {
  const text = String(view || '');
  if (text.startsWith('collection:')) return { view: parseSeriesView(text)?.scope || 'All books', shelf: null };
  if (text.startsWith('ucoll:')) return { view: 'Collections', shelf: null };
  if (text.startsWith('folder:')) {
    const page = parseFolderView(text), parts = (page ? page.path : '').split('/').filter(Boolean), tab = page ? page.scope : ''; parts.pop();
    return parts.length ? { view: folderView(parts.join('/'), tab), shelf } : tab ? { view: tab, shelf } : { view: 'All books', shelf: null };
  }
  return { view: 'Home', shelf: null };
}
