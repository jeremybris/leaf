'use strict';
// The marks put on pages: header and footer, watermark, background, Bates numbers. Each is made of marks tagged with the PDF Tools engine (stamp.cjs), one for each page, all with the same id and with the choices they were made from,
// so that they can be listed, changed (Update) and taken out (Remove) later without reading the page. Every mark is an Artifact (a screen reader skips it).
const crypto = require('node:crypto');
const C = require('@cantoo/pdf-lib');
const stamp = require('./stamp.cjs');
const { parseRange } = require('./ranges.cjs');
const N = C.PDFName.of, MM = 72 / 25.4;

class MarkError extends Error { constructor(message) { super(message); this.name = 'ServiceError'; this.code = 'bad'; } }
const FAMILIES = {
  headerfooter: { kinds: ['HeaderFooter'], noun: 'header or footer' },
  watermark: { kinds: ['Watermark', 'Watermark-behind'], noun: 'watermark' },
  background: { kinds: ['Background'], noun: 'background' },
  bates: { kinds: ['Bates'], noun: 'Bates number' },
  text: { kinds: ['Text'], noun: 'text', noUpdate: true },
  image: { kinds: ['Image'], noun: 'picture', noUpdate: true },
};
const COLORS = { black: [0, 0, 0], gray: [0.35, 0.35, 0.35], silver: [0.75, 0.75, 0.75], red: [0.75, 0.1, 0.1], blue: [0.1, 0.2, 0.7], green: [0.1, 0.5, 0.25], white: [1, 1, 1], cream: [0.99, 0.97, 0.9], lightgray: [0.93, 0.93, 0.93], lightblue: [0.9, 0.94, 0.99], lightyellow: [1, 0.98, 0.8] };
const FONTS = { helvetica: 'Helvetica', 'helvetica-bold': 'HelveticaBold', times: 'TimesRoman', 'times-bold': 'TimesRomanBold', courier: 'Courier', 'courier-bold': 'CourierBold' };
const POSITIONS = ['bottom-center', 'bottom-left', 'bottom-right', 'top-center', 'top-left', 'top-right'];
const num = stamp.num, round3 = value => Math.round(value * 1000) / 1000;
const hex = (id, length = 8) => String(id).replace(/[^0-9a-f]/gi, '').slice(0, length) || 'x';

function number(value, name, min, max, fallback) {
  if (value === undefined || value === null || String(value).trim() === '') { if (fallback !== undefined) return fallback; throw new MarkError('Give the ' + name + '.'); }
  const n = Number(String(value).trim().replace(',', '.'));
  if (!Number.isFinite(n) || n < min || n > max) throw new MarkError('The ' + name + ' must be a number from ' + min + ' to ' + max + '.');
  return n;
}
const colorOf = name => { const color = COLORS[name || 'black']; if (!color) throw new MarkError('This color is not known.'); return color; };
const colorOps = (rgb, op = 'rg') => rgb.map(num).join(' ') + ' ' + op;
async function fontOf(doc, key) { const name = FONTS[key || 'helvetica']; if (!name) throw new MarkError('This font is not known.'); return doc.embedFont(C.StandardFonts[name]); }
// A text the font can write: what it cannot is a question mark. Returns { hex: the text as the font writes it, width at 1 point, text }
function writable(font, raw) {
  const set = new Set(font.getCharacterSet()), text = [...String(raw)].map(ch => (set.has(ch.codePointAt(0)) ? ch : '?')).join('');
  return { text, hex: font.encodeText(text).toString(), width: size => font.widthOfTextAtSize(text, size), changed: text !== String(raw) };
}
const expand = (template, values) => String(template).replace(/\{(page|pages|date|title|file)\}/gi, (all, key) => String(values[key.toLowerCase()] ?? ''));

