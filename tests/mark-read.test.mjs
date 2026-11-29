// Run with: node --test
// The ⋮ menu of a cover: "Mark Book as Read" (or "Mark Book as Unread" for a book that is read) directly under "Add to Collection", and the check mark that a read book has at the bottom left of its cover.
// The real function that does the marking is cut out of src.js and run against stand-ins; the markup and the style are checked in the source.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const src = read('../src/renderer/src.js'), css = read('../src/renderer/style.css'), readme = read('../docs/DETAILS.md');

function cut(name) {
  const at = src.indexOf('function ' + name + '('); assert.ok(at >= 0, name + ' is in src.js');
  const start = src.slice(Math.max(0, at - 6), at) === 'async ' ? at - 6 : at;
  let i = src.indexOf('(', at), depth = 0;
  for (; i < src.length; i++) { if (src[i] === '(') depth++; else if (src[i] === ')' && --depth === 0) break; }
  i = src.indexOf('{', i); depth = 0; let quote = null;
  for (; i < src.length; i++) { const c = src[i]; if (quote) { if (c === '\\') i++; else if (c === quote) quote = null; continue; } if (c === '"' || c === "'" || c === '`') { quote = c; continue; } if (c === '/' && src[i + 1] === '/') { i = src.indexOf('\n', i); continue; } if (c === '{') depth++; else if (c === '}' && --depth === 0) return src.slice(start, i + 1); }
  throw new Error('no end for ' + name);
}

function harness({ answer } = {}) {
  const calls = { requests: [], rendered: 0, toasts: [], cache: [] };
  const state = { books: [{ id: 'a', title: 'Dune', progress: { value: 0.3 } }, { id: 'b', title: 'Emma', progress: { value: 0 } }] };
  const request = async (url, init) => { calls.requests.push([url, init]); if (answer instanceof Error) throw answer; return typeof answer === 'function' ? answer(url, init) : answer; };
  const api = new Function('state', 'request', 'updateFilterCacheForBook', 'render', 'toast', cut('setBookRead') + '\nreturn { setBookRead };')(state, request, book => calls.cache.push(book.id), () => { calls.rendered++; }, message => calls.toasts.push(message));
  return { ...api, state, calls };
}

test('marking a book writes {read} to its reading position and puts the answer in the list; the filters and the view follow', async () => {
  const h = harness({ answer: { id: 'a', title: 'Dune', progress: { value: 0.3, read: true } } });
  await h.setBookRead(h.state.books[0], true);
  assert.deepEqual(h.calls.requests, [['/api/book/a/progress', { method: 'POST', body: '{"read":true}' }]], 'only the mark is sent: the page and the time of reading are not touched');
  assert.equal(h.state.books[0].progress.read, true); assert.equal(h.state.books[1].title, 'Emma', 'the other books are as they were'); assert.deepEqual(h.calls.cache, ['a'], 'the Unread / Currently Reading filters are told'); assert.equal(h.calls.rendered, 1); assert.deepEqual(h.calls.toasts, ['Marked "Dune" as read.']);
  const un = harness({ answer: { id: 'a', title: 'Dune', progress: { value: 0.3, read: false } } }); await un.setBookRead(un.state.books[0], false);
  assert.equal(un.calls.requests[0][1].body, '{"read":false}'); assert.deepEqual(un.calls.toasts, ['Marked "Dune" as unread.']);
});

test('a book that cannot be marked says so, and nothing changes: the library does not answer, answers for another book, or answers with nothing', async () => {
  for (const answer of [new Error('The shared library cannot be reached right now.'), { id: 'zzz', progress: { read: true } }, null, undefined]) {
    const h = harness({ answer }); await h.setBookRead(h.state.books[0], true);
    assert.equal(h.state.books[0].progress.read, undefined, JSON.stringify(answer)); assert.equal(h.calls.rendered, 0); assert.equal(h.calls.toasts.length, 1); assert.match(h.calls.toasts[0], /cannot be reached right now|did not answer for this book/);
  }
  const named = harness({ answer: { id: 'b', title: 'Emma', progress: { value: 0, read: true } } }); named.state.books[1].filename = 'Emma.epub'; named.state.books[1].title = ''; await named.setBookRead(named.state.books[1], true); assert.deepEqual(named.calls.toasts, ['Marked "Emma.epub" as read.'], 'a book with no title is named by its file');
});

