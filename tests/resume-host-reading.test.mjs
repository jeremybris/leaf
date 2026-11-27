// Run with: node --test
// Starting where you stopped, for a book of a host library (a library on another computer that this one is connected to): when Leaf is closed (the reader's red x) while such a book is open, the next start
// opens it again once the connection to the host has been made again; a host that is off, refuses the connection, was disconnected or no longer has the book leaves the library on the screen.
// main.cjs needs Electron, so its functions are cut out of the source text and run with stand-ins (a fake host connection, a fake clock).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');
const main = read('../src/main/main.cjs'), readme = read('../docs/DETAILS.md');
function functionSource(name) {
  const start = main.search(new RegExp('^(?:async )?function ' + name + '\\(', 'm')); assert.ok(start >= 0, name + ' exists in main.cjs');
  let depth = 0, i = main.indexOf('{', main.indexOf(')', start));
  for (; i < main.length; i++) { if (main[i] === '{') depth++; else if (main[i] === '}' && --depth === 0) return main.slice(start, i + 1); }
  throw new Error('unbalanced ' + name);
}
const waitMs = Number(/const HOST_RESUME_MS = (\d+), HOST_RESUME_NUDGE_MS = \d+;/.exec(main)?.[1]), nudgeMs = Number(/const HOST_RESUME_MS = \d+, HOST_RESUME_NUDGE_MS = (\d+);/.exec(main)?.[1]);
assert.ok(waitMs >= 10000 && waitMs <= 60000, 'the host gets between 10 and 60 seconds to answer'); assert.ok(nudgeMs >= 1000 && nudgeMs <= 6000, 'a host that is off is asked again every few seconds, more often than the connection\'s own tries (the longest of the first four is 24 seconds)');

const HOST = 'http://203.0.113.4:47281', OTHER_HOST = 'http://198.51.100.7:47281';
const hostBook = (hostId, extra = {}) => ({ id: 'h' + hostId, hostId, remote: true, title: 'Book ' + hostId, format: 'PDF', progress: { value: 0.4, page: 21 }, ...extra });
const ID_A = 'a'.repeat(20), ID_B = 'b'.repeat(20);

function world({ last = null, saved = true, url = HOST, status = 'connecting', books = [], window = true, catalog = [] } = {}) {
  const clock = { now: 0, timers: [], next: 1 };
  const setTimer = (fn, ms) => { const timer = { id: clock.next++, fn, at: clock.now + ms, live: true, unref() {} }; clock.timers.push(timer); return timer; };
  const clearTimer = timer => { if (timer) timer.live = false; };
  const advance = ms => { const until = clock.now + ms; for (;;) { const due = clock.timers.filter(t => t.live && t.at <= until).sort((a, b) => a.at - b.at)[0]; if (!due) break; clock.now = due.at; due.live = false; due.fn(); } clock.now = until; };
  const log = { persisted: 0, sent: [], nudges: 0 };
  const host = { saved, url, status, books, nudge() { log.nudges++; }, publicState() { return { saved: this.saved, url: this.url, status: this.status }; }, list() { return this.status === 'connected' ? this.books : []; }, hasBook(id) { return this.status === 'connected' && this.books.some(book => book.id === id); } };
  const win = {}, appWindows = new Set([win]);
  const code = 'let lastReading = init, hostResume = null;\nconst foreignCopyById = () => null;\nconst keepAwake = { set() {}, release() {}, reading() {} };\n' + /const HOST_RESUME_MS = \d+, HOST_RESUME_NUDGE_MS = \d+;/.exec(main)[0] + '\n'
    + ['setLastReading', 'readingChanged', 'resumeRequest', 'startupRequests', 'cancelHostResume', 'pollHostResume', 'checkHostResume', 'beginHostResume', 'catalogBook', 'bookById'].map(functionSource).join('\n')
    + '\nreturn { setLastReading, readingChanged, resumeRequest, startupRequests, beginHostResume, checkHostResume, cancelHostResume, bookById, last: () => lastReading, waiting: () => hostResume !== null };';
  const api = new Function('BrowserWindow', 'appWindows', 'persist', 'fileMayExist', 'catalog', 'looseBooks', 'pageEditBooks', 'localRequest', 'buildOpenRequest', 'hostConn', 'libraryWindow', 'sendOpenRequest', 'setTimeout', 'clearTimeout', 'init', 'console', code)(
    { fromWebContents: contents => (contents === win ? win : null) }, appWindows, () => { log.persisted++; }, () => true, catalog, new Map(), { get: () => undefined }, () => true, async asked => (asked.error ? { error: asked.error } : { book: { id: 'asked', path: asked.file } }),
    host, () => (window ? win : null), (target, request) => log.sent.push({ target, request }), setTimer, clearTimer, last, { warn() {} });
  // what hostConn's onChange does: look again whenever the connection changes
  const change = (next, extra = {}) => { Object.assign(host, { status: next }, extra); api.checkHostResume(); };
  return { ...api, host, log, win, advance, clock, change, app: { sender: win } };
}

