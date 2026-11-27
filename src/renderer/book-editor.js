// The book editor: the dialog behind the pen on a cover, modelled on Plex's "Edit" dialog. Four tabs on the left:
//   General  title, sort title, author, publisher, release date, tagline, summary
//   Tags     genres, authors (one chip each), the publication (Ongoing or Completed), countries of origin and the collection the book belongs to
//   Cover    the cover art, replaced with a picture from this computer
//   Info     where the book file is
// Everything here changes what Leaf shows and how it sorts; the book file and its name on disk are never touched.
// The dialog builds its own markup the first time it opens. `request` talks to the local server, `coverUrl` gives the
// address of a book's cover, `onSaved(book, {cover})` hands the saved book back ('set' or 'reset' when the cover changed).

import './book-editor.css';

const ICONS = {
  pen: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  general: '<path d="M3 6h18M3 12h12M3 18h18"/>',
  tags: '<path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8z"/><path d="M7 7h.01"/>',
  cover: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
};
const icon = name => '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + ICONS[name] + '</svg>';
export const penIcon = () => icon('pen');

const TABS = [['general', 'General'], ['tags', 'Tags'], ['cover', 'Cover'], ['info', 'Info']];
const SINGLE = { title: 300, sortTitle: 300, author: 300, publisher: 300, releaseDate: 40, tagline: 500, collection: 200 };
const clean = (value, max = 300) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
// Tags are trimmed, and a tag that is already there (whatever its case) is not added twice.
export function cleanTags(list, max = 100) {
  const seen = new Set(), tags = [];
  for (const item of Array.isArray(list) ? list : []) { const tag = clean(item, max), key = tag.toLowerCase(); if (tag && !seen.has(key)) { seen.add(key); tags.push(tag); } }
  return tags.slice(0, 100);
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const PUBLICATIONS = ['Ongoing', 'Completed'], cleanPublication = value => (PUBLICATIONS.includes(value) ? value : '');

const el = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };

// A picture chosen from the computer, as a JPEG data URL small enough for the server (about 1.3 MB).
export async function pictureToJpeg(file, longestSide = 1000) {
  if (!file || !/^image\//.test(file.type || '')) throw new Error('Choose a picture (JPEG, PNG, WebP, GIF, BMP or AVIF).');
  let bitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new Error('That picture could not be read. Try a JPEG or PNG.'); }
  try {
    let scale = Math.min(1, longestSide / Math.max(bitmap.width, bitmap.height));
    for (let attempt = 0; attempt < 4; attempt++, scale *= 0.75) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d'); context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height); context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.9, 0.8, 0.7, 0.6]) { const data = canvas.toDataURL('image/jpeg', quality); if ((data.length - 23) * 0.75 <= 1300000) return data; }
    }
    throw new Error('That picture is too large. Try a smaller one.');
  } finally { bitmap.close?.(); }
}

