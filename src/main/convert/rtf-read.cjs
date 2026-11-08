'use strict';
// Reads Rich Text Format (what a .doc file often is when it was not written by Word 97: WordPad, LibreOffice and Leaf's own "Word 97-2003" files are RTF) into the common document model: paragraphs with bold, italic, underline, strike, sub-
// and superscript, links, headings (by outline level or by a "heading N" style), lists (Word's list numbers or a bullet / number and a tab at the start of an indented paragraph), tables and JPEG / PNG pictures.
const { emptyDoc, sniffImage, trimRuns, hasContent, runsText, normalizeRuns } = require('./docmodel.cjs');

class RtfError extends Error { constructor(message) { super(message); this.name = 'RtfError'; } }
const SKIP = new Set(['fonttbl', 'colortbl', 'stylesheet', 'info', 'header', 'headerl', 'headerr', 'headerf', 'footer', 'footerl', 'footerr', 'footerf', 'footnote', 'listtable', 'listoverridetable', 'rsidtbl', 'generator', 'themedata', 'colorschememapping', 'datastore', 'latentstyles', 'pgptbl', 'revtbl', 'xmlnstbl', 'mmathPr', 'private', 'userprops', 'nonshppict', 'shpinst', 'bkmkstart', 'bkmkend', 'pnseclvl', 'fchars', 'lchars', 'pn', 'pntext', 'pntxta', 'pntxtb', 'wgrffmtfilter', 'company', 'operator', 'comment', 'category', 'keywords', 'subject', 'author', 'title', 'manager', 'doccomm', 'hlinkbase', 'creatim', 'revtim', 'printim', 'buptim', 'txe', 'rxe', 'xe', 'tc', 'tcn', 'ftnsep', 'ftnsepc', 'aftnsep', 'aftnsepc', 'falt', 'panose', 'fname', 'fontemb', 'fontfile', 'themedata', 'rtlch_', 'object', 'objdata', 'result_']);
const SYMBOLS = { bullet: '•', emdash: '—', endash: '–', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', emspace: ' ', enspace: ' ', qmspace: ' ', tab: '\t', line: '\n' };
const CODE_FONT = /courier|consolas|mono|lucida console/i;

function decoderFor(codePage) {
  const label = codePage ? 'windows-' + codePage : 'windows-1252';
  try { return new TextDecoder(codePage === 65001 ? 'utf-8' : codePage === 932 ? 'shift_jis' : codePage === 936 ? 'gbk' : codePage === 949 ? 'euc-kr' : codePage === 950 ? 'big5' : label); } catch { return new TextDecoder('windows-1252'); }
}

function readRtf(input) {
  const text = Buffer.isBuffer(input) ? input.toString('latin1') : String(input);
  if (!/^\s*\{\\rtf/.test(text.slice(0, 64))) throw new RtfError('This is not a Rich Text (RTF) document.');
  const doc = emptyDoc();
  const fonts = new Map(), styles = new Map();
  let decoder = decoderFor(1252);
  let state = { skip: false, b: false, i: false, u: false, s: false, sup: false, sub: false, scaps: false, font: -1, uc: 1, dest: '', href: '' };
  const stack = [];
  let runs = [], para = { align: '', outline: -1, style: -1, li: 0, fi: 0, ls: false, ilvl: 0, inTable: false, listtext: '' };
  const blocks = [];
  let row = null, rows = [], cellBlocks = [], fieldStack = [], pict = null, pendingBytes = [], skipNext = 0, capture = null, styleCapture = null, ignorable = false;
  const meta = { title: '', author: '' };
  let infoField = '', unreadablePictures = 0, unshowablePictures = 0;

  const flushBytes = () => { if (pendingBytes.length) { const s = decoder.decode(Uint8Array.from(pendingBytes)); pendingBytes = []; push(s, true); } };
  const look = () => ({ ...(state.b ? { b: true } : {}), ...(state.i ? { i: true } : {}), ...(state.u ? { u: true } : {}), ...(state.s ? { s: true } : {}), ...(state.sup ? { sup: true } : {}), ...(state.sub ? { sub: true } : {}), ...(state.scaps ? { smallCaps: true } : {}), ...(state.font >= 0 && CODE_FONT.test(fonts.get(state.font) || '') ? { code: true } : {}), ...(state.href ? { href: state.href } : {}) });
  function push(value, fromBytes) {
    if (!value) return;
    if (capture === null) { if (state.skip) return; if (state.dest === 'pict') return; }
    // The characters that stand in for a \uN letter (the "?") are cut off in a field instruction too, or every letter outside ASCII in a link address would read back with a "?" after it.
    if (skipNext > 0 && !fromBytes) { const cut = Math.min(skipNext, value.length); skipNext -= cut; value = value.slice(cut); if (!value) return; }
    if (capture !== null) { capture += value; return; }
    if (state.dest === 'listtext') { para.listtext += value; return; }
    if (state.dest === 'info') { infoField += value; return; }
    runs.push({ text: value, ...look() });
  }
  function listInfo(first) {
    if (para.ls || para.listtext) {
      const marker = para.listtext.trim();
      return { level: Math.max(0, para.ilvl), ordered: /[0-9A-Za-z]/.test(marker.replace(/\t/g, '')), stripped: false };
    }
    if (first && first.text !== undefined && para.fi < 0 && para.li > 0) {
      const m = /^\s*([•◦▪·‣-]|\d+\.|[a-z]\.|[ivxlc]+\.)\t/.exec(first.text);
      if (m) return { level: Math.max(0, Math.round(para.li / 720) - 1), ordered: /[0-9a-z]/i.test(m[1]), stripped: true, marker: m[0] };
    }
    return null;
  }
  function endParagraph(hard = true) {
    flushBytes();
    let content = normalizeRuns(runs);
    runs = [];
    const first = content[0];
    const list = listInfo(first);
    if (list && list.stripped && first) content[0] = { ...first, text: first.text.slice(list.marker.length) };
    const trimmed = trimRuns(content);
    const styleName = (styles.get(para.style) || '').toLowerCase();
    const headingStyle = /^heading\s*([1-6])/.exec(styleName), isTitle = styleName === 'title';
    const level = para.outline >= 0 && para.outline <= 5 ? para.outline + 1 : headingStyle ? Number(headingStyle[1]) : isTitle ? 1 : 0;
    let block = null;
    if (hasContent(trimmed)) {
      if (level && !list) block = { t: 'heading', level, runs: trimmed.map(run => { const clean = { ...run }; delete clean.b; return clean; }) };
      else if (trimmed.length === 1 && trimmed[0].image) block = { t: 'image', key: trimmed[0].image.key, alt: '', width: trimmed[0].image.width, height: trimmed[0].image.height };
      else block = { t: 'para', runs: trimmed };
      if (block.t !== 'image' && para.align) block.align = para.align;
      if (list && block.t === 'para') block.list = { level: list.level, ordered: list.ordered };
      if (block.t === 'para' && para.fi > 0 && !list) block.indent = true;
    }
    if (para.inTable) { if (block) cellBlocks.push(block); }
    else if (block) { flushTable(); blocks.push(block); }
    para.listtext = '';
  }
  function flushTable() { if (rows.length) { blocks.push({ t: 'table', rows }); rows = []; } }
  function newParagraphProps() { para = { align: '', outline: -1, style: -1, li: 0, fi: 0, ls: false, ilvl: 0, inTable: para.inTable, listtext: '' }; }

  const length = text.length;
  let at = 0;
  const closeGroup = () => {
    flushBytes();
    // Only the group that holds the \pict itself ends the picture: its sub-groups (Word's {\*\picprop ...} and {\*\blipuid ...}) inherit the destination and must not cut the picture short.
    if (state.dest === 'pict' && pict && stack.length === pict.depth) {
      if (pict.hex && !state.skip) {
        // A damaged picture (sniffImage throws on a PNG that stops inside its header) is left out and counted, it does not fail the whole file.
        let data = null, kind = null;
        try { const digits = pict.hex.replace(/[^0-9a-fA-F]/g, ''); data = Buffer.from(digits.length % 2 ? digits.slice(0, -1) : digits, 'hex'); kind = sniffImage(data); } catch { kind = null; }
        if (kind && (kind.type === 'image/png' || kind.type === 'image/jpeg')) {
          const key = 'pict' + doc.resources.size; doc.resources.set(key, { type: kind.type, data });
          runs.push({ image: { key, alt: '', width: pict.w ? Math.round(pict.w / 15) : kind.width || undefined, height: pict.h ? Math.round(pict.h / 15) : kind.height || undefined } });
        } else unreadablePictures++;
      }
      pict = null;
    }
    if (state.dest === 'info' && infoField) { /* handled by the field names */ }
    state = stack.pop() || state;
  };
  while (at < length) {
    const c = text[at];
    if (c === '{') { flushBytes(); stack.push({ ...state }); at++; if (stack.length > 400) throw new RtfError('This RTF document is nested too deeply.'); ignorable = false; continue; }
    if (c === '}') {
      if (stack.length === 0) { at++; continue; }
      if (capture !== null && state.dest === 'styleentry') { /* the style name is complete at the ; */ }
      const endingDest = state.dest, endingInfo = state.infoName;
      if (endingDest === 'fldinst' && capture !== null) { const m = /HYPERLINK\s+"([^"]*)"/i.exec(capture); if (fieldStack.length) fieldStack[fieldStack.length - 1].href = m ? m[1] : ''; capture = null; }
      if (state.dest === 'info' && state.infoName && infoField) { meta[state.infoName] = infoField.trim(); infoField = ''; }
      closeGroup(); at++;
      if (endingDest === 'field') fieldStack.pop();
      continue;
    }
    if (c === '\\') {
      at++;
      const next = text[at];
      if (next === undefined) break;
      if (/[a-zA-Z]/.test(next)) {
        let end = at;
        while (end < length && /[a-zA-Z]/.test(text[end])) end++;
        const word = text.slice(at, end);
        let sign = 1, digits = '';
        if (text[end] === '-') { sign = -1; end++; }
        while (end < length && /[0-9]/.test(text[end])) { digits += text[end]; end++; }
        if (text[end] === ' ') end++;
        at = end;
        const param = digits === '' ? undefined : sign * parseInt(digits, 10);
        control(word, param);
        continue;
      }
      at++;
      switch (next) {
        case '\'': { const hex = text.slice(at, at + 2); at += 2; const byte = parseInt(hex, 16); if (Number.isFinite(byte)) { if (skipNext > 0) skipNext--; else if (!state.skip && capture === null && state.dest !== 'pict') pendingBytes.push(byte); else if (capture !== null) capture += String.fromCharCode(byte); } break; }
        case '\\': case '{': case '}': flushBytes(); push(next); break;
        case '~': flushBytes(); push(' '); break;
        case '_': flushBytes(); push('-'); break;
        case '-': case '|': case ':': break;
        case '*': ignorable = true; { const peek = /^\\([a-zA-Z]+)/.exec(text.slice(at, at + 40)); if (!peek || !/^(fldinst|listtext|pntext|shppict)$/.test(peek[1])) state.skip = true; } break;
        case '\n': case '\r': flushBytes(); endParagraph(); break;
        default: break;
      }
      continue;
    }
    if (c === '\r' || c === '\n') { at++; continue; }
    let end = at;
    while (end < length && text[end] !== '{' && text[end] !== '}' && text[end] !== '\\' && text[end] !== '\r' && text[end] !== '\n') end++;
    const run = text.slice(at, end); at = end;
    if (state.dest === 'pict') { if (pict && !state.skip) pict.hex += run; continue; }
    if (state.dest === 'fonttbl' || state.dest === 'fontentry') { const name = run.replace(/;.*$/, '').trim(); if (name && state.font >= 0) fonts.set(state.font, ((fonts.get(state.font)) || '') + name); continue; }
    if (state.dest === 'stylesheet' || state.dest === 'styleentry') { if (styleCapture !== null) { const name = run.replace(/;.*$/, '').trim(); if (name) styles.set(styleCapture, (styles.get(styleCapture) || '') + name); } continue; }
    flushBytes();
    push(run);
  }
  flushBytes(); endParagraph(); flushTable();

  function control(word, param) {
    if (SKIP.has(word) && !state.skip) {
      if (word === 'fonttbl') { state.dest = 'fonttbl'; return; }
      if (word === 'stylesheet') { state.dest = 'stylesheet'; return; }
      if (word === 'info') { state.dest = 'info'; return; }
      if (word === 'title' && state.dest === 'info') { state.infoName = 'title'; return; }
      if (word === 'author' && state.dest === 'info') { state.infoName = 'author'; return; }
      state.skip = true; return;
    }
    if (state.skip) return;
    if (word === 'u' || word === 'uc') {
      if (word === 'uc') { state.uc = param === undefined ? 1 : param; return; }
      flushBytes(); const code = param < 0 ? param + 65536 : param; push(String.fromCharCode(code)); skipNext = state.uc; return;
    }
    if (state.dest === 'fonttbl' && word === 'f') { state.dest = 'fontentry'; state.font = param; return; }
    if (state.dest === 'stylesheet' && (word === 's' || word === 'cs' || word === 'ds' || word === 'ts')) { state.dest = 'styleentry'; styleCapture = word === 's' ? param : null; return; }
    if (state.dest === 'fonttbl' || state.dest === 'fontentry' || state.dest === 'stylesheet' || state.dest === 'styleentry' || state.dest === 'info') return;
    switch (word) {
      case 'ansicpg': decoder = decoderFor(param); break;
      case 'uc': state.uc = param === undefined ? 1 : param; break;
      case 'u': { flushBytes(); const code = param < 0 ? param + 65536 : param; push(String.fromCharCode(code)); skipNext = state.uc; break; }
      case 'par': case 'sect': endParagraph(); break;
      case 'pard': newParagraphProps(); para.inTable = false; break;
      case 'plain': state.b = state.i = state.u = state.s = state.sup = state.sub = state.scaps = false; state.font = -1; break;
      case 'b': state.b = param !== 0; break;
      case 'i': state.i = param !== 0; break;
      case 'ul': case 'uld': case 'uldb': case 'ulw': state.u = param !== 0; break;
      case 'ulnone': state.u = false; break;
      case 'strike': case 'striked': state.s = param !== 0; break;
      case 'super': state.sup = true; state.sub = false; break;
      case 'sub': state.sub = true; state.sup = false; break;
      case 'nosupersub': state.sup = state.sub = false; break;
      case 'scaps': state.scaps = param !== 0; break;
      case 'f': state.font = param; break;
      case 'qc': para.align = 'center'; break;
      case 'qr': para.align = 'right'; break;
      case 'qj': para.align = 'justify'; break;
      case 'ql': para.align = ''; break;
      case 'li': para.li = param || 0; break;
      case 'fi': para.fi = param || 0; break;
      case 'outlinelevel': para.outline = param; break;
      case 's': para.style = param; break;
      case 'ls': para.ls = true; break;
      case 'ilvl': para.ilvl = param || 0; break;
      case 'listtext': state.dest = 'listtext'; break;
      case 'intbl': para.inTable = true; break;
      case 'cell': { endParagraph(); (row = row || []).push({ blocks: groupLists(cellBlocks) }); cellBlocks = []; break; }
      case 'row': { endParagraph(); if (row && row.length) rows.push(row); row = null; cellBlocks = []; para.inTable = false; break; }
      case 'tab': push('\t'); break;
      case 'line': flushBytes(); runs.push({ br: true }); break;
      case 'page': break;
      case 'field': state.dest = 'field'; fieldStack.push({ href: '' }); break;
      case 'fldinst': state.dest = 'fldinst'; capture = ''; break;
      case 'fldrslt': if (fieldStack.length) state.href = fieldStack[fieldStack.length - 1].href; break;
      // Word writes a picture twice: {\*\shppict{\pict ...}} (the real one, read here) and {\nonshppict{\pict ...}} (a fallback for old readers, skipped as a whole, see SKIP) - so one picture is never read twice.
      case 'pict': state.dest = 'pict'; pict = { hex: '', w: 0, h: 0, depth: stack.length }; break;
      case 'picwgoal': if (pict) pict.w = param; break;
      case 'pichgoal': if (pict) pict.h = param; break;
      case 'pngblip': case 'jpegblip': break;
      case 'emfblip': case 'wmetafile': case 'macpict': case 'dibitmap': case 'wbitmap': case 'pmmetafile': if (pict) { pict = null; unshowablePictures++; } state.skip = true; break;
      default: if (Object.prototype.hasOwnProperty.call(SYMBOLS, word)) { flushBytes(); push(SYMBOLS[word]); } break;
    }
  }

  // Lists: paragraphs marked as list items are gathered into nested lists (in the text and in each table cell, where the writer now keeps them).
  function groupLists(all) {
    const grouped = [];
    let open = [];
    for (const block of all) {
      if (block.t === 'para' && block.list) {
        const info = block.list; delete block.list;
        while (open.length && open[open.length - 1].level > info.level) open.pop();
        if (open.length && open[open.length - 1].level === info.level && open[open.length - 1].ordered !== info.ordered) open.pop();
        if (!open.length || open[open.length - 1].level < info.level) {
          const fresh = { t: 'list', ordered: info.ordered, items: [] };
          if (open.length) { const parent = open[open.length - 1].list, last = parent.items[parent.items.length - 1]; if (last) last.blocks.push(fresh); else parent.items.push({ blocks: [fresh] }); } else grouped.push(fresh);
          open.push({ list: fresh, level: info.level, ordered: info.ordered });
        }
        open[open.length - 1].list.items.push({ blocks: [block] });
      } else { open = []; grouped.push(block); }
    }
    return grouped;
  }
  const out = groupLists(blocks);
  const levels = out.filter(block => block.t === 'heading').map(block => block.level), cutLevel = levels.length ? Math.min(...levels) : 0;
  let current = null;
  for (const block of out) {
    if (block.t === 'heading' && block.level === cutLevel) { current = { id: 's' + doc.sections.length, title: runsText(block.runs).replace(/\s+/g, ' ').trim(), blocks: [] }; doc.sections.push(current); }
    if (!current) { current = { id: 's0', title: '', blocks: [] }; doc.sections.push(current); }
    current.blocks.push(block);
  }
  if (!doc.sections.length) throw new RtfError('This RTF document has no text that could be read.');
  if (unreadablePictures) (doc.notes ||= []).push(unreadablePictures === 1 ? '1 picture could not be read and was left out.' : unreadablePictures + ' pictures could not be read and were left out.');
  if (unshowablePictures) (doc.notes ||= []).push(unshowablePictures === 1 ? '1 picture is in an old Windows or Mac picture format that cannot be shown here and was left out.' : unshowablePictures + ' pictures are in an old Windows or Mac picture format that cannot be shown here and were left out.');
  doc.meta.title = meta.title || ''; doc.meta.authors = meta.author ? meta.author.split(/\s*;\s*/).filter(Boolean) : [];
  if (!doc.meta.title) { const heading = out.find(block => block.t === 'heading'); doc.meta.title = heading ? runsText(heading.runs).replace(/\s+/g, ' ').trim() : ''; }
  return doc;
}

module.exports = { readRtf, RtfError };