// the pages a mark goes on: the range, each page once, not the first when asked
function chosenPages(doc, options, listing) {
  if (listing && listing.declared > 0 && listing.declared !== listing.listed) throw new MarkError('The list of pages in this PDF is damaged (it says ' + listing.declared + ' pages, ' + listing.listed + ' can be read), so the marks would not match the pages you see. Repair the PDF first.');
  const pages = doc.getPages(), firsts = stamp.firstOccurrences(pages), chosen = parseRange(options.pages, pages.length).filter(index => firsts.has(index) && !(options.skipFirst && index === 0));
  if (!chosen.length) throw new MarkError('No page is left to mark.');
  return { pages, chosen };
}
// where an image of a kind that pdf-lib knows is turned into an image of the PDF
async function embedPicture(doc, raw) {
  const bytes = Buffer.isBuffer(raw) ? raw : Buffer.from(raw || []);
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes.subarray(1, 4).toString('latin1') === 'PNG') { try { return await doc.embedPng(bytes); } catch { throw new MarkError('This picture cannot be read. It may be damaged.'); } }
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8) { try { return await doc.embedJpg(bytes); } catch { throw new MarkError('This picture cannot be read. It may be damaged.'); } }
  throw new MarkError('Only a PNG or a JPEG picture can be used here.');
}
const nameOf = (prefix, id) => prefix + hex(id);

// ---- the lists of what is on a PDF
function labelOf(family, meta) {
  const m = meta || {};
  if (family === 'headerfooter') { const first = ['headerLeft', 'headerCenter', 'headerRight', 'footerLeft', 'footerCenter', 'footerRight'].map(key => m[key]).find(Boolean); return first ? '"' + String(first).slice(0, 30) + '"' : 'Header and Footer'; }
  if (family === 'watermark') return m.text ? '"' + String(m.text).slice(0, 30) + '"' : (m.imageName ? 'Picture ' + m.imageName : 'Picture');
  if (family === 'text') return m.text ? '"' + String(m.text).replace(/\s+/g, ' ').slice(0, 30) + '"' : 'Text';
  if (family === 'image') return m.imageName ? 'Picture ' + m.imageName : 'Picture';
  if (family === 'background') return m.imageName ? 'Picture ' + m.imageName : (m.color ? 'Color ' + m.color : 'Background');
  return (m.prefix || '') + String(m.start ?? '').padStart(Number(m.digits) || 0, '0') + (m.suffix || '') + ' …';
}
function listGroups(doc, family) {
  const spec = FAMILIES[family]; if (!spec) throw new MarkError('This kind of mark is not known.');
  const groups = new Map(), seen = new Set();
  doc.getPages().forEach((page, index) => {
    if (seen.has(String(page.ref))) return; seen.add(String(page.ref));
    for (const mark of stamp.detailedMarks(doc, page)) if (spec.kinds.includes(mark.kind)) { const group = groups.get(mark.id) || { id: mark.id, kind: mark.kind, meta: mark.meta, pages: [] }; group.pages.push(index + 1); groups.set(mark.id, group); }
  });
  return [...groups.values()].map(group => ({ id: group.id, label: labelOf(family, group.meta), pages: group.pages.length, options: group.meta || {}, where: group.pages.length > 6 ? group.pages.slice(0, 5).join(', ') + ' …' : group.pages.join(', ') }));
}

