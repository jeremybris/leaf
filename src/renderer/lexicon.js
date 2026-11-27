// The Lexicon (1.9.68): "Save to Lexicon" in the definition pop-up keeps the word with the definition as it was shown (and the book being read), and the Lexicon button in the top bar of the library opens a pop-up menu
// with all the words saved, A to Z, each with its definition, where it was read and a way to take it out again. The words are kept on this computer for each profile by the program (src/main/lexicon.cjs, /api/lexicon).
const SENSES = 3, PARTS = 3, BASE_SENSES = 2, BASE_PARTS = 2;

// The parts of speech of a dictionary answer as lines of text: "noun", then "1. the meaning “an example” (similar: a, b)"
function partsText(parts, senseLimit, partLimit) {
  return (parts || []).slice(0, partLimit).map(part => {
    const lines = (part.senses || []).slice(0, senseLimit).map((sense, index) => (index + 1) + '. ' + sense.def + (sense.example ? ' “' + sense.example + '”' : '') + (sense.similar?.length ? ' (similar: ' + sense.similar.join(', ') + ')' : ''));
    return [part.pos, ...lines].join('\n');
  }).join('\n');
}
// What the pop-up shows for an answer of /api/dictionary/lookup, as the text that is kept; '' when there is no definition
export function definitionText(answer) {
  if (!answer?.found || !answer.entry) return '';
  const blocks = [];
  if (answer.via) blocks.push('A form of “' + answer.via + '”');
  const own = partsText(answer.entry.parts, SENSES, PARTS); if (own) blocks.push(own);
  if (answer.base) { const base = partsText(answer.base.parts, BASE_SENSES, BASE_PARTS); blocks.push(answer.base.word + (answer.base.ipa ? '  ' + answer.base.ipa : '') + (base ? '\n' + base : '')); }
  return blocks.join('\n\n');
}
// The word as the pop-up names it (the word that was selected, or the dictionary's spelling of it) with its definition, ready to be saved
export function lexiconEntryFrom(answer, book = '') {
  const word = answer?.found && !answer.via ? answer.entry.word : answer?.word;
  return { word: String(word || ''), ipa: answer?.found && answer.entry?.ipa ? answer.entry.ipa : '', definition: definitionText(answer), book: String(book || '') };
}
/* (a word as the program that keeps the Lexicon keeps it: blanks made single, 60 letters at most) */
export const lexiconKey = word => String(word || '').normalize('NFC').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 60);
export const byWord = (a, b) => a.word.localeCompare(b.word, undefined, { sensitivity: 'base' }) || a.word.localeCompare(b.word);
export function matches(entry, query) { const q = lexiconKey(query).trim(); return !q || lexiconKey(entry.word).includes(q) || lexiconKey(entry.definition).includes(q) || lexiconKey(entry.book).includes(q); }

// The book of the library that an entry was saved in, found again here (the Lexicon is shared with the other computer, where the same book has another id): by its id, by the id the library that shares it knows it by,
// and last by its title (and the kind of book: a PDF, an EPUB, another text book); a copy kept on this computer comes before a book streamed from the other one.
export function findBookFor(entry, books) {
  const list = Array.isArray(books) ? books : []; if (!entry) return null;
  const direct = list.find(book => book.id === entry.bookId); if (direct) return direct;
  if (entry.hostId) { const viaHost = list.find(book => book.hostId === entry.hostId || book.downloadedFrom?.id === entry.hostId || book.id === entry.hostId || book.id === 'h' + entry.hostId); if (viaHost) return viaHost; }
  const title = lexiconKey(entry.book).trim(); if (!title) return null;
  const kind = entry.place?.engine, fits = book => kind === 'pdf' ? book.format === 'PDF' : kind === 'epub' ? book.format === 'EPUB' || book.format === 'KEPUB' : book.format !== 'PDF' && book.format !== 'EPUB' && book.format !== 'KEPUB';
  const same = list.filter(book => lexiconKey(book.title).trim() === title && fits(book)); return same.find(book => !book.remote) || same[0] || null;
}

let entries = [], loaded = false, changes = 0; /* (changes: what was saved or taken out here, so that an answer to a request for the list that was made before it does not undo it) */
 const listeners = new Set();
const tell = () => { for (const listener of [...listeners]) { try { listener(); } catch {} } };
export const lexiconWords = () => entries.slice();
export const lexiconHas = word => entries.some(entry => lexiconKey(entry.word) === lexiconKey(word));
export const onLexiconChange = listener => { listeners.add(listener); return () => listeners.delete(listener); };
export async function loadLexicon() {
  const before = changes;
  try { const response = await fetch('/api/lexicon', { cache: 'no-store' }); if (response.ok) { const data = await response.json(); if (before === changes) { entries = Array.isArray(data.entries) ? data.entries : []; loaded = true; tell(); } } } catch {}
  return entries;
}
// -> { ok, created } or { ok: false, error }
export async function saveToLexicon(entry) {
  if (!entry?.word || !entry.definition) return { ok: false, error: 'There is no definition to save.' };
  try {
    const response = await fetch('/api/lexicon', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(entry) }), data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok) return { ok: false, error: data.error || 'The word could not be saved.' };
    changes++; if (!entries.some(item => item.id === data.entry.id)) entries = [...entries, data.entry]; tell(); return { ok: true, created: Boolean(data.created) };
  } catch { return { ok: false, error: 'The word could not be saved: Leaf could not be reached.' }; }
}
export async function removeFromLexicon(id) {
  try {
    const response = await fetch('/api/lexicon/' + encodeURIComponent(id), { method: 'DELETE' }), data = await response.json().catch(() => ({}));
    if (response.status === 404) { changes++; entries = entries.filter(item => item.id !== id); tell(); void loadLexicon(); return { ok: true }; }   /* (it is gone already, here or on the other computer: the list is brought right) */
    if (!response.ok || !data.ok) return { ok: false, error: data.error || 'The word could not be removed.' };
    changes++; entries = entries.filter(item => item.id !== id); tell(); return { ok: true };
  } catch { return { ok: false, error: 'The word could not be removed: Leaf could not be reached.' }; }
}

