'use strict';
// Turns an XHTML tree (xml.cjs) into the blocks of the common document model (docmodel.cjs): headings, paragraphs with runs, lists, quotes, tables, pictures. What the style sheets say about bold, italic and so on
// is taken from a styler (css.cjs). Scripts, styles, hidden things and navigation are left out.
const xml = require('./xml.cjs');
const { trimRuns, hasContent } = require('./docmodel.cjs');

const SKIP = new Set(['script', 'style', 'head', 'title', 'meta', 'link', 'noscript', 'template', 'audio', 'video', 'object', 'iframe', 'canvas', 'map', 'rt', 'rp']);
const INLINE = new Set(['a', 'abbr', 'acronym', 'b', 'bdi', 'bdo', 'big', 'cite', 'code', 'del', 'dfn', 'em', 'font', 'i', 'img', 'ins', 'kbd', 'label', 'mark', 'q', 's', 'samp', 'small', 'span', 'strike', 'strong', 'sub', 'sup', 'time', 'tt', 'u', 'var', 'ruby', 'svg', 'image']);
const BLOCK_NAMES = new Set(['address', 'article', 'aside', 'blockquote', 'body', 'dd', 'div', 'dl', 'dt', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'ul', 'center']);
const lower = node => xml.localName(node.name).toLowerCase();

function hasBlockInside(node) {
  for (const child of node.children || []) {
    if (child.type !== 'element') continue;
    if (BLOCK_NAMES.has(lower(child)) || hasBlockInside(child)) return true;
  }
  return false;
}

function mergeFormat(fmt, node, name, style) {
  const out = { ...fmt };
  if (name === 'b' || name === 'strong') out.b = true;
  if (name === 'i' || name === 'em' || name === 'cite' || name === 'dfn' || name === 'var') out.i = true;
  if (name === 'u' || name === 'ins') out.u = true;
  if (name === 's' || name === 'strike' || name === 'del') out.s = true;
  if (name === 'sup') out.sup = true;
  if (name === 'sub') out.sub = true;
  if (name === 'code' || name === 'tt' || name === 'kbd' || name === 'samp') out.code = true;
  if (name === 'a') { const href = String(node.attrs.href || '').trim(); if (/^(https?:|mailto:|ftp:)/i.test(href)) out.href = href; }
  if (style.bold !== undefined) out.b = style.bold || undefined;
  if (style.italic !== undefined) out.i = style.italic || undefined;
  if (style.underline !== undefined) out.u = style.underline || undefined;
  if (style.strike !== undefined) out.s = style.strike || undefined;
  if (style.sup) out.sup = true;
  if (style.sub) out.sub = true;
  if (style.code) out.code = true;
  if (style.smallCaps) out.smallCaps = true;
  for (const key of Object.keys(out)) if (out[key] === undefined) delete out[key];
  return out;
}

const numberOf = value => { const n = parseInt(value, 10); return Number.isFinite(n) && n > 0 ? n : undefined; };

function imageRun(node, ctx) {
  const name = lower(node);
  const src = name === 'img' ? node.attrs.src : (xml.attr(node, 'href') || node.attrs['xlink:href'] || node.attrs.href);
  if (!src) return null;
  const key = ctx.resolveImage ? ctx.resolveImage(src) : null;
  if (!key) return null;
  return { image: { key, alt: String(node.attrs.alt || ''), width: name === 'img' ? numberOf(node.attrs.width) : undefined, height: name === 'img' ? numberOf(node.attrs.height) : undefined } };
}