// ---- the four kinds
// Header and footer: up to three texts in the header and three in the footer.
const HF_KEYS = ['headerLeft', 'headerCenter', 'headerRight', 'footerLeft', 'footerCenter', 'footerRight'];
async function headerFooter(doc, options, listing, helpers, id) {
  const texts = {}; for (const key of HF_KEYS) { const text = String(options[key] ?? '').replace(/[\r\n\t\f\v]+/g, ' ').trim(); if (text.length > 200) throw new MarkError('A text is too long (200 letters at most).'); if (text) texts[key] = text; }
  if (!Object.keys(texts).length) throw new MarkError('Type a text for the header or the footer.');
  const size = number(options.size, 'size of the letters', 4, 72, 10), margin = number(options.margin, 'distance from the edge', 0, 100, 12) * MM, color = colorOf(options.color), font = await fontOf(doc, options.font), { pages, chosen } = chosenPages(doc, options, listing);
  const meta = { ...texts, size, margin: round3(margin / MM), color: options.color || 'black', font: options.font || 'helvetica', pages: String(options.pages || ''), skipFirst: !!options.skipFirst }, fname = nameOf('LeafH', id); let changed = false;
  const total = pages.length, title = doc.getTitle() || '', file = helpers?.sourceName || '', date = new Date().toISOString().slice(0, 10);
  for (const index of chosen) {
    const page = pages[index], info = stamp.displayInfo(page), unit = stamp.unitOf(page), fontSize = size / unit, edge = margin / unit; let body = colorOps(color) + '\n', footer = false;
    for (const key of HF_KEYS) {
      if (!texts[key]) continue;
      const w = writable(font, expand(texts[key], { page: index + 1, pages: total, date, title, file })); changed = changed || w.changed;
      const width = w.width(fontSize), side = key.replace(/^(header|footer)/, ''), isFooter = key.startsWith('footer'); footer = footer || isFooter;
      const x = side === 'Left' ? edge : side === 'Right' ? info.w - edge - width : (info.w - width) / 2, y = isFooter ? edge : info.h - edge - fontSize * 0.72;
      body += `BT /${fname} ${num(fontSize)} Tf ${num(x)} ${num(y)} Td ${w.hex} Tj ET\n`;
    }
    stamp.addMark(doc, page, { kind: 'HeaderFooter', id, body, subtype: footer ? 'Footer' : 'Header', resources: { Font: { [fname]: font.ref } }, meta });
  }
  return { marked: chosen.length, notes: changed ? ['Letters that the standard font cannot write were put as question marks.'] : [] };
}

