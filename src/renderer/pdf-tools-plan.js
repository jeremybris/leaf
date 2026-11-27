// The PDF Tools tab of Settings, the parts that need no page: the tools and their words, the choices of each, which PDFs of the library match what was typed, and the options a form hands to the program (checked here, and again there).
export const PAGE_TOOLS = [
  { kind: 'rotate', label: 'Rotate', hint: 'Turns every page of the PDF a quarter, clockwise, each time you press it.' },
  { kind: 'insert', label: 'Insert', hint: 'Puts pictures into the PDF as new pages.' },
  { kind: 'delete', label: 'Delete', hint: 'Takes pages out of the PDF.' },
  { kind: 'move', label: 'Move', hint: 'Moves pages to another place in the PDF.' },
];
export const PAGE_TOOLS_NOTE = 'These four open the PDF in the reader and work on it there. The change shows at once; when you close the book Leaf asks whether to save it (the original file is never changed).';
export const NUMBER_POSITIONS = [['bottom-center', 'Bottom, Center'], ['bottom-left', 'Bottom, Left'], ['bottom-right', 'Bottom, Right'], ['top-center', 'Top, Center'], ['top-left', 'Top, Left'], ['top-right', 'Top, Right']];
export const NUMBER_FORMATS = [['number', '3'], ['page', 'Page 3'], ['pageOf', 'Page 3 of 10'], ['slash', '3 / 10'], ['dash', '- 3 -']];
export const NUMBER_COLORS = [['black', 'Black'], ['gray', 'Gray'], ['blue', 'Blue'], ['red', 'Red']];
export const CROP_MODES = [['margins', 'Take Off a Margin From Each Side'], ['auto', 'Cut Away the White Margins Automatically']];
export const CROP_DEFAULTS = { mode: 'margins', top: '10', bottom: '10', left: '10', right: '10', padding: '3', pages: '' };
export const NUMBER_DEFAULTS = { position: 'bottom-center', format: 'number', start: '1', size: '10', margin: '12', color: 'black', pages: '', skipFirst: false };
export const MAX_LISTED = 200;