// ---------------------------------------------------------------------------------------------------- what is remembered
test('a book of the host library that is open is remembered with the host it came from, once per change, and forgotten when the reader closes', () => {
  const book = hostBook(ID_A), w = world({ status: 'connected', books: [book] });
  w.readingChanged(w.app, 'h' + ID_A); assert.deepEqual(w.last(), { id: 'h' + ID_A, host: HOST }); assert.equal(w.log.persisted, 1, 'written to library.json');
  w.readingChanged(w.app, 'h' + ID_A); assert.equal(w.log.persisted, 1, 'the same book again changes nothing');
  w.readingChanged(w.app, null); assert.equal(w.last(), null, 'the × that closes the book leaves nothing to reopen'); assert.equal(w.log.persisted, 2);
});
test('a host book that is not there (the host is off, or never had it) is not remembered; a book of this computer is remembered as before, with no host', () => {
  const w = world({ last: { id: 'h' + ID_A, host: HOST }, status: 'offline', books: [hostBook(ID_A)] });
  w.readingChanged(w.app, 'h' + ID_A); assert.equal(w.last(), null, 'the connection is down: nothing to reopen');
  const unknown = world({ status: 'connected', books: [hostBook(ID_A)] }); unknown.readingChanged(unknown.app, 'h' + ID_B); assert.equal(unknown.last(), null, 'a host book the host does not list');
  const local = world({ status: 'connected', books: [hostBook(ID_A)], catalog: [{ id: 'abc123', path: 'C:\\Books\\x.pdf' }] }); local.readingChanged(local.app, 'abc123'); assert.deepEqual(local.last(), { id: 'abc123' }, 'no host key on a book of this computer');
  local.readingChanged(local.app, 'h' + ID_A); assert.deepEqual(local.last(), { id: 'h' + ID_A, host: HOST }); local.readingChanged(local.app, 'abc123'); assert.deepEqual(local.last(), { id: 'abc123' }, 'and the host is forgotten again');
});
test('the host is remembered as the connection says it (another host, another address: another entry), and only the library window can say it', () => {
  const w = world({ status: 'connected', books: [hostBook(ID_A)] });
  w.readingChanged({ sender: {} }, 'h' + ID_A); assert.equal(w.last(), null, 'a window that is not the library window'); w.readingChanged(w.app, 'h' + ID_A); w.host.url = OTHER_HOST; w.readingChanged(w.app, 'h' + ID_A); assert.deepEqual(w.last(), { id: 'h' + ID_A, host: OTHER_HOST });
});