test('the menu: Mark Book as Read directly under Add to Collection, then Download, then Remove from; the item says what a click does, and works on the book as it is now', () => {
  assert.ok(src.includes("menu.append(openFolder,collectionItems.add,goCollection,markRead,colourWhole,download,collectionItems.remove,markedUpFolder,removeLocal,regroup,remove);"));
  assert.ok(src.includes("markRead.textContent=isRead(book)?'Mark Book as Unread':'Mark Book as Read';"), 'the words');
  assert.ok(src.includes("markRead.onclick=event=>{event.stopPropagation();closeBookMenus();const current=state.books.find(item=>item.id===book.id)||book;setBookRead(current,!isRead(current));};"), 'a click does the opposite of what the book is now (the card may be older than the library)');
  assert.ok(src.includes("markRead.type='button';markRead.className='book-menu-item';markRead.setAttribute('role','menuitem')"), 'an item of the menu like the others');
  assert.ok(!/markRead\.hidden/.test(src), 'it is for every book: of this computer, of a shared library, in a browser');
});

test('the check mark: a read book has it on its cover, always shown, at the bottom left (the heart is at the bottom right); it says what it is', () => {
  assert.ok(src.includes("cover.appendChild(fav);if(isRead(book)){const done=document.createElement('span');done.className='read-badge';done.textContent='✓';done.title='Read';done.setAttribute('role','img');done.setAttribute('aria-label','Read');cover.appendChild(done);}if(isDownloaded(book)){"));
  const rule = /\.read-badge\{([^}]*)\}/.exec(css)?.[1] || ''; assert.ok(rule, 'a style for it');
  for (const part of ['position:absolute', 'left:50%', 'transform:translateX(-50%)', 'bottom:var(--badge-edge,7px)', 'width:var(--badge,27px)', 'height:var(--badge,27px)', 'border-radius:50%', 'z-index:2']) assert.ok(rule.includes(part), part);
  assert.ok(!css.includes('.cover-marks'), 'at the bottom middle of the cover on its own (1.8.43), the downloaded mark at the left corner and the heart at the right');
  assert.ok(!/opacity\s*:\s*0|display\s*:\s*none|visibility\s*:\s*hidden/.test(rule), 'never hidden'); assert.ok(!/\.read-badge:hover|:hover\s*\.read-badge|book-card:hover\s+\.read-badge/.test(css), 'shown without the mouse over the cover');
  assert.match(css, /\.favorite-btn\{position:absolute;right:var\(--badge-edge,7px\);bottom:var\(--badge-edge,7px\);width:var\(--badge,27px\);height:var\(--badge,27px\);/, 'the heart is the same size at the other corner (the size and the edge are the ones of the marks: 27 px and 7 px at the normal size of the covers, see cover-zoom.test.mjs)');
});

test('the lists follow the mark: Finished books, the filters and the counts all use the one status; a collection or a folder card needs no mark', () => {
  assert.ok(src.includes("if(status==='Finished')sets.finished.add(book.id);") && !src.includes("state.view === 'Finished'"), 'the Finished filter of All Books (the Finished tab is gone since 1.8.35)');
  assert.ok(src.includes("if (reading(book) === 'Reading') { const p = document.createElement('div'); p.className = 'book-progress';"), 'a book that is read has no progress bar');
  assert.ok(src.includes("function addBookToFilterSets(sets,book){const status=reading(book);"), 'Unread Books and Currently Reading');
  assert.ok(src.includes("const bookFilterSignature=book=>book.id+':'+String(book.format||'').toUpperCase()+':'+(pagesOf(book)||0)+':'+reading(book);"), 'the saved filter lists notice a mark');
});

test('the README says it', () => {
  for (const text of ['"Mark Book as Read" (for a book that is read already: "Mark Book as Unread")', 'a check mark at the bottom middle of its cover, always shown', 'when it is closed within its last ten pages', 'until "Mark Book as Unread" is chosen', 'so a book of a shared library is marked on the host too']) assert.ok(readme.includes(text), text);
});

// ---------------------------------------------------------------------------------------------------- what the review of this version found
test('a cover that arrives later replaces only the picture: the check mark and the heart on the cover stay', () => {
  const classes = new Set(['has-cover']);
  const picture = () => ({ className: 'cover-art', remove() { this.removed = true; } });
  const old = picture(), badge = { className: 'read-badge' }, heart = { className: 'favorite-btn' };
  const cover = { children: [old, heart, badge], classList: { add: name => classes.add(name), remove: name => classes.delete(name) }, querySelectorAll(selector) { assert.equal(selector, ':scope > .cover-art', 'only the pictures'); return this.children.filter(child => child.className === 'cover-art'); }, prepend(node) { this.children.unshift(node); } };
  old.remove = () => { cover.children = cover.children.filter(child => child !== old); old.removed = true; };
  const card = { dataset: { id: 'b1' }, querySelector: selector => (selector === '.book-cover' ? cover : null) };
  const document = { querySelectorAll: selector => (selector === '.book-card[data-id]' ? [card] : []), createElement: () => ({ className: '', classList: { add() {} }, set src(value) { this.url = value; } }) };
  const code = ['setCover', 'updateGeneratedCovers'].map(cut).join('\n') + '\nreturn updateGeneratedCovers;';
  const update = new Function('document', 'coverUrl', 'booksInside', 'findCollection', 'collectionHas', 'makeUserCollectionCard', 'state', code)(document, book => '/cover/' + book.id, () => [], () => null, () => false, () => null, { userCollections: [] });
  update([{ id: 'b1', coverGenerated: true }]);
  assert.equal(old.removed, true, 'the old picture is taken away'); assert.ok(cover.children.includes(heart) && cover.children.includes(badge), 'the heart and the check mark are still on the cover');
  assert.equal(cover.children[0].className, 'cover-art'); assert.equal(cover.children[0].url, '/cover/b1', 'the new picture is first, under them'); assert.equal(cover.children.length, 3);
  assert.ok(classes.has('has-cover'), 'the cover has its picture again');
});

