'use strict';
// Just enough CSS for the converters: the declarations of simple rules (tag, .class, tag.class, #id, lists of those) that say whether text is bold, italic, underlined, struck through, raised or lowered, how a paragraph is aligned, whether it is hidden
// or set off by an indent. Rules with descendant selectors, pseudo classes, at-rules and the like are skipped (an @media block only counts when it is for every screen: all, screen, no condition). An ebook that gets its italics from <span class="it"> keeps them in the document that is made from it.
const xml = require('./xml.cjs');

// Comments go (an unfinished one runs to the end, as in CSS), and so do the <![CDATA[ ]]> and <!-- --> markers that an XHTML <style> may be wrapped in. A search with indexOf, so that a file of "/*" signs cannot make it slow.
function stripComments(text) {
  const source = String(text);
  let out = '', at = 0;
  for (;;) {
    const open = source.indexOf('/*', at);
    if (open < 0) break;
    out += source.slice(at, open);
    const close = source.indexOf('*/', open + 2);
    if (close < 0) { at = source.length; break; }
    at = close + 2;
  }
  return (out + source.slice(at)).replace(/<!\[CDATA\[|\]\]>|<!--|-->/g, ' ');
}

function parseSelector(source) {
  const text = source.trim();
  if (!text || /[\s>+~\[:*]/.test(text)) return null;
  const match = /^([a-zA-Z][a-zA-Z0-9]*)?((?:\.[\w-]+)*)(#[\w-]+)?$/.exec(text);
  if (!match || (!match[1] && !match[2] && !match[3])) return null;
  const classes = match[2] ? match[2].split('.').filter(Boolean) : [];
  return { tag: match[1] ? match[1].toLowerCase() : '', classes, id: match[3] ? match[3].slice(1) : '', weight: (match[3] ? 100 : 0) + classes.length * 10 + (match[1] ? 1 : 0) };
}

function parseDeclarations(body) {
  const declarations = {};
  for (const part of String(body).split(';')) {
    const colon = part.indexOf(':');
    if (colon < 0) continue;
    const name = part.slice(0, colon).trim().toLowerCase(), value = part.slice(colon + 1).replace(/!important/i, '').trim().toLowerCase();
    if (name && value) declarations[name] = value;
  }
  return declarations;
}

// The end of a quoted string that starts at `at` (the index after its closing quote; a string also ends at a line break, which is not part of it).
function stringEnd(source, at, to) {
  const quote = source[at];
  for (let i = at + 1; i < to; i++) { const c = source[i]; if (c === '\\') i++; else if (c === quote) return i + 1; else if (c === '\n') return i; }
  return to;
}
// The index of the } that closes the { at `open` (`to` when it is never closed).
function blockEnd(source, open, to) {
  let depth = 0;
  for (let i = open; i < to; i++) {
    const c = source[i];
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth <= 0) return i; }
    else if (c === '"' || c === "'") i = stringEnd(source, i, to) - 1;
    else if (c === '\\') i++;
  }
  return to;
}
// The text of a rule's block without blocks nested in it (CSS nesting is not followed).
function withoutBlocks(body) {
  if (body.indexOf('{') < 0) return body;
  let out = '', depth = 0;
  for (const c of body) { if (c === '{') depth++; else if (c === '}') { if (depth) depth--; } else if (!depth) out += c; }
  return out;
}
// Does an @media block apply to a text on a screen whatever the device? Only "all", "screen" and no condition at all do; print, an amzn-mobi / amzn-kf8 variant, or a query on the width do not (the rules inside are left out).
function mediaApplies(query) {
  return String(query).split(',').some(part => { const q = part.trim().toLowerCase(); return q === '' || q === 'all' || q === 'screen' || q === 'only screen' || q === 'only all'; });
}
// One pass over the text, without backtracking, so that an odd or huge file (no braces, a font as a data address, thousands of spaces) is read in time that grows with its size.
function readRules(source, from, to, rules, depth) {
  let at = from;
  while (at < to) {
    let i = at;
    for (; i < to; i++) {
      const c = source[i];
      if (c === '{' || c === ';' || c === '}') break;
      if (c === '"' || c === "'") i = stringEnd(source, i, to) - 1;
      else if (c === '\\') i++;
    }
    if (i >= to) return;
    if (source[i] !== '{') { at = i + 1; continue; }
    const head = source.slice(at, i).trim(), end = blockEnd(source, i, to);
    at = end + 1;
    if (head.startsWith('@')) {
      if (depth < 3 && /^@media\b/i.test(head) && mediaApplies(head.slice(6))) readRules(source, i + 1, end, rules, depth + 1);
      continue;
    }
    const declarations = parseDeclarations(withoutBlocks(source.slice(i + 1, end)));
    for (const piece of head.split(',')) { const selector = parseSelector(piece); if (selector) rules.push({ selector, declarations, order: rules.length }); }
  }
}

