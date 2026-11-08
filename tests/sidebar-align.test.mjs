// Run with: node --test
// The icons of the sidebar tabs are in the same place when the sidebar is closed and when it is open: the headings between the groups take the same room closed (a thin line) as open (their name).
// (lab/t165-sidebar-align.cjs measures the real window; this keeps the rules that do it.)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { withColors } from './theme-css.mjs';
const css = withColors(fs.readFileSync(new URL('../src/renderer/style.css', import.meta.url), 'utf8'));

test('the headings of the sidebar are in the page closed as well as open, so nothing below them moves when the sidebar opens', () => {
  const block = css.slice(css.lastIndexOf('/* The icons of the tabs stay where they are'));
  assert.ok(block.includes('.sidebar .side-label:not([hidden]){display:block;position:relative;overflow:hidden;white-space:nowrap;color:transparent;font-size:10px;line-height:1.7;flex:none;user-select:none}'), 'closed: the heading keeps its room, with no visible name');
  assert.ok(block.includes('.sidebar .side-label:not([hidden])::before{content:"";position:absolute;left:14px;right:14px;top:50%;height:1px;'), 'closed: a thin line stands where the name is');
  assert.ok(block.includes('.sidebar:hover .side-label:not([hidden]),.sidebar:focus-within .side-label:not([hidden]){color:#6f7e8a;') && block.includes('.sidebar:hover .side-label:not([hidden])::before,.sidebar:focus-within .side-label:not([hidden])::before{display:none}'), 'open: the name, no line');
  assert.ok(block.includes('.sidebar:focus-within:not(:hover) .side-label:not([hidden]){display:block;color:transparent;'), 'the keyboard in a closed sidebar keeps it closed');
  assert.ok(css.lastIndexOf('.sidebar:focus-within:not(:hover) .nav-label,') < css.lastIndexOf('/* The icons of the tabs stay where they are'), 'the rules come after the ones that hid the headings, so they win');
  assert.ok(css.includes('.sidebar .side-label[hidden]{display:none}'), 'LIBRARIES is still not there when there is no library folder');
});
