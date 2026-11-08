// Run with: node --test
// Annotations of a text book (1.8.32): a passage selected in an EPUB, KEPUB, MOBI, AZW3, AZW or FB2 book brings up Copy and Annotate; an annotation is a colour,
// the passage, a note, who made it and when; they are listed in the Annotations panel (the marker at the top right) and kept with the book — and in a marked up
// copy of the book written beside it, the original untouched. The old Highlight button is gone.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { ANNOTATION_COLORS, DEFAULT_COLOR, isAnnotationColor, colorHex, makeAnnotation, migrateHighlights, mergeAnnotations, annotationDate, excerpt, tidyPassage } from '../src/renderer/annotations.js';

const require = createRequire(import.meta.url);
const copies = require('../src/main/annotation-copies.cjs');
const markedUp = require('../src/main/marked-up-copies.cjs');
const AdmZip = require('adm-zip');
const read = relative => fs.readFileSync(new URL(relative, import.meta.url), 'utf8');

test('an annotation: the five colours, a passage of one line, the place it was made at, who made it and when', () => {
  assert.deepEqual(ANNOTATION_COLORS.map(color => color.name), ['teal', 'green', 'olive', 'amber', 'purple']); assert.equal(DEFAULT_COLOR, 'teal');
  assert.equal(isAnnotationColor('purple'), true); assert.equal(isAnnotationColor('red'), false); assert.equal(colorHex('purple'), '#8d2f9a'); assert.equal(colorHex('nope'), colorHex('teal'));
  const item = makeAnnotation({ locator: 'epubcfi(/6/4!/4/2,/1:0,/1:5)', engine: 'epub', text: '  The place\n where   I am ', color: 'olive', page: 109, where: 'Page 109', chapter: 'CHAPTER XXXII', author: 'jerem', now: 1791700000000 });
  assert.equal(item.text, 'The place where I am'); assert.equal(item.color, 'olive'); assert.equal(item.note, ''); assert.equal(item.page, 109); assert.equal(item.where, 'Page 109'); assert.equal(item.chapter, 'CHAPTER XXXII'); assert.equal(item.author, 'jerem');
  assert.equal(item.createdAt, 1791700000000); assert.equal(item.updatedAt, 1791700000000); assert.ok(item.id.length > 6); assert.equal(item.engine, 'epub'); assert.equal(item.sectionIndex, null);
  assert.notEqual(makeAnnotation({ locator: 'a', now: 1 }).id, makeAnnotation({ locator: 'a', now: 1 }).id, 'each its own id');
  assert.equal(makeAnnotation({ locator: 'x', engine: 'foliate', sectionIndex: 3, color: 'red' }).color, DEFAULT_COLOR, 'an unknown colour is the first');
  assert.equal(makeAnnotation({ locator: 'x', engine: 'foliate', sectionIndex: 3 }).sectionIndex, 3);
  assert.equal(tidyPassage('a'.repeat(3000)).length, 2000, 'a passage is no longer than a long paragraph');
});

test('the highlights of earlier versions carry over as olive annotations; two lists of one book\'s annotations become one, the newer of a pair kept', () => {
  const carried = migrateHighlights([{ locator: 'epubcfi(/6/2!/4/2,/1:0,/1:4)', engine: 'epub', text: 'old', createdAt: 5 }, { locator: '', engine: 'epub' }, null]);
  assert.equal(carried.length, 1); assert.equal(carried[0].color, 'olive'); assert.equal(carried[0].text, 'old'); assert.equal(carried[0].createdAt, 5);
  const a = makeAnnotation({ locator: 'L1', now: 10 }), b = makeAnnotation({ locator: 'L2', now: 20 }), aNewer = { ...a, note: 'later', updatedAt: 30 };
  assert.deepEqual(mergeAnnotations([a, b], [aNewer]).map(item => item.note), ['later', '']);
  assert.deepEqual(mergeAnnotations([b], [a]).map(item => item.locator), ['L1', 'L2'], 'in the order they were made');
  assert.deepEqual(mergeAnnotations(null, undefined), []);
});

test('the date as the computer writes it, and a passage cut short at a word for a card', () => {
  assert.equal(annotationDate(Date.UTC(2026, 9, 11, 15), 'en-US'), '10/11/2026');
  assert.equal(excerpt('one two three four five six seven', 12), 'one two …'); assert.equal(excerpt('short', 12), 'short'); assert.equal(excerpt('abcdefghijklmnopqrstuvwxyz', 10), 'abcdefghij …');
});