// Watermark: a text or a picture, over or behind the page, turned, in the middle or all over.
async function watermark(doc, options, listing, helpers, id) {
  const text = String(options.text ?? '').replace(/[\r\n\t\f\v]+/g, ' ').trim(); if (text.length > 100) throw new MarkError('The text is too long (100 letters at most).');
  const hasImage = !!options.imageToken; if (!text && !hasImage) throw new MarkError('Type the text of the watermark or choose a picture.');
  if (text && hasImage) throw new MarkError('Use a text or a picture for one watermark, not both.');
  const opacity = number(options.opacity, 'opacity', 5, 100, 30) / 100, angle = number(options.angle, 'angle', -180, 180, 45), where = options.position === 'tile' ? 'tile' : 'center', layer = options.layer === 'behind' ? 'behind' : 'over';
  const { pages, chosen } = chosenPages(doc, options, listing), gs = nameOf('LeafG', id), meta = { text, size: 0, color: options.color || 'gray', opacity: round3(opacity * 100), angle, position: where, layer, font: options.font || 'helvetica-bold', pages: String(options.pages || ''), skipFirst: !!options.skipFirst };
  let font = null, color = null, size = 0, picture = null, scale = 0, changed = false;
  if (text) { size = number(options.size, 'size of the letters', 8, 400, 60); meta.size = size; color = colorOf(options.color || 'gray'); font = await fontOf(doc, options.font || 'helvetica-bold'); }
  else { const file = await helpers.readToken(options.imageToken); picture = await embedPicture(doc, file.raw); scale = number(options.scale, 'size of the picture (percent of the page width)', 5, 100, 50); meta.scale = scale; meta.imageName = file.name; }
  const kind = layer === 'behind' ? 'Watermark-behind' : 'Watermark', resources = {}, writtenText = text ? writable(font, text) : null; changed = !!writtenText?.changed;
  const iname = nameOf('LeafI', id), fname = nameOf('LeafW', id);
  for (const index of chosen) {
    const page = pages[index], info = stamp.displayInfo(page), unit = stamp.unitOf(page), rad = angle * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad), cx = info.w / 2, cy = info.h / 2;
    let body = `/${gs} gs\nq ${[cos, sin, -sin, cos, cx, cy].map(num).join(' ')} cm\n`;
    const drawAt = (x, y) => {
      if (text) { const fs = size / unit; return `${colorOps(color)} BT /${fname} ${num(fs)} Tf ${num(x - writtenText.width(fs) / 2)} ${num(y - fs * 0.3)} Td ${writtenText.hex} Tj ET\n`; }
      const w = info.w * scale / 100, h = w * picture.height / picture.width; return `q ${num(w)} 0 0 ${num(h)} ${num(x - w / 2)} ${num(y - h / 2)} cm /${iname} Do Q\n`;
    };
    if (where === 'center') body += drawAt(0, 0);
    else {
      const unitW = text ? writtenText.width(size / unit) : info.w * scale / 100, unitH = text ? size / unit : info.w * scale / 100 * picture.height / picture.width, reach = Math.hypot(info.w, info.h) / 2 + unitW; let stepX = unitW * 1.5 + 20, stepY = unitH * 3, count = 0, row = 0;
      const cells = (2 * reach / stepX + 1) * (2 * reach / stepY + 1); if (cells > 800) { const k = Math.sqrt(cells / 800); stepX *= k; stepY *= k; }   // (a small text on a large page: fewer, wider steps, never a page that is only marked in its lower half)
      for (let y = -reach; y <= reach && count < 2000; y += stepY, row++) for (let x = -reach + (row % 2 ? stepX / 2 : 0); x <= reach && count < 2000; x += stepX, count++) body += drawAt(x, y);
    }
    body += 'Q';
    const res = { ExtGState: { [gs]: doc.context.obj({ Type: 'ExtGState', ca: opacity, CA: opacity }) } }; if (text) res.Font = { [fname]: font.ref }; else res.XObject = { [iname]: picture.ref };
    Object.assign(resources, res);
    stamp.addMark(doc, page, { kind, id, body, subtype: 'Watermark', behind: layer === 'behind', resources: res, meta });
  }
  return { marked: chosen.length, notes: changed ? ['Letters that the standard font cannot write were put as question marks.'] : [] };
}

// Background: one color, or a picture, behind the content of the page.
async function background(doc, options, listing, helpers, id) {
  const hasImage = !!options.imageToken, opacity = number(options.opacity, 'opacity', 5, 100, 100) / 100, { pages, chosen } = chosenPages(doc, options, listing), gs = nameOf('LeafG', id), iname = nameOf('LeafI', id);
  const meta = { color: hasImage ? '' : (options.color || 'cream'), opacity: round3(opacity * 100), fit: options.fit === 'stretch' ? 'stretch' : 'fit', pages: String(options.pages || ''), skipFirst: !!options.skipFirst };
  let color = null, picture = null; if (hasImage) { const file = await helpers.readToken(options.imageToken); picture = await embedPicture(doc, file.raw); meta.imageName = file.name; } else color = colorOf(options.color || 'cream');
  for (const index of chosen) {
    const page = pages[index], info = stamp.displayInfo(page); let body = `/${gs} gs\n`;
    if (color) body += `${colorOps(color)} 0 0 ${num(info.w)} ${num(info.h)} re f`;
    else {
      let w = info.w, h = info.h; if (meta.fit === 'fit') { const k = Math.min(info.w / picture.width, info.h / picture.height); w = picture.width * k; h = picture.height * k; }
      body += `q ${num(w)} 0 0 ${num(h)} ${num((info.w - w) / 2)} ${num((info.h - h) / 2)} cm /${iname} Do Q`;
    }
    const res = { ExtGState: { [gs]: doc.context.obj({ Type: 'ExtGState', ca: opacity, CA: opacity }) } }; if (picture) res.XObject = { [iname]: picture.ref };
    stamp.addMark(doc, page, { kind: 'Background', id, body, subtype: 'Background', behind: true, resources: res, meta });
  }
  return { marked: chosen.length, notes: [] };
}