// Runs from the inline content of a node.
function inlineRuns(nodes, ctx, fmt, runs = []) {
  for (const node of nodes) {
    if (node.type === 'text') {
      const text = ctx.pre ? node.text : node.text.replace(/[ \t\r\n\f]+/g, ' ');
      if (text) runs.push({ text, ...fmt });
      continue;
    }
    if (node.type !== 'element') continue;
    const name = lower(node), style = ctx.styler(node);
    if (SKIP.has(name) || style.hidden) continue;
    if (name === 'br') { runs.push({ br: true }); continue; }
    if (name === 'img') { const run = imageRun(node, ctx); if (run) runs.push(run); continue; }
    if (name === 'svg') { const inner = xml.findFirst(node, child => lower(child) === 'image'); const run = inner && imageRun(inner, ctx); if (run) runs.push(run); continue; }
    if (name === 'image') { const run = imageRun(node, ctx); if (run) runs.push(run); continue; }
    if (name === 'ruby') { inlineRuns(node.children.filter(child => !(child.type === 'element' && (lower(child) === 'rt' || lower(child) === 'rp'))), ctx, fmt, runs); continue; }
    const merged = mergeFormat(fmt, node, name, style);
    if (node.attrs.id && ctx.keepAnchors) runs.push({ anchor: node.attrs.id });
    inlineRuns(node.children, ctx, merged, runs);
  }
  return runs;
}

// Drops the space that follows a space (across runs) and the spaces around line breaks.
function collapse(runs) {
  let afterSpace = true;
  const out = [];
  for (const run of runs) {
    if (run.text !== undefined && !run.code) {
      let text = run.text;
      if (afterSpace && text.startsWith(' ')) text = text.slice(1);
      if (!text) continue;
      afterSpace = text.endsWith(' ');
      out.push({ ...run, text });
    } else {
      afterSpace = run.br ? true : run.text !== undefined ? run.text.endsWith(' ') : false;
      out.push(run);
    }
  }
  return out;
}

function alignOf(node, style, inherited) {
  const attr = String(node.attrs.align || '').toLowerCase();
  if (style.align) return style.align;
  if (/^(left|right|center|justify)$/.test(attr)) return attr;
  if (lower(node) === 'center') return 'center';
  return inherited;
}

function makeParagraph(runs, props, id) {
  const trimmed = trimRuns(collapse(runs));
  if (!hasContent(trimmed)) return null;
  if (trimmed.length === 1 && trimmed[0].image) { const image = trimmed[0].image; return { t: 'image', key: image.key, alt: image.alt, width: image.width, height: image.height, id }; }
  const block = { t: 'para', runs: trimmed };
  if (props.align && props.align !== 'left') block.align = props.align;
  if (props.indent) block.indent = true;
  if (id) block.id = id;
  return block;
}

function listBlock(node, ctx, fmt, props) {
  const items = [];
  for (const child of node.children) {
    if (child.type !== 'element') continue;
    const name = lower(child);
    if (name === 'li' || name === 'dd' || name === 'dt') items.push({ blocks: blocksFrom(child.children, ctx, mergeFormat(fmt, child, name, ctx.styler(child)), props) });
    else if (name === 'ul' || name === 'ol') items.push({ blocks: [listBlock(child, ctx, fmt, props)] });
  }
  return { t: 'list', ordered: lower(node) === 'ol', items: items.filter(item => item.blocks.length) };
}

// A table is { table, captions }: the rows as a table block, and the <caption> as paragraphs (the caller puts them before the table).
function tableBlock(node, ctx, fmt, props) {
  const rows = [], captions = [];
  const collect = parent => {
    for (const child of parent.children) {
      if (child.type !== 'element') continue;
      const name = lower(child);
      if (name === 'caption') {
        const style = ctx.styler(child);
        if (!style.hidden) for (const block of blocksFrom(child.children, ctx, mergeFormat(fmt, child, name, style), props)) captions.push(block);
      } else if (name === 'tr') {
        const cells = [];
        for (const cell of child.children) {
          if (cell.type !== 'element') continue;
          const cellName = lower(cell);
          if (cellName !== 'td' && cellName !== 'th') continue;
          cells.push({ blocks: blocksFrom(cell.children, ctx, mergeFormat(fmt, cell, cellName, ctx.styler(cell)), props), header: cellName === 'th' || undefined, colspan: numberOf(cell.attrs.colspan) });
        }
        if (cells.length) rows.push(cells);
      } else if (name === 'thead' || name === 'tbody' || name === 'tfoot') collect(child);
    }
  };
  collect(node);
  return { table: { t: 'table', rows }, captions };
}

