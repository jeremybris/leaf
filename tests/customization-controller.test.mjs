// Run with: node --test
// The controller of Settings > Customization (1.9.14) run for real over a small stand-in for the page: the preview is written into the one #leaf-theme style, once per frame; Cancel puts the saved colours back and later events
// of the colour window do nothing; Save is refused for unreadable colours, sends one request, applies the colours it sent, and a second click while it is on its way does nothing; a failed Save keeps the draft; the colours that
// were saved by another way of working them out are sent again, quietly. (customization-tab.test.mjs pins the wording of the wiring in src.js.)
import test from 'node:test';
import assert from 'node:assert/strict';
import { wireCustomizationTab } from '../src/renderer/customization-tab.js';
import * as realTheme from '../src/renderer/theme.js';

class El {
  constructor(tag, doc) {
    this.tag = tag; this.doc = doc; this.children = []; this.attrs = {}; this.listeners = {}; this.style = { props: {}, setProperty(key, value) { this.props[key] = value; } };
    this.classes = new Set(); this.textContent = ''; this.value = ''; this.hidden = false; this.disabled = false; this.inert = false; this.id = ''; this.dataset = {};
    this.classList = { add: name => this.classes.add(name), remove: name => this.classes.delete(name), contains: name => this.classes.has(name), toggle: (name, on) => { const want = on === undefined ? !this.classes.has(name) : !!on; if (want) this.classes.add(name); else this.classes.delete(name); return want; } };
  }
  set className(value) { this.classes = new Set(String(value).split(/\s+/).filter(Boolean)); }
  get className() { return [...this.classes].join(' '); }
  append(...kids) { this.children.push(...kids); }
  addEventListener(type, handler) { (this.listeners[type] ||= []).push(handler); }
  dispatch(type, event = {}) { for (const handler of this.listeners[type] || []) handler({ type, key: '', preventDefault() {}, ...event }); }
  setAttribute(key, value) { this.attrs[key] = value; }
  focus() { this.doc.focused = this; }
  select() {}
  scrollIntoView() { this.scrolled = true; }
  remove() { this.removed = true; }
}
const queue = [];
globalThis.requestAnimationFrame = fn => { queue.push(fn); return queue.length; };
globalThis.cancelAnimationFrame = id => { queue[id - 1] = null; };
const frame = () => { const list = queue.splice(0); for (const fn of list) if (fn) fn(); };

function page({ saved = {}, savedCss = 'SAVED-CSS', engine = realTheme.VERSION } = {}) {
  const doc = { focused: null, requests: [] }, byId = new Map();
  for (const id of ['settings-panel-customization', 'settings-tab-customization', 'default-colors', 'library-settings-backdrop', 'cz-groups', 'cz-message', 'cz-preview', 'leaf-theme', 'leaf-theme-data']) byId.set(id, new El('x', doc));
  byId.get('leaf-theme').textContent = savedCss; byId.get('default-colors').hidden = true;
  doc.getElementById = id => byId.get(id) || null; doc.createElement = tag => new El(tag, doc); doc.head = new El('head', doc);
  const requests = [], toasts = [], setSaved = [];
  const theme = { ...realTheme, savedEngine: () => engine, setSaved: colors => { setSaved.push(colors); } };
  let release = null, mode = 'ok';
  const request = (url, options) => { requests.push({ url, options, body: options?.body ? JSON.parse(options.body) : null }); if (mode === 'fail') return Promise.reject(new Error('The server said no.')); if (mode === 'hold') return new Promise(resolve => { release = resolve; }); return Promise.resolve({}); };
  const revealed = []; const tab = wireCustomizationTab({ request, toast: message => toasts.push(message), isLocal: true, reveal: () => revealed.push(1), theme, document: doc, initial: saved });
  const row = id => tab._rows.get(id), style = byId.get('leaf-theme');
  return { tab, doc, byId, requests, toasts, setSaved, revealed, row, style, theme, hold: () => { mode = 'hold'; }, fail: () => { mode = 'fail'; }, release: () => release({}) };
}
const choose = (p, id, hex) => { const { picker } = p.row(id); picker.value = hex; picker.dispatch('input'); };

test('before the dialog is opened nothing a colour window says is taken; open() puts the saved colours on the page', () => {
  const p = page(); choose(p, 'bg', '#1b2a4a'); frame(); assert.equal(p.style.textContent, 'SAVED-CSS', 'an event before Settings is open is ignored');
  p.tab.open(); assert.equal(p.style.textContent, 'SAVED-CSS'); assert.equal(p.tab.dirty(), false);
});

