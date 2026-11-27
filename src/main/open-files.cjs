// Books that Windows asks Leaf to open: a double-click in File Explorer ("Leaf Book Library.exe" "C:\Books\Dune.epub"), "Open with", or a path typed after the program's name.
// Pure helpers (no Electron): which argument of a command line is the book, and what to tell the person when it cannot be opened.
const path = require('node:path'), fs = require('node:fs'), { fileURLToPath } = require('node:url');

// The arguments that can be a file: everything after the program that is not a switch (Chromium's own switches, such as --user-data-dir=..., start with a dash).
// Started as "electron . <file>" (the development copy) the first of them is the app's own folder. It is the first one wherever the switches stand: the command line a
// running Leaf is handed by a second start has its switches moved in front of the other arguments.
function candidateArguments(argv, defaultApp) {
  const positional = (Array.isArray(argv) ? argv : []).slice(1).filter(arg => typeof arg === 'string' && arg.trim() && !arg.startsWith('-'));
  return defaultApp ? positional.slice(1) : positional;
}

function resolveArgument(arg, cwd) {
  let text = arg.trim();
  if (/^file:\/\//i.test(text)) { try { text = fileURLToPath(text); } catch { return null; } }
  return path.resolve(cwd || process.cwd(), text);
}

function kindOfFile(file, statSync) {
  try { return statSync(file).isFile() ? 'file' : 'folder'; } catch (error) { return error?.code === 'ENOENT' || error?.code === 'ENOTDIR' ? 'missing' : 'unreadable'; }
}

// The first argument that is a book Leaf can read: { file }. When there is an argument but none of them can be opened: { error } says why (the first one's reason).
// Nothing asked for (a plain start): null.
function pickFile(argv, { defaultApp = false, cwd, supported, statSync = fs.statSync } = {}) {
  const candidates = candidateArguments(argv, defaultApp);
  if (!candidates.length) return null;
  let firstProblem = null;
  for (const arg of candidates) {
    const file = resolveArgument(arg, cwd);
    if (!file) { firstProblem = firstProblem || { error: 'Leaf could not understand the address "' + arg + '".' }; continue; }
    const name = path.basename(file) || file, ext = path.extname(file).toLowerCase(), kind = kindOfFile(file, statSync);
    if (kind === 'file' && supported.has(ext)) return { file };
    if (firstProblem) continue;
    if (kind === 'missing') firstProblem = { error: 'Leaf could not find "' + name + '". It may have been moved or deleted.' };
    else if (kind === 'folder') firstProblem = { error: '"' + name + '" is a folder, not a book.' };
    else if (kind === 'unreadable') firstProblem = { error: 'Leaf could not open "' + name + '".' };
    else firstProblem = { error: 'Leaf cannot read ' + (ext ? '"' + ext + '" files' : 'a file like "' + name + '"') + '. It opens PDF, EPUB, MOBI, AZW, FB2, comic archives (CBZ, CBR, ZIP, RAR, 7Z), pictures and audiobooks (M4B, MP3, M4A, OPUS, OGG, FLAC).' };
  }
  return firstProblem;
}

// Does this 'did-start-navigation' start a new page in the window (a first load, a reload, another address)? One that only starts a frame inside the page (an EPUB's page, a MOBI or
// FB2 section) or only changes the address inside the page does not: the page that is there keeps what it asked for. Both forms of the event are understood (details object, or the older arguments).
function startsNewPage(details, ...legacy) {
  const mainFrame = details && details.isMainFrame !== undefined ? details.isMainFrame : legacy[2], sameDocument = details && details.isSameDocument !== undefined ? details.isSameDocument : legacy[1];
  return !!mainFrame && !sameDocument;
}

module.exports = { candidateArguments, resolveArgument, pickFile, startsNewPage };