// The text of a <pre>: its text with a line break for every <br>; scripts and hidden things are left out.
function preText(node, ctx, out = []) {
  for (const child of node.children || []) {
    if (child.type === 'text') out.push(child.text);
    else if (child.type === 'element') {
      const name = lower(child);
      if (name === 'br') out.push('\n');
      else if (!SKIP.has(name) && !ctx.styler(child).hidden) preText(child, ctx, out);
    }
  }
  return out;
}

// Blocks from a list of child nodes. fmt is the inline look that is inherited; props the paragraph look (align) that is inherited.
function blocksFrom(nodes, ctx, fmt = {}, props = {}) {
  const blocks = [];
  let runs = [], pendingId = '';
  const flush = () => { const block = makeParagraph(runs, props, pendingId); runs = []; pendingId = ''; if (block) blocks.push(block); };
  for (const node of nodes) {
    if (node.type === 'text') { const text = ctx.pre ? node.text : node.text.replace(/[ \t\r\n\f]+/g, ' '); if (text) runs.push({ text, ...fmt }); continue; }
    if (node.type !== 'element') continue;
    const name = lower(node), style = ctx.styler(node);
    if (SKIP.has(name) || style.hidden) continue;
    if (name === 'nav' || (name === 'section' && /toc|landmarks|page-list/.test(String(xml.attr(node, 'type') || '')))) continue;
    const inlineKind = INLINE.has(name) || name === 'br';
    if (inlineKind && !(name !== 'br' && name !== 'img' && name !== 'svg' && name !== 'image' && hasBlockInside(node))) {
      if (node.attrs.id && !pendingId && runs.length === 0) pendingId = node.attrs.id;
      inlineRuns([node], ctx, fmt, runs);
      continue;
    }
    flush();
    const merged = mergeFormat(fmt, node, name, style), here = { align: alignOf(node, style, props.align), indent: style.indent || props.indent };
    const id = node.attrs.id;
    if (/^h[1-6]$/.test(name)) {
      const heading = trimRuns(collapse(inlineRuns(node.children, ctx, merged)));
      if (hasContent(heading)) { const block = { t: 'heading', level: Number(name[1]), runs: heading }; if (here.align && here.align !== 'left') block.align = here.align; if (id) block.id = id; blocks.push(block); }
    } else if (name === 'p' || name === 'dt' || name === 'address') {
      const block = makeParagraph(inlineRuns(node.children, ctx, merged), here, id);
      if (block) blocks.push(block);
      if (!block && id) blocks.push({ t: 'para', runs: [{ anchor: id }], id });
    } else if (name === 'ul' || name === 'ol' || name === 'dl') {
      const list = name === 'dl' ? { t: 'list', ordered: false, items: node.children.filter(child => child.type === 'element').map(child => ({ blocks: blocksFrom([child], ctx, merged, here) })).filter(item => item.blocks.length) } : listBlock(node, ctx, merged, here);
      if (list.items.length) blocks.push(list);
    } else if (name === 'blockquote') {
      const inner = blocksFrom(node.children, ctx, merged, here);
      if (inner.length) blocks.push({ t: 'quote', blocks: inner });
    } else if (name === 'pre') {
      const text = preText(node, ctx).join('').replace(/\r\n?/g, '\n').replace(/\n$/, '');
      for (const line of text.split('\n')) blocks.push({ t: 'para', runs: [{ text: line, code: true }], code: true });
    } else if (name === 'table') {
      const { table, captions } = tableBlock(node, ctx, merged, here);
      for (const caption of captions) blocks.push(caption);
      if (table.rows.length) blocks.push(table);
    } else if (name === 'hr') {
      blocks.push({ t: 'rule' });
    } else {
      const inner = blocksFrom(node.children, ctx, merged, here);
      if (id && inner.length && !inner[0].id) inner[0] = { ...inner[0], id };
      blocks.push(...inner);
    }
  }
  flush();
  return blocks;
}

// Blocks of a whole XHTML document tree (the contents of its <body>).
function documentBlocks(root, ctx) {
  const body = xml.findFirst(root, node => lower(node) === 'body');
  return blocksFrom(body ? body.children : root.children, ctx);
}

module.exports = { blocksFrom, documentBlocks, inlineRuns, collapse };
