'use strict';
// Reads a Word document (.docx) into the common document model: paragraphs with their bold, italic, underline, strike, sub- and superscript, links, headings (by style name or outline level), bulleted and numbered lists (nested), tables, pictures
// and footnotes (put at the end of the section they are in, every paragraph of them). The book is cut into sections at its top-level headings. Tracked deletions are left out, text of insertions is kept. Equations are kept as plain
// text (x^2, a/b) and the paragraphs of a text box follow the paragraph the box was anchored in; what cannot be kept (pictures in formats that cannot be shown, charts) is counted in doc.notes for the user.
const xml = require('./xml.cjs');
const { readZip } = require('./zip.cjs');
const { resolvePath } = require('./epub-read.cjs');
const { emptyDoc, sniffImage, trimRuns, hasContent, runsText, normalizeRuns } = require('./docmodel.cjs');

class DocxError extends Error { constructor(message) { super(message); this.name = 'DocxError'; } }
const local = node => xml.localName(node.name);
const attrW = (node, name) => xml.attr(node, name);
const kids = (node, name) => (node && node.children ? node.children.filter(child => child.type === 'element' && (name === undefined || local(child) === name)) : []);
const kid = (node, name) => kids(node, name)[0] || null;
const on = node => { if (!node) return undefined; const value = attrW(node, 'val'); return !(value === '0' || value === 'false' || value === 'off' || value === 'none'); };
const EMBEDDABLE = /^image\/(jpeg|png|gif|bmp|webp)$/;
// A password-protected .docx is not a ZIP file at all: Word wraps the encrypted package in an OLE2 compound file (the old .doc container) whose directory has a stream named EncryptedPackage.
const OLE_SIGNATURE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const ENCRYPTED_NAME = Buffer.from('EncryptedPackage', 'utf16le');
// Searches below a node but not inside text boxes (their content is read as paragraphs of its own).
const findOutsideBoxes = (node, name) => { for (const child of node.children || []) { if (child.type !== 'element' || local(child) === 'txbxContent') continue; if (local(child) === name) return child; const deeper = findOutsideBoxes(child, name); if (deeper) return deeper; } return null; };
const textBoxesIn = (node, found = []) => { for (const child of node.children || []) { if (child.type !== 'element') continue; if (local(child) === 'txbxContent') found.push(child); else textBoxesIn(child, found); } return found; };

// An equation (Office Math) as plain text: its pieces of text, with fractions, powers, roots, sums and brackets written the way they would be typed (a/b, x^2, √x, ∑_(i=1)^n, (a, b)).
function mathText(node) {
  if (!node || node.type !== 'element') return '';
  const name = local(node), sub = part => mathText(kid(node, part)), all = () => node.children.map(mathText).join('');
  const group = text => (text.length > 1 && !/^[\w.]+$/.test(text) ? '(' + text + ')' : text);
  const property = (container, part, fallback) => { const holder = kid(kid(node, container), part); if (!holder) return fallback; const value = attrW(holder, 'val'); return value === undefined ? fallback : value; };
  if (/Pr$/.test(name)) return '';
  switch (name) {
    case 't': return xml.textOf(node);
    case 'f': return group(sub('num')) + '/' + group(sub('den'));
    case 'sSup': return sub('e') + '^' + group(sub('sup'));
    case 'sSub': return sub('e') + '_' + group(sub('sub'));
    case 'sSubSup': return sub('e') + '_' + group(sub('sub')) + '^' + group(sub('sup'));
    case 'rad': { const degree = sub('deg'); return (degree ? group(degree) : '') + '√' + group(sub('e')); }
    case 'nary': { const low = sub('sub'), high = sub('sup'); return property('naryPr', 'chr', '∫') + (low ? '_' + group(low) : '') + (high ? '^' + group(high) : '') + ' ' + group(sub('e')); }
    case 'd': return property('dPr', 'begChr', '(') + kids(node, 'e').map(mathText).join(property('dPr', 'sepChr', '|')) + property('dPr', 'endChr', ')');
    case 'func': return sub('fName') + ' ' + sub('e');
    case 'mr': return kids(node, 'e').map(mathText).join(' ');
    case 'm': return '[' + kids(node, 'mr').map(mathText).join('; ') + ']';
    default: return all();
  }
}
// A display equation (m:oMathPara holds one or more m:oMath), or a single one.
const mathLine = node => (local(node) === 'oMathPara' ? kids(node, 'oMath').map(mathText).join(' ') : mathText(node)).replace(/\s+/g, ' ').trim();