export function createBookEditor({ request, toast, coverUrl, onSaved, showInFolder }) {
  let root = null, parts = null, book = null, initial = null, newCover = null, resetCover = false, tab = 'general', busy = false;

  // A row of tags: click the × to remove one; type and press Enter or comma to add. Returns {node, get, set}.
  function chipField(placeholder, label) {
    let tags = [];
    const node = el('div', 'be-chips'), input = el('input', 'be-chip-input');
    input.type = 'text'; input.placeholder = placeholder; input.autocomplete = 'off'; input.spellcheck = false; input.setAttribute('aria-label', label);
    const paint = () => {
      node.querySelectorAll('.be-chip').forEach(chip => chip.remove());
      for (const tag of tags) {
        const chip = el('span', 'be-chip'), remove = el('button', 'be-chip-remove', '×');
        remove.type = 'button'; remove.title = 'Remove ' + tag; remove.setAttribute('aria-label', 'Remove ' + tag);
        remove.onclick = () => { tags = tags.filter(item => item !== tag); paint(); input.focus(); };
        chip.append(remove, document.createTextNode(tag)); node.insertBefore(chip, input);
      }
    };
    const commit = () => { const parts = input.value.split(/[,;\n]/); input.value = ''; if (parts.some(part => part.trim())) { tags = cleanTags([...tags, ...parts]); paint(); } };
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter' || event.key === ',') { event.preventDefault(); commit(); }
      else if (event.key === 'Backspace' && !input.value && tags.length) { tags = tags.slice(0, -1); paint(); }
    });
    input.addEventListener('blur', commit);
    input.addEventListener('paste', () => setTimeout(() => { if (/[,;\n]/.test(input.value)) commit(); }));
    node.addEventListener('click', event => { if (event.target === node) input.focus(); });
    node.append(input);
    return { node, input, get: () => { commit(); return tags.slice(); }, set: list => { tags = cleanTags(list); input.value = ''; paint(); } };
  }

  function field(label, control, hint) {
    const wrap = el('div', 'be-field'), title = el('label', 'be-label', label);
    if (control.id) title.htmlFor = control.id;
    else if (control.classList.contains('be-chips')) title.addEventListener('click', () => control.querySelector('input')?.focus());
    wrap.append(title, control); if (hint) wrap.append(el('div', 'be-hint', hint));
    return wrap;
  }
  const textInput = (id, placeholder, max) => { const input = el('input', 'be-input'); input.id = id; input.type = 'text'; input.autocomplete = 'off'; input.spellcheck = false; input.placeholder = placeholder || ''; if (max) input.maxLength = max; return input; };

  function build() {
    if (root) return;
    root = el('div', 'backdrop book-editor-backdrop'); root.id = 'book-editor-backdrop';
    const dialog = el('section', 'book-editor'); dialog.setAttribute('role', 'dialog'); dialog.setAttribute('aria-modal', 'true'); dialog.setAttribute('aria-labelledby', 'book-editor-title');
    const header = el('header', 'be-header'), heading = el('h2', 'be-title'), close = el('button', 'be-close', '×');
    heading.id = 'book-editor-title'; close.type = 'button'; close.title = 'Close'; close.setAttribute('aria-label', 'Close');
    const pen = el('span', 'be-header-icon'); pen.innerHTML = icon('pen');
    header.append(pen, heading, close);

    const body = el('div', 'be-body'), nav = el('nav', 'be-tabs'), panels = el('div', 'be-panels');
    nav.setAttribute('role', 'tablist'); nav.setAttribute('aria-orientation', 'vertical'); nav.setAttribute('aria-label', 'Book Details');
    const tabButtons = {}, tabPanels = {};
    for (const [id, label] of TABS) {
      const button = el('button', 'be-tab'); button.type = 'button'; button.id = 'be-tab-' + id; button.setAttribute('role', 'tab'); button.setAttribute('aria-controls', 'be-panel-' + id); button.dataset.tab = id;
      button.innerHTML = icon(id); button.append(el('span', '', label)); tabButtons[id] = button; nav.append(button);
      const panel = el('div', 'be-panel'); panel.id = 'be-panel-' + id; panel.setAttribute('role', 'tabpanel'); panel.setAttribute('aria-labelledby', 'be-tab-' + id); tabPanels[id] = panel; panels.append(panel);
    }

    // General
    const general = { title: textInput('be-title-input', 'Title', SINGLE.title), sortTitle: textInput('be-sort-title', '', SINGLE.sortTitle), author: textInput('be-author', 'Author', SINGLE.author), publisher: textInput('be-publisher', 'Publisher', SINGLE.publisher), releaseDate: textInput('be-release-date', 'YYYY-MM-DD', SINGLE.releaseDate), tagline: textInput('be-tagline', '', SINGLE.tagline), summary: el('textarea', 'be-input be-textarea') };
    general.summary.id = 'be-summary'; general.summary.rows = 6; general.summary.spellcheck = true;
    tabPanels.general.append(
      field('Title', general.title, 'Changes the title inside Leaf only. The file keeps its name on your computer.'),
      field('Sort Title', general.sortTitle, 'How the book is placed when titles are sorted alphabetically. Leave it empty to sort by the title.'),
      field('Author', general.author), field('Publisher', general.publisher), field('Release Date', general.releaseDate), field('Tagline', general.tagline), field('Summary', general.summary));

    // Tags
    const tags = { genres: chipField('Add a genre.', 'Genres'), authors: chipField('Add an author.', 'Authors'), countries: chipField('Add a country.', 'Country of Origin'), publication: el('select', 'be-input be-select'), collection: textInput('be-collection', 'Name of a collection', SINGLE.collection) };
    tags.publication.id = 'be-publication'; for (const [value, label] of [['', ''], ['Ongoing', 'Ongoing'], ['Completed', 'Completed']]) { const option = el('option', '', label); option.value = value; tags.publication.append(option); }
    tabPanels.tags.append(
      field('Genres', tags.genres.node, 'Press Enter or a comma after each one.'), field('Authors', tags.authors.node),
      field('Publication', tags.publication, 'Whether the series is still coming out. Leaf looks it up for manga and light novels when it searches for metadata.'),
      field('Country of Origin', tags.countries.node),
      field('Collection', tags.collection, 'Books with the same collection name are shown together as one collection in All Books.'));

    // Cover
    const cover = el('div', 'be-cover'), previewBox = el('div', 'be-cover-preview'), preview = el('img', 'be-cover-image'), placeholder = el('div', 'be-cover-none', 'No cover yet.');
    preview.alt = 'Cover'; previewBox.append(preview, placeholder);
    const side = el('div', 'be-cover-side'), drop = el('div', 'be-drop'), choose = el('button', 'be-link', 'Choose an Image…'), input = el('input');
    choose.type = 'button'; input.type = 'file'; input.accept = 'image/*'; input.hidden = true; input.id = 'be-cover-file';
    drop.append(choose, document.createTextNode(' · drag and drop a picture here')); drop.tabIndex = -1;
    const note = el('p', 'be-hint', 'The picture replaces the cover inside Leaf only; the book file is not changed.');
    const status = el('p', 'be-cover-status'), reset = el('button', 'be-link be-reset', 'Use the Book\'s Own Cover Again'); reset.type = 'button'; reset.hidden = true;
    side.append(drop, input, note, status, reset); cover.append(previewBox, side); tabPanels.cover.append(cover);

    // Info
    const info = el('div', 'be-info'), fileLabel = el('div', 'be-label', 'Files'), file = el('div', 'be-path'), reveal = el('button', 'be-link', 'Show in Folder');
    reveal.type = 'button'; reveal.hidden = !showInFolder; info.append(fileLabel, file, reveal); tabPanels.info.append(info);

    const footer = el('footer', 'be-footer'), cancel = el('button', 'be-cancel', 'Cancel'), save = el('button', 'be-save', 'Save Changes');
    cancel.type = 'button'; save.type = 'button'; footer.append(cancel, save);
    body.append(nav, panels); dialog.append(header, body, footer); root.append(dialog); document.body.append(root);
    parts = { heading, nav, tabButtons, tabPanels, general, tags, preview, placeholder, previewBox, drop, choose, input, status, reset, file, reveal, save, cancel, close, dialog };

    // tabs
    nav.addEventListener('click', event => { const button = event.target.closest('.be-tab'); if (button) selectTab(button.dataset.tab, true); });
    nav.addEventListener('keydown', event => {
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault(); const ids = TABS.map(item => item[0]), at = ids.indexOf(tab);
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? ids.length - 1 : (at + (event.key === 'ArrowDown' ? 1 : -1) + ids.length) % ids.length;
      selectTab(ids[next], true);
    });
    // closing
    close.onclick = cancel.onclick = () => closeEditor();
    root.addEventListener('mousedown', event => { if (event.target === root) closeEditor(); });
    root.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeEditor(); } });
    save.onclick = () => void saveChanges();
    // cover picture
    choose.onclick = () => input.click();
    input.onchange = () => { const picked = input.files?.[0]; input.value = ''; if (picked) void takePicture(picked); };
    for (const type of ['dragenter', 'dragover']) root.addEventListener(type, event => { if (tab !== 'cover' || !event.dataTransfer?.types?.includes('Files')) return; event.preventDefault(); drop.classList.add('over'); });
    for (const type of ['dragleave', 'drop']) root.addEventListener(type, event => { if (event.type === 'dragleave' && root.contains(event.relatedTarget)) return; drop.classList.remove('over'); });
    root.addEventListener('drop', event => { if (tab !== 'cover') return; event.preventDefault(); const picked = event.dataTransfer?.files?.[0]; if (picked) void takePicture(picked); });
    reset.onclick = () => { newCover = null; resetCover = true; paintCover(); };
    reveal.onclick = () => { if (book) showInFolder?.(book); };
    // keep the header in step with the title being typed
    general.title.addEventListener('input', () => { heading.textContent = 'Edit ' + (clean(general.title.value) || book?.filename || 'Book'); });
    general.title.addEventListener('input', () => { general.sortTitle.placeholder = clean(general.title.value) || 'Sort title'; });
  }

  function selectTab(id, focus = false) {
    tab = id;
    for (const [key] of TABS) {
      const active = key === id, button = parts.tabButtons[key];
      button.classList.toggle('active', active); button.setAttribute('aria-selected', String(active)); button.tabIndex = active ? 0 : -1; parts.tabPanels[key].hidden = !active;
    }
    if (focus) parts.tabButtons[id].focus();
    const scroller = parts.tabPanels[id].parentElement; if (scroller) scroller.scrollTop = 0;
  }

  function paintCover() {
    const shown = newCover ? newCover.data : (!resetCover && (book.coverGenerated || book.cover)) ? coverUrl(book) : '';
    parts.previewBox.classList.toggle('changed', Boolean(newCover));
    parts.placeholder.hidden = Boolean(shown);
    if (shown) { parts.preview.src = shown; parts.preview.hidden = false; } else { parts.preview.removeAttribute('src'); parts.preview.hidden = true; }
    parts.status.textContent = newCover ? 'New cover chosen. Press Save Changes to use it.' : resetCover ? 'The book\'s own cover will come back when you press Save Changes.' : book.customCover ? 'This book uses a picture you chose.' : '';
    // Going back to the book's own cover is offered while the book carries a picture chosen earlier.
    parts.reset.hidden = !(book.customCover && !resetCover);
  }

  async function takePicture(file) {
    try { const data = await pictureToJpeg(file); newCover = { data }; resetCover = false; paintCover(); }
    catch (error) { toast(error.message || 'That picture could not be used.'); }
  }

  const currentValues = () => {
    const g = parts.general, t = parts.tags;
    return { title: clean(g.title.value, SINGLE.title), sortTitle: clean(g.sortTitle.value, SINGLE.sortTitle), author: clean(g.author.value, SINGLE.author), publisher: clean(g.publisher.value, SINGLE.publisher), releaseDate: clean(g.releaseDate.value, SINGLE.releaseDate), tagline: clean(g.tagline.value, SINGLE.tagline),
      description: g.summary.value.replace(/\r\n?/g, '\n').trim().slice(0, 20000), genres: t.genres.get(), authors: t.authors.get(), countries: t.countries.get(), publication: cleanPublication(t.publication.value), collection: clean(t.collection.value, SINGLE.collection) };
  };
  const valuesOf = source => ({ title: clean(source.title, SINGLE.title), sortTitle: clean(source.sortTitle, SINGLE.sortTitle), author: clean(source.author, SINGLE.author), publisher: clean(source.publisher, SINGLE.publisher), releaseDate: clean(source.releaseDate, SINGLE.releaseDate), tagline: clean(source.tagline, SINGLE.tagline),
    description: String(source.description || '').replace(/\r\n?/g, '\n').trim().slice(0, 20000), genres: cleanTags(source.genres), authors: cleanTags(source.authors), countries: cleanTags(source.countries), publication: cleanPublication(source.publication), collection: clean(source.collection, SINGLE.collection) });

  function open(target) {
    build(); book = target; newCover = null; resetCover = false; busy = false;
    initial = valuesOf(book);
    const g = parts.general, t = parts.tags;
    parts.heading.textContent = 'Edit ' + (initial.title || book.filename || 'Book');
    g.title.value = initial.title; g.sortTitle.value = initial.sortTitle; g.sortTitle.placeholder = initial.title || 'Sort title'; g.author.value = initial.author; g.publisher.value = initial.publisher; g.releaseDate.value = initial.releaseDate; g.tagline.value = initial.tagline; g.summary.value = initial.description;
    t.genres.set(initial.genres); t.authors.set(initial.authors); t.countries.set(initial.countries); t.publication.value = initial.publication; t.collection.value = initial.collection;
    parts.file.textContent = book.path || book.filename || ''; parts.file.title = book.path || '';
    parts.reveal.hidden = !showInFolder || Boolean(book.remote);   // (a book of a shared library is not in a folder of this computer)
    parts.save.disabled = false; parts.save.textContent = 'Save Changes';
    paintCover(); selectTab('general');
    root.classList.add('open');
    parts.general.title.focus(); parts.general.title.select();
  }
  function closeEditor() { if (!root || busy) return; root.classList.remove('open'); book = null; }

  async function saveChanges() {
    if (!book || busy) return;
    const now = currentValues(), changes = {};
    for (const key of Object.keys(now)) if (!same(now[key], initial[key])) changes[key] = now[key];
    if (!Object.keys(changes).length && !newCover && !resetCover) { closeEditor(); return; }
    busy = true; parts.save.disabled = true; parts.save.textContent = 'Saving…';
    let saved = book, coverChange = null, failure = null;
    try { if (Object.keys(changes).length) saved = await request('/api/book/' + book.id, { method: 'PUT', body: JSON.stringify(changes) }); }
    catch (error) { failure = error; }
    if (!failure) {
      try {
        if (newCover) { saved = await request('/api/book/' + book.id + '/cover', { method: 'PUT', body: JSON.stringify({ data: newCover.data, custom: true }) }); coverChange = 'set'; }
        else if (resetCover) { saved = await request('/api/book/' + book.id + '/cover', { method: 'DELETE' }); coverChange = 'reset'; }
      } catch (error) { failure = error; }
    }
    busy = false;
    if (saved !== book) onSaved(saved, { cover: coverChange });
    if (failure) {
      // Part of it may have been saved: what was saved becomes the new starting point, and the dialog stays open for another try.
      if (saved !== book) { book = saved; initial = valuesOf(saved); if (coverChange) { newCover = null; resetCover = false; } paintCover(); }
      parts.save.disabled = false; parts.save.textContent = 'Save Changes'; toast(failure.message || 'The changes could not be saved.'); return;
    }
    closeEditor(); toast('Changes saved.');
  }

  return { open, close: closeEditor };
}