test('removing a downloaded copy says what goes back to the host: the heart always, the page and the read mark when the host is connected', () => {
  assert.ok(src.includes('comes back there with the heart of this copy and, when that library is connected, the page and read mark of this copy.'));
});

test('the Download item of every card of the book is ready again when a download fails (the cards may have been drawn again meanwhile)', () => {
  assert.ok(src.includes("finally{downloadsRunning.delete(book.id);button.disabled=false;button.textContent='Download';document.querySelectorAll('[data-download-for=\"'+book.id+'\"]').forEach(item=>{item.disabled=false;item.textContent='Download';});}"));
});

test('the progress bar of a book that is being read is drawn over the bottom edge of its cover, in every list (1.9.33), not under it', () => {
  const card = src.slice(src.indexOf("if (reading(book) === 'Reading') { const p = document.createElement('div'); p.className = 'book-progress';"), src.indexOf("card.addEventListener('click', e => { if (e.target === cover"));
  assert.ok(card.includes('cover.appendChild(p)') && !card.includes('card.appendChild(p)'), 'the bar is a child of the cover, which clips it to the rounded corners and lifts it with the cover');
  const rule = /\.book-progress\{([^}]*)\}/.exec(css)?.[1] || ''; assert.ok(rule, 'a style for it');
  for (const part of ['position:absolute', 'left:0', 'right:0', 'bottom:0', 'z-index:2', 'height:4px', 'margin:0']) assert.ok(rule.includes(part), part);
  assert.ok(!/margin-top/.test(rule), 'no gap left under the cover for it');
  assert.equal((src.match(/className\s*=\s*'book-progress'/g) || []).length, 1, 'one place makes the bar: the card of a book, which every list (All Books, Home, Reading, Favorites, collections, folders, search) uses');
  assert.ok(readme.includes('The reading progress bar sits on the cover (1.9.33)'), 'the README says so');
});

test('a collection and books grouped together show the pages read of all their books out of all their pages on the bottom edge of the cover (1.9.37)', () => {
  assert.ok(src.includes("addCollectionProgress(cover,books);") && src.includes("addCollectionProgress(cover,collection.books);"), 'both kinds of collection card');
  assert.ok(!/\/\/[^\n]*addCollectionProgress\(cover,(?:collection\.)?books\);/.test(src), 'and both are code: from 1.9.38 the call of a collection of your own was the tail of a // comment, so its card had no bar');
  const run = new Function('isRead', cut('collectionProgress') + '\nreturn collectionProgress;')(book => book.progress && book.progress.read === true);
  const b = (pages, value, read) => ({ pageCount: pages, progress: { value, read } });
  assert.deepEqual(run([b(100, 0.5), b(300, 0), b(100, 1, true)]), { total: 500, done: 150 }, 'a book that is read counts whole, another by its position');
  assert.deepEqual(run([b(100, 0.25), { pageCount: undefined, progress: { value: 0.9 } }]), { total: 100, done: 25 }, 'a book whose pages are not known is left out');
  assert.equal(run([]), null); assert.equal(run([b(0, 0.5)]), null);
});
test('collection covers: no number-of-books label on the cover, no word Collection under it (1.9.38)', () => {
  assert.ok(!src.includes("className='collection-badge'") && !src.includes("'Collection · '"), 'no badge and no "Collection ·"');
  assert.ok(src.includes("summary.textContent=collection.books.length+' books'"), 'the number of books stays under the cover');
});
test('no author line under the cover of a book (1.9.35): the card is title, page count, tags', () => {
  assert.ok(src.includes('card.append(title, pageCount, tags);') && !src.includes('card.append(title, author, pageCount, tags);'), 'the author element is not in the card');
  assert.ok(src.includes('const who=authorText(book)'), 'the author text is still made for the details');
});
test('no host label (On <host>) under the covers of a connected computer\'s books (1.9.34)', () => {
  assert.ok(!src.includes("x.className='tag host-tag'") && !src.includes("'On '+(book.hostName"), 'the card makes no host tag');
  assert.ok(src.includes("x.className='tag duplicate-tag'"), 'the other tags stay');
});