// Reads a stylesheet into [{ selector, declarations, order }]. At-rules are left out (@font-face, @page, @import, @supports...), and so are the rules of an @media block that is not for every screen.
function parseStylesheet(text) {
  const rules = [], source = stripComments(text);
  readRules(source, 0, source.length, rules, 0);
  return rules;
}

// The properties a converter cares about, from declarations: bold/italic/underline/strike (true, false or undefined for "not said"), align, sub/sup, hidden, indent, code, smallCaps.
function interpret(declarations) {
  const out = {};
  const weight = declarations['font-weight'];
  if (weight) out.bold = /^(bold|bolder)$/.test(weight) || (/^\d+$/.test(weight) && Number(weight) >= 600) ? true : /^(normal|lighter|\d+)$/.test(weight) ? false : undefined;
  const style = declarations['font-style'];
  if (style) out.italic = /^(italic|oblique)/.test(style) ? true : style === 'normal' ? false : undefined;
  const decoration = declarations['text-decoration-line'] || declarations['text-decoration'];
  if (decoration) {
    if (decoration === 'none') { out.underline = false; out.strike = false; }
    else { if (/underline/.test(decoration)) out.underline = true; if (/line-through/.test(decoration)) out.strike = true; }
  }
  const align = declarations['text-align'];
  if (align && /^(left|right|center|justify)$/.test(align)) out.align = align;
  const vertical = declarations['vertical-align'];
  if (vertical) { if (/^(super|text-top)$/.test(vertical)) out.sup = true; else if (/^(sub|text-bottom)$/.test(vertical)) out.sub = true; }
  if (declarations.display === 'none' || declarations.visibility === 'hidden') out.hidden = true;
  const family = declarations['font-family'];
  if (family && /(courier|consolas|monospace|mono)/.test(family)) out.code = true;
  const variant = declarations['font-variant'];
  if (variant && /small-caps/.test(variant)) out.smallCaps = true;
  const indent = declarations['text-indent'] || declarations['margin-left'] || declarations['padding-left'];
  if (indent) { const match = /^(-?[\d.]+)(em|rem|px|pt|%)?/.exec(indent); if (match && Number(match[1]) > 0) out.indent = true; }
  return out;
}

// A styler answers "what do the style sheets and the style attribute say about this element?".
function createStyler(sheets) {
  const rules = [];
  for (const sheet of sheets || []) rules.push(...parseStylesheet(sheet).map(rule => ({ ...rule, order: rules.length + rule.order })));
  const cache = new Map();
  return function styleOf(node) {
    if (!node || node.type !== 'element') return {};
    const tag = xml.localName(node.name).toLowerCase(), classes = String(node.attrs.class || '').split(/\s+/).filter(Boolean), id = node.attrs.id || '', inline = node.attrs.style || '';
    const key = tag + '|' + classes.join('.') + '|' + id + '|' + inline;
    if (cache.has(key)) return cache.get(key);
    const matching = rules.filter(rule => {
      const s = rule.selector;
      if (s.tag && s.tag !== tag) return false;
      if (s.id && s.id !== id) return false;
      return s.classes.every(name => classes.includes(name));
    }).sort((a, b) => a.selector.weight - b.selector.weight || a.order - b.order);
    const merged = {};
    for (const rule of matching) Object.assign(merged, rule.declarations);
    if (inline) Object.assign(merged, parseDeclarations(inline));
    const result = interpret(merged);
    cache.set(key, result);
    return result;
  };
}

module.exports = { parseStylesheet, parseDeclarations, interpret, createStyler };