function parseStyles(zip) {
  const styles = new Map();
  if (!zip.has('word/styles.xml')) return { styles, defaultParagraph: '' };
  const tree = xml.parse(zip.read('word/styles.xml').toString('utf8'));
  let defaultParagraph = '';
  for (const node of xml.findAll(tree, n => local(n) === 'style')) {
    const id = attrW(node, 'styleId'), type = attrW(node, 'type');
    if (!id) continue;
    const name = attrW(kid(node, 'name') || {}, 'val') || id, based = attrW(kid(node, 'basedOn') || {}, 'val') || '';
    const pPr = kid(node, 'pPr'), rPr = kid(node, 'rPr');
    const outline = pPr && kid(pPr, 'outlineLvl') ? Number(attrW(kid(pPr, 'outlineLvl'), 'val')) : undefined;
    styles.set(id, { id, type, name, based, outline, run: runProps(rPr), align: pPr && kid(pPr, 'jc') ? attrW(kid(pPr, 'jc'), 'val') : '' });
    if (type === 'paragraph' && attrW(node, 'default') === '1') defaultParagraph = id;
  }
  return { styles, defaultParagraph };
}

function runProps(rPr) {
  const out = {};
  if (!rPr) return out;
  const b = kid(rPr, 'b'), i = kid(rPr, 'i'), strike = kid(rPr, 'strike') || kid(rPr, 'dstrike'), u = kid(rPr, 'u'), caps = kid(rPr, 'smallCaps'), vertical = kid(rPr, 'vertAlign'), fonts = kid(rPr, 'rFonts');
  if (b) out.b = on(b); if (i) out.i = on(i); if (strike) out.s = on(strike);
  if (u) out.u = attrW(u, 'val') !== 'none';
  if (caps) out.smallCaps = on(caps);
  if (vertical) { const v = attrW(vertical, 'val'); if (v === 'superscript') out.sup = true; else if (v === 'subscript') out.sub = true; }
  if (fonts) { const family = String(attrW(fonts, 'ascii') || attrW(fonts, 'hAnsi') || ''); if (/courier|consolas|mono|lucida console/i.test(family)) out.code = true; }
  return out;
}

function parseNumbering(zip) {
  const abstract = new Map(), nums = new Map();
  if (!zip.has('word/numbering.xml')) return { formatOf: () => 'bullet' };
  const tree = xml.parse(zip.read('word/numbering.xml').toString('utf8'));
  for (const node of xml.findAll(tree, n => local(n) === 'abstractNum')) {
    const levels = new Map();
    for (const lvl of kids(node, 'lvl')) levels.set(Number(attrW(lvl, 'ilvl')), attrW(kid(lvl, 'numFmt') || {}, 'val') || 'decimal');
    abstract.set(attrW(node, 'abstractNumId'), levels);
  }
  for (const node of xml.findAll(tree, n => local(n) === 'num')) {
    const overrides = new Map();
    for (const o of kids(node, 'lvlOverride')) { const lvl = kid(o, 'lvl'); if (lvl && kid(lvl, 'numFmt')) overrides.set(Number(attrW(o, 'ilvl')), attrW(kid(lvl, 'numFmt'), 'val')); }
    nums.set(attrW(node, 'numId'), { abstract: attrW(kid(node, 'abstractNumId') || {}, 'val'), overrides });
  }
  return { formatOf: (numId, level) => { const num = nums.get(String(numId)); if (!num) return 'bullet'; return num.overrides.get(level) || (abstract.get(num.abstract) || new Map()).get(level) || 'decimal'; } };
}

