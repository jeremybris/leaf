'use strict';
// What Leaf keeps on a computer's drive to save time, in four caches (Settings > Library, 1.9.21: a pie chart for this computer and one for the host computer it is connected to):
//   downloaded      what the host sent here (its findings and its painted pages), in the "downloaded" folder: all of it.
//   colorized       the pages the colorization painted here (the program's colorized folder), and the pages the host painted (they are in the downloaded folder).
//   puzzles         the matches of solutions to puzzles: the program's findings of kind puzzle, the host's (in the downloaded folder), and the reader's records (the window's store).
//   panels-indexes  the panels and balloons of pages and the indexes of books: the same three places.
// measure() answers with the parts, as they are kept, and the chart adds them up (cache-chart.js summarizeCaches: what is in the downloaded folder is counted there once, not again with the cache it belongs to).
// clear(kind) empties a cache everywhere it is kept; a part that cannot be emptied does not stop the others, and what failed is told at the end.
// The reader's records live in the window's own store (IndexedDB), which only a window can read: `reader` (main.cjs: the hidden window) measures and empties them when this computer is asked by another one;
// the page that asks for its own computer measures and empties its own records itself (reader: false / includeReader false).
const KINDS = ['downloaded', 'colorized', 'puzzles', 'panels-indexes'];
const part = value => ({ bytes: Number(value && value.bytes) || 0, files: Number(value && value.files) || 0, books: Number(value && value.books) || 0 });

function createCacheReport({ findings, downloaded, colorizer, panelKinds = [], indexKinds = [], reader = null, log = () => {} } = {}) {
  async function measure({ includeReader = true } = {}) {
    const sums = async (store, kinds) => part(await store.sizeOfKinds(kinds));
    const [downloadedAll, painted, shown, ownColour, ownPuzzles, sentPuzzles, ownPanels, sentPanels, ownIndexes, sentIndexes] = await Promise.all([
      downloaded.size(), downloaded.sizeOfKind('colorized'), downloaded.sizeOfKind('coloured'), colorizer.cacheSize(), findings.sizeOfKind('puzzle'), downloaded.sizeOfKind('puzzle'),
      sums(findings, panelKinds), sums(downloaded, panelKinds), sums(findings, indexKinds), sums(downloaded, indexKinds)]);
    let readerPart = null;
    if (includeReader && reader) { try { readerPart = await reader.measure(); } catch (error) { log('the records of the reader could not be measured: ' + (error?.message || error)); } }
    return {
      version: 1,
      downloaded: part(downloadedAll),
      colorized: { own: part(ownColour), hostPainted: { bytes: (painted.bytes || 0) + (shown.bytes || 0), files: (painted.files || 0) + (shown.files || 0), books: Math.max(painted.books || 0, shown.books || 0) } },
      puzzles: { own: part(ownPuzzles), hostSent: part(sentPuzzles) },
      panels: { own: ownPanels, hostSent: sentPanels },
      indexes: { own: ownIndexes, hostSent: sentIndexes },
      reader: readerPart,
    };
  }
  async function clear(kind, { includeReader = true } = {}) {
    if (!KINDS.includes(kind)) throw Object.assign(new Error('Not one of the caches: ' + kind), { code: 'unknown-kind' });
    const failed = [], run = async (what, action) => { try { await action(); } catch (error) { failed.push(what + ' (' + (error?.message || 'unknown error') + ')'); } };
    if (kind === 'downloaded') { await run('the downloaded folder', () => downloaded.clear()); }
    else if (kind === 'colorized') { await run('the painted pages', () => colorizer.forget()); await run('the pages painted by the host', async () => { await downloaded.clearKind('colorized'); await downloaded.clearKind('coloured'); }); }
    else if (kind === 'puzzles') { await run('the puzzle findings', () => findings.clearKind('puzzle')); await run('the puzzle findings of the host', () => downloaded.clearKind('puzzle')); }
    else { const kinds = [...panelKinds, ...indexKinds]; await run('the panels and indexes found here', () => findings.clearKinds(kinds)); await run('the panels and indexes of the host', () => downloaded.clearKinds(kinds)); }
    if (includeReader && reader) await run('the records of the reader', () => reader.clear(kind));
    if (failed.length) throw Object.assign(new Error('Not deleted from ' + failed.join(' and from ')), { code: 'partial', failed });
  }
  return { measure, clear, KINDS };
}

module.exports = { createCacheReport, KINDS };
