// Run with: node --test
// "Delete All Local Copies" in the ⋮ menu of a collection (2.0.13): the local copies of the books of that collection, on this device only.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { localCopiesOf, deleteCopiesQuestion, deleteCopiesAnswer, createBulkActions } from '../src/renderer/bulk-actions.js';

const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const src = read('../src/renderer/src.js'), main = read('../src/main/main.cjs'), preload = read('../src/preload/preload.cjs'), bulk = read('../src/renderer/bulk-actions.js');
const own = n => ({ id: 'own' + n, title: 'Own ' + n, format: 'CBZ' });
const downloaded = n => ({ id: 'dl' + n, title: 'Downloaded ' + n, format: 'CBZ', downloadedFrom: { id: 'b' + n, name: 'Desktop' } });
const standIn = n => ({ id: 'mk' + n, title: 'Marked ' + n, format: 'CBZ', markedUpFrom: 'C:/x', hostCopy: true });
const remote = n => ({ id: 'h' + String(n).padStart(8, 'b'), title: 'Host ' + n, format: 'CBZ', remote: true });

class El {
  constructor(tag = 'div') { this.tagName = tag; this.children = []; this.attrs = {}; this.hidden = false; this.textContent = ''; this.className = ''; this.listeners = {}; const set = new Set(); this.classes = set; this.classList = { add: name => set.add(name), contains: name => set.has(name) }; }
  appendChild(child) { this.children.push(child); return child; } setAttribute(name, value) { this.attrs[name] = value; } addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  fire(type) { for (const fn of this.listeners[type] || []) fn({ target: this, stopPropagation() {} }); }
}
const settle = () => new Promise(resolve => setImmediate(resolve));
function page({ local = true, answer = true, result = { removed: 2, failed: 0 }, cached = [], bridge = true } = {}) {
  const toasts = [], asked = [], removedIds = [], log = { closed: 0 };
  const localCopies = bridge ? { isCached: id => cached.includes(id), confirm: async text => { asked.push(text); return answer; }, remove: async ids => { removedIds.push(ids); if (result instanceof Error) throw result; return result; } } : null;
  const actions = createBulkActions({ document: { createElement: tag => new El(tag) }, $: () => new El('div'), state: {}, request: async () => ({}), toast: text => toasts.push(text), isLocalApp: local, isColourable: () => true, hasDownload: () => true, localCopies, closeBookMenus: () => { log.closed++; }, setTimer: () => 0 });
  return { actions, toasts, asked, removedIds, log };
}

test('the local copies of a collection: in the app, the books downloaded from a shared library and the marked up copy that stands in for one; in a browser, the books kept for offline reading; each once', () => {
  const books = [own(1), downloaded(2), downloaded(2), standIn(3), remote(4), { ...own(5), markedUpFrom: 'C:/y' }, null, undefined, {}];
  assert.deepEqual(localCopiesOf(books).map(book => book.id), ['dl2', 'mk3'], 'not a book of this computer, not its marked up copy, not a book still on the host');
  assert.deepEqual(localCopiesOf(books, { isLocalApp: false, isCached: id => id === remote(4).id }).map(book => book.id), [remote(4).id]);
  assert.deepEqual(localCopiesOf(books, { isLocalApp: false, isCached: () => { throw new Error('no store'); } }), []); assert.deepEqual(localCopiesOf(null), []);
});

test('what is asked first and what is said after', () => {
  assert.match(deleteCopiesQuestion(3), /^This moves the 3 books of this collection that you downloaded from a shared library to the Recycle Bin/); assert.match(deleteCopiesQuestion(3), /Only the files on this device are removed: the books stay in the shared library, and nothing else of this collection is touched\.$/);
  assert.match(deleteCopiesQuestion(1), /^This moves the book of this collection/); assert.match(deleteCopiesQuestion(1), /the book stays in the shared library/);
  assert.match(deleteCopiesQuestion(2, false), /^This removes the 2 books of this collection kept on this device for offline reading/);
  assert.equal(deleteCopiesAnswer({ removed: 3, failed: 0 }), 'Deleted the local copies of 3 books from this device.'); assert.equal(deleteCopiesAnswer({ removed: 1 }), 'Deleted the local copy of 1 book from this device.');
  assert.equal(deleteCopiesAnswer({ removed: 2, failed: 1 }), 'Deleted the local copies of 2 books from this device. 1 copy could not be removed.'); assert.equal(deleteCopiesAnswer({ removed: 0, failed: 2 }), 'No local copy could be deleted. 2 copies could not be removed.'); assert.equal(deleteCopiesAnswer(null), 'There was no local copy to delete.');
});