test('a copy of an annotated text book is named like the pen-markings copy of a PDF, and the name says what it is', () => {
  assert.equal(markedUp.markedUpCopyName('Don Quixote.epub', 1, '', 'annotations'), 'Don Quixote (with annotations).epub');
  assert.equal(markedUp.markedUpCopyName('Tale.kepub.epub', 2, '', 'annotations'), 'Tale (with annotations 2).kepub.epub');
  assert.equal(markedUp.markedUpCopyName('Tale.mobi', 1, '', 'annotations'), 'Tale (with annotations).mobi');
  assert.equal(markedUp.originalNameOfCopy('Don Quixote (with annotations).epub'), 'Don Quixote.epub'); assert.equal(markedUp.originalNameOfCopy('Tale (with annotations 2).kepub.epub'), 'Tale.kepub.epub');
  assert.equal(markedUp.isMarkedUpCopyName('Tale (with annotations).fb2'), true); assert.equal(markedUp.isMarkedUpCopyName('Tale (with annotations).txt'), false);
  assert.equal(copies.isTextFormat('KEPUB'), true); assert.equal(copies.isTextFormat('PDF'), false); assert.equal(copies.formatOfFile('/x/Tale (with annotations).kepub.epub'), 'KEPUB'); assert.equal(copies.formatOfFile('a.MOBI'), 'MOBI');
});

test('the annotations as the library keeps them: within bounds, the fields the reader knows, nothing that is not one', () => {
  const kept = copies.sanitizeAnnotations([{ locator: 'L', engine: 'epub', text: 'x'.repeat(5000), color: 'pink', note: 'n', page: '12', where: 'Page 12', author: 'a'.repeat(100), createdAt: 7 }, { locator: 'M', engine: 'foliate', sectionIndex: 2, createdAt: 3, updatedAt: 9 }, { locator: '', engine: 'epub' }, { locator: 'N', engine: 'other' }, 'junk', null]);
  assert.equal(kept.length, 2); assert.equal(kept[0].locator, 'M', 'in the order made'); assert.equal(kept[0].updatedAt, 9); assert.equal(kept[0].sectionIndex, 2);
  assert.equal(kept[1].text.length, 2000); assert.equal(kept[1].color, 'teal'); assert.equal(kept[1].page, 12); assert.equal(kept[1].author.length, 80); assert.equal(kept[1].updatedAt, 7); assert.ok(kept[1].id);
  assert.deepEqual(copies.sanitizeAnnotations('nope'), []);
  assert.deepEqual(copies.parse(copies.serialize([{ locator: 'L', engine: 'epub', text: 't', createdAt: 1, id: 'i' }])).map(item => [item.id, item.text]), [['i', 't']]);
});