// ---------------------------------------------------------------------------------------------------- the next start
test('a start with a host book to reopen builds no request at once (the connection is not there yet) and waits for the host', () => {
  const w = world({ last: { id: 'h' + ID_A, host: HOST }, status: 'connecting' });
  assert.equal(w.resumeRequest(), null, 'nothing of this computer to reopen');
  w.beginHostResume(); assert.equal(w.waiting(), true); assert.deepEqual(w.log.sent, []);
  assert.deepEqual(w.last(), { id: 'h' + ID_A, host: HOST }, 'still what was open');
});
test('when the connection is made and the host has the book, it opens (once), as the host lists it, on its page, and the wait is over', async () => {
  const book = hostBook(ID_A, { progress: { value: 0.61, page: 48 } }), w = world({ last: { id: 'h' + ID_A, host: HOST }, status: 'connecting', books: [hostBook(ID_B), book] });
  assert.deepEqual(await w.startupRequests(null), [], 'no request for this computer'); w.beginHostResume(); w.advance(2500); assert.deepEqual(w.log.sent, []);
  w.change('connected'); assert.equal(w.log.sent.length, 1); assert.equal(w.log.sent[0].target, w.win); assert.deepEqual(w.log.sent[0].request, { book, resumed: true }); assert.equal(w.log.sent[0].request.book.progress.page, 48);
  assert.equal(w.waiting(), false); w.change('connected'); w.change('offline'); w.change('connected'); assert.equal(w.log.sent.length, 1, 'only once');
});
test('a connection that is up already when Leaf looks (a second start, a quick host) opens the book at once', () => {
  const w = world({ last: { id: 'h' + ID_A, host: HOST }, status: 'connected', books: [hostBook(ID_A)] }); w.beginHostResume(); assert.equal(w.log.sent.length, 1); assert.equal(w.waiting(), false);
});
test('a host that is slow or off: the library stays on the screen; the wait ends after the time given and a late connection opens nothing', () => {
  const w = world({ last: { id: 'h' + ID_A, host: HOST }, status: 'connecting', books: [hostBook(ID_A)] }); w.beginHostResume();
  w.change('offline'); w.advance(waitMs - 1000); assert.equal(w.waiting(), true, 'trying again meanwhile'); w.change('connecting'); w.advance(500); w.change('offline'); assert.deepEqual(w.log.sent, []);
  w.advance(1500); assert.equal(w.waiting(), false, 'time is up'); w.change('connected'); assert.deepEqual(w.log.sent, [], 'a connection that comes too late opens nothing: the person is in the library by now');
  assert.deepEqual(w.last(), { id: 'h' + ID_A, host: HOST }, 'the book is still the last one read: the next start tries again');
});
test('a host that answers late but in time still opens the book', () => {
  const w = world({ last: { id: 'h' + ID_A, host: HOST }, status: 'offline', books: [hostBook(ID_A)] }); w.beginHostResume(); w.advance(waitMs - 100); w.change('connected'); assert.equal(w.log.sent.length, 1);
});
test('a host that refuses (the PIN changed, "Local network only" is on) ends the wait at once', () => {
  for (const status of ['rejected', 'blocked']) {
    const w = world({ last: { id: 'h' + ID_A, host: HOST }, status: 'connecting', books: [hostBook(ID_A)] }); w.beginHostResume(); w.change(status); assert.equal(w.waiting(), false, status); w.change('connected'); assert.deepEqual(w.log.sent, [], status);
    assert.deepEqual(w.last(), { id: 'h' + ID_A, host: HOST }, 'kept: the person may fix the PIN');
  }
});
test('a host that no longer has the book leaves the library on the screen, and the book is forgotten', () => {
  const w = world({ last: { id: 'h' + ID_A, host: HOST }, status: 'connecting', books: [hostBook(ID_B)] }); w.beginHostResume(); w.change('connected');
  assert.deepEqual(w.log.sent, []); assert.equal(w.waiting(), false); assert.equal(w.last(), null);
});
test('no connection to that host any more (disconnected, or connected to another library) forgets the book at once and waits for nothing', () => {
  const none = world({ last: { id: 'h' + ID_A, host: HOST }, saved: false, status: 'none', books: [hostBook(ID_A)] }); none.beginHostResume(); assert.equal(none.waiting(), false); assert.equal(none.last(), null); assert.deepEqual(none.log.sent, []);
  const other = world({ last: { id: 'h' + ID_A, host: HOST }, url: OTHER_HOST, status: 'connected', books: [hostBook(ID_A)] }); other.beginHostResume(); assert.equal(other.waiting(), false); assert.equal(other.last(), null); assert.deepEqual(other.log.sent, [], 'a host whose address is another is another library');
  const noHost = world({ last: { id: 'h' + ID_A }, status: 'connected', books: [hostBook(ID_A)] }); noHost.beginHostResume(); assert.equal(noHost.last(), null, 'an entry that does not say which host it was'); assert.deepEqual(noHost.log.sent, []);
  const midway = world({ last: { id: 'h' + ID_A, host: HOST }, status: 'connecting', books: [hostBook(ID_A)] }); midway.beginHostResume(); midway.host.saved = false; midway.change('none'); assert.equal(midway.waiting(), false); assert.equal(midway.last(), null, 'disconnected while waiting');
});
test('the connection is replaced while the host is awaited: the other library\'s book of the same id is not opened, and the book is forgotten', () => {
  const w = world({ last: { id: 'h' + ID_A, host: HOST }, status: 'connecting', books: [hostBook(ID_A)] }); w.beginHostResume(); assert.equal(w.waiting(), true);
  w.change('connected', { url: OTHER_HOST }); assert.deepEqual(w.log.sent, [], 'it is another library, whatever it lists'); assert.equal(w.waiting(), false); assert.equal(w.last(), null);
  const unsaved = world({ last: { id: 'h' + ID_A, host: HOST }, saved: false, url: HOST, status: 'none', books: [hostBook(ID_A)] }); unsaved.beginHostResume(); assert.equal(unsaved.waiting(), false, 'a connection that is not kept is not awaited, even if it still has an address'); assert.equal(unsaved.last(), null);
});
test('a host that is off is asked again every few seconds while it is awaited, and not any more once the wait is over or the book was chosen', () => {
  const w = world({ last: { id: 'h' + ID_A, host: HOST }, status: 'offline', books: [hostBook(ID_A)] }); w.beginHostResume(); assert.equal(w.log.nudges, 0, 'the connection makes its own first try');
  w.advance(nudgeMs - 1); assert.equal(w.log.nudges, 0); w.advance(1); assert.equal(w.log.nudges, 1); w.advance(nudgeMs); assert.equal(w.log.nudges, 2);
  w.advance(waitMs - 2 * nudgeMs + 1); assert.equal(w.waiting(), false); const asked = w.log.nudges; assert.ok(asked >= Math.floor(waitMs / nudgeMs) - 1 && asked <= Math.ceil(waitMs / nudgeMs), 'about one every ' + nudgeMs / 1000 + ' s for the length of the wait: ' + asked);
  w.advance(60000); assert.equal(w.log.nudges, asked, 'the wait is over: nobody asks the host any more');
  const chosen = world({ last: { id: 'h' + ID_A, host: HOST }, status: 'offline', books: [hostBook(ID_A)] }); chosen.beginHostResume(); chosen.advance(nudgeMs); assert.equal(chosen.log.nudges, 1); chosen.setLastReading(null); chosen.advance(60000); assert.equal(chosen.log.nudges, 1, 'another book (or a closed reader) ends the asking at once');
  const up = world({ last: { id: 'h' + ID_A, host: HOST }, status: 'connecting', books: [hostBook(ID_A)] }); up.beginHostResume(); up.advance(nudgeMs); const before = up.log.nudges; up.change('connected'); up.advance(60000); assert.equal(up.log.nudges, before, 'the book opened: no more asking');
  const refused = world({ last: { id: 'h' + ID_A, host: HOST }, status: 'connecting', books: [hostBook(ID_A)] }); refused.beginHostResume(); refused.change('rejected'); refused.advance(60000); assert.equal(refused.log.nudges, 0, 'a host that refuses is not asked again');
  const broken = world({ last: { id: 'h' + ID_A, host: HOST }, status: 'offline', books: [hostBook(ID_A)] }); broken.host.nudge = () => { throw new Error('boom'); }; broken.beginHostResume(); assert.doesNotThrow(() => broken.advance(waitMs + 1000));
});
test('a wait that was ended leaves no timer behind that ends the next wait early', () => {
  const w = world({ last: { id: 'h' + ID_A, host: HOST }, status: 'connecting', books: [hostBook(ID_A)] }); w.beginHostResume(); w.advance(10000); w.cancelHostResume(); assert.equal(w.waiting(), false);
  w.beginHostResume(); assert.equal(w.waiting(), true); w.advance(waitMs - 10000 + 1000); assert.equal(w.waiting(), true, 'the first wait\'s time (' + waitMs / 1000 + ' s from the start) is over, the second one\'s is not');
  w.advance(10000); assert.equal(w.waiting(), false);
  const asking = world({ last: { id: 'h' + ID_A, host: HOST }, status: 'offline', books: [hostBook(ID_A)] }); asking.beginHostResume(); asking.advance(10000); const first = asking.log.nudges; asking.cancelHostResume(); asking.beginHostResume(); asking.advance(21000);
  assert.equal(asking.log.nudges - first, Math.floor(21000 / nudgeMs), 'the second wait asks the host as often as one wait does: the first one\'s asking is not still going');
});
test('a book that is opened while the host is awaited, or a reader that is closed, takes the wait away: nothing opens over what the person chose', () => {
  const books = [hostBook(ID_A)];
  const byHand = world({ last: { id: 'h' + ID_A, host: HOST }, status: 'connecting', books, catalog: [{ id: 'mine1', path: 'C:\\Books\\m.pdf' }] }); byHand.beginHostResume(); byHand.readingChanged(byHand.app, 'mine1'); assert.equal(byHand.waiting(), false); byHand.change('connected'); assert.deepEqual(byHand.log.sent, []); assert.deepEqual(byHand.last(), { id: 'mine1' });
  const closed = world({ last: { id: 'h' + ID_A, host: HOST }, status: 'connecting', books }); closed.beginHostResume(); closed.readingChanged(closed.app, null); closed.change('connected'); assert.deepEqual(closed.log.sent, []);
  const reloaded = world({ last: { id: 'h' + ID_A, host: HOST }, status: 'connecting', books }); reloaded.beginHostResume(); reloaded.setLastReading(null); reloaded.change('connected'); assert.deepEqual(reloaded.log.sent, [], 'the page reloaded: no reader, no reopening');
  const sameBook = world({ last: { id: 'h' + ID_A, host: HOST }, status: 'connecting', books }); sameBook.beginHostResume(); sameBook.change('connected'); assert.equal(sameBook.log.sent.length, 1);
  const again = world({ last: { id: 'h' + ID_A, host: HOST }, status: 'connecting', books }); again.beginHostResume(); again.beginHostResume(); again.change('connected'); assert.equal(again.log.sent.length, 1, 'beginning twice is still one wait');
});
test('a start that opens a book of this computer (the one Windows asked for, or the one that was being read) does not wait for the host; one that only has a message to show still does', () => {
  const books = [hostBook(ID_A)];
  const asked = world({ last: { id: 'h' + ID_A, host: HOST }, status: 'connected', books }); asked.beginHostResume([{ book: { id: 'asked', path: 'D:\\x.pdf' } }]); assert.equal(asked.waiting(), false); assert.deepEqual(asked.log.sent, []); assert.deepEqual(asked.last(), { id: 'h' + ID_A, host: HOST }, 'kept until the asked book is open (the reader then replaces it)');
  const message = world({ last: { id: 'h' + ID_A, host: HOST }, status: 'connected', books }); message.beginHostResume([{ error: 'Leaf cannot read “.txt” files.' }]); assert.equal(message.log.sent.length, 1, 'the message is shown, and the old book still opens');
  const local = world({ last: { id: 'h' + ID_A, host: HOST }, status: 'connected', books }); local.beginHostResume([{ book: { id: 'x' }, resumed: true }, undefined, null]); assert.equal(local.waiting(), false); assert.doesNotThrow(() => local.beginHostResume([undefined, null]));
});
test('nothing breaks without a library window, with no book to reopen, or for a book of this computer', () => {
  const noWindow = world({ last: { id: 'h' + ID_A, host: HOST }, status: 'connecting', books: [hostBook(ID_A)], window: false }); noWindow.beginHostResume(); assert.doesNotThrow(() => noWindow.change('connected')); assert.deepEqual(noWindow.log.sent, []); assert.equal(noWindow.waiting(), false);
  const nothing = world({ last: null, status: 'connected' }); nothing.beginHostResume(); assert.equal(nothing.waiting(), false); assert.deepEqual(nothing.log.sent, []);
  const local = world({ last: { id: 'abc123' }, status: 'connected', books: [hostBook(ID_A)] }); local.beginHostResume(); assert.equal(local.waiting(), false, 'a book of this computer is not the host\'s business'); assert.deepEqual(local.last(), { id: 'abc123' });
  assert.doesNotThrow(() => nothing.checkHostResume());
});

