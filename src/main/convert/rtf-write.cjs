'use strict';
// Writes Rich Text Format from the common document model. Word opens an RTF file whatever its name, so the "Word 97-2003 document" that the Convert tab makes (.doc) is an RTF file with the extension .doc: headings (with outline
// levels), paragraphs with bold, italic, underline, strike, sub- and superscript, links and a monospaced font for code, bulleted and numbered lists, quotes, tables, JPEG and PNG pictures, rules and page breaks. It is not the binary format
// that Word 97 wrote (nothing in Leaf can write that one), and every program that reads .doc files (Word, WordPad, LibreOffice) reads this one.
const { sniffImage, runsText } = require('./docmodel.cjs');

const TWIPS_PER_PX = 15;
const COLORS = '{\\colortbl;\\red5\\green99\\blue193;\\red47\\green84\\blue150;}';
const HEADING_SIZES = [40, 32, 28, 26, 24, 22];

// Text with the characters RTF cannot hold as they are: \ { } and everything outside ASCII (written as \uN? with the code unit as a signed 16-bit number).
function rtfText(text) {
  let out = '';
  for (const ch of String(text)) {
    const code = ch.codePointAt(0);
    if (ch === '\\' || ch === '{' || ch === '}') out += '\\' + ch;
    else if (ch === '\t') out += '\\tab ';
    else if (ch === '\n') out += '\\line ';
    else if (code < 32 || code === 127) out += '';
    else if (code < 127) out += ch;
    else if (code > 0xffff) { const high = 0xd800 + ((code - 0x10000) >> 10), low = 0xdc00 + ((code - 0x10000) & 0x3ff); out += '\\u' + (high - 65536) + '?\\u' + (low - 65536) + '?'; }
    else out += '\\u' + (code > 32767 ? code - 65536 : code) + '?';
  }
  return out;
}
// The address of a link, for inside the quoted field instruction (HYPERLINK "address"). A quote or a backslash would end or escape the instruction there, so they are written as %22 and %5C (what a link address allows); braces and everything outside ASCII are written as in any other text
// (the old way, keeping the low byte of each character, turned some letters into braces and backslashes and broke the file); control characters have no place in an address and go.
function hrefText(href) {
  let out = '';
  for (const ch of String(href).replace(/[\x00-\x1f\x7f]/g, '')) out += ch === '"' ? '%22' : ch === '\\' ? '%5C' : rtfText(ch);
  return out;
}
const hex = data => { const out = []; const digits = data.toString('hex'); for (let i = 0; i < digits.length; i += 128) out.push(digits.slice(i, i + 128)); return out.join('\n'); };

