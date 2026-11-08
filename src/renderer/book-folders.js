// The folders a book is listed in. A book is in the folder its file is in (`folder`). A book DOWNLOADED from a shared library is in a second one as well: the folder the host keeps it in (`hostFolder`, "Manga/Naruto", the host's own
// folder names), so that a download stays where it was: the folder of the host still holds it (the downloaded book in the place of the streamed one, never both), and so do the library's tabs and the Folders layout.
// In the pages of the host's library (hostOnly) a downloaded book is only in the host's folder: its file's folder is not a folder of the host.
// (inFolder and atFolder are asked of every book for every folder card of a long list: they make no arrays and no strings.)

const text = value => (typeof value === 'string' ? value : '');
// Is `path` the folder or a folder inside it?
const within = (path, folder) => path.length >= folder.length && path.startsWith(folder) && (path.length === folder.length || path.charCodeAt(folder.length) === 47);

export function foldersOf(book, hostOnly = false) {
  const own = text(book?.folder), host = text(book?.hostFolder);
  if (host && hostOnly) return [host];
  return host && host !== own ? [own, host] : [own];
}

// Is the book in `folder` or in a folder inside it? ('' is the library itself: every book.)
export function inFolder(book, folder, hostOnly = false) {
  if (!folder) return true;
  const host = text(book?.hostFolder);
  if (host) { if (within(host, folder)) return true; if (hostOnly) return false; }
  return within(text(book?.folder), folder);
}

// Is the book directly in `folder`?
export function atFolder(book, folder, hostOnly = false) {
  const host = text(book?.hostFolder);
  if (host) { if (host === folder) return true; if (hostOnly) return false; }
  return text(book?.folder) === folder;
}

// Is `book` listed under `folder` because of where its host keeps it (and not because of its own file)? For a folder card that stands for the host's folder: it has no menu of this computer's.
export const hostPlaced = (book, folder) => { const host = text(book?.hostFolder); return host !== '' && within(host, folder); };