// Bates numbers: a prefix, a number that counts up with leading zeros, a suffix, at one of six places.
async function bates(doc, options, listing, helpers, id) {
  const prefix = String(options.prefix ?? '').replace(/[\r\n\t\f\v]+/g, ' ').trim(), suffix = String(options.suffix ?? '').replace(/[\r\n\t\f\v]+/g, ' ').trim();
  if (prefix.length > 40 || suffix.length > 40) throw new MarkError('The prefix and the suffix are 40 letters at most.');
  const start = Math.round(number(options.start, 'first number', 0, 999999999, 1)), digits = Math.round(number(options.digits, 'number of digits', 1, 12, 6)), size = number(options.size, 'size of the letters', 4, 72, 10), margin = number(options.margin, 'distance from the edge', 0, 100, 12) * MM;
  const position = options.position || 'bottom-right'; if (!POSITIONS.includes(position)) throw new MarkError('This place for the numbers is not known.');
  const color = colorOf(options.color), font = await fontOf(doc, options.font || 'helvetica'), { pages, chosen } = chosenPages(doc, options, listing), fname = nameOf('LeafB', id);
  if (String(start + chosen.length - 1).length > digits) throw new MarkError('The numbers will not fit in ' + digits + ' digits.');
  const meta = { prefix, suffix, start, digits, size, margin: round3(margin / MM), position, color: options.color || 'black', font: options.font || 'helvetica', pages: String(options.pages || ''), skipFirst: !!options.skipFirst }, [vertical, horizontal] = position.split('-'); let changed = false;
  chosen.forEach((index, order) => {
    const page = pages[index], info = stamp.displayInfo(page), unit = stamp.unitOf(page), fontSize = size / unit, edge = margin / unit, w = writable(font, prefix + String(start + order).padStart(digits, '0') + suffix); changed = changed || w.changed;
    const width = w.width(fontSize), x = horizontal === 'left' ? edge : horizontal === 'right' ? info.w - edge - width : (info.w - width) / 2, y = vertical === 'bottom' ? edge : info.h - edge - fontSize * 0.72;
    stamp.addMark(doc, page, { kind: 'Bates', id, body: `${colorOps(color)}\nBT /${fname} ${num(fontSize)} Tf ${num(x)} ${num(y)} Td ${w.hex} Tj ET`, subtype: vertical === 'bottom' ? 'Footer' : 'Header', resources: { Font: { [fname]: font.ref } }, meta });
  });
  return { marked: chosen.length, notes: changed ? ['Letters that the standard font cannot write were put as question marks.'] : [] };
}
// ---- Text and pictures put in places the person drew on the pages: options.boxes [{ page (from 0), rect: [x0, y0, x1, y1] in the pixels of the page as it is shown, from the top left }]
function placesOf(doc, options, listing) {
  if (listing && listing.declared > 0 && listing.declared !== listing.listed) throw new MarkError('The list of pages in this PDF is damaged (it says ' + listing.declared + ' pages, ' + listing.listed + ' can be read), so the places would not match the pages you see. Repair the PDF first.');
  const list = options.boxes; if (!Array.isArray(list) || !list.length) throw new MarkError('Choose the places first.'); if (list.length > 500) throw new MarkError('Too many places (500 at most).');
  const pages = doc.getPages(), byPage = new Map(), seen = new Map();
  for (const box of list) {
    const index = Math.round(Number(box?.page)), r = box?.rect; if (!Number.isInteger(index) || index < 0 || index >= pages.length || !Array.isArray(r) || r.length !== 4 || !r.every(Number.isFinite)) throw new MarkError('A place is not valid.');
    const key = String(pages[index].ref), at = seen.has(key) ? seen.get(key) : index; seen.set(key, at);   // (a page named twice in the page tree is one page)
    const info = stamp.displayInfo(pages[at]), x0 = Math.max(0, Math.min(r[0], r[2])), x1 = Math.min(info.w, Math.max(r[0], r[2])), top = Math.max(0, Math.min(r[1], r[3])), bottom = Math.min(info.h, Math.max(r[1], r[3]));
    if (x1 - x0 < 2 || bottom - top < 2) throw new MarkError('A place is too small (it must be at least 2 points each way and on the page).');
    if (!byPage.has(at)) byPage.set(at, []); byPage.get(at).push({ x0, y0: info.h - bottom, x1, y1: info.h - top });   // (display space: from the bottom left)
  }
  return { pages, byPage, count: list.length };
}
// A text broken into lines that fit a width
function wrapText(font, text, size, width) {
  const lines = [];
  for (const paragraph of text.split('\n')) {
    if (!paragraph.trim()) { lines.push(''); continue; }
    let line = '';
    for (const word of paragraph.split(/\s+/)) {
      if (!word) continue;
      const trial = line ? line + ' ' + word : word; if (font.widthOfTextAtSize(trial, size) <= width) { line = trial; continue; }
      if (line) lines.push(line); line = word;
      while (font.widthOfTextAtSize(line, size) > width && line.length > 1) { let cut = line.length - 1; while (cut > 1 && font.widthOfTextAtSize(line.slice(0, cut), size) > width) cut--; lines.push(line.slice(0, cut)); line = line.slice(cut); }
    }
    lines.push(line);
  }
  return lines;
}
async function textMark(doc, options, listing, helpers, id) {
  const font = await fontOf(doc, options.font), color = colorOf(options.color), opacity = number(options.opacity, 'opacity', 5, 100, 100) / 100, align = ['left', 'center', 'right'].includes(options.align) ? options.align : 'left';
  const raw = String(options.text ?? '').replace(/\r\n?/g, '\n').replace(/[\t\f\v\u00a0]/g, ' ').trim(); if (!raw) throw new MarkError('Type the text.'); if (raw.length > 2000) throw new MarkError('The text is too long (2,000 letters at most).');
  const set = new Set(font.getCharacterSet()), text = [...raw].map(ch => (ch === '\n' || set.has(ch.codePointAt(0)) ? ch : '?')).join(''), changed = text !== raw;
  const fixed = String(options.size ?? '').trim() === '' ? 0 : number(options.size, 'size of the letters', 4, 200), { pages, byPage, count } = placesOf(doc, options, listing);
  const fname = nameOf('LeafT', id), gs = nameOf('LeafG', id), meta = { text: raw, font: options.font || 'helvetica', size: fixed || '', color: options.color || 'black', align, opacity: round3(opacity * 100), places: count };
  for (const [index, boxes] of byPage) {
    let body = `/${gs} gs\n`;
    for (const box of boxes) {
      const width = box.x1 - box.x0, height = box.y1 - box.y0; let size = fixed, lines;
      if (fixed) lines = wrapText(font, text, size, width);
      else { for (size = Math.min(200, Math.floor(height)); size > 4; size--) { lines = wrapText(font, text, size, width); if (lines.length * size * 1.2 <= height) break; } if (size <= 4) { size = 4; lines = wrapText(font, text, size, width); } }
      if (lines.length * size * 1.2 > height + 0.5) throw new MarkError('The text does not fit in a place on page ' + (index + 1) + ' (it needs about ' + Math.ceil(lines.length * size * 1.2) + ' points of height and the place has ' + Math.floor(height) + '). Make the place larger, or give smaller letters.');
      body += `q ${num(box.x0)} ${num(box.y0)} ${num(width)} ${num(height)} re W n ${colorOps(color)} BT /${fname} ${num(size)} Tf\n`;
      lines.forEach((line, row) => {
        if (!line) return;
        const w = font.widthOfTextAtSize(line, size), x = align === 'center' ? box.x0 + (width - w) / 2 : align === 'right' ? box.x1 - w : box.x0, y = box.y1 - size * 0.85 - row * size * 1.2;
        body += `1 0 0 1 ${num(x)} ${num(y)} Tm ${font.encodeText(line).toString()} Tj\n`;
      });
      body += 'ET Q\n';
    }
    const res = { ExtGState: { [gs]: doc.context.obj({ Type: 'ExtGState', ca: opacity, CA: opacity }) }, Font: { [fname]: font.ref } };
    stamp.addMark(doc, pages[index], { kind: 'Text', id, body, subtype: 'Watermark', resources: res, meta });
  }
  return { marked: byPage.size, places: count, notes: changed ? ['Letters that the standard font cannot write were put as question marks.'] : [] };
}
async function imageMark(doc, options, listing, helpers, id) {
  if (!options.imageToken) throw new MarkError('Choose a picture first.');
  const opacity = number(options.opacity, 'opacity', 5, 100, 100) / 100, { pages, byPage, count } = placesOf(doc, options, listing), file = await helpers.readToken(options.imageToken), picture = await embedPicture(doc, file.raw);
  const iname = nameOf('LeafI', id), gs = nameOf('LeafG', id), meta = { imageName: file.name, opacity: round3(opacity * 100), places: count };
  for (const [index, boxes] of byPage) {
    let body = `/${gs} gs\n`;
    for (const box of boxes) { const width = box.x1 - box.x0, height = box.y1 - box.y0, k = Math.min(width / picture.width, height / picture.height), w = picture.width * k, h = picture.height * k; body += `q ${num(w)} 0 0 ${num(h)} ${num(box.x0 + (width - w) / 2)} ${num(box.y0 + (height - h) / 2)} cm /${iname} Do Q\n`; }
    const res = { ExtGState: { [gs]: doc.context.obj({ Type: 'ExtGState', ca: opacity, CA: opacity }) }, XObject: { [iname]: picture.ref } };
    stamp.addMark(doc, pages[index], { kind: 'Image', id, body, subtype: 'Watermark', resources: res, meta });
  }
  return { marked: byPage.size, places: count, notes: [] };
}
const BUILDERS = { headerfooter: headerFooter, watermark, background, bates, text: textMark, image: imageMark };

