'use strict';
// Keeping a downloaded copy and the host's book in step. A book downloaded from a shared library is a file of this computer, read on its own; whenever this
// computer connects to the host again (at start, or when the host comes back), and while it is connected, what was read on either side reaches the other:
//   - the page, the page layout, the text font and size, and the heart: the side that changed last wins (each carries the time it was set);
//   - when the book was last opened (the "recently opened" row of Home and Reading now go by it): the later time wins, so a book read here while the host was away is the host's most recent one when it is back (1.9.12);
//   - the annotations of a text book: the two lists are made one (an annotation is the same by its id, the one changed last is kept), and each side
//     that lacks something gets it — the host keeps its "(with annotations)" copy up to date itself;
//   - the pen markings of a PDF or a picture: the copy this computer wrote ("<name> (with pen markings).pdf") is sent to the host whole, which writes it
//     over the marked up copy it already has of the book (or makes one) — the host's copy is always the one written last, on either computer.
// This module decides; main.cjs does (it holds the books and the connection).

const TEXT_FORMATS = new Set(['EPUB', 'KEPUB', 'MOBI', 'AZW3', 'AZW', 'FB2']);
const isTextFormat = format => TEXT_FORMATS.has(String(format || '').toUpperCase());
const at = value => (Number.isFinite(Number(value)) ? Number(value) : 0);

// The host's book that stands for the one a copy was downloaded from: the book itself, or the marked up copy that stands in for it on the host (the
// host's list leaves out an original that has a copy, and says which original a copy stands for).
function hostBookFor(hostBooks, hostId) {
  const list = Array.isArray(hostBooks) ? hostBooks : [];
  return list.find(book => book && book.hostId === hostId) || list.find(book => book && book.standsFor === hostId) || null;
}

// What to do about the page: 'push' (this computer read later), 'pull' (the host did), or nothing (the same time, or neither has read).
function progressAction(local, host) {
  const mine = at(local?.progress?.updatedAt), theirs = at(host?.progress?.updatedAt);
  if (mine > theirs) return 'push'; if (theirs > mine) return 'pull';
  // The same time (or none): a read mark set by hand carries no time of its own, so a mark that differs still goes to the side that lacks it — this computer's wins.
  const myMark = local?.progress?.read, theirMark = host?.progress?.read;
  if (typeof myMark === 'boolean' && myMark !== theirMark) return 'push';
  return null;
}
// When the book was last opened: the later time wins (a side that never opened it has 0). The page does not say it: the side that is sent a page writes its own time for it, and Home goes by the time the book was opened first.
function openedAction(local, host) {
  const mine = at(local?.lastOpenedAt), theirs = at(host?.lastOpenedAt);
  if (mine > theirs) return 'push'; if (theirs > mine) return 'pull';
  return null;
}
// The page layout: the side that set it last wins; set at the same time (or never timed) and different, this computer's is sent when it chose one.
function layoutAction(local, host) {
  if (!local?.layout || !host?.layout || local.layout === host.layout) return null;
  const mine = at(local.layoutAt), theirs = at(host.layoutAt);
  if (mine > theirs) return 'push'; if (theirs > mine) return 'pull';
  return local.layoutSet ? 'push' : host.layoutSet ? 'pull' : null;
}
// The heart: the side that gave or took it back last wins (each carries the time); with no time on either (hearts from before the time was kept) a heart is never lost: the side that has it gives it.
function favoriteAction(local, host) {
  const mine = Boolean(local?.favorite), theirs = Boolean(host?.favorite);
  if (mine === theirs) return null;
  const a = at(local?.favoriteAt), b = at(host?.favoriteAt);
  if (a > b) return 'push'; if (b > a) return 'pull';
  return mine ? 'push' : 'pull';
}
// The colouring of a black-and-white comic (the paintbrush, 1.8.82): the side that chose last wins; a side that never chose has nothing to say.
function colorizeAction(local, host) {
  const mine = typeof local?.colorize === 'boolean', theirs = typeof host?.colorize === 'boolean';
  if (!mine && !theirs) return null;
  if (mine && !theirs) return 'push'; if (theirs && !mine) return 'pull';
  if (local.colorize === host.colorize) return null;
  const a = at(local.colorizeAt), b = at(host.colorizeAt);
  if (a > b) return 'push'; if (b > a) return 'pull'; return 'push';
}
// The text font and size (a text book): likewise.
function textAction(local, host) {
  const mine = local?.text && typeof local.text === 'object' ? local.text : null, theirs = host?.text && typeof host.text === 'object' ? host.text : null;
  if (!mine && !theirs) return null;
  if (mine && !theirs) return 'push'; if (theirs && !mine) return 'pull';
  if (mine.font === theirs.font && Number(mine.size) === Number(theirs.size)) return null;
  const a = at(mine.updatedAt), b = at(theirs.updatedAt);
  if (a > b) return 'push'; if (b > a) return 'pull'; return 'push';
}