// ---------------------------------------------------------------------------------------------------- wiring in the app
test('wired: the host book is saved and loaded with its host, the connection\'s changes are looked at, the start waits after the window is made, and disconnecting forgets the book', () => {
  assert.match(main, /lastReading = saved\.lastReading && typeof saved\.lastReading\.id === 'string' \? \(typeof saved\.lastReading\.host === 'string' && saved\.lastReading\.host \? \{ id: saved\.lastReading\.id, host: saved\.lastReading\.host \} : \{ id: saved\.lastReading\.id \}\) : null;/);
  const load = /lastReading = (saved\.lastReading && typeof saved\.lastReading\.id === 'string' \? \(.*?\) : null);/.exec(main)[1], run = saved => new Function('saved', 'return ' + load)(saved);
  assert.deepEqual(run({ lastReading: { id: 'h' + ID_A, host: HOST } }), { id: 'h' + ID_A, host: HOST }); assert.deepEqual(run({ lastReading: { id: 'abc' } }), { id: 'abc' });
  assert.deepEqual(run({ lastReading: { id: 'abc', host: 42 } }), { id: 'abc' }, 'a host that is not a text is dropped'); assert.deepEqual(run({ lastReading: { id: 'abc', host: '' } }), { id: 'abc' }); assert.equal(run({ lastReading: { id: 7, host: HOST } }), null); assert.equal(run({}), null);
  assert.match(main, /onChange: \(\) => \{ try \{ const hostStatus = hostConn\.publicState\(\)\.status; if \(hostStatus === 'connected'\) hostCovers\.kick\(\); else if \(hostStatus === 'none'\) hostCovers\.forget\(\); \} catch \{\} try \{ checkHostResume\(\); \} catch \{\} clearTimeout\(hostNotifyTimer\);/, 'every change of the connection is looked at, before the window is told');
  assert.match(main, /\n  const firstWindow = createWindow\(\{ hidden: backgroundStart \}\);[^\n]*installApplicationMenu\(\);[^\n]*app\.on\('activate', \(\) => \{ if \(!BrowserWindow\.getAllWindows\(\)\.length\) createWindow\(\); \}\); beginHostResume\(openRequests\.pending\); appStartedDone\(\);/, 'the host is awaited when the window has been made and the connection started, with the requests the start built (still waiting for the page: a book of this computer among them means no wait)');
  assert.ok(main.indexOf('hostConn.start();') < main.indexOf('beginHostResume(openRequests.pending);') && main.indexOf('openRequests.pending.push(...await startupRequests(asked));') < main.indexOf('beginHostResume(openRequests.pending);'), 'after the requests are built and the connection is started');
  assert.match(main, /for \(const request of requests\) sendOpenRequest\(win, request\);\n  if \(!existing\) beginHostResume\(requests\);/, 'a second start that makes the window begins the same way');
  assert.match(main, /ipcMain\.handle\('leaf:disconnect-host', async \(\) => \{ hostConn\.disconnect\(\); if \(lastReading\?\.host\) setLastReading\(null\); return sharingStatus\(\); \}\);/);
  assert.match(main, /let lastReading = null, hostResume = null;/);
  const timerLine = /hostResume = \{ id: lastReading\.id, host: lastReading\.host, timer: setTimeout\(cancelHostResume, HOST_RESUME_MS\), poll: setTimeout\(pollHostResume, HOST_RESUME_NUDGE_MS\) \}; hostResume\.timer\.unref\?\.\(\); hostResume\.poll\.unref\?\.\(\);/; assert.match(main, timerLine, 'the wait has an end, and does not keep the program alive');
});
test('the README says it: a host library book is reopened once the connection is made, and what happens when the host is off', () => {
  assert.match(readme, /A book of a library on another computer \(see "One window for a library on another computer"\) that was open when Leaf was closed is reopened too, as soon as Leaf has connected to that computer again/);
  assert.match(readme, /Leaf stays on the library when that computer does not answer within 30 seconds, refuses the connection, has been disconnected or no longer has the book/); assert.ok(readme.includes('does not answer within ' + waitMs / 1000 + ' seconds'), 'the README names the time the code waits');
});