// options.mode: 'add' (a new one, with an id of its own), 'update' (the one with options.id is made again from these choices), 'remove' (options.id, or 'all')
async function applyFamily(family, doc, options = {}, listing = null, helpers = null) {
  const spec = FAMILIES[family]; if (!spec) throw new MarkError('This kind of mark is not known.');
  const mode = options.mode || 'add'; if (!['add', 'update', 'remove'].includes(mode)) throw new MarkError('This way of working is not known.');
  const forget = (pages, id) => { let count = 0; for (const page of pages) for (const kind of spec.kinds) count += stamp.removeMarks(doc, page, kind, id); return count; };
  const pages = doc.getPages(), seen = new Set(), unique = pages.filter(page => { const key = String(page.ref); if (seen.has(key)) return false; seen.add(key); return true; });
  if (mode === 'update' && spec.noUpdate) throw new MarkError('A ' + spec.noun + ' cannot be changed: take it out and add it again.');
  if (mode === 'remove') {
    const id = String(options.id || 'all'), count = forget(unique, id === 'all' ? undefined : id);
    if (!count) throw new MarkError('There is no ' + spec.noun + ' of this kind in this PDF to take out.');
    return { removed: count, mode, notes: [] };
  }
  let id;
  if (mode === 'update') {
    id = String(options.id || ''); if (!listGroups(doc, family).some(group => group.id === id)) throw new MarkError('This ' + spec.noun + ' is not in the PDF any more. Choose one from the list.');
    forget(unique, id);
  } else id = crypto.randomBytes(4).toString('hex');
  const result = await BUILDERS[family](doc, options, listing, helpers, id);
  return { ...result, mode, id };
}
module.exports = { applyFamily, listGroups, FAMILIES, COLORS, FONTS, POSITIONS, MarkError, expand, writable };