// Two lists of the same book's annotations made one: the same by id (or, from before ids, by locator), the one changed last kept; in the order made.
function mergeAnnotations(host, local) {
  const byKey = new Map();
  for (const item of [...(Array.isArray(host) ? host : []), ...(Array.isArray(local) ? local : [])]) {
    if (!item || typeof item !== 'object' || typeof item.locator !== 'string' || !item.locator) continue;
    const key = item.id || item.engine + '|' + item.locator, kept = byKey.get(key);
    if (!kept || at(item.updatedAt) >= at(kept.updatedAt)) byKey.set(key, item);
  }
  return [...byKey.values()].sort((a, b) => at(a.createdAt) - at(b.createdAt));
}
// Whether two lists say the same (the same annotations, each as last changed).
function sameAnnotations(a, b) {
  const list = value => (Array.isArray(value) ? value : []).map(item => [item.id || item.engine + '|' + item.locator, at(item.updatedAt), item.color, item.note || '']).sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
  return JSON.stringify(list(a)) === JSON.stringify(list(b));
}
function annotationsAction(local, host) {
  if (!isTextFormat(local?.format) && String(local?.format || '').toUpperCase() !== 'PDF' && !/^(M4B|MP3|M4A|OPUS|OGG|FLAC)$/i.test(String(local?.format || ''))) return null;   // (a PDF's, and an audiobook's bookmarks, are records like a text book's annotations)   // (a PDF's annotations, 1.9.51, are records like a text book's: no marked up copy file is made for them)
  const merged = mergeAnnotations(host?.annotations, local?.annotations);
  return { merged, push: !sameAnnotations(merged, host?.annotations), pull: !sameAnnotations(merged, local?.annotations) };
}

// The pen copy of this computer goes to the host when it was written after the last time it was sent, and after the host's own copy was last written
// (a copy the host wrote later is not written over by an older one from here). `hostCopy` is the host's marked up copy of the book, if it has one.
function penCopyAction(copyMtime, sentMtime, hostCopy) {
  const mtime = at(copyMtime); if (!mtime || mtime <= at(sentMtime)) return null;
  if (hostCopy && at(hostCopy.modified) > mtime + 2000) return null;
  return 'push';
}

// Manga or not (2.0.14): the host's word is taken once for each answer it gives (`mangaFromHost` remembers the answer taken), unless the person pressed the Manga button on this copy (`mangaManual`).
// So a copy downloaded before 2.0.14 and found Not Manga here (a file in colour, in a folder that is not called Manga) is put right the next time the host is reached.
function mangaAction(mine, hostManga) {
  if (!mine || (hostManga !== 'yes' && hostManga !== 'no')) return null;
  if (mine.mangaManual === true || mine.mangaFromHost === hostManga) return null;
  return 'pull';
}

module.exports = { mangaAction, isTextFormat, hostBookFor, progressAction, openedAction, layoutAction, favoriteAction, colorizeAction, textAction, mergeAnnotations, sameAnnotations, annotationsAction, penCopyAction };