test('the preview: one write per frame into the one style, the sample and the rows follow, the Settings dialog keeps the saved colours', () => {
  const p = page(); p.tab.open();
  choose(p, 'bg', '#f4f1ea'); choose(p, 'bg', '#1b2a4a'); choose(p, 'accent', '#ff4081');
  assert.equal(p.style.textContent, 'SAVED-CSS', 'nothing is written until the frame');
  frame();
  assert.match(p.style.textContent, /^html:root\{--bg:#1b2a4a;/); assert.ok(p.style.textContent.includes('--mint:#ff4081;'), 'every role, with the picked ones');
  assert.ok(p.style.textContent.includes('#library-settings-backdrop,#settings-help-tip{'), 'the dialog and the tip of its question mark are given the saved colours');
  assert.equal(p.byId.get('cz-preview').style.props['--pv-bg'], '#1b2a4a'); assert.equal(p.byId.get('cz-preview').style.props['--pv-accent'], '#ff4081');
  assert.equal(p.row('bg').row.classList.contains('is-changed'), true); assert.equal(p.row('bg').reset.disabled, false); assert.equal(p.row('muted').reset.disabled, true);
  assert.equal(p.row('bg').hex.value, '#1b2a4a'); assert.notEqual(p.row('side').picker.value, '#080b0f', 'the roles that follow the main background show the colour they have now');
  assert.equal(p.tab.dirty(), true); assert.deepEqual(p.tab.colors(), { bg: '#1b2a4a', accent: '#ff4081' });
});

test('Cancel puts the saved colours back, drops the draft and the queued frame, and a late event of the colour window does nothing', () => {
  const p = page({ saved: { bg: '#f4f1ea' } }); p.tab.open();
  choose(p, 'accent', '#ff4081'); frame(); assert.ok(p.style.textContent.includes('#ff4081'));
  choose(p, 'bg', '#1b2a4a'); p.tab.cancel(); frame();
  assert.equal(p.style.textContent, 'SAVED-CSS', 'back to what was saved, and the frame that was queued did nothing'); assert.equal(p.tab.dirty(), false); assert.deepEqual(p.tab.colors(), { bg: '#f4f1ea' });
  choose(p, 'text', '#00ff00'); frame(); assert.equal(p.style.textContent, 'SAVED-CSS', 'the colour window answered after Cancel'); assert.deepEqual(p.tab.colors(), { bg: '#f4f1ea' });
  p.tab.open(); assert.equal(p.tab.dirty(), false, 'the next opening starts from the saved colours');
});

test('the Default Colors button and Reset: every colour back (still needing Save), the one colour back', () => {
  const p = page({ saved: { bg: '#f4f1ea', accent: '#ff4081' } }); p.tab.open();
  const defaults = p.byId.get('default-colors'); defaults.dispatch('click'); frame();
  assert.deepEqual(p.tab.colors(), {}); assert.equal(p.tab.dirty(), true, 'the saved colours are still the saved ones: Save keeps this'); assert.match(p.byId.get('cz-message').textContent, /Every color is back/); assert.match(p.style.textContent, /^html:root\{--bg:#10151b;/, 'the page shows the defaults at once');
  defaults.dispatch('click'); frame(); assert.match(p.byId.get('cz-message').textContent, /already the default/);
  p.tab.cancel(); p.tab.open(); choose(p, 'accent', '#00ff00'); frame(); p.row('accent').reset.dispatch('click'); frame();
  assert.deepEqual(p.tab.colors(), { bg: '#f4f1ea' }, 'Reset takes back the one colour, and with it the pick of this opening: the saved accent is gone too (it is a draft until Save)');
});

test('the tab is shown or left: the Default Colors button belongs to it, and the dark veil of the dialog is lifted', () => {
  const p = page(); p.tab.show(true); assert.equal(p.byId.get('default-colors').hidden, false); assert.equal(p.byId.get('library-settings-backdrop').classList.contains('customizing'), true);
  p.tab.show(false); assert.equal(p.byId.get('default-colors').hidden, true); assert.equal(p.byId.get('library-settings-backdrop').classList.contains('customizing'), false);
});

test('Save: nothing to save is no request; unreadable colours are refused (the tab is shown, the row focused, nothing sent)', async () => {
  const p = page(); p.tab.open();
  assert.deepEqual(await p.tab.save(), { ok: true, changed: false }); assert.equal(p.requests.length, 0);
  choose(p, 'text', '#10151b'); frame(); assert.equal(p.byId.get('cz-message').classList.contains('bad'), true); assert.match(p.byId.get('cz-message').textContent, /hard to read/); assert.equal(p.row('text').row.classList.contains('has-problem'), true);
  assert.deepEqual(await p.tab.save(), { ok: false, blocked: true }); assert.equal(p.requests.length, 0); assert.equal(p.revealed.length, 1, 'the Customization tab is shown'); assert.equal(p.doc.focused, p.row('text').hex, 'on the colour that is wrong');
  choose(p, 'danger', '#cc0000'); choose(p, 'text', '#f1f3f1'); frame(); assert.deepEqual(await p.tab.save(), { ok: false, blocked: true }, 'a chosen alert colour that cannot be read is refused too');
});

test('Save: one request with the colours and what the page needs, the colours are applied and become the saved ones, a second click while it is on its way does nothing', async () => {
  const p = page(); p.tab.open(); choose(p, 'bg', '#f4f1ea'); choose(p, 'reader', '#f1ecdf'); frame(); p.hold();
  const first = p.tab.save(), second = await p.tab.save();
  assert.deepEqual(second, { ok: false, busy: true }); assert.equal(p.requests.length, 1); assert.equal(p.byId.get('settings-panel-customization').inert, true, 'the panel is inert while it is on its way'); assert.equal(p.byId.get('default-colors').disabled, true);
  const sent = p.requests[0]; assert.equal(sent.url, '/api/settings/theme'); assert.equal(sent.options.method, 'PUT');
  assert.deepEqual(sent.body.colors, { bg: '#f4f1ea', reader: '#f1ecdf' }); assert.equal(sent.body.engine, realTheme.VERSION); assert.ok(sent.body.root.startsWith('--bg:#f4f1ea;') && sent.body.root.length > 500, 'the custom properties the server will put in the page'); assert.equal(typeof sent.body.side, 'string');
  p.release(); assert.deepEqual(await first, { ok: true, changed: true });
  assert.equal(p.byId.get('settings-panel-customization').inert, false); assert.equal(p.byId.get('default-colors').disabled, false);
  assert.equal(p.style.textContent, realTheme.cssFor({ bg: '#f4f1ea', reader: '#f1ecdf' }), 'what was sent is on the page'); assert.deepEqual(p.setSaved, [{ bg: '#f4f1ea', reader: '#f1ecdf' }], 'and is what the reader uses for the page of a text book');
  assert.equal(p.tab.dirty(), false); p.tab.cancel(); assert.equal(p.style.textContent, realTheme.cssFor({ bg: '#f4f1ea', reader: '#f1ecdf' }), 'Cancel after a Save puts back the colours that were just saved');
  assert.deepEqual(await p.tab.save(), { ok: true, changed: false }, 'saved again with nothing changed: no second request'); assert.equal(p.requests.length, 1);
});

test('Save that fails: the answer says so, the draft stays on the page, nothing is taken for saved', async () => {
  const p = page(); p.tab.open(); choose(p, 'bg', '#1b2a4a'); frame(); p.fail();
  const done = await p.tab.save(); assert.deepEqual(done, { ok: false, error: 'The server said no.' }); assert.equal(p.tab.dirty(), true); assert.match(p.style.textContent, /^html:root\{--bg:#1b2a4a;/); assert.equal(p.setSaved.length, 0);
  assert.equal(p.byId.get('settings-panel-customization').inert, false, 'the panel is usable again');
});

test('colours saved by another way of working them out are sent again at the start, quietly; the ones made the same way are not', async () => {
  const old = page({ saved: { bg: '#f4f1ea' }, engine: 0 });
  assert.equal(old.requests.length, 1, 'one request at the start'); assert.deepEqual(old.requests[0].body.colors, { bg: '#f4f1ea' }); assert.equal(old.requests[0].body.engine, realTheme.VERSION);
  assert.equal(old.style.textContent, realTheme.cssFor({ bg: '#f4f1ea' }), 'and the page shows them as they are worked out now');
  await new Promise(resolve => setTimeout(resolve, 5)); assert.deepEqual(old.setSaved, [{ bg: '#f4f1ea' }]);
  const current = page({ saved: { bg: '#f4f1ea' } }); assert.equal(current.requests.length, 0); assert.equal(page({}).requests.length, 0, 'no colours: nothing to send');
});