function writeRtf(doc) {
  const resources = doc.resources;
  // A picture that cannot be written (not JPEG or PNG, or damaged: sniffImage throws on a PNG that stops in its header) is left out and counted, so that one bad picture does not fail the whole file.
  let leftOut = 0;
  const picture = (key, maxWidthTwips = 9000) => {
    const resource = resources.get(key);
    if (!resource || !resource.data) return '';
    let info = null;
    try { info = sniffImage(resource.data); } catch { info = null; }
    if (!info || (info.type !== 'image/png' && info.type !== 'image/jpeg')) { leftOut++; return ''; }
    let width = info.width > 0 ? info.width : 300, height = info.height > 0 ? info.height : 200;
    let goalW = width * TWIPS_PER_PX, goalH = height * TWIPS_PER_PX;
    const scale = Math.min(1, maxWidthTwips / goalW, 12000 / goalH);
    goalW = Math.max(15, Math.round(goalW * scale)); goalH = Math.max(15, Math.round(goalH * scale));
    return '{\\pict' + (info.type === 'image/png' ? '\\pngblip' : '\\jpegblip') + '\\picw' + width + '\\pich' + height + '\\picwgoal' + goalW + '\\pichgoal' + goalH + '\n' + hex(resource.data) + '}';
  };
  const runRtf = run => {
    if (run.br) return '\\line ';
    if (run.image) return picture(run.image.key);
    if (run.text === undefined) return '';
    const flags = (run.b ? '\\b' : '') + (run.i ? '\\i' : '') + (run.u ? '\\ul' : '') + (run.s ? '\\strike' : '') + (run.sup ? '\\super' : '') + (run.sub ? '\\sub' : '') + (run.smallCaps ? '\\scaps' : '') + (run.code ? '\\f1\\fs20' : '');
    const text = rtfText(run.text);
    if (run.href) return '{\\field{\\*\\fldinst{HYPERLINK "' + hrefText(run.href) + '"}}{\\fldrslt{\\cf1\\ul ' + text + '}}}';
    return flags ? '{' + flags + ' ' + text + '}' : text;
  };
  const runsRtf = runs => runs.map(runRtf).join('');
  const align = a => (a === 'center' ? '\\qc' : a === 'right' ? '\\qr' : a === 'justify' ? '\\qj' : '');
  const SPACING = '\\sa160\\sl259\\slmult1';
  const blocksRtf = (blocks, ctx = {}) => {
    let out = '';
    for (const block of blocks) {
      switch (block.t) {
        case 'heading': { const level = Math.min(6, Math.max(1, block.level || 1)); out += '\\pard' + (ctx.inTable ? '\\intbl' : '') + '\\keepn\\sb240\\sa80' + align(block.align) + '\\outlinelevel' + (level - 1) + ' {\\b\\cf2\\fs' + HEADING_SIZES[level - 1] + ' ' + runsRtf(block.runs) + '}\\par\n'; break; }
        case 'para': {
          const prefix = '\\pard' + (ctx.inTable ? '\\intbl' : '');
          let line;
          if (block.code) line = '\\sa0 {\\f1\\fs20 ' + runsRtf(block.runs) + '}';
          else if (ctx.quote) line = '\\sa120\\li720\\ri720' + align(block.align) + ' {\\i ' + runsRtf(block.runs) + '}';
          else line = SPACING + align(block.align) + (block.indent ? '\\fi360' : '') + ' ' + runsRtf(block.runs);
          out += prefix + line + '\\par\n';
          break;
        }
        case 'quote': out += blocksRtf(block.blocks, { ...ctx, quote: true }); break;
        case 'image': { const pic = picture(block.key); if (pic) out += '\\pard' + (ctx.inTable ? '\\intbl' : '') + '\\qc ' + pic + '\\par\n'; break; }
        case 'rule': out += '\\pard' + (ctx.inTable ? '\\intbl' : '') + '\\brdrb\\brdrs\\brdrw10\\brsp1\\par\n'; break;
        case 'pagebreak': out += '\\page\n'; break;
        case 'list': out += listRtf(block, ctx.level || 0, ctx); break;
        case 'table': out += tableRtf(block, ctx); break;
        default: break;
      }
    }
    return out;
  };
  const markerOf = (list, level, number) => {
    if (!list.ordered) return '\\u' + (level % 2 ? 9702 : 8226) + '?';
    const n = number;
    if (level % 3 === 0) return n + '.';
    if (level % 3 === 1) return String.fromCharCode(96 + ((n - 1) % 26) + 1) + '.';
    const roman = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x'][(n - 1) % 10] || String(n);
    return roman + '.';
  };
  const listRtf = (list, level, ctx) => {
    let out = '', number = 0;
    for (const item of list.items) {
      number++;
      let first = true;
      for (const block of item.blocks) {
        if (first && (block.t === 'para' || block.t === 'heading')) {
          out += '\\pard' + (ctx.inTable ? '\\intbl' : '') + '\\sa60\\fi-360\\li' + 720 * (level + 1) + ' ' + markerOf(list, level, number) + '\\tab ' + runsRtf(block.runs) + '\\par\n'; first = false;
        } else if (block.t === 'list') { out += listRtf(block, level + 1, ctx); first = false; }
        else { out += blocksRtf([block], ctx); first = false; }
      }
    }
    return out;
  };
  const tableRtf = (table, ctx) => {
    // A table inside a table cell would need nested-table markup that readers do not agree on (its rows ended the outer cell and broke the table): its cells are written one after the other as paragraphs of the outer cell.
    if (ctx.inTable) return table.rows.map(row => row.map(cell => blocksRtf(cell.blocks, ctx)).join('')).join('');
    const columns = Math.max(1, ...table.rows.map(row => row.reduce((sum, cell) => sum + (cell.colspan || 1), 0))), total = 9360, width = Math.floor(total / columns);
    let out = '';
    for (const row of table.rows) {
      out += '\\trowd\\trgaph108\\trleft0';
      let at = 0;
      for (const cell of row) { at += width * Math.max(1, cell.colspan || 1); out += '\\clbrdrt\\brdrs\\brdrw10\\clbrdrl\\brdrs\\brdrw10\\clbrdrb\\brdrs\\brdrw10\\clbrdrr\\brdrs\\brdrw10\\cellx' + at; }
      out += '\n';
      for (const cell of row) {
        const content = cell.blocks.length ? cell.blocks : [{ t: 'para', runs: [] }];
        const inner = blocksRtf(content.map(block => (cell.header && block.t === 'para' ? { ...block, runs: block.runs.map(run => (run.text !== undefined ? { ...run, b: true } : run)) } : block)), { ...ctx, inTable: true });
        out += inner.replace(/\\par\n$/, '') + '\\cell\n';
      }
      out += '\\row\n';
    }
    return out + '\\pard\\par\n';
  };

  let body = '';
  if (doc.cover) { const pic = picture(doc.cover); if (pic) body += '\\pard\\qc ' + pic + '\\par\n\\page\n'; }
  doc.sections.forEach((section, index) => {
    if (index > 0 && section.title) body += '\\page\n';
    body += blocksRtf(section.blocks);
  });
  const info = '{\\info' + (doc.meta.title ? '{\\title ' + rtfText(doc.meta.title) + '}' : '') + ((doc.meta.authors || []).length ? '{\\author ' + rtfText(doc.meta.authors.join('; ')) + '}' : '') + '}';
  const head = '{\\rtf1\\ansi\\ansicpg1252\\deff0\\deflang1033{\\fonttbl{\\f0\\fswiss\\fcharset0 Calibri;}{\\f1\\fmodern\\fcharset0 Consolas;}}' + COLORS + '\n' + info + '\\paperw12240\\paperh15840\\margl1440\\margr1440\\margt1440\\margb1440\\f0\\fs22\n';
  if (leftOut) (doc.notes ||= []).push(leftOut === 1 ? '1 picture was left out because only JPEG and PNG pictures can be written to a Word 97-2003 file.' : leftOut + ' pictures were left out because only JPEG and PNG pictures can be written to a Word 97-2003 file.');
  // The file must be pure 7-bit ASCII (a character above 127 would lose its high byte in the buffer and could turn into a brace or a backslash): whatever got here unescaped is written as \uN? now.
  return Buffer.from((head + body + '}\n').replace(/[^\x00-\x7f]/gu, ch => rtfText(ch)), 'ascii');
}

module.exports = { writeRtf, rtfText };
