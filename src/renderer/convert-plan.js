// What the Convert tab (Settings) shows and decides, apart from the page itself: which formats can be converted from and to, the options a conversion has, names and sizes in words, how big a page of a PDF is made, and how a run is summed up.
// Everything here is plain functions on plain values, so that it can be tested without a page.

// The formats to convert from, in the order they first appear in the list of conversions, and the formats each can be converted to.
export function fromFormats(conversions) { return [...new Set(conversions.map(entry => entry.from))]; }
export function toFormats(conversions, from) { return conversions.filter(entry => entry.from === from).map(entry => entry.to); }
export function findConversion(conversions, from, to) { return conversions.find(entry => entry.from === from && entry.to === to) || null; }

// "to" words: what the menus say for the target formats (the formats table names the sources).
const TARGET_LABELS = { doc: 'Word 97-2003 (.doc)', docx: 'Word (.docx)', epub: 'EPUB (.epub)', kepub: 'KEPUB (Kobo)', mobi: 'MOBI (.mobi)', pdf: 'PDF (.pdf)', cbz: 'Comic archive (.cbz)', images: 'Pictures in a folder' };
export const targetLabel = (formats, id) => TARGET_LABELS[id] || (formats[id] && formats[id].label) || id;
export const sourceLabel = (formats, id) => (formats[id] && formats[id].label) || id;

// The arrow between the two menus says which way a conversion goes. Pointing right, the menu on the left holds the format to convert from; pointing left, the menu on the right does, and the one on the left holds the format to convert to.
// Every conversion has its reverse (EPUB to Word and Word to EPUB, PDF to pictures and pictures to PDF...), so turning the arrow keeps what both menus show and only changes which of them is the source.
export const targetFormats = conversions => [...new Set(conversions.map(entry => entry.to))];
export const sourceFormats = (conversions, to) => conversions.filter(entry => entry.to === to).map(entry => entry.from);
export const hasReverse = (conversions, entry) => !!findConversion(conversions, entry.to, entry.from);
export const inFormatOrder = (ids, formats) => { const order = Object.keys(formats); return [...ids].sort((a, b) => order.indexOf(a) - order.indexOf(b)); };
export function directionOf(reversed) {
  return reversed
    ? { arrow: '←', left: 'Convert to', right: 'Convert from', label: 'The conversion goes from the format on the right to the one on the left. Click to turn it round.' }
    : { arrow: '→', left: 'Convert from', right: 'Convert to', label: 'The conversion goes from the format on the left to the one on the right. Click to turn it round.' };
}

export function sizeText(bytes) {
  const n = Number(bytes) || 0;
  if (n >= 1024 ** 3) return (n / 1024 ** 3).toFixed(1) + ' GB';
  if (n >= 1024 ** 2) return (n / 1024 ** 2).toFixed(1) + ' MB';
  if (n >= 1024) return Math.round(n / 1024) + ' KB';
  return n + ' bytes';
}

// The options a conversion shows: which controls, and what each says.
export const OPTION_CONTROLS = {
  dpi: { label: 'Resolution', values: [[100, '100 dpi (small)'], [150, '150 dpi (good for reading)'], [200, '200 dpi'], [300, '300 dpi (large)']] },
  imageFormat: { label: 'Picture format', values: [['jpeg', 'JPEG (smaller files)'], ['png', 'PNG (sharper, bigger files)']] },
  pageSize: { label: 'Page size', values: [['image', 'The size of the picture'], ['a4', 'A4'], ['letter', 'Letter']] },
  combine: { label: 'Put all the pictures in one PDF', values: [[true, 'Yes'], [false, 'No']] },
  kepubName: { label: 'File name', values: [['kepub.epub', 'name.kepub.epub (what Kobo readers expect)'], ['kepub', 'name.kepub']] },
};
export const optionNames = conversion => [...(conversion.options || []), ...(conversion.to === 'kepub' ? ['kepubName'] : [])];