test('an EPUB copy carries its annotations inside it, the mimetype entry still first and stored; a MOBI copy carries them in a file beside it; both are read back', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leaf-ann-')), epub = path.join(dir, 'Tale (with annotations).epub'), mobi = path.join(dir, 'Tale (with annotations).mobi');
  const zip = new AdmZip(null, { noSort: true }); zip.addFile('mimetype', Buffer.from('application/epub+zip'), '', 0); zip.addFile('META-INF/container.xml', Buffer.from('<container/>')); zip.addFile('OEBPS/content.opf', Buffer.from('<package/>')); zip.addFile('OEBPS/ch1.xhtml', Buffer.from('<html/>'));
  zip.getEntry('mimetype').header.method = 0;   // stored, as an EPUB's must be
  fs.writeFileSync(epub, zip.toBuffer()); fs.writeFileSync(mobi, Buffer.from('BOOKMOBI'));
  const list = [{ id: 'one', locator: 'epubcfi(/6/2!/4/2,/1:0,/1:4)', engine: 'epub', text: 'the passage', color: 'green', note: 'a note', createdAt: 5 }];
  assert.equal(await copies.writeAnnotationsInto(epub, list, AdmZip), epub);
  const entries = new AdmZip(epub).getEntries().map(entry => entry.entryName);
  assert.equal(entries[0], 'mimetype', 'first'); assert.equal(new AdmZip(epub).getEntry('mimetype').header.method, 0, 'stored'); assert.ok(entries.includes(copies.ANNOTATIONS_ENTRY));
  assert.deepEqual(copies.readAnnotationsFrom(epub, AdmZip).map(item => [item.id, item.text, item.color, item.note]), [['one', 'the passage', 'green', 'a note']]);
  await copies.writeAnnotationsInto(epub, [...list, { ...list[0], id: 'two', createdAt: 6 }], AdmZip);
  assert.equal(new AdmZip(epub).getEntries().filter(entry => entry.entryName === copies.ANNOTATIONS_ENTRY).length, 1, 'written again: one entry, not two'); assert.equal(copies.readAnnotationsFrom(epub, AdmZip).length, 2);
  assert.equal(new AdmZip(epub).readAsText('OEBPS/ch1.xhtml'), '<html/>', 'the book\'s own files are as they were');
  const sidecar = await copies.writeAnnotationsInto(mobi, list, AdmZip);
  assert.equal(sidecar, mobi + '.annotations.json'); assert.equal(fs.readFileSync(mobi, 'utf8'), 'BOOKMOBI', 'the MOBI itself is untouched'); assert.equal(copies.readAnnotationsFrom(mobi, AdmZip)[0].id, 'one');
  assert.deepEqual(copies.copyFiles(mobi), [mobi, sidecar]); assert.deepEqual(copies.copyFiles(epub), [epub]);
  assert.deepEqual(copies.readAnnotationsFrom(path.join(dir, 'missing.epub'), AdmZip), []);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('wired: the library keeps annotations and writes the copy; the reader shows the menu, the sheet and the panel; the Highlight button is gone', () => {
  const main = read('../src/main/main.cjs'), reader = read('../src/renderer/reader.js'), html = read('../src/renderer/index.html'), css = read('../src/renderer/style.css');
  assert.ok(main.includes("annotationCopies = require('./annotation-copies.cjs')"));
  assert.ok(main.includes("web.put('/api/book/:id/annotations', async (req, res) => {") && main.includes("b.annotations = annotationCopies.sanitizeAnnotations(given); let created = null; try { created = await keepAnnotationCopies(b); }"), 'the route keeps them and the copy');
  assert.ok(main.includes("created = await writeBesideOriginal(original, n => markedUp.markedUpCopyName(path.basename(original.path), n, '', 'annotations'), temp => fsp.copyFile(original.path, temp));") && main.includes("await annotationCopies.writeAnnotationsInto(created, annotations, AdmZip);"), 'the first annotation writes a copy of the file beside the original');
  assert.ok(main.includes("for (const member of [original, ...copies.map(file => catalog.find(item => item.path === file))]) if (member && member !== book) member.annotations = annotations.map(item => ({ ...item }));"), 'the original and its copies share the annotations');
  assert.ok(main.includes("if (markedUp.isMarkedUpCopyName(name) && annotationCopies.isTextFormat(annotationCopies.formatOfFile(file))) return annotationCopies.readAnnotationsFrom(file, AdmZip);"), 'a copy that turns up carries them');
  assert.ok(main.includes("if (Array.isArray(old?.highlights) && old.highlights.length) return annotationCopies.sanitizeAnnotations(old.highlights.map(item => ({ ...item, color: 'olive', text: item?.text || '' })));"), 'the highlights of earlier versions carry over');
  assert.ok(main.includes("web.get('/api/whoami', (req, res) => res.json({ userName: localRequest(req) ? userName() : '' }));"), 'who is annotating');
  assert.ok(!main.includes("/api/book/:id/highlights"));
  assert.ok(reader.includes("import { ANNOTATION_COLORS, DEFAULT_COLOR, isAnnotationColor, colorHex, makeAnnotation, tidyPassage, migrateHighlights, mergeAnnotations, annotationDate, excerpt } from './annotations.js';"));
  assert.ok(reader.includes("rendition.on('selected',(cfi,contents)=>{if(touchSelectBusy())return;const selection=contents?.window?.getSelection?.(),text=selection?.toString()||'',range=selection?.rangeCount?selection.getRangeAt(0):null,frame=contents?.document?.defaultView?.frameElement;captureTextSelection(cfi,'epub',text,null,range&&frame?selectionRectIn(frame,range):null,0,aroundRange(range));});"), 'an EPUB selection');
  assert.ok(reader.includes("captureTextSelection(range&&text.trim()?foliateReader?.getCFI(index,range):null,'foliate',text,index,range&&frame?selectionRectIn(frame,range):null,0,aroundRange(range));"), 'a MOBI, AZW3, AZW or FB2 selection');
  assert.ok(reader.includes("function captureTextSelection(locator,engine,text,sectionIndex=null,rect=null,page=0,around=null){const passage=tidyPassage(text);if(!locator||!passage||!annotationsAllowed()){hideSelectionMenu();return;}"), 'the menu over the selection');
  assert.ok(reader.includes("$('selection-copy').onclick=copySelection;$('selection-annotate').onclick=()=>openAnnotationSheet('create');$('reader-annotations-toggle').onclick=()=>toggleAnnotationsPanel();"), 'Copy, Annotate, the marker');
  assert.ok(reader.includes("async function copySelection(){const text=selectionMenu?.text||'';hideSelectionMenu();if(!text)return;try{await navigator.clipboard.writeText(text);toast('Copied to the clipboard.');}"), 'Copy puts the text on the clipboard');
  assert.ok(reader.includes("rendition.annotations.add('highlight',item.locator,{id:item.id},()=>openAnnotationSheet('view',{id:item.id}),'leaf-annotation',{fill:colorHex(item.color),'fill-opacity':'.5','mix-blend-mode':'normal'});") && reader.includes("foliateReader.addAnnotation({value:item.locator,color:colorHex(item.color)});"), 'painted in its colour, clickable');
  assert.ok(reader.includes("box.addEventListener('show-annotation',event=>{annotationClickAt=Date.now();const value=String(event.detail?.value||'');const item=annotationsOf().find(other=>other.engine==='foliate'&&other.locator===value);if(item)openAnnotationSheet('view',{id:item.id});});"));
  assert.ok(reader.includes("const item=makeAnnotation({...state.selection,color:state.color,page:place.page,where:place.where,chapter:place.chapter,author:annotationAuthor});") && reader.includes("currentBook.annotations=[...annotationsOf(),item];drawAnnotation(item);saveAnnotations();closeAnnotationSheet();clearBookSelection();toast('Annotation saved.');"), 'Create');
  assert.ok(reader.includes("fetch('/api/book/'+book.id+'/annotations',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({annotations:book.annotations})})") && reader.includes("if(saved.library)window.dispatchEvent(new CustomEvent('leaf-library',{detail:saved.library}));"), 'saved to the library, which may answer with the library as the copy changed it');
  assert.ok(reader.includes("function deleteAnnotation(id){const item=annotationById(id);if(!item||!currentBook)return;undrawAnnotation(item);currentBook.annotations=annotationsOf().filter(other=>other.id!==id);saveAnnotations();"), 'Delete');
  assert.ok(reader.includes("item.color=isAnnotationColor(state.color)?state.color:item.color;item.note=note;item.updatedAt=Date.now();if(recolored)drawAnnotation(item);saveAnnotations();state.mode='view';renderAnnotationSheet();}"), 'Edit: the colour and the note');
  assert.ok(reader.includes("page.textContent=item.where||('Page '+item.page);page.title='Go to this passage';page.onclick=()=>goToAnnotation(item);") && reader.includes("pen.onclick=()=>openAnnotationSheet('edit',{id:item.id});") && reader.includes("bin.onclick=()=>armDelete(item.id,bin,()=>deleteAnnotation(item.id));"), 'the card: the page, the pen, the bin');
  assert.ok(reader.includes("if(isReflowableText(book)||book.format==='PDF'||isAudioFormat(book.format))restoreAnnotations(book);"), 'on opening (a PDF too, 1.9.51)');
  assert.ok(reader.includes("const on=annotationsAllowed();button.hidden=!on;"), 'the marker for text books and for a PDF with the pen off (1.9.51)');
  assert.ok(!reader.includes('installTextHighlight') && !reader.includes('highlightModeOn') && !reader.includes("'reader-highlight'") && !reader.includes('foliateTextLocator'), 'the old Highlight is gone');
  assert.ok(!html.includes('id="reader-highlight"') && html.includes('id="reader-annotations-toggle"') && html.includes('id="selection-menu"') && html.includes('id="annotation-sheet"') && html.includes('id="annotations-panel"'));
  assert.ok(html.includes('<button type="button" id="selection-copy" role="menuitem">') && html.includes('<button type="button" id="selection-annotate" role="menuitem">'));
  assert.ok(html.includes('id="annotation-sheet-edit"') && html.includes('id="annotation-sheet-delete"') && html.includes('id="annotation-sheet-create"') && html.includes('id="annotation-sheet-note-input"') && html.includes('id="annotation-colors"'));
  assert.match(css, /\.selection-menu\{position:fixed;z-index:12/); assert.match(css, /\.annotation-sheet\{width:100%;max-height:min\(70%,560px\)/); assert.match(css, /\.reader\.annotations-open \.annotations-panel\{display:block\}/); assert.match(css, /\.annotation-color\.chosen\{/);
});
