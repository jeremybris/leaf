// Run with: node --test
// 1.8.37: "Search for Metadata" moves from the top of the window to the bottom left of Settings (shown with the Metadata tab), and a search under
// way can be stopped: the button reads "Cancel search", the progress bar at the foot has a Cancel, and the matcher gives up the books it has not
// started (the ones it is on finish). The Library tab's maintenance row: the cache count and "Empty deleted library cache" at the right of
// Add folder, under the folder rows' trash can; "Open leaf folder" first among the log buttons below.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const http = require('../src/main/metadata/http.cjs');
const { createMetadataMatcher } = require('../src/main/metadata/index.cjs');

const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const html = read('../src/renderer/index.html'), css = read('../src/renderer/style.css'), src = read('../src/renderer/src.js'), main = read('../src/main/main.cjs'), readme = read('../docs/DETAILS.md');

test('the button is at the bottom left of Settings, shown with the Metadata tab, and no longer at the top of the window', () => {
  const topbar = html.slice(html.indexOf('class="topbar"'), html.indexOf('</header>') > 0 ? html.indexOf('</header>') : html.indexOf('<section class="welcome"'));
  assert.ok(!topbar.includes('metadata-btn') && !topbar.includes('Search for Metadata'), 'not at the top');
  assert.ok(html.includes('<div class="dialog-actions settings-actions"><div class="settings-metadata-tools" id="metadata-tools"><button class="btn secondary settings-metadata-search" id="metadata-btn" type="button" title="Search for Metadata: look up every book that has no details yet in the online catalogs (Google Books, Open Library, Apple Books, Audible, Goodreads, Amazon…)">Search for Metadata</button><button type="button" class="settings-help" data-help="help-metadata-search"') && html.includes('</div></div><button class="btn secondary settings-default-colors" id="default-colors"') && html.includes('>Default Colors</button><button class="btn secondary" id="library-settings-cancel">Cancel</button><button class="btn" id="library-settings-save">Save</button></div>'), 'first in the row of the dialog\'s buttons, with its "?" and Delete all Metadata; then Default Colors (Customization tab, 1.9.14), Cancel and Save');
  assert.ok(css.includes('.settings-metadata-tools{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-right:auto}') && css.includes('.settings-metadata-tools[hidden]{display:none}') && css.includes('.settings-metadata-search{flex:none}'), 'the group is pushed to the left, away from Cancel and Save, and the button is as wide as its words (flex:none, so that a narrow window does not cut them off)');
  assert.ok(src.includes("$('metadata-tools').hidden=settingsTab!=='metadata'||!isLocalApp;syncMetadataButton(lastMetadataStatus);"), 'shown on the Metadata tab only, saying what the search is doing');
  const note = html.match(/<div class="settings-help-text" id="help-metadata-search" hidden>([\s\S]*?)<\/div>/)?.[1] || '';
  assert.ok(note.startsWith('"Search for Metadata", at the bottom left of this window, looks up every book') && note.includes('plus ComicVine for comics and RanobeDB for light novels —') && !/Aladin|Lubimy|Korean|Polish/.test(note), 'the description is behind the "?" beside the button, and names the sources that are left');
  assert.ok(!html.includes('<p class="muted settings-tray-note">“Search for Metadata”') && !html.includes('<p class="muted settings-tray-note">"Search for Metadata"'), 'and no longer stands at the top of the tab');
  assert.ok(readme.includes('the button at the bottom left of Settings when its Metadata tab is open (it stood beside Scan library at the top right until 1.8.37)'));
});

test('while a search runs the button stops it, and the progress bar at the foot has a Cancel of its own', () => {
  assert.ok(src.includes("$('metadata-btn').onclick=()=>{if(metadataBusy())cancelMetadataSearch();else searchMetadata();};"), 'one button, two jobs');
  assert.ok(src.includes("btn.textContent=stopping?'Stopping…':busy?'Cancel Search':'Search for Metadata';btn.classList.toggle('danger',busy&&!stopping);"), 'its words follow the search');
  assert.ok(html.includes('<button class="cover-progress-log progress-cancel metadata-progress-cancel" id="metadata-cancel" type="button" title="Cancel Searching for Details: the details found so far are kept" aria-label="Cancel the Search for Details">Cancel</button>'), 'the Cancel on the progress bar, at its right end (1.8.74: level with the bar, not above it)');
  assert.ok(src.includes("const cancel=$('metadata-cancel');if(cancel){cancel.hidden=!busy;cancel.disabled=stopping;cancel.textContent=stopping?'Stopping…':'Cancel';cancel.setAttribute('aria-label',stopping?'Stopping the Search for Details':'Cancel the Search for Details');}"), 'shown while the search runs, and its name for a screen reader follows its words');
  assert.ok(src.includes("async function cancelMetadataSearch(){\n  if(!isLocalApp||!metadataBusy())return;examineStop=true;\n  try{const status=await request('/api/metadata/cancel',{method:'POST',body:'{}'});"), 'asks the matcher to stop and stops looking at first pages');
  assert.ok(main.includes("web.post('/api/metadata/cancel', (req, res) => {") && main.includes("metadataMatcher.stop(); res.json(metadataMatcher.status());"), 'the route');
  assert.ok(main.includes("if (!localRequest(req)) return res.status(403).json({ error: 'Books are matched on the computer that holds the library.' });\n    const status = metadataMatcher.status(); if (!status.running && !(status.covers > 0)) return res.json({ ...status, cancelled: false });"), 'only this computer, and nothing to stop is not an error');
});