// The size of the picture made of a PDF page: the page is at 72 points to the inch; the picture is made at `dpi` and never larger than maxSide pixels on a side or maxPixels in all.
export function pagePicture(widthPoints, heightPoints, dpi, { maxSide = 8000, maxPixels = 48e6 } = {}) {
  const width = Math.max(1, Number(widthPoints) || 1), height = Math.max(1, Number(heightPoints) || 1);
  let scale = (Number(dpi) || 150) / 72;
  scale = Math.min(scale, maxSide / width, maxSide / height, Math.sqrt(maxPixels / (width * height)));
  return { scale, width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

// A name for a file that does not fit its row: the beginning and the end are kept.
export function shortName(name, limit = 60) {
  const text = String(name);
  if (text.length <= limit) return text;
  const keep = limit - 1, head = Math.ceil(keep * 0.6), tail = keep - head;
  return text.slice(0, head) + '…' + text.slice(text.length - tail);
}

// What a run says at its end: "3 converted", "2 converted, 1 failed", "Stopped after 2 of 5".
export function summary(rows, { cancelled = false } = {}) {
  const done = rows.filter(row => row.state === 'done').length, failed = rows.filter(row => row.state === 'error').length, waiting = rows.filter(row => row.state === '' || row.state === 'working').length;
  if (cancelled) return 'Stopped' + (done ? ' after ' + done + ' of ' + rows.length : '') + '. What was converted before is kept.';
  if (!done && !failed) return '';
  const parts = [];
  if (done) parts.push(done + ' converted');
  if (failed) parts.push(failed + ' failed');
  if (waiting) parts.push(waiting + ' not done');
  return parts.join(', ') + '.';
}

// Pictures that are chosen are made into pages in the order of their names ("page2" before "page10"); this is the order a list is shown in.
export const naturalCompare = (a, b) => String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: 'base' });

// The kind of a picture from its first bytes, as a file extension and a type ('' when it is none that a MOBI holds).
export function pictureKind(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8) return { ext: 'jpg', type: 'image/jpeg' };
  if (b.length > 7 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { ext: 'png', type: 'image/png' };
  if (b.length > 5 && b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x38) return { ext: 'gif', type: 'image/gif' };
  if (b.length > 11 && String.fromCharCode(b[0], b[1], b[2], b[3]) === 'RIFF' && String.fromCharCode(b[8], b[9], b[10], b[11]) === 'WEBP') return { ext: 'webp', type: 'image/webp' };
  if (b.length > 1 && b[0] === 0x42 && b[1] === 0x4d) return { ext: 'bmp', type: 'image/bmp' };
  return null;
}

// What a conversion said on the side (the notes of its rows: a book that had a damaged chapter, equations that could not be kept...), one line each as "name: note", at most `limit` lines.
export function notesText(rows, limit = 5) {
  const lines = [];
  for (const row of rows) if (row.state === 'done') for (const note of row.notes || []) lines.push(shortName(row.name, 40) + ': ' + note);
  return lines.length > limit ? [...lines.slice(0, limit), '... and ' + (lines.length - limit) + ' more notes.'] : lines;
}

// A picture is made to go into a PDF only up to this many pixels (the program refuses a PNG with transparency that is larger: its colours and alpha are held in memory while they are written).
export const MAX_PICTURE_PIXELS = 48e6;

// How the text of a MOBI is protected, from the PalmDOC header (the start of the file is enough: 16 KB): 0 not at all, 1 old Mobipocket, 2 Mobipocket or Kindle (DRM); 0 as well when the file is none that can be told.
export function mobiEncryption(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length < 90) return 0;
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength), type = String.fromCharCode(...b.subarray(60, 68));
  if (type !== 'BOOKMOBI' && type !== 'TEXtREAd') return 0;
  const records = view.getUint16(76), first = view.getUint32(78);
  if (!records || first + 14 > b.length) return 0;
  return view.getUint16(first + 12);
}