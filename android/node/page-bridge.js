// Leaf on Android, the page's side of the bridge (see electron-shim.cjs). It runs before the preload and before the page's own scripts, and
// gives the preload the `electron` it asks for: contextBridge and an ipcRenderer that goes over the local web server. It also does what only
// the page can do when the program asks: draw the picker for a folder or for files, ask a question, tell the app about fullscreen.
(function () {
  'use strict';
  if (window.__leafAndroid) return;
  // An older web view (before Chrome 124) cannot read a stream with "for await": the PDF reader does that to get the text of a page.
  if (typeof ReadableStream !== 'undefined' && !ReadableStream.prototype[Symbol.asyncIterator]) {
    ReadableStream.prototype.values = function ({ preventCancel = false } = {}) {
      const reader = this.getReader();
      return { next: () => reader.read().then(result => { if (result.done) reader.releaseLock(); return result; }), return(value) { const end = preventCancel ? Promise.resolve() : reader.cancel(value); return end.then(() => { try { reader.releaseLock(); } catch {} return { done: true, value }; }); }, [Symbol.asyncIterator]() { return this; } };
    };
    ReadableStream.prototype[Symbol.asyncIterator] = ReadableStream.prototype.values;
  }
  const native = window.LeafNative || null;   // the app's own hooks (fullscreen, opening a link, closing); absent in a plain browser
  // Bytes cross the bridge as { __leafBytes: base64 } (see pack / unpack in electron-shim.cjs).
  const toBase64 = bytes => { let text = ''; for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode.apply(null, bytes.subarray(at, at + 0x8000)); return btoa(text); };
  const fromBase64 = text => { const raw = atob(text), bytes = new Uint8Array(raw.length); for (let at = 0; at < raw.length; at++) bytes[at] = raw.charCodeAt(at); return bytes; };
  function pack(value, depth = 0) {
    if (value === undefined || value === null || depth > 12) return value === undefined ? null : value;
    if (value instanceof ArrayBuffer) return { __leafBytes: toBase64(new Uint8Array(value)), whole: true };
    if (ArrayBuffer.isView(value)) return { __leafBytes: toBase64(new Uint8Array(value.buffer, value.byteOffset, value.byteLength)) };
    if (Array.isArray(value)) return value.map(item => pack(item, depth + 1));
    if (typeof value === 'object') { if (value instanceof Date) return value.toISOString(); const out = {}; for (const key of Object.keys(value)) { const item = value[key]; if (typeof item !== 'function' && item !== undefined) out[key] = pack(item, depth + 1); } return out; }
    return typeof value === 'function' || typeof value === 'symbol' ? null : value;
  }
  function unpack(value, depth = 0) {
    if (!value || typeof value !== 'object' || depth > 12) return value;
    if (typeof value.__leafBytes === 'string') { const bytes = fromBase64(value.__leafBytes); return value.whole ? bytes.buffer : bytes; }
    if (Array.isArray(value)) return value.map(item => unpack(item, depth + 1));
    for (const key of Object.keys(value)) value[key] = unpack(value[key], depth + 1);
    return value;
  }
  const post = (path, body) => fetch('/__leaf/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(pack(body || {})) }).then(response => response.json()).then(unpack);
  const heard = new Map();   // channel -> Set of listeners
  const ipcRenderer = {
    invoke(channel, ...args) { return post('invoke', { channel, args }).then(answer => { if (answer && answer.error !== undefined) throw new Error(answer.error); return answer ? answer.value : undefined; }); },
    send(channel, ...args) { post('send', { channel, args }).catch(() => {}); },
    on(channel, listener) { if (!heard.has(channel)) heard.set(channel, new Set()); heard.get(channel).add(listener); return ipcRenderer; },
    once(channel, listener) { const once = (...args) => { ipcRenderer.removeListener(channel, once); listener(...args); }; return ipcRenderer.on(channel, once); },
    removeListener(channel, listener) { heard.get(channel)?.delete(listener); return ipcRenderer; },
    removeAllListeners(channel) { heard.delete(channel); return ipcRenderer; },
  };
  const electron = { contextBridge: { exposeInMainWorld(name, api) { window[name] = api; } }, ipcRenderer, webUtils: { getPathForFile: () => '' } };
  window.__leafAndroid = { require: name => (name === 'electron' ? electron : {}), native };

  // ---- what the program sends ----
  function listen() {
    const source = new EventSource('/__leaf/events');
    source.onmessage = event => { let message; try { message = JSON.parse(event.data); } catch { return; } if (message.channel === '__leaf-android') { for (const ask of message.args || []) fromProgram(ask); return; } const args = unpack(message.args || []); for (const listener of [...(heard.get(message.channel) || [])]) { try { listener({ sender: ipcRenderer }, ...args); } catch (error) { console.error(error); } } };
    source.onerror = () => {};   // (the browser connects again by itself)
  }
  listen();
  window.addEventListener('load', () => { post('loaded').catch(() => {}); });
  document.addEventListener('fullscreenchange', () => { post('fullscreen', { on: Boolean(document.fullscreenElement) }).catch(() => {}); });

  function fromProgram(ask) {
    if (!ask) return;
    const answer = value => { if (ask.id) post('answer', { id: ask.id, value }).catch(() => {}); };
    if (ask.kind === 'pick') return pick(ask.detail || {}).then(answer);
    if (ask.kind === 'message') return question(ask.detail || {}).then(answer);
    if (ask.kind === 'fullscreen') { try { if (native?.setFullscreen) native.setFullscreen(Boolean(ask.detail)); else if (ask.detail) document.documentElement.requestFullscreen?.().catch(() => {}); else if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {}); } catch {} return; }
    if (ask.kind === 'reload') return location.reload();
    if (ask.kind === 'open-external') { try { if (native?.openExternal) native.openExternal(String(ask.detail)); else window.open(String(ask.detail), '_blank', 'noopener'); } catch {} return; }
    if (ask.kind === 'quit') { try { native?.quit?.(); } catch {} return; }
    if (ask.kind === 'install') { let started = false; try { started = Boolean(native?.installUpdate?.(String(ask.detail))); } catch {} return answer(started); }
  }

  // ---- Back (the phone's button or gesture): what is open closes, as Escape does on Windows. Answers whether there was anything to close. ----
  let openSheet = null;
  window.__leafBack = () => {
    if (openSheet) { openSheet(); return true; }
    const open = document.querySelector('.backdrop.open, .book-menu:not([hidden]), .filter-menu:not([hidden]), .profile-menu:not([hidden]), .lexicon-menu:not([hidden])');
    if (!open) return false;
    for (const target of [document.activeElement && document.activeElement !== document.body ? document.activeElement : null, document, window]) { if (target) target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', keyCode: 27, which: 27, bubbles: true, cancelable: true })); }
    return true;
  };

  // ---- Reading aloud: the web view of Android has no speechSynthesis; the phone's own voice stands in for it (window.LeafNative.speak). ----
  if (native && typeof native.speak === 'function' && !window.speechSynthesis) {
    const spoken = new Map(); let count = 0;
    class Utterance extends EventTarget { constructor(text) { super(); this.text = String(text ?? ''); this.lang = ''; this.rate = 1; this.pitch = 1; this.volume = 1; this.voice = null; this.onstart = this.onend = this.onerror = this.onboundary = null; } }
    const fire = (utterance, type) => { const event = new Event(type); event.utterance = utterance; event.charIndex = 0; event.error = type === 'error' ? 'synthesis-failed' : undefined; try { utterance['on' + type]?.(event); } catch (error) { console.error(error); } utterance.dispatchEvent(event); };
    window.__leafSpeech = (what, id) => { const utterance = spoken.get(id); if (!utterance) return; if (what !== 'start') spoken.delete(id); fire(utterance, what === 'start' ? 'start' : what === 'end' ? 'end' : 'error'); };
    const voice = { name: 'Android', lang: navigator.language || 'en-US', default: true, localService: true, voiceURI: 'android' };
    window.SpeechSynthesisUtterance = Utterance;
    window.speechSynthesis = Object.assign(new EventTarget(), {
      get speaking() { return spoken.size > 0; }, get pending() { return false; }, paused: false, onvoiceschanged: null,
      getVoices: () => [voice],
      speak(utterance) { const id = 'u' + (++count); spoken.set(id, utterance); let ok = false; try { ok = native.speak(utterance.text, Number(utterance.rate) || 1, id); } catch {} if (!ok) { spoken.delete(id); setTimeout(() => fire(utterance, 'error'), 0); } },
      cancel() { const waiting = [...spoken.values()]; spoken.clear(); try { native.stopSpeaking(); } catch {} for (const utterance of waiting) setTimeout(() => fire(utterance, 'end'), 0); },
      pause() {}, resume() {},
    });
  }

  // ---- The books are files of the phone: Leaf asks once for the permission to read them. ----
  window.addEventListener('load', () => { setTimeout(() => { try { if (native && typeof native.canReadFiles === 'function' && !native.canReadFiles()) question({ message: 'Let Leaf Read Your Books', detail: 'Leaf keeps your books where they are, in a folder of this phone that you choose. For that it needs the permission to read the files of the phone. Android shows a switch on the next screen: turn it on, then come back to Leaf.', buttons: ['Allow Access to Files', 'Not Now'] }).then(choice => { if (choice === 0) native.askStorage(); }); } catch {} }, 1200); });

  // ---- a small window of our own, in Leaf's colours ----
  const el = (tag, style, text) => { const node = document.createElement(tag); if (style) node.style.cssText = style; if (text !== undefined) node.textContent = text; return node; };
  const button = (text, primary) => { const node = el('button', 'min-height:44px;padding:0 18px;border-radius:10px;border:1px solid var(--line,#33404a);background:' + (primary ? 'var(--mint,#b9e4c9)' : 'transparent') + ';color:' + (primary ? 'var(--bg,#10151b)' : 'var(--text,#eef2ef)') + ';font:600 15px/1 system-ui,sans-serif;', text); node.type = 'button'; return node; };
  function sheet(title) {
    const back = el('div', 'position:fixed;inset:0;z-index:2147483000;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:12px;');
    const box = el('div', 'width:min(560px,100%);max-height:min(86vh,720px);display:flex;flex-direction:column;border-radius:16px;border:1px solid var(--line,#33404a);background:var(--panel,#1b222a);color:var(--text,#eef2ef);font:15px/1.4 system-ui,sans-serif;overflow:hidden;');
    const head = el('div', 'padding:16px 18px 10px;font-weight:600;font-size:17px;', title), body = el('div', 'flex:1;min-height:0;overflow:auto;padding:0 8px;'), foot = el('div', 'display:flex;gap:8px;justify-content:flex-end;padding:12px 14px;border-top:1px solid var(--line,#33404a);flex-wrap:wrap;');
    box.append(head, body, foot); back.append(box); document.body.append(back);
    return { back, head, body, foot, close: () => { back.remove(); openSheet = null; } };
  }
  function question({ message, detail, buttons }) {
    return new Promise(resolve => { const s = sheet(message || 'Leaf'); openSheet = () => { s.close(); resolve((buttons && buttons.length ? buttons.length : 1) - 1); }; if (detail) s.body.append(el('div', 'padding:4px 10px 14px;white-space:pre-wrap;color:var(--muted,#9aa7a1);', detail)); (buttons && buttons.length ? buttons : ['OK']).forEach((text, index) => { const b = button(String(text).replace(/&/g, ''), index === 0); b.onclick = () => { s.close(); resolve(index); }; s.foot.append(b); }); });
  }
  // The picker: the folders (and, when files are asked for, the files of the kinds wanted) of one folder of the phone at a time.
  function pick({ title, folder, many, extensions, start }) {
    return new Promise(resolve => {
      const s = sheet(title || (folder ? 'Choose a Folder' : many ? 'Choose Files' : 'Choose a File')), where = el('div', 'padding:0 10px 8px;color:var(--muted,#9aa7a1);font-size:13px;word-break:break-all;'), list = el('div', '');
      s.body.append(where, list); const chosen = new Set(); let here = '';
      const done = value => { s.close(); resolve(value); }; openSheet = () => done([]);
      const cancel = button('Cancel'), ok = button(folder ? 'Use This Folder' : 'Add', true); cancel.onclick = () => done([]); ok.onclick = () => done(folder ? [here] : [...chosen]);
      s.foot.append(cancel, ok);
      const row = (text, icon, tap, marked) => { const r = el('button', 'display:flex;align-items:center;gap:12px;width:100%;min-height:48px;padding:6px 10px;border:0;border-radius:10px;background:' + (marked ? 'rgba(185,228,201,.16)' : 'transparent') + ';color:inherit;font:inherit;text-align:left;'); r.type = 'button'; r.append(el('span', 'flex:none;width:22px;text-align:center;opacity:.8;', icon), el('span', 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;', text)); r.onclick = tap; return r; };
      const wanted = name => !extensions || !extensions.length || extensions.includes(name.slice(name.lastIndexOf('.') + 1).toLowerCase());
      async function show(dir) {
        let data; try { data = await (await fetch('/__leaf/list?dir=' + encodeURIComponent(dir || ''))).json(); } catch { data = null; }
        if (!data || data.error) { list.replaceChildren(el('div', 'padding:14px 10px;', 'This folder cannot be read.' + (native?.askStorage ? ' Leaf may need the permission to read the files of this phone.' : ''))); if (native?.askStorage) { const allow = button('Allow Access to Files', true); allow.style.margin = '0 10px 12px'; allow.onclick = () => native.askStorage(); list.append(allow); } return; }
        here = data.path; where.textContent = data.path; ok.disabled = !folder && !chosen.size; ok.style.opacity = ok.disabled ? '.5' : '1';
        const rows = []; if (data.parent) rows.push(row('Up', '↑', () => show(data.parent)));
        for (const entry of data.entries) { const full = data.path.replace(/[\\/]$/, '') + '/' + entry.name; if (entry.folder) rows.push(row(entry.name, '▸', () => show(full))); else if (!folder && wanted(entry.name)) rows.push(row(entry.name, chosen.has(full) ? '✓' : '·', () => { if (chosen.has(full)) chosen.delete(full); else { if (!many) chosen.clear(); chosen.add(full); } show(data.path); }, chosen.has(full))); }
        if (rows.length <= (data.parent ? 1 : 0)) rows.push(el('div', 'padding:14px 10px;color:var(--muted,#9aa7a1);', folder ? 'No folders in here.' : 'Nothing to choose in here.'));
        list.replaceChildren(...rows);
      }
      show(start || '');
    });
  }
})();