const dateOf = time => { try { return new Date(time).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }); } catch { return ''; } };
// The button of the top bar and its pop-up menu: #lexicon-btn, #lexicon-menu
export function setupLexicon({ toast = () => {}, closeOthers = () => {}, goTo = null } = {}) {
  const button = document.getElementById('lexicon-btn'), menu = document.getElementById('lexicon-menu'); if (!button || !menu) return null;
  let query = '', armed = '';
  const make = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };
  function render() {
    const keepSearch = menu.querySelector('input'), hadFocus = keepSearch && document.activeElement === keepSearch;
    const all = lexiconWords().sort(byWord), shown = all.filter(entry => matches(entry, query));
    const head = make('div', 'lexicon-head'); head.append(make('span', '', 'Lexicon'), make('span', 'lexicon-count', all.length === 1 ? '1 word' : all.length + ' words'));
    const list = make('div', 'lexicon-list'); list.setAttribute('role', 'list');
    if (!all.length) list.append(make('p', 'lexicon-empty', 'No words saved yet. Select a word in a book, then choose Save to Lexicon in its definition.'));
    else if (!shown.length) list.append(make('p', 'lexicon-empty', 'None of your words matches "' + query.trim() + '".'));
    for (const entry of shown) {
      const card = make('article', 'lexicon-entry'); card.setAttribute('role', 'listitem'); card.dataset.id = entry.id;
      const top = make('div', 'lexicon-entry-head'), remove = make('button', 'lexicon-remove', armed === entry.id ? 'Remove?' : 'Remove'); remove.type = 'button'; remove.classList.toggle('armed', armed === entry.id); remove.title = 'Take this word out of the Lexicon.';
      remove.addEventListener('click', async event => {
        event.stopPropagation();
        if (armed !== entry.id) { armed = entry.id; render(); setTimeout(() => { if (armed === entry.id) { armed = ''; if (!menu.hidden) render(); } }, 3500); return; }
        armed = ''; const result = await removeFromLexicon(entry.id); toast(result.ok ? 'Taken out of the Lexicon.' : result.error);
      });
      const go = make('button', 'lexicon-go', 'Go to Word'); go.type = 'button'; go.title = 'Open the book at the place where you found this word, with the word marked.'; go.hidden = !(goTo && entry.bookId && entry.place);
      go.addEventListener('click', async event => { event.stopPropagation(); close(); try { await goTo(entry); } catch (error) { toast('The book could not be opened at that word: ' + (error?.message || 'unknown error.')); } });
      top.append(make('strong', '', entry.word), ...(entry.ipa ? [make('span', 'lexicon-ipa', entry.ipa)] : []), go, remove);
      const definition = make('div', 'lexicon-def', entry.definition); definition.title = 'Click to show all of it.'; definition.addEventListener('click', () => card.classList.toggle('open'));
      const foot = make('div', 'lexicon-foot', [entry.book ? 'From "' + entry.book + '"' : '', dateOf(entry.savedAt)].filter(Boolean).join(' · '));
      card.append(top, definition); if (foot.textContent) card.append(foot); list.append(card);
    }
    const search = make('input'); search.type = 'search'; search.placeholder = 'Search your words.'; search.setAttribute('aria-label', 'Search Your Words'); search.value = query; search.autocomplete = 'off'; search.spellcheck = false; search.hidden = all.length < 6;
    search.addEventListener('input', () => { query = search.value; render(); });
    menu.replaceChildren(head, search, list); if (hadFocus && !search.hidden) { search.focus({ preventScroll: true }); search.setSelectionRange(search.value.length, search.value.length); }
  }
  function close() { if (menu.hidden) return; menu.hidden = true; armed = ''; button.setAttribute('aria-expanded', 'false'); }
  async function open() { closeOthers(); query = ''; armed = ''; await loadLexicon(); render(); menu.hidden = false; button.setAttribute('aria-expanded', 'true'); }
  button.addEventListener('click', event => { event.stopPropagation(); if (menu.hidden) void open(); else close(); });
  document.addEventListener('pointerdown', event => { if (!menu.hidden && !event.target.closest?.('#lexicon-anchor')) close(); }, true);
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && !menu.hidden) { event.preventDefault(); event.stopPropagation(); close(); button.focus({ preventScroll: true }); } }, true);
  onLexiconChange(() => { if (!menu.hidden) render(); });
  /* the words come from the other computer too, and from another profile after a switch: they are asked for again now and then, and when the window is used again */
  void loadLexicon(); setInterval(() => { void loadLexicon(); }, 20000); window.addEventListener('focus', () => { void loadLexicon(); });
  return { open, close, render };
}