function parseRelationships(zip, path) {
  const map = new Map();
  if (!zip.has(path)) return map;
  const tree = xml.parse(zip.read(path).toString('utf8'));
  for (const rel of xml.findAll(tree, n => local(n) === 'Relationship')) map.set(rel.attrs.Id, { type: String(rel.attrs.Type || '').split('/').pop(), target: rel.attrs.Target || '', external: rel.attrs.TargetMode === 'External' });
  return map;
}

function readDocx(buffer) {
  if (Buffer.isBuffer(buffer) && buffer.length >= 8 && buffer.subarray(0, 8).equals(OLE_SIGNATURE)) {
    if (buffer.includes(ENCRYPTED_NAME)) throw new DocxError('This Word document is protected by a password. Open it in Word, take the password off, save it, and convert that copy.');
    throw new DocxError('This is not a plain Word document (.docx). It is protected by a password, or it is an older Word file (.doc) that has been given the wrong ending.');
  }
  const zip = readZip(buffer);
  if (!zip.has('word/document.xml') && !zip.has('[Content_Types].xml')) throw new DocxError('This does not look like a Word document (.docx).');
  let documentPath = 'word/document.xml';
  if (zip.has('_rels/.rels')) {
    const root = parseRelationships(zip, '_rels/.rels');
    for (const rel of root.values()) if (rel.type === 'officeDocument') documentPath = resolvePath('', rel.target);
  }
  if (!zip.has(documentPath)) throw new DocxError('This Word document has no text part.');
  const base = documentPath.replace(/[^/]*$/, ''), relsPath = base + '_rels/' + documentPath.split('/').pop() + '.rels';
  const rels = parseRelationships(zip, relsPath), { styles } = parseStyles(zip), numbering = parseNumbering(zip);
  const tree = xml.parse(zip.read(documentPath).toString('utf8'));
  const bodyNode = xml.findFirst(tree, n => local(n) === 'body');
  if (!bodyNode) throw new DocxError('This Word document has no text.');
  const doc = emptyDoc();
  // What was changed or left out on the way, counted for the notes that the user sees.
  const tally = { equations: 0, boxes: 0, pictures: 0, charts: 0 };
  const imageKeys = new Map();
  const imageFor = relId => {
    const rel = rels.get(relId);
    if (!rel || rel.external) return null;
    const path = resolvePath(documentPath, rel.target);
    if (imageKeys.has(path)) return imageKeys.get(path);
    let key = null;
    const real = zip.find(path);
    if (real) { try { const data = zip.read(real), kind = sniffImage(data); if (kind && EMBEDDABLE.test(kind.type)) { key = real; doc.resources.set(key, { type: kind.type, data }); } } catch { key = null; } }
    imageKeys.set(path, key);
    return key;
  };
  const footnotes = new Map();
  const readNotes = (name, kind) => {
    const path = base + name;
    if (!zip.has(path)) return;
    const notes = xml.parse(zip.read(path).toString('utf8'));
    for (const node of xml.findAll(notes, n => local(n) === kind)) {
      const id = attrW(node, 'id'), type = attrW(node, 'type');
      if (type === 'separator' || type === 'continuationSeparator' || Number(id) < 1) continue;
      footnotes.set(kind + id, node.children);
    }
  };
  readNotes('footnotes.xml', 'footnote'); readNotes('endnotes.xml', 'endnote');
  // The notes that the text points at, in the order of the pointers; readingNote is on while the text of a note itself is read (a pointer inside a note is not numbered again).
  const usedNotes = [];
  let readingNote = false;

  const styleChain = id => { const chain = []; let at = styles.get(id), guard = 0; while (at && guard++ < 20) { chain.push(at); at = styles.get(at.based); } return chain; };
  const styleRun = id => { const out = {}; for (const style of styleChain(id).reverse()) Object.assign(out, style.run); return out; };
  const headingLevel = styleId => {
    for (const style of styleChain(styleId)) {
      const m = /^heading\s*([1-9])$/i.exec(style.name) || /^heading([1-9])$/i.exec(style.id);
      if (m) return Number(m[1]);
      if (/^title$/i.test(style.name)) return 1;
      if (style.outline !== undefined && style.outline >= 0 && style.outline <= 8) return style.outline + 1;
    }
    return 0;
  };
  const isToc = styleId => styleChain(styleId).some(style => /^toc\s*\d|^toc heading|^table of contents/i.test(style.name));
  const codeStyle = styleId => styleChain(styleId).some(style => /^(code|source code|html code|html preformatted|plain text|macro text)/i.test(style.name));

  // The runs of a paragraph.
  function paragraphRuns(p, ctx) {
    const runs = [];
    let linkHref = '', fieldStack = [];
    const addText = (text, props) => { if (text) runs.push({ text, ...props }); };
    const runProperties = r => { const direct = runProps(kid(r, 'rPr')); const rStyle = kid(kid(r, 'rPr') || {}, 'rStyle'); const fromStyle = rStyle ? styleRun(attrW(rStyle, 'val')) : {}; const merged = { ...ctx.paragraphRun, ...fromStyle, ...direct }; const out = {}; for (const key of Object.keys(merged)) if (merged[key]) out[key] = merged[key]; return out; };
    const walkRun = (r, props, href) => {
      let skipText = false;
      for (const part of r.children) {
        if (part.type !== 'element') continue;
        switch (local(part)) {
          case 't': if (!skipText) addText(xml.textOf(part), { ...props, ...(href ? { href } : {}) }); break;
          case 'tab': addText('\t', props); break;
          case 'br': case 'cr': { if (attrW(part, 'type') === 'page') runs.push({ pageBreak: true }); else runs.push({ br: true }); break; }
          case 'noBreakHyphen': addText('-', props); break;
          case 'softHyphen': break;
          case 'sym': { const char = parseInt(attrW(part, 'char') || '', 16); if (char) addText(String.fromCodePoint(char >= 0xf000 ? char - 0xf000 : char), props); break; }
          case 'footnoteReference': case 'endnoteReference': {
            const key = (local(part) === 'footnoteReference' ? 'footnote' : 'endnote') + attrW(part, 'id');
            if (!readingNote && footnotes.has(key)) { usedNotes.push(key); addText('[' + usedNotes.length + ']', { ...props, sup: true }); }
            break;
          }
          case 'instrText': { const instr = xml.textOf(part); const m = /^\s*HYPERLINK\s+"([^"]+)"/i.exec(instr); if (fieldStack.length) fieldStack[fieldStack.length - 1].instr += ' ' + instr; if (m) linkHref = m[1]; break; }
          case 'fldChar': {
            const type = attrW(part, 'fldCharType');
            if (type === 'begin') fieldStack.push({ instr: '' });
            else if (type === 'end') { fieldStack.pop(); linkHref = ''; }
            break;
          }
          case 'drawing': case 'pict': case 'object': {
            const blip = findOutsideBoxes(part, 'blip'), data = findOutsideBoxes(part, 'imagedata');
            const id = blip ? xml.attr(blip, 'embed') || xml.attr(blip, 'link') : data ? xml.attr(data, 'id') : '';
            const key = id ? imageFor(id) : null;
            if (key) { const docPr = findOutsideBoxes(part, 'docPr'), extent = findOutsideBoxes(part, 'extent'); runs.push({ image: { key, alt: docPr ? String(docPr.attrs.descr || docPr.attrs.name || '') : '', width: extent ? Math.round(Number(extent.attrs.cx) / 9525) || undefined : undefined, height: extent ? Math.round(Number(extent.attrs.cy) / 9525) || undefined : undefined } }); }
            else if (id) tally.pictures++;
            else { const graphic = findOutsideBoxes(part, 'graphicData'); if (graphic && /\/(chart|diagram)\b/.test(String(graphic.attrs.uri || ''))) tally.charts++; }
            // The paragraphs of text boxes (a shape or a VML box) follow the paragraph the box is anchored in.
            for (const box of textBoxesIn(part)) { const inside = bodyBlocks(box.children, {}); if (inside.length) { ctx.extra.push(...inside); tally.boxes++; } }
            break;
          }
          case 'AlternateContent': { const choice = kid(part, 'Choice') || kid(part, 'Fallback'); if (choice) walkRun({ children: choice.children }, props, href); break; }
          default: break;
        }
      }
    };
    const walk = (nodes, href) => {
      for (const node of nodes) {
        if (node.type !== 'element') continue;
        const name = local(node);
        if (name === 'r') walkRun(node, runProperties(node), href || linkHref);
        else if (name === 'hyperlink') {
          const rel = node.attrs && (xml.attr(node, 'id') ? rels.get(xml.attr(node, 'id')) : null);
          walk(node.children, rel && rel.external ? rel.target : href);
        } else if (name === 'ins' || name === 'smartTag' || name === 'sdt' || name === 'sdtContent' || name === 'customXml' || name === 'fldSimple' || name === 'moveTo' || name === 'dir' || name === 'bdo') {
          if (name === 'fldSimple') { const m = /^\s*HYPERLINK\s+"([^"]+)"/i.exec(String(xml.attr(node, 'instr') || '')); walk(node.children, m ? m[1] : href); }
          else walk(node.children, href);
        } else if (name === 'oMath' || name === 'oMathPara') {
          const text = mathLine(node);
          if (text) { tally.equations++; const look = {}; for (const key of Object.keys(ctx.paragraphRun || {})) if (ctx.paragraphRun[key]) look[key] = ctx.paragraphRun[key]; addText(text, look); }
        } else if (name === 'bookmarkStart') { const id = attrW(node, 'name'); if (id && !/^_/.test(id)) runs.push({ anchor: id }); }
      }
    };
    walk(p.children, '');
    return runs;
  }

  // Paragraph -> block (or a list entry, a page break, nothing).
  function paragraphBlock(p, ctx) {
    const pPr = kid(p, 'pPr');
    const styleId = pPr && kid(pPr, 'pStyle') ? attrW(kid(pPr, 'pStyle'), 'val') : '';
    if (styleId && isToc(styleId)) return null;
    const level = styleId ? headingLevel(styleId) : 0;
    const chain = styleChain(styleId);
    const paragraphRun = {};
    for (const style of chain.slice().reverse()) Object.assign(paragraphRun, style.run);
    const extra = [];
    const runs = paragraphRuns(p, { paragraphRun: level ? {} : paragraphRun, extra });
    const pageBreakBefore = pPr && kid(pPr, 'pageBreakBefore') && on(kid(pPr, 'pageBreakBefore'));
    const breaks = runs.filter(run => run.pageBreak).length;
    const content = normalizeRuns(runs.filter(run => !run.pageBreak));
    const align = (pPr && kid(pPr, 'jc') ? attrW(kid(pPr, 'jc'), 'val') : (chain.find(style => style.align) || {}).align) || '';
    const mappedAlign = align === 'center' ? 'center' : align === 'right' || align === 'end' ? 'right' : align === 'both' || align === 'distribute' ? 'justify' : '';
    const numPr = pPr && kid(pPr, 'numPr');
    const trimmed = trimRuns(content);
    let block = null;
    if (hasContent(trimmed)) {
      if (level) block = { t: 'heading', level: Math.min(6, level), runs: trimmed.map(run => { const clean = { ...run }; delete clean.b; return clean; }) };
      else if (trimmed.length === 1 && trimmed[0].image) block = { t: 'image', key: trimmed[0].image.key, alt: trimmed[0].image.alt, width: trimmed[0].image.width, height: trimmed[0].image.height };
      else block = { t: 'para', runs: trimmed };
      if (mappedAlign && block.t !== 'image') block.align = mappedAlign;
      if (block.t === 'para' && codeStyle(styleId)) { block.code = true; block.runs = block.runs.map(run => (run.text !== undefined ? { ...run, code: true } : run)); }
      if (numPr && block.t === 'para') { const numId = attrW(kid(numPr, 'numId') || {}, 'val'), lvl = Number(attrW(kid(numPr, 'ilvl') || {}, 'val')) || 0; if (numId && numId !== '0') block.list = { numId, level: lvl, ordered: !/^(bullet|none)$/.test(numbering.formatOf(numId, lvl)) }; }
      else if (numPr && block.t === 'heading') { /* a numbered heading is just a heading */ }
    }
    return { block, extra, breaksBefore: pageBreakBefore ? 1 : 0, breaksInside: breaks };
  }

  function tableBlock(tbl, ctx) {
    const rows = [];
    for (const tr of kids(tbl, 'tr')) {
      const cells = [];
      const header = kid(kid(tr, 'trPr') || {}, 'tblHeader');
      for (const tc of kids(tr, 'tc')) {
        const tcPr = kid(tc, 'tcPr'), merge = tcPr && kid(tcPr, 'vMerge');
        const span = tcPr && kid(tcPr, 'gridSpan') ? Number(attrW(kid(tcPr, 'gridSpan'), 'val')) || 1 : 1;
        const blocks = merge && !attrW(merge, 'val') ? [] : bodyBlocks(tc.children, {});
        cells.push({ blocks: blocks.length ? blocks : [{ t: 'para', runs: [{ text: '' }] }].filter(() => false), header: header ? true : undefined, colspan: span > 1 ? span : undefined });
      }
      if (cells.length) rows.push(cells);
    }
    if (rows.length && rows[0].every(cell => cell.header)) rows[0].forEach(cell => { cell.header = true; });
    return { t: 'table', rows };
  }

  // Blocks of a body (or a table cell): list paragraphs are gathered into nested lists.
  function bodyBlocks(nodes, ctx) {
    const out = [];
    // The open lists: [{ list, level, numId, ordered }].
    let stack = [];
    const closeLists = () => { stack = []; };
    const place = (block, extra = []) => {
      const list = block.list, item = { blocks: [{ ...block, list: undefined }, ...extra] };
      delete item.blocks[0].list;
      while (stack.length && stack[stack.length - 1].level > list.level) stack.pop();
      if (stack.length && stack[stack.length - 1].level === list.level && (stack[stack.length - 1].numId !== list.numId || stack[stack.length - 1].ordered !== list.ordered)) stack.pop();
      if (!stack.length || stack[stack.length - 1].level < list.level) {
        const fresh = { t: 'list', ordered: list.ordered, items: [] };
        if (stack.length) { const parent = stack[stack.length - 1].list, last = parent.items[parent.items.length - 1]; if (last) last.blocks.push(fresh); else parent.items.push({ blocks: [fresh] }); }
        else out.push(fresh);
        stack.push({ list: fresh, level: list.level, numId: list.numId, ordered: list.ordered });
      }
      stack[stack.length - 1].list.items.push(item);
    };
    for (const node of nodes) {
      if (node.type !== 'element') continue;
      const name = local(node), notesBefore = usedNotes.length, outBefore = out.length;
      if (name === 'p') {
        const result = paragraphBlock(node, ctx);
        if (result) {
          if (result.breaksBefore || result.breaksInside) { closeLists(); }
          if (result.block && result.block.list) place(result.block, result.extra);
          else {
            if (result.block) { closeLists(); out.push(result.block); } else if (!result.breaksBefore && !result.breaksInside) { /* an empty paragraph ends a list */ closeLists(); }
            if (result.extra.length) { closeLists(); out.push(...result.extra); }
          }
        }
      } else if (name === 'oMathPara' || name === 'oMath') {
        // An equation that stands on its own, between paragraphs.
        const text = mathLine(node);
        closeLists();
        if (text) { tally.equations++; const block = { t: 'para', runs: [{ text }] }; if (name === 'oMathPara') block.align = 'center'; out.push(block); }
      } else if (name === 'tbl') { closeLists(); const table = tableBlock(node, ctx); if (table.rows.length) out.push(table); }
      else if (name === 'sdt' || name === 'sdtContent' || name === 'customXml' || name === 'ins' || name === 'smartTag') { closeLists(); out.push(...bodyBlocks(node.children, ctx)); }
      // Where the notes were counted, per block: the first-level blocks remember how many notes were used before them, so that each section can end with its own notes.
      if (ctx.starts) for (let at = outBefore; at < out.length; at++) if (!ctx.starts.has(out[at])) ctx.starts.set(out[at], notesBefore);
    }
    return out;
  }

  const starts = new Map();
  const blocks = bodyBlocks(bodyNode.children, { starts });
  // The notes pointed at between two numbers: a rule, then every paragraph (and list, table, picture) of each note, the first paragraph led by the note's number.
  const notesBlocks = (from, to) => {
    const out = [];
    for (let index = from; index < to; index++) {
      readingNote = true;
      let parts; try { parts = bodyBlocks(footnotes.get(usedNotes[index]) || [], {}); } finally { readingNote = false; }
      if (!parts.length) continue;
      const label = (index + 1) + '. ';
      if (parts[0].t === 'para') parts[0] = { ...parts[0], runs: [{ text: label }, ...parts[0].runs] };
      else if (parts[0].t === 'heading') parts[0] = { t: 'para', runs: [{ text: label }, ...parts[0].runs] };
      else parts.unshift({ t: 'para', runs: [{ text: label.trim() }] });
      out.push(...parts);
    }
    return out.length ? [{ t: 'rule' }, ...out] : [];
  };
  // Cut into sections at the top-level headings; the notes of a section are put at its end.
  const levels = blocks.filter(block => block.t === 'heading').map(block => block.level);
  const cutLevel = levels.length ? Math.min(...levels) : 0;
  let current = null, firstNote = 0;
  const endSection = upTo => { if (current) current.blocks.push(...notesBlocks(firstNote, upTo)); firstNote = upTo; };
  for (const block of blocks) {
    if (block.t === 'heading' && block.level === cutLevel) { endSection(starts.has(block) ? starts.get(block) : firstNote); current = { id: 's' + doc.sections.length, title: runsText(block.runs).replace(/\s+/g, ' ').trim(), blocks: [] }; doc.sections.push(current); }
    if (!current) { current = { id: 's0', title: '', blocks: [] }; doc.sections.push(current); }
    current.blocks.push(block);
  }
  endSection(usedNotes.length);
  if (!doc.sections.length) throw new DocxError('This Word document has no text that could be read.');
  // What was kept in another shape or left out is said in plain words.
  const note = text => { (doc.notes || (doc.notes = [])).push(text); };
  if (tally.equations) note(tally.equations === 1 ? 'One equation was turned into plain text.' : tally.equations + ' equations were turned into plain text.');
  if (tally.boxes) note(tally.boxes === 1 ? 'One text box was moved into the text, after the paragraph it was in.' : tally.boxes + ' text boxes were moved into the text, after the paragraphs they were in.');
  if (tally.pictures) note(tally.pictures === 1 ? 'One picture could not be kept (its format cannot be shown).' : tally.pictures + ' pictures could not be kept (their format cannot be shown).');
  if (tally.charts) note(tally.charts === 1 ? 'One chart or diagram could not be kept.' : tally.charts + ' charts or diagrams could not be kept.');
  // Details.
  if (zip.has('docProps/core.xml')) {
    const core = xml.parse(zip.read('docProps/core.xml').toString('utf8'));
    const pick = name => { const n = xml.findFirst(core, node => local(node) === name); return n ? xml.textOf(n).trim() : ''; };
    doc.meta.title = pick('title'); doc.meta.authors = pick('creator') ? pick('creator').split(/\s*;\s*/).filter(Boolean) : []; doc.meta.language = pick('language'); doc.meta.description = pick('description'); doc.meta.date = (pick('created') || '').slice(0, 10);
  }
  if (!doc.meta.title) { const first = doc.sections[0].blocks.find(block => block.t === 'heading'); doc.meta.title = first ? runsText(first.runs).replace(/\s+/g, ' ').trim() : ''; }
  return doc;
}

module.exports = { readDocx, DocxError };