test('the item: last of the four, shown only for a collection with a local copy; a question first; only the copies of this collection are named', async () => {
  const p = page(), menu = new El('div'), more = new El('button'); let books = [own(1), remote(2)];
  const items = p.actions.menuItems(menu, () => books, more);
  assert.deepEqual(menu.children.map(item => item.textContent), ['Download All Books', 'Download All Colorized Books', 'Colorize All Books', 'Delete All Local Copies']); assert.ok(items.deleteCopies.classes.has('book-menu-remove') && items.deleteCopies.classes.has('book-menu-wrap'));
  more.fire('click'); assert.equal(items.deleteCopies.hidden, true, 'nothing downloaded in it');
  books = [own(1), downloaded(2), standIn(3), remote(4)]; more.fire('click'); assert.equal(items.deleteCopies.hidden, false);
  items.deleteCopies.onclick({ stopPropagation() {} }); await settle(); assert.equal(p.log.closed, 1, 'the menu closes');
  assert.equal(p.asked.length, 1); assert.match(p.asked[0], /^This moves the 2 books/); assert.deepEqual(p.removedIds, [['dl2', 'mk3']], 'not the own book, not the book still on the host'); assert.deepEqual(p.toasts, ['Deleted the local copies of 2 books from this device.']);
  const no = page({ answer: false }), kept = no.actions.menuItems(new El('div'), () => [downloaded(1)], null); kept.deleteCopies.onclick({ stopPropagation() {} }); await settle(); assert.deepEqual(no.removedIds, [], 'answered no: nothing is removed'); assert.deepEqual(no.toasts, []);
  const none = page(); await none.actions.deleteLocalCopies(() => [own(1)]); assert.deepEqual(none.asked, []); assert.deepEqual(none.toasts, ['No book of this collection has a local copy on this device.']);
  const bad = page({ result: new Error('The Recycle Bin is not there.') }); await bad.actions.deleteLocalCopies(() => [downloaded(1)]); assert.deepEqual(bad.toasts, ['The Recycle Bin is not there.']);
  const old = page({ bridge: false }), more2 = new El('button'), items2 = old.actions.menuItems(new El('div'), () => [downloaded(1)], more2); more2.fire('click'); assert.equal(items2.deleteCopies.hidden, true, 'a window that cannot remove them does not offer it');
  const browser = page({ local: false, cached: ['hbbbbbbb7'], result: { removed: 1, failed: 0 } }), more3 = new El('button'), items3 = browser.actions.menuItems(new El('div'), () => [remote(7), remote(8)], more3); more3.fire('click'); assert.equal(items3.deleteCopies.hidden, false, 'a browser with a book of the collection kept for offline reading');
  items3.deleteCopies.onclick({ stopPropagation() {} }); await settle(); assert.deepEqual(browser.removedIds, [['hbbbbbbb7']]); assert.match(browser.asked[0], /kept on this device for offline reading/);
});

test('the program: only downloaded copies, each with its marked up copies, to the Recycle Bin; nothing asked of the host; wired to the window', () => {
  const at = main.indexOf('async function removeDownloadedCopies(ids) {'), body = main.slice(at, main.indexOf('async function removeLocalCopies(id) {')); assert.ok(at > 0 && body.length > 200);
  assert.ok(body.includes("const download = book.markedUpFrom ? markedUpRoot(book) : book; if (!download || !download.downloadedFrom || seen.has(download.id)) continue;"), 'a book that was not downloaded is left alone');
  assert.ok(body.includes('result = await removeLocalCopies(download.id);'), 'the same removal as Remove Local Copy: the Recycle Bin, the book given back to the host\'s list'); assert.ok(body.includes('if (catalog.includes(download)) failed++; else removed++;'));
  assert.ok(!/hostConn|fetch\(|request\(/.test(body), 'nothing is asked of the host'); assert.ok(body.includes('return { ok: true, removed, failed, library: libraryReply(true) };'));
  assert.ok(main.includes("ipcMain.handle('leaf:remove-downloaded-copies', async (_event, ids) => removeDownloadedCopies(ids));"));
  assert.ok(preload.includes("removeDownloadedCopies: ids => ipcRenderer.invoke('leaf:remove-downloaded-copies', (Array.isArray(ids) ? ids : []).map(String)),"));
  assert.ok(src.includes('localCopies:deleteLocalCopiesBridge(),') && src.includes('const result=await window.leaf.removeDownloadedCopies(ids);') && src.includes('confirm:askRemoveLocalCopy'));
  assert.ok(bulk.includes('deleteCopies.hidden = !(copiesOf(books).length > 0);'));
});