test('the matcher: a search of many books stopped after the first finishes the books it is on, gives up the rest, and says it was cancelled; the next search starts clean', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-cancel-'));
  const respond = body => ({ ok: true, status: 200, headers: { get: name => (name.toLowerCase() === 'content-type' ? 'application/json' : null) }, text: async () => JSON.stringify(body), json: async () => body, arrayBuffer: async () => Buffer.alloc(0) });
  let answered = 0, release = null; const gate = new Promise(resolve => { release = resolve; });   // (the matcher's "is the internet there" probe, an ISBN nobody has, is answered at once; every real look-up waits at the gate)
  const volume = title => ({ id: 'g-' + title, volumeInfo: { title, authors: ['Someone'], publisher: 'Press', publishedDate: '2001', description: 'A description of ' + title + ' that is long enough to be kept as the summary of the book by the matcher, with several clauses in it.', pageCount: 300, industryIdentifiers: [], categories: ['Fiction'] } });
  http.setFetch(async url => { if (url.includes('isbn:9780000000000')) return respond({ totalItems: 0 }); if (url.includes('googleapis.com/books')) { await gate; answered++; const title = decodeURIComponent(url).match(/intitle:"?([^"&+]+)/)?.[1] || 'Book'; return respond({ items: [volume(title)] }); } return respond({ docs: [], results: [], products: [] }); });
  const settings = { covers: false, keys: { google: 'test-key' }, amazonDomain: 'com', disabled: ['openlibrary', 'apple', 'audible', 'goodreads', 'amazon', 'kobo', 'librofm', 'hardcover', 'comicvine', 'ranobedb'] };
  const books = Array.from({ length: 30 }, (_, i) => ({ id: 'b' + i, title: 'Book ' + i, author: '', format: 'EPUB', genres: [], description: '', publisher: '', releaseDate: '', isbn: '' }));
  const matcher = createMetadataMatcher({ coverPathFor: id => path.join(dir, id + '.jpg'), persist: () => {}, logPath: () => path.join(dir, 'match.log'), settings: () => settings, isOnline: () => true, findBook: id => books.find(book => book.id === id) });
  const wait = async () => { while (matcher.status().running || matcher.status().covers) await new Promise(resolve => setTimeout(resolve, 20)); };
  const started = matcher.run(books, { reason: 'test' }); assert.equal(started.added, 30); assert.equal(matcher.status().running, true);
  await new Promise(resolve => setTimeout(resolve, 150));   // (a few books are being looked up, held at the gate)
  matcher.stop(); const status = matcher.status(); assert.equal(status.cancelled, true, 'says so at once'); assert.equal(status.running, true, 'the books in hand are still finishing');
  release(); await wait();
  const after = matcher.status(); assert.equal(after.running, false); assert.equal(after.cancelled, true, 'still says it was cancelled when it is over');
  const matched = books.filter(book => book.metadata?.status === 'matched').length;
  assert.ok(matched >= 1 && matched < 30, 'the books in hand finished (' + matched + '), the rest were given up'); assert.equal(answered, matched, 'and no catalogue was asked about the rest');
  assert.ok(fs.readFileSync(path.join(dir, 'match.log'), 'utf8').includes('CANCELLED  ' + (30 - matched) + ' book(s) not looked up'), 'the log says how many');
  assert.ok(books.filter(book => !book.metadata).length === 30 - matched, 'the rest are not marked, so the next search looks them up');
  assert.equal(matcher.run(books.filter(book => !book.metadata), { reason: 'again' }).added, 30 - matched); assert.equal(matcher.status().cancelled, false, 'a new search starts clean'); await wait();
  assert.equal(books.filter(book => book.metadata?.status === 'matched').length, 30, 'and finishes the lot');
  assert.deepEqual(matcher.stop(), undefined); assert.equal(matcher.status().cancelled, false, 'stopping with nothing to stop changes nothing');
});

test('Library tab: the cache count and its button at the right of Add folder, under the folder rows\' trash can; Open Leaf Folder first among the logs', () => {
  assert.ok(html.includes('<div class="settings-folder-actions"><button class="btn secondary small" id="add-library-folder">+ Add Folder…</button><span class="settings-folder-actions-right"><span id="cache-trash-count" class="muted">0 cached items</span><button class="btn secondary small" id="empty-cache-trash"><span class="maintenance-icon" aria-hidden="true">🗑</span> Empty Deleted Library Cache</button></span></div>'), 'the row');
  assert.ok(css.includes('.settings-folder-actions{display:flex;align-items:center;gap:10px;flex-wrap:wrap}') && css.includes('.settings-folder-actions-right{display:flex;align-items:center;gap:10px;margin-left:auto;margin-right:13px}'), 'the count and the button at the right edge, under the trash can of the rows above (the rows\' buttons stop 13 px short of the edge)');
  assert.ok(html.includes('<div class="settings-maintenance"><button class="btn secondary small" id="open-leaf-folder"><span aria-hidden="true">📂</span> Open Leaf Folder</button><button class="btn secondary small" id="open-cover-scan-log">Open Cover Scan Log</button><button class="btn secondary small" id="open-reader-log">Open Reader Log</button></div>'), 'Open Leaf Folder where the cache button stood, spelt like the other buttons');
  assert.ok(!html.includes('Open leaf folder'), 'the old spelling is gone');
});