// "", "all", or "1-3, 5, 8-" -> the positions (from 0) of the pages; an error is { error: text }.
export function pageList(text, total) {
  const source = String(text ?? '').trim().toLowerCase();
  if (!source || source === 'all') return { pages: Array.from({ length: total }, (_, i) => i) };
  const wanted = new Set();
  for (const part of source.split(/[,;]+/).map(item => item.trim()).filter(Boolean)) {
    const match = /^(\d+)?\s*(?:-|–|—|to)\s*(\d+)?$/.exec(part) || /^(\d+)$/.exec(part);
    if (!match) return { error: '"' + part + '" is not a page or a range of pages (write them like 1-3, 5, 8-).' };
    const single = match.length === 2, from = Number(match[1] || 1), to = single ? from : Number(match[2] || total);
    if (from < 1 || to < 1) return { error: 'Pages are counted from 1.' };
    if (from > total) return { error: 'This PDF has ' + total + (total === 1 ? ' page' : ' pages') + ', so page ' + from + ' is not there.' };
    if (to < from) return { error: '"' + part + '" runs backwards.' };
    for (let page = from; page <= Math.min(to, total); page++) wanted.add(page - 1);
  }
  return wanted.size ? { pages: [...wanted].sort((a, b) => a - b) } : { error: 'No pages were chosen.' };
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
export const isPdfBook = book => !!book && !book.remote && String(book.format || '').toUpperCase() === 'PDF';
export const bookLabel = book => (book.title && book.title !== book.filename ? book.title + ' — ' + book.filename : book.filename || book.title || 'PDF');
// The library's PDFs that match what was typed (every word, anywhere in the title, author or file name), the open book and the one used last first; at most `limit` of them are listed, `more` counts the rest.
export function matchBooks(books, query, { first = [], limit = MAX_LISTED } = {}) {
  const words = String(query || '').toLowerCase().split(/\s+/).filter(Boolean);
  const rank = new Map(first.filter(Boolean).map((id, i) => [id, i]));
  const hits = books.filter(isPdfBook).filter(book => { const hay = [book.title, book.author, book.filename].join(' ').toLowerCase(); return words.every(word => hay.includes(word)); }).map(book => ({ book, label: bookLabel(book) }));
  hits.sort((a, b) => (rank.has(a.book.id) ? rank.get(a.book.id) : 99) - (rank.has(b.book.id) ? rank.get(b.book.id) : 99) || collator.compare(a.label, b.label));
  return { shown: hits.slice(0, limit).map(hit => hit.book), more: Math.max(0, hits.length - limit) };
}

const mm = (value, name) => { const text = String(value ?? '').trim().replace(',', '.'); if (text === '') return 0; const n = Number(text); if (!Number.isFinite(n) || n < 0 || n > 2000) return { error: 'The ' + name + ' must be a number of millimeters (0 or more).' }; return n; };
export function cropOptions(form) {
  const pages = String(form.pages || '').trim();
  if (form.mode === 'auto') { const padding = mm(form.padding, 'space around the text'); if (padding.error) return padding; if (padding > 50) return { error: 'The space around the text must be 50 millimeters or less.' }; return { options: { mode: 'boxes', padding, pages } }; }
  const sides = {}; for (const side of ['top', 'bottom', 'left', 'right']) { const value = mm(form[side], side + ' margin'); if (value.error) return value; sides[side] = value; }
  if (!sides.top && !sides.bottom && !sides.left && !sides.right) return { error: 'Give a margin to take off at least one side.' };
  return { options: { mode: 'margins', ...sides, pages } };
}
export function numberOptions(form) {
  const startText = String(form.start ?? '').trim(), start = Number(startText), size = Number(String(form.size ?? '').trim().replace(',', '.')), margin = Number(String(form.margin ?? '').trim().replace(',', '.'));
  if (!/^-?\d+$/.test(startText)) return { error: 'The first number must be a whole number.' };
  if (start < -9999 || start > 99999) return { error: 'The first number must be between -9999 and 99999.' };
  if (!Number.isFinite(size) || size < 4 || size > 72) return { error: 'The size of the numbers must be between 4 and 72 points.' };
  if (!Number.isFinite(margin) || margin < 0 || margin > 300) return { error: 'The distance from the edge must be between 0 and 300 millimeters.' };
  return { options: { position: form.position, format: form.format, start, size, margin, color: form.color, pages: String(form.pages || '').trim(), skipFirst: !!form.skipFirst } };
}
// Advanced optimization (Compress PDF): the picture quality, whether to take dots away from pictures that have more than the page shows, and what else to tidy.
export function advancedOptions(form) {
  const quality = Number(String(form.quality ?? '').trim()), above = Number(String(form.above ?? '').trim()), target = Number(String(form.target ?? '').trim());
  if (!Number.isInteger(quality) || quality < 10 || quality > 95) return { error: 'The quality of the pictures must be a whole number from 10 to 95.' };
  if (form.downsample) {
    if (!Number.isFinite(above) || above < 72 || above > 1200) return { error: 'Pictures with more dots than this (per inch) are made smaller: choose a number from 72 to 1200.' };
    if (!Number.isFinite(target) || target < 36 || target > above) return { error: 'The dots per inch they are made smaller to must be from 36 up to the number above.' };
  }
  return { options: { quality, downsample: !!form.downsample, above: Number.isFinite(above) && above > 0 ? above : 200, target: Number.isFinite(target) && target > 0 ? target : 150, streams: !!form.streams, thumbnails: !!form.thumbnails, metadata: !!form.metadata } };
}
export const COMPRESS_LIMIT = 600 * 1024 ** 2;
export const isPasswordMessage = text => /needs a password|password is not right/i.test(String(text || ''));
export const sizeText = bytes => (bytes >= 1024 ** 3 ? (bytes / 1024 ** 3).toFixed(1) + ' GB' : bytes >= 1024 ** 2 ? (bytes / 1024 ** 2).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB');

// ---- Create PDF
export const CREATE_PAPERS = [['A4', 'A4'], ['Letter', 'Letter'], ['Legal', 'Legal'], ['A3', 'A3'], ['A5', 'A5'], ['fit', 'As Large as the Picture (pictures only)']];
export const CREATE_ORIENTATIONS = [['auto', 'By the Shape of the Picture (portrait for text)'], ['portrait', 'Portrait'], ['landscape', 'Landscape']];
export const CREATE_DPI = [72, 96, 150, 300];
export const CREATE_FONTS = [['sans', 'Sans-Serif'], ['serif', 'Serif'], ['mono', 'Monospace']];
export const CREATE_DEFAULTS = { paper: 'A4', orientation: 'auto', margin: '15', dpi: '150', font: 'sans', size: '11' };
export const BLANK_PAPERS = [['A4', 'A4'], ['Letter', 'Letter'], ['Legal', 'Legal'], ['A3', 'A3'], ['A5', 'A5'], ['Tabloid', 'Tabloid'], ['Custom', 'Another Size (in millimeters)']];
export const BLANK_DEFAULTS = { paper: 'A4', orientation: 'portrait', width: '210', height: '297', count: '1', color: 'white' };
export const KIND_LABELS = { image: 'Picture', text: 'Text', html: 'Web Page', markdown: 'Markdown', pdf: 'PDF' };
// The choices of the four ways that start from files: the paper, how it is turned, the margin around what is on it, the dots per inch of a page as large as its picture, the font of a text.
export function createOptions(form) {
  const paper = CREATE_PAPERS.some(([key]) => key === form.paper) ? form.paper : null, orientation = CREATE_ORIENTATIONS.some(([key]) => key === form.orientation) ? form.orientation : null;
  if (!paper) return { error: 'This paper is not known.' }; if (!orientation) return { error: 'This way of turning the paper is not known.' };
  const margin = Number(String(form.margin ?? '').trim().replace(',', '.')), dpi = Number(form.dpi), size = Number(String(form.size ?? '').trim().replace(',', '.'));
  if (!Number.isFinite(margin) || margin < 0 || margin > 60) return { error: 'The margin must be from 0 to 60 millimeters.' };
  if (!CREATE_DPI.includes(dpi)) return { error: 'This number of dots per inch is not known.' };
  if (!CREATE_FONTS.some(([key]) => key === form.font)) return { error: 'This font is not known.' };
  if (!Number.isFinite(size) || size < 6 || size > 48) return { error: 'The size of the text must be from 6 to 48 points.' };
  return { options: { paper, orientation, marginMm: margin, dpi, fontFamily: form.font, fontSize: size } };
}
// Blank pages: the paper (or its size in millimetres), how it is turned, how many, the color.
export function blankOptions(form) {
  if (!BLANK_PAPERS.some(([key]) => key === form.paper)) return { error: 'This paper is not known.' };
  const count = Number(String(form.count ?? '').trim()); if (!Number.isInteger(count) || count < 1 || count > 1000) return { error: 'The number of pages must be a whole number from 1 to 1000.' };
  if (!['white', 'cream', 'gray', 'blue'].includes(form.color)) return { error: 'This color is not known.' };
  const width = Number(String(form.width ?? '').trim().replace(',', '.')), height = Number(String(form.height ?? '').trim().replace(',', '.'));
  if (form.paper === 'Custom' && (!(width >= 10 && width <= 3000) || !(height >= 10 && height <= 3000))) return { error: 'The width and the height must be from 10 to 3000 millimeters.' };
  return { options: { paper: form.paper, orientation: form.orientation === 'landscape' ? 'landscape' : 'portrait', widthMm: width, heightMm: height, count, color: form.color } };
}
// Can the button be pressed: one file for a single file, at least one for the others, nothing needed for the clipboard and the blank pages.
export const createReady = (mode, files) => (mode === 'clipboard' || mode === 'blank' ? true : mode === 'single' ? files.length === 1 : files.length >= 1);

// ---- Redact PDF
export const REDACT_FILLS = [['black', 'Black'], ['white', 'White'], ['gray', 'Gray']];
export const REDACT_DPI = [['150', 'Good (150 dots per inch)'], ['200', 'High (200 dots per inch)'], ['300', 'Best (300 dots per inch, a larger file)']];
export const REDACT_DEFAULTS = { fill: 'black', dpi: '150', keepText: true, look: false, pagesFill: 'black', matchCase: false, wholeWord: false, pattern: false };
// The colour and the sharpness of the pages that are changed, and whether the words that are not covered stay findable.
export function redactOptions(form) {
  if (!REDACT_FILLS.some(([key]) => key === form.fill)) return { error: 'This color is not known.' };
  if (!REDACT_DPI.some(([key]) => key === String(form.dpi))) return { error: 'This sharpness is not known.' };
  return { options: { fill: form.fill, dpi: Number(form.dpi), keepText: !!form.keepText } };
}
// Which pages to cover completely, and in which color.
export function redactPagesOptions(form) {
  const pages = String(form.pages ?? '').trim();
  if (!pages || pages.toLowerCase() === 'all') return { error: pages ? 'Covering every page would leave nothing. Say which pages to cover (for example 3, 5-7).' : 'Say which pages to cover (for example 3, 5-7).' };
  const checked = pageList(pages, 99999); if (checked.error) return { error: checked.error };
  if (!REDACT_FILLS.some(([key]) => key === form.fill)) return { error: 'This color is not known.' };
  return { options: { pages, fill: form.fill } };
}
export const PROPERTY_FIELDS = [['title', 'Title'], ['author', 'Author'], ['subject', 'Subject'], ['keywords', 'Keywords'], ['creator', 'Created With (creator)'], ['producer', 'Made Into a PDF By (producer)']];
// current: the values the PDF has now; form: what the boxes say. Only the properties that were changed are handed on (an emptied box takes the property away).
export function propertiesOptions(current, form) {
  const options = { keepXmp: !!form.keepXmp }, changed = [];
  for (const [key] of PROPERTY_FIELDS) {
    const now = String(current?.[key] ?? '').trim(), wanted = String(form[key] ?? '').trim();
    if (wanted !== now) { if (wanted.length > (key === 'keywords' ? 4000 : key === 'subject' ? 2000 : 1000)) return { error: 'The ' + key + ' is too long.' }; options[key] = wanted; changed.push(key); }
  }
  if (!changed.length) return { error: 'Change at least one property first.' };
  return { options };
}
export const SANITIZE_KINDS = [
  ['metadata', 'The Details of the PDF (title, author, program, dates, XMP)', true],
  ['attachments', 'Attached Files', true],
  ['comments', 'Comments and Marks (notes, highlights, stamps, media)', true],
  ['links-actions-scripts', 'Links, Actions and Scripts (they stop working)', true],
  ['private-data', 'Private Data of the Programs That Made the PDF', true],
  ['bookmarks', 'Bookmarks', false],
  ['form-fields', 'Form Fields, With What Was Typed in Them', false],
];
export function sanitizeOptions(checked) {
  const kinds = SANITIZE_KINDS.map(([key]) => key).filter(key => checked[key]);
  return kinds.length ? { options: { kinds } } : { error: 'Choose at least one kind of hidden information to take out.' };
}
// ---- Edit PDF: Extract, Organize, Combine and the marks on pages
export const EXTRACT_MODES = [['one', 'One PDF With These Pages'], ['each', 'A PDF for Each Page'], ['every', 'A PDF for Every … Pages']];
export function extractOptions(form) {
  const mode = EXTRACT_MODES.some(([key]) => key === form.mode) ? form.mode : null; if (!mode) return { error: 'This way of extracting is not known.' };
  const pages = String(form.pages ?? '').trim(), checked = pages ? pageList(pages, 99999) : { pages: [0] }; if (checked.error) return { error: checked.error };
  if (mode === 'every') { const every = Number(String(form.every ?? '').trim()); if (!Number.isInteger(every) || every < 1 || every > 20000) return { error: 'Give how many pages go into each PDF (a whole number, 1 or more).' }; return { options: { mode, pages, every } }; }
  return { options: { mode, pages } };
}
// The arrangement of Organize: [{ from, turn }] in the new order
export const identityArrangement = total => Array.from({ length: total }, (_, i) => ({ from: i + 1, turn: 0 }));
export function arrangementChanged(list, total) { return !(Array.isArray(list) && list.length === total && list.every((item, i) => item.from === i + 1 && !item.turn)); }
export function organizeOptions(list, total) {
  if (!Array.isArray(list) || !list.length) return { error: 'The new order has no page in it. Put the pages back or leave one.' };
  if (!arrangementChanged(list, total)) return { error: 'The pages are in the order they already have. Change something first.' };
  return { options: { arrangement: list.map(item => ({ from: item.from, turn: item.turn || 0 })) } };
}
export function combineOptions(files) {
  if (!Array.isArray(files) || files.length < 2) return { error: 'Choose at least two PDFs to put together.' };
  for (const file of files) { const checked = file.pages && String(file.pages).trim() ? pageList(String(file.pages), 99999) : { pages: [0] }; if (checked.error) return { error: '"' + file.name + '": ' + checked.error }; }
  return { options: { parts: files.map(file => ({ token: file.token, pages: String(file.pages || '').trim() })) } };
}
export const MARK_COLORS = [['black', 'Black'], ['gray', 'Gray'], ['silver', 'Silver'], ['red', 'Red'], ['blue', 'Blue'], ['green', 'Green']];
export const BACKGROUND_COLORS = [['cream', 'Cream'], ['lightgray', 'Light Gray'], ['lightblue', 'Light Blue'], ['lightyellow', 'Light Yellow'], ['white', 'White'], ['gray', 'Gray'], ['black', 'Black']];
export const MARK_FONTS = [['helvetica', 'Sans-Serif'], ['helvetica-bold', 'Sans-Serif Bold'], ['times', 'Serif'], ['times-bold', 'Serif Bold'], ['courier', 'Monospace'], ['courier-bold', 'Monospace Bold']];
export const MARK_POSITIONS = [['bottom-right', 'Bottom, Right'], ['bottom-center', 'Bottom, Center'], ['bottom-left', 'Bottom, Left'], ['top-right', 'Top, Right'], ['top-center', 'Top, Center'], ['top-left', 'Top, Left']];
export const TEXT_ALIGNS = [['left', 'Left'], ['center', 'Center'], ['right', 'Right']], LINK_TARGETS = [['url', 'A Web Address or an Email Address'], ['page', 'A Page of This PDF']];
export const MARK_MODES = [['add', 'Add'], ['update', 'Update One That Is There'], ['remove', 'Remove']];
export const WATERMARK_POSITIONS = [['center', 'In the Middle'], ['tile', 'All Over the Page']], WATERMARK_LAYERS = [['over', 'Over the Page'], ['behind', 'Behind the Page']], BACKGROUND_FITS = [['fit', 'Whole Picture, in the Middle'], ['stretch', 'Stretched to the Page']];
// Each family: the fields of its form (id suffix -> option name, kind), and its defaults.
export const MARK_FAMILIES = {
  headerfooter: { noun: 'header or footer', fields: [['headerLeft', 'text'], ['headerCenter', 'text'], ['headerRight', 'text'], ['footerLeft', 'text'], ['footerCenter', 'text'], ['footerRight', 'text'], ['size', 'text'], ['margin', 'text'], ['color', 'select'], ['font', 'select'], ['pages', 'text'], ['skipFirst', 'check']], defaults: { size: '10', margin: '12', color: 'black', font: 'helvetica', pages: '', skipFirst: false, footerCenter: 'Page {page} of {pages}' } },
  watermark: { noun: 'watermark', fields: [['text', 'text'], ['size', 'text'], ['angle', 'text'], ['opacity', 'text'], ['scale', 'text'], ['position', 'select'], ['layer', 'select'], ['color', 'select'], ['font', 'select'], ['pages', 'text'], ['skipFirst', 'check']], defaults: { text: 'CONFIDENTIAL', size: '60', angle: '45', opacity: '30', scale: '50', position: 'center', layer: 'over', color: 'gray', font: 'helvetica-bold', pages: '', skipFirst: false } },
  background: { noun: 'background', fields: [['color', 'select'], ['fit', 'select'], ['opacity', 'text'], ['pages', 'text'], ['skipFirst', 'check']], defaults: { color: 'cream', fit: 'fit', opacity: '100', pages: '', skipFirst: false } },
  text: { noun: 'text', modes: ['add', 'remove'], fields: [['text', 'text'], ['font', 'select'], ['size', 'text'], ['color', 'select'], ['align', 'select'], ['opacity', 'text']], defaults: { text: '', font: 'helvetica', size: '', color: 'black', align: 'left', opacity: '100' } },
  image: { noun: 'picture', modes: ['add', 'remove'], fields: [['opacity', 'text']], defaults: { opacity: '100' } },
  bates: { noun: 'Bates number', fields: [['prefix', 'text'], ['start', 'text'], ['digits', 'text'], ['suffix', 'text'], ['position', 'select'], ['size', 'text'], ['margin', 'text'], ['color', 'select'], ['font', 'select'], ['pages', 'text'], ['skipFirst', 'check']], defaults: { prefix: 'DOC-', start: '1', digits: '6', suffix: '', position: 'bottom-right', size: '10', margin: '12', color: 'black', font: 'helvetica', pages: '', skipFirst: false } },
};
// The options a mark form hands to the program: mode, the id of the mark to change or take out, the fields (a picture by its token). Checked here for what can be told at once; the program checks the rest.
export function markOptions(family, form) {
  const spec = MARK_FAMILIES[family]; if (!spec) return { error: 'This kind of mark is not known.' };
  const mode = MARK_MODES.some(([key]) => key === form.mode) ? form.mode : 'add';
  if (mode === 'remove') { if (!form.id) return { error: 'Choose what to take out.' }; return { options: { mode, id: form.id } }; }
  if (mode === 'update' && !form.id) return { error: 'Choose the ' + spec.noun + ' to change.' };
  const options = { mode }; if (mode === 'update') options.id = form.id;
  for (const [key, kind] of spec.fields) { const value = form.values?.[key]; options[key] = kind === 'check' ? !!value : String(value ?? ''); }
  if (form.imageToken) options.imageToken = form.imageToken;
  if ((family === 'text' || family === 'image') && mode === 'add') {
    if (!Array.isArray(form.boxes) || !form.boxes.length) return { error: 'Choose the places first: press Choose the Places and draw a box on a page for each.' };
    options.boxes = form.boxes; if (family === 'text' && !String(options.text).trim()) return { error: 'Type the text.' }; if (family === 'image' && !options.imageToken) return { error: 'Choose a picture first.' };
  }
  if (family === 'headerfooter' && !['headerLeft', 'headerCenter', 'headerRight', 'footerLeft', 'footerCenter', 'footerRight'].some(key => String(options[key]).trim())) return { error: 'Type a text for the header or the footer.' };
  if (family === 'watermark' && !String(options.text).trim() && !options.imageToken) return { error: 'Type the text of the watermark or choose a picture.' };
  if (family === 'watermark' && String(options.text).trim() && options.imageToken) return { error: 'Use a text or a picture for one watermark, not both. Take the picture away or empty the text.' };
  if (family === 'watermark' && options.imageToken) options.text = '';
  if (family === 'background' && options.imageToken) options.color = '';
  if (options.pages !== undefined && String(options.pages).trim()) { const checked = pageList(options.pages, 99999); if (checked.error) return { error: checked.error }; }
  return { options };
}
// Link: where the places go (a web address or a page) and the places drawn
export function linkOptions(form) {
  if (!Array.isArray(form.boxes) || !form.boxes.length) return { error: 'Choose the places first: press Choose the Places and draw a box on a page for each.' };
  if (form.target === 'page') { const page = Number(String(form.page ?? '').trim()); if (!Number.isInteger(page) || page < 1) return { error: 'Give the page the link goes to (a whole number from 1).' }; return { options: { target: 'page', page, boxes: form.boxes } }; }
  const url = String(form.url ?? '').trim(); if (!url) return { error: 'Type the address the link goes to.' }; return { options: { target: 'url', url, boxes: form.boxes } };
}
// The places drawn (Map page -> boxes) as the list the program takes
export function placeList(boxes) { const out = []; for (const [page, rects] of boxes) for (const rect of rects) out.push({ page, rect: rect.map(value => Math.round(value * 100) / 100) }); return out; }
