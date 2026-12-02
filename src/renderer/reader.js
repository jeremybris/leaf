import { fetchBookBytes, openEpubDocument, loadEpubLocations } from './epub-source.js';
import 'foliate-js/view.js';
import { Overlayer } from 'foliate-js/overlayer.js';
// The foliate reader outlines its own search results in red; they are painted like every other search hit instead.
Overlayer.outline=(rects,options={})=>Overlayer.highlight(rects,{color:searchHighlightColor(foliateOnYellow),...options});
import { makeBook } from 'foliate-js/view.js';
import { pdfLoaderStatus, acquirePdfDocument, releasePdfDocument } from './pdf-documents.js';
import { toast, nextBookToRead, gpuPreferred, autoColorizePreferred } from './src.js';
import { skippedPages, skipLanding, nextShownPage, shownEnds, PUZZLE_VERSION, LOOK, ITEM_LOOK, TAIL_PAGES, INTERLEAVED_MAX_PAGES, tailPages, findingStands, onSolutionsPage, markedNumbers, markRuns, interleavedAnswers, probePages, probeShowsAnswers, ownNumberProbe, ownNumbers, probeShowsOwnNumbers, matchByOwnNumbers, answersChapter, lastWordPage, samplePage, beyondPages, answerNumberRuns, answerNumbers, answerPageRanges, headingRange, orderedHeadings, matchByHeadings, solutionPointers, pointedPages, refineWithPointers, isPuzzleBook, sectionFromChapters, sectionStart, solutionEntries, classifySolutions, puzzleLabels, numberRegion, assignPuzzleNumbers, trimFrontMatter, matchSolutions, flipDarkBlobs, toGray, fromGray } from './puzzles.js';
import { isRead as bookIsRead } from './read-state.js';
import { shouldGoOn, nextBookAction } from './next-book.js';
import { saveCachedBook, getCachedBookBlob, getPendingProgress, savePendingProgress, clearPendingProgress, readerCacheKey, getReaderCache, setReaderCache } from './offline-store.js';
import { openArchive, getArchivePageCount, extractArchiveImages, isArchiveImage, PAGE_ENGINE_LIMIT } from './archive.js';
import { chaptersFromOutline, outlineChapterLevel, normalizeLabel, stripLeadingPageNumbers, chaptersFromContentsEntries, extractContentsEntries, attachStackedNumbers, repairOcrNumbers, repairNumbersByOrder, hasChapterKeyword, contentsPageScore, contentsRunOf, passesChapterRules, mostLabelsLookLikeFileNames, looksLikeFileName, chapterLabelFromFileName } from './chapters.js';
import { samplePages, marginNumbers, offsetFromSamples, numberingFromLabels, isUselessNumbering, printedLabel, printedToPage, numberingKey, folioRegions, localThreshold, folioWords } from './page-numbers.js';
import { watchSpanLayout } from './span-layout.js';
import { recognizeCanvas, expedite, ocrItems, ocrQuality, ocrStatus, poolLimit } from './ocr.js';
import { refineContentsPage } from './contents-columns.js';
import { pageTextFromItems, normalizeText, normalizeQuery, findMatches, spansCovering } from './search-text.js';
import { detectPanels, readingOrder, ANALYSIS_WIDTH } from './panels.js';
import { sampleIndexes, classifyPageSizes, GEOMETRY_VERSION } from './page-geometry.js';
import { createContinuousViewer } from './pdf-continuous.js';
import { readerTitle } from './reader-title.js';
import { fillFontSelect, fontFaceCss } from './reader-fonts.js';
import { sectionsFromContentsEntries, sectionsFromOutline, headingsForPage, contentsTree } from './sections.js';
import { navigationChapters } from './text-chapters.js';
import { boxOf, coveredBy } from './link-overlap.js';
import { PDF_LINKS_VERSION, analyzeDocument as analyzeLinkDestinations, repairedPage as repairedLinkPage, textItems as linkTextItems } from './pdf-links.js';
import { pageRangeFor, pagesLabel, summaryTitle, summaryHtml, roughWordCount, paragraphsFromLines } from './summary-text.js';
import { speakableChunks, pagesInReadingOrder } from './voice-text.js';
import { summaryPages, splitAcrossPages } from './voice-plan.js';
import { letteringLines, groupLettering, pageBalloons, extendPanelsWithBalloons, balloonPanelIndex, balloonText, balloonSure, orderBalloons } from './balloons.js';
import { PANELS_VERSION, panelCacheKey, packAnalysis, unpackAnalysis, packBalloons, unpackBalloons } from './panel-cache.js';
import { letteringCrops } from './lettering-crops.js';
import { middlePages, bookIsMonochrome, colorWindow, keepBoxes, workingSize } from './colorize.js';
import { pageStepMatch } from './search-step.js';
import { pixelsAreYellowBackground, parseCssColor, isYellowish, searchHighlightColor } from './highlight-color.js';
import * as CFI from 'foliate-js/epubcfi.js';
import { createInk, inkAnnotations } from './ink.js';
import { ANNOTATION_COLORS, DEFAULT_COLOR, isAnnotationColor, colorHex, makeAnnotation, tidyPassage, migrateHighlights, mergeAnnotations, annotationDate, excerpt } from './annotations.js';
import { createAudioPlayer } from './audio-player.js';
import { isAudioFormat, formatClock } from './audio-format.js';
import { pageModel, buildTextLayer, selectionOffsets, makeLocator, parseLocator, passageOf, paintHighlights, annotationAt, ocrWordItems, measuredPart, charAtPoint } from './pdf-annotations.js';
import { createTouchSelect, wordBounds } from './touch-select.js';
import { watchCursorDoc } from './cursor-hide.js';
import { lexiconWords, lexiconKey, saveToLexicon, removeFromLexicon, lexiconEntryFrom, onLexiconChange } from './lexicon.js';
import { createReadClock, TICK_MS } from './read-clock.js';
import { parsePageRanges, formatPageList, orientationFor, printSize, PRINT_LONG_SIDE, MAX_PRINT_PAGES, PREVIEW_LONG_SIDE, paperForLocale, sheetGeometry, pictureOnSheet } from './print-pages.js';
import { readWholeBook, extractPdfPages, restoreDocumentData } from './pdf-documents.js';
import { insertLabels } from './pdf-restore.js';
import { pageInfosFor, landingPage, MAX_EDIT_BYTES, MAX_CHANGED_BYTES, orderPictures, unclearOrderMessage, UNCLEAR_ORDER_TITLE, insertPageInfos } from './page-edit.js';
import { picturesPdf, MAX_PICTURE_PIXELS } from './pictures-pdf.js';
import { createPageOrganizer } from './page-organizer.js';
import { readerPaper, savedColors } from './theme.js';

const $ = id => document.getElementById(id);
if(!Map.prototype.getOrInsertComputed)Object.defineProperty(Map.prototype,'getOrInsertComputed',{configurable:true,writable:true,value:function(key,callback){if(this.has(key))return this.get(key);const value=callback(key);this.set(key,value);return value;}});
if(!WeakMap.prototype.getOrInsertComputed)Object.defineProperty(WeakMap.prototype,'getOrInsertComputed',{configurable:true,writable:true,value:function(key,callback){if(this.has(key))return this.get(key);const value=callback(key);this.set(key,value);return value;}});
// The reader learns a book's page count while opening it; the library keeps that so it never has to open the book a second time just to count pages.
function reportPageCount(book,pageCount){if(!book?.id||!Number.isInteger(pageCount)||pageCount<1||Number(book.pageCount)===pageCount)return;window.dispatchEvent(new CustomEvent('leaf-page-count',{detail:{id:book.id,pageCount}}));}
const validLayouts=new Set(['single','single-height','single-width','single-fit','manga-single-fit','manga-single-height','manga-single-width','manga-single','reading-mode','manga-reading-mode','spread','spread-offset','manga','manga-offset','puzzle']);   // (puzzle: "Puzzle Book", the page on the left and the page with its solution on the right, 1.8.89)
// A PDF whose pages share one width and differ widely in height (an eGuide: web pages printed one after another) is read as
// one continuous scroll, every page fitted to the width (see page-geometry.js and pdf-continuous.js). It has one reading layout,
// 'continuous', which is never saved and cannot be chosen: the layout list is locked while such a book is open.
let pdfContinuous=null;
// Pen markings on the pages of a PDF (see ink.js): drawn in a layer over each page, kept per page, saved into a copy of the book when it is closed.
const pdfTextModels=new Map();let pdfPress=null;
const pdfInk=createInk({ui:{reader:$('reader'),bar:$('ink-bar'),pen:$('reader-pen'),undo:$('ink-undo'),redo:$('ink-redo')},onActiveChange:on=>onPenToggled(on)});
const CONTINUOUS_LAYOUT_NOTE='This document is made of pages of one width and very different heights, so it is read as one continuous scroll, each page fitted to the width.';
// The reader's top bar shows at most 26 characters of the title, then "..." (the whole title is the hover text).
// The line about the book (its author, or its format) is at the top right under the layout selector; when it is cut short its full text is the tooltip.
new MutationObserver(()=>{const element=$('reader-subtitle');element.title=element.textContent;}).observe($('reader-subtitle'),{childList:true,characterData:true,subtree:true});
function setReaderTitle(full){const element=$('reader-title'),shown=readerTitle(full);element.textContent=shown;if(shown!==String(full??'').trim())element.title=String(full);else element.removeAttribute('title');syncSummaryButton();syncVoiceButton();}
function lockLayoutToContinuous(){const select=$('reader-layout');select.value='continuous';select.disabled=true;select.title=CONTINUOUS_LAYOUT_NOTE;}
function unlockLayoutSelect(){const select=$('reader-layout');select.disabled=false;select.title='Page Layout';}
const archiveFormats=new Set(['CBR','CBZ','ZIP','RAR','RAR5','7Z']),imageFormats=new Set(['JPG','JPEG','PNG','GIF','WEBP','BMP','AVIF']);
const isArchiveFormat=format=>archiveFormats.has(format),isImageFormat=format=>imageFormats.has(format),isVisualFormat=format=>isArchiveFormat(format)||isImageFormat(format);
// Panel detection for Animation Mode runs in a worker; if the worker cannot start it runs inline instead. A job is either the pixels of a page scaled
// for analysis, or (1.8.81) the page's file, which the worker decodes and scales itself, off the main thread; its answer then carries the page's size.
let panelWorker=null,panelJobId=0;const panelJobs=new Map();
function startPanelWorker(){if(panelWorker)return;try{panelWorker=new Worker(new URL('./panels-worker.js',import.meta.url),{type:'module'});panelWorker.onmessage=event=>{const job=panelJobs.get(event.data?.id);if(!job)return;panelJobs.delete(event.data.id);if(event.data.error)job.reject(new Error(event.data.error));else job.resolve(event.data);};panelWorker.onerror=()=>{for(const job of panelJobs.values())job.reject(new Error('Panel detection worker failed.'));panelJobs.clear();panelWorker?.terminate();panelWorker=null;};}catch{panelWorker=null;}}
function panelJob(message,transfer){startPanelWorker();if(!panelWorker)return null;const id=++panelJobId;return new Promise((resolve,reject)=>{panelJobs.set(id,{resolve,reject});panelWorker.postMessage({id,...message},transfer);});}
function analyzePanels(imageData,options={}){const job=panelJob({data:imageData.data.buffer,width:imageData.width,height:imageData.height,options},[imageData.data.buffer]);return job?job.then(reply=>reply.result):Promise.resolve().then(()=>detectPanels(imageData.data,imageData.width,imageData.height,options));}
const panelWorkBusy=()=>panelJobs.size>0;
// The balloons of a page are found in a worker of their own (balloons-worker.js, 1.8.81): the shape search took the window's thread one to four seconds
// a page. The jobs wait here, not in the worker, so that the page on screen can go first (`urgent`), and a page read ahead can be brought forward when
// it comes on screen (`group`, see expediteBalloons); without the worker the search runs inline, as it did.
let balloonWorker=null,balloonJobId=0,balloonBusy=false;const balloonJobs=new Map(),balloonQueue=[];
function startBalloonWorker(){if(balloonWorker)return;try{balloonWorker=new Worker(new URL('./balloons-worker.js',import.meta.url),{type:'module'});balloonWorker.onmessage=event=>{const job=balloonJobs.get(event.data?.id);if(!job)return;balloonJobs.delete(event.data.id);balloonBusy=false;if(event.data.error)job.reject(new Error(event.data.error));else job.resolve(event.data.balloons);pumpBalloonJobs();};balloonWorker.onerror=()=>{for(const job of balloonJobs.values())job.reject(new Error('The balloon worker failed.'));balloonJobs.clear();balloonBusy=false;balloonWorker?.terminate();balloonWorker=null;for(const job of balloonQueue.splice(0))job.reject(new Error('The balloon worker failed.'));};}catch{balloonWorker=null;}}
function pumpBalloonJobs(){if(balloonBusy||!balloonWorker||!balloonQueue.length)return;const job=balloonQueue.shift(),id=++balloonJobId;balloonBusy=true;balloonJobs.set(id,job);try{balloonWorker.postMessage({id,...job.message},job.transfer||[]);}catch(error){balloonJobs.delete(id);balloonBusy=false;job.reject(error);pumpBalloonJobs();}}
function balloonJob(message,transfer,{urgent=false,group=null}={}){startBalloonWorker();if(!balloonWorker)return null;return new Promise((resolve,reject)=>{const job={message,transfer,group,resolve,reject};if(urgent)balloonQueue.unshift(job);else balloonQueue.push(job);pumpBalloonJobs();});}
function expediteBalloons(group){if(!group)return;const picked=balloonQueue.filter(job=>job.group===group);for(const job of picked)balloonQueue.splice(balloonQueue.indexOf(job),1);balloonQueue.unshift(...picked);}
// The balloons found among `lines` (as the recognizer reports them, in the pixels of the page drawn `width` x `height`) on `picture` — {blob} the page's
// file, or {bitmap} the page as drawn, which the job takes — by the worker, or here when there is none.
async function findBalloons(picture,width,height,lines,{urgent=false,group=null}={}){const job=balloonJob({blob:picture.blob||null,bitmap:picture.bitmap||null,width,height,lines},picture.bitmap?[picture.bitmap]:[],{urgent,group});if(job)return job;
  const image=picture.bitmap||await createImageBitmap(picture.blob),canvas=document.createElement('canvas');canvas.width=Math.max(1,width);canvas.height=Math.max(1,height);const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(image,0,0,canvas.width,canvas.height);image.close();
  try{const pixels=ctx.getImageData(0,0,canvas.width,canvas.height).data,kept=letteringLines(lines,pixels,canvas.width,canvas.height);return pageBalloons(groupLettering(kept),pixels,canvas.width,canvas.height);}finally{canvas.width=canvas.height=1;}}
function removeReaderLoading(){for(const node of $('viewer').querySelectorAll('.reader-loading'))node.remove();}
let currentBook=null,currentBookBlob=null,currentBookFileUrl='',rendition=null,epub=null,foliateReader=null,epubDirection='ltr',pdfDoc=null,pdfDocumentKey=null,pdfIndexLinks=new Map(),pdfPageNumbering=null,pdfRenderTasks=[],pdfPrefetchTasks=new Set(),pdfPageBitmaps=new Map(),pdfPrefetching=new Map(),pdfPrefetchPlan=0,pdfPage=1,pdfRenderId=0,pdfPanelCache=new Map(),pdfPanelUrls=new Map(),pdfPanelIndex=0,pdfPanelRenderId=0,readerGeneration=0,readerLayout='single-fit',layoutChangedThisSession=false,readerFullscreen=false,readerFullscreenSpan=false,fullscreenQueue=Promise.resolve(),fullscreenWanted='off',fullscreenPending=0,bookOpening=false,readerRotation=0,pendingRotation=null,bookLoaded=false,bookFailed=false,turnedPicture=null,resizeFrame=0,saveTimer=null,pendingSave=null,unconfirmedSave=null,lastSaveKey='',lastSavedPosition=null,comicPages=[],comicUrls=[],comicIndex=0,comicPanelCache=new Map(),comicLetteringCache=new Map(),comicBalloonCache=new Map(),pdfBalloonCache=new Map(),pdfBalloonReady=new Map(),comicPanelIndex=0,comicPanelRenderId=0,pointerStart=null,lastSwipeAt=0,readerPageCount=0,readerScrubCurrent=1,readerChapters=[],readerSections=[],pdfBookmarkRows=[],tocHasNative=false,foliateOnYellow=false,readerScrubbing=false,readerZoom=100,textFontSize=100,epubLocationsReady=false,panStart=null,gesturePointers=new Map(),pinchStart=null;
const api=(url,body)=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).then(response=>{if(response.status===401&&!['127.0.0.1','localhost','::1'].includes(location.hostname))$('remote-login-backdrop').classList.add('open');return response.ok?response.json():Promise.reject(new Error('Could not save reading position'));});
export async function getBookPageCount(book){
  if(book.format==='PDF'){
    const cached=await getCachedBookBlob(book.id),url=cached?URL.createObjectURL(cached):'/api/book/'+book.id+'/file';
    try{const documentProxy=await acquirePdfDocument(url,{url});return documentProxy.numPages;}finally{releasePdfDocument(url);if(cached)setTimeout(()=>URL.revokeObjectURL(url),10000);}
  }
  if(isImageFormat(book.format))return 1;
  const cached=await getCachedBookBlob(book.id);
  if(isArchiveFormat(book.format))return getArchivePageCount(await openArchive(cached&&!(book.bytes>=PAGE_ENGINE_LIMIT)?cached:'/api/book/'+book.id+'/file',book.filename,{bytes:book.bytes,peek:true}));   // (a copy of 2 GiB or more is no use to the page's engine: the library reads such an archive; peek: the list of pages is all that is wanted)
  if(['MOBI','AZW3','AZW','FB2'].includes(book.format)){let blob=cached;if(!blob){const response=await fetch('/api/book/'+book.id+'/file');if(!response.ok)throw new Error('Book file is unavailable');blob=await response.blob();}const file=new File([blob],book.filename||'book.'+book.format.toLowerCase(),{type:book.format==='FB2'?'application/x-fictionbook+xml':'application/octet-stream'}),publication=await makeBook(file),bytes=(publication.sections||[]).reduce((sum,section)=>sum+(Number(section.size)||0),0);return Math.max(1,Math.ceil(bytes/1500));}
  let data;if(cached)data=await cached.arrayBuffer();else{const response=await fetch('/api/book/'+book.id+'/file');if(!response.ok)throw new Error('Book file is unavailable');data=await response.arrayBuffer();}
  if(book.format==='EPUB'||book.format==='KEPUB'){const documentBook=await openEpubDocument(data);try{const locations=await loadEpubLocations(documentBook,book);return Math.max(1,locations.length());}finally{documentBook.destroy();}}
  throw new Error('Unsupported book format');
}
function saveProgressToHost(bookId,data){savePendingProgress(bookId,data).catch(()=>{}).then(()=>api('/api/book/'+bookId+'/progress',data).then(book=>{if(unconfirmedSave===data)unconfirmedSave=null;clearPendingProgress(bookId,data.updatedAt).catch(()=>{});window.dispatchEvent(new CustomEvent('leaf-progress',{detail:book}));mirrorColorTwinProgress(book);}).catch(()=>{}));}
// A page view that cannot close cleanly (foliate's, for a book that never finished opening, throws) must not stop the next book from opening: the reader is let go of all the same.
function quietly(action){try{action();}catch(error){console.warn('Closing the book did not go cleanly:',error);}}
function cleanReader(){$('viewer').classList.remove('is-turning');resetPuzzleState();markReadOnClose();resetReadingWork();   /* (every way a book is let go of, closing it or opening another, passes here with the book still as it was) */
  closePageOrganizer(true);
  readerGeneration++;resetReaderSearch();clearTimeout(saveTimer);clearTimeout(zoomPreviewTimer);zoomPreviewTimer=0;pendingSave=null;unconfirmedSave=null;lastSaveKey='';quietly(()=>rendition?.destroy());rendition=null;quietly(()=>epub?.destroy());epub=null;quietly(()=>foliateReader?.close());quietly(()=>foliateReader?.remove());foliateReader=null;quietly(()=>audioPlayer?.destroy());audioPlayer=null;$('reader').classList.remove('audio-book');hideSelectionMenu();closeAnnotationSheet();$('reader').classList.remove('annotations-open');
  pdfContinuous?.destroy();pdfContinuous=null;pdfInk.reset();unlockLayoutSelect();
  pdfRenderId++;pdfPrefetchPlan++;pdfRenderTasks.forEach(task=>task.cancel());pdfRenderTasks=[];pdfPrefetchTasks.forEach(task=>task.cancel());pdfPrefetchTasks.clear();for(const entry of pdfPageBitmaps.values())entry.bitmap.close();pdfPageBitmaps.clear();pdfPrefetching.clear();pdfTextModels.clear();pdfDoc=null;pdfIndexLinks=new Map();pdfPageNumbering=null;chapterCursor=null;if(pdfDocumentKey){releasePdfDocument(pdfDocumentKey);pdfDocumentKey=null;}pdfPage=1;for(const url of pdfPanelUrls.values())URL.revokeObjectURL(url);pdfPanelUrls.clear();pdfPanelCache.clear();pdfPanelRenderId++;pdfPanelIndex=0;window.removeEventListener('resize',resizePdfPage);window.removeEventListener('resize',resizeComicPanel);
  comicUrls.forEach(url=>URL.revokeObjectURL(url));comicUrls=[];comicPages=[];comicIndex=0;dropComicDecodes();comicSpreadToken++;comicPanelCache.clear();comicPanelPending.clear();comicLetteringCache.clear();comicBalloonCache.clear();comicBalloonReady.clear();pdfBalloonCache.clear();pdfBalloonReady.clear();comicPanelIndex=0;comicPanelRenderId++;resetColorState();for(const control of findingAborts)control.abort();findingAborts.clear();
  stopVoice(true);closeSummaryDialog(true);showSummaryMenu(false);hideReaderWarning();readerOutlineRows=[];exportedText=[];exportingText=false;syncExportButton();
  $('viewer').replaceChildren();$('toc').replaceChildren($('reader-toc-close'));$('reader').classList.remove('toc-open','reader-controls-hidden');$('viewer').classList.remove('pan-mode','dragging','zoomed','pinch-settling');$('viewer').dataset.page='';$('viewer').dataset.renderedZoom='100';document.body.classList.remove('reader-open');readerPageCount=0;readerScrubCurrent=1;readerChapters=[];readerSections=[];pdfBookmarkRows=[];tocHasNative=false;foliateOnYellow=false;readerScrubbing=false;$('reader-scrubber').classList.remove('is-scrubbing');$('reader-prev-chapter').hidden=true;$('reader-next-chapter').hidden=true;epubLocationsReady=false;readerZoom=100;zoomStoppedAt=0;zoomHandoff=null;panStart=null;pointerStart=null;gesturePointers.clear();pinchStart=null;updateReaderScrubber(1,1);updateZoomUi();if(currentBookFileUrl.startsWith('blob:'))URL.revokeObjectURL(currentBookFileUrl);currentBookFileUrl='';currentBookBlob=null;
}
function save(value,extra){
  if(!currentBook||!Number.isFinite(value))return;
  const progress=Math.max(0,Math.min(.999,value)),payload={value:progress,...(extra||{}),atEnd:Boolean(extra&&extra.atEnd),updatedAt:Date.now()},key=Math.round(progress*1000)+'|'+(payload.page||'')+'|'+(payload.scene??'')+'|'+(payload.locator||'')+'|'+(payload.offset??'')+'|'+(payload.atEnd?1:0);
  if(key===lastSaveKey)return;lastSaveKey=key;lastSavedPosition={id:currentBook.id,data:payload};pendingSave=payload;unconfirmedSave=payload;clearTimeout(saveTimer);
  const bookId=currentBook.id;savePendingProgress(bookId,payload).catch(()=>{});saveTimer=setTimeout(()=>{const data=pendingSave;pendingSave=null;saveProgressToHost(bookId,data);},450);
  $('reader-progress').textContent=Math.round(progress*100)+'%';
}
function flushSave(){clearTimeout(saveTimer);if(!currentBook||!pendingSave)return;const data=pendingSave;pendingSave=null;saveProgressToHost(currentBook.id,data);}
/* A book is marked as read when it is CLOSED within its last ten pages (1.9.17, read-state.cjs): as the book closes the reader sends its last position once more, saying it is closing and that it is near the end. Reaching the last page, or any page of the last ten while the book is open, marks nothing. */
const LAST_PAGES_OF_BOOK=10;
/* The page the open book is at and how many pages it has, as the book counts them: the last page on show for a PDF or a comic (the page on top for a scrolling document), an EPUB by its own pages, a MOBI, AZW3 or FB2 by the pages the library counts for it. null when that is not known. */
function closingPlace(last){
  if(pdfDoc&&pdfContinuous){const position=pdfContinuous.position();return{page:position.page,total:pdfDoc.numPages};}
  if(pdfDoc)return{page:Math.max(...pageGroup(pdfDoc.numPages,pdfPage)),total:puzzleClosingEnds(pdfDoc.numPages).last};
  if(comicPages.length)return{page:Math.max(...pageGroup(comicPages.length,comicIndex+1)),total:puzzleClosingEnds(comicPages.length).last};
  const value=Number(last?.data?.value),total=epub&&epubLocationsReady?readerPageCount:Number(currentBook?.pageCount)||0;
  return Number.isFinite(value)&&total>0?{page:1+Math.round(value*(total-1)),total}:null;
}
/* In the last ten pages: from page total-9 on, but never the first page of a book of more than one page (a short book opened and closed at its first page was not read). */
function nearEndOfBook(last){if(typeof audioPlayer!=='undefined'&&audioPlayer)return audioPlayer.nearEnd();const place=closingPlace(last);return Boolean(place)&&place.total>0&&place.page>=Math.max(place.total-LAST_PAGES_OF_BOOK+1,place.total>1?2:1);}
/* Sends the closing position once more with the word that the book is closing near its end: true when it was sent. The position kept is let go (a book that never saved one is not given another book's). */
function markReadOnClose(){if(rotatingBook)return false;   /* (the same book opened again, turned or with its pages changed: not a close) */
  const last=lastSavedPosition;lastSavedPosition=null;if(!currentBook||!last||last.id!==currentBook.id||!nearEndOfBook(last))return false;saveProgressToHost(currentBook.id,{...last.data,closing:true,nearEnd:true,updatedAt:Date.now()});return true;}
function isManga(){return readerLayout.startsWith('manga');}
// Animation Mode and Animation Mode - Manga: the page shown panel by panel; the Manga one reads the panels right to left (and turns pages the Manga way, as isManga says).
function isAnimation(){return readerLayout==='reading-mode'||readerLayout==='manga-reading-mode';}
// Animation Mode and Animation Mode - Manga (1.9.26) are offered only for a book in which panels were found. When a book is opened for the first time Leaf looks for panels in a few of its pages in the background
// (probePanels: up to six pages spread over the book; a page counts when its panels are found with confidence and there are two or more); the verdict is kept with the book's other findings (reader cache), so the
// next opening knows at once. While it is not known the two are offered as before; a book that is in one of them already keeps them offered; a file that is not a comic or a PDF never has them.
let panelVerdict=null;   // { id, found } of the book looked at
// The Manga button (1.9.28): Manga mode is on while the orientation is a Manga one. The button turns an orientation into its twin (2 Pages - Offset <-> 2 Pages - Manga Offset), and the list shows only the orientations of the mode.
const MANGA_TWIN={'single-fit':'manga-single-fit','single-height':'manga-single-height','single-width':'manga-single-width','spread':'manga','spread-offset':'manga-offset','reading-mode':'manga-reading-mode'};
function mangaTwin(layout){return MANGA_TWIN[layout]||Object.keys(MANGA_TWIN).find(key=>MANGA_TWIN[key]===layout)||null;}
function syncMangaButton(){const button=$('reader-manga');if(!button)return;button.classList.toggle('on',isManga());button.setAttribute('aria-pressed',isManga()?'true':'false');button.disabled=!mangaTwin(readerLayout);}
function syncAnimationOptions(){const visual=!!currentBook&&(currentBook.format==='PDF'||isVisualFormat(currentBook.format)),noPanels=!!currentBook&&!isAnimation()&&(!visual||(panelVerdict?.id===currentBook.id&&panelVerdict.found===false));for(const option of [...$('reader-layout').options]){if(!mangaTwin(option.value))continue;const wrongMode=option.value.startsWith('manga')!==isManga(),hide=wrongMode||(option.value.endsWith('reading-mode')&&noPanels);option.hidden=hide;option.disabled=hide;}syncMangaButton();}
function toggleMangaMode(){const twin=mangaTwin(readerLayout);if(!twin||!currentBook)return;$('reader-layout').value=twin;applyLayout();syncAnimationOptions();const manga=isManga();currentBook.manga=manga?'yes':'no';fetch('/api/book/'+encodeURIComponent(currentBook.id)+'/manga',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({manga,manual:true})}).catch(()=>{});}
function panelSamples(total){const picks=new Set();for(let step=1;step<=6;step++)picks.add(Math.max(1,Math.min(total,Math.round(total*step/7))));return [...picks];}
async function panelSampleFound(book,number){
  if(book.format==='PDF'){const key=panelCacheKey('panels',book,'pdf'+number);let analysis=unpackAnalysis(await getReaderCache(key).catch(()=>null));if(!analysis){const page=await pdfDoc.getPage(number),base=page.getViewport({scale:1}),scale=Math.min(1.25,700/base.width,1000/base.height),viewport=page.getViewport({scale}),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.ceil(viewport.width));canvas.height=Math.max(1,Math.ceil(viewport.height));try{await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;}finally{page.cleanup();}const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.9));if(!blob)return false;analysis=await detectPanelRecord({name:'page.jpg',data:blob});}return !!analysis&&analysis.confident&&analysis.panels.length>1;}
  const analysis=await detectComicPanels(number-1,false);return !!analysis&&analysis.confident&&analysis.panels.length>1;
}
async function probePanels(book,generation){
  const alive=()=>generation===readerGeneration&&currentBook===book,key=book?.id?readerCacheKey('panel-probe',book)+':v'+PANELS_VERSION:null;
  if(!(book.format==='PDF'||isVisualFormat(book.format))){syncAnimationOptions();return null;}
  try{const kept=key?await getReaderCache(key):null;if(kept&&typeof kept.found==='boolean'){if(alive()){panelVerdict={id:book.id,found:kept.found};syncAnimationOptions();return kept.found;}return null;}}catch{}
  const total=book.format==='PDF'?pdfDoc?.numPages||0:comicPages.length;if(!total)return null;
  let found=false;
  for(const number of panelSamples(total)){await new Promise(resolve=>setTimeout(resolve,400));if(!alive())return null;try{if(await panelSampleFound(book,number)){found=true;break;}}catch(error){console.warn('Panels could not be looked for on page '+number+':',error);}}
  if(!alive())return null;panelVerdict={id:book.id,found};if(key)setReaderCache(key,{found});syncAnimationOptions();return found;
}
// (2.0.14: Manga or not is the book's, not the file's. A copy downloaded from a shared library starts with the host's word, and a copy made here with its book's: marked-up-copies.cjs.)
// Manga or not (1.9.26). A book in a folder called Manga is Manga (the scan says so). Any other book is looked at ONCE, the first time it is opened: Manga when panels were found (probePanels) and it is black and white
// (detectMonochromeBook, the colourizer's own look); otherwise Not Manga. The verdict is kept with the book (PUT /api/book/:id/manga). A Manga book that nobody gave an orientation is shown in 2 Pages - Manga Offset at once.
async function classifyBook(book,generation){
  if(/\.(epub|kepub|mobi|azw3?|fb2)$/i.test(book.filename||book.path||''))return;
  const found=await probePanels(book,generation);
  if(found!==true&&found!==false)return;
  if(book.remote||book.manga==='yes'||book.manga==='no'||generation!==readerGeneration||currentBook!==book)return;
  let manga=false;
  if(found){await detectMonochromeBook(generation);if(generation!==readerGeneration||currentBook!==book)return;manga=colorState.mono===true||/ \(in colour(?: \d+)?\)\.[a-z0-9.]+$/i.test(String(book.filename||''));}   /* (2.0.14: a copy Leaf coloured was black and white: its pages in colour do not make it Not Manga) */
  let reply=null;try{const response=await fetch('/api/book/'+encodeURIComponent(book.id)+'/manga',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({manga})});reply=response.ok?await response.json():null;}catch{}
  if(!reply||generation!==readerGeneration||currentBook!==book)return;
  book.manga=reply.manga;
  const target=reply.layoutSet?mangaTwin(readerLayout):reply.layout;if(reply.manga==='yes'&&!layoutChangedThisSession&&!isManga()&&target&&target.startsWith('manga')&&validLayouts.has(target)&&!isPuzzleLayout()&&!pdfContinuous){readerLayout=target;$('reader-layout').value=readerLayout;book.layout=readerLayout;syncPageDirection();syncPenButton();syncAnimationOptions();if(book.format==='PDF'){$('viewer').dataset.page='';showPdfPage(pdfPage);}else if(isVisualFormat(book.format))renderComicSpread();}
}
function isPuzzleLayout(){return readerLayout==='puzzle';}
// (Android port) The Puzzle Book layout shows no answers page (puzzles.js: skippedPages): the pages skipped (null: none), the page shown for one asked for (`from`: the page
// shown before, which gives the direction of travel; 0 or the same page: none), the pages shown on from a page (0: none), and the first and last pages shown.
let puzzleComicShown={generation:-1,page:0},puzzleSkipMemo=null;
function puzzleTotal(){return pdfDoc?pdfDoc.numPages:comicPages.length;}
function puzzleSkipped(){if(!isPuzzleLayout()||pdfContinuous||isAnimation())return null;const result=puzzleState.result,total=puzzleTotal();if(!result||result.puzzle!==true||!total)return null;if(puzzleSkipMemo?.result!==result||puzzleSkipMemo.total!==total||puzzleSkipMemo.generation!==readerGeneration)puzzleSkipMemo={result,total,generation:readerGeneration,skipped:skippedPages(result,total)};return puzzleSkipMemo.skipped;}
function puzzleLand(requested,from){const skipped=puzzleSkipped();if(!skipped)return requested;const total=puzzleTotal(),page=Math.max(1,Math.min(total,Math.floor(Number(requested))||1));return skipLanding(skipped,total,page,from>0?Math.sign(page-from):0);}
function puzzleAhead(center,step,total){const skipped=puzzleSkipped();if(!skipped)return center+step;const once=nextShownPage(skipped,total,center,step);return step===2?(once?nextShownPage(skipped,total,once,1):0):once;}
function puzzleEnds(total){return shownEnds(puzzleSkipped(),total);}
// (the end of the book as it closes: cleanReader lets the finding go just before markReadOnClose looks, so the pages skipped last in this book are taken)
function puzzleClosingEnds(total){if(puzzleState.result)return puzzleEnds(total);const memo=puzzleSkipMemo;return shownEnds(isPuzzleLayout()&&!pdfContinuous&&memo&&memo.generation===readerGeneration&&memo.total===total?memo.skipped:null,total);}
// "Puzzle Book" is in the list of orientations only for a book that was found to be a puzzle book, or that is in that orientation already (chosen for it before): for any other book it is not offered.
function syncPuzzleOption(){const option=[...$('reader-layout').options].find(item=>item.value==='puzzle');if(!option)return;const offer=puzzleState.result?.puzzle===true||isPuzzleLayout();option.hidden=!offer;option.disabled=!offer;}
// The panels of a page in the order they are read: as found (left to right, then down) or, in Animation Mode - Manga, right to left, then down.
function panelsInOrder(analysis){return isManga()?readingOrder(analysis.panels,true):analysis.panels;}
// In an Animation Mode only the panel on screen is shown: the rest of the page, which would show around and behind
// it, is cut away (clip-path) and the frame behind is black. A page shown whole (no panels found) is not cut.
function maskToPanel(image,panel,analysis,scale,multiple){if(!multiple){image.style.clipPath='';return;}const top=Math.max(0,panel.y*scale),left=Math.max(0,panel.x*scale),right=Math.max(0,(analysis.width-panel.x-panel.w)*scale),bottom=Math.max(0,(analysis.height-panel.y-panel.h)*scale);image.style.clipPath='inset('+top.toFixed(1)+'px '+right.toFixed(1)+'px '+bottom.toFixed(1)+'px '+left.toFixed(1)+'px)';}
// The fit of a 1 Page orientation, Manga or not: manga-single-height is read as single-height, and so on (a Manga orientation differs only in the direction, see isManga).
function singleFit(){return readerLayout.replace(/^manga-/,'');}
function isSingleLayout(){return readerLayout==='single'||readerLayout==='single-height'||readerLayout==='single-width'||readerLayout==='single-fit'||readerLayout.startsWith('manga-single')||readerLayout==='manga-reading-mode'||readerLayout==='reading-mode';}
function pageGroup(total,current){
  const page=Math.max(1,Math.min(total,Math.floor(current)||1));if(isSingleLayout()||readerLayout==='continuous'||readerLayout==='puzzle')return[page];
  const offset=readerLayout==='spread-offset'||readerLayout==='manga-offset';if(offset&&page===1)return[1];
  const start=offset?2+Math.floor((page-2)/2)*2:1+Math.floor((page-1)/2)*2;return start+1<=total?[start,start+1]:[start];
}
// The book's own page numbers are shown once they are known (see page-numbers.js); until then, positions in the file.
function readerPageLabel(page){return currentBook?.format==='PDF'&&pdfPageNumbering?printedLabel(pdfPageNumbering,page):String(page);}
// The number at the foot of the reader reads "21 / 84" (two pages "21–22 / 84", a panel "5 · 2/3 / 84"). What comes before the slash is a box in which a page number can be typed: it holds the page the reader is on; a number sent with
// Enter takes the reader to that page; anything else (Escape, a click elsewhere, no number, a page the book does not have) puts back what was there. A text with no slash ("37%", "Analyzing panels…") is shown as it is.
let pageIndicatorText='',pageInputShown='';
function fitPageInput(){const input=$('page-input');input.style.width=(Math.max(2,input.value.length)+1)+'ch';}
function setPageIndicator(text){
  pageIndicatorText=String(text??'');const holder=$('page-indicator'),input=$('page-input'),extra=$('page-extra'),rest=$('page-rest'),cut=pageIndicatorText.lastIndexOf(' / ');holder.dataset.text=pageIndicatorText;
  if(cut<0){pageInputShown='';input.hidden=true;extra.hidden=true;extra.textContent='';rest.textContent=pageIndicatorText;voiceViewChanged(pageIndicatorText);return;}
  const before=pageIndicatorText.slice(0,cut),dot=before.indexOf(' · '),number=dot<0?before:before.slice(0,dot),tail=dot<0?'':before.slice(dot);
  pageInputShown=number;input.hidden=false;extra.hidden=!tail;extra.textContent=tail;rest.textContent=pageIndicatorText.slice(cut+1);
  if(document.activeElement!==input){input.value=number;fitPageInput();}
  voiceViewChanged(pageIndicatorText);
}
// The page a typed number means: a whole number as the book counts its pages (its printed numbers once they are known, see readerPageLabel), or null when it is not a number or the book has no such page.
function pageForTypedNumber(text){const typed=String(text??'').trim();if(!/^\d{1,7}$/.test(typed))return null;const number=Number(typed),total=Math.max(1,Math.floor(Number(readerPageCount)||1));if(number<1)return null;if(currentBook?.format==='PDF'&&pdfPageNumbering)return printedToPage(pdfPageNumbering,number,total);return number<=total?number:null;}
function revertPageInput(){const input=$('page-input');input.value=pageInputShown;fitPageInput();}
function commitPageInput(){const input=$('page-input'),page=pageForTypedNumber(input.value);if(input.value.trim()!==pageInputShown&&page!==null&&page!==readerScrubCurrent){if(currentBook?.format!=='PDF')pageInputShown=String(page);navigateToPage(page);}revertPageInput();input.blur();}
function pageIndicator(pages,total){return(pages.length===2?readerPageLabel(pages[0])+'–'+readerPageLabel(pages[1]):readerPageLabel(pages[0]))+' / '+readerPageLabel(total);}
function refreshPdfPageDisplay(){if(!pdfDoc||currentBook?.format!=='PDF')return;const total=pdfDoc.numPages;if(!isAnimation())setPageIndicator(pageIndicator(pageGroup(total,pdfPage),total));else{const cut=pageIndicatorText.lastIndexOf(' / ');if(cut>=0){const before=pageIndicatorText.slice(0,cut),dot=before.indexOf(' · ');setPageIndicator(readerPageLabel(pdfPage)+(dot<0?'':before.slice(dot))+' / '+readerPageLabel(total));}}updateReaderScrubber(pdfPage,total);}
function updateReaderScrubber(page,total=readerPageCount){
  queueMicrotask(syncNextBookButton);
  const range=$('reader-scrub-range'),count=Math.max(1,Math.floor(Number(total)||1)),current=Math.max(1,Math.min(count,Math.floor(Number(page)||1)));
  if(current!==readerScrubCurrent&&chapterCursor!==null){const target=readerChapters[chapterCursor],range_=visiblePageRangeFor(current);if(!target||target.page<range_.first-1||target.page>range_.last+1)chapterCursor=null;}
  readerPageCount=count;readerScrubCurrent=current;range.min='1';range.max=String(count);range.value=String(current);range.disabled=count<=1;$('reader-scrub-start').textContent=readerPageLabel(1);$('reader-scrub-total').textContent=readerPageLabel(count);$('reader-scrub-page-number').textContent=scrubPageLabel(current);
  const percent=count<=1?0:(current-1)/(count-1);$('reader-scrub-page').style.left=(scrubShare(percent)*100)+'%';updateScrubChapterLabel(current);updateReaderHeadings(current);syncPenButton();renderChapterTicks();renderSearchMarks();updateChapterButtons(current);
}
function previewReaderPage(page){const range=$('reader-scrub-range'),count=Math.max(1,readerPageCount),current=Math.max(1,Math.min(count,Math.floor(Number(page)||1)));readerScrubCurrent=current;$('reader-scrub-page-number').textContent=scrubPageLabel(current);$('reader-scrub-page').style.left=(scrubShare(count<=1?0:(current-1)/(count-1))*100)+'%';range.value=String(current);$('reader-scrubber').classList.add('is-scrubbing');readerScrubbing=true;updateScrubChapterLabel(current);updateChapterButtons(current);}
function updateZoomUi(){const value=Math.round(readerZoom);$('reader-zoom-range').value=String(value);$('reader-zoom-value').textContent=value+'%';}
const reflowableFormats=new Set(['EPUB','KEPUB','MOBI','AZW3','AZW','FB2']);
function isReflowableText(book=currentBook){return !!book&&reflowableFormats.has(book.format);}
function updateTextControls(){const size=Math.max(70,Math.min(200,Math.round(textFontSize/10)*10));textFontSize=size;$('reader-text-size-value').textContent=size+'%';$('reader-text-control').hidden=!isReflowableText();$('reader').classList.toggle('text-book',isReflowableText());syncAnnotationControls();}   // (a text book has no zoom and no print button at the foot — the text size is its control, Ctrl+P prints; see .text-book in the style)
// The font and size chosen for a text book are kept with the book (its record in the library, so that they travel with it: to its copies, and between a host's book and a downloaded copy),
// and on this computer as well (for a book opened from outside the library, and for the library's books until it answers).
function textPreferences(){let local={};try{local=JSON.parse(localStorage.getItem('leaf-text-preferences:'+currentBook.id)||'{}');}catch{}const kept=currentBook?.text;return kept&&typeof kept==='object'&&(kept.font||kept.size)?{...local,...kept}:local;}
function saveTextPreferences(){if(!currentBook)return;const text={font:$('reader-font-select').value,size:textFontSize};try{localStorage.setItem('leaf-text-preferences:'+currentBook.id,JSON.stringify(text));}catch{}if(!currentBook.loose){currentBook.text={...text,updatedAt:Date.now()};fetch('/api/book/'+currentBook.id+'/text',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(text)}).catch(()=>{});}applyTextSettings();}
// A bundled font (reader-fonts.js) is given to the book's own page with its @font-face rules: a book is drawn in a page of its own, which does not have the fonts of the window.
function setBookFontFaces(doc,css){if(!doc?.head)return;let style=doc.querySelector('style[data-leaf-fonts]');if(!css){style?.remove();return;}if(!style){style=doc.createElement('style');style.dataset.leafFonts='true';doc.head.appendChild(style);}if(style.textContent!==css)style.textContent=css;}
function applyTextSettings(){if(!isReflowableText())return;const font=$('reader-font-select').value||'Georgia, serif';const faces=fontFaceCss(font,location.origin);if(rendition){try{rendition.themes.override('font-family',font);rendition.themes.fontSize(textFontSize+'%');for(const contents of rendition.getContents?.()||[])setBookFontFaces(contents.document,faces);}catch{}}
  if(foliateReader){const size=textFontSize+'%',styleText=faces+`html{font-size:${size}!important;--overlayer-highlight-opacity:.5}body{font-family:${font}!important;font-size:1em!important}body *{font-family:${font}!important;font-size:inherit!important;line-height:1.55!important}`;for(const {doc} of foliateReader.renderer?.getContents?.()||[]){if(!doc)continue;const bare=!docHasOwnBackground(doc);let style=doc.querySelector('style[data-leaf-reader-style]');if(!style){style=doc.createElement('style');style.dataset.leafReaderStyle='true';doc.head.appendChild(style);}style.textContent=styleText+(bare?foliateDarkPage():'');}}
}
// ---- Audiobooks (1.9.52; audio-player.js is the player, audio-files.cjs reads the files): an audiobook is shown by a player in the place of a page. The position is kept like a page: value is how far through the book, locator "a:<milliseconds>"
// where it is. Bookmarks are annotations of the engine 'audio' (so they are kept, copied to a downloaded copy and synced with the host like the others).
let audioPlayer=null;
async function readAudiobook(book,generation){
  setLoadStage('reading the audiobook');
  const response=await fetch('/api/book/'+encodeURIComponent(book.id)+'/audio-info');
  if(generation!==readerGeneration)return;
  if(!response.ok)throw new Error(response.status===410?'This audiobook is no longer available. It may have been moved or deleted from your computer.':'This audiobook could not be read.');
  const info=await response.json();if(generation!==readerGeneration)return;
  if(!info.tracks?.length)throw new Error('There is no sound in this audiobook.');
  removeReaderLoading();$('reader').classList.add('audio-book');
  const id=encodeURIComponent(book.id);
  audioPlayer=createAudioPlayer({root:$('viewer'),book,info,host:{trackUrl:index=>'/api/book/'+id+'/audio-track?i='+index,coverUrl:'/api/book/'+id+'/cover'+(book.coverStamp?'?v='+book.coverStamp:''),storage:window.localStorage,toast,
    save:(value,extra)=>save(value,extra),bookmarks:()=>annotationsOf().filter(item=>item.engine==='audio'),
    addBookmark:(positionMs,title)=>{const item=makeAnnotation({locator:'a:'+Math.round(positionMs),engine:'audio',text:title,where:formatClock(positionMs/1000),author:annotationAuthor});currentBook.annotations=[...annotationsOf(),item];saveAnnotations(true);},
    removeBookmark:bookmarkId=>{currentBook.annotations=annotationsOf().filter(item=>item.id!==bookmarkId);saveAnnotations(true);}}});
}
// ---- Annotations of a text book (see annotations.js for what one is) -------------------------------------------------
// Selecting text in an EPUB, KEPUB, MOBI, AZW3, AZW or FB2 book brings up a small menu over the selection: Copy puts the text on the
// clipboard, Annotate opens the Create Annotation sheet (a colour, then Create). An annotation is painted over its passage in its
// colour and is clickable: the View Annotation sheet shows who made it and when, the passage, the note, with Edit (the colour, a note
// written under the passage) and Delete. The marker button at the top right opens the Annotations panel, which lists them all: the
// page button goes to the passage, the pen edits the note, the bin deletes. The annotations are kept with the book in the library
// (and on this computer until the library can be reached); the library writes a marked up copy of the book beside it for them.
let selectionMenu=null,annotationSheet=null,annotationAuthor='',annotationLastColor=DEFAULT_COLOR,annotationDeleteArmed='',annotationClickAt=0;
try{annotationLastColor=isAnnotationColor(localStorage.getItem('leaf-annotation-color'))?localStorage.getItem('leaf-annotation-color'):DEFAULT_COLOR;}catch{}
fetch('/api/whoami').then(response=>response.ok?response.json():{}).then(data=>{annotationAuthor=String(data?.userName||'');}).catch(()=>{});
function annotationsOf(){return Array.isArray(currentBook?.annotations)?currentBook.annotations:[];}
function annotationById(id){return annotationsOf().find(item=>item.id===id)||null;}
function localAnnotations(bookId){try{const value=JSON.parse(localStorage.getItem('leaf-book-annotations:'+bookId)||'[]');return Array.isArray(value)?value:[];}catch{return[];}}
// The book's annotations as they were last saved: the library's, and this computer's (from a save the library could not take), made one; the highlights of earlier versions carried over.
function restoreAnnotations(book){const kept=mergeAnnotations(Array.isArray(book.annotations)&&book.annotations.length?book.annotations:migrateHighlights(book.highlights),localAnnotations(book.id));if(JSON.stringify(kept)!==JSON.stringify(book.annotations||[])){book.annotations=kept;currentBook=book;saveAnnotations(true);}}
function saveAnnotations(quiet=false){if(!currentBook)return;currentBook.annotations=annotationsOf();try{localStorage.setItem('leaf-book-annotations:'+currentBook.id,JSON.stringify(currentBook.annotations));}catch{}renderAnnotationPanel();
  const book=currentBook;fetch('/api/book/'+book.id+'/annotations',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({annotations:book.annotations})}).then(response=>response.ok?response.json():Promise.reject(response.status)).then(saved=>{if(currentBook===book)book.annotations=annotationsAfterSave(book.annotations,saved.annotations);if(saved.library)window.dispatchEvent(new CustomEvent('leaf-library',{detail:saved.library}));window.dispatchEvent(new CustomEvent('leaf-annotations',{detail:{id:book.id,annotations:book.annotations}}));if(currentBook===book){renderAnnotationPanel();repaintPdfHighlights();}}).catch(status=>{if(quiet)return;toast(status===400||status===413?'The annotations could not be kept: a book holds up to '+MAX_ANNOTATIONS_PER_BOOK+' of them.':'Annotation saved on this computer; it will reach the library when it can be reached.');});}
/* What the library answered, but for the annotations of a PDF that it did not take back (a library from before 1.9.51 does not know them): those are kept here. */
function annotationsAfterSave(sent,saved){if(!Array.isArray(saved))return sent;const back=new Set(saved.map(item=>item.id)),lost=(Array.isArray(sent)?sent:[]).filter(item=>item.engine==='pdf'&&!back.has(item.id));return lost.length?[...saved,...lost]:saved;}
// The selection: `rect` is where the selected text is on the screen (the frame's place added to the range's), for placing the menu.
function selectionRectIn(frame,range){try{const r=range.getBoundingClientRect(),f=frame?.getBoundingClientRect?.()||{left:0,top:0};return {left:f.left+r.left,top:f.top+r.top,right:f.left+r.right,bottom:f.top+r.bottom};}catch{return null;}}
function captureTextSelection(locator,engine,text,sectionIndex=null,rect=null,page=0,around=null){const passage=tidyPassage(text);if(!locator||!passage||!annotationsAllowed()){hideSelectionMenu();return;}selectionMenu={locator,engine,text:passage,sectionIndex:Number.isInteger(sectionIndex)&&sectionIndex>=0?sectionIndex:null,...(page>0?{page}:{}),...(around?{around}:{})};showSelectionMenu(rect);}
function showSelectionMenu(rect){const menu=$('selection-menu');menu.hidden=false;const width=menu.offsetWidth||220,height=menu.offsetHeight||64,room=document.documentElement.clientWidth,bottom=document.documentElement.clientHeight;
  const centre=rect?(rect.left+rect.right)/2:room/2;let left=Math.max(8,Math.min(room-width-8,centre-width/2)),top=rect?rect.top-height-10:bottom/2;if(top<60)top=rect?Math.min(bottom-height-8,rect.bottom+10):60;menu.style.left=Math.round(left)+'px';menu.style.top=Math.round(top)+'px';defineSelectedWord(rect);}
function hideSelectionMenu(){const menu=$('selection-menu');if(menu)menu.hidden=true;selectionMenu=null;hideWordDefinition();}
// The text just before and after a selection (up to 40 letters each, when it is in one text node), for the definition of a word that was selected only in part.
function aroundText(full,start,end){
  const text=String(full),raw=text.slice(start,end),from=start+raw.length-raw.trimStart().length,to=from+raw.trim().length;
  return {before:text.slice(Math.max(0,from-40),from),after:text.slice(to,to+40)};
}
function aroundRange(range){
  try{
    const first=range?.startContainer,last=range?.endContainer;
    if(!first||first!==last||first.nodeType!==3)return null;
    return aroundText(first.data,range.startOffset,range.endOffset);
  }catch{return null;}
}
// ---- The definition of a word (1.9.59). A single word that is selected (the menu with Copy and Annotate opens as before) also shows a small pop-up with what the dictionary says.
// The dictionary is a file that comes with Leaf (Open English WordNet, made by scripts/build-dictionary.cjs) read by /api/dictionary/lookup; without the file the pop-up says so, once.
let definitionToken=0,definitionNoticed=false,definitionMore=false,definitionAnswer=null,definitionRect=null;
function selectedSingleWord(text){
  const word=String(text||'').normalize('NFC').trim().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu,'');
  return word&&word.length<=60&&!/\s/.test(word)&&/\p{L}/u.test(word)?word:'';
}
function wholeSelectedWord(text,around){
  const word=selectedSingleWord(text);
  if(!word||!around)return word;
  if(!/^[\p{L}\p{N}'’]+$/u.test(String(text).trim()))return word;
  const before=/[\p{L}\p{N}'’]*$/u.exec(around.before||'')?.[0]||'',after=/^[\p{L}\p{N}'’]*/u.exec(around.after||'')?.[0]||'';
  return selectedSingleWord(before+String(text).trim()+after)||word;
}
function hideWordDefinition(){
  definitionToken++;definitionAnswer=null;
  const box=$('word-definition');if(box)box.hidden=true;
}
async function defineSelectedWord(rect){
  hideWordDefinition();
  const word=wholeSelectedWord(selectionMenu?.text,selectionMenu?.around);
  if(!word)return;
  if(selectionMenu&&(selectionMenu.engine==='epub'||selectionMenu.engine==='foliate'))selectionMenu.wordLocator=selectedWholeWordLocator(selectionMenu.engine);   /* (the whole word as a locator, while the selection is there: it may be gone when the word is saved) */
  const token=definitionToken;
  let answer=null;
  try{const response=await fetch('/api/dictionary/lookup?word='+encodeURIComponent(word));answer=response.ok?await response.json():null;}catch{answer=null;}
  if(token!==definitionToken||!selectionMenu||!answer?.ok)return;
  if(!answer.installed){if(definitionNoticed)return;definitionNoticed=true;}
  definitionAnswer=answer;definitionMore=false;definitionRect=rect;
  renderWordDefinition();
}
function addDefinitionParts(body,parts,limit){
  for(const part of parts){
    const pos=document.createElement('div');pos.className='word-definition-pos';pos.textContent=part.pos;
    const list=document.createElement('ol');
    for(const sense of part.senses.slice(0,limit)){
      const item=document.createElement('li');
      if(sense.labels&&!sense.base){const label=document.createElement('span');label.className='word-definition-label';label.textContent='('+sense.labels+') ';item.append(label);}
      item.append(document.createTextNode(sense.def));
      if(sense.example){const example=document.createElement('span');example.className='word-definition-eg';example.textContent='"'+sense.example+'"';item.append(example);}
      if(sense.similar&&sense.similar.length){const similar=document.createElement('span');similar.className='word-definition-eg';similar.textContent='Similar: '+sense.similar.join(', ');item.append(similar);}
      list.append(item);
    }
    body.append(pos,list);
  }
}
function renderWordDefinition(){
  const box=$('word-definition'),answer=definitionAnswer;if(!box||!answer)return;
  const body=$('word-definition-body');body.replaceChildren();
  const note=(text,className='word-definition-note')=>{const line=document.createElement('div');line.className=className;line.textContent=text;body.append(line);};
  $('word-definition-word').textContent=answer.found&&!answer.via?answer.entry.word:answer.word;
  $('word-definition-ipa').textContent=answer.found&&answer.entry.ipa?answer.entry.ipa:'';
  $('word-definition-foot').textContent='';
  if(!answer.installed)note('The dictionary file is missing from this installation of Leaf, so the definition cannot be shown. Installing Leaf again puts it back.');
  else if(!answer.found)note('No definition was found for this word.');
  else{
    const parts=definitionMore?6:3,senses=definitionMore?12:3;
    if(answer.via)note('A form of "'+answer.via+'"','word-definition-label');
    addDefinitionParts(body,answer.entry.parts.slice(0,parts),senses);
    if(answer.base){
      const head=document.createElement('div');head.className='word-definition-base';head.textContent=answer.base.word+(answer.base.ipa?'  '+answer.base.ipa:'');body.append(head);
      addDefinitionParts(body,answer.base.parts.slice(0,definitionMore?6:2),definitionMore?12:2);
    }
    const more=!definitionMore&&(answer.entry.parts.length>3||answer.entry.parts.some(part=>part.senses.length>3)||(answer.base&&(answer.base.parts.length>2||answer.base.parts.some(part=>part.senses.length>2))));
    if(more){const button=document.createElement('button');button.type='button';button.className='word-definition-more';button.textContent='Show More';button.onclick=()=>{definitionMore=true;renderWordDefinition();};body.append(button);}
  }
  syncLexiconButton();box.hidden=false;placeWordDefinition();
}
/* Save to Lexicon: shown with a definition that was found; once the word is in the Lexicon it says so */
function lexiconEntryOf(answer){const key=lexiconKey(lexiconEntryFrom(answer).word);return lexiconWords().find(item=>lexiconKey(item.word)===key)||null;}
function syncLexiconButton(){
  const button=$('word-definition-save');if(!button)return;const answer=definitionAnswer;
  button.hidden=!(answer?.installed&&answer.found);if(button.hidden)return;
  const saved=Boolean(lexiconEntryOf(answer));button.textContent=saved?'Remove From Lexicon':'Save to Lexicon';button.classList.toggle('remove',saved);button.disabled=false;
}
/* The whole word of a selection that took only a part of it (a range inside one piece of text): the range widened to the letters and digits around it, white space at its ends left out; null when it already is the whole word. */
function wholeWordRange(range){
  const node=range?.startContainer;if(!node||node!==range.endContainer||node.nodeType!==3)return null;
  const text=node.data,inWord=/[\p{L}\p{M}\p{N}'\u2019]/u,quote=/['\u2019]/;let start=range.startOffset,end=range.endOffset;
  while(start<end&&/\s/.test(text[start]))start++;while(end>start&&/\s/.test(text[end-1]))end--;
  if(end<=start)return null;
  while(start>0&&inWord.test(text[start-1]))start--;while(end<text.length&&inWord.test(text[end]))end++;
  while(start<end&&quote.test(text[start]))start++;while(end>start&&quote.test(text[end-1]))end--;
  if(end<=start||(start===range.startOffset&&end===range.endOffset))return null;
  const whole=range.cloneRange();whole.setStart(node,start);whole.setEnd(node,end);return whole;
}
/* The locator of a PDF passage widened to the whole word (the selection may have been a part of it); the same locator when it is whole or cannot be read */
async function widenPdfLocator(locator){
  try{
    const here=parseLocator(locator),model=here?await pdfModelFor(here.page):null;if(!model||(model.source||'text')!==here.source)return locator;
    let start=here.start,end=here.end;const inWord=/[\p{L}\p{M}\p{N}'\u2019]/u,quote=/['\u2019]/;
    while(start<end&&/\s/.test(model.text[start]))start++;while(end>start&&/\s/.test(model.text[end-1]))end--;
    while(start>0&&inWord.test(model.text[start-1]))start--;while(end<model.text.length&&inWord.test(model.text[end]))end++;
    while(start<end&&quote.test(model.text[start]))start++;while(end>start&&quote.test(model.text[end-1]))end--;
    return end>start?(makeLocator({page:here.page,start,end,model,partOf:measuredPart})||locator):locator;
  }catch{return locator;}
}
/* The same for an EPUB: the passage of a locator (a CFI) widened to the whole word, once the page of it is shown */
function wholeWordCfi(cfi){
  try{
    const range=rendition?.getRange?.(cfi),whole=range?wholeWordRange(range):null;if(!whole)return cfi;
    const contents=(rendition.getContents?.()||[]).find(item=>item.document===whole.startContainer.ownerDocument);return contents?.cfiFromRange?.(whole)||cfi;
  }catch{return cfi;}
}
/* The word selected in a text book right now, as a locator for the whole word ('' when the selection is the whole word already, or is gone) */
function selectedWholeWordLocator(engine){
  try{
    if(engine==='epub'){for(const contents of rendition?.getContents?.()||[]){const selection=contents.window?.getSelection?.();if(!selection?.rangeCount||selection.isCollapsed)continue;const whole=wholeWordRange(selection.getRangeAt(0));return whole?(contents.cfiFromRange?.(whole)||''):'';}}
    else if(engine==='foliate'){for(const {doc,index} of foliateReader?.renderer?.getContents?.()||[]){const selection=doc?.getSelection?.();if(!selection?.rangeCount||selection.isCollapsed)continue;const whole=wholeWordRange(selection.getRangeAt(0));return whole?(foliateReader.getCFI(index,whole)||''):'';}}
  }catch{}
  return '';
}
/* Where the word was found, for Go to word in the Lexicon: the selection the pop-up belongs to. In a PDF the passage is widened to the whole word (the selection may have been a part of it). */
async function lexiconPlaceHere(){
  const picked=selectionMenu;if(!picked||!picked.locator||!currentBook)return null;
  const place={engine:picked.engine,locator:picked.locator,page:picked.page||0,sectionIndex:picked.sectionIndex??null};
  if(picked.engine==='pdf'){const whole=await widenPdfLocator(picked.locator);place.locator=whole;const here=parseLocator(whole);if(here)place.page=here.page;}
  else{const whole=picked.wordLocator||selectedWholeWordLocator(picked.engine);if(whole)place.locator=whole;}
  return {bookId:currentBook.id,hostId:currentBook.hostId||currentBook.downloadedFrom?.id||(currentBook.remote?'':currentBook.id),place};
}
/* Go to word: the book is open (the library opened it); the page of the word is shown and the word is marked for a few seconds, the way a search result is */
let lexiconFlash=null,lexiconFlashTimer=0;
function highlightItems(){return lexiconFlash&&lexiconFlash.bookId===currentBook?.id?[...annotationsOf(),lexiconFlash]:annotationsOf();}
function clearLexiconFlash(){
  clearTimeout(lexiconFlashTimer);const flash=lexiconFlash;lexiconFlash=null;if(!flash||flash.bookId!==currentBook?.id)return;
  try{
    if(flash.engine==='epub')rendition?.annotations?.remove(flash.locator,'highlight');else if(flash.engine==='foliate')foliateReader?.deleteAnnotation({value:flash.locator});else repaintPdfHighlights();
    for(const item of annotationsOf())if(item.engine===flash.engine&&item.locator===flash.locator)drawAnnotation(item);   /* (an annotation of the same passage is painted again) */
  }catch{}
}
export async function goToLexiconWord(entry){
  const place=entry?.place;if(!place?.locator||!currentBook)return false;
  for(let tries=0;tries<150&&!(bookLoaded&&currentBook?.id===entry.bookId);tries++){if(bookFailed)return false;await new Promise(resolve=>setTimeout(resolve,100));}
  if(!bookLoaded||currentBook?.id!==entry.bookId)return false;
  clearLexiconFlash();
  const flash={id:'lexicon-flash',bookId:entry.bookId,engine:place.engine,color:'amber',locator:place.locator};
  try{
    if(place.engine==='pdf'&&currentBook.format==='PDF'){
      const here=parseLocator(place.locator);if(!here)return false;
      flash.locator=await widenPdfLocator(place.locator);lexiconFlash=flash;navigateToPage(here.page);
      for(let tries=0;tries<40;tries++){
        repaintPdfHighlights();const hit=$('viewer').querySelector('.pdf-annotation-hit[data-id="lexicon-flash"]');
        if(hit){hit.scrollIntoView({block:'center',inline:'center'});hit.classList.add('flash');break;}
        await new Promise(resolve=>setTimeout(resolve,150));
      }
    }else if(place.engine==='epub'&&rendition){
      await rendition.display(place.locator);flash.locator=wholeWordCfi(place.locator);lexiconFlash=flash;
      rendition.annotations.add('highlight',flash.locator,{id:'lexicon-flash'},()=>{},'leaf-lexicon-flash',{fill:colorHex('amber'),'fill-opacity':'.5','mix-blend-mode':'normal'});
    }else if(place.engine==='foliate'&&foliateReader){
      lexiconFlash=flash;await foliateReader.goTo(place.locator);foliateReader.addAnnotation({value:place.locator,color:colorHex('amber')});
    }else return false;
  }catch(error){console.warn('The word could not be shown:',error);lexiconFlash=null;return false;}
  lexiconFlashTimer=setTimeout(clearLexiconFlash,9000);return true;
}
let lexiconBusy=false;
async function saveDefinitionToLexicon(){
  const answer=definitionAnswer;if(!answer?.found||lexiconBusy)return;
  lexiconBusy=true;try{await saveOrRemoveLexiconWord(answer);}finally{lexiconBusy=false;syncLexiconButton();}
}
async function saveOrRemoveLexiconWord(answer){
  const already=lexiconEntryOf(answer);
  if(already){const taken=await removeFromLexicon(already.id);toast(taken.ok?'Taken out of the Lexicon.':taken.error);return;}
  const entry=lexiconEntryFrom(answer,currentBook?.title||''),found=await lexiconPlaceHere();if(found){entry.bookId=found.bookId;entry.hostId=found.hostId;entry.place=found.place;}
  const result=await saveToLexicon(entry);
  toast(result.ok?(result.created?'Saved to your Lexicon.':'That word is already in your Lexicon.'):result.error);syncLexiconButton();
}
function placeWordDefinition(){
  const box=$('word-definition'),menu=$('selection-menu'),rect=definitionRect,room=document.documentElement.clientWidth,bottom=document.documentElement.clientHeight,width=box.offsetWidth||320,height=box.offsetHeight||120;
  const centre=rect?(rect.left+rect.right)/2:room/2,left=Math.max(8,Math.min(room-width-8,centre-width/2));
  const menuTop=menu&&!menu.hidden?parseFloat(menu.style.top)||0:null,menuBelow=rect&&menuTop!==null&&menuTop>=rect.bottom;
  let top=rect?(menuBelow?menuTop+(menu.offsetHeight||64)+8:rect.bottom+10):bottom/2;
  if(top+height>bottom-8)top=Math.max(8,(menuTop!==null&&!menuBelow?menuTop:rect?rect.top:bottom/2)-height-8);
  box.style.left=Math.round(left)+'px';box.style.top=Math.round(top)+'px';
}
// The text selected in the book is let go of (after Copy, or an annotation made).
function clearBookSelection(){try{window.getSelection()?.removeAllRanges();}catch{}for(const frame of $('viewer').querySelectorAll('iframe')){try{frame.contentDocument?.getSelection?.()?.removeAllRanges();}catch{}}try{for(const {doc} of foliateReader?.renderer?.getContents?.()||[])doc?.getSelection?.()?.removeAllRanges();}catch{}}
async function copySelection(){const text=selectionMenu?.text||'';hideSelectionMenu();if(!text)return;try{await navigator.clipboard.writeText(text);toast('Copied to the clipboard.');}catch{toast('The text could not be copied.');}clearBookSelection();}
// Where the reader is, for an annotation: the page (a text book's page is a screen of text), as the foot of the reader shows it, and the chapter.
function annotationPlace(selection=null){const pdfPage=currentBook?.format==='PDF'&&selection?.page>0?selection.page:0,page=pdfPage||readerScrubCurrent,epubPages=(currentBook?.format==='EPUB'||currentBook?.format==='KEPUB')&&readerPageCount>1;return {page,where:currentBook?.format==='PDF'?'Page '+readerPageLabel(page):epubPages?'Page '+page:String(pageIndicatorText||'').trim(),chapter:chapterForPage(page)?.label||''};}
// Painting: an EPUB's annotation is a highlight of epub.js, clickable; a foliate book's is an overlay drawn on 'draw-annotation' and clicked on 'show-annotation'.
function drawAnnotation(item){if(!item?.locator)return;if(item.engine==='pdf'){repaintPdfHighlights();return;}try{if(item.engine==='epub'&&rendition?.annotations){try{rendition.annotations.remove(item.locator,'highlight');}catch{}rendition.annotations.add('highlight',item.locator,{id:item.id},()=>openAnnotationSheet('view',{id:item.id}),'leaf-annotation',{fill:colorHex(item.color),'fill-opacity':'.5','mix-blend-mode':'normal'});}else if(item.engine==='foliate'&&foliateReader)foliateReader.addAnnotation({value:item.locator,color:colorHex(item.color)});}catch(error){console.warn('An annotation could not be shown:',error);}}
function undrawAnnotation(item){if(item?.engine==='pdf'){queueMicrotask(repaintPdfHighlights);return;}try{if(item.engine==='epub')rendition?.annotations?.remove(item.locator,'highlight');else if(item.engine==='foliate')foliateReader?.deleteAnnotation({value:item.locator});}catch{}}
function renderAnnotations(){for(const item of annotationsOf())drawAnnotation(item);}
function goToAnnotation(item){if(!item)return;$('reader').classList.remove('annotations-open');closeAnnotationSheet();if(item.engine==='pdf'){goToPdfAnnotation(item);return;}try{if(item.engine==='epub')rendition?.display(item.locator);else foliateReader?.goTo(item.locator);}catch{}}
// The sheet at the foot of the reader: 'create' (the selection, a colour, Create), 'view' (who, when, the passage, the note, Edit and Delete) and 'edit' (the colour and the note, Save).
function annotationSheetOpen(){return !$('annotation-sheet').hidden;}
function openAnnotationSheet(mode,{id=null}={}){const item=id?annotationById(id):null;if(mode!=='create'&&!item)return;if(mode==='create'&&!selectionMenu)return;
  annotationSheet={mode,id:item?.id||null,selection:mode==='create'?{...selectionMenu}:null,color:mode==='create'?annotationLastColor:item.color,expanded:false};hideSelectionMenu();annotationDeleteArmed='';renderAnnotationSheet();$('annotation-sheet').hidden=false;showControls();
  if(mode==='edit')setTimeout(()=>$('annotation-sheet-note-input').focus(),50);}
function closeAnnotationSheet(){const sheet=$('annotation-sheet');if(sheet)sheet.hidden=true;annotationSheet=null;annotationDeleteArmed='';}
function renderAnnotationSheet(){const state=annotationSheet;if(!state)return;const item=state.id?annotationById(state.id):null,create=state.mode==='create',edit=state.mode==='edit',view=state.mode==='view',hex=colorHex(state.color);
  $('annotation-sheet-title').textContent=create?'Create Annotation':edit?'Edit Annotation':'View Annotation';
  const meta=$('annotation-sheet-meta');meta.hidden=create;if(item){$('annotation-sheet-author').textContent=item.author||'';$('annotation-sheet-date').textContent=annotationDate(item.createdAt);}
  for(const [id,shown] of [['annotation-sheet-edit',view],['annotation-sheet-delete',view],['annotation-sheet-create',create],['annotation-sheet-save',edit],['annotation-sheet-cancel',edit]])$(id).hidden=!shown;
  $('annotation-sheet-delete').textContent=annotationDeleteArmed===state.id&&state.id?'Delete?':'Delete';
  const colors=$('annotation-colors');colors.hidden=view;colors.replaceChildren(...ANNOTATION_COLORS.map(color=>{const button=document.createElement('button');button.type='button';button.className='annotation-color'+(color.name===state.color?' chosen':'');button.style.setProperty('--annotation-color',color.hex);button.title=color.name[0].toUpperCase()+color.name.slice(1);button.setAttribute('aria-label',color.name);button.setAttribute('aria-pressed',String(color.name===state.color));button.onclick=()=>{state.color=color.name;renderAnnotationSheet();};return button;}));
  const text=create?state.selection.text:item.text,passage=$('annotation-sheet-text'),long=text.length>300;passage.textContent=state.expanded||!long?text:excerpt(text,300);passage.style.setProperty('--annotation-color',hex);
  const more=$('annotation-sheet-more');more.hidden=!long;more.textContent=state.expanded?'▴ Read Less':'▾ Read More';
  const note=$('annotation-sheet-note');note.hidden=!(view&&item?.note);note.textContent=item?.note||'';const input=$('annotation-sheet-note-input');input.hidden=!edit;if(edit&&document.activeElement!==input)input.value=item?.note||'';
  const place=create?annotationPlace(state.selection):{where:item.where||(item.page?'Page '+item.page:''),chapter:item.chapter||''};$('annotation-sheet-where').textContent=['— '+(place.where||'Page '+readerScrubCurrent),place.chapter?'Chapter "'+place.chapter+'"':''].filter(Boolean).join(', ');}
function createAnnotation(){const state=annotationSheet;if(!state||state.mode!=='create'||!state.selection||!currentBook)return;if(annotationsOf().length>=MAX_ANNOTATIONS_PER_BOOK){toast('A book holds up to '+MAX_ANNOTATIONS_PER_BOOK+' annotations. Delete one to make another.');return;}const place=annotationPlace(state.selection);
  const item=makeAnnotation({...state.selection,color:state.color,page:place.page,where:place.where,chapter:place.chapter,author:annotationAuthor});annotationLastColor=state.color;try{localStorage.setItem('leaf-annotation-color',state.color);}catch{}
  currentBook.annotations=[...annotationsOf(),item];drawAnnotation(item);saveAnnotations();closeAnnotationSheet();clearBookSelection();toast('Annotation saved.');}
function saveAnnotationEdit(){const state=annotationSheet;if(!state||state.mode!=='edit')return;const item=annotationById(state.id);if(!item)return;const note=String($('annotation-sheet-note-input').value||'').trim().slice(0,4000),recolored=item.color!==state.color;
  if(recolored)undrawAnnotation(item);item.color=isAnnotationColor(state.color)?state.color:item.color;item.note=note;item.updatedAt=Date.now();if(recolored)drawAnnotation(item);saveAnnotations();state.mode='view';renderAnnotationSheet();}
function deleteAnnotation(id){const item=annotationById(id);if(!item||!currentBook)return;undrawAnnotation(item);currentBook.annotations=annotationsOf().filter(other=>other.id!==id);saveAnnotations();if(annotationSheet?.id===id)closeAnnotationSheet();annotationDeleteArmed='';toast('Annotation deleted.');}
// Delete asks once: the first click arms the button ("Delete?"), a second within a few seconds deletes.
function armDelete(id,button,then){if(annotationDeleteArmed===id){then();return;}annotationDeleteArmed=id;const label=button.textContent;button.textContent='Delete?';setTimeout(()=>{if(annotationDeleteArmed===id){annotationDeleteArmed='';if(button.isConnected)button.textContent=label;}},3500);}
// The Annotations panel (the marker button at the top right): a card per annotation, newest last, in its colour.
function renderAnnotationPanel(){const list=$('annotations-list');if(!list)return;const items=annotationsOf().slice().sort((a,b)=>(Number(a.page)||0)-(Number(b.page)||0)||(Number(a.createdAt)||0)-(Number(b.createdAt)||0));list.replaceChildren();
  if(!items.length){const empty=document.createElement('p');empty.className='annotations-empty';empty.textContent='No annotations yet. Select some text in the book and choose Annotate.';list.appendChild(empty);return;}
  for(const item of items){const card=document.createElement('article');card.className='annotation-card';card.dataset.id=item.id;card.style.setProperty('--annotation-color',colorHex(item.color));
    const head=document.createElement('header');head.innerHTML='<span class="annotation-avatar" aria-hidden="true"></span>';const who=document.createElement('span');who.className='annotation-card-author';who.textContent=item.author||'';const when=document.createElement('span');when.className='annotation-card-date';when.textContent=annotationDate(item.createdAt);head.append(who,when);
    const text=document.createElement('p');text.className='annotation-card-text';text.textContent=excerpt(item.text,180);text.onclick=()=>openAnnotationSheet('view',{id:item.id});
    const note=document.createElement('p');note.className='annotation-card-note';note.hidden=!item.note;note.textContent=item.note||'';
    const foot=document.createElement('footer');const page=document.createElement('button');page.type='button';page.className='annotation-card-page';page.textContent=item.where||('Page '+item.page);page.title='Go to This Passage';page.onclick=()=>goToAnnotation(item);
    const pen=document.createElement('button');pen.type='button';pen.className='annotation-card-pen';pen.title='Write a Note';pen.setAttribute('aria-label','Write a Note');pen.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1.2-4.6L16.6 4a2 2 0 0 1 2.8 0l1.6 1.6a2 2 0 0 1 0 2.8L9.6 19.8 4 20z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';pen.onclick=()=>openAnnotationSheet('edit',{id:item.id});
    const bin=document.createElement('button');bin.type='button';bin.className='annotation-card-trash';bin.title='Delete This Annotation';bin.setAttribute('aria-label','Delete This Annotation');bin.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6m4-6v6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';bin.onclick=()=>armDelete(item.id,bin,()=>deleteAnnotation(item.id));
    foot.append(page,pen,bin);card.append(head,text,note,foot);list.appendChild(card);}}
// ---- Annotations of a PDF (1.9.51; the text layer, the selection and the highlights are in pdf-annotations.js) ----------------------------------------------------
// The same Copy / Annotate menu, sheet and panel as a text book's. A PDF page is a picture, so the text that can be selected is a transparent layer of the page's text
// over it, laid down when the mouse comes over a page (a few pages keep theirs); a selection becomes offsets into the page's text and boxes on the page, which are kept
// in the annotation's locator and painted again whenever the page is drawn. While the pen is on, the annotations of a PDF are off: no text layer, no menu, no panel.
function isPdfAnnotatable(){return currentBook?.format==='PDF'&&!!pdfDoc&&!isAnimation();}
function annotationsAllowed(){return isReflowableText()||(isPdfAnnotatable()&&!pdfInk.isActive()&&!currentBook?.pageEditOf);}
function syncAnnotationControls(){const button=$('reader-annotations-toggle');if(!button)return;const on=annotationsAllowed();button.hidden=!on;if(!on)$('reader').classList.remove('annotations-open');}
function onPenToggled(on){if(on){touchSelect.cancel();try{window.getSelection()?.removeAllRanges();}catch{}hideSelectionMenu();closeAnnotationSheet();for(const layer of $('viewer').querySelectorAll('.pdf-text-layer'))layer.remove();}syncAnnotationControls();}
function pdfModelFor(number){
  if(!pdfDoc)return Promise.resolve(null);
  let kept=pdfTextModels.get(number);
  if(!kept){const document_=pdfDoc;kept=document_.getPage(number).then(page=>page.getTextContent()).then(async content=>{const model=pageModel(content.items);model.sparse=roughWordCount(model.text)<PDF_SPARSE_WORDS;if(model.sparse){let record=null;try{record=await getReaderCache(readerCacheKey('pdf-ocr',currentBook)+':'+number+':v1');}catch{}if(record&&Array.isArray(record.items)){model.ocrTried=true;if(record.words>=PDF_SPARSE_WORDS&&record.words>=roughWordCount(model.text)+6){const read=pageModel(record.items,'ocr');read.ocrTried=true;return read;}}}return model;}).catch(()=>null);pdfTextModels.set(number,kept);if(pdfTextModels.size>12)pdfTextModels.delete(pdfTextModels.keys().next().value);}
  return kept;
}
const PDF_TEXT_LAYERS_KEPT=4;
async function ensurePdfTextLayer(wrap){
  if(!wrap||!annotationsAllowed()||!isPdfAnnotatable()||wrap.dataset.textLayer||wrap.querySelector(':scope > .pdf-text-layer'))return;
  const number=Number(wrap.dataset.pageNumber),viewport=wrap.leafViewport;if(!number||!viewport)return;
  if(wrap.parentElement?.classList.contains('solution-slot')&&wrap.parentElement.querySelector('.solution-cover:not([hidden])'))return;
  wrap.dataset.textLayer='busy';const model=await pdfModelFor(number);delete wrap.dataset.textLayer;
  if(!model||!wrap.isConnected||wrap.leafViewport!==viewport||!annotationsAllowed()||!isPdfAnnotatable()||wrap.querySelector(':scope > .pdf-text-layer'))return;
  placePdfTextLayer(wrap,viewport,model);
}
function placePdfTextLayer(wrap,viewport,model){
  const layer=buildTextLayer(wrap,viewport,model);layer.leafModel=model;
  const before=wrap.querySelector(':scope > .pdf-link-layer');if(before)wrap.insertBefore(layer,before);else wrap.appendChild(layer);
  const selection=window.getSelection(),layers=[...$('viewer').querySelectorAll('.pdf-text-layer')];
  for(const old of layers){if(layers.length<=PDF_TEXT_LAYERS_KEPT)break;if(old===layer||(selection?.rangeCount&&!selection.isCollapsed&&selection.getRangeAt(0).intersectsNode(old)))continue;old.remove();layers.splice(layers.indexOf(old),1);}
}
// A page with hardly any text of its own (a scan: a picture of a page) is read by the text recognition when the mouse is pressed on a place of it where there is no text (a person trying to select a picture's words); the words found are kept
// (in this computer's reader store) and used in place of the page's own text when they are clearly more. The highlights keep their boxes, so they do not move if it is ever read differently.
const PDF_SPARSE_WORDS=12,MAX_ANNOTATIONS_PER_BOOK=500;
async function ocrModelFor(number){
  const book=currentBook,key=book?readerCacheKey('pdf-ocr',book)+':'+number+':v1':null;
  let kept=null;try{kept=key?await getReaderCache(key):null;}catch{}
  if(kept&&Array.isArray(kept.items))return kept;
  const page=await pdfDoc.getPage(number),width=page.view[2]-page.view[0],scale=Math.min(4,Math.max(0.4,1400/width)),viewport=page.getViewport({scale}),canvas=await renderPdfPageCanvas(page,scale);
  let result;try{result=await recognizeCanvas(canvas,{mode:'auto',urgent:true});}finally{canvas.width=canvas.height=1;page.cleanup();}
  const items=ocrWordItems(result?.lines,viewport),record={items,words:roughWordCount(pageModel(items).text)};
  if(key)setReaderCache(key,record);return record;
}
async function readScannedPage(wrap,number,viewport){
  const usable=()=>wrap.isConnected&&wrap.leafViewport===viewport&&annotationsAllowed()&&isPdfAnnotatable();
  if(!usable()||wrap.dataset.ocr==='busy')return;
  wrap.dataset.ocr='busy';readerWarning('Recognizing the text on this page…',true);
  let record=null;try{record=await ocrModelFor(number);}catch(error){console.warn('The text of page '+number+' could not be recognized:',error);}finally{hideReaderWarning();}
  wrap.dataset.ocr='done';if(!record)return;
  const own=await pdfModelFor(number);if(!own)return;
  const better=record.words>=PDF_SPARSE_WORDS&&record.words>=roughWordCount(own.text)+6;
  if(!better){own.ocrTried=true;return;}
  const model=pageModel(record.items,'ocr');model.ocrTried=true;pdfTextModels.set(number,Promise.resolve(model));
  if(!usable())return;
  const old=wrap.querySelector(':scope > .pdf-text-layer'),selection=window.getSelection();if(old&&selection?.rangeCount&&!selection.isCollapsed&&selection.getRangeAt(0).intersectsNode(old))return;
  old?.remove();placePdfTextLayer(wrap,viewport,model);
}
function repaintPdfHighlights(){if(!isPdfAnnotatable())return;for(const wrap of $('viewer').querySelectorAll('.pdf-page-wrap')){const viewport=wrap.leafViewport,number=Number(wrap.dataset.pageNumber);if(viewport&&number)paintHighlights(wrap,viewport,highlightItems(),number,colorHex);}}
function isPdfTextPress(event){return annotationsAllowed()&&isPdfAnnotatable()&&!!event.target?.closest?.('.pdf-text-layer span');}
function pdfSelectionActive(){const selection=window.getSelection();return !!selection&&!selection.isCollapsed&&String(selection).trim().length>=2&&!!selection.anchorNode&&$('viewer').contains(selection.anchorNode)&&!!$('viewer').querySelector('.pdf-text-layer');}
function pdfPointerDown(event){
  pdfPress=null;
  if(event.pointerType!=='mouse'||event.button!==0||!isPdfAnnotatable()||!annotationsAllowed())return;
  const wrap=event.target?.closest?.('.pdf-page-wrap');if(!wrap)return;
  const onText=!!event.target.closest('.pdf-text-layer span');pdfPress={x:event.clientX,y:event.clientY,wrap};
  if(!onText)void readSparsePage(wrap);
}
async function readSparsePage(wrap){
  await ensurePdfTextLayer(wrap);
  const layer=wrap.querySelector(':scope > .pdf-text-layer'),model=layer?.leafModel,number=Number(wrap.dataset.pageNumber),viewport=wrap.leafViewport;
  if(model?.sparse&&!model.ocrTried&&viewport)void readScannedPage(wrap,number,viewport);
}
function capturePdfSelection(press,release){
  if(!press||!annotationsAllowed()||!isPdfAnnotatable())return;
  const layer=press.wrap.querySelector(':scope > .pdf-text-layer'),model=layer?.leafModel,selection=window.getSelection();if(!layer||!model||!selection)return;
  if(Math.hypot(release.x-press.x,release.y-press.y)<4)return;
  /* the passage runs from the character nearest the press to the one nearest the release, on the page the press was on (the browser's own selection goes wrong over the gaps between the lines and past the end of a line) */
  const from=charAtPoint(layer,press.x,press.y),to=charAtPoint(layer,release.x,release.y);if(!from||!to)return;
  try{selection.setBaseAndExtent(from.node,from.offset,to.node,to.offset);}catch{return;}
  capturePdfRange(press.wrap);
}
/* the selection that is on a page's text layer now (made by the mouse or by a finger held on the page) becomes the passage of the menu */
function capturePdfRange(wrap){
  const layer=wrap.querySelector(':scope > .pdf-text-layer'),model=layer?.leafModel,selection=window.getSelection();if(!layer||!model||!selection||!selection.rangeCount)return;
  const range=selection.getRangeAt(0),offsets=selectionOffsets(layer,model,range);if(!offsets||passageOf(model,offsets.start,offsets.end).length<2){hideSelectionMenu();return;}
  const page=Number(layer.dataset.page),locator=makeLocator({page,start:offsets.start,end:offsets.end,model,partOf:measuredPart});
  if(!locator){hideSelectionMenu();toast('That passage is too long to annotate in one piece. Select a shorter part of it.');return;}
  const box=range.getBoundingClientRect();captureTextSelection(locator,'pdf',passageOf(model,offsets.start,offsets.end),null,{left:box.left,top:box.top,right:box.right,bottom:box.bottom},page,aroundText(model.text,offsets.start,offsets.end));
}
function openPdfAnnotationAt(event){
  const wrap=event.target?.closest?.('.pdf-page-wrap'),viewport=wrap?.leafViewport;if(!wrap||!viewport)return false;
  const box=wrap.getBoundingClientRect();if(!box.width||!box.height)return false;
  const [x,y]=viewport.convertToPdfPoint((event.clientX-box.left)*viewport.width/box.width,(event.clientY-box.top)*viewport.height/box.height);
  const item=annotationAt(annotationsOf(),Number(wrap.dataset.pageNumber),x,y,1);if(!item)return false;
  annotationClickAt=Date.now();openAnnotationSheet('view',{id:item.id});return true;
}
function pdfAnnotationClick(event){if(!isPdfAnnotatable()||!annotationsAllowed())return false;if(pdfSelectionActive())return true;return openPdfAnnotationAt(event);}
function goToPdfAnnotation(item){
  const place=parseLocator(item.locator);navigateToPage(place?place.page:Number(item.page)||1);let tries=0;
  const timer=setInterval(()=>{const hits=[...$('viewer').querySelectorAll('.pdf-annotation-hit')].filter(hit=>hit.dataset.id===item.id);if(hits.length||++tries>20){clearInterval(timer);hits.forEach(hit=>hit.classList.add('flash'));}},150);
}
function toggleAnnotationsPanel(open){const reader=$('reader');const show=open===undefined?!reader.classList.contains('annotations-open'):open;reader.classList.toggle('annotations-open',show);if(show){reader.classList.remove('toc-open');renderAnnotationPanel();}}
const ZOOM_STOP_PAUSE_MS=400;let zoomStoppedAt=0;
// 2.0.6, the zoom rebuilt around the place that is zoomed. A zoom has a point: the middle of the two fingers of a pinch, the pointer for Ctrl and the wheel, the middle of the window for the buttons and the slider.
// What is under that point stays under it: while the fingers are down the picture on the screen is moved and scaled about it (in single per cents, not in steps of ten, and once a frame), and when the page has been
// drawn again at its new size it is scrolled so that the same place of the page is under the same place of the screen (zoomHandoff: where on the page, as fractions of its box, and where on the screen).
let zoomHandoff=null,zoomPreviewTimer=0,zoomAnchor=null,zoomPoint=null;
// The box of the page on the screen (the picture of a page, or the two of a spread, as the viewer shows them now, preview included; an EPUB's view is its own box).
function pageBox(spread){const items=spread.matches?.('.epub-view')?[spread]:[...spread.querySelectorAll('.pdf-page-wrap,.comic-page,canvas,img')],boxes=items.map(item=>item.getBoundingClientRect()).filter(box=>box.width>0&&box.height>0);if(!boxes.length)return null;const left=Math.min(...boxes.map(box=>box.left)),right=Math.max(...boxes.map(box=>box.right)),top=Math.min(...boxes.map(box=>box.top)),bottom=Math.max(...boxes.map(box=>box.bottom));return {left,top,width:right-left,height:bottom-top};}
function viewerMiddle(){const area=$('viewer').getBoundingClientRect();return {x:area.left+area.width/2,y:area.top+area.height/2};}
// A point of the screen as a place of the page: { x, y } in the viewer, { fx, fy } across and down the page's box.
function zoomFocusOf(spread,point){const box=spread&&pageBox(spread);if(!box)return null;const area=$('viewer').getBoundingClientRect();return {x:point.x-area.left,y:point.y-area.top,fx:(point.x-box.left)/box.width,fy:(point.y-box.top)/box.height,at:Date.now()};}
function pageCentre(spread){return zoomFocusOf(spread,(box=>box?{x:box.left+box.width/2,y:box.top+box.height/2}:{x:0,y:0})(pageBox(spread)));}
// The viewer scrolled so that the place of the page a zoom was about is where it was on the screen (never past the ends of the page).
function scrollToFocus(spread,focus){const viewer=$('viewer'),box=spread&&pageBox(spread);if(!box||!focus)return;const area=viewer.getBoundingClientRect(),within=(value,most)=>Math.max(0,Math.min(most,Math.round(value)));viewer.scrollTo(within((viewer.scrollLeft||0)+box.left-area.left+focus.fx*box.width-focus.x,viewer.scrollWidth-viewer.clientWidth),within((viewer.scrollTop||0)+box.top-area.top+focus.fy*box.height-focus.y,viewer.scrollHeight-viewer.clientHeight));}
// Where the preview may be, along one line (across or down): `move` is how far the fingers ask the picture to be moved, `start` where the page begins when it is not moved, `size` how long it is at the size asked for,
// and the viewer runs from `from` for `room`. The preview is only ever where the page drawn again can be scrolled to (2.0.8): in the middle when it fits, and otherwise never away from an edge of the viewer, so nothing
// is left to jump when the fingers are lifted - and at 100%, where the page fits, it does not move at all.
function previewPlace(move,start,size,from,room){if(size<=room+1)return from+(room-size)/2-start;const most=from-start,least=from+room-size-start;return Math.max(least,Math.min(most,move));}
// How a node is moved and scaled by the preview that is on it now.
function previewOf(node){const found=/^(?:translate\((-?[\d.]+)px, ?(-?[\d.]+)px\) )?scale\(([\d.]+)\)$/.exec(node.style?.transform||'');return found?{x:Number(found[1])||0,y:Number(found[2])||0,scale:Number(found[3])||1}:{x:0,y:0,scale:1};}
// A new picture is in place: the viewer is set up for it (panning on or off) before it is painted, not a frame later, and after a zoom the place that was zoomed is where it was on the screen, so the page does not jump to its corner.
function settleAfterRender(usesHandoff){const viewer=$('viewer'),handoff=zoomHandoff;zoomHandoff=null;clearTimeout(zoomPreviewTimer);zoomPreviewTimer=0;viewer.classList.remove('pinch-settling');viewer.scrollTo(0,0);updateViewerPanMode();if(!usesHandoff||!handoff||Date.now()-handoff.at>4000)return;scrollToFocus(viewer.firstElementChild,handoff);}
// value: the zoom asked for, in per cent. commit: false while a pinch or the slider is still moving (a preview), true when it is decided. pinchFrom: the zoom the fingers started from (0 when it is not a pinch).
// fromPinch: the lift of a pinch. focus: the point of the screen the zoom is about ({ x, y } in the window; none: the middle of the viewer).
function setZoom(value,commit=true,pinchFrom=0,fromPinch=false,focus=null){
  const step=Math.round(Number(value)/10)*10,wanted=commit&&!fromPinch?step:Math.round(Number(value)*10)/10,now=Date.now();   /* (the buttons, the wheel and the slider go in steps of ten; a pinch is as fine as the fingers: steps were the stutter of a slow pinch) */
  if(isReflowableText()&&wanted>100)return;   // (a text book is not zoomed: its text size is set instead; zooming out at 100% still brings up the reading interface, below)
  // Zooming out stops at 100%. Coming down from a zoomed-in page, the zoom-out that reaches 100% (and the rest of that same movement: a spin of the wheel, a pinch with the fingers still down) only stops there;
  // asking for less than 100% when the page is already at 100%, or again after a pause, brings the reading interface up instead.
  if(step<100){const held=readerZoom>100||(pinchFrom?pinchFrom>100:zoomStoppedAt>0&&now-zoomStoppedAt<ZOOM_STOP_PAUSE_MS);if(held)zoomStoppedAt=now;else{zoomStoppedAt=0;showControls();}}else if(wanted<=100&&readerZoom>100)zoomStoppedAt=now;
  const next=Math.max(100,Math.min(300,wanted));readerZoom=next;updateZoomUi();const viewer=$('viewer'),contents=[...viewer.children].filter(node=>node.matches('.pdf-spread,.comic-spread,.epub-view'));
  const epubView=currentBook?.format==='EPUB'||currentBook?.format==='KEPUB',rendered=epubView?100:(Number(viewer.dataset.renderedZoom)||100),point=focus||zoomPoint||viewerMiddle();
  if(!commit){
    // The preview: every picture keeps the place under the point where it is, at the size asked for (translate and scale from its top left corner).
    const scale=next/rendered;zoomPoint=point;
    if(pdfContinuous){const area=viewer.getBoundingClientRect();pdfContinuous.preview(scale,{x:point.x-area.left,y:point.y-area.top});}
    else{
      if(!zoomAnchor)zoomAnchor=contents.map(node=>{const rect=node.getBoundingClientRect(),was=previewOf(node),box=(node.matches('.comic-spread')?null:pageBox(node))||rect;return {node,left:rect.left-was.x,top:rect.top-was.y,px:(point.x-rect.left)/was.scale,py:(point.y-rect.top)/was.scale,ox:(box.left-rect.left)/was.scale,oy:(box.top-rect.top)/was.scale,w:box.width/was.scale,h:box.height/was.scale};});
      const area=viewer.getBoundingClientRect();
      for(const item of zoomAnchor){const x=previewPlace(point.x-item.left-scale*item.px,item.left+scale*item.ox,scale*item.w,area.left,area.width),y=previewPlace(point.y-item.top-scale*item.py,item.top+scale*item.oy,scale*item.h,area.top,area.height);item.node.style.transformOrigin='0 0';item.node.style.transform='translate('+x.toFixed(2)+'px, '+y.toFixed(2)+'px) scale('+Number(scale.toFixed(4))+')';}
      if(!epubView&&contents.length)viewer.classList.add('pinch-settling');
    }
    clearTimeout(zoomPreviewTimer);zoomPreviewTimer=0;return;}
  // Decided. A page or a comic spread is drawn again at its new size and then replaces the one on the screen: until it does, the picture that is there keeps the place and the size the preview gave it (putting it
  // back for that moment, and then replacing it, was a stutter and a flash). The new page then takes the place of the preview (see settleAfterRender). Anything that is not replaced is cleared at once.
  const redrawn=!pdfContinuous&&!isAnimation()&&(currentBook?.format==='PDF'||isVisualFormat(currentBook?.format)),handoff=!pdfContinuous&&contents[0]?zoomFocusOf(contents[0],point):null;zoomAnchor=null;zoomPoint=null;
  // The size that is on the screen already (a pinch that ended where it began, a zoom out at 100%, a zoom in at 300%): nothing is drawn again (drawing the same page again was a flicker at the lift of the fingers); the preview is taken off and the page is scrolled to where the preview had it.
  if(redrawn&&next===rendered){contents.forEach(node=>node.style.transform='');viewer.classList.remove('pinch-settling');clearTimeout(zoomPreviewTimer);zoomPreviewTimer=0;viewer.classList.toggle('zoomed',next>100);updateViewerPanMode();if(handoff&&contents[0])scrollToFocus(contents[0],handoff);return;}
  if(redrawn){zoomHandoff=handoff;clearTimeout(zoomPreviewTimer);zoomPreviewTimer=setTimeout(()=>{$('viewer').classList.remove('pinch-settling');for(const node of $('viewer').children)if(node.style?.transform)node.style.transform='';},4000);}
  else{contents.forEach(node=>node.style.transform='');viewer.classList.remove('pinch-settling');}
  viewer.classList.toggle('zoomed',next>100);if(!redrawn)viewer.dataset.renderedZoom=String(next);
  if(pdfContinuous)pdfContinuous.relayout({keepCenter:fromPinch});
  else if(currentBook?.format==='PDF'){viewer.dataset.page='';showPdfPage(pdfPage);}
  else if(isVisualFormat(currentBook?.format))renderComicSpread();
  else if(epubView){applyEpubZoom();if(handoff&&contents[0]){updateViewerPanMode();scrollToFocus(contents[0],handoff);}}
  if(!redrawn)requestAnimationFrame(updateViewerPanMode);   // (a page that is drawn again sets the viewer up itself when it arrives: scroll bars appearing under the preview would shrink the room the new page is drawn to fit)
}
function applyEpubZoom(){if(!epub||!rendition)return;const view=$('viewer').querySelector('.epub-view');if(view){view.style.transform=readerZoom===100?'':'scale('+readerZoom/100+')';view.style.transformOrigin='top left';}requestAnimationFrame(updateViewerPanMode);}
function updateViewerPanMode(){const viewer=$('viewer'),overflow=(isAnimation()&&readerZoom>100)||viewer.scrollWidth>viewer.clientWidth+2||viewer.scrollHeight>viewer.clientHeight+2;viewer.classList.toggle('pan-mode',overflow);if(!overflow)viewer.classList.remove('dragging');}
// PDF.js reports a document closed underneath it as a missing internal object; the reason it was closed (a failed read of the file) is what the reader should say.
function readableReaderError(error){const text=String(error?.message||'');if(/ensureCatalog|ensureDoc|Worker was terminated|Transport destroyed|reading 'ensure/.test(text))return 'This book could not be read from its file. Check that the file is still available and not damaged.';return text||'This book could not be opened.';}
function navigateToPage(page){if(!currentBook)return;const target=Math.max(1,Math.min(readerPageCount||1,Math.floor(Number(page)||1)));if(currentBook.format==='PDF')showPdfPage(target);else if(isVisualFormat(currentBook.format)){comicIndex=target-1;comicPanelIndex=0;renderComicSpread();}else if((currentBook.format==='EPUB'||currentBook.format==='KEPUB')&&epubLocationsReady&&epub?.locations){const percentage=readerPageCount<=1?0:(target-1)/(readerPageCount-1);const cfi=epub.locations.cfiFromPercentage(percentage);if(cfi)rendition?.display(cfi);}else if(foliateReader?.goToFraction)foliateReader.goToFraction((target-1)/Math.max(1,(readerPageCount||1000)-1));}
function nestedToc(items,depth,renderButton){for(const item of items||[]){const button=document.createElement('button');button.textContent=item.label||item.title||'Section';if(item.kind)button.className='toc-'+item.kind;button.style.paddingLeft=(7+Math.min(depth,4)*10)+'px';button.onclick=()=>renderButton(item);$('toc').appendChild(button);if(item.subitems?.length||item.items?.length)nestedToc(item.subitems||item.items,depth+1,renderButton);}}
async function readEpub(book){
  setLoadStage('reading the EPUB file');const generation=readerGeneration,data=currentBookBlob?await currentBookBlob.arrayBuffer():await fetchBookBytes(currentBookFileUrl);
  if(generation!==readerGeneration)return;
  setLoadStage('opening the EPUB ('+formatBytes(data.byteLength)+')');const opened=await openEpubDocument(data);
  if(generation!==readerGeneration){opened.destroy();return;}
  setLoadStage('laying out the first EPUB page');epub=opened;const box=document.createElement('div');box.className='epub-view';$('viewer').appendChild(box);
  rendition=epub.renderTo(box,{width:'100%',height:'100%',flow:'paginated',spread:isSingleLayout()?'none':'both',allowScriptedContent:false});rendition.hooks.content.register(contents=>setBookFontFaces(contents.document,fontFaceCss($('reader-font-select').value,location.origin)));
  const paper=bookPaper();rendition.themes.default({'body':{'font-family':'Georgia,serif','line-height':'1.65','color':paper.text,'background':paper.page},'a':{'color':paper.link},'.leaf-highlight':{'fill':'#f4d76a','fill-opacity':'.35','mix-blend-mode':'multiply'}});applyTextSettings();
  // A saved position from an earlier scan or a re-edited file can point at a section that no longer exists; start from the beginning rather than failing.
  const locator=book.progress?.locator||undefined;try{await rendition.display(locator);}catch(error){if(!locator)throw error;await rendition.display();}
  rendition.on('rendered',()=>bindEpubKeys());bindEpubKeys();   // (Esc, F11 and the other keys work in the page frame as soon as it is shown, not only after the slow page count below)
  rendition.on('rendered',()=>bindEpubPageEvents());bindEpubPageEvents();   // (and so do its clicks, right clicks and double clicks)
  await epub.ready;removeReaderLoading();epubDirection=epub.package?.metadata?.direction||'ltr';applyEpubLayout();
  try{const locations=await loadEpubLocations(epub,book);if(generation!==readerGeneration)return;readerPageCount=Math.max(1,locations.length());epubLocationsReady=true;reportPageCount(currentBook,readerPageCount);const current=rendition.currentLocation(),percent=current?.start?.percentage||0,page=1+Math.round(percent*Math.max(0,readerPageCount-1));if(readerPageCount>1)setPageIndicator(pageIndicator([page],readerPageCount));updateReaderScrubber(page,readerPageCount);}catch{readerPageCount=1;updateReaderScrubber(1,1);}   // (the page shown was reported before the count was known: it is shown now)
  rendition.on('selected',(cfi,contents)=>{if(touchSelectBusy())return;const selection=contents?.window?.getSelection?.(),text=selection?.toString()||'',range=selection?.rangeCount?selection.getRangeAt(0):null,frame=contents?.document?.defaultView?.frameElement;captureTextSelection(cfi,'epub',text,null,range&&frame?selectionRectIn(frame,range):null,0,aroundRange(range));});renderAnnotations();
  const epubToc=epub.navigation?.toc||[];const epubRows=epubTocRows(epubToc);readerOutlineRows=epubRows;{const {chapters,sections}=navigationChapters(epubRows,{totalPages:readerPageCount});setReaderChapters(chapters,sections);}nestedToc(epubToc,0,item=>rendition?.display(item.href));tocHasNative=epubToc.length>0;if(epubToc.length){$('reader-return-toc').hidden=false;$('reader-return-toc').onclick=()=>$('reader').classList.add('toc-open');}
  void epubContentsHref().then(href=>{if(generation!==readerGeneration||!href)return;setContentsPageButton(()=>rendition?.display(href));});
  rendition.on('relocated',location=>{hideSelectionMenu();const pos=location.start?.percentage||0,cfi=location.start?.cfi||null;save(pos,{locator:cfi,atEnd:epubAtEnd(location)});setPageIndicator(readerPageCount>1?pageIndicator([1+Math.round(pos*(readerPageCount-1))],readerPageCount):Math.round(pos*100)+'%');if(readerPageCount>1)updateReaderScrubber(1+Math.round(pos*(readerPageCount-1)),readerPageCount);});
  $('reader-prev').onclick=()=>rendition?.prev();$('reader-next').onclick=()=>navigatePage(1);$('reader-subtitle').textContent=book.author||'EPUB · Page layout follows the book.';
}
async function readFoliate(book,generation){setLoadStage('opening the '+book.format+' book');
  const box=document.createElement('foliate-view');box.className='foliate-view epub-view';$('viewer').appendChild(box);foliateReader=box;
  box.addEventListener('load',event=>{const {doc,index}=event.detail||{};if(!doc)return;foliateOnYellow=docBackgroundIsYellow(doc);applyTextSettings();for(const item of annotationsOf())if(item.engine==='foliate'&&Number(item.sectionIndex)===Number(index))drawAnnotation(item);doc.addEventListener('pointerdown',event=>{cancelBySelectionTap(event);hideSelectionMenu();});bindTouchSelect(doc,{kind:'doc',doc,frame:doc.defaultView?.frameElement,engine:'foliate',index});watchCursorDoc(doc);doc.addEventListener('mouseup',()=>{if(touchSelectBusy())return;const selection=doc.getSelection?.(),range=selection?.rangeCount?selection.getRangeAt(0).cloneRange():null,text=selection?.toString()||'',frame=doc.defaultView?.frameElement;captureTextSelection(range&&text.trim()?foliateReader?.getCFI(index,range):null,'foliate',text,index,range&&frame?selectionRectIn(frame,range):null,0,aroundRange(range));});doc.addEventListener('keydown',onKeys);const frame=doc.defaultView?.frameElement;if(frame){doc.addEventListener('click',event=>{if(doc.getSelection?.()?.toString())return;const at=Date.now();setTimeout(()=>{if(annotationClickAt>=at-50)return;handleEpubPageClick(event,frame);},0);});doc.addEventListener('dblclick',event=>handleEpubPageDoubleClick(event,frame));doc.addEventListener('contextmenu',handleReaderContextMenu);}});
  box.addEventListener('draw-annotation',event=>{const {draw,annotation,doc}=event.detail||{};if(annotation?.type==='highlight'||annotation?.value){const search=String(annotation?.value||'').startsWith('foliate-search:');if(search)foliateOnYellow=docBackgroundIsYellow(doc);draw?.(Overlayer.highlight,{color:search?searchHighlightColor(foliateOnYellow):(annotation.color||colorHex(DEFAULT_COLOR))});}});
  // (a click on an annotation opens it, by show-annotation in the same click as the page's own click handler above, which then turns no page)
  box.addEventListener('show-annotation',event=>{annotationClickAt=Date.now();const value=String(event.detail?.value||'');const item=annotationsOf().find(other=>other.engine==='foliate'&&other.locator===value);if(item)openAnnotationSheet('view',{id:item.id});});
  box.addEventListener('relocate',event=>{hideSelectionMenu();const {progress,scrubPage,locator,atEnd}=foliatePosition(box,event.detail||{});readerPageCount=1000;updateReaderScrubber(scrubPage,readerPageCount);setPageIndicator(Math.round(progress*100)+'%');$('reader-progress').textContent=Math.round(progress*100)+'%';save(progress,{locator,page:scrubPage,atEnd});});
  const response=await fetch(currentBookFileUrl);if(!response.ok)throw new Error('This book file could not be read from the library.');const blob=await response.blob(),file=new File([blob],book.filename||'book.'+String(book.format||'').toLowerCase(),{type:book.format==='FB2'?'application/x-fictionbook+xml':'application/octet-stream'});
  // The reader only needs same-origin access to its book iframe for selection and links.
  // Remove script permission while the view constructs its sandboxed content frame.
  const setAttribute=Element.prototype.setAttribute;Element.prototype.setAttribute=function(name,value){if(this.tagName==='IFRAME'&&String(name).toLowerCase()==='sandbox')value='allow-same-origin';return setAttribute.call(this,name,value);};
  try{await box.open(file);}finally{Element.prototype.setAttribute=setAttribute;}
  if(generation!==readerGeneration)return;removeReaderLoading();const fontPrefs=textPreferences();if(fontPrefs.font&&[...$('reader-font-select').options].some(option=>option.value===fontPrefs.font))$('reader-font-select').value=fontPrefs.font;if(Number(fontPrefs.size))textFontSize=Math.max(70,Math.min(200,Number(fontPrefs.size)));updateTextControls();applyTextSettings();
  readerPageCount=1000;const toc=box.book?.toc||[],sections=box.book?.sections?.length||1,tocRows=flattenToc(toc).map(({item,depth})=>{const resolved=box.book?.resolveHref?.(item.href),index=Math.max(0,Number(resolved?.index)||0),page=1+Math.round(Math.min(.999,index/sections)*999);return {label:item.label||item.title||'',page,depth,href:item.href,goTo:()=>box.goTo(item.href)};});readerOutlineRows=tocRows;{const {chapters,sections}=navigationChapters(tocRows,{totalPages:readerPageCount});setReaderChapters(chapters,sections);}nestedToc(toc,0,item=>box.goTo(item.href));tocHasNative=toc.length>0;if(toc.length){$('reader-return-toc').hidden=false;$('reader-return-toc').onclick=()=>$('reader').classList.add('toc-open');}
  {const href=contentsHrefFromLandmarks(box.book?.landmarks,toc);if(href)setContentsPageButton(()=>box.goTo(href));}
  // A MOBI, AZW or FB2 shows nothing until it is told where to start: the saved place, or else the beginning of the text (the place the book's own guide names, or its first section).
  if(book.progress?.locator)await box.goTo(book.progress.locator).catch(()=>{});else{try{await box.goToTextStart();}catch{}}
  $('reader-prev').onclick=()=>box.prev();$('reader-next').onclick=()=>navigatePage(1);$('reader-subtitle').textContent=book.author||book.format+' · Reflowable text';renderAnnotations();
}
function applyEpubLayout(){if(!rendition)return;rendition.spread(isSingleLayout()?'none':'both');rendition.direction(isManga()?'rtl':epubDirection||'ltr');applyEpubZoom();}
// Which shape of document is this? The sizes of twelve pages spread over the book decide (see page-geometry.js); the answer is kept per book.
async function detectScrollingPdf(documentProxy,book){
  const key=book?.id?readerCacheKey('pdf-geometry',book):null,cached=key?await getReaderCache(key):undefined;
  if(cached&&cached.version===GEOMETRY_VERSION&&Array.isArray(cached.sizes))return cached;
  const sizes=[];for(const n of sampleIndexes(documentProxy.numPages)){try{const page=await documentProxy.getPage(n),view=page.getViewport({scale:1});sizes.push({n,w:view.width,h:view.height});}catch(error){console.warn('Size of page '+n+' could not be read:',error);}}
  const result={version:GEOMETRY_VERSION,sizes,...classifyPageSizes(sizes)};if(key&&sizes.length)setReaderCache(key,result);
  console.debug('Page shapes: '+(result.scroll?'a scrolling document':'an ordinary book')+' ('+result.reason+')');return result;
}
// The position in a continuous document: the page at the top of the reader and how far down it the reader is.
let continuousSaveTimer=null;
function handleContinuousPosition(position){
  if(!pdfDoc)return;const total=pdfDoc.numPages,page=position.page;pdfPage=page;
  setPageIndicator(pageIndicator([page],total));$('reader-prev').disabled=page<=1&&position.fraction<=0.005;$('reader-next').disabled=page>=total;
  if(page!==readerScrubCurrent&&!readerScrubbing)updateReaderScrubber(page,total);
  if(!$('viewer').classList.contains('pan-mode'))requestAnimationFrame(updateViewerPanMode);
  clearTimeout(continuousSaveTimer);continuousSaveTimer=setTimeout(commitContinuousProgress,350);
}
function commitContinuousProgress(){
  clearTimeout(continuousSaveTimer);if(!pdfContinuous||!pdfDoc||!currentBook)return;const position=pdfContinuous.position();
  save((position.page-1+position.fraction)/pdfDoc.numPages,{page:position.page,offset:Math.round(position.fraction*1000)/1000,atEnd:position.page===pdfDoc.numPages||position.atBottom===true});
}
async function readPdf(book,generation){
  const puzzleRead=puzzleCacheRead(book);
  $('reader-subtitle').textContent=book.author||'PDF · Contents and internal links are supported.';
  const key=currentBookFileUrl;let documentProxy;setLoadStage('opening the PDF document');try{documentProxy=await acquirePdfDocument(key,{url:key},{priority:true});}catch(error){throw new Error('This PDF could not be opened. '+(error?.message||'The file may be damaged.'));}if(generation!==readerGeneration){releasePdfDocument(key);return;}pdfDocumentKey=key;pdfDoc=turnedDocument(documentProxy);reportPageCount(currentBook,documentProxy.numPages);
  readerPageCount=pdfDoc.numPages;pdfPage=Math.max(1,Math.min(pdfDoc.numPages,book.progress?.page||1));pdfPanelIndex=Math.max(0,Number(book.progress?.scene)||0);updateReaderScrubber(pdfPage,readerPageCount);setReaderChapters([]);$('reader-prev').onclick=()=>advancePdf(-1,generation);$('reader-next').onclick=()=>advancePdf(1,generation);window.addEventListener('resize',resizePdfPage);
  setLoadStage('measuring the pages');const geometry=await detectScrollingPdf(documentProxy,book);if(generation!==readerGeneration)return;
  if(geometry?.scroll){
    // Web pages printed one after another (an eGuide): one continuous scroll, every page fitted to the width, no layouts to choose from.
    setLoadStage('laying out '+readerPageCount+' pages for continuous reading');
    readerLayout='continuous';lockLayoutToContinuous();syncPageDirection();syncPenButton();readerZoom=100;updateZoomUi();const start={page:pdfPage,fraction:Number(book.progress?.offset)||0};
    pdfContinuous=createContinuousViewer({viewer:$('viewer'),doc:pdfDoc,sizes:geometry.sizes,getZoom:()=>readerZoom,isStale:()=>generation!==readerGeneration,onPosition:(...position)=>{if(selectionMenu?.engine==='pdf'&&!pdfSelectionActive())hideSelectionMenu();return handleContinuousPosition(...position);},buildLayer:(wrap,page,number,viewport,isStale)=>addPdfPageOverlays(wrap,page,number,viewport,generation,isStale),...start});
    setLoadStage('rendering page '+pdfPage+' of '+readerPageCount);await pdfContinuous.goTo(start.page,{fraction:start.fraction});
  }else{setLoadStage('rendering page '+pdfPage+' of '+readerPageCount);await primePuzzleState(puzzleRead,generation);if(generation!==readerGeneration)return;await showPdfPage(pdfPage,generation);}
  if(generation===readerGeneration&&!pdfContinuous){void detectMonochromeBook(generation);void detectPuzzleBook(generation);}
  if(generation===readerGeneration)void pdfLinkRepair(generation);
  // Some large guides contain a costly outline. Do not make the reader wait for bookmarks before
  // drawing its first page; fill in the contents panel and chapter bar after the page is visible.
  void (async()=>{let outline=null;try{outline=await pdfDoc.getOutline();if(generation!==readerGeneration)return;if(outline?.length){const heading=document.createElement('h3');heading.textContent='Contents';$('toc').appendChild(heading);nestedToc(outline,0,item=>navigatePdfDestination(item.dest,generation,{title:item.title}));tocHasNative=true;}}catch(error){console.warn('PDF outline could not be read:',error);}await detectPdfChapters(outline,generation).catch(error=>console.warn('PDF chapter detection failed:',error));})();
}
async function detectPdfChapters(outline,generation){
  // Bookmarks are the most reliable source; the contents page is analysed when they give no confident chapter list.
  let bookmarkRows=null;
  if(outline?.length){try{const rows=stripLeadingPageNumbers(await pdfOutlineRows(outline,generation));if(generation!==readerGeneration)return;pdfBookmarkRows=bookmarkRows=rows;setReaderChapters(chaptersFromOutline(rows,{totalPages:readerPageCount}),sectionsFromOutline(rows,{totalPages:readerPageCount}));nestFlatBookmarkPanel(rows);}catch(error){console.warn('PDF outline chapters failed:',error);}}
  // A scrolling document is web pages, not a printed book: it has no folios and no contents page to look for.
  if(pdfContinuous)return;
  try{await detectPdfPageNumbering(generation);}catch(error){console.warn('PDF page numbering failed:',error);}
  if(generation!==readerGeneration)return;
  // Bookmarks that write the printed page in front of each title ("010 BEFORE SCIENCE BEGAN" pointing at page 13) may
  // point at the title page of a chapter opener rather than the opener itself: the chapters begin where the book says.
  if(bookmarkRows?.some(row=>Number.isFinite(row.printed))&&pdfPageNumbering&&readerChapters.length){try{const adjusted=await openerAdjustedRows(bookmarkRows,generation);if(generation!==readerGeneration)return;if(adjusted){pdfBookmarkRows=adjusted;setReaderChapters(chaptersFromOutline(adjusted,{totalPages:readerPageCount}),sectionsFromOutline(adjusted,{totalPages:readerPageCount}));nestFlatBookmarkPanel(adjusted);}}catch(error){console.warn('Chapter opener pages could not be checked:',error);}}
  await scanPdfContents(generation);
}
// A chapter's link or bookmark often lands on the page that carries the chapter's title, which in a book whose
// chapters open on a spread is the right-hand page: the opener itself (a numeral, a picture, a few words) is the
// page before, and it is the page the contents give. When the printed number resolves to one or two pages before
// the target, and every page in between carries next to no text, the chapter begins at the printed page.
const OPENER_MAX_CHARACTERS=120;
async function openerPageFor(printedPage,targetPage,generation=readerGeneration){
  if(!pdfDoc||!Number.isFinite(printedPage)||!Number.isFinite(targetPage))return targetPage;const ahead=targetPage-printedPage;if(ahead<1||ahead>2||printedPage<1)return targetPage;
  for(let number=printedPage;number<targetPage;number++){if(generation!==readerGeneration)return targetPage;let characters=0;try{const page=await pdfDoc.getPage(number),content=await page.getTextContent();characters=content.items.reduce((sum,item)=>sum+String(item.str||'').replace(/\s+/g,'').length,0);}catch{return targetPage;}if(characters>OPENER_MAX_CHARACTERS)return targetPage;}
  return printedPage;
}
// Bookmark rows with their chapter pages moved back to the opener where the printed number says so (null when nothing moves).
async function openerAdjustedRows(rows,generation){
  const total=readerPageCount,chapterPages=new Set(chaptersFromOutline(rows,{totalPages:total}).map(chapter=>chapter.page));if(!chapterPages.size)return null;
  let moved=false;const adjusted=[];
  for(const row of rows){if(generation!==readerGeneration)return null;if(!chapterPages.has(row.page)||!Number.isFinite(row.printed)){adjusted.push(row);continue;}const printed=printedToPage(pdfPageNumbering,row.printed,total),page=printed?await openerPageFor(printed,row.page,generation):row.page;if(page!==row.page)moved=true;adjusted.push(page!==row.page?{...row,page,openerOf:row.page,goTo:null}:row);}
  if(moved)console.debug('Chapter openers: '+adjusted.filter(row=>row.openerOf).map(row=>row.openerOf+'→'+row.page+' '+row.label).join(' | '));
  return moved?adjusted:null;
}
// Bumped whenever the contents scan changes what it finds, so a book's kept result is recomputed rather than served stale.
const PDF_INDEX_VERSION=11;
async function scanPdfContents(generation){
  // The scan reads text from up to 35 pages (recognising it on pages that have none), which is slow, so the
  // outcome is kept per book and reused. It yields the contents page, clickable entries on it and chapters.
  if(!pdfDoc||generation!==readerGeneration)return;
  const key=currentBook?.id?readerCacheKey('pdf-index',currentBook):null;let index=key?await getReaderCache(key):undefined;if(generation!==readerGeneration)return;
  const usable=value=>Boolean(value&&typeof value==='object'&&value.version===PDF_INDEX_VERSION&&value.numbering===numberingKey(pdfPageNumbering)&&Array.isArray(value.chapters));
  if(!usable(index)&&currentBook?.remote){const got=await hostFinding('pdf-index');if(generation!==readerGeneration)return;if(usable(got)){index=got;if(key)setReaderCache(key,got);}}   // (the host's finding, when it has or makes one)
  if(!usable(index)){index=await computePdfIndex(generation);if(!index||generation!==readerGeneration)return;if(key)keepFinding(key,index);}
  if(index.contentsPage){const button=$('reader-return-toc');button.hidden=false;button.onclick=()=>showPdfPage(index.contentsPage,generation);button.title='Jump to Page '+readerPageLabel(index.contentsPage);}
  const contentsChapters=(index.chapters||[]).map(({label,page})=>({label,page})),contentsSections=(index.sections||[]).map(({label,page})=>({label,page}));
  // No bookmarks: the chapters and sections found on the contents page also fill the side panel (bookmarks, when there are any, already do).
  if(!readerChapters.length){if(contentsChapters.length){setReaderChapters(contentsChapters,contentsSections);if(!tocHasNative)replacePdfToc(generation);else nestBookmarkPanelByChapters(pdfBookmarkRows,contentsChapters);}}
  else if(mostLabelsLookLikeFileNames(readerChapters)){
    // Bookmarks named after production files ("F3_GoY_Ch05A-I") identify the chapters but not their titles: the
    // contents page supplies those. Without a usable contents page, the chapter number in the file name is kept.
    // (sections read from the bookmarks keep their pages, but not a name that is a file name)
    const keep=readerSections.filter(section=>!looksLikeFileName(section.label));
    if(contentsChapters.length){setReaderChapters(contentsChapters,contentsSections.length?contentsSections:(sameChapterPages(readerChapters,contentsChapters)?keep:[]));replacePdfToc(generation);}
    else{const renamed=[];for(const chapter of readerChapters){const label=chapterLabelFromFileName(chapter.label)||chapter.label;if(renamed.length&&renamed[renamed.length-1].label===label)continue;renamed.push({...chapter,label});}setReaderChapters(renamed,keep);}
  }
  // Bookmarks that name the chapters but no sections: the sections of the contents page are theirs when both lists have the same chapters and
  // every section falls in the same chapter under both; they are added to the bookmark list under their chapters.
  else if(!readerSections.length&&contentsSections.length&&sameChapterPages(readerChapters,contentsChapters)&&sectionsFitChapters(contentsSections,contentsChapters,readerChapters)){setReaderSections(contentsSections);addSectionsToBookmarkPanel(generation);}
  pdfIndexLinks=new Map(Object.entries(index.links||{}).map(([page,links])=>[Number(page),links]));
  // A contents page already on screen gets its entries made clickable now.
  const shown=pageGroup(pdfDoc.numPages,pdfPage);if(!headless&&shown.some(number=>pdfIndexLinks.has(number))&&!isAnimation()){$('viewer').dataset.page='';showPdfPage(pdfPage,generation);}
}
// The side panel lists the bookmarks. Without bookmarks (or when they carry file names instead of titles) it lists the
// chapters read from the contents page, each followed by its sections: the panel is then the book's index.
function replacePdfToc(generation){const panel=$('toc');panel.replaceChildren($('reader-toc-close'));const heading=document.createElement('h3');heading.textContent='Contents';panel.appendChild(heading);nestedToc(contentsTree(readerChapters.map(({label,page})=>({label,page})),readerSections.map(({label,page})=>({label,page}))),0,item=>showPdfPage(item.page,generation));tocHasNative=false;}
// The start page of the chapter a page falls in.
function chapterPageAt(chapters,page){let found;for(const chapter of chapters||[]){if(chapter.page>page)break;found=chapter.page;}return found;}
function sectionsFitChapters(sections,contentsChapters,chapters){return (sections||[]).every(section=>chapterPageAt(contentsChapters,section.page)===chapterPageAt(chapters,section.page));}
// The bookmark list is kept as it is and the sections found on the contents page are added to it, each under its chapter's bookmark.
function addSectionsToBookmarkPanel(generation){if(!tocHasNative||!readerSections.length||!pdfBookmarkRows.length)return;const buttons=[...$('toc').querySelectorAll('button')].filter(button=>button.id!=='reader-toc-close'),tree=contentsTree(readerChapters.map(({label,page})=>({label,page})),readerSections.map(({label,page})=>({label,page})));for(const chapter of tree){const row=pdfBookmarkRows.find(candidate=>candidate.page===chapter.page&&buttons[candidate.button]),anchor=row&&buttons[row.button];if(!anchor||!chapter.subitems.length)continue;let after=anchor;const pad=parseInt(anchor.style.paddingLeft,10)||7;for(const section of chapter.subitems){const button=document.createElement('button');button.textContent=section.label;button.className='toc-section';button.style.paddingLeft=(pad+10)+'px';button.onclick=()=>showPdfPage(section.page,generation);after.after(button);after=button;}}}
// Bookmarks that come as one flat list (chapters and their sections at one depth, "010 BEFORE SCIENCE BEGAN" followed by
// "016 Early Metallurgy") are shown in the side panel as the index they are: the chapters in bold, their sections indented
// beneath them, and whatever comes before the first chapter (the contents entry itself) left as it is.
function nestFlatBookmarkPanel(rows){
  if(!tocHasNative||!rows?.length)return;const level=outlineChapterLevel(rows,{totalPages:readerPageCount});if(!level?.flat)return;
  const buttons=[...$('toc').querySelectorAll('button')].filter(button=>button.id!=='reader-toc-close'),chapterPages=new Set(level.chapters.map(chapter=>chapter.page));
  let inChapter=false;
  for(const row of rows){const button=buttons[row.button];if(!button)continue;const isChapter=chapterPages.has(row.page)&&level.chapters.some(chapter=>chapter.page===row.page&&normalizeLabel(chapter.label)===normalizeLabel(row.label));
    if(isChapter){inChapter=true;button.className='toc-chapter';button.style.paddingLeft='7px';}
    else if(inChapter){button.className='toc-section';button.style.paddingLeft='17px';}}
}
// Flat bookmarks whose chapters the bookmarks themselves could not tell (page numbers written before some titles and after others, as in
// Natural Wonders of the World) but the contents page could: the panel is nested by those chapters — a bookmark is a chapter's when it names
// the same title (the numbers aside) or points at the same page, give or take an opener — the rest indented beneath them.
function nestBookmarkPanelByChapters(rows,chapters){
  if(!tocHasNative||!rows?.length||!chapters?.length)return;const plain=label=>normalizeLabel(String(label||'').replace(/^\s*\d{1,4}\s+|\s+\d{1,4}\s*$/g,'')).toLowerCase();
  const titles=new Set(chapters.map(chapter=>plain(chapter.label))),buttons=[...$('toc').querySelectorAll('button')].filter(button=>button.id!=='reader-toc-close'),chapterRows=new Set();
  for(const chapter of chapters){let best=null;for(const row of rows){const gap=Math.abs(Number(row.page)-Number(chapter.page));if(gap<=2&&(!best||gap<best.gap))best={row,gap};}if(best)chapterRows.add(best.row);}   // (the one bookmark nearest a chapter's page)
  let inChapter=false;
  for(const row of rows){const button=buttons[row.button];if(!button)continue;const isChapter=titles.has(plain(row.label))||chapterRows.has(row);
    if(isChapter){inChapter=true;button.className='toc-chapter';button.style.paddingLeft='7px';}
    else if(inChapter){button.className='toc-section';button.style.paddingLeft='17px';}}
}
// Two lists of chapters are the same chapters when (nearly) all of them start on the same pages.
function sameChapterPages(a,b){const first=new Set((a||[]).map(chapter=>chapter.page)),second=new Set((b||[]).map(chapter=>chapter.page));if(!first.size||!second.size)return false;let shared=0;for(const page of first)if(second.has(page))shared++;return shared>=Math.max(first.size,second.size)*0.9;}
// Pages without a text layer are rendered and their text recognised; the result takes the shape of PDF.js text items.
// The engine reads the page as rendered and a thresholded copy of it (light type, and pages beside dark pictures,
// are lost to the engine's own page-wide threshold, while text printed over a picture reads better as rendered);
// the reading that made out clearly more words is kept. The weight of each line (bold or not) is measured on the page as rendered.
async function recognizePdfPage(page){
  const width=page.view[2]-page.view[0],height=page.view[3]-page.view[1],scale=Math.min(4,Math.max(0.4,1400/width)),canvas=await renderPdfPageCanvas(page,scale);
  return readTextOnCanvas(canvas,scale,height);
}
// The text on a page drawn on a canvas (`scale` canvas pixels per unit of the page, `pageHeight` in those units), as text items: the page as drawn and a thresholded copy are both read, and the better reading is kept. A PDF page and a comic page are read alike.
async function readTextOnCanvas(canvas,scale,pageHeight){
  const plain=await recognizeCanvas(canvas,{mode:'sparse',weigh:true});
  const inked=document.createElement('canvas');inked.width=canvas.width;inked.height=canvas.height;
  inked.getContext('2d').putImageData(localThreshold(canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height)),0,0);
  const thresholded=await recognizeCanvas(inked,{mode:'sparse',weigh:canvas});canvas.width=canvas.height=inked.width=inked.height=1;
  const result=ocrQuality(thresholded)>ocrQuality(plain)*1.15?thresholded:plain;
  return ocrItems(result,scale,pageHeight);
}
// A scanned contents page is read again by its column of page numbers (contents-columns.js): the numbers the first reading found say where the column is, and every row of the column is then read from the picture of the page drawn large,
// which finds the entries the page-wide reading missed. The bookmarks of the book, when it has them, give the numbers (and the titles) of its chapters to check the reading against. Returns the page's entries, or null when the first reading stands.
function contentsColumnHints(){
  if(!pdfPageNumbering||!pdfBookmarkRows?.length)return [];
  return chaptersFromOutline(pdfBookmarkRows,{totalPages:readerPageCount}).map(chapter=>({number:Number(printedLabel(pdfPageNumbering,chapter.page)),label:looksLikeFileName(chapter.label)?'':chapter.label})).filter(hint=>Number.isInteger(hint.number)&&hint.number>=1);
}
const columnPorts={makeCanvas:(width,height)=>{const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(width));canvas.height=Math.max(1,Math.round(height));return canvas;},recognize:(canvas,{mode,digits})=>recognizeCanvas(canvas,{mode,digits,raw:true}),threshold:localThreshold};
async function refineScannedContentsPage(scan,pageEntries,total,generation){
  const width=scan.width,height=scan.page.view[3]-scan.page.view[1],scale=Math.min(4,Math.max(1,2500/width),Math.sqrt(16e6/(width*height)));let canvas=null;
  try{
    canvas=await renderPdfPageCanvas(scan.page,scale);if(generation!==readerGeneration)return null;
    // (whether the first reading made chapters of the page decides how much the column has to add to it: on a copy, since judging chapters touches the entries)
    const firstHadChapters=chaptersFromContentsEntries(pageEntries.map(entry=>({...entry}))).length>0;
    const refined=await refineContentsPage({page:{canvas,scale,width,height},entries:pageEntries,total,hints:contentsColumnHints(),firstHadChapters,ports:columnPorts,alive:()=>generation===readerGeneration});
    if(refined)console.debug('Contents column of page '+scan.number+' read again: '+refined.rows+' rows in '+refined.columns+' column(s) ('+pageEntries.filter(entry=>Number.isFinite(entry.number)).length+' numbered entries in the first reading)');
    return refined?refined.entries:null;
  }catch(error){console.warn('The column of page numbers on page '+scan.number+' could not be read again:',error);return null;}
  finally{if(canvas)canvas.width=canvas.height=1;}
}
async function computePdfIndex(generation){
  if(!pdfDoc||generation!==readerGeneration)return null;const total=pdfDoc.numPages,front=Math.min(15,total),candidates=new Set();for(let p=1;p<=front;p++)candidates.add(p);for(let p=Math.max(1,total-19);p<=total;p++)candidates.add(p);
  const scanned=[],pending=[];
  const scoreScan=scan=>{const entries=extractContentsEntries(scan.items,{},scan.width,{columnGap:scan.ocr?1.7:3});attachStackedNumbers(entries);if(scan.ocr)repairOcrNumbers(entries);scan.score=contentsPageScore({text:scan.items.map(item=>item.str||'').join(' '),links:scan.links.length,entries,maxNumber:total});return scan;};
  for(const number of [...candidates].sort((a,b)=>a-b)){if(generation!==readerGeneration)return null;try{const page=await pdfDoc.getPage(number),[text,annotations]=await Promise.all([page.getTextContent(),page.getAnnotations({intent:'display'})]),items=(text.items||[]).filter(item=>item.str&&item.str.trim()),links=annotations.filter(item=>item.subtype==='Link'&&item.dest&&!item.url),width=page.view[2]-page.view[0];
    // A front page with (almost) no text is probably an image of a page; its text is recognised only when needed.
    if(items.length<3&&number<=front)pending.push({number,page,links,width});else scanned.push(scoreScan({number,page,items,links,width,ocr:false}));}catch(error){console.warn('PDF contents page scan failed on page '+number+':',error);}}
  const recognize=async scan=>{if(scan.done)return scan;scan.done=true;try{scan.items=await recognizePdfPage(scan.page);scan.ocr=true;scanned.push(scoreScan(scan));}catch(error){console.warn('Text recognition failed on page '+scan.number+':',error);}return scan;};
  const bestOf=()=>scanned.filter(entry=>entry.score.isContents).sort((a,b)=>b.score.score-a.score.score)[0];
  // Pages that continue the contents: pages listing entries of their own (a few numbers on the page after the contents,
  // a table, do not count) that follow the best page, or each other, within two pages (a contents list may begin
  // after a title spread, or run on across an opening).
  const contentsRun=best=>contentsRunOf(scanned,best);
  // Recognise image pages in reading order until a contents page turns up, then the pages that may continue it, then stop.
  let best=bestOf();
  for(const scan of pending){if(generation!==readerGeneration)return null;if(best){const run=contentsRun(best),first=Math.min(...run),last=Math.max(...run);if(scan.number<first-2||scan.number>last+2)continue;}await recognize(scan);if(generation!==readerGeneration)return null;best=bestOf();}
  if(generation!==readerGeneration)return null;const numberingId=numberingKey(pdfPageNumbering);if(!best)return {version:PDF_INDEX_VERSION,numbering:numberingId,contentsPage:null,chapters:[],sections:[],links:{}};
  const run=contentsRun(best),index={version:PDF_INDEX_VERSION,numbering:numberingId,contentsPage:Math.min(...run),chapters:[],sections:[],links:{}};
  const contentsPages=scanned.filter(entry=>run.has(entry.number)).sort((a,b)=>a.number-b.number),entries=[];
  for(const scan of contentsPages){if(generation!==readerGeneration)return null;const fonts=scan.ocr?{}:await pdfPageFonts(scan.page,scan.items);let pageEntries=extractContentsEntries(scan.items,fonts,scan.width,{columnGap:scan.ocr?1.7:3});attachStackedNumbers(pageEntries);if(scan.ocr){repairOcrNumbers(pageEntries);pageEntries=(await refineScannedContentsPage(scan,pageEntries,total,generation))||pageEntries;if(generation!==readerGeneration)return null;}const linkPages=[];for(const annotation of scan.links){const page=await pdfDestinationPage(annotation.dest);if(page)linkPages.push({rect:annotation.rect,page,dest:annotation.dest});}for(const entry of pageEntries){const hit=linkPages.find(link=>pdfRectContains(link.rect,entry.box));if(hit){entry.linkPage=hit.page;entry.dest=hit.dest;}entry.pageNumber=scan.number;entries.push(entry);}try{scan.page.cleanup();}catch{}}
  if(generation!==readerGeneration)return null;
  // Page numbers that lost their first digits ("150" read as "50", in the PDF's own text or in the recognised text) are given
  // them back by the order of the whole list: page by page, column by column, top to bottom.
  repairNumbersByOrder(entries,{maxNumber:total});
  console.debug('Contents numbers restored from the order of the list: '+entries.filter(entry=>entry.numberRepaired).map(entry=>entry.numberRead+'→'+entry.number+' '+entry.label).join(' | '));
  // Printed page numbers become PDF pages through the book's numbering (detectPdfPageNumbering); when no
  // folios were found, the numbers are used as they are if they fit inside the book.
  const printed=entries.filter(entry=>entry.label&&Number.isFinite(entry.number)&&!entry.linkPage);
  let numbering=pdfPageNumbering;
  if(!numbering&&printed.length){const inRange=printed.filter(entry=>entry.number>=1&&entry.number<=total).length;if(inRange>=3&&inRange>=printed.length*0.7)numbering={offset:0};}
  const resolve=entry=>entry.linkPage||(numbering&&Number.isFinite(entry.number)?printedToPage(numbering,entry.number,total):null);
  // Every entry with a title and a resolvable target becomes a clickable area on its contents page.
  for(const entry of entries){const page=resolve(entry);if(!page||!entry.label||!/[a-z]{2}/i.test(entry.label)||entry.label.length>120||!entry.box)continue;const box=entry.box;(index.links[entry.pageNumber]??=[]).push({left:box.left-2,bottom:box.bottom-2,right:box.right+2,top:box.top+2,page,label:entry.label.slice(0,80)});}
  // Chapters are read from the contents page even when the bookmarks already gave some: they name chapters whose bookmarks carry file names.
  console.debug('Contents pages '+contentsPages.map(scan=>scan.number+(scan.ocr?'*':'')).join(', ')+': '+entries.length+' entries; chapter-word entries: '+entries.filter(entry=>hasChapterKeyword(entry.label)).map(entry=>(entry.number??'-')+(entry.bold?'B':'')+(entry.indented?'i':'')+': '+entry.label).join(' | '));
  const chapters=chaptersFromContentsEntries(entries);if(!chapters.length)return index;
  // (a chapter whose link lands on the title page of its opener spread begins on the opener, where the printed number points)
  const rows=[];for(const chapter of chapters){let page=resolve(chapter);if(!page)continue;if(chapter.linkPage&&numbering&&Number.isFinite(chapter.number)){const printed=printedToPage(numbering,chapter.number,total);if(printed)page=await openerPageFor(printed,page,generation);}if(generation!==readerGeneration)return null;rows.push({label:chapter.label,page});}
  const confident=passesChapterRules(rows,{totalPages:total});
  console.debug('Contents page '+best.number+': '+entries.length+' entries, '+chapters.length+' chapter candidates, '+rows.length+' resolved'+(confident?'':' (not confident, discarded)'),rows.map(row=>row.page+': '+row.label).join(' | '));
  // Sections: what the contents page lists that is not a chapter, when the chapters are confident and the sections hold together.
  const sections=confident?sectionsFromContentsEntries(entries,chapters,{resolve,totalPages:total}).map(({label,page})=>({label,page})):[];
  console.debug('Sections found on the contents page: '+(sections.length?sections.length+' — '+sections.map(row=>row.page+': '+row.label).join(' | '):'none'));
  return {...index,chapters:confident?rows:[],sections};
}
// ---- The contents page of a comic ----
// A comic's pages are pictures, so its contents page is found by reading the text of its first pages with the text recognizer and judging each page as the contents page of a PDF is judged (a heading such as "Table of Contents", or a list of numbered entries).
// Reading stops soon after the contents page has been found; what was found is kept with the book, and the home button then goes to that page. (Entries are not turned into chapters: a comic has no printed page numbers to be matched with.)
const COMIC_INDEX_VERSION=1,COMIC_INDEX_FRONT=15;
// A comic page drawn at the size the recognizer likes (about 1400 pixels wide), read as a page of a PDF is; the text items are in the picture's own pixels.
// A long strip (a webtoon) is no contents page and would be a canvas of tens of megapixels: it is not drawn.
async function recognizeComicPage(pages,index){
  const record=pages[index];if(!record)return null;
  const bitmap=await createImageBitmap(await comicRecordBlob(record)),width=bitmap.width,height=bitmap.height;
  if(height>width*3){bitmap.close?.();return {items:[],width,height};}
  const scale=Math.min(4,Math.max(0.4,1400/width)),canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
  const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close?.();
  return {items:await readTextOnCanvas(canvas,canvas.width/width,height),width,height};
}
// The reading goes on only when nobody else is waiting for the recognizer (a person who asked for the lettering of a page, say), for a few seconds at most.
async function waitForTextRecognition(alive,limit=6000){const until=Date.now()+limit;while(alive()&&ocrStatus().queued>0&&Date.now()<until)await new Promise(resolve=>setTimeout(resolve,250));}
async function computeComicIndex(generation){
  const pages=comicPages,total=pages.length,front=Math.min(COMIC_INDEX_FRONT,total),scanned=[],alive=()=>generation===readerGeneration&&comicPages===pages;let failed=0;
  const bestOf=()=>scanned.filter(scan=>scan.score.isContents).sort((a,b)=>b.score.score-a.score.score)[0];
  for(let number=1;number<=front;number++){
    if(!alive())return null;
    const best=bestOf();if(best&&number>Math.max(...contentsRunOf(scanned,best))+2)break;   // (the pages that may continue the contents are read, then reading stops)
    try{
      await waitForTextRecognition(alive);if(!alive())return null;
      const read=await recognizeComicPage(pages,number-1);if(!alive())return null;
      if(read){const entries=extractContentsEntries(read.items,{},read.width,{columnGap:1.7});attachStackedNumbers(entries);repairOcrNumbers(entries);scanned.push({number,links:[],score:contentsPageScore({links:0,entries,maxNumber:total,headingRequired:true})});}
    }catch(error){failed++;console.warn('Contents page scan failed on page '+number+':',error);}
  }
  const best=bestOf();return {version:COMIC_INDEX_VERSION,contentsPage:best?best.number:null,failed};
}
async function scanComicContents(generation){
  if(!comicPages.length||generation!==readerGeneration)return;
  const key=currentBook?.id?readerCacheKey('comic-index',currentBook):null;let index=key?await getReaderCache(key):undefined;if(generation!==readerGeneration)return;
  const usable=value=>Boolean(value&&typeof value==='object'&&value.version===COMIC_INDEX_VERSION&&'contentsPage' in value);
  if(!usable(index)&&currentBook?.remote){const got=await hostFinding('comic-index');if(generation!==readerGeneration)return;if(usable(got)){index=got;if(key)setReaderCache(key,got);}}
  if(!usable(index)){
    await new Promise(resolve=>setTimeout(resolve,1500));if(generation!==readerGeneration||ocrStatus().failed)return;   // (the book's own first page comes first; a recognizer that could not be started is not asked fifteen times)
    index=await computeComicIndex(generation);if(!index||generation!==readerGeneration)return;
    // "No contents page" is kept only when most of the pages could be read: with the recognizer out of order it would be a lie that is never looked into again.
    if(key&&(index.contentsPage||index.failed<Math.ceil(Math.min(COMIC_INDEX_FRONT,comicPages.length)/2)))keepFinding(key,{version:COMIC_INDEX_VERSION,contentsPage:index.contentsPage});
  }
  if(index.contentsPage&&index.contentsPage>=1&&index.contentsPage<=readerPageCount){const button=$('reader-return-toc');button.hidden=false;button.onclick=()=>navigateToPage(index.contentsPage);button.title='Jump to Page '+index.contentsPage;}
}
async function pdfOutlineRows(items,generation,depth=0,result=[],counter={n:0}){for(const item of items||[]){if(generation!==readerGeneration)return result;const button=counter.n++;if(item.dest){const found=await pdfDestinationPage(item.dest),page=found&&((await repairedOutlinePage(item,found,generation))||found);if(page)result.push({label:item.title||item.label||'',page,depth,button,goTo:()=>navigatePdfDestination(item.dest,generation,{title:item.title})});}if(item.items?.length)await pdfOutlineRows(item.items,generation,depth+1,result,counter);}return result;}
async function pdfPageFonts(page,items){const fonts={};try{await page.getOperatorList();}catch{return fonts;}for(const item of items||[]){const name=item?.fontName;if(!name||fonts[name])continue;try{if(page.commonObjs.has(name)){const font=page.commonObjs.get(name);fonts[name]={name:font?.name||'',bold:Boolean(font?.bold),black:Boolean(font?.black)};}}catch{}}return fonts;}
function pdfRectContains(rect,box){if(!Array.isArray(rect)||rect.length<4||!box)return false;const left=Math.min(rect[0],rect[2])-2,right=Math.max(rect[0],rect[2])+2,bottom=Math.min(rect[1],rect[3])-2,top=Math.max(rect[1],rect[3])+2,x=(box.left+box.right)/2,y=(box.bottom+box.top)/2;return x>=left&&x<=right&&y>=bottom&&y<=top;}
// Finds the book's own page numbers. Up to six pages in the middle of the book are checked for a folio: first in
// their text, then, for pages that carry none there, by recognising the corners and margin middles of the rendered
// page. The difference between file position and printed number must agree across the sampled pages; otherwise the
// PDF's own page labels are used (when they say something), and failing those, the file's page count. The outcome is kept per book, except that a search of a streamed book that ran out of time without finding anything is made again the next time.
async function detectPdfPageNumbering(generation){
  if(!pdfDoc||generation!==readerGeneration)return;
  const key=currentBook?.id?readerCacheKey('pdf-pages',currentBook):null;let cached=key?await getReaderCache(key):undefined;if(generation!==readerGeneration)return;
  const usable=value=>Boolean(value&&typeof value==='object'&&value.version===2&&!isUselessNumbering(value.numbering));
  if(!usable(cached)&&currentBook?.remote){const got=await hostFinding('pdf-pages');if(generation!==readerGeneration)return;if(usable(got)){cached=got;if(key)setReaderCache(key,got);}}
  let numbering;
  if(usable(cached))numbering=cached.numbering||null;
  else{const looked=await computePdfPageNumbering(generation);if(generation!==readerGeneration||!looked)return;numbering=looked.numbering;if(key&&!looked.retry)keepFinding(key,{version:2,numbering});}
  pdfPageNumbering=numbering;refreshPdfPageDisplay();
}
async function computePdfPageNumbering(generation){
  // The search is bounded: about twenty seconds in all (a minute for a book that is streamed from a host, whose pages come over the line) and a few seconds per page, so a book whose numbers cannot
  // be read (or that has none) costs little and simply keeps the file's own count.
  const total=pdfDoc.numPages,samples=[],started=Date.now(),deadline=started+(currentBook?.remote?60000:20000);let learned=null,index=0;
  for(const number of samplePages(total)){
    if(generation!==readerGeneration)return null;if(Date.now()>deadline)break;
    let page;try{page=await pdfDoc.getPage(number);}catch{continue;}
    const height=page.view[3]-page.view[1],width=page.view[2]-page.view[0];let numbers=[];
    try{const text=await page.getTextContent();numbers=marginNumbers(text.items,height,width);}catch{}
    if(!numbers.length){try{const found=await recognizePdfFolios(page,{learned,sides:!learned&&index<2,deadline:Math.min(deadline,Date.now()+6000)});numbers=found.numbers;if(found.region&&!learned)learned=found.region;}catch(error){console.warn('Folio recognition failed on page '+number+':',error);}}
    try{page.cleanup();}catch{}
    // A page in the middle of the book cannot carry a number far below its position: small numbers are decoration.
    samples.push({pageNumber:number,numbers:[...new Set(numbers)].filter(value=>plausibleFolio(value,number,total))});index++;
    // Three pages that agree settle it; the remaining samples are not needed.
    const settled=offsetFromSamples(samples);if(settled&&settled.votes>=3)break;
  }
  if(generation!==readerGeneration)return null;
  const found=offsetFromSamples(samples);
  let numbering=found?{offset:found.offset}:null;
  if(!numbering){let labels=null;try{labels=await pdfDoc.getPageLabels();}catch{}numbering=numberingFromLabels(labels);}
  console.debug('Page numbering: '+(numbering?JSON.stringify(numbering).slice(0,80):'none found, using the file\'s page count')+' from pages '+samples.map(sample=>sample.pageNumber+'\u2192'+(sample.numbers.join('/')||'\u2013')).join(', ')+' in '+(Date.now()-started)+' ms');
  return {numbering,retry:!numbering&&Boolean(currentBook?.remote)&&Date.now()>=deadline};
}
const plausibleFolio=(value,page,total)=>value>=1&&value>=page*0.5&&value<=page+total;
// Recognises page numbers along the edges of a rendered page. A number read with high confidence ends the search
// of that page; once a region has yielded folios (`learned`), it and the regions like it are tried first. The side
// margins, where numbers are rare, are read only while nothing better is known (`sides`).
async function recognizePdfFolios(page,{learned=null,sides=true,deadline=Infinity}={}){
  // Pages are rendered about 1700 pixels wide whatever their nominal size (a scan may declare a page thousands of points wide).
  const width=page.view[2]-page.view[0],scale=Math.min(3.2,Math.max(0.4,1700/width)),canvas=await renderPdfPageCanvas(page,scale);
  const regions=folioRegions(canvas.width,canvas.height).filter(area=>sides||regionFamily(area.name)!=='side').sort((a,b)=>regionRank(a,learned)-regionRank(b,learned));
  const numbers=new Map();let region=null;
  for(const area of regions){
    if(Date.now()>deadline)break;
    const zoom=1.5,crop=document.createElement('canvas');crop.width=Math.max(1,Math.round(area.width*zoom));crop.height=Math.max(1,Math.round(area.height*zoom));
    const cropContext=crop.getContext('2d',{willReadFrequently:!gpuPreferred()});cropContext.imageSmoothingQuality='high';cropContext.drawImage(canvas,area.x,area.y,area.width,area.height,0,0,crop.width,crop.height);
    const cropScale=scale*zoom,seen=[],confident=()=>seen.some(word=>word.confidence>=90);
    // Up to three readings of each crop: the picture as it is, the picture reduced to ink on paper, and (corners only) the crop read as one block.
    seen.push(...folioWords(await recognizeCanvas(crop,{mode:'sparse'}),cropScale));
    if(!confident()&&Date.now()<=deadline){const inked=document.createElement('canvas');inked.width=crop.width;inked.height=crop.height;inked.getContext('2d').putImageData(localThreshold(cropContext.getImageData(0,0,crop.width,crop.height)),0,0);seen.push(...folioWords(await recognizeCanvas(inked,{mode:'sparse'}),cropScale));}
    if(!confident()&&Date.now()<=deadline&&/-(?:left|right)$/.test(area.name))seen.push(...folioWords(await recognizeCanvas(crop,{mode:'block'}),cropScale));
    for(const word of seen){numbers.set(word.value,Math.max(numbers.get(word.value)||0,word.confidence));if(word.confidence>=90&&!region)region=area.name;}
    if(region)break;
  }
  canvas.width=canvas.height=1;
  return {numbers:[...numbers.keys()],region};
}
const regionFamily=name=>name.endsWith('-side')?'side':name.split('-')[0];
const regionRank=(area,learned)=>!learned?0:area.name===learned?0:regionFamily(area.name)===regionFamily(learned)?1:2;
async function renderPdfPageCanvas(page,scale){
  const viewport=page.getViewport({scale}),canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
  // The rendered pixels are read back (thresholding, ink measurement, folio crops), so the context is created for reading — unless the graphics card is to do the rasterizing (Settings > Application, 1.8.86): then the page is drawn on the card and read back once.
  const context=canvas.getContext('2d',{willReadFrequently:!gpuPreferred()});context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);
  await page.render({canvasContext:context,viewport}).promise;return canvas;
}
function advancePdf(direction,generation=readerGeneration){if(!pdfDoc)return;if(direction>0&&!pdfContinuous&&hopAtEnd())return;
  // Previous page goes back to the top of the page being read first, then to the page before it.
  if(pdfContinuous){const position=pdfContinuous.position();void pdfContinuous.goTo(direction<0&&position.fraction>0.02?position.page:position.page+direction,{fraction:0});return;}if(isAnimation()){const current=pdfPanelCache.get(pdfPage);if(current?.panels.length>1){if(direction>0&&pdfPanelIndex<current.panels.length-1){pdfPanelIndex++;renderPdfPanelPage(pdfPage,generation);return;}if(direction<0&&pdfPanelIndex>0){pdfPanelIndex--;renderPdfPanelPage(pdfPage,generation);return;}}const target=pdfPage+direction;if(target<1||target>pdfDoc.numPages)return;pdfPanelIndex=direction<0?Number.MAX_SAFE_INTEGER:0;$('viewer').dataset.page='';showPdfPage(target,generation);return;}const pages=pageGroup(pdfDoc.numPages,pdfPage),target=direction<0?pages[0]-1:pages[pages.length-1]+1;showPdfPage(target,generation);}
// A PDF whose links (and bookmarks) all lead to one place — a conversion that lost their destinations ("100 Interactive Riddles and Brain Teasers": 732 links, every one of them to page 2) — is mended from its own words
// (pdf-links.js, 1.9.14): found once for the book (kept in the reader's cache, a quick look at the links of every page), and used when a link or a bookmark is clicked. The last jump made by such a link is remembered
// ("Go Back" returns to where the person came from).
let pdfLinks=null,pdfLinkTrail=null;
// (a book of more than this is not looked at, and a book streamed from a host not unless it is small: the pages' own notes are read one by one, which for a big book streamed from a host is most of the file)
const PDF_LINKS_MAX_BYTES=120*1024*1024,PDF_LINKS_REMOTE_MAX_BYTES=25*1024*1024,PDF_LINKS_CLICK_WAIT_MS=2500,PDF_LINKS_OUTLINE_WAIT_MS=4000;
function pdfLinkRepair(generation){
  if(pdfLinks&&pdfLinks.generation===generation)return pdfLinks.promise;if(!pdfDoc||Number(currentBook?.bytes)>PDF_LINKS_MAX_BYTES||(currentBook?.remote&&!(Number(currentBook?.bytes)<=PDF_LINKS_REMOTE_MAX_BYTES)))return Promise.resolve(null);
  const book=currentBook,key=book?.id?readerCacheKey('pdf-links',book):null,state={generation,value:null,promise:null};
  state.promise=(async()=>{let value=key?await getReaderCache(key):undefined;if(generation!==readerGeneration)return null;
    if(!(value&&value.version===PDF_LINKS_VERSION)){value=await analyzeLinkDestinations(pdfDoc,{isStale:()=>generation!==readerGeneration,tick:()=>new Promise(resolve=>setTimeout(resolve,0))});if(generation!==readerGeneration||!value)return null;if(key)setReaderCache(key,value);}
    state.value=value;return value;})().catch(error=>{console.warn('The links of this PDF could not be checked:',error);return null;});
  pdfLinks=state;return state.promise;}
// The page a link or a bookmark should open when the PDF's own destination is lost (0: leave it to the PDF).
// What the look at the links found, waited for up to `ms`; once the wait has run out for this book it is not waited for again (the click goes where the PDF says, the bookmarks are as they are), and what is found later is used.
async function pdfLinkValue(generation,ms){
  const promise=pdfLinkRepair(generation),state=pdfLinks&&pdfLinks.generation===generation?pdfLinks:null;
  if(state?.value)return state.value;if(!state||state.gaveUp)return null;
  const value=await Promise.race([promise,new Promise(resolve=>setTimeout(()=>resolve(null),ms))]);if(!value&&!state.value)state.gaveUp=true;return value||state.value||null;}
async function repairedPdfPage(destination,hint,generation){
  if(!pdfDoc||!hint)return 0;const value=await pdfLinkValue(generation,PDF_LINKS_CLICK_WAIT_MS);if(!value?.index||generation!==readerGeneration)return 0;
  const clicked=await pdfDestinationPage(destination),trail=pdfLinkTrail&&pdfLinkTrail.generation===generation?pdfLinkTrail:null;
  return repairedLinkPage(value,hint,{clicked,trail,getItems:async number=>linkTextItems(await(await pdfDoc.getPage(number)).getTextContent())});}
async function repairedOutlinePage(item,found,generation){
  const value=await pdfLinkValue(generation,PDF_LINKS_OUTLINE_WAIT_MS);if(!value?.index||generation!==readerGeneration)return 0;
  return repairedLinkPage(value,{title:item.title||''},{clicked:found,getItems:async number=>linkTextItems(await(await pdfDoc.getPage(number)).getTextContent())});}
async function navigatePdfDestination(destination,generation=readerGeneration,hint=null){
  if(!pdfDoc||!destination||generation!==readerGeneration)return;
  if(hint){const repaired=await repairedPdfPage(destination,hint,generation);if(generation!==readerGeneration)return;if(repaired){if(hint.page)pdfLinkTrail={generation,from:hint.page,to:repaired};try{if(pdfContinuous)await pdfContinuous.goTo(repaired,{fraction:0});else await showPdfPage(repaired,generation);}catch{if(generation===readerGeneration)toast('This PDF contents link could not be opened.');}return;}}
  try{const dest=typeof destination==='string'?await pdfDoc.getDestination(destination):destination;if(generation!==readerGeneration||!dest?.length)return;const first=dest[0],target=Number.isInteger(first)?first+1:await pdfDoc.getPageIndex(first)+1;if(generation!==readerGeneration)return;
    // In a continuous document a link may point into the middle of a long page: go to that place, not just the page.
    if(pdfContinuous)await pdfContinuous.goTo(target,{points:await destinationDistanceFromTop(dest,target)});else await showPdfPage(target,generation);}
  catch{if(generation===readerGeneration)toast('This PDF contents link could not be opened.');}
}
// How far below the top of its page a link destination lies, in points (null when it names no position).
async function destinationDistanceFromTop(dest,target){const kind=dest[1]?.name,top=kind==='XYZ'?dest[3]:kind==='FitH'||kind==='FitBH'?dest[2]:null;if(!Number.isFinite(top))return null;try{const page=await pdfDoc.getPage(target);return Math.max(0,page.view[3]-top);}catch{return null;}}
function pdfPageCacheContext(maxWidth,maxHeight,fitMode){return[readerLayout,readerZoom,Math.ceil(maxWidth),Math.ceil(maxHeight),fitMode,Math.min(1.5,window.devicePixelRatio||1)].join('|');}
// Puzzle Book: the pages with the solutions of the next puzzle pages, drawn ahead and kept although they lie far from the page read (schedulePdfPrefetch).
let pdfAheadPages=new Set();
function cachePdfBitmap(key,number,context,bitmap,keep=false){if(Math.abs(number-pdfPage)>4&&!keep){bitmap.close();return;}const previous=pdfPageBitmaps.get(key);if(previous)previous.bitmap.close();pdfPageBitmaps.set(key,{number,context,bitmap});}   // (keep: a page far from the one read that is shown beside it all the same — the solutions page of a Puzzle Book)
function prunePdfPageBitmaps(center,context){for(const[key,entry]of pdfPageBitmaps){if(entry.context!==context||(Math.abs(entry.number-center)>4&&!pdfAheadPages.has(entry.number))){entry.bitmap.close();pdfPageBitmaps.delete(key);}}}
async function paintPdfBitmap(page,viewport,ratio,generation,renderId,background=false){
  const canvas=document.createElement('canvas'),context=canvas.getContext('2d');canvas.width=Math.ceil(viewport.width*ratio);canvas.height=Math.ceil(viewport.height*ratio);let task=page.render({canvasContext:context,viewport,transform:ratio===1?null:[ratio,0,0,ratio,0,0]});if(background)pdfPrefetchTasks.add(task);else pdfRenderTasks.push(task);
  try{await task.promise;}catch(error){if(background)pdfPrefetchTasks.delete(task);if(error?.name==='RenderingCancelledException'||generation!==readerGeneration||(!background&&renderId!==pdfRenderId))return null;ratio=Math.min(ratio,.75);canvas.width=Math.ceil(viewport.width*ratio);canvas.height=Math.ceil(viewport.height*ratio);task=page.render({canvasContext:context,viewport,transform:[ratio,0,0,ratio,0,0]});if(background)pdfPrefetchTasks.add(task);else pdfRenderTasks.push(task);try{await task.promise;}catch(retryError){if(background)pdfPrefetchTasks.delete(task);if(retryError?.name==='RenderingCancelledException'||generation!==readerGeneration||(!background&&renderId!==pdfRenderId))return null;throw retryError;}}
  if(background)pdfPrefetchTasks.delete(task);if(generation!==readerGeneration||(!background&&renderId!==pdfRenderId))return null;
  // (coloured within the colouring's window of the pages on screen, as a comic is — the painting is made ahead by ensurePdfColorWindow, so this is quick; a page drawn ahead beyond the window is drawn again, coloured, when it comes within it: see renderPdfPage)
  // (a page drawn ahead is coloured only once its painting has been made — the paintings are made in the window's order, ensurePdfColorWindow, and a page drawn ahead must not jump that line; it is drawn again, coloured, when it is shown or its painting is there)
  const within=pdfColorPages().includes(page.pageNumber),ready=!background||colorState.pdfPainted.has(page.pageNumber);
  if(colorEnabled()&&within&&ready){try{const coloured=await colorizePdfCanvas(canvas,page.pageNumber,generation);if(coloured){coloured.leafColored=true;return coloured;}}catch(error){console.warn('Page '+page.pageNumber+' could not be coloured:',error);}if(generation!==readerGeneration||(!background&&renderId!==pdfRenderId))return null;}
  const plain=await createImageBitmap(canvas);plain.leafColored=!colorEnabled()||(within&&ready);return plain;
}
async function prefetchPdfPage(number,maxWidth,maxHeight,fitMode,context,generation){
  if(!pdfDoc||generation!==readerGeneration||(Math.abs(number-pdfPage)>4&&!pdfAheadPages.has(number)))return;const key=context+'|'+number;if(pdfPageBitmaps.has(key))return;if(pdfPrefetching.has(key))return pdfPrefetching.get(key);
  const promise=(async()=>{let page;try{page=await pdfDoc.getPage(number);const base=page.getViewport({scale:1}),widthScale=maxWidth/base.width,heightScale=maxHeight/base.height,fitScale=fitMode==='height'?heightScale:fitMode==='width'?widthScale:Math.min(widthScale,heightScale),viewport=page.getViewport({scale:fitScale*readerZoom/100}),ratio=Math.min(1.5,window.devicePixelRatio||1,Math.sqrt(14000000/Math.max(1,viewport.width*viewport.height))),bitmap=await paintPdfBitmap(page,viewport,ratio,generation,0,true);if(!bitmap)return;if(generation!==readerGeneration||context!==pdfPageCacheContext(maxWidth,maxHeight,fitMode)||(Math.abs(number-pdfPage)>4&&!pdfAheadPages.has(number)))bitmap.close();else cachePdfBitmap(key,number,context,bitmap,pdfAheadPages.has(number));}catch(error){if(generation===readerGeneration)console.warn('PDF page prefetch failed on page '+number+':',error);}finally{page?.cleanup();}})();pdfPrefetching.set(key,promise);try{await promise;}finally{if(pdfPrefetching.get(key)===promise)pdfPrefetching.delete(key);}
}
function schedulePdfPrefetch(center,total,maxWidth,maxHeight,fitMode,generation){
  const context=pdfPageCacheContext(maxWidth,maxHeight,fitMode),plan=++pdfPrefetchPlan,pages=[];pdfAheadPages=new Set();if(isPuzzleLayout())for(const step of [1,2,-1]){const page=puzzleAhead(center,step,total),solution=Number(puzzleState.map?.[page])||0;if(page<1||page>total)continue;if(!pages.includes(page))pages.push(page);if(solution&&solution!==center&&!pages.includes(solution)){pages.push(solution);if(Math.abs(solution-center)>4)pdfAheadPages.add(solution);}}prunePdfPageBitmaps(center,context);for(let distance=1;distance<=4;distance++){if(center+distance<=total&&!pages.includes(center+distance))pages.push(center+distance);if(center-distance>=1&&!pages.includes(center-distance))pages.push(center-distance);}void(async()=>{for(let i=0;i<pages.length;i+=2){if(plan!==pdfPrefetchPlan||generation!==readerGeneration)return;await Promise.all(pages.slice(i,i+2).map(number=>prefetchPdfPage(number,maxWidth,maxHeight,fitMode,context,generation)));}})();
}
async function renderPdfPage(number,maxWidth,maxHeight,slot,renderId,generation,fitMode='contain'){
  const page=await pdfDoc.getPage(number);if(renderId!==pdfRenderId||generation!==readerGeneration){page.cleanup();return;}
  const base=page.getViewport({scale:1}),widthScale=maxWidth/base.width,heightScale=maxHeight/base.height,fitScale=fitMode==='height'?heightScale:fitMode==='width'?widthScale:Math.min(widthScale,heightScale),viewport=page.getViewport({scale:fitScale*readerZoom/100}),ratio=Math.min(1.5,window.devicePixelRatio||1,Math.sqrt(14000000/Math.max(1,viewport.width*viewport.height))),cacheContext=pdfPageCacheContext(maxWidth,maxHeight,fitMode),key=cacheContext+'|'+number;
  let entry=pdfPageBitmaps.get(key);if(!entry&&pdfPrefetching.has(key)){await pdfPrefetching.get(key);entry=pdfPageBitmaps.get(key);}if(renderId!==pdfRenderId||generation!==readerGeneration){page.cleanup();return;}
  if(entry&&colorEnabled()&&entry.bitmap&&!entry.bitmap.leafColored){entry.bitmap.close();pdfPageBitmaps.delete(key);entry=null;}   // (drawn ahead before it was within reach of the colouring: drawn again)
  let bitmap=entry?.bitmap;if(!bitmap){bitmap=await paintPdfBitmap(page,viewport,ratio,generation,renderId);if(!bitmap){page.cleanup();return;}cachePdfBitmap(key,number,cacheContext,bitmap,isPuzzleLayout());entry=pdfPageBitmaps.get(key);bitmap=entry?.bitmap;}
  if(!bitmap){page.cleanup();return;}const wrap=document.createElement('div');wrap.className='pdf-page-wrap';wrap.dataset.pageNumber=String(number);wrap.leafViewport=viewport;wrap.style.width=viewport.width+'px';wrap.style.height=viewport.height+'px';const canvas=document.createElement('canvas');canvas.className='pdf-page';canvas.width=bitmap.width;canvas.height=bitmap.height;canvas.style.width=viewport.width+'px';canvas.style.height=viewport.height+'px';canvas.getContext('2d').drawImage(bitmap,0,0);wrap.appendChild(canvas);slot.replaceWith(wrap);
  if(renderId!==pdfRenderId||generation!==readerGeneration){page.cleanup();return;}
  await addPdfPageOverlays(wrap,page,number,viewport,generation,()=>renderId!==pdfRenderId||generation!==readerGeneration);page.cleanup();
}
// Lays a page's links (its own, and the entries found on a contents page) and its search hits over the page in `wrap`.
async function addPdfPageOverlays(wrap,page,number,viewport,generation,isStale){
  let annotations=[];try{annotations=await page.getAnnotations({intent:'display'});}catch(error){console.warn('PDF page annotations could not be loaded:',number,error);}if(isStale())return;
  const layer=document.createElement('div');layer.className='pdf-link-layer';wrap.appendChild(layer);pdfInk.attach(wrap,number,viewport);paintHighlights(wrap,viewport,highlightItems(),number,colorHex);
  const laid=[];   // (the boxes of the PDF's own links, so that an entry of Leaf's own is not laid over one of them)
  for(const annotation of annotations){if(annotation.subtype!=='Link'||!annotation.rect)continue;const rect=viewport.convertToViewportRectangle(annotation.rect),link=document.createElement('a');link.className='pdf-link';link.setAttribute('aria-label',annotation.title||'PDF Link');link.style.left=Math.min(rect[0],rect[2])+'px';link.style.top=Math.min(rect[1],rect[3])+'px';link.style.width=Math.abs(rect[2]-rect[0])+'px';link.style.height=Math.abs(rect[3]-rect[1])+'px';
    if(annotation.url){link.href=annotation.url;link.target='_blank';link.rel='noopener noreferrer';link.title='Open Link';}else if(annotation.dest){const destination=annotation.dest;link.href='#';link.title=annotation.title||'Go to Linked Page';link.onclick=event=>{event.preventDefault();navigatePdfDestination(destination,generation,{page:number,rect:annotation.rect});};}else continue;layer.appendChild(link);laid.push(boxOf(rect));}
  // Entries found on a contents page (including recognised text) are clickable even when the PDF has no link annotations; where the PDF has a link over the same text already, that link stands alone.
  for(const entry of pdfIndexLinks.get(number)||[]){const rect=viewport.convertToViewportRectangle([entry.left,entry.bottom,entry.right,entry.top]);if(coveredBy(boxOf(rect),laid))continue;const link=document.createElement('a');link.className='pdf-link pdf-link-index';link.href='#';link.title='Go to Page '+readerPageLabel(entry.page)+(entry.label?' · '+entry.label:'');link.setAttribute('aria-label',link.title);link.style.left=Math.min(rect[0],rect[2])+'px';link.style.top=Math.min(rect[1],rect[3])+'px';link.style.width=Math.abs(rect[2]-rect[0])+'px';link.style.height=Math.abs(rect[3]-rect[1])+'px';const target=entry.page;link.onclick=event=>{event.preventDefault();showPdfPage(target,generation);};layer.appendChild(link);}
  if(searchMatches.some(match=>match.page===number))await drawPdfSearchHits(layer,number,viewport,generation);
}
async function showPdfPage(requested,generation=readerGeneration){
  if(!pdfDoc||generation!==readerGeneration)return;
  // In a continuous document a page is a place in the scroll: go to its top.
  if(pdfContinuous){await pdfContinuous.goTo(requested,{fraction:0});return;}
  requested=puzzleLand(requested,pdfPage);   // (Android port: the Puzzle Book layout shows no answers page)
  const total=pdfDoc.numPages,target=pageGroup(total,requested)[0],pages=pageGroup(total,target),key=target+'|'+readerLayout;
  if($('viewer').dataset.page===key+'|'+readerZoom)return;const renderId=++pdfRenderId;pdfPage=target;pdfRenderTasks.forEach(task=>task.cancel());pdfRenderTasks=[];
  const viewer=$('viewer');viewer.dataset.page=key+'|'+readerZoom;setPageIndicator(pageIndicator(pages,total));{const ends=puzzleEnds(total);$('reader-prev').disabled=pages[0]<=ends.first;$('reader-next').disabled=pages[pages.length-1]>=ends.last;}updateReaderScrubber(pages[0],total);
  if(isAnimation()){await renderPdfPanelPage(target,generation);return;}
  // The spread is assembled off-screen and shown only once every page in it is painted. Adding pages one
  // at a time made a two-page spread look like a single centred page until its second page arrived; the
  // previous spread stays visible while the next one is prepared.
  const fitMode=isSingleLayout()&&singleFit()!=='single-fit'?(singleFit()==='single-width'?'width':'height'):'contain',spread=document.createElement('div');spread.className='pdf-spread '+(singleFit()==='single-width'?'fit-width':singleFit()==='single-height'||readerLayout==='single'?'fit-height':'fit-contain')+(isManga()?' manga':'');
  const puzzle=isPuzzleLayout()?puzzleSpreadPlan(target):null,drawn=puzzle?.solution?[target,puzzle.solution]:pages;   // (Puzzle Book: the page, and the page with its solution beside it)
  const maxWidth=Math.max(1,viewer.clientWidth-8),maxHeight=Math.max(1,viewer.clientHeight-8),slotWidth=drawn.length===2||puzzle?(maxWidth-2)/2:maxWidth;
  const slots=drawn.map(()=>{const slot=document.createElement('div');slot.className='pdf-page-slot';spread.appendChild(slot);return slot;});
  if(puzzle&&!puzzle.solution){const slot=document.createElement('div');slot.className='pdf-page-slot';spread.appendChild(slot);slots.push(slot);}
  viewer.classList.add('is-turning');
  try{await Promise.all(drawn.map((number,index)=>renderPdfPage(number,slotWidth,maxHeight,slots[index],renderId,generation,fitMode)));}
  catch(error){if(renderId!==pdfRenderId||generation!==readerGeneration)return;viewer.classList.remove('is-turning');const message=document.createElement('div');message.className='reader-error';message.textContent='This PDF page could not be rendered. Try Fit to Height or a lower zoom level. ('+(error?.message||'render error')+')';viewer.replaceChildren(message);console.error('PDF page render failed:',error);return;}
  if(renderId!==pdfRenderId||generation!==readerGeneration)return;viewer.classList.remove('is-turning');pdfRenderTasks=[];if(puzzle)dressPuzzleSpread(spread,puzzle,slotWidth,maxHeight);if(selectionMenu?.engine==='pdf')hideSelectionMenu();viewer.replaceChildren(spread);settleAfterRender(true);viewer.dataset.renderedZoom=String(readerZoom);schedulePdfPrefetch(target,total,slotWidth,maxHeight,fitMode,generation);void ensurePdfColorWindow();save(pages[pages.length-1]/total,{page:pdfPage,atEnd:pages[pages.length-1]===total});requestAnimationFrame(updateViewerPanMode);
}
function resizePdfPage(){if(!pdfDoc)return;cancelAnimationFrame(resizeFrame);resizeFrame=requestAnimationFrame(()=>{if(pdfContinuous){pdfContinuous.relayout();return;}$('viewer').dataset.page='';showPdfPage(pdfPage,readerGeneration);});}
let comicResizeFrame=0;
function resizeComicPanel(){cancelAnimationFrame(comicResizeFrame);comicResizeFrame=requestAnimationFrame(()=>{if(currentBook&&isVisualFormat(currentBook.format)&&isAnimation())renderComicSpread();});}
function isComicImageName(name){return isArchiveImage(name);}
async function readArchiveBook(book){
  const generation=readerGeneration;$('reader-subtitle').textContent=book.format+' archive · Preparing pages…';setLoadStage('reading the '+book.format+' archive');const archive=await openArchive(currentBookBlob&&!(book.bytes>=PAGE_ENGINE_LIMIT)?currentBookBlob:'/api/book/'+book.id+'/file',book.filename,{bytes:book.bytes});if(generation!==readerGeneration)return;setLoadStage('extracting pages from the '+book.format+' archive');const records=await extractArchiveImages(archive,(current,total)=>{if(generation!==readerGeneration)return;setLoadStage('extracting pages from the '+book.format+' archive ('+current+' of '+total+')');$('reader-subtitle').textContent=book.format+' archive · Preparing page '+current+' of '+total+'…';});if(generation!==readerGeneration)return;setLoadStage('showing the first page');
  if(!records.length)throw new Error('This archive contains no readable image pages.');await showComicPages(book,records);void scanComicContents(generation).catch(error=>console.warn('The contents page of this comic could not be looked for:',error));
}
async function readImage(book){const generation=readerGeneration;setLoadStage('reading the image file');const response=await fetch(currentBookFileUrl);if(generation!==readerGeneration)return;if(!response.ok)throw new Error('This image file could not be read from the library.');const blob=await response.blob();if(generation!==readerGeneration)return;let shown=blob;turnedPicture=null;if(readerRotation){shown=await turnPicture(blob,readerRotation);if(generation!==readerGeneration)return;turnedPicture=shown;}await showComicPages(book,[{name:book.filename||'page.'+book.format.toLowerCase(),data:shown}]);}
async function comicRecordBlob(record){
  if(record.data instanceof Blob)return record.data;
  if(record.data)return new Blob([record.data]);
  const response=await fetch(record.url);if(!response.ok)throw new Error('This page could not be read from the library.');return response.blob();
}
const comicPageType=name=>/\.png$/i.test(name)?'image/png':/\.webp$/i.test(name)?'image/webp':/\.gif$/i.test(name)?'image/gif':/\.bmp$/i.test(name)?'image/bmp':/\.avif$/i.test(name)?'image/avif':'image/jpeg';
const comicRecordUrls=records=>records.map(record=>!record.data&&record.url?record.url:URL.createObjectURL(new Blob([record.data],{type:comicPageType(record.name)})));
async function showComicPages(book,records){
  records.sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true,sensitivity:'base'}));if(!records.length)throw new Error('No image pages were found in this '+book.format+' file.');comicPages=records;comicUrls=comicRecordUrls(records);
  {const primeGeneration=readerGeneration;await primePuzzleState(puzzleCacheRead(book),primeGeneration);if(primeGeneration!==readerGeneration)return;}
  comicIndex=Math.max(0,Math.min(records.length-1,(book.progress?.page||1)-1));comicPanelIndex=Math.max(0,Number(book.progress?.scene)||0);readerPageCount=records.length;updateReaderScrubber(comicIndex+1,readerPageCount);$('reader-subtitle').textContent=book.format+' · '+records.length+' pages';$('reader-prev').onclick=()=>advanceComic(-1);$('reader-next').onclick=()=>advanceComic(1);window.addEventListener('resize',resizeComicPanel);renderComicSpread();void detectMonochromeBook(readerGeneration);void detectPuzzleBook(readerGeneration);
}
function advanceComic(direction){
  if(direction>0&&hopAtEnd())return;
  if(isAnimation()){const current=comicPanelCache.get(comicIndex);if(current?.panels?.length>1){if(direction>0&&comicPanelIndex<current.panels.length-1){comicPanelIndex++;renderComicPanel();return;}if(direction<0&&comicPanelIndex>0){comicPanelIndex--;renderComicPanel();return;}}
    const target=comicIndex+direction;if(target<0||target>=comicPages.length)return;comicIndex=target;comicPanelIndex=direction<0?Number.MAX_SAFE_INTEGER:0;renderComicPanel();return;}
  const pages=pageGroup(comicPages.length,comicIndex+1),target=direction<0?pages[0]-1:pages[pages.length-1]+1;comicIndex=Math.max(0,Math.min(comicPages.length-1,target-1));renderComicSpread();
}
let comicSpreadToken=0;
// ---- Decoding the pages of a comic archive ----
// The page on screen and a few around it are decoded ahead of use (image.decode()) so the next spread appears at once. Chromium refuses ("The source image cannot be decoded") when several big
// pictures are decoded at the same moment (a double page of 6546 x 4500 is 118 MB decoded), which flipping fast makes happen, and a picture refused that way is perfectly good. So: two decodes at a
// time, the nearest pages first, a page that is no longer near is dropped from the queue before it starts, a refusal is asked again a little later (with a new image each time) and is never
// remembered; only a page refused four times in a row, one by one, is called undecodable (and asking for it again later tries afresh).
const COMIC_DECODES_AT_ONCE=2,COMIC_DECODE_TRIES=4,COMIC_RETRY_MS=150,COMIC_NEAR_BEHIND=2,COMIC_NEAR_AHEAD=3;
const comicDecoded=new Map(),comicDecodeQueue=[];let comicDecodesRunning=0,comicWantCenter=0;
const comicPageIsNear=index=>index>=comicWantCenter-COMIC_NEAR_BEHIND&&index<=comicWantCenter+COMIC_NEAR_AHEAD;
function decodeComicPage(index){const image=new Image();image.src=comicUrls[index];return image.decode().then(()=>image);}
function pumpComicDecodes(){
  while(comicDecodesRunning<COMIC_DECODES_AT_ONCE&&comicDecodeQueue.length){
    comicDecodeQueue.sort((a,b)=>Math.abs(a.index-comicWantCenter)-Math.abs(b.index-comicWantCenter)||b.index-a.index);
    const entry=comicDecodeQueue.shift();
    if(!comicPageIsNear(entry.index)){entry.settle({skipped:true});continue;}
    comicDecodesRunning++;
    decodeComicPage(entry.index).then(image=>entry.settle({image}),()=>entry.settle({refused:true})).then(()=>{comicDecodesRunning--;pumpComicDecodes();});
  }
}
async function loadComicPage(entry){
  for(let attempt=0;attempt<COMIC_DECODE_TRIES;attempt++){
    const result=await new Promise(settle=>{entry.settle=settle;comicDecodeQueue.push(entry);pumpComicDecodes();});
    if(result.image){entry.image=result.image;return;}
    if(result.skipped){entry.skipped=true;return;}
    if(comicDecoded.get(entry.index)!==entry){entry.skipped=true;return;}
    await new Promise(resolve=>setTimeout(resolve,COMIC_RETRY_MS*(attempt+1)));
  }
  entry.failed=true;
}
function decodedComicImage(index){
  if(index<0||index>=comicUrls.length)return null;
  let entry=comicDecoded.get(index);
  if(entry&&(entry.failed||entry.skipped)){comicDecoded.delete(index);entry=null;}
  if(!entry){entry={index,image:null,failed:false,skipped:false,ready:null,settle:null};comicDecoded.set(index,entry);entry.ready=loadComicPage(entry);}
  return entry;
}
function prefetchComicPages(center){comicWantCenter=center;for(const key of [...comicDecoded.keys()])if(!comicPageIsNear(key))comicDecoded.delete(key);for(const distance of [1,2,3,-1])decodedComicImage(center+distance);}
function dropComicDecodes(){for(const entry of comicDecodeQueue.splice(0))entry.settle?.({skipped:true});comicDecoded.clear();}
async function renderComicSpread(){if(!comicPages.length)return;if(isAnimation()){renderComicPanel();return;}comicIndex=puzzleLand(comicIndex+1,puzzleComicShown.generation===readerGeneration?puzzleComicShown.page:0)-1;const token=++comicSpreadToken,pages=pageGroup(comicPages.length,comicIndex+1);comicIndex=pages[0]-1;comicWantCenter=comicIndex;puzzleComicShown={generation:readerGeneration,page:pages[0]};const viewer=$('viewer'),spread=document.createElement('div'),single=isSingleLayout(),fit=single&&singleFit()!=='single-fit'?(singleFit()==='single-width'?'fit-width':'fit-height'):'fit-contain';spread.className='comic-spread '+fit+(pages.length===1?' single':'')+(isManga()?' manga':'');spread.style.setProperty('--reader-zoom',String(readerZoom/100));
  setPageIndicator(pageIndicator(pages,comicPages.length));{const ends=puzzleEnds(comicPages.length);$('reader-prev').disabled=pages[0]<=ends.first;$('reader-next').disabled=pages[pages.length-1]>=ends.last;}updateReaderScrubber(pages[0],comicPages.length);
  const puzzle=isPuzzleLayout()?puzzleSpreadPlan(pages[0]):null,drawn=puzzle?.solution?[pages[0],puzzle.solution]:pages;if(puzzle)spread.classList.remove('single');   // (Puzzle Book: the page, and the page with its solution beside it)
  const entries=drawn.map(page=>decodedComicImage(page-1));viewer.classList.add('is-turning');await Promise.all(entries.map(entry=>entry?.ready));if(token!==comicSpreadToken)return;viewer.classList.remove('is-turning');
  for(const [index,page] of drawn.entries()){if(entries[index]?.failed){const missing=document.createElement('div');missing.className='comic-page comic-page-missing';missing.textContent='Page '+page+' could not be loaded ('+(comicPages[page-1]?.name||'image')+').';spread.appendChild(missing);continue;}const image=document.createElement('img');image.className='comic-page';image.src=comicPageUrl(page-1);image.alt='Page '+page;spread.appendChild(image);if(entries[index]?.image?.complete)image.decoding='sync';}
  if(puzzle){if(!puzzle.solution){const empty=document.createElement('div');empty.className='comic-page-empty';spread.appendChild(empty);}dressPuzzleSpread(spread,puzzle,0,0);}
  viewer.replaceChildren(spread);settleAfterRender(true);viewer.dataset.renderedZoom=String(readerZoom);save(pages[pages.length-1]/comicPages.length,{page:pages[0],atEnd:pages[pages.length-1]===comicPages.length});requestAnimationFrame(updateViewerPanMode);prefetchComicPages(comicIndex);void ensureColorWindow();}
// The page's panels, found in the worker from the page's file (decoded and scaled down there, off the main thread, with the smooth (box) filter: the
// default filter samples the page coarsely and leaves specks and broken lines in the scaled copy, which the detector then reads as pieces of their own);
// when the worker cannot be had, the page is decoded and scaled here and analysed inline. The answer is in the page's pixels, with `lettering`, where
// the page's lettering can be (in the analysed image's pixels, `analysisWidth` wide), for the balloon reading to crop to.
async function panelPixels(blob){const bitmap=await createImageBitmap(blob),width=bitmap.width,height=bitmap.height,scale=Math.min(1,ANALYSIS_WIDTH/width),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();return {imageData:ctx.getImageData(0,0,canvas.width,canvas.height),width,height,scale};}
async function detectPanelRecord(record){
  if(!record)return null;const type=/\.png$/i.test(record.name)?'image/png':/\.webp$/i.test(record.name)?'image/webp':record.data?.type||'image/jpeg',blob=record.data?(record.data instanceof Blob?record.data:new Blob([record.data],{type})):await comicRecordBlob(record);
  let reply=null;const job=panelJob({blob,analysisWidth:ANALYSIS_WIDTH,options:{rightToLeft:false}});
  if(job){try{reply=await job;}catch(error){console.warn('Panel detection in the worker failed, trying here:',error);}}
  if(!reply){const page=await panelPixels(blob);let result=null;try{result=await analyzePanels(page.imageData,{rightToLeft:false});}catch(error){console.warn('Panel detection failed:',error);}reply={result,width:page.width,height:page.height,scale:page.scale};}
  const {result,width,height,scale}=reply,lettering=Array.isArray(result?.lettering)?result.lettering:[],analysisWidth=Math.max(1,Math.round(width*scale));
  // Uncertain pages are shown whole, which is the "1 Page - Fit to Height" view.
  if(!result?.confident||!result.panels?.length)return {width,height,panels:[{x:0,y:0,w:width,h:height}],confident:false,lettering,analysisWidth};
  return {width,height,confident:true,panels:result.panels.map(rect=>({x:rect.x/scale,y:rect.y/scale,w:rect.w/scale,h:rect.h/scale})),lettering,analysisWidth};
}
// What is known of a comic page is kept between sessions (panel-cache.js): the key of a page's record, and the keeping of it.
function comicPageKey(kind,index){const record=comicPages[index];return currentBook?.id&&record?panelCacheKey(kind,currentBook,record.name||index):null;}
function rememberComicAnalysis(index,analysis,generation){if(generation!==readerGeneration)return;const key=comicPageKey('panels',index),packed=key&&packAnalysis(analysis);if(packed)keepFinding(key,packed);}
function rememberComicBalloons(index,record,generation){if(generation!==readerGeneration)return;const key=comicPageKey('balloons',index),packed=key&&packBalloons(record);if(packed)keepFinding(key,packed);}
// A comic page's panels, fitted to its balloons (unless `fit` is false: the panels alone are quick, the balloons take a reading of the page — pages read
// ahead for later get the balloons only when they are next). `urgent` puts the page's reading ahead of the pages read ahead.
const comicPanelPending=new Map();
async function detectComicPanels(pageIndex,fit=true,urgent=false){let result=comicPanelCache.get(pageIndex);const generation=readerGeneration;
  if(!result){let pending=comicPanelPending.get(pageIndex);
    if(!pending){pending=(async()=>{const key=comicPageKey('panels',pageIndex);let found=key?unpackAnalysis(await getReaderCache(key)):null;if(!found&&currentBook?.remote){const got=await hostFinding('panels',comicPages[pageIndex]?.name||pageIndex,{wait:PAGE_WAIT_MS});found=unpackAnalysis(got);if(found&&key)setReaderCache(key,got);}if(!found){found=await detectPanelRecord(comicPages[pageIndex]);if(!found)return found;found.fitted=!(found.confident&&found.panels.length>1);rememberComicAnalysis(pageIndex,found,generation);}return found;})();comicPanelPending.set(pageIndex,pending);const done=()=>{if(comicPanelPending.get(pageIndex)===pending)comicPanelPending.delete(pageIndex);};pending.then(done,done);}
    result=await pending;if(!result||generation!==readerGeneration)return result;if(comicPanelCache.has(pageIndex))result=comicPanelCache.get(pageIndex);else comicPanelCache.set(pageIndex,result);}
  if(fit&&!result.fitted){try{result=fitPanelsToBalloons(result,await comicPageBalloons(pageIndex,urgent));}catch(error){console.warn('The balloons of page '+(pageIndex+1)+' could not be found:',error);}if(generation!==readerGeneration)return result;result.fitted=true;comicPanelCache.set(pageIndex,result);rememberComicAnalysis(pageIndex,result,generation);}
  return result;}
async function loadPdfPanelPage(number){if(pdfPanelCache.has(number)&&pdfPanelUrls.has(number))return pdfPanelCache.get(number);const page=await pdfDoc.getPage(number),base=page.getViewport({scale:1}),scale=Math.min(1.25,700/base.width,1000/base.height),viewport=page.getViewport({scale}),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.ceil(viewport.width));canvas.height=Math.max(1,Math.ceil(viewport.height));const context=canvas.getContext('2d');try{await page.render({canvasContext:context,viewport}).promise;}finally{page.cleanup();}const blob=await new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error('Could not prepare PDF panel scan.')),'image/jpeg',.9)),record={name:'page.jpg',data:blob},generation=readerGeneration,key=currentBook?.id?panelCacheKey('panels',currentBook,'pdf'+number):null;let analysis=key?unpackAnalysis(await getReaderCache(key)):null;if(!analysis&&currentBook?.remote){const got=await hostFinding('panels','pdf'+number,{wait:PAGE_WAIT_MS});analysis=unpackAnalysis(got);if(analysis&&key)setReaderCache(key,got);}
  if(!analysis){analysis=await detectPanelRecord(record);if(analysis?.confident&&analysis.panels.length>1){try{analysis=fitPanelsToBalloons(analysis,await pdfPageBalloons(number,analysis));}catch(error){console.warn('The balloons of page '+number+' could not be found:',error);}}if(analysis){analysis.fitted=true;if(key&&generation===readerGeneration){const packed=packAnalysis(analysis);if(packed)keepFinding(key,packed);}}}
  if(generation!==readerGeneration)return analysis;let shown=blob;if(colorEnabled()){try{const coloured=await colorizePdfCanvas(canvas,number,generation,{blob:true});if(coloured)shown=coloured;}catch(error){console.warn('Page '+number+' could not be coloured:',error);}if(generation!==readerGeneration)return analysis;}pdfPanelCache.set(number,analysis);pdfPanelUrls.set(number,URL.createObjectURL(shown));return analysis;}
async function renderPdfPanelPage(number,generation=readerGeneration){if(!pdfDoc||generation!==readerGeneration)return;const token=++pdfPanelRenderId,first=Math.max(1,number-4),last=Math.min(pdfDoc.numPages,number+4),viewer=$('viewer');setPageIndicator('Analyzing panels…');void ensurePdfColorWindow();try{await loadPdfPanelPage(number);}catch(error){console.warn('PDF panel scan failed on page '+number+':',error);}
  if(generation!==readerGeneration||token!==pdfPanelRenderId)return;void(async()=>{for(let distance=1;distance<=4;distance++)for(const p of [number+distance,number-distance]){if(generation!==readerGeneration||token!==pdfPanelRenderId||p<first||p>last)continue;try{await loadPdfPanelPage(p);}catch(error){console.warn('PDF panel scan failed on page '+p+':',error);}}})();
  if(generation!==readerGeneration||token!==pdfPanelRenderId)return;for(const key of pdfPanelCache.keys())if(key<first||key>last){pdfPanelCache.delete(key);const url=pdfPanelUrls.get(key);if(url)URL.revokeObjectURL(url);pdfPanelUrls.delete(key);}const analysis=pdfPanelCache.get(number);if(!analysis){setPageIndicator(readerPageLabel(number)+' / '+readerPageLabel(pdfDoc.numPages));$('reader-prev').disabled=number<=1;$('reader-next').disabled=number>=pdfDoc.numPages;updateReaderScrubber(number,pdfDoc.numPages);save(number/pdfDoc.numPages,{page:number,scene:0,atEnd:number===pdfDoc.numPages});return;}const panels=panelsInOrder(analysis);pdfPanelIndex=Math.max(0,Math.min(pdfPanelIndex,panels.length-1));const panel=panels[pdfPanelIndex]||panels[0],multiple=panels.length>1,frame=document.createElement('div');frame.className='comic-panel-frame';const image=document.createElement('img');image.className='comic-panel-image';image.src=pdfPanelUrls.get(number);image.alt='Page '+number+(multiple?', scene '+(pdfPanelIndex+1):'');const scale=(multiple?Math.min(viewer.clientWidth/panel.w,viewer.clientHeight/panel.h):viewer.clientHeight/analysis.height)*readerZoom/100;image.style.width=(analysis.width*scale)+'px';image.style.height=(analysis.height*scale)+'px';image.style.left=((viewer.clientWidth-panel.w*scale)/2-panel.x*scale)+'px';image.style.top=((viewer.clientHeight-panel.h*scale)/2-panel.y*scale)+'px';maskToPanel(image,panel,analysis,scale,multiple);frame.appendChild(image);viewer.replaceChildren(frame);setPageIndicator(readerPageLabel(number)+(multiple?' · '+(pdfPanelIndex+1)+'/'+analysis.panels.length:'')+' / '+readerPageLabel(pdfDoc.numPages));$('reader-prev').disabled=number===1&&pdfPanelIndex===0;$('reader-next').disabled=number===pdfDoc.numPages&&pdfPanelIndex>=analysis.panels.length-1;updateReaderScrubber(number,pdfDoc.numPages);viewer.dataset.renderedZoom=String(readerZoom);save(number/pdfDoc.numPages,{page:number,scene:pdfPanelIndex,atEnd:number===pdfDoc.numPages&&pdfPanelIndex>=analysis.panels.length-1});requestAnimationFrame(()=>viewer.classList.toggle('pan-mode',readerZoom>100));}
const comicBalloonReady=new Map();   // (index → the balloons record, once read: for the colouring, which keeps the balloons black and white)
let panelWindowToken=0,panelWindowRuns=0;   // (panelWindowRuns: how many windows are being filled — the look ahead over the book waits while any is)
// (The page on screen has its balloons read again — for the voice — after the pages around it are prepared, not before (1.8.81): a page's second reading
// is a job per balloon, and ahead of the next pages it held them up; the voice, asked for, reads its panel's balloons again at once in any case.)
async function ensurePanelWindow(center){const token=++panelWindowToken,first=Math.max(0,center-4),last=Math.min(comicPages.length-1,center+4),around=[];for(let distance=1;distance<=4;distance++)for(const index of [center+distance,center-distance])if(index>=first&&index<=last)around.push({index,fit:index>center?distance<=3:distance<=1});panelWindowRuns++;
  try{for(const key of [...comicPanelCache.keys()])if(key<first||key>last){comicPanelCache.delete(key);comicBalloonCache.delete(key);}
    for(const {index} of around){if(token!==panelWindowToken)return;try{await detectComicPanels(index,false);}catch{}}   // (every page's panels first: quick, and the page is then known when it comes on screen)
    for(const {index,fit} of around){if(token!==panelWindowToken)return;if(fit){try{await detectComicPanels(index,true);}catch{}}}
    if(comicPanelCache.get(center)?.confident){try{await refineComicPage(center);}catch{}}}
  finally{panelWindowRuns--;}}
// The rest of the book, looked at while the reader reads (1.8.81): every page's panels, and the balloons of the pages with several panels, are found and
// kept (panel-cache.js) page by page from the one after the window on, in the pauses between what the pages on screen need — so that a page further on,
// when the reader gets there, is known already, and so is every page the next time the book is opened. One pass per book, as long as the book is open.
let comicPrepareGeneration=-1;
const idlePause=(ms=60)=>new Promise(resolve=>setTimeout(resolve,ms));
async function prepareComicBook(generation,center){if(comicPrepareGeneration===generation||!comicPages.length)return;comicPrepareGeneration=generation;const total=comicPages.length,order=[];for(let index=center+1;index<total;index++)order.push(index);for(let index=Math.min(total-1,center-1);index>=0;index--)order.push(index);
  for(const index of order){while(generation===readerGeneration&&(panelWorkBusy()||comicPanelPending.size>0||panelWindowRuns>0))await idlePause(150);if(generation!==readerGeneration)return;await idlePause();if(generation!==readerGeneration)return;try{await detectComicPanels(index,true,false);}catch(error){console.warn('Page '+(index+1)+' could not be looked at ahead of time:',error);}}}
async function renderComicPanel(){if(!comicPages.length)return;const pageIndex=comicIndex,token=++comicPanelRenderId,viewer=$('viewer'),frame=document.createElement('div');frame.className='comic-panel-frame';viewer.replaceChildren(frame);setPageIndicator('Analyzing panels…');try{await detectComicPanels(pageIndex,true,true);}catch(error){console.warn('Panel detection failed:',error);try{const record=comicPages[pageIndex],bitmap=await createImageBitmap(record.data?new Blob([record.data]):await comicRecordBlob(record));comicPanelCache.set(pageIndex,{width:bitmap.width,height:bitmap.height,panels:[{x:0,y:0,w:bitmap.width,h:bitmap.height}]});bitmap.close();}catch{}}if(token!==comicPanelRenderId||pageIndex!==comicIndex)return;void ensurePanelWindow(pageIndex);void prepareComicBook(readerGeneration,pageIndex);void ensureColorWindow();const analysis=comicPanelCache.get(pageIndex)||{width:Math.max(1,viewer.clientWidth),height:Math.max(1,viewer.clientHeight),panels:[{x:0,y:0,w:Math.max(1,viewer.clientWidth),h:Math.max(1,viewer.clientHeight)}]};const panels=panelsInOrder(analysis);comicPanelIndex=Math.min(comicPanelIndex,panels.length-1);const panel=panels[comicPanelIndex]||panels[0],multiple=panels.length>1,image=document.createElement('img');image.className='comic-panel-image';image.src=comicPageUrl(pageIndex);image.alt='Page '+(pageIndex+1)+(multiple?', scene '+(comicPanelIndex+1):'');const scale=(multiple?Math.min(viewer.clientWidth/panel.w,viewer.clientHeight/panel.h):viewer.clientHeight/analysis.height)*readerZoom/100;image.style.width=(analysis.width*scale)+'px';image.style.height=(analysis.height*scale)+'px';image.style.left=((viewer.clientWidth-panel.w*scale)/2-panel.x*scale)+'px';image.style.top=((viewer.clientHeight-panel.h*scale)/2-panel.y*scale)+'px';maskToPanel(image,panel,analysis,scale,multiple);frame.appendChild(image);setPageIndicator((pageIndex+1)+(multiple?' · '+(comicPanelIndex+1)+'/'+analysis.panels.length:'')+' / '+comicPages.length);$('reader-prev').disabled=pageIndex===0&&comicPanelIndex===0;$('reader-next').disabled=pageIndex===comicPages.length-1&&comicPanelIndex>=analysis.panels.length-1;updateReaderScrubber(pageIndex+1,comicPages.length);viewer.dataset.renderedZoom=String(readerZoom);save((pageIndex+1)/comicPages.length,{page:pageIndex+1,scene:comicPanelIndex,atEnd:pageIndex===comicPages.length-1&&comicPanelIndex>=analysis.panels.length-1});requestAnimationFrame(()=>{viewer.classList.toggle('pan-mode',readerZoom>100);});}
function persistLayout(){if(!currentBook)return;currentBook.layout=readerLayout;fetch('/api/book/'+currentBook.id+'/layout',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({layout:readerLayout})}).then(response=>response.ok?response.json():Promise.reject()).then(book=>window.dispatchEvent(new CustomEvent('leaf-layout',{detail:book}))).catch(()=>{});}
function applyLayout(){readerLayout=$('reader-layout').value;if(!validLayouts.has(readerLayout))readerLayout='single-fit';if(isAnimation()&&!(['PDF'].includes(currentBook?.format)||isVisualFormat(currentBook?.format))){readerLayout='single-height';$('reader-layout').value=readerLayout;toast('Animation Mode could not identify comic panels in this file. Using Fit to Height.');}layoutChangedThisSession=true;syncPageDirection();syncPenButton();if(isAnimation()){comicPanelIndex=0;pdfPanelIndex=0;}if(currentBook)currentBook.layout=readerLayout;if(currentBook?.format==='EPUB'||currentBook?.format==='KEPUB')applyEpubLayout();else if(currentBook?.format==='PDF'){ $('viewer').dataset.page='';showPdfPage(pdfPage); }else if(isVisualFormat(currentBook?.format))renderComicSpread();persistLayout();}
// The reading interface (the bar at the top and the one at the foot) is shown and hidden by hand, never by the pointer and never by a timer. The Tab key shows it, and hides it again; a right click anywhere
// in the reader shows it; so does trying to zoom out beyond 100% (the page never goes smaller than that). Once shown it stays until it is dismissed: by the Tab key again, or by a click anywhere in the middle
// of the page (not in the 20% at each side, which turn the page). The Down arrow is not a key of the interface: it scrolls. A double click on the page has nothing to do with the interface: it goes fullscreen.
function controlsAreShown(){return !$('reader').classList.contains('reader-controls-hidden');}
function showControls(){$('reader').classList.remove('reader-controls-hidden');}
function hideControls(){const active=document.activeElement;if(active?.closest?.('.reader-bar,.reader-footer,.ink-bar'))active.blur();$('reader').classList.add('reader-controls-hidden');}
function toggleControls(){if(controlsAreShown())hideControls();else showControls();}
// What the Tab key does: it shows the reading interface and hides it again ('toggle') and moves no keyboard focus, so it never walks through the buttons of the bars (a slider, a select or a button of the bars that has the focus does not stop it:
// hiding the bars lets go of it). Where text is being typed in the bars - the search box - it is swallowed without toggling ('taken': hiding the bars would take the box away in the middle of a search); in a text box that is not part
// of the bars (a note, say), and with Ctrl, Meta or Alt, it is left alone (null).
function tabAction(event){if(event.key!=='Tab'||event.ctrlKey||event.metaKey||event.altKey)return null;const field=event.target?.closest?.('input,select,textarea,[contenteditable="true"]');if(!field)return 'toggle';if(!field.closest('.reader-bar,.reader-footer,.ink-bar'))return null;return field.matches?.('textarea,[contenteditable="true"],input:not([type=range]):not([type=checkbox]):not([type=radio]):not([type=button])')?'taken':'toggle';}
function isComicPanelPannable(){return isAnimation()&&readerZoom>100&&!!$('viewer').querySelector('.comic-panel-image');}
function isInteractive(target){return !!target?.closest?.('a,button,input,select,textarea,[contenteditable="true"]');}
function navigatePage(direction){if(!currentBook||audioPlayer)return;if(direction>0&&(currentBook.format==='EPUB'||currentBook.format==='KEPUB'||foliateReader)&&hopAtEnd())return;if(currentBook.format==='EPUB'||currentBook.format==='KEPUB'){if(direction<0)rendition?.prev();else rendition?.next();}else if(foliateReader){if(direction<0)foliateReader.prev();else foliateReader.next();}else if(currentBook.format==='PDF')advancePdf(direction);else if(isVisualFormat(currentBook.format))advanceComic(direction);}
// With the pen on, the mouse and a stylus draw (the page leaves them to the pen); a finger does not draw: it works as it always does (pinch, swipe, tap, pan).
let lastPointerType='mouse';
function penHasInput(event){return pdfInk.isActive()&&event.pointerType!=='touch';}
// A pinch: the two fingers' middle is the point the zoom is about, and their distance, against the distance they started at, is the zoom. The fingers report many times a frame: the picture is moved once a frame.
let pinchFrame=0;
function pointerMiddle(){const points=[...gesturePointers.values()];return points.length<2?null:{x:(points[0].x+points[1].x)/2,y:(points[0].y+points[1].y)/2};}
function applyPinch(){pinchFrame=0;if(!pinchStart||gesturePointers.size<2)return;const distance=pointerDistance();if(!(distance>0&&pinchStart.distance>0))return;pinchStart.focus=pointerMiddle();setZoom(pinchStart.zoom*distance/pinchStart.distance,false,Math.max(pinchStart.zoom,pinchStart.peak||0),false,pinchStart.focus);pinchStart.peak=Math.max(pinchStart.peak||0,readerZoom);   /* (2.0.8: a pinch that went in before it came back out stops at 100% like any zoom out from a larger page; the reading interface comes only for a pinch that began at 100% and never left it) */}
function pointerDistance(){const points=[...gesturePointers.values()];if(points.length<2)return 0;return Math.hypot(points[0].x-points[1].x,points[0].y-points[1].y);}
// ---- Selecting with a finger (1.9.62; touch-select.js has the timing). A finger held on the page for more than half a second selects the word under it, dragging takes the selection along, lifting the finger ends it and the
// Copy / Annotate menu opens as after a mouse selection; a tap anywhere else in the book (not on a button, and an annotation opens as always) lets the selection go. It is off while the pen is on, so the two never meet.
let touchSelectCancelAt=0,touchSelectQuietUntil=0,touchLastAt=0,touchSelectSurface=null,touchSelectApplying=false;const touchDown=new Set();
/* The browser's own touch selection (a finger held on text selects the word and opens its copy bubble after about half a second) is not wanted where this selection works: it would select the word first and open its Copy menu instead of ours. While a finger is down its selectstart is cancelled; the selections this code makes itself go through applyTouchSelection. */
function applyTouchSelection(selection,fromNode,fromOffset,toNode,toOffset){touchSelectApplying=true;try{selection.setBaseAndExtent(fromNode,fromOffset,toNode,toOffset);return true;}catch{return false;}finally{touchSelectApplying=false;}}
function nativeTouchSelectionBlocked(){return touchDown.size>0&&Date.now()-touchLastAt<3000&&!touchSelectApplying&&touchSelectAllowed();}
const touchSelectBusy=()=>touchSelect.selecting()||Date.now()<touchSelectQuietUntil;
function touchSelectAllowed(){return annotationsAllowed()&&!pdfInk.isActive()&&!annotationSheetOpen();}
function touchSelectionOf(context){try{return context.kind==='pdf'?window.getSelection():context.doc.getSelection();}catch{return null;}}
function touchPlaceAt(context,x,y){
  if(context.kind==='pdf'){const layer=context.wrap.querySelector(':scope > .pdf-text-layer'),place=layer?charAtPoint(layer,x,y):null;return place?{node:place.node,offset:place.offset,text:place.node.data}:null;}
  let range=null;try{range=context.doc.caretRangeFromPoint(x,y);}catch{range=null;}
  return range&&range.startContainer.nodeType===3?{node:range.startContainer,offset:range.startOffset,text:range.startContainer.data}:null;
}
/* the ends of the selection go out to the ends of the words they are in */
function snapSelectionToWords(context){
  const selection=touchSelectionOf(context);if(!selection||!selection.rangeCount)return;
  const range=selection.getRangeAt(0),startNode=range.startContainer,endNode=range.endContainer;let startOffset=range.startOffset,endOffset=range.endOffset;
  if(startNode.nodeType===3){const bounds=wordBounds(startNode.data,startOffset);if(bounds&&bounds[0]<startOffset&&startOffset<bounds[1])startOffset=bounds[0];}
  if(endNode.nodeType===3&&endOffset>0){const bounds=wordBounds(endNode.data,endOffset-1);if(bounds&&endOffset>bounds[0]&&endOffset<bounds[1])endOffset=bounds[1];}
  applyTouchSelection(selection,startNode,startOffset,endNode,endOffset);
}
function touchSelectCapture(context){
  if(context.kind==='pdf'){capturePdfRange(context.wrap);return;}
  const doc=context.doc,selection=doc.getSelection?.(),range=selection?.rangeCount?selection.getRangeAt(0).cloneRange():null,text=selection?.toString()||'';
  if(!range||!text.trim()){hideSelectionMenu();return;}
  const rect=context.frame?selectionRectIn(context.frame,range):null;
  if(context.engine==='epub'){const contents=rendition?.getContents?.().find(item=>item.document===doc),cfi=contents?.cfiFromRange?.(range);captureTextSelection(cfi||null,'epub',text,null,rect,0,aroundRange(range));}
  else captureTextSelection(foliateReader?.getCFI(context.index,range),'foliate',text,context.index,rect,0,aroundRange(range));
}
const touchSelectEngine={
  begin({target}){
    const surface=touchSelectSurface;if(!surface||!touchSelectAllowed()||isInteractive(target))return null;
    if(surface.kind==='pdf'){const wrap=target?.closest?.('.pdf-page-wrap');if(!wrap||!isPdfAnnotatable())return null;void ensurePdfTextLayer(wrap);if(!target.closest('.pdf-text-layer span'))void readSparsePage(wrap);
      /* a page that has just been drawn again has no text layer yet: it is asked for again while the finger holds */
      return {kind:'pdf',wrap,poll:setInterval(()=>{void ensurePdfTextLayer(wrap);},200)};}
    if(!isReflowableText()||!surface.doc?.caretRangeFromPoint)return null;
    return {...surface};
  },
  activate(context,x,y){
    clearInterval(context.poll);
    const place=touchPlaceAt(context,x,y),bounds=place?wordBounds(place.text,place.offset):null,selection=touchSelectionOf(context);if(!bounds||!selection)return false;
    context.anchor={node:place.node,start:bounds[0],end:bounds[1]};
    if(!applyTouchSelection(selection,place.node,bounds[0],place.node,bounds[1]))return false;
    panStart=null;pointerStart=null;try{navigator.vibrate?.(20);}catch{}
    return true;
  },
  extend(context,x,y){
    const place=touchPlaceAt(context,x,y),anchor=context.anchor,selection=touchSelectionOf(context);if(!place||!anchor||!selection)return;
    const probe=(context.kind==='pdf'?document:context.doc).createRange();probe.setStart(anchor.node,anchor.start);probe.setEnd(anchor.node,anchor.end);
    let base,extent;
    if(probe.comparePoint(place.node,place.offset)<0){base=[anchor.node,anchor.end];extent=[place.node,place.offset];}
    else{base=[anchor.node,anchor.start];extent=place.node===anchor.node&&place.offset<anchor.end?[anchor.node,anchor.end]:[place.node,place.offset];}
    applyTouchSelection(selection,base[0],base[1],extent[0],extent[1]);
  },
  finish(context,x,y){touchSelectEngine.extend(context,x,y);snapSelectionToWords(context);touchSelectQuietUntil=Date.now()+900;lastSwipeAt=Date.now();touchSelectCapture(context);},
  abort(context){clearInterval(context?.poll);}
};
const touchSelect=createTouchSelect({engine:touchSelectEngine,onChange:phase=>$('reader').classList.toggle('touch-selecting',phase==='selecting')});
function bindTouchSelect(target,surface){
  target.addEventListener('pointerdown',event=>{if(event.pointerType!=='touch')return;touchLastAt=Date.now();touchDown.add(event.pointerId);touchSelectSurface=surface;touchSelect.down({id:event.pointerId,x:event.clientX,y:event.clientY,target:event.target,touches:touchDown.size});});
  target.addEventListener('pointermove',event=>{if(event.pointerType!=='touch')return;touchLastAt=Date.now();touchSelect.move({id:event.pointerId,x:event.clientX,y:event.clientY});});
  const end=event=>{if(event.pointerType!=='touch')return;touchLastAt=Date.now();touchDown.delete(event.pointerId);const was=touchSelect.selecting();if(event.type==='pointercancel')touchSelect.cancel();else touchSelect.up({id:event.pointerId,x:event.clientX,y:event.clientY});if(was)lastSwipeAt=Date.now();};
  target.addEventListener('pointerup',end);target.addEventListener('pointercancel',end);
  target.addEventListener('selectstart',event=>{if(nativeTouchSelectionBlocked())event.preventDefault();});
  target.addEventListener('touchmove',event=>{if(touchSelect.selecting()&&event.cancelable)event.preventDefault();},{passive:false});
}
/* a finger put down anywhere else in the book lets the selection go (not on a button; an annotation still opens), and that tap turns no page */
function bookHasSelection(){try{if(String(window.getSelection()||'').trim())return true;for(const frame of $('viewer').querySelectorAll('iframe'))if(String(frame.contentDocument?.getSelection?.()||'').trim())return true;for(const {doc} of foliateReader?.renderer?.getContents?.()||[])if(String(doc?.getSelection?.()||'').trim())return true;}catch{}return false;}
function cancelBySelectionTap(event){if(event.pointerType!=='touch'||isInteractive(event.target)||!(selectionMenu||touchSelectBusy()||bookHasSelection()))return;clearBookSelection();touchSelectCancelAt=Date.now();}
function handlePagePointerDown(event){
  if(penHasInput(event))return;cancelBySelectionTap(event);hideSelectionMenu();
  if(event.pointerType==='touch'){gesturePointers.set(event.pointerId,{x:event.clientX,y:event.clientY});if(gesturePointers.size>=2){cancelAnimationFrame(pinchFrame);pinchFrame=0;zoomAnchor=null;zoomPoint=null;pinchStart={distance:pointerDistance(),zoom:readerZoom,focus:pointerMiddle()};pointerStart=null;panStart=null;event.preventDefault();}else if($('viewer').classList.contains('pan-mode')){const viewer=$('viewer'),image=isComicPanelPannable()?viewer.querySelector('.comic-panel-image'):null;panStart=image?{x:event.clientX,y:event.clientY,left:parseFloat(image.style.left)||0,top:parseFloat(image.style.top)||0,id:event.pointerId,element:image,moved:false}:{x:event.clientX,y:event.clientY,left:viewer.scrollLeft,top:viewer.scrollTop,id:event.pointerId,moved:false};pointerStart=null;}else pointerStart={x:event.clientX,y:event.clientY,id:event.pointerId};return;}
  if(event.button!==undefined&&event.button!==0)return;if(isInteractive(event.target))return;const viewer=$('viewer');if(event.pointerType==='mouse'&&!event.altKey&&isPdfTextPress(event)){pointerStart={x:event.clientX,y:event.clientY,id:event.pointerId};return;}
  if(event.pointerType==='mouse'&&viewer.classList.contains('pan-mode')){const image=isComicPanelPannable()?viewer.querySelector('.comic-panel-image'):null;panStart=image?{x:event.clientX,y:event.clientY,left:parseFloat(image.style.left)||0,top:parseFloat(image.style.top)||0,id:event.pointerId,element:image,moved:false}:{x:event.clientX,y:event.clientY,left:viewer.scrollLeft,top:viewer.scrollTop,id:event.pointerId,moved:false};viewer.classList.add('dragging');event.preventDefault();return;}
  pointerStart={x:event.clientX,y:event.clientY,id:event.pointerId};
}
function handlePagePointerMove(event){
  if(penHasInput(event))return;
  if(event.pointerType==='touch'&&gesturePointers.has(event.pointerId)){gesturePointers.set(event.pointerId,{x:event.clientX,y:event.clientY});if(pinchStart&&gesturePointers.size>=2){if(!pinchFrame)pinchFrame=requestAnimationFrame(applyPinch);event.preventDefault();}else if(panStart&&panStart.id===event.pointerId){const dx=event.clientX-panStart.x,dy=event.clientY-panStart.y;if(Math.abs(dx)+Math.abs(dy)>3){panStart.moved=true;lastSwipeAt=Date.now();}if(panStart.element){panStart.element.style.left=(panStart.left+dx)+'px';panStart.element.style.top=(panStart.top+dy)+'px';}else{const viewer=$('viewer');viewer.scrollLeft=panStart.left-dx;viewer.scrollTop=panStart.top-dy;}event.preventDefault();}return;}
  if(panStart&&panStart.id===event.pointerId){const viewer=$('viewer'),dx=event.clientX-panStart.x,dy=event.clientY-panStart.y;if(Math.abs(dx)+Math.abs(dy)>3){panStart.moved=true;lastSwipeAt=Date.now();}if(panStart.element){panStart.element.style.left=(panStart.left+dx)+'px';panStart.element.style.top=(panStart.top+dy)+'px';}else{viewer.scrollLeft=panStart.left-dx;viewer.scrollTop=panStart.top-dy;}event.preventDefault();}
}
function handlePagePointerUp(event){
  if(penHasInput(event))return;
  if(event.pointerType==='touch'){
    const wasPinching=!!pinchStart;gesturePointers.delete(event.pointerId);if(wasPinching&&gesturePointers.size<2){cancelAnimationFrame(pinchFrame);pinchFrame=0;const focus=pinchStart.focus;pinchStart=null;setZoom(readerZoom,true,0,true,focus);lastSwipeAt=Date.now();pointerStart=null;panStart=null;return;}if(panStart?.id===event.pointerId){if(panStart.moved)lastSwipeAt=Date.now();panStart=null;return;}if(!wasPinching&&pointerStart?.id===event.pointerId){const deltaX=event.clientX-pointerStart.x,deltaY=event.clientY-pointerStart.y;pointerStart=null;if(Math.abs(deltaX)>=55||Math.abs(deltaY)>=55)lastSwipeAt=Date.now();}return;   // (a finger that moved was not a tap; it turns no page: there is no swipe)
  }
  if(panStart&&panStart.id===event.pointerId){if(panStart.moved)lastSwipeAt=Date.now();panStart=null;$('viewer').classList.remove('dragging');return;}
  if(!pointerStart||pointerStart.id!==event.pointerId)return;pointerStart=null;   // (a mouse or a pen dragged across the page turns no page either)
}
// A Manga layout is read from right to left, so there the keys and the sides of the page turn the page the other way round: Left goes on and Right goes back, a click on the
// left side goes on and one on the right side goes back. (The arrow buttons at the foot are turned round too.) There is no swipe: a finger dragged across the page turns nothing.
function turnDirection(direction){return isManga()?-direction:direction;}
function pageTurnForKey(key){return turnDirection(key==='ArrowRight'?1:-1);}
function pageTurnForClick(position){return position<=.20?turnDirection(-1):position>=.80?turnDirection(1):0;}
// The second click of a double click does nothing (a double click is for fullscreen), and when the first one turned a page at an edge the double click turns it back: it changes the window, not the page.
// Where the book is: the page of the scrubber and the panel, and the book's own place (an EPUB or a MOBI page changes late and the scrubber's scale is coarser than a page); the turn is looked for for a second or so, and only the turn the click just before made is turned back.
// Clicks on the page. The 20% at each side turn the page — every click, quick ones too, with a mouse, a pen or a finger.
// In the middle 60% a finger's tap hides the reading interface (a mouse click or a pen's tap there does nothing: the
// right click and the Tab key are theirs), and a double click goes fullscreen (the second tap of such a pair hides nothing).
const CLICK_EDGE_SHARE=.20;
function clickPosition(clientX){const rect=$('viewer').getBoundingClientRect();return (clientX-rect.left)/rect.width;}
function inClickMiddle(position){return position>CLICK_EDGE_SHARE&&position<1-CLICK_EDGE_SHARE;}
function navigateFromClick(clientX,clicks=1,pointerType='mouse'){const position=clickPosition(clientX),turn=pdfContinuous?0:pageTurnForClick(position);if(turn){navigatePage(turn);return;}if(clicks>1||!inClickMiddle(position)||pointerType!=='touch')return;hideControls();}
// The foot of the reader follows the direction too: in a Manga layout the buttons change places (and the arrows on them), so the one on the left, ←, goes on and the one on the right, →, goes back.
function syncPageDirection(){const manga=isManga();$('reader').classList.toggle('manga-direction',manga);$('reader-prev').textContent=manga?'→':'←';$('reader-next').textContent=manga?'←':'→';placeScrubBubble();renderChapterTicks();renderSearchMarks();}
function handlePageClick(event){if(penHasInput({pointerType:event.pointerType||lastPointerType}))return;if(isInteractive(event.target)||Date.now()-lastSwipeAt<450)return;if(pdfAnnotationClick(event))return;if(Date.now()-touchSelectCancelAt<450)return;navigateFromClick(event.clientX,fullscreenByDoubleClick()?event.detail:1,event.pointerType||lastPointerType);}
// A double click in the middle 60% of the page (not at the edges, where every click turns a page; not on the bars): fullscreen is left when it is on; otherwise the window goes across two monitors when two are attached and fullscreen on this one when not, with no message for that. It is the desktop program's: a page in a browser has no window to change, and keeps its clicks as they were.
function fullscreenByDoubleClick(){return Boolean(window.leaf?.setFullscreen);}
function doubleClickFullscreen(clientX){if(!fullscreenByDoubleClick()||!inClickMiddle(clickPosition(clientX)))return;setReaderFullscreen('auto',true);}
// A right click anywhere in the reader shows the reading interface, and a right click while it is shown dismisses it; the page has no menu of its own to show instead. A text box keeps the ordinary one.
function handleReaderContextMenu(event){if(event.target?.closest?.('input,textarea,[contenteditable="true"]'))return;event.preventDefault();if(touchSelect.phase()!=='idle'||Date.now()-touchLastAt<1200)return;toggleControls();}
function handlePageDoubleClick(event){if(penHasInput({pointerType:lastPointerType})||isInteractive(event.target))return;if(isPdfAnnotatable()){try{window.getSelection()?.removeAllRanges();}catch{}}doubleClickFullscreen(event.clientX);}
// (a click in the frame of an EPUB page: where it is across the reader, from where it is across the frame)
function epubScreenX(event,frame){try{const frameRect=frame.getBoundingClientRect(),docWidth=frame.contentDocument?.documentElement?.clientWidth||frame.clientWidth||1;return frameRect.left+(event.clientX/docWidth)*frameRect.width;}catch{return event.clientX;}}
function handleEpubPageClick(event,frame){if(isInteractive(event.target)||Date.now()-lastSwipeAt<450||Date.now()-touchSelectCancelAt<450)return;const screenX=epubScreenX(event,frame);navigateFromClick(screenX,fullscreenByDoubleClick()?event.detail:1,event.pointerType||lastPointerType);}
// (a word selected by the double click is let go of)
function handleEpubPageDoubleClick(event,frame){if(pdfInk.isActive()||isInteractive(event.target))return;try{frame?.contentDocument?.getSelection?.()?.removeAllRanges();}catch{}doubleClickFullscreen(epubScreenX(event,frame));}
function bindEpubKeys(){for(const frame of $('viewer').querySelectorAll('iframe')){try{const doc=frame.contentDocument;if(!doc||doc.documentElement.dataset.leafKeys)continue;doc.documentElement.dataset.leafKeys='true';doc.addEventListener('keydown',onKeys);}catch{}}}
function bindEpubPageEvents(){for(const frame of $('viewer').querySelectorAll('iframe')){try{const doc=frame.contentDocument;if(!doc||doc.documentElement.dataset.leafPageEvents)continue;doc.documentElement.dataset.leafPageEvents='true';doc.addEventListener('pointerdown',handlePagePointerDown);bindTouchSelect(doc,{kind:'doc',doc,frame,engine:'epub'});watchCursorDoc(doc);doc.addEventListener('pointermove',handlePagePointerMove);doc.addEventListener('pointerup',handlePagePointerUp);doc.addEventListener('pointercancel',handlePagePointerUp);doc.addEventListener('click',event=>{if(doc.getSelection?.()?.toString())return;handleEpubPageClick(event,frame);});doc.addEventListener('dblclick',event=>handleEpubPageDoubleClick(event,frame));doc.addEventListener('contextmenu',handleReaderContextMenu);doc.addEventListener('keydown',onKeys);}catch{}}}
// Fullscreen has two buttons: one for the monitor the window is on, and one (with the 2) for two monitors side by side. A button that is on turns fullscreen off; the other one moves it over.
// readerFullscreen and readerFullscreenSpan say what the window IS; fullscreenWanted says what it will be once the changes still waiting have been made. Esc, F11 and closing the book
// go by the latter, so Esc pressed straight after a click on a button (before the window has moved) still ends it instead of closing the book and leaving the window stretched.
// An Esc that has just left fullscreen is not followed by one that closes the book while the window is still changing (a window stretched over two monitors takes a moment to come back): a second Esc inside this time does nothing.
let leftFullscreenAt=0;const FULLSCREEN_EXIT_GRACE_MS=1200;
function currentFullscreenMode(){return readerFullscreenSpan?'span':readerFullscreen?'single':'off';}
function nextFullscreenMode(request,from){return request==='auto'?(from==='off'?'span':'off'):request==='toggle'?(from==='off'?'single':'off'):request==='toggle-single'?(from==='single'?'off':'single'):request==='toggle-span'?(from==='span'?'off':'span'):request;}
function syncFullscreenButtons(){
  const one=$('reader-fullscreen'),two=$('reader-fullscreen-2'),single=readerFullscreen&&!readerFullscreenSpan;
  $('reader').classList.toggle('fullscreen-mode',readerFullscreen);
  one.textContent='⛶';one.title=single?'Exit Fullscreen':readerFullscreenSpan?'Fullscreen on One Monitor':'Enter Fullscreen';one.setAttribute('aria-pressed',String(single));
  two.title=readerFullscreenSpan?'Exit Fullscreen':'Fullscreen Across 2 Monitors';two.setAttribute('aria-pressed',String(readerFullscreenSpan));
}
async function applyFullscreen(request,quiet){
  const wanted=nextFullscreenMode(request,currentFullscreenMode());
  let answer=null;
  try{answer=await window.leaf.setFullscreen(wanted);}catch{}
  // 'auto' (a double click): across two monitors when two are attached, and on this one when they are not, with no message for that
  if(request==='auto'&&wanted==='span'&&answer&&answer.mode!=='span'){try{answer=await window.leaf.setFullscreen('single');}catch{}}
  const mode=typeof answer?.mode==='string'?answer.mode:wanted;
  readerFullscreen=mode!=='off';readerFullscreenSpan=mode==='span';
  syncFullscreenButtons();
  if(!quiet&&answer&&answer.ok===false&&answer.message)toast(answer.message);
}
// Changes are made one after the other, in the order asked: two quick clicks are two changes. When the last one is done, what was wanted becomes what is; and a book that was closed
// while the window was being changed leaves nothing stretched behind.
function setReaderFullscreen(request,quiet){
  fullscreenWanted=nextFullscreenMode(request,fullscreenWanted);fullscreenPending++;
  fullscreenQueue=fullscreenQueue.then(()=>applyFullscreen(request,quiet)).catch(()=>{}).then(()=>{
    if(--fullscreenPending)return;
    fullscreenWanted=currentFullscreenMode();
    if(fullscreenWanted!=='off'&&!bookOpening&&!$('reader-backdrop').classList.contains('open'))setReaderFullscreen('off');
  });
  return fullscreenQueue;
}
function toggleFullscreen(enabled){return setReaderFullscreen(enabled===undefined?'toggle':enabled?'single':'off');}
// Every book opens fullscreen: across two monitors, or on this one when there is no second monitor to stretch over (no message is shown for that). The window is made fullscreen first and the book loads after,
// so the book is laid out at its final size (an EPUB resized after it was shown can land a few pages early). A window that is fullscreen already (a book replaced by another) stays as it is.
// Turning the pages (Edit > Rotate) reopens the book, but the window is left as it is: it is not made fullscreen.
let rotatingBook=false,enteringBook=null;let hopping=false;
async function enterBookFullscreen(){
  if(rotatingBook||hopping||!window.leaf?.setFullscreen)return;
  if(enteringBook){await enteringBook;return;}   // (two callers at once, the tray's "shown" and a book opened from Explorer: the second waits for the window too)
  if(fullscreenWanted!=='off'){await fullscreenQueue;return;}   // (fullscreen already, or a change on its way: the book is laid out after it)
  enteringBook=(async()=>{await setReaderFullscreen('span',true);if(currentFullscreenMode()==='off')await setReaderFullscreen('single',true);})();
  try{await enteringBook;}finally{enteringBook=null;}
}
// --- Slow-loading log -------------------------------------------------------------------------------
// A book that takes more than three seconds to open is written to the reader log (reader-log.txt beside the cover
// scan log) with what the reader was doing and waiting for at that moment, and again while it stays stuck, so a
// book that never opens can be understood afterwards.
const SLOW_LOAD_MS=3000;let loadWatch=null;
function postReaderLog(lines){fetch('/api/reader-log',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({lines})}).catch(()=>{});}
const formatBytes=bytes=>bytes>1024**3?(bytes/1024**3).toFixed(1)+' GB':bytes>1024**2?(bytes/1024**2).toFixed(1)+' MB':Math.round(bytes/1024)+' KB';
const seconds=ms=>(Math.round(ms/100)/10).toFixed(1)+' s';
function startLoadWatch(book){stopLoadWatch();loadWatch={book,started:performance.now(),stage:'starting',stageSince:performance.now(),reports:0,timer:setTimeout(reportSlowLoad,SLOW_LOAD_MS)};}
function stopLoadWatch(){if(loadWatch?.timer)clearTimeout(loadWatch.timer);loadWatch=null;}
function setLoadStage(stage){if(!loadWatch)return;loadWatch.stage=stage;loadWatch.stageSince=performance.now();}
function loadDiagnostics(){
  const parts=[];
  try{const status=pdfLoaderStatus();parts.push('PDF loader: '+status.open+' document(s) open, '+status.loading+' loading'+(status.waiting?', '+status.waiting+' waiting for a slot':'')+(status.stillLoading.length?' [still loading: '+status.stillLoading.join(', ')+']':'')+'; byte ranges: '+status.pendingRanges+' pending'+(status.oldestRange?' (oldest '+status.oldestRange.begin+'–'+status.oldestRange.end+', waiting '+seconds(status.oldestRange.waitedMs)+')':'')+', '+status.rangesRead+' read so far ('+formatBytes(status.bytesRead)+').');}catch{}
  try{const ocr=ocrStatus();parts.push('Text recognition: '+(ocr.failed?'failed to start':ocr.started?(ocr.busy?'busy':'idle')+(ocr.queued?', '+ocr.queued+' queued':''):'not started')+'.');}catch{}
  try{const memory=performance.memory;if(memory)parts.push('Memory: '+formatBytes(memory.usedJSHeapSize)+' used of '+formatBytes(memory.jsHeapSizeLimit)+'.');}catch{}
  parts.push('Uptime: '+Math.round(performance.now()/60000)+' min. Online: '+navigator.onLine+'. Cached copy: '+Boolean(currentBookBlob)+'.');
  return parts.join(' ');
}
function loadWatchLabel(){const book=loadWatch.book;return '"'+String(book.title||book.filename||'').slice(0,120)+'" ('+book.format+(Number(book.bytes)?', '+formatBytes(Number(book.bytes)):'')+')';}
function reportSlowLoad(){
  if(!loadWatch)return;const now=performance.now(),elapsed=now-loadWatch.started;loadWatch.reports++;
  postReaderLog([(loadWatch.reports===1?'SLOW LOAD  ':'STILL LOADING  ')+loadWatchLabel()+' — '+seconds(elapsed)+' and not open yet. Stage: '+loadWatch.stage+' ('+seconds(now-loadWatch.stageSince)+' in this stage). '+loadDiagnostics()]);
  loadWatch.timer=setTimeout(reportSlowLoad,loadWatch.reports<4?15000:60000);
}
// `outcome` is 'loaded', 'failed' or 'closed' (the reader was closed before the book opened).
function finishLoadWatch(outcome,error){
  if(!loadWatch)return;const elapsed=performance.now()-loadWatch.started,slow=elapsed>SLOW_LOAD_MS||loadWatch.reports>0;
  if(slow)postReaderLog([(outcome==='loaded'?'OPENED     ':outcome==='failed'?'FAILED     ':'CLOSED     ')+loadWatchLabel()+' — '+(outcome==='loaded'?'opened after ':outcome==='failed'?'failed after ':'closed by the reader after ')+seconds(elapsed)+(error?': '+String(error?.message||error).slice(0,300):'')+(outcome==='loaded'?'. Last stage: '+loadWatch.stage:'')+'.']);
  stopLoadWatch();
}
export async function openReader(book,options={}){
  readClock.settle();captureReadingPosition();commitContinuousProgress();flushSave();cleanReader();$('reader-prev').disabled=false;$('reader-next').disabled=false;reportReading(book.id);readerRotation=pendingRotation||0;pendingRotation=null;bookLoaded=false;bookFailed=false;turnedPicture=null;reportRotatable();const generation=readerGeneration;bookOpening=true;await enterBookFullscreen();if(generation!==readerGeneration)return;startLoadWatch(book);setLoadStage('checking saved progress');const pending=(await getPendingProgress().catch(()=>[])).find(item=>item.id===book.id),serverProgressAt=Number(book.progress?.updatedAt)||0;if(pending&&Number(pending.progress.updatedAt)>serverProgressAt)book={...book,progress:{...book.progress,...pending.progress}};if(options.fromStart)book=fromTheStart(book);currentBook=book;layoutChangedThisSession=false;void findColorTwin(generation);readerLayout=book.layout==='single'?'single-height':book.layout==='manga-single'?'manga-single-height':(validLayouts.has(book.layout)&&!(book.layout==='puzzle'&&book.layoutSet!==true)?book.layout:'single-fit');if(isAnimation()&&!(['PDF'].includes(book.format)||isVisualFormat(book.format)))readerLayout='single-height';if(book.manga==='yes'&&book.layoutSet!==true&&!isManga()&&mangaTwin(readerLayout))readerLayout=mangaTwin(readerLayout);readerZoom=100;zoomStoppedAt=0;syncPenButton();const prefs=textPreferences();if(prefs.font&&[...$('reader-font-select').options].some(option=>option.value===prefs.font))$('reader-font-select').value=prefs.font;textFontSize=Math.max(70,Math.min(200,Number(prefs.size)||100));updateTextControls();updateZoomUi();$('viewer').dataset.renderedZoom='100';$('reader-layout').value=readerLayout;syncPuzzleOption();syncAnimationOptions();syncPageDirection();setReaderTitle(book.title||book.filename);void refreshExportedText();$('reader-subtitle').textContent=book.author||book.format;$('reader-progress').textContent=Math.round((Number(book.progress?.value)||0)*100)+'%';setPageIndicator('');{const home=$('reader-return-toc');home.hidden=true;home.onclick=null;home.title='Table of Contents';}$('reader-backdrop').classList.add('open');document.body.classList.add('reader-open');bookOpening=false;$('reader').classList.add('reader-controls-hidden');
  if(generation!==readerGeneration)return;
  const loading=document.createElement('div');loading.className='reader-loading';loading.textContent='Loading your book…';$('viewer').appendChild(loading);window.addEventListener('keydown',onKeys);
  try{setLoadStage('looking for a cached copy of the file');const cachedBlob=await getCachedBookBlob(book.id);if(generation!==readerGeneration)return;currentBookBlob=cachedBlob;currentBookFileUrl=currentBookBlob?URL.createObjectURL(currentBookBlob):'/api/book/'+book.id+'/file';let opened=null,openError=null;try{setLoadStage('asking the library to open the book');const response=await fetch('/api/book/'+book.id+'/open',{method:'POST'});opened=await response.json().catch(()=>({}));if(response.status===401&&!['127.0.0.1','localhost','::1'].includes(location.hostname))$('remote-login-backdrop').classList.add('open');if(!response.ok)throw new Error(opened.error||'This book file is no longer available. It may have been moved or deleted from your computer.');}catch(error){openError=error;}if(generation!==readerGeneration)return;if(openError&&!currentBookBlob)throw openError;if(opened){if(pending&&Number(pending.progress.updatedAt)>Number(opened.progress?.updatedAt||0))opened={...opened,progress:{...opened.progress,...pending.progress}};book=options.fromStart?fromTheStart(opened):opened;currentBook=book;window.dispatchEvent(new CustomEvent('leaf-opened',{detail:opened}));if(options.atPage>0){book={...book,progress:{...(book.progress||{}),page:options.atPage,scene:0,locator:null}};currentBook=book;}   /* (2.0.4: the other face of a colored book opens at the page that was open) */
    }else toast('Using the downloaded copy. Reading progress will sync when the connection returns.');if(isReflowableText(book)||book.format==='PDF'||isAudioFormat(book.format))restoreAnnotations(book);if(book.format==='EPUB'||book.format==='KEPUB')await readEpub(book);else if(book.format==='PDF')await readPdf(book,generation);else if(isArchiveFormat(book.format))await readArchiveBook(book);else if(isImageFormat(book.format))await readImage(book);else if(reflowableFormats.has(book.format))await readFoliate(book,generation);else if(isAudioFormat(book.format))await readAudiobook(book,generation);else throw new Error('This file type is not supported.');if(generation===readerGeneration){finishLoadWatch('loaded');bookLoaded=true;reportRotatable();syncNextBookButton();}void classifyBook(book,generation);}
  catch(error){if(generation!==readerGeneration)return;reportReading(null);bookLoaded=false;bookFailed=true;syncPenButton();reportRotatable();finishLoadWatch('failed',error);$('viewer').replaceChildren();const message=document.createElement('div');message.className='reader-error';message.textContent=readableReaderError(error);$('viewer').appendChild(message);toast('Reader error · '+message.textContent);}
  if(generation!==readerGeneration)return;window.addEventListener('keydown',onKeys);
}
function onKeys(event){if(!$('reader-backdrop').classList.contains('open'))return;if($('controls-backdrop').classList.contains('open')||printDialogOpen())return;if(event.target?.id==='annotation-sheet-note-input'&&event.key!=='Escape')return;
  // A key that is held down repeats: a held Esc or F11 does what one tap does and no more (it would leave fullscreen and then close the book, or flap the window in and out of fullscreen).
  if(event.repeat&&(event.key==='Escape'||event.key==='F11')){if(event.key==='F11')event.preventDefault();return;}
  // The save question has the keyboard until it is answered (Esc puts it away and stays in the book). (Ctrl+P below opens the Print menu where the app can print; in a browser it stays the browser's own.)
  if(summaryDialogOpen()){if(event.key==='Escape'){event.preventDefault();closeSummaryDialog();}return;}   // (the ⓘ menu's keys are its own, see its keydown listener)
  if(inkDialogOpen()){if(event.key==='Escape'){event.preventDefault();hideInkDialog();outsideBook=null;}else if(event.key==='Tab'){const buttons=[...document.querySelectorAll('#ink-dialog button')].filter(button=>!button.disabled);if(buttons.length){event.preventDefault();const at=buttons.indexOf(document.activeElement);buttons[(at+(event.shiftKey?-1:1)+buttons.length)%buttons.length].focus();}}return;}
  if(pdfInk.isActive()&&(event.ctrlKey||event.metaKey)&&!event.altKey&&!event.target?.closest?.('input,textarea,select,[contenteditable="true"]')){const key=String(event.key).toLowerCase();if(key==='z'){event.preventDefault();if(event.shiftKey)pdfInk.redo();else pdfInk.undo();return;}if(key==='y'){event.preventDefault();pdfInk.redo();return;}}
if(audioPlayer&&event.key!=='Escape'&&event.key!=='F11'&&event.key!=='Tab'&&audioPlayer.handleKey(event)){event.preventDefault();return;}if((event.ctrlKey||event.metaKey)&&!event.altKey&&(event.key==='p'||event.key==='P')&&printAvailable()){event.preventDefault();openPrintDialog();return;}if((event.ctrlKey||event.metaKey)&&!event.altKey&&(event.key==='f'||event.key==='F')){event.preventDefault();openReaderSearch();return;}if(event.key==='Escape'){if(audioPlayer?.closeOverlay())event.preventDefault();else if(annotationSheetOpen())closeAnnotationSheet();else if(selectionMenu)hideSelectionMenu();else if($('reader').classList.contains('annotations-open'))toggleAnnotationsPanel(false);else if($('reader').classList.contains('toc-open'))$('reader').classList.remove('toc-open');else if(pdfInk.isActive())pdfInk.setActive(false);else if(fullscreenWanted!=='off'){toggleFullscreen(false);leftFullscreenAt=Date.now();}else if(Date.now()-leftFullscreenAt>FULLSCREEN_EXIT_GRACE_MS)requestCloseReader();return;}if(event.key==='F11'){event.preventDefault();toggleFullscreen(fullscreenWanted==='off');return;}
  // The Tab key shows the reading interface and hides it again, and moves no keyboard focus. (The Down arrow is not a key of the interface: it scrolls, below.)
  const tab=tabAction(event);if(tab){event.preventDefault();if(tab==='toggle'&&!event.repeat)toggleControls();return;}
  // A continuous document scrolls with the keys the way a web page does (Up and Down arrows, Page Up/Down, Space, Home, End); Left and Right still go a page back or on.
  if(pdfContinuous&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.target?.closest?.('input,select,textarea,[contenteditable="true"]')){const viewer=$('viewer'),screen=viewer.clientHeight*.9,step=event.key==='ArrowDown'?80:event.key==='ArrowUp'?-80:event.key==='PageDown'?screen:event.key==='PageUp'?-screen:event.key===' '?(event.target?.closest?.('button')?null:event.shiftKey?-screen:screen):null;if(step!==null){event.preventDefault();pdfContinuous.scrollBy(step);return;}if(event.key==='Home'){event.preventDefault();void pdfContinuous.goTo(1);return;}if(event.key==='End'){event.preventDefault();void pdfContinuous.goTo(pdfDoc.numPages,{fraction:1});return;}}
  if((event.key==='ArrowLeft'||event.key==='ArrowRight')&&!event.target?.closest?.('input,select,textarea,[contenteditable="true"]')){event.preventDefault();navigatePage(pageTurnForKey(event.key));}}
export function closeReader(options){
  captureReadingPosition();
  closePrintDialog(true);hopping=false;readClock.settle();commitContinuousProgress();flushSave();finishLoadWatch('closed');if(layoutChangedThisSession)persistLayout();window.removeEventListener('keydown',onKeys);$('reader-backdrop').classList.remove('open');$('reader').classList.remove('toc-open');bookOpening=false;if(options?.keepFullscreen);else if(fullscreenWanted!=='off')toggleFullscreen(false);else if(window.leaf?.setFullscreen)Promise.resolve(window.leaf.setFullscreen('off')).catch(()=>{});cleanReader();currentBook=null;layoutChangedThisSession=false;lastSaveKey='';reportReading(null);readerRotation=0;pendingRotation=null;bookLoaded=false;turnedPicture=null;reportRotatable();openPendingOutsideBook();
}
// The place the open book is at, taken from the page view that knows it (an EPUB's or a MOBI's position is not saved at every turn).
function epubAtEnd(location){if(location?.atEnd)return true;const manager=rendition?.manager,container=manager?.container,last=rendition?.book?.spine?.last?.();if(!container||!manager.layout||!last||!location?.end||location.end.index!==last.index||manager.settings?.direction==='rtl')return false;return container.scrollLeft+container.offsetWidth+manager.layout.delta>container.scrollWidth;}
function captureReadingPosition(){if(audioPlayer){audioPlayer.flush();return;}if((currentBook?.format==='EPUB'||currentBook?.format==='KEPUB')&&rendition){const location=rendition.currentLocation();if(location?.start?.percentage)save(location.start.percentage,{locator:location.start.cfi||null,atEnd:epubAtEnd(location)});}else if(foliateReader?.lastLocation?.cfi){const here=foliatePosition(foliateReader,foliateReader.lastLocation);save(here.progress,{locator:here.locator,page:here.scrubPage,atEnd:here.atEnd});}}
// Where a foliate page view (MOBI, AZW3, FB2) is, as the reader keeps it: how far through the book (0 to .999), the place on the 1000-step slider and the place in the text. The same numbers for a page turn and for closing.
function foliatePosition(box,location){const fraction=Number(location.fraction),progress=Math.max(0,Math.min(.999,Number.isFinite(fraction)?fraction:0)),section=location.section;return {progress,scrubPage:1+Math.round(progress*999),locator:box.lastLocation?.cfi||null,atEnd:typeof box.renderer?.atEnd==='boolean'?box.renderer.atEnd:Boolean(section&&section.total>0&&section.current>=section.total-1)};}
// Which book is open in the reader is told to the app (null: none), so the next start can open it again where it was left.
function reportReading(id){try{window.leaf?.reading?.(id??null);}catch{}}
// The window is closing while a book is open: its position is written to the library at once (the save of a page turned a moment ago has not been sent yet), so the next start opens the book where it was left.
function flushReadingForQuit(){
  if(!currentBook||!$('reader-backdrop').classList.contains('open')||!window.leaf?.saveProgressSync)return;
  try{captureReadingPosition();commitContinuousProgress();if(unconfirmedSave)window.leaf.saveProgressSync(currentBook.id,unconfirmedSave);}catch(error){console.warn('The reading position was not saved on closing:',error);}
}
window.addEventListener('beforeunload',flushReadingForQuit);
// A book Windows asked Leaf to open (File Explorer) while another is open: the open book is closed first (a PDF with pen markings asks its question first and the new book opens after the answer).
let outsideBook=null;
function openPendingOutsideBook(){const book=outsideBook;outsideBook=null;if(book)setTimeout(()=>{openReader(book);},0);}
export function openReaderFromOutside(book){
  const open=$('reader-backdrop').classList.contains('open');
  if(open&&hasMarkup()){outsideBook=book;requestCloseReader();return;}
  outsideBook=null;   // (a request that waited for a question that was cancelled is gone)
  if(open)closeReader({keepFullscreen:true});   // (a book replaced by another stays fullscreen)
  return openReader(book);
}
// ---- The pen ----
// Available for a PDF shown as pages (not Animation Mode, which shows cut-out panels).
function penAvailable(){return currentBook?.format==='PDF'&&!!pdfDoc&&!isAnimation()&&readerRotation===0;}
// The pen button is shown only where the pen can be used: a PDF shown as pages. For any other book, in Animation Mode, while the pages are turned and when the PDF could not be opened the button is not shown at all; it is shown, but cannot be pressed yet, while a PDF is still opening.
function penShown(){return currentBook?.format==='PDF'&&!bookFailed&&!isAnimation()&&readerRotation===0;}
function syncPenButton(){const button=$('reader-pen'),ok=penAvailable();button.hidden=!penShown();button.disabled=!ok;button.title='Pen: write and erase on the page';if(!ok&&pdfInk.isActive())pdfInk.setActive(false);syncAnnotationControls();}
// ---------------------------------------------------------------------------------------------------
// Summaries: the ⓘ directly to the right of the title. "Summarize Page" takes the page on screen (both pages of a
// two-page layout); "Summarize Section" and "Summarize Chapter" the one the page belongs to, and a book without
// sections or chapters gets a warning pop-up for five seconds instead. The text is read here (a PDF's text layer,
// the text recognizer for scanned pages and comics, an EPUB's or MOBI's section documents) and summarized in the
// main process on this computer: by the local language model when it is downloaded (Settings > Application),
// from the text's own key sentences otherwise.
const SUMMARIES_LOCAL=['127.0.0.1','localhost','::1'].includes(location.hostname),WARNING_MS=5000,SUMMARY_POLL_MS=400,SUMMARY_OCR_PAGES=40;
let exportedText=[],exportingText=false;   // (the text files the book has in its folder, [{name, modified}]; an export is being made)
let warningTimer=0,summaryRun=0,summaryJobId=null,summaryPoll=0,readerOutlineRows=[],summaryCurrent=null;   // (summaryCurrent: the summary on show, for reading it aloud: {kind, text, parts})
function readerWarning(text,sticky=false){const box=$('reader-warning');box.textContent=text;box.hidden=false;clearTimeout(warningTimer);warningTimer=sticky?0:setTimeout(hideReaderWarning,WARNING_MS);}   // (sticky: stays until something else is said or it is hidden, for what takes a while)
function hideReaderWarning(){clearTimeout(warningTimer);warningTimer=0;$('reader-warning').hidden=true;}
function syncSummaryButton(){$('reader-info').hidden=!SUMMARIES_LOCAL||!currentBook;syncExportButton();}
function summaryMenuOpen(){return !$('reader-info-menu').hidden;}
function showSummaryMenu(show){const menu=$('reader-info-menu');menu.hidden=!show;$('reader-info').setAttribute('aria-expanded',show?'true':'false');if(show){showControls();menu.querySelector('[data-summary]')?.focus();void refreshExportedText();}}
function stepSummaryMenu(direction){const buttons=[...$('reader-info-menu').querySelectorAll('button')],at=buttons.indexOf(document.activeElement);buttons[(at+direction+buttons.length)%buttons.length]?.focus();}
function summaryDialogOpen(){return !$('summary-backdrop').hidden;}
function setSummaryStatus(text,working=false){const status=$('summary-status');status.textContent=text||'';status.classList.toggle('working',Boolean(text)&&working);if(exportingText&&text)readerWarning(text,true);}
function openSummaryDialog(kind){summaryCurrent=null;$('summary-title').textContent=summaryTitle(kind,'');$('summary-where').textContent='';$('summary-body').replaceChildren();$('summary-note').hidden=true;$('summary-copy').hidden=true;$('summary-voice').hidden=true;setSummaryStatus('Reading the text…',true);$('summary-backdrop').hidden=false;$('summary-done').focus();}
// Closing the dialog while a summary is being made abandons it (the main process stops the model).
function closeSummaryDialog(quiet=false){summaryRun++;if(exportingText){exportingText=false;hideReaderWarning();}clearTimeout(summaryPoll);summaryPoll=0;if(summaryJobId){const id=summaryJobId;summaryJobId=null;fetch('/api/summary/'+encodeURIComponent(id),{method:'DELETE'}).catch(()=>{});}if(!$('summary-backdrop').hidden){$('summary-backdrop').hidden=true;if(!quiet)$('reader-info').focus();}}
function showSummaryError(message){setSummaryStatus('');const body=$('summary-body');body.replaceChildren();const line=document.createElement('p');line.className='summary-error';line.textContent=message;body.appendChild(line);}
const summaryApi=async(url,options)=>{const response=await fetch(url,{headers:{'Content-Type':'application/json'},...options});const body=await response.json().catch(()=>({}));if(!response.ok)throw new Error(body.error||'The summary could not be made.');return body;};
const pageList=(from,to)=>{const pages=[];for(let page=Math.max(1,from);page<=to;page++)pages.push(page);return pages;};
async function summarize(kind){showSummaryMenu(false);if(!currentBook||!bookLoaded)return;
  if(kind==='section'&&!readerSections.length){readerWarning('This book does not have sections.');return;}
  if(kind==='chapter'&&!readerChapters.length){readerWarning('This book does not have chapters.');return;}
  closeSummaryDialog(true);const run=++summaryRun;openSummaryDialog(kind);
  try{const source=await summarySource(kind,run);if(run!==summaryRun)return;
    $('summary-title').textContent=summaryTitle(source.kind==='pages'?'page':kind,source.label);$('summary-where').textContent=source.where||'';summaryCurrent={kind:source.kind,text:'',parts:source.parts||[]};
    if(roughWordCount(source.text)<8){showSummaryError(kind==='page'?'There is no text to summarize on this page.':'There is no text to summarize in this '+kind+'.');return;}
    setSummaryStatus('Summarizing…',true);
    const started=await summaryApi('/api/summary',{method:'POST',body:JSON.stringify({text:source.text,kind:source.kind,label:source.label,title:currentBook.title||currentBook.filename||'',bookId:currentBook.id})});   // (bookId: a host's book is summarized by the host and the summary kept here; a summary written before is found again; 1.8.88)
    if(run!==summaryRun){fetch('/api/summary/'+encodeURIComponent(started.id),{method:'DELETE'}).catch(()=>{});return;}
    summaryJobId=started.id;await followSummary(started.id,run);
  }catch(error){if(run===summaryRun)showSummaryError(error?.message||'The summary could not be made.');}
}
async function followSummary(id,run){while(run===summaryRun){const job=await summaryApi('/api/summary/'+encodeURIComponent(id));if(run!==summaryRun)return;
    if(job.status==='done'){summaryJobId=null;setSummaryStatus('');renderSummary(job.text);$('summary-copy').hidden=false;if(summaryCurrent){summaryCurrent.text=job.text;$('summary-voice').hidden=!roughWordCount(job.text);}$('summary-note').hidden=job.model&&!job.host;$('summary-note').textContent=summaryNote(job);return;}
    if(job.status==='error'||job.status==='cancelled'){summaryJobId=null;showSummaryError(job.error||'The summary was stopped.');return;}
    setSummaryStatus(job.stage||'Summarizing…',true);if(job.text)renderSummary(job.text);
    await new Promise(resolve=>{summaryPoll=setTimeout(resolve,SUMMARY_POLL_MS);});}}
function renderSummary(text){const body=$('summary-body');body.innerHTML=summaryHtml(text);body.dataset.text=text;}
// The line under a summary: where it came from, when not the language model of this computer (a host's book is summarized by the host, which hands the summary over; 1.8.88).
function summaryNote(job){if(job.host)return job.model?'Written by the language model of the computer that shares this library'+(job.remembered?', kept from before':'')+'.':'Key sentences of the text, picked by the computer that shares this library, which has no local language model.';return job.model?'':'Key sentences of the text. Download the local language model (Settings > Application) for a written summary.';}
// The text to summarize, with the kind and the place it describes.
async function summarySource(kind,run){const format=currentBook.format,visual=isVisualFormat(format)&&comicPages.length>0,pdf=format==='PDF'&&!!pdfDoc;
  if(kind==='page'){const {first,last}=visiblePageRange(),pages=pageList(first,last),kindOf=pages.length>1?'pages':'page';
    if(pdf)return {kind:kindOf,label:pagesLabel(first,last,readerPageLabel),text:joinParts(await pdfPagesText(pages,run))};
    if(visual)return {kind:kindOf,label:pagesLabel(first,last),text:joinParts(await comicPagesText(pages,run))};
    if(rendition&&epub)return {kind:'page',label:'this page',text:epubVisibleText()};
    if(foliateReader)return {kind:'page',label:'this page',text:foliateVisibleText()};
    throw new Error('This book cannot be summarized.');}
  const {last}=visiblePageRange(),span=pageRangeFor(kind,readerChapters,readerSections,last,readerPageCount);
  if(!span)throw new Error('This book does not have '+(kind==='chapter'?'chapters':'sections')+'.');
  if(pdf||visual){const pages=pageList(span.from,span.to),where=pagesLabel(span.from,span.to,pdf?readerPageLabel:undefined),parts=pdf?await pdfPagesText(pages,run):await comicPagesText(pages,run);return {kind,label:span.label,where,text:joinParts(parts),parts};}
  const startRow=readerOutlineRows.find(row=>row.page===span.from&&row.label===span.label)||readerOutlineRows.find(row=>row.page===span.from),endRow=readerOutlineRows.find(row=>row.page===span.to+1);
  if(rendition&&epub){const text=await epubTextBetween(startRow?.href||null,endRow?.href||null,run);return {kind,label:span.label,text,parts:splitAcrossPages(text,span.from,span.to)};}
  if(foliateReader){const text=await foliateTextBetween(startRow?.href||null,endRow?.href||null,run);return {kind,label:span.label,text,parts:splitAcrossPages(text,span.from,span.to)};}
  throw new Error('This book cannot be summarized.');}
const joinParts=parts=>(Array.isArray(parts)?parts:[]).map(part=>part.text).join('\n\n');
// PDF pages: the text layer, or the text recognizer for a page that has none (a scan), up to a number of pages per summary. Returns the pages' texts, [{page, text}].
async function pdfPagesText(pages,run){const parts=[];let recognized=0;
  for(const [k,number] of pages.entries()){if(run!==summaryRun)return [];setSummaryStatus(pages.length>1?'Reading page '+readerPageLabel(number)+' ('+(k+1)+' of '+pages.length+')…':'Reading the page…',true);
    let text='',page=null;try{page=await pdfDoc.getPage(number);const content=await page.getTextContent();text=pageTextFromItems(content.items).text;}catch(error){console.warn('The text of page '+number+' could not be read:',error);}
    if(roughWordCount(text)<12&&page&&recognized<SUMMARY_OCR_PAGES){recognized++;setSummaryStatus('Recognizing the text of page '+readerPageLabel(number)+(pages.length>1?' ('+(k+1)+' of '+pages.length+')':'')+'…',true);try{const read=await ocrPdfPage(page);if(roughWordCount(read)>=roughWordCount(text))text=read;}catch(error){console.warn('The text of page '+number+' could not be recognized:',error);}}
    if(text.trim())parts.push({page:number,text:text.trim()});}
  return parts;}
async function ocrPdfPage(page){const width=page.view[2]-page.view[0],scale=Math.min(4,Math.max(0.4,1400/width)),canvas=await renderPdfPageCanvas(page,scale);try{const {lines}=await recognizeCanvas(canvas,{mode:'auto'});return paragraphsFromLines(lines);}finally{canvas.width=canvas.height=1;}}
// Comic pages: the lettering, read by the text recognizer. Returns the pages' texts, [{page, text}].
async function comicPagesText(pages,run){const parts=[];
  for(const [k,number] of pages.entries()){if(run!==summaryRun)return [];if(!comicUrls[number-1])continue;setSummaryStatus('Recognizing the lettering of page '+number+(pages.length>1?' ('+(k+1)+' of '+pages.length+')':'')+'…',true);if(k>=SUMMARY_OCR_PAGES)break;
    try{const text=await comicPageLettering(number-1,isManga(),()=>run===summaryRun);if(text.trim())parts.push({page:number,text:text.trim()});}
    catch(error){console.warn('The lettering of page '+number+' could not be recognized:',error);}}
  return parts;}
// The text of a stretch of a document: its text nodes in order, a line break where one block element ends and the next begins.
const BLOCK_TAGS=new Set(['P','DIV','LI','H1','H2','H3','H4','H5','H6','BLOCKQUOTE','PRE','SECTION','ARTICLE','ASIDE','HEADER','FOOTER','TD','TH','TR','DD','DT','FIGCAPTION','UL','OL','TABLE','BODY','BR','HR','NAV','MAIN','FIGURE']);
function blockOf(element){let node=element;while(node&&node.nodeType===1&&!BLOCK_TAGS.has(node.tagName.toUpperCase()))node=node.parentNode;return node||element;}
function rangeText(doc,range){const common=range.commonAncestorContainer,root=common.nodeType===3?common.parentNode||common:common,walker=doc.createTreeWalker(root,NodeFilter.SHOW_TEXT),parts=[];let lastBlock=null;   // (a stretch inside one text node: the walker starts at the node's parent, as a walker never visits its own root)
  for(let node=walker.nextNode();node;node=walker.nextNode()){if(!range.intersectsNode(node))continue;const parent=node.parentElement;if(parent&&/^(script|style|noscript|template)$/i.test(parent.tagName))continue;
    const begin=node===range.startContainer?range.startOffset:0,end=node===range.endContainer?range.endOffset:node.nodeValue.length,text=node.nodeValue.slice(begin,end);if(!text)continue;
    const block=blockOf(parent);if(block!==lastBlock){if(lastBlock!==null)parts.push('\n');lastBlock=block;}parts.push(text);}
  return parts.join('').replace(/[ \t ]+/g,' ').replace(/ *\n */g,'\n').replace(/\n{2,}/g,'\n\n').trim();}
function wholeRange(doc){const body=doc.body||doc.documentElement,range=doc.createRange();range.setStart(body,0);range.setEnd(body,body.childNodes.length);return range;}
function rangeBetween(doc,startAt,endAt){const body=doc.body||doc.documentElement,range=doc.createRange();if(startAt&&startAt.nodeType)range.setStartBefore(startAt);else if(startAt&&startAt.startContainer)range.setStart(startAt.startContainer,startAt.startOffset);else range.setStart(body,0);if(endAt&&endAt.nodeType)range.setEndBefore(endAt);else if(endAt&&endAt.startContainer)range.setEnd(endAt.startContainer,endAt.startOffset);else range.setEnd(body,body.childNodes.length);return range;}
const fragmentOf=href=>{const at=String(href||'').indexOf('#');return at>=0?decodeURIComponent(String(href).slice(at+1)):'';};
// An EPUB (epub.js): what is on screen is the stretch between the start and end of the current location, in each page frame shown.
function epubVisibleText(){const location=rendition.currentLocation(),parts=[];for(const contents of rendition.getContents()||[]){const doc=contents.document;if(!doc)continue;let range=null;try{const index=contents.sectionIndex,startCfi=location?.start?.index===index?location.start.cfi:null,endCfi=location?.end?.index===index?location.end.cfi:null,r1=startCfi?contents.range(startCfi):null,r2=endCfi?contents.range(endCfi):null;range=doc.createRange();if(r1)range.setStart(r1.startContainer,r1.startOffset);else range.setStart(doc.body,0);if(r2)range.setEnd(r2.endContainer,r2.endOffset);else range.setEnd(doc.body,doc.body.childNodes.length);if(range.collapsed)range=null;}catch{range=null;}parts.push(rangeText(doc,range||wholeRange(doc)));}return parts.filter(Boolean).join('\n\n');}
// A chapter or section of an EPUB: from its entry in the contents to the next one, across the spine files between them.
async function epubTextBetween(startHref,endHref,run){const spine=epub.spine?.spineItems||[],startItem=startHref?epub.spine.get(startHref.split('#')[0]):null,endItem=endHref?epub.spine.get(endHref.split('#')[0]):null;
  const from=startItem?startItem.index:0,to=endItem?endItem.index:spine.length-1,endId=endItem?fragmentOf(endHref):'',parts=[];
  for(let i=from;i<=to;i++){if(run!==summaryRun)return '';if(i===to&&endItem&&!endId)break;const item=spine[i];if(!item)continue;setSummaryStatus('Reading section '+(i-from+1)+' of '+(to-from+1)+'…',true);try{if(!item.document)await item.load(epub.load.bind(epub));}catch(error){console.warn('An EPUB section could not be read:',error);continue;}const doc=item.document;if(!doc)continue;
    const startEl=i===from&&startItem?doc.getElementById(fragmentOf(startHref))||null:null,endEl=i===to&&endId?doc.getElementById(endId)||null:null;parts.push(rangeText(doc,rangeBetween(doc,startEl,endEl)));}
  return parts.filter(Boolean).join('\n\n');}
// A MOBI, AZW3, FB2 or KEPUB (foliate-js): the stretch on screen is the view's last location; chapters are read from the book's section documents.
function foliateVisibleText(){const range=foliateReader.lastLocation?.range;if(range){try{return rangeText(range.startContainer.ownerDocument,range);}catch{}}const parts=[];for(const {doc} of foliateReader.renderer?.getContents?.()||[])if(doc)parts.push(rangeText(doc,wholeRange(doc)));return parts.join('\n\n');}
async function foliateTextBetween(startHref,endHref,run){const book=foliateReader.book,sections=book?.sections||[],start=startHref?book.resolveHref(startHref):null,end=endHref?book.resolveHref(endHref):null;
  const from=start?start.index:0,to=end?end.index:sections.length-1,endAnchored=Boolean(end&&fragmentOf(endHref)),parts=[];
  for(let i=from;i<=to;i++){if(run!==summaryRun)return '';if(i===to&&end&&!endAnchored)break;const section=sections[i];if(!section?.createDocument)continue;setSummaryStatus('Reading section '+(i-from+1)+' of '+(to-from+1)+'…',true);let doc=null;try{doc=await section.createDocument();}catch(error){console.warn('A section could not be read:',error);continue;}if(!doc)continue;
    const anchorIn=(resolved,wanted)=>{if(!resolved||!wanted)return null;try{const found=resolved.anchor?.(doc);return found&&found!==0?found:null;}catch{return null;}};
    parts.push(rangeText(doc,rangeBetween(doc,i===from?anchorIn(start,Boolean(start)):null,i===to?anchorIn(end,endAnchored):null)));}
  return parts.filter(Boolean).join('\n\n');}
$('reader-info').onclick=event=>{event.stopPropagation();showSummaryMenu(!summaryMenuOpen());};
$('reader-info-menu').addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();showSummaryMenu(false);$('reader-info').focus();}else if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();event.stopPropagation();stepSummaryMenu(event.key==='ArrowDown'?1:-1);}});
for(const button of document.querySelectorAll('#reader-info-menu [data-summary]'))button.onclick=event=>{event.stopPropagation();void summarize(button.dataset.summary);};
// Export Text (the first item of the ⓘ menu): the words of the page on screen, or of both pages of a two-page layout, saved as a text file in the folder of the book, named after the book and the page number(s):
// "Moby Dick 12.txt", "Moby Dick 12-13.txt" (see text-export.cjs). The words are read by summarySource, the routine of "Summarize Page" (a PDF's text layer, the text recognizer for scans and comics, the text of an EPUB or MOBI page).
// A page whose file is there already is refused before anything is read. The button under the ⓘ (a download arrow) is shown while the book has such files in its folder, and shows them in File Explorer.
const exportLabel=page=>{const label=readerPageLabel(page);return /^(\d+|[ivxlcdm]+)$/i.test(label)?label:'p'+Math.max(1,Math.round(Number(page))||1);};
function syncExportButton(){$('reader-export-open').hidden=!SUMMARIES_LOCAL||!currentBook||!exportedText.length;}
const textApi=async(url,options,fallback)=>{const response=await fetch(url,{headers:{'Content-Type':'application/json'},...options});const body=await response.json().catch(()=>({}));if(!response.ok)throw Object.assign(new Error(body.error||fallback),{code:body.code||'',status:response.status});return body;};
const exportUrl=(book,part)=>'/api/book/'+encodeURIComponent(book.id)+'/'+part;
async function refreshExportedText(){const book=currentBook;if(!SUMMARIES_LOCAL||!book||book.remote){exportedText=[];syncExportButton();return;}
  try{const body=await textApi(exportUrl(book,'exported-text'),{},'');if(currentBook?.id===book.id&&Array.isArray(body.files)){exportedText=body.files;syncExportButton();}}catch{}}
async function exportText(){showSummaryMenu(false);if(!currentBook||!bookLoaded||exportingText)return;const book=currentBook;
  if(book.remote){readerWarning('This book is on another computer. Its text can only be exported from a book on this computer.');return;}
  if(book.pageEditOf){readerWarning('The pages of this book were changed and the changes are not saved yet. Close the book and save them first: the text is saved beside the book.');return;}
  const {first,last}=visiblePageRange(),from=exportLabel(first),to=exportLabel(last),query='?first='+encodeURIComponent(from)+'&last='+encodeURIComponent(to);
  closeSummaryDialog(true);exportingText=true;const run=++summaryRun;
  try{const plan=await textApi(exportUrl(book,'export-text')+query,{},'The text file could not be named.');if(run!==summaryRun)return;
    if(plan.exists){readerWarning('The text file already exists: '+plan.name);return;}
    {const now=visiblePageRange();if(exportLabel(now.first)!==from||exportLabel(now.last)!==to){readerWarning('The page changed. Choose Export Text again.');return;}}   // (the name was asked for the page that was on screen; the text is of the page on screen when it is read, the next line)
    readerWarning('Reading the text…',true);const source=await summarySource('page',run);if(run!==summaryRun)return;
    if(!String(source.text||'').trim()){readerWarning(from===to?'There is no text on this page.':'There is no text on these pages.');return;}
    const done=await textApi(exportUrl(book,'export-text'),{method:'POST',body:JSON.stringify({first:from,last:to,text:source.text})},'The text file could not be saved.');if(run!==summaryRun)return;
    hideReaderWarning();if(currentBook?.id===book.id){exportedText=done.files||[];syncExportButton();}toast('Text exported: '+done.name);
  }catch(error){if(run!==summaryRun)return;const message=String(error?.message||'');readerWarning(message==='This book cannot be summarized.'?'The text of this book cannot be exported.':message||'The text could not be exported.');}
  finally{if(run===summaryRun)exportingText=false;}}
// The download button: File Explorer opens on the folder of the book with the newest text file selected. A file that has been deleted meanwhile takes the button away.
async function showExportedText(){showSummaryMenu(false);const book=currentBook;if(!book)return;
  try{await textApi(exportUrl(book,'exported-text/show'),{method:'POST',body:'{}'},'The folder could not be opened.');}
  catch(error){if(error?.status===404){exportedText=[];syncExportButton();readerWarning('The exported text file is no longer there.');}else readerWarning(error?.message||'The folder could not be opened.');}}
$('reader-export-open').onclick=event=>{event.stopPropagation();void showExportedText();};
$('reader-info-menu').querySelector('[data-export]').onclick=event=>{event.stopPropagation();void exportText();};
document.addEventListener('pointerdown',event=>{if(summaryMenuOpen()&&!event.target.closest?.('.reader-title-row'))showSummaryMenu(false);});
$('summary-close').onclick=$('summary-done').onclick=()=>closeSummaryDialog();
$('summary-backdrop').addEventListener('click',event=>{if(event.target===event.currentTarget)closeSummaryDialog();});
// The speaker button of the pop-up: the pop-up closes and the voice reads the summary (a chapter's or a section's with its pages following along).
$('summary-voice').onclick=()=>{const summary=summaryCurrent;closeSummaryDialog(true);if(!summary?.text)return;stopVoice(true);void startVoice({summary});};
$('summary-copy').onclick=()=>{const text=$('summary-body').dataset.text||'';if(!text)return;navigator.clipboard?.writeText(text).then(()=>toast('Summary copied.')).catch(()=>toast('The summary could not be copied.'));};
// ---------------------------------------------------------------------------------------------------
// The voice reader: the speaker button at the bottom left. It reads the page on screen aloud (both pages of a
// two-page layout; the panel on screen in an Animation Mode), from left to right and top to bottom — from right to
// left in the Manga layouts — and when the page is done, or the person turns to another, it goes on with the next.
// The words come from the page as the summaries' do (a PDF's text layer, an EPUB's document, the text recognizer
// for comics and scans, panel by panel in reading order). The voice is Piper, running on this computer once its
// voices are downloaded (Settings > Application); until then the computer's own voices read.
// The speaker button at the bottom left: a click starts reading what is on screen aloud; a click while it reads
// pauses it; a click while it is paused goes on from the beginning of the sentence that was cut off (the
// sentences are kept, and only a sentence said to its end counts as said). Holding the button for three seconds
// stops the reading altogether and forgets where it was. The button reads a summary too (the speaker button of
// the summary pop-up): a chapter's or a section's summary is read sentence by sentence with the page it tells of
// on screen — before the page turns the voice waits ten seconds, then turns the page and goes on.
let voiceOn=false,voicePaused=false,voicePlan=null,voiceRun=0,voiceAudio=null,voiceStatus=null,voiceViewTimer=0,voiceEndTimer=0,voiceWaiting=null,voiceHoldTimer=0,voiceHeld=false;
const VOICE_VIEW_SETTLE_MS=350,VOICE_END_WAIT_MS=2500,VOICE_HOLD_MS=3000,VOICE_TURN_PAUSE_MS=10000;
function syncVoiceButton(){const button=$('reader-voice');if(!button)return;button.hidden=!SUMMARIES_LOCAL||!currentBook;button.setAttribute('aria-pressed',voiceOn?'true':'false');button.classList.toggle('paused',voiceOn&&voicePaused);if(!voiceOn)button.classList.remove('speaking','working');button.title=button.ariaLabel=!voiceOn?'Read This Page Aloud':voicePaused?'Resume Reading Aloud (hold for 3 seconds to stop)':'Pause Reading Aloud (hold for 3 seconds to stop)';}
async function refreshVoiceStatus(){try{voiceStatus=await summaryApi('/api/voice/status');}catch{voiceStatus=null;}return voiceStatus;}
// A click: start, pause, or resume. The click that ends a three-second hold does nothing more (the hold has stopped the voice).
function toggleVoice(){if(voiceHeld){voiceHeld=false;return;}if(!voiceOn)void startVoice();else if(voicePaused)resumeVoice();else pauseVoice();}
function holdVoiceStart(event){if(event.button!==undefined&&event.button!==0)return;clearTimeout(voiceHoldTimer);voiceHoldTimer=0;voiceHeld=false;if(!voiceOn)return;$('reader-voice').classList.add('holding');voiceHoldTimer=setTimeout(()=>{voiceHoldTimer=0;voiceHeld=true;$('reader-voice').classList.remove('holding');stopVoice();toast('Reading aloud stopped.');},VOICE_HOLD_MS);}
function holdVoiceEnd(event){clearTimeout(voiceHoldTimer);voiceHoldTimer=0;$('reader-voice')?.classList.remove('holding');if(event&&event.type!=='pointerup')voiceHeld=false;}   // (no click follows a pointer that left the button)
async function startVoice(options={}){if(!currentBook||!bookLoaded||voiceOn)return;voiceOn=true;voicePaused=false;voicePlan=null;syncVoiceButton();$('reader-voice').classList.add('working');await refreshVoiceStatus();if(!voiceOn)return;
  if(voiceStatus?.engine!=='piper'){const voices=await systemVoices();if(!voiceOn)return;if(!voices.length){stopVoice();toast('No voice is available on this computer. Download Voices in Settings > Application.');return;}toast('Reading aloud with a voice of this computer. Download Voices in Settings > Application for a better one.');}
  if(options.summary)readSummary(options.summary);else void readCurrentView();}
// Paused: the sound stops at once; the plan keeps the sentence that was cut off, to be said again from its start, and
// notes what was on screen, so that a page turned by hand in the meantime is read instead when the voice goes on.
function pauseVoice(){if(!voiceOn||voicePaused)return;voicePaused=true;voiceRun++;if(voicePlan)voicePlan.pausedAt=voiceViewKey();clearTimeout(voiceViewTimer);voiceViewTimer=0;clearTimeout(voiceEndTimer);voiceEndTimer=0;cancelVoiceWait();silence();const button=$('reader-voice');button.classList.remove('speaking','working');syncVoiceButton();showControls();}
// Resumed: from the sentence that was cut off — or, when the page was turned while the voice was paused, from the
// start of the page now on screen (a paused summary is then left behind: the voice is back to reading the book).
// After a stop (a hold of the button, or a summary read to its end) the next click reads the page on screen too.
function resumeVoice(){if(!voiceOn||!voicePaused)return;voicePaused=false;syncVoiceButton();const plan=voicePlan;if(!plan||plan.pausedAt!==voiceViewKey()){voicePlan=null;void readCurrentView();}else void speakPlan(++voiceRun);}
function silence(){if(voiceAudio){try{voiceAudio.pause();}catch{}voiceAudio=null;}try{window.speechSynthesis?.cancel();}catch{}}
function stopVoice(quiet=false){const was=voiceOn;voiceOn=false;voicePaused=false;voicePlan=null;voiceRun++;clearTimeout(voiceViewTimer);voiceViewTimer=0;clearTimeout(voiceEndTimer);voiceEndTimer=0;cancelVoiceWait();holdVoiceEnd();silence();const button=$('reader-voice');if(button){button.classList.remove('speaking','working','paused');syncVoiceButton();}if(was&&!quiet)showControls();syncNextBookButton();}
// What is on screen, as a key: the page (and the panel, in an Animation Mode) of a PDF or a comic, the place in an
// EPUB or a MOBI. The page indicator's words are not it: they change when a PDF's printed page numbers are found.
function voiceViewKey(){if(!currentBook)return '';if(currentBook.format==='PDF'&&pdfDoc)return 'pdf:'+pdfPage+(isAnimation()?'#'+pdfPanelIndex:'')+':'+readerLayout;if(isVisualFormat(currentBook.format)&&comicPages.length)return 'comic:'+comicIndex+(isAnimation()?'#'+comicPanelIndex:'')+':'+readerLayout;if(rendition&&epub){const location=rendition.currentLocation();return 'epub:'+(location?.start?.cfi||'')+'|'+(location?.end?.cfi||'');}if(foliateReader)return 'foliate:'+(foliateReader.lastLocation?.cfi||'');return pageIndicatorText;}
// The page on screen changed (a turn, a panel on, a relocation): the voice starts over with it, once the view has settled.
// Not while it is paused (resuming looks at the page then), and not while it reads a summary (it turns the pages itself).
function voiceViewChanged(text){if(!voiceOn||/Analyzing/.test(text))return;if(voicePaused||voicePlan?.kind==='summary')return;clearTimeout(voiceViewTimer);voiceViewTimer=setTimeout(()=>{voiceViewTimer=0;if(voiceOn&&!voicePaused&&voicePlan?.kind!=='summary'&&voiceViewKey()!==(voicePlan?.key??''))void readCurrentView();},VOICE_VIEW_SETTLE_MS);}
// The page on screen: its sentences, then said one after another.
async function readCurrentView(){const run=++voiceRun,plan=voicePlan={kind:'page',key:voiceViewKey(),chunks:[],at:0};clearTimeout(voiceEndTimer);voiceEndTimer=0;silence();const button=$('reader-voice');button.classList.add('working');button.classList.remove('speaking');
  let text='';try{text=await voiceViewText(run);}catch(error){console.warn('The page could not be read for the voice:',error);}
  if(run!==voiceRun||!voiceOn)return;plan.chunks=speakableChunks(text);button.classList.remove('working');
  if(!plan.chunks.length){voiceAdvance(run);return;}
  void speakPlan(run);}
// A summary: its sentences, each with the page it tells of — for a chapter or a section, the page whose text it
// shares the most words with, never going backwards (voice-plan.js); a page's summary stays on that page.
function readSummary(summary){const run=++voiceRun;silence();const chunks=speakableChunks(String(summary.text||'').replace(/\n+/g,'\n\n')),parts=Array.isArray(summary.parts)?summary.parts:[],synced=(summary.kind==='chapter'||summary.kind==='section')&&parts.length>0,pages=synced?summaryPages(chunks,parts):[],{first,last}=visiblePageRange(),start=pages[0]||0;
  voicePlan={kind:'summary',chunks,at:0,pages,shown:start&&start>=first&&start<=last?start:null};$('reader-voice').classList.remove('working');if(!chunks.length){stopVoice();return;}void speakPlan(run);}
// Says the plan's sentences from where it stands, one after another. A summary's sentence that tells of another
// page than the one the voice turned to last: the voice waits ten seconds, turns to that page, and goes on (the
// first page of a chapter comes up at once). A page said to its end: on to the next page; a summary: the voice stops.
async function speakPlan(run){const plan=voicePlan;if(!plan||run!==voiceRun||!voiceOn)return;const button=$('reader-voice');
  while(plan.at<plan.chunks.length){if(run!==voiceRun)return;
    const page=plan.kind==='summary'?plan.pages[plan.at]:0;
    if(page&&page!==plan.shown){if(plan.shown){button.classList.remove('speaking');if(!(await voiceWait(VOICE_TURN_PAUSE_MS,run)))return;}plan.shown=page;navigateToPage(page);if(!(await voiceWait(VOICE_VIEW_SETTLE_MS,run)))return;}
    button.classList.add('speaking');const said=await speakChunk(plan,run);if(run!==voiceRun||!said)return;plan.at++;}
  button.classList.remove('speaking');if(plan.kind==='page')voiceAdvance(run);else stopVoice();}
// A wait the voice can be paused or stopped out of (then it answers false).
function voiceWait(ms,run){cancelVoiceWait();return new Promise(resolve=>{const timer=setTimeout(()=>{voiceWaiting=null;resolve(run===voiceRun&&voiceOn);},ms);voiceWaiting={timer,resolve};});}
function cancelVoiceWait(){if(!voiceWaiting)return;clearTimeout(voiceWaiting.timer);const {resolve}=voiceWaiting;voiceWaiting=null;resolve(false);}
// On to the next page (or panel): if nothing changes on screen, the book is at its end and the voice stops.
function voiceAdvance(run){if(run!==voiceRun||!voiceOn)return;if($('reader-next').disabled){stopVoice();toast('The end of the book.');return;}const before=voiceViewKey();navigatePage(1);clearTimeout(voiceEndTimer);voiceEndTimer=setTimeout(()=>{voiceEndTimer=0;if(voiceOn&&run===voiceRun&&voiceViewKey()===before){stopVoice();toast('The end of the book.');}},VOICE_END_WAIT_MS);}
// One sentence: Piper, in the main process (the next sentence is asked for while this one plays; a sentence's
// sound is kept with the plan, so a sentence cut off by a pause plays again at once), or the computer's own voices.
async function speakChunk(plan,run){const index=plan.at,text=plan.chunks[index];
  if(voiceStatus?.engine==='piper'){let blob;try{blob=await voiceClip(plan,index);}catch(error){if(run!==voiceRun)return false;if(error.code==='NO_VOICES'){voiceStatus={...(voiceStatus||{}),engine:'system'};return speakChunk(plan,run);}toast('Reading aloud stopped: '+error.message);stopVoice();return false;}
    if(run!==voiceRun)return false;if(index+1<plan.chunks.length)voiceClip(plan,index+1).catch(()=>{});return playClip(blob,run);}
  return speakWithSystem(text,run);}
function voiceClip(plan,index){plan.clips??=new Map();if(!plan.clips.has(index)){const promise=fetch('/api/voice/say',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text:plan.chunks[index]})}).then(async response=>{if(!response.ok){const body=await response.json().catch(()=>({}));throw Object.assign(new Error(body.error||'The sentence could not be spoken.'),{code:body.code});}return response.blob();});promise.catch(()=>{if(plan.clips.get(index)===promise)plan.clips.delete(index);});plan.clips.set(index,promise);}return plan.clips.get(index);}
function playClip(blob,run){return new Promise(resolve=>{const url=URL.createObjectURL(blob),audio=new Audio(url);voiceAudio=audio;let settled=false;const finish=ok=>{if(settled)return;settled=true;URL.revokeObjectURL(url);if(voiceAudio===audio)voiceAudio=null;resolve(ok);};audio.onended=()=>finish(run===voiceRun);audio.onerror=()=>finish(false);audio.onpause=()=>{if(run!==voiceRun)finish(false);};audio.play().catch(()=>finish(false));});}
// The computer's own voices (the Web Speech API: on Windows, the voices under Settings > Time & Language > Speech).
async function systemVoices(){if(!window.speechSynthesis)return[];let voices=speechSynthesis.getVoices();if(voices.length)return voices;await new Promise(resolve=>{const done=()=>{speechSynthesis.removeEventListener('voiceschanged',done);resolve();};speechSynthesis.addEventListener('voiceschanged',done);setTimeout(done,1200);});return speechSynthesis.getVoices();}
async function speakWithSystem(text,run){const voices=await systemVoices();if(run!==voiceRun)return false;if(!voices.length){stopVoice();toast('No voice is available on this computer. Download Voices in Settings > Application.');return false;}
  const preferred=voices.find(voice=>/^en/i.test(voice.lang)&&/natural|zira|david|mark|aria|jenny/i.test(voice.name))||voices.find(voice=>/^en/i.test(voice.lang))||voices[0],rate=Number(voiceStatus?.settings?.rate)||1;
  return new Promise(resolve=>{const utterance=new SpeechSynthesisUtterance(text);utterance.voice=preferred;utterance.lang=preferred.lang||'en-US';utterance.rate=rate;utterance.onend=()=>resolve(run===voiceRun);utterance.onerror=event=>{if(event.error!=='interrupted'&&event.error!=='canceled'&&run===voiceRun){toast('Reading aloud stopped: '+event.error);stopVoice();}resolve(false);};speechSynthesis.speak(utterance);});}
// The words on screen, in reading order.
const scaleBox=(box,k)=>({x:box.x*k,y:box.y*k,w:box.w*k,h:box.h*k});
function loadImage(url){return new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(new Error('The page image could not be loaded.'));image.src=url;});}
// ---- Colouring black-and-white comics (1.8.82) ----
// When a comic opens (an archive of pictures, a PDF, a picture), its middle four pages are looked at (colorize.js): two or more black and white, and
// the book is black and white. Such a book is coloured as it is read, unless its paintbrush (the button left of "Show contents") is off: the page on
// screen first, then the two after it and the two before. A page is painted by the model in the main process (colorizer.cjs; a page scaled to the
// model's working size goes there as a JPEG, the painting comes back as a PNG), and the painting is laid over the page at full size in a worker
// (colorize-worker.js), with the balloons and caption boxes left black and white and the colours drawn toward the cover's. The coloured page is
// shown in the page's place; the five around the one on screen are kept here, ten a book on disk by the main process. The paintbrush's choice is
// kept with the book (for the profile, and with the host).
let colorWorker=null,colorJobId=0;const colorJobs=new Map();
function colorJob(message,transfer=[]){if(!colorWorker){try{colorWorker=new Worker(new URL('./colorize-worker.js',import.meta.url),{type:'module'});colorWorker.onmessage=event=>{const job=colorJobs.get(event.data?.id);if(!job)return;colorJobs.delete(event.data.id);if(event.data.error)job.reject(new Error(event.data.error));else job.resolve(event.data);};colorWorker.onerror=()=>{for(const job of colorJobs.values())job.reject(new Error('The colouring worker failed.'));colorJobs.clear();colorWorker?.terminate();colorWorker=null;};}catch(error){return Promise.reject(error);}}
  const id=++colorJobId;return new Promise((resolve,reject)=>{colorJobs.set(id,{resolve,reject});colorWorker.postMessage({id,gpu:gpuPreferred(),...message},transfer);});}
const MONO_VERSION=1;
const colorState={mono:null,checking:null,cover:null,coverWork:null,urls:new Map(),pending:new Map(),withBalloons:new Set(),token:0,pdfToken:0,pdfPainted:new Set(),unavailable:'',painting:0};   // (withBalloons: the pages coloured with their balloons known; pdfPainted: the PDF pages whose painting was made ahead)
function resetColorState(){for(const url of colorState.urls.values())URL.revokeObjectURL(url);colorState.urls.clear();colorState.pending.clear();colorState.withBalloons.clear();colorState.pdfPainted.clear();colorState.pdfToken++;colorState.mono=null;colorState.checking=null;colorState.cover=null;colorState.coverWork=null;colorState.token++;colorState.unavailable='';syncColorButton();}
// Whether the book on screen is to be coloured: its paintbrush when it was ever turned (kept with the book: true or false), else the library's setting (Settings > Library > Automatically colour black-and-white books, 1.8.87).
function colorWanted(){return currentBook?.colorize===true||(currentBook?.colorize!==false&&autoColorizePreferred());}
// Whether the book on screen is coloured: a black-and-white book whose colouring is wanted.
function colorEnabled(){return !headless&&colorState.mono===true&&colorWanted();}
/* (2.0.4) A book that was colored whole has two faces: the colored copy ("… (in colour).cbz") and the book it was made from. The paintbrush shows for both and switches between them, at the page that is open. */
let colorTwin=null;
const isColoredCopy=book=>/ \(in colour(?: \d+)?\)\.[a-z0-9]+$/i.test(String(book?.filename||''));
const colorTwinFor=book=>book&&colorTwin&&(colorTwin.plain?.id===book.id||colorTwin.colored?.id===book.id)?colorTwin:null;
async function findColorTwin(generation){const book=currentBook;if(!book||headless)return;if(colorTwinFor(book)){syncColorButton();return;}colorTwin=null;syncColorButton();if(!(isVisualFormat(book.format)||book.format==='PDF'))return;
  try{const response=await fetch('/api/book/'+book.id+'/color-twin');if(!response.ok||generation!==readerGeneration||currentBook?.id!==book.id)return;const found=await response.json();if(generation!==readerGeneration||currentBook?.id!==book.id)return;
    if(found?.plain?.id)colorTwin={plain:found.plain,colored:currentBook};else if(found?.colored?.id)colorTwin={plain:currentBook,colored:found.colored};else return;syncColorButton();}catch(error){console.warn('The other face of this book could not be asked for:',error);}}
/* What was read in one face is the other face's page too (main.cjs keeps both; here the card of the colored copy, the face the library lists, hears of it). */
function mirrorColorTwinProgress(book){const twin=colorTwin;if(!twin||!book?.id||!book.progress)return;const other=twin.plain?.id===book.id?twin.colored:twin.colored?.id===book.id?twin.plain:null;if(!other)return;other.progress={...book.progress,scene:0,locator:null};other.status=book.status;if(other===twin.colored)window.dispatchEvent(new CustomEvent('leaf-progress',{detail:other}));}
let colorSwitching=false;
async function switchColorTwin(twin){const from=currentBook,generation=readerGeneration,toPlain=twin.colored?.id===from.id,target=toPlain?twin.plain:twin.colored;if(!target||colorSwitching)return;
  const page=Math.max(1,Number(bookLoaded?readerScrubCurrent:from.progress?.page)||1),total=Math.max(1,Number(readerPageCount)||Number(from.pageCount)||1);colorSwitching=true;
  try{
    if(toPlain){target.colorize=false;target.colorizeAt=Date.now();try{await fetch('/api/book/'+target.id+'/colorize',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({colorize:false,at:target.colorizeAt})});}catch{}}   /* (the book itself is shown as it is: its pages are not colored one by one while the colored copy is a click away) */
    if(generation!==readerGeneration||currentBook!==from)return;   /* (the reader was closed, or another book opened, meanwhile) */
    colorTwin={plain:toPlain?target:twin.plain,colored:toPlain?from:target};
    rotatingBook=true;try{await openReader({...target,progress:{...(target.progress||{}),page,value:Math.min(1,page/total),updatedAt:Date.now()}},{atPage:page});}finally{rotatingBook=false;}   /* (like a turned book: the same book goes on, it is not closed and opened) */
  }finally{colorSwitching=false;}}
function syncColorButton(){const button=$('reader-colorize');if(!button)return;const twin=colorTwinFor(currentBook),show=Boolean(twin)||(colorState.mono===true&&(isVisualFormat(currentBook?.format)||currentBook?.format==='PDF'));button.hidden=!show;if(!show)return;const on=twin?twin.colored?.id===currentBook?.id:colorWanted();button.setAttribute('aria-pressed',on?'true':'false');button.classList.toggle('is-on',on);button.title=colorState.unavailable&&!twin?'Colorization is off: '+colorState.unavailable:on?'Colorization is on (click to see the book in black and white).':'Colorization is off (click to color the book).';}
// The page as the comic shows it: the coloured one when it is there and the paintbrush is on, else the page itself.
function comicPageUrl(index){return colorEnabled()&&colorState.urls.get(index)||comicUrls[index];}
// A page of the book as a Blob: a comic page's file at its own size; a PDF page drawn `width` pixels wide (1600 when no width is given).
async function pageBlobForColor(number,width=0){
  if(pdfDoc){const page=await pdfDoc.getPage(number),base=page.getViewport({scale:1}),canvas=await renderPdfPageCanvas(page,(width||1600)/base.width);try{page.cleanup();}catch{}try{return await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('The page could not be drawn.')),'image/png'));}finally{canvas.width=canvas.height=1;}}
  return comicRecordBlob(comicPages[number-1]);}
// Is the book black and white? Its middle four pages, looked at once per book (the verdict is kept with the book's other findings).
async function detectMonochromeBook(generation){
  if(colorState.checking)return colorState.checking;const book=currentBook;if(!book||!(isVisualFormat(book.format)||book.format==='PDF'))return;
  const total=pdfDoc?pdfDoc.numPages:comicPages.length,key=book.id?readerCacheKey('mono',book):null;
  colorState.checking=(async()=>{let saved=key?await getReaderCache(key):undefined;if(generation!==readerGeneration)return;const usable=value=>Boolean(value&&value.version===MONO_VERSION&&value.pages===total&&Array.isArray(value.verdicts));if(!usable(saved)&&book.remote){const got=await hostFinding('mono');if(generation!==readerGeneration)return;if(usable(got)){saved=got;if(key)setReaderCache(key,got);}}let verdicts=usable(saved)?saved.verdicts:null;
    if(!verdicts){verdicts=[];for(const number of middlePages(total)){try{const blob=await pageBlobForColor(number,320);if(generation!==readerGeneration)return;const {result}=await colorJob({kind:'mono',blob});verdicts.push(result.mono);}catch(error){console.warn('Page '+number+' could not be looked at for colour:',error);verdicts.push(null);}}
      if(generation!==readerGeneration)return;if(key&&verdicts.some(v=>typeof v==='boolean'))keepFinding(key,{version:MONO_VERSION,pages:total,verdicts});}
    colorState.mono=bookIsMonochrome(verdicts);syncColorButton();
    if(colorState.mono&&colorEnabled()){if(pdfDoc)refreshPdfColor();else void ensureColorWindow();}})().catch(error=>console.warn('The book could not be looked at for colour:',error)).finally(()=>{colorState.checking=null;});
  return colorState.checking;}
// The colours of the cover (the first page): its chroma, for the pages to be drawn toward; a black-and-white cover is painted by the model first, and that guess is the reference.
function coverReference(generation){if(colorState.coverWork)return colorState.coverWork;colorState.coverWork=(async()=>{try{const blob=await pageBlobForColor(1,480);if(generation!==readerGeneration)return null;let {result}=await colorJob({kind:'cover',blob});
    if(result.mono){const painted=await paintPage(blob,'cover',generation);if(!painted||generation!==readerGeneration)return null;({result}=await colorJob({kind:'cover',blob:painted}));result.guessed=true;}
    colorState.cover=result;return result;}catch(error){console.warn('The cover could not be read for its colours:',error);colorState.cover={mono:true};return colorState.cover;}})();return colorState.coverWork;}
// A page painted by the model: the page scaled to the working size goes to the main process as a JPEG, the painting (a PNG of that size) comes back. Null when the model is not there (the paintbrush then says so).
async function paintPage(blob,pageKey,generation){if(colorState.unavailable||!currentBook)return null;
  const bitmap=await createImageBitmap(blob),size=workingSize(bitmap.width,bitmap.height);bitmap.close();const {result:scaled}=await colorJob({kind:'scale',blob,width:size.width,height:size.height});if(generation!==readerGeneration)return null;
  colorState.painting++;try{const response=await fetch('/api/book/'+encodeURIComponent(currentBook.id)+'/colorize-page?page='+encodeURIComponent(pageKey)+(headless?'&bg=1':''),{method:'POST',headers:{'Content-Type':'image/jpeg'},body:scaled});
    if(!response.ok){let message='The page could not be colored.';try{message=(await response.json()).error||message;}catch{}if(response.status===409||response.status===403){if(!colorState.unavailable)toast('This black-and-white comic is not colored: '+message+' (Settings > Application > Colorization.)');colorState.unavailable=message;syncColorButton();return null;}throw new Error(message);}
    return await response.blob();}finally{colorState.painting--;}}
// The balloons of a comic page to leave black and white, when they are known: read for an Animation Mode or for reading aloud, now or in an
// earlier session (the kept record), in the page's own pixels. The model leaves balloons white of its own; this makes sure of their paper. (The
// pockets of lettering the panel detector finds are not used — on a screentoned page they are everywhere; see keepBoxes.)
async function colorKeepBoxes(index){let record=comicBalloonReady.get(index);if(!record){const key=comicPageKey('balloons',index);if(key){try{record=unpackBalloons(await getReaderCache(key));}catch{record=null;}if(record)comicBalloonReady.set(index,record);}}
  if(!record?.balloons?.length)return null;const boxes=keepBoxes(record);return boxes.length?{width:record.width,height:record.height,boxes}:null;}
// A comic page coloured: painted, then the painting laid over the page (with the cover's colours), and shown if it is on screen. `again`: coloured
// once more (its balloons known now), the earlier colouring shown until this one is ready.
async function colorizeComicPage(index,generation,again=false){if(!again&&colorState.urls.has(index))return colorState.urls.get(index);if(colorState.pending.has(index))return colorState.pending.get(index);
  const pageKey=comicPages[index]?.name||String(index),keptUrl='/api/book/'+encodeURIComponent(currentBook?.id||'')+'/colorized-page?page='+encodeURIComponent(pageKey);
  const work=(async()=>{if(!again){const kept=await fetch(keptUrl).then(response=>response.ok?response.blob():null).catch(()=>null);if(generation!==readerGeneration)return null;if(kept){const url=URL.createObjectURL(kept);colorState.urls.set(index,url);if(colorEnabled()&&pageOnScreen(index))refreshComicPage();return url;}}   // (the page as it was coloured before, kept by the program: nothing is made again, 1.8.87)
    const blob=await comicRecordBlob(comicPages[index]);const {result:look}=await colorJob({kind:'mono',blob});if(generation!==readerGeneration)return null;if(!look.mono){colorState.urls.set(index,null);return null;}   // (a page in colour already — the cover, an insert — is shown as it is)
    const cover=colorState.cover||await coverReference(generation);if(generation!==readerGeneration)return null;const painted=await paintPage(blob,pageKey,generation);if(!painted||generation!==readerGeneration)return null;
    const keep=await colorKeepBoxes(index);if(generation!==readerGeneration)return null;const {result}=await colorJob({kind:'apply',blob,color:painted,keep,cover,strength:0.5});if(generation!==readerGeneration)return null;if(keep)colorState.withBalloons.add(index);else colorState.withBalloons.delete(index);
    fetch(keptUrl,{method:'POST',headers:{'Content-Type':result.type||'image/webp'},body:result}).catch(()=>{});   // (kept for the next opening of the book)
    const url=URL.createObjectURL(result),old=colorState.urls.get(index);colorState.urls.set(index,url);if(old)URL.revokeObjectURL(old);if(colorEnabled()&&pageOnScreen(index))refreshComicPage();return url;})();
  colorState.pending.set(index,work);try{return await work;}finally{if(colorState.pending.get(index)===work)colorState.pending.delete(index);}}
// A page coloured before its balloons were read, coloured again now that they are (their paper made sure of) — when it is still among the coloured pages.
function recolorComicPage(index,record){if(!colorEnabled()||!colorState.urls.get(index)||colorState.pending.has(index)||colorState.withBalloons.has(index)||!record?.balloons?.some(balloon=>balloon?.shape))return;colorizeComicPage(index,readerGeneration,true).catch(error=>console.warn('Page '+(index+1)+' could not be coloured again with its balloons:',error));}
function pageOnScreen(index){if(isAnimation())return index===comicIndex;return pageGroup(comicPages.length,comicIndex+1).includes(index+1);}
function refreshComicPage(){if(!comicPages.length)return;if(isAnimation()){const image=$('viewer').querySelector('.comic-panel-image');if(image)image.src=comicPageUrl(comicIndex);return;}for(const image of $('viewer').querySelectorAll('.comic-page')){const number=Number((image.alt||'').replace(/\D+/g,''));if(number)image.src=comicPageUrl(number-1);}}
// The pages around the ones on screen coloured in turn (the pages on screen first, then two on, two back, two further on... eight each way: colorWindow); the coloured pages beyond the window let go.
const comicShownIndexes=()=>isAnimation()?[comicIndex]:pageGroup(comicPages.length,comicIndex+1).map(number=>number-1);
async function ensureColorWindow(){if(!colorEnabled()||!comicPages.length||pdfDoc)return;const generation=readerGeneration,token=++colorState.token,wanted=colorWindow(comicShownIndexes(),comicPages.length);
  for(const [index,url] of [...colorState.urls])if(!wanted.includes(index)){URL.revokeObjectURL(url);colorState.urls.delete(index);colorState.withBalloons.delete(index);}
  for(const index of wanted){if(token!==colorState.token||generation!==readerGeneration||!colorEnabled())return;try{await colorizeComicPage(index,generation);}catch(error){console.warn('Page '+(index+1)+' could not be coloured:',error);}}}
// A PDF page drawn (`canvas`): painted and the painting laid over it — as a bitmap for the page cache, or as a Blob (`blob`) for the Animation Mode's page picture. Null when it cannot be.
async function colorizePdfCanvas(canvas,number,generation,{blob:asBlob=false}={}){const cover=colorState.cover||await coverReference(generation);if(generation!==readerGeneration)return null;
  const page=await new Promise((resolve,reject)=>canvas.toBlob(value=>value?resolve(value):reject(new Error('The page could not be drawn.')),'image/png')),{result:look}=await colorJob({kind:'mono',blob:page});if(!look.mono||generation!==readerGeneration)return null;const painted=await paintPage(page,'pdf'+number,generation);if(!painted||generation!==readerGeneration)return null;
  const keep=await pdfColorKeepBoxes(number);if(generation!==readerGeneration)return null;
  const {result}=await colorJob({kind:'apply',blob:page,color:painted,keep,cover,strength:0.5});if(generation!==readerGeneration)return null;return asBlob?result:await createImageBitmap(result);}
// A PDF page's balloons to leave black and white, when they are known (read for an Animation Mode, now or in an earlier session), in the pixels of the drawing they were read from (scaled to the page by the worker).
async function pdfColorKeepBoxes(number){let record=pdfBalloonReady.get(number);if(!record){const key=currentBook?.id?panelCacheKey('balloons',currentBook,'pdf'+number):null;if(key){try{record=unpackBalloons(await getReaderCache(key));}catch{record=null;}if(record)pdfBalloonReady.set(number,record);}}
  if(!record?.balloons?.length)return null;const boxes=keepBoxes(record);return boxes.length?{width:record.width,height:record.height,boxes}:null;}
// The PDF pages within the colouring's window: the pages on screen, then eight on and eight back (colorWindow), as page numbers.
function pdfColorPages(){if(!pdfDoc)return[];const shown=isAnimation()||pdfContinuous?[pdfPage]:pageGroup(pdfDoc.numPages,pdfPage);return colorWindow(shown.map(number=>number-1),pdfDoc.numPages).map(index=>index+1);}
// The paintings of the pages within the window made ahead, in the window's order (the pages on screen, two on, two back...): the model's work is done and kept (on disk, by the program or the host)
// before the page is drawn, so that a page coming within reach of the drawing (paintPdfBitmap, loadPdfPanelPage: the composite) is coloured at once. A page that is in colour itself is left alone.
async function ensurePdfColorWindow(){if(!colorEnabled()||!pdfDoc||pdfContinuous)return;const generation=readerGeneration,token=++colorState.pdfToken,wanted=pdfColorPages();
  for(const number of wanted){if(token!==colorState.pdfToken||generation!==readerGeneration||!colorEnabled())return;if(colorState.pdfPainted.has(number))continue;
    try{const blob=await pageBlobForColor(number,900);if(generation!==readerGeneration||token!==colorState.pdfToken)return;const {result:look}=await colorJob({kind:'mono',blob});if(generation!==readerGeneration||token!==colorState.pdfToken)return;if(!look.mono){colorState.pdfPainted.add(number);continue;}const painted=await paintPage(blob,'pdf'+number,generation);if(painted)colorState.pdfPainted.add(number);}
    catch(error){console.warn('Page '+number+' could not be painted ahead:',error);}}}
// A PDF shown afresh (the paintbrush turned): the drawn pages let go, the page on screen drawn again.
function refreshPdfColor(){if(!pdfDoc||pdfContinuous)return;for(const entry of pdfPageBitmaps.values())entry.bitmap.close();pdfPageBitmaps.clear();pdfPrefetching.clear();for(const url of pdfPanelUrls.values())URL.revokeObjectURL(url);pdfPanelUrls.clear();pdfPanelCache.clear();$('viewer').dataset.page='';if(isAnimation())renderPdfPanelPage(pdfPage);else showPdfPage(pdfPage);}
// The paintbrush: the colouring turned on or off for this book, kept with it (for the profile, and with the host).
function toggleColorize(){if(!currentBook)return;const twin=colorTwinFor(currentBook);if(twin){if(colorSwitching||(!bookLoaded&&!bookFailed)||inkDialogOpen())return;if(hasMarkup()){toast('Save or take away the pen markings or turned pages before switching between the colored and the black-and-white book.');return;}void switchColorTwin(twin);return;}if(colorState.mono!==true)return;const on=!colorWanted();currentBook.colorize=on;currentBook.colorizeAt=Date.now();syncColorButton();   // (the choice is kept with this book, whatever the library's setting)
  fetch('/api/book/'+currentBook.id+'/colorize',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({colorize:on,at:currentBook.colorizeAt})}).then(response=>response.ok?response.json():Promise.reject()).then(book=>window.dispatchEvent(new CustomEvent('leaf-colorize',{detail:book}))).catch(()=>{});
  if(pdfDoc)refreshPdfColor();else{refreshComicPage();if(on)void ensureColorWindow();}}
$('reader-colorize').onclick=toggleColorize;
// ---- Findings shared between computers (1.8.84) ----
// What this window finds out about a book of this computer's own — the records it keeps in its cache: the panels and balloons of a comic's pages, a contents page and its chapters,
// a PDF's page numbering, the text of the pages for searching, whether the book is black and white — is told to the program (POST /api/findings; keepFinding), which keeps it for
// the computers connected to this one. For a book of the host (currentBook.remote) the host is asked for a finding before it is worked out here (hostFinding: GET /api/book/<id>/finding,
// which the program answers from its downloaded folder or asks the host, waiting while the host works it out); a host that cannot be reached, or that does not hand findings out,
// leaves the work to this window, as a book of this computer's own has it (a downloaded copy included). The colouring of a page goes the same way, in paintPage: the program sends
// the page to the host's model and keeps the painting, or paints it here.
const FINDING_KINDS=new Set(['panels','balloons','pdf-index','comic-index','pdf-pages','pdf-text','comic-text','mono','puzzle']);
const PAGE_WAIT_MS=45000,WHOLE_BOOK_WAIT_MS=4*60*1000;   // (how long a page's finding, and a whole book's, is waited for from the host — a contents page is read from up to thirty-five pages)
const findingAborts=new Set();
function keepFinding(key,value){setReaderCache(key,value);publishFinding(key,value);}
function publishFinding(key,value){const [kind,id]=String(key).split(':');if(!FINDING_KINDS.has(kind)||!currentBook||currentBook.remote||!id||id!==String(currentBook.id))return;try{fetch('/api/findings',{method:'POST',headers:{'Content-Type':'application/x-leaf-finding'},body:JSON.stringify({key,value})}).catch(()=>{});}catch{}}
async function hostFinding(kind,page=null,{wait=WHOLE_BOOK_WAIT_MS}={}){const book=currentBook;if(!book?.remote||!book.id)return null;const generation=readerGeneration,control=new AbortController();findingAborts.add(control);
  try{const response=await fetch('/api/book/'+encodeURIComponent(book.id)+'/finding?kind='+encodeURIComponent(kind)+(page===null||page===undefined?'':'&page='+encodeURIComponent(page))+'&wait='+wait,{signal:control.signal});if(generation!==readerGeneration||response.status!==200)return null;const body=await response.json();return body&&typeof body==='object'&&'value' in body?body.value:null;}
  catch{return null;}finally{findingAborts.delete(control);}}
// ---- Puzzle books (1.8.89, puzzles.js) ----
// A book with its answers at the back (a last chapter called Solutions or Answers, or the word on page after page among the last sixteen) is a puzzle book. When one opens, its solutions are
// matched to its puzzles (the `puzzle` finding: worked out here, or by the host for a book of its library, and kept for good — the cache stays when the book closes, until Settings empties
// the caches), each as a record of its own, "Solution 1", "Solution 2"…, and the book is shown in the "Puzzle Book" layout unless a layout was chosen for it: the page on the left, the
// page with its solution on the right under a black cover, which "Reveal Solution" lifts and "Hide Page" lowers again.
const PUZZLE_READ_WIDTH=1000,PUZZLE_SOLUTIONS_WIDTH=1400,PUZZLE_HOST_ROUNDS=5;   // (the puzzle pages drawn 1000 pixels wide for their badges, the solutions 1400 for their small print)
let puzzleState={checking:null,result:null,map:{},status:'',revealed:false,shownFor:0,looked:false,drawn:null,primed:false};
function resetPuzzleState(){puzzleState={checking:null,result:null,map:{},status:'',revealed:false,shownFor:0,looked:false,drawn:null,primed:false};syncPuzzleOption();}
// The finding kept for a book is read before its first spread is drawn (1.9.14): a book that opens in the Puzzle Book layout knows the page of every solution at once, and the page with the solution is drawn
// beside the page in the same pass. `looked`: the book has been looked at (the finding, or the work of finding it, has come); until then "no page with the solution" is not said.
function puzzleCacheRead(book){return book?.id&&isPuzzleLayout()&&!headless?getReaderCache(readerCacheKey('puzzle',book)).catch(()=>undefined):null;}
async function primePuzzleState(read,generation){
  if(!read)return;let saved;try{saved=await read;}catch{return;}if(generation!==readerGeneration||!saved)return;
  if(!findingStands(saved,pdfDoc?pdfDoc.numPages:comicPages.length)||saved.puzzle!==true)return;
  puzzleState.result=saved;puzzleState.map=saved.map||{};puzzleState.looked=true;puzzleState.primed=true;syncPuzzleOption();}
// Whether what the right-hand side of the spread says has changed since the spread was drawn (a finding that brings the map the spread was drawn with changes nothing: it is not drawn again).
function puzzlePlanChanged(before){const page=pdfDoc?pdfPage:comicIndex+1;if(!before||before.page!==page)return true;const now=puzzlePlanFor(page);return now.solution!==before.solution||now.note!==before.note;}
// The page drawn about `width` pixels wide as a canvas: a PDF page rendered, a comic page decoded.
async function puzzlePageCanvas(number,width=PUZZLE_READ_WIDTH){
  if(pdfDoc){const page=await pdfDoc.getPage(number),base=Math.max(1,page.view[2]-page.view[0]),canvas=await renderPdfPageCanvas(page,Math.min(4,Math.max(0.3,width/base)));page.cleanup();return canvas;}
  const record=comicPages[number-1];if(!record)throw new Error('The book has no page '+number+'.');const blob=await comicRecordBlob(record),bitmap=await createImageBitmap(blob);
  try{const k=Math.min(1,width/Math.max(1,bitmap.width)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*k));canvas.height=Math.max(1,Math.round(bitmap.height*k));const ctx=canvas.getContext('2d',{willReadFrequently:!gpuPreferred()});ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);return canvas;}finally{bitmap.close();}}
// A PDF page's own text as lines with boxes (as the recognizer gives them), from pdf.js's text items: items on one height make a line, each item's words share its width.
function linesFromTextItems(items,viewport){
  const words=[];for(const item of items||[]){const text=String(item.str||'').trim();if(!text||!Array.isArray(item.transform))continue;const height=Math.max(1,Math.abs(item.transform[3])||item.height||10),x=item.transform[4],top=viewport.height-item.transform[5]-height,width=Math.max(1,item.width||text.length*height*0.5),parts=text.split(/\s+/).filter(Boolean),span=width/text.length;let at=x;
    for(const part of parts){words.push({text:part,box:{x0:at,y0:top,x1:at+part.length*span,y1:top+height}});at+=(part.length+1)*span;}}
  words.sort((a,b)=>(a.box.y0-b.box.y0)||(a.box.x0-b.box.x0));const lines=[];
  for(const word of words){const last=lines[lines.length-1];if(last&&Math.abs(word.box.y0-last.box.y0)<=(last.box.y1-last.box.y0)*0.5&&word.box.x0>=last.box.x0-5){last.words.push(word);last.box.x1=Math.max(last.box.x1,word.box.x1);last.box.y1=Math.max(last.box.y1,word.box.y1);}else lines.push({words:[word],box:{...word.box}});}
  for(const line of lines)line.words.sort((a,b)=>a.box.x0-b.box.x0);return lines;}
// The lines of a PDF page's own text (its text layer) when it holds `least` words or more; null when it does not, or the book is not a PDF.
async function puzzleTextLines(number,least){
  if(!pdfDoc)return null;try{const page=await pdfDoc.getPage(number),content=await page.getTextContent(),viewport=page.getViewport({scale:1}),lines=linesFromTextItems(content.items,viewport);page.cleanup();if(lines.reduce((count,line)=>count+line.words.length,0)>=least)return {lines,width:viewport.width};}catch(error){console.warn('The text of page '+number+' could not be read:',error);}return null;}
// The lines of a page's text for the solutions: the PDF's own text when it has one, else the recognizer's (reading the page as prose).
async function puzzlePageLines(number){
  const text=await puzzleTextLines(number,12);if(text)return text;
  const canvas=await puzzlePageCanvas(number,PUZZLE_SOLUTIONS_WIDTH);try{const {lines}=await recognizeCanvas(canvas,{mode:'auto',raw:true,dpi:puzzleDpi(canvas)});return {lines:confidentLines(lines,10),width:canvas.width};}finally{canvas.width=canvas.height=1;}}
const puzzleTextOf=lines=>lines.map(line=>line.words.map(word=>word.text).join(' ')).join('\n');
// The engine is told the size of the page's pixels (a page about 8¼ inches wide, as books are: the dots per inch follow from the width it was drawn at), and words it had next to no confidence in are let go.
const puzzleDpi=canvas=>Math.round(canvas.width/8.25);
const confidentLines=(lines,least)=>lines.map(line=>({...line,words:(line.words||[]).filter(word=>!(Number(word.confidence)<least))})).filter(line=>line.words.length);
// The badges of a puzzle page — "N PUZZLE" — counted and read: {count, reads}. The page's solid black shapes are turned over first (flipDarkBlobs), since the badge's number is white on black;
// a number the page's reading did not give is read again from the badge alone, as digits.
async function puzzlePageBadges(number){
  const canvas=await puzzlePageCanvas(number);
  try{const ctx=canvas.getContext('2d'),image=ctx.getImageData(0,0,canvas.width,canvas.height),gray=toGray(image.data,canvas.width,canvas.height);fromGray(flipDarkBlobs(gray,canvas.width,canvas.height,{radius:Math.max(4,Math.round(canvas.width/150))}),image.data);ctx.putImageData(image,0,0);
    const {lines:read}=await recognizeCanvas(canvas,{mode:'sparse',raw:true,dpi:puzzleDpi(canvas)}),lines=confidentLines(read,10),labels=puzzleLabels(lines.flatMap(line=>line.words),lines),reads=[];
    for(const label of labels){if(Number.isFinite(label.number)){reads.push(label.number);continue;}
      const region=numberRegion(label,canvas.width,canvas.height),crop=document.createElement('canvas');crop.width=Math.max(1,region.w*2);crop.height=Math.max(1,region.h*2);const cc=crop.getContext('2d');cc.imageSmoothingEnabled=true;cc.imageSmoothingQuality='high';cc.drawImage(canvas,region.x,region.y,region.w,region.h,0,0,crop.width,crop.height);
      try{const {lines:digits}=await recognizeCanvas(crop,{mode:'word',digits:true,raw:true}),text=digits.flatMap(line=>line.words).map(word=>word.text).join('').replace(/[^0-9]/g,'');reads.push(/^[0-9]{1,3}$/.test(text)?Number(text):null);}catch{reads.push(null);}finally{crop.width=crop.height=1;}}
    return {count:labels.length,reads};}
  finally{canvas.width=canvas.height=1;}}
// The whole analysis: the section, its entries, the puzzle pages' badges, the matching. `partial` is a record of the work done before the book was closed midway, carried on from; the work
// done is kept as such every few pages (under the finding's key), and what is matched so far is shown at once. Returns the finding's value, or null when the book closed meanwhile.
// Several pages at once (1.8.90): the recognizer has no graphics-card form, but there are as many engines as the processor has cores for (ocr.js poolLimit), so the pages are drawn and
// handed to it `puzzleParallel()` at a time — the pages' drawing, scaling and pixel work go to the graphics card when Settings asks for it — and their results taken in page order.
const puzzleParallel=()=>Math.max(2,Math.min(8,poolLimit()*2));
// Pages `from` to `to` worked by `work(page)`, up to puzzleParallel() in flight, each result given to `take(page, result)` in page order (`result` null when the page failed); stops when `stop()` says so.
async function puzzlePagesInOrder(from,to,work,take,stop){
  const inFlight=new Map();let next=from;
  const launch=()=>{while(next<=to&&inFlight.size<puzzleParallel()){const page=next++;inFlight.set(page,work(page).catch(error=>{console.warn('Page '+page+' could not be read for the puzzles:',error);return null;}));}};
  for(let page=from;page<=to;page++){launch();const result=await inFlight.get(page);inFlight.delete(page);if(stop())return false;await take(page,result);if(stop())return false;}
  return true;}
// Puzzles numbered beyond the pages (1.9.8, puzzles.js). ONE answers page — the 16th before the last page of the book — is looked at: when its numbers run on from one another and are ten or more above the highest page
// number of the book they are the puzzles' numbers (the entries 804, 806, 807… of a book of 328 pages), and then the answers are matched by number: each answers page says which puzzles it answers (the run of its entry
// numbers), each puzzle page's running head says which puzzles it holds ("PUZZLES 21-25"). No badge is read, so a book of hundreds of pages is matched in the time its pages take to read. undefined: not such a
// book (or the headings are not there), the process goes on as it did; null: the book was closed.
async function analyzeNumberedPuzzles(section,total,linesFor,stale){
  const pageCount=Math.max(total,Number(String(readerPageLabel(total)).replace(/[^0-9]/g,''))||0);let sampled;
  try{sampled=await linesFor(samplePage(section,total));}catch(error){console.warn('The answers page that tells how the answers are numbered could not be read:',error);return undefined;}if(stale())return null;
  if(!beyondPages(answerNumberRuns(answerNumbers(sampled.lines)),pageCount))return undefined;
  const before=section.from-1,probe=[];for(let k=1;k<=8;k++){const page=Math.round(1+(before-1)*k/9);if(page>=1&&!probe.includes(page))probe.push(page);}
  let heads=0;puzzleState.status='Looking at the headings of the puzzle pages…';await puzzlePagesInOrder(0,probe.length-1,i=>puzzlePageLines(probe[i]),(i,got)=>{if(got&&headingRange(got.lines))heads++;},stale);if(stale())return null;
  if(heads<Math.ceil(probe.length/3))return undefined;
  puzzleState.status='Reading the numbers of the answers…';const answers=[];
  await puzzlePagesInOrder(section.from,section.to,page=>linesFor(page),(page,got)=>{answers.push({page,numbers:got?answerNumbers(got.lines):[]});},stale);if(stale())return null;
  const ranges=answerPageRanges(answers);if(ranges.length<3)return undefined;
  const raw=[],pointers={};await puzzlePagesInOrder(1,section.from-1,page=>puzzlePageLines(page),(page,got)=>{puzzleState.status='Reading the headings of the puzzle pages (page '+readerPageLabel(page)+')…';raw.push({page,heading:got?headingRange(got.lines):null});if(got){const pointed=solutionPointers(got.lines);if(pointed.length)pointers[page]=pointed;}puzzleMatchingProgress(puzzleState.map);},stale);if(stale())return null;
  const headings=orderedHeadings(raw);if(headings.length<Math.max(3,Math.floor((section.from-1)*0.3)))return undefined;
  const matched=matchByHeadings(headings,ranges);if(headings[0].from>100||Math.abs(matched.size-ranges[ranges.length-1].hi)>Math.max(5,Math.round(matched.size*0.1)))return undefined;
  const labels=new Map(),twice=new Set();for(let page=section.from;page<=section.to;page++){const label=String(readerPageLabel(page)).trim();if(!/^[0-9]{1,4}$/.test(label))continue;if(labels.has(label))twice.add(label);else labels.set(label,page);}for(const label of twice)labels.delete(label);
  const map=refineWithPointers(matched.pages,pointedPages(pointers,labels),headings.filter(entry=>!entry.same).length);
  return {version:PUZZLE_VERSION,look:LOOK,puzzle:true,pages:total,tail:TAIL_PAGES,section,kind:'puzzle',numbering:'headings',groups:[matched.size],solutions:matched.solutions,map};}
// Answers between the puzzles (1.9.10, puzzles.js): pages spread through the book are probed for marked numbers ("91.") that run on from one another, on pages far apart; when they do, every page's text is read (the text layer only:
// no page is recognized) and the answers pages are found by their numbers, each block of them answering the pages just before it ("The Giant Book of IQ Puzzles": a round of ten puzzles, then its answers). undefined: not such a
// book; null: the book was closed.
async function analyzeInterleaved(total,stale){
  if(!pdfDoc||total<30||total>INTERLEAVED_MAX_PAGES)return undefined;
  const marksOf=async number=>{const got=await puzzleTextLines(number,1);return got?markedNumbers(got.lines).map(mark=>({value:mark.value,x:got.width>0?mark.x*339/got.width:mark.x})):[];},probe=probePages(total),runs=[];
  puzzleState.status='Looking for answers between the puzzles…';await puzzlePagesInOrder(0,probe.length-1,i=>marksOf(probe[i]),(i,marks)=>{if(marks)for(const run of markRuns(marks))if(run.count>=2)runs.push({page:probe[i],...run});},stale);if(stale())return null;
  if(!probeShowsAnswers(runs,total))return undefined;
  const pages=[];await puzzlePagesInOrder(1,total,page=>marksOf(page),(page,marks)=>{puzzleState.status='Reading the answers between the puzzles (page '+readerPageLabel(page)+')…';pages.push({page,marks:marks||[]});},stale);if(stale())return null;
  const found=interleavedAnswers(pages,total);if(!found)return undefined;
  return {version:PUZZLE_VERSION,look:LOOK,puzzle:true,pages:total,tail:TAIL_PAGES,betweenLook:found.betweenLook,section:null,answerPages:found.answerPages,kind:'puzzle',numbering:'between',groups:[found.size],solutions:found.solutions,map:found.pages};}
// Pages that carry their own number (1.9.18, puzzles.js): twelve pages of the solutions are looked at for a number followed by its word ("39." and "Answer: A preacher.": a clue page and an answer page for every riddle); when they
// have them the whole book is read (its text layer only: no page is recognized) and each puzzle finds its answer, and its clue, by the number its own page begins with ("39. The Wedding Paradox"). undefined: not such a book; null:
// the book was closed.
async function analyzeItemPages(section,total,stale){
  if(!pdfDoc||total<30||total>INTERLEAVED_MAX_PAGES)return undefined;
  const textOf=async page=>{const got=await puzzleTextLines(page,1);return got?{page,lines:got.lines}:null;},probe=ownNumberProbe(section,total),probed=[];
  puzzleState.status='Looking at the numbers the pages of the solutions begin with…';await puzzlePagesInOrder(0,probe.length-1,i=>textOf(probe[i]),(i,got)=>{if(got)probed.push(got);},stale);if(stale())return null;
  if(!probeShowsOwnNumbers(ownNumbers(probed),probe.length))return undefined;
  const pages=[];await puzzlePagesInOrder(1,total,textOf,(page,got)=>{puzzleState.status='Reading the numbers the pages begin with (page '+readerPageLabel(page)+')…';if(got)pages.push(got);},stale);if(stale())return null;
  const found=matchByOwnNumbers(ownNumbers(pages),section,total);if(!found)return undefined;
  return {version:PUZZLE_VERSION,look:LOOK,itemLook:ITEM_LOOK,puzzle:true,pages:total,tail:TAIL_PAGES,section,kind:'puzzle',numbering:'items',groups:[found.size],solutions:found.solutions,map:found.pages,clues:found.clues};}
async function analyzePuzzleBook(generation,partial,key,announce){
  const total=pdfDoc?pdfDoc.numPages:comicPages.length,texts=new Map(),linesOf=new Map(),stale=()=>generation!==readerGeneration;
  const linesFor=async number=>{if(!linesOf.has(number))linesOf.set(number,puzzlePageLines(number));return linesOf.get(number);},textFor=async number=>puzzleTextOf((await linesFor(number)).lines);
  let section=partial?.section||null;
  if(!partial){const between=await analyzeInterleaved(total,stale);if(stale())return null;if(between)return between;const prior=key?await getReaderCache(key):null;if(stale())return null;if(prior&&prior.version===PUZZLE_VERSION&&prior.puzzle===false&&!prior.partial&&prior.pages===total&&Number(prior.tail)>=TAIL_PAGES&&!(Number(prior.look)>=LOOK))return {...prior,look:LOOK};}
  if(!section){puzzleState.status='Looking for the solutions at the back of the book…';section=sectionFromChapters(readerChapters,total);
    if(!section){const tail=tailPages(total);await puzzlePagesInOrder(0,tail.length-1,i=>textFor(tail[i]),(i,text)=>{texts.set(tail[i],text||'');},stale);if(stale())return null;
      if(!isPuzzleBook(texts))return {version:PUZZLE_VERSION,look:LOOK,puzzle:false,pages:total,tail:TAIL_PAGES};
      const from=await sectionStart(texts,total,textFor);if(stale())return null;section=answersChapter(readerChapters,total,lastWordPage(texts,total))||{from,to:total,how:'word'};}}
  if(announce&&!stale())announce({version:PUZZLE_VERSION,puzzle:true,pages:total,tail:TAIL_PAGES,section,provisional:true});
  if(!stale()){const items=await analyzeItemPages(section,total,stale);if(stale())return null;if(items)return items;}
  if(!stale()){const numbered=await analyzeNumberedPuzzles(section,total,linesFor,stale);if(stale())return null;if(numbered)return numbered;}
  let classified=partial?.classified||null;
  if(!classified){puzzleState.status='Reading the solutions…';const pages=[];await puzzlePagesInOrder(section.from,section.to,page=>linesFor(page),(page,got)=>{if(got)pages.push({page,lines:got.lines,width:got.width});},stale);if(stale())return null;classified=classifySolutions(solutionEntries(pages));}
  const badges=Array.isArray(partial?.badges)?partial.badges.slice():[];let placed=[];
  if(classified.kind==='puzzle'){
    const first=badges.length?badges[badges.length-1].page+1:1;
    await puzzlePagesInOrder(first,section.from-1,page=>puzzlePageBadges(page),(page,got)=>{
      puzzleState.status='Matching the solutions to the puzzles of page '+readerPageLabel(page)+'…';badges.push({page,...(got||{count:0,reads:[]})});
      const before=puzzleState.map;puzzleState.map=matchSolutions(classified,assignPuzzleNumbers(trimFrontMatter(badges),classified.groups)).map;puzzleMatchingProgress(before);
      if(key&&badges.length%10===0)setReaderCache(key,{version:PUZZLE_VERSION,look:LOOK,partial:true,pages:total,section,classified,badges});},stale);
    if(stale())return null;placed=assignPuzzleNumbers(trimFrontMatter(badges),classified.groups);}
  else if(classified.kind==='page'){for(let page=1;page<section.from;page++){const printed=Number(String(readerPageLabel(page)).replace(/[^0-9]/g,''));placed.push({page,printed:Number.isFinite(printed)&&printed>0?printed:page});}}   // (the solutions name pages by their printed numbers; a book whose numbering is not known is taken page for page)
  const matched=matchSolutions(classified,placed);
  return {version:PUZZLE_VERSION,look:LOOK,puzzle:true,pages:total,tail:TAIL_PAGES,section,kind:classified.kind,numbering:classified.kind==='puzzle'?'badges':classified.kind==='page'?'pages':'none',groups:classified.groups.map(group=>group.size||group.entries.length),solutions:matched.solutions,map:matched.pages,itemLook:ITEM_LOOK};}
if(new URLSearchParams(location.search).has('debug'))window.__leafPuzzle={puzzlePageLines,puzzleTextLines,analyzeInterleaved,analyzeItemPages,puzzlePageBadges,puzzleTextOf,solutionEntries,classifySolutions,state:()=>puzzleState,page:()=>pdfPage,label:page=>readerPageLabel(page)};   // (for a harness: the pieces of the analysis, page by page)
// Whether the open book is a puzzle book, and its solutions matched: from the cache, from the host (a book of its library: asked while the host works it out, up to twenty minutes), or worked out here.
async function detectPuzzleBook(generation){
  if(puzzleState.checking)return puzzleState.checking;const book=currentBook;if(!book||!(isVisualFormat(book.format)||book.format==='PDF')||pdfContinuous){puzzleState.looked=true;return;}
  const total=pdfDoc?pdfDoc.numPages:comicPages.length,key=book.id?readerCacheKey('puzzle',book):null;
  puzzleState.checking=(async()=>{let saved=key?await getReaderCache(key):undefined;if(generation!==readerGeneration)return;const usable=value=>findingStands(value,total),fromCache=usable(saved);
    if(!usable(saved)&&book.remote){puzzleState.status='Asking the host about the puzzles…';for(let round=0;round<PUZZLE_HOST_ROUNDS&&generation===readerGeneration;round++){const started=Date.now(),got=await hostFinding('puzzle',null,{wait:WHOLE_BOOK_WAIT_MS});if(generation!==readerGeneration)return;if(usable(got)){saved=got;if(key)setReaderCache(key,got);break;}if(Date.now()-started<WHOLE_BOOK_WAIT_MS/2)break;}}   // (an answer that came quickly and is not the finding: the host cannot — an older Leaf, or not reached — so the work is done here)
    let value=usable(saved)?saved:null;
    if(!value){const partial=saved&&saved.version===PUZZLE_VERSION&&saved.partial===true&&saved.pages===total&&Number(saved.look)>=LOOK?saved:null;value=await analyzePuzzleBook(generation,partial,key,found=>{if(generation===readerGeneration)applyPuzzleResult(found);});if(generation!==readerGeneration||!value)return;if(key)keepFinding(key,value);}
    if(key&&value.puzzle&&!fromCache)await keepSolutionRecords(book,value);   // (the records of a finding just made, or just handed over by the host; one from the cache has them already)
    if(generation!==readerGeneration)return;applyPuzzleResult(value);})().catch(error=>console.warn('The book could not be looked at for puzzles:',error)).finally(()=>{if(generation!==readerGeneration)return;puzzleState.checking=null;puzzleState.status='';puzzleState.looked=true;if(isPuzzleLayout()&&!headless&&puzzlePlanChanged(puzzleState.drawn))refreshPuzzleSpread();});
  return puzzleState.checking;}
// Each solution kept as a record of its own, "Solution 1", "Solution 2"… (the puzzle it answers, where both are), beside the finding that holds them all.
async function keepSolutionRecords(book,value){for(const [index,solution] of (value.solutions||[]).entries()){try{await setReaderCache(readerCacheKey('solution',book)+':'+(index+1),{name:solution.name||'Solution '+(index+1),puzzle:solution.puzzle,solution:solution.solution,book:book.id});}catch{}}}
// The finding applied: the map of pages; and a puzzle book shown in the Puzzle Book layout, unless a layout was chosen for the book or is changed in this session. The layout taken is saved to the book (1.9.9), so that it opens in it from then
// on, without waiting for the finding; one chosen afterwards in the reader is saved over it, as always.
function applyPuzzleResult(value){const drawnBefore=puzzleState.drawn;puzzleState.result=value;puzzleState.map=value?.map||{};puzzleState.looked=true;syncPuzzleOption();
  if(value?.puzzle===false&&isPuzzleLayout()&&!headless){readerLayout='single-fit';$('reader-layout').value='single-fit';syncPageDirection();syncPenButton();refreshPuzzleSpread();}
  else if(value?.puzzle&&currentBook&&!headless&&currentBook.layoutSet!==true&&!layoutChangedThisSession&&!isPuzzleLayout()&&!pdfContinuous){readerLayout='puzzle';$('reader-layout').value='puzzle';persistLayout();syncPageDirection();syncPenButton();if(pdfDoc){$('viewer').dataset.page='';void showPdfPage(pdfPage);}else if(comicPages.length)void renderComicSpread();}
  else if(isPuzzleLayout()&&!headless&&puzzlePlanChanged(drawnBefore))refreshPuzzleSpread();
  syncPuzzleOption();}
// While the solutions are being matched (minutes, for a big book) the book is already a puzzle book on screen: the page shown is drawn again only when its own solution has just been found, and the note on its cover follows the work without a redraw.
function puzzleMatchingProgress(before){if(!isPuzzleLayout()||headless)return;const page=pdfDoc?pdfPage:comicIndex+1,found=Number(puzzleState.map?.[page])||0;if(found!==(Number(before?.[page])||0)){refreshPuzzleSpread();return;}const note=document.querySelector('#viewer .solution-note');if(note&&puzzleState.checking&&!found&&!onSolutionsPage(puzzleState.result,page)&&puzzleState.status)note.textContent=puzzleState.status;}
function refreshPuzzleSpread(){if(pdfDoc){$('viewer').dataset.page='';void showPdfPage(pdfPage);}else if(comicPages.length)void renderComicSpread();}
// The right-hand side of a Puzzle Book spread for `page`: the page with its solution, or what to say instead of it. The cover is down again whenever another page comes to the left.
function puzzlePlanFor(page){const map=puzzleState.map||{},solution=Number(map[page])||0;
  const note=solution?'':onSolutionsPage(puzzleState.result,page)?'This is a page of the solutions.':puzzleState.checking&&!puzzleState.primed?(puzzleState.status||'Looking for the page with the solution…'):!puzzleState.looked?'Looking for the page with the solution…':puzzleState.result?.puzzle===false?'This book was not found to be a puzzle book: no solutions were found at its back.':'No page with the solution of this page was found.';
  return {solution,note};}
function puzzleSpreadPlan(page){const {solution,note}=puzzlePlanFor(page);
  if(puzzleState.shownFor!==page){puzzleState.shownFor=page;puzzleState.revealed=false;}
  puzzleState.drawn={page,solution,note};
  return {page,solution,note,revealed:puzzleState.revealed};}
// The spread dressed for a Puzzle Book: the right-hand slot wrapped with the black cover and its button — "Reveal Solution" at the bottom left of the cover, "Hide Page" at the bottom left of the page once it is shown.
function dressPuzzleSpread(spread,plan,slotWidth,maxHeight){
  const slots=[...spread.children];if(slots.length<2)return;const right=slots[slots.length-1],holder=document.createElement('div');holder.className='solution-slot'+(plan.solution?'':' solution-empty');if(slotWidth)holder.style.width=slotWidth+'px';if(maxHeight&&!plan.solution)holder.style.height=Math.round(maxHeight*0.92)+'px';
  right.replaceWith(holder);holder.appendChild(right);
  const cover=document.createElement('div');cover.className='solution-cover';cover.hidden=plan.revealed&&Boolean(plan.solution);
  if(plan.note){const note=document.createElement('p');note.className='solution-note';note.textContent=plan.note;cover.appendChild(note);}
  holder.appendChild(cover);
  if(plan.solution){const button=document.createElement('button');button.type='button';button.className='btn solution-toggle';button.textContent=plan.revealed?'Hide Page':'Reveal Solution';button.title=plan.revealed?'Cover the Solution Page Again':'Show the Page With the Solution';
    button.onclick=event=>{event.preventDefault();event.stopPropagation();puzzleState.revealed=!puzzleState.revealed;cover.hidden=puzzleState.revealed;button.textContent=puzzleState.revealed?'Hide Page':'Reveal Solution';button.title=puzzleState.revealed?'Cover the Solution Page Again':'Show the Page With the Solution';};
    holder.appendChild(button);}
  if(plan.solution){holder.dataset.solutionPage=String(plan.solution);}
}
// ---- Working for the host (1.8.84) ----
// The hidden worker window (src.js, ?worker=1) works out a finding of a book of this computer's own for a computer connected to it, without the book being opened on screen or anything
// of a reading saved (no open, no progress): the book's pages are listed as the reader lists them (an archive's pictures, a PDF's document) and the work the job names is done by the same
// code that does it for the reader, each finding kept in the cache and told to the program as it is made (keepFinding). The panels of a comic: the page asked for first, then the pages of
// the book a dozen at a time (the rest is handed back as `more`, work for after whatever else is waiting), so that the pages the client asks for next are there already; of a PDF, the page
// and the four around it. `headless` keeps the colouring and the page on screen out of it.
let headless=false;

/* The book on screen comes first (1.9.19, reading-priority.cjs). The work this window does for the open book (its contents and chapters, its puzzles, its panels, its colouring, which begins again with every page turned) is told to the program
   while it lasts; the hidden window, which does the work of the favorites in the background, asks before every page it takes up whether the book on screen is done, and goes on from where it stopped when it is. */
const READING_WORK_MIN_MS=150,READING_WORK_MAX_MS=5*60*1000,READING_IDLE_MS=2500,READING_BEAT_MS=3000,READING_GATE_GO_MS=400;
let readingWork=0,readingEpoch=0,readingTold=false,readingIdleTimer=0,readingBeat=0,backgroundJob=false,gateOpenUntil=0;
function postReadingWork(busy){try{fetch('/api/reading-work',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({busy})}).catch(()=>{});}catch{}}
function tellReadingWork(busy){readingTold=busy;clearInterval(readingBeat);readingBeat=0;if(busy)readingBeat=setInterval(()=>postReadingWork(true),READING_BEAT_MS);postReadingWork(busy);}
/* A piece of the open book's own work begins: it counts once it has lasted a moment (a call that finds nothing to do is no work), for at most five minutes, and the program is told when the first begins and, a little after the last, when it is over (the next page turn brings more: the background is not let go in between). */
function readingWorkBegins(){
  if(headless)return ()=>{};
  const epoch=readingEpoch;let counted=false,ended=false;
  const count=()=>{if(ended||epoch!==readingEpoch)return;counted=true;readingWork++;clearTimeout(readingIdleTimer);if(!readingTold)tellReadingWork(true);};
  const starter=setTimeout(count,READING_WORK_MIN_MS),cap=setTimeout(()=>end(),READING_WORK_MAX_MS);
  function end(){if(ended)return;ended=true;clearTimeout(starter);clearTimeout(cap);if(!counted||epoch!==readingEpoch)return;readingWork=Math.max(0,readingWork-1);if(readingWork===0){clearTimeout(readingIdleTimer);readingIdleTimer=setTimeout(()=>{if(readingWork===0&&readingTold)tellReadingWork(false);},READING_IDLE_MS);}}
  return end;
}
/* The book is let go of: what was counted is forgotten and the program is told (the work of that book ends with it). */
function resetReadingWork(){if(headless)return;readingEpoch++;readingWork=0;clearTimeout(readingIdleTimer);if(readingTold)tellReadingWork(false);}
/* A function of this window whose work is the open book's: it is told to the program while it runs (not in the hidden window: its work is the background). */
function trackedReadingWork(work){return function(...args){if(headless)return work.apply(this,args);const end=readingWorkBegins();let result;try{result=work.apply(this,args);}catch(error){end();throw error;}return Promise.resolve(result).finally(end);};}
/* The hidden window, for a job of the background: waits here while the book on screen works for itself (the program answers when it does not, or after twenty seconds with go: false: asked again); a moment of "go" is good for the next pages. When the program cannot say, the work goes on. */
async function yieldToReading(){
  if(!headless||!backgroundJob)return;
  for(;;){
    if(Date.now()<gateOpenUntil)return;
    try{const response=await fetch('/api/work/gate?wait=20000'),answer=response.ok?await response.json():{go:true};if(answer.go!==false){gateOpenUntil=Date.now()+READING_GATE_GO_MS;return;}}
    catch{gateOpenUntil=Date.now()+READING_GATE_GO_MS;return;}
  }
}
/* A PDF of a job of the background: every page it is asked for waits for the book on screen first (the contents, the puzzles and the colouring of a PDF all take their pages this way). */
function gatedDocument(documentProxy){return new Proxy(documentProxy,{get(target,property){if(property==='getPage')return async number=>{await yieldToReading();return target.getPage(number);};const value=target[property];return typeof value==='function'?value.bind(target):value;}});}
function gatedBackground(work){return async function(...args){await yieldToReading();return work.apply(this,args);};}
detectMonochromeBook=trackedReadingWork(detectMonochromeBook);detectPdfChapters=trackedReadingWork(detectPdfChapters);scanComicContents=trackedReadingWork(scanComicContents);detectPuzzleBook=trackedReadingWork(detectPuzzleBook);
ensureColorWindow=trackedReadingWork(ensureColorWindow);ensurePdfColorWindow=trackedReadingWork(ensurePdfColorWindow);colorizeComicPage=trackedReadingWork(colorizeComicPage);colorizePdfCanvas=trackedReadingWork(colorizePdfCanvas);paintPage=trackedReadingWork(paintPage);
detectComicPanels=trackedReadingWork(detectComicPanels);loadPdfPanelPage=trackedReadingWork(loadPdfPanelPage);comicPageBalloons=trackedReadingWork(comicPageBalloons);pdfPageBalloons=trackedReadingWork(pdfPageBalloons);
buildPdfSearchIndex=trackedReadingWork(buildPdfSearchIndex);buildComicSearchIndex=trackedReadingWork(buildComicSearchIndex);comicRecordBlob=gatedBackground(comicRecordBlob);
// A finding the cache holds already (made in an earlier session, before it was told to the program) is told now.
async function publishKept(key){if(!key)return;const value=await getReaderCache(key);if(value!==undefined&&value!==null)publishFinding(key,value);}
// A whole book coloured (1.8.87, the job 'colorize-book' from colour-copies.cjs): whether the book is black and white at all (one in colour already is reported, and the menu says so), then every
// page in order — a page in colour kept as it is, the others painted (the model, here or on the host, its painting kept as when reading) and the painting laid over the page with the balloons that
// are known — posted to the program one by one as JPEGs, which puts them together into the book's coloured copy when the last has come.
async function colourHave(book){try{const response=await fetch('/api/book/'+encodeURIComponent(book.id)+'/colorize-book/have');if(!response.ok)return [];const data=await response.json();return Array.isArray(data.have)?data.have.map(Number).filter(Number.isFinite):[];}catch{return [];}}
async function colourWholeBook(book,generation){
  const total=pdfDoc?pdfDoc.numPages:comicPages.length,post=(what,body,type)=>fetch('/api/book/'+encodeURIComponent(book.id)+'/colorize-book/'+what,{method:'POST',headers:{'Content-Type':type},body}).then(response=>{if(!response.ok)throw new Error('The program did not take the page ('+response.status+').');return response.json();});
  let failure='';
  try{
    await detectMonochromeBook(generation);if(generation!==readerGeneration)return;
    if(colorState.mono!==true){await post('finish',JSON.stringify({inColour:true,total}),'application/json');return;}
    const cover=await coverReference(generation);if(generation!==readerGeneration)return;
    const have=new Set(await colourHave(book));   /* (the pages of an earlier run that are kept: a book whose colouring was cut short goes on from them) */
    for(let i=0;i<total;i++){if(generation!==readerGeneration)return;if(have.has(i))continue;
      const number=i+1,name=pdfDoc?'page-'+String(number).padStart(4,'0')+'.jpg':(comicPages[i].name||'page-'+number),blob=pdfDoc?await pageBlobForColor(number,1600):await comicRecordBlob(comicPages[i]);if(generation!==readerGeneration)return;
      let out=blob,type=blob.type||'image/jpeg';const {result:look}=await colorJob({kind:'mono',blob});
      if(look.mono){const painted=await paintPage(blob,pdfDoc?'pdf'+number:(comicPages[i].name||String(i)),generation);if(!painted)throw new Error(colorState.unavailable||'The page could not be painted.');const keep=pdfDoc?await pdfColorKeepBoxes(number):await colorKeepBoxes(i);const {result}=await colorJob({kind:'apply',blob,color:painted,keep,cover,strength:0.5,type:'image/jpeg',quality:0.92});out=result;type='image/jpeg';if(!pdfDoc)fetch('/api/book/'+encodeURIComponent(book.id)+'/colorized-page?page='+encodeURIComponent(name),{method:'POST',headers:{'Content-Type':'image/jpeg'},body:result}).catch(()=>{});}   // (kept as the reader's coloured page too)
      else if(pdfDoc){const {result}=await colorJob({kind:'scale',blob,quality:0.92});out=result;type='image/jpeg';}   // (a PDF page in colour already, as drawn)
      if(generation!==readerGeneration)return;const kept=await post('page?index='+i+'&total='+total+'&name='+encodeURIComponent(name),out,type);if(kept&&kept.state==='none')throw new Error('The coloring was stopped.');}
  }catch(error){failure=error?.message||String(error);console.warn('The book could not be coloured whole:',error);}
  if(generation===readerGeneration)await post('finish',JSON.stringify({total,error:failure}),'application/json').catch(()=>{});
  if(failure)throw new Error(failure);
}
/* A book's findings given to its copy (1.9.16): the contents, the page numbering and the puzzles found for an original are the same for the copy that stands in for it (a coloured copy, a copy with pen markings), which is the book that is opened: they are kept under its own key. Not for a copy whose pages were changed. */
const COPY_FINDING_KINDS=['pdf-pages','pdf-index','comic-index','puzzle'];
async function copyFindings(copy,original){
  if(!copy||!original||!original.id||String(copy.id)===String(original.id))return;
  if(Number(copy.pageCount)&&Number(original.pageCount)&&Number(copy.pageCount)!==Number(original.pageCount))return;
  for(const kind of COPY_FINDING_KINDS){
    const target=readerCacheKey(kind,copy);if(await getReaderCache(target))continue;
    let value=await getReaderCache(readerCacheKey(kind,original));
    if(value===undefined||value===null){try{const response=await fetch('/api/book/'+encodeURIComponent(original.id)+'/finding?kind='+kind);if(response.status===200){const body=await response.json();value=body&&typeof body==='object'&&'value' in body?body.value:null;}}catch{}}
    if(value===undefined||value===null||value.partial===true)continue;
    keepFinding(target,value);
  }
}
const PANEL_BATCH=12;
export async function prepareFindings(book,job,progress=()=>{}){
  if(!book||!book.id||!job?.kind)throw new Error('No book, or no work, to do.');
  headless=true;cleanReader();currentBook=book;const generation=readerGeneration;readerLayout='single-fit';currentBookBlob=null;currentBookFileUrl='/api/book/'+book.id+'/file';progress('started');let more=null;backgroundJob=job.background===true;
  try{
    if(backgroundJob)await yieldToReading();   /* (a job of the background begins when the book on screen is not working for itself) */
    if(job.kind==='copy-findings'){await copyFindings(book,job.original);progress('done');return {more};}
    if(book.format==='PDF'){
      const key=currentBookFileUrl,documentProxy=await acquirePdfDocument(key,{url:key},{priority:true});if(generation!==readerGeneration){releasePdfDocument(key);return;}pdfDocumentKey=key;pdfDoc=turnedDocument(documentProxy);readerPageCount=pdfDoc.numPages;pdfPage=1;setReaderChapters([]);
      if(backgroundJob)pdfDoc=gatedDocument(pdfDoc);
      if(job.kind==='puzzle'){let outline=null;try{outline=await pdfDoc.getOutline();}catch{}await detectPdfChapters(outline,generation);if(generation!==readerGeneration)return;}   /* (1.9.16: the chapters of the book are known when the puzzles are looked for, as when the book is read: the Answers chapter of the book says where its solutions start) */
      if(job.kind==='colorize-book')await colourWholeBook(book,generation);
      else if(job.kind==='pdf-pages'){await detectPdfPageNumbering(generation);await publishKept(readerCacheKey('pdf-pages',book));}
      else if(job.kind==='pdf-index'){let outline=null;try{outline=await pdfDoc.getOutline();}catch{}await detectPdfChapters(outline,generation);await publishKept(readerCacheKey('pdf-pages',book));await publishKept(readerCacheKey('pdf-index',book));}
      else if(job.kind==='pdf-text'){await buildPdfSearchIndex(generation);await publishKept(readerCacheKey('pdf-text',book));}
      else if(job.kind==='mono'){await detectMonochromeBook(generation);await publishKept(readerCacheKey('mono',book));}
      else if(job.kind==='puzzle'){await detectPuzzleBook(generation);await publishKept(readerCacheKey('puzzle',book));}
      else if(job.kind==='panels'||job.kind==='balloons'){const number=Math.max(1,Math.min(pdfDoc.numPages,Number(String(job.page??'').replace(/^pdf/,''))||1));await loadPdfPanelPage(number);await publishKept(panelCacheKey('panels',book,'pdf'+number));if(job.kind==='balloons'){await pdfPageBalloons(number,pdfPanelCache.get(number));await publishKept(panelCacheKey('balloons',book,'pdf'+number));}else for(let distance=1;distance<=4&&generation===readerGeneration;distance++)for(const p of [number+distance,number-distance]){if(p>=1&&p<=pdfDoc.numPages){await loadPdfPanelPage(p).catch(error=>console.warn('The panels of page '+p+' could not be found:',error));await publishKept(panelCacheKey('panels',book,'pdf'+p));}}}
      else throw new Error('Nothing of the kind "'+job.kind+'" is found for a PDF.');
    }else if(isArchiveFormat(book.format)||isImageFormat(book.format)){
      let records;
      if(isImageFormat(book.format)){const response=await fetch(currentBookFileUrl);if(!response.ok)throw new Error('The picture could not be read from the library.');records=[{name:book.filename||'page.'+book.format.toLowerCase(),data:await response.blob()}];}
      else{const archive=await openArchive(currentBookFileUrl,book.filename,{bytes:book.bytes});if(generation!==readerGeneration)return;records=await extractArchiveImages(archive,()=>{});}
      if(generation!==readerGeneration)return;if(!records.length)throw new Error('This archive contains no readable image pages.');
      records.sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true,sensitivity:'base'}));comicPages=records;comicUrls=comicRecordUrls(records);readerPageCount=records.length;
      const at=job.page===null||job.page===undefined?0:Math.max(0,records.findIndex(record=>String(record.name)===String(job.page)));
      if(job.kind==='colorize-book')await colourWholeBook(book,generation);
      else if(job.kind==='comic-index'){await scanComicContents(generation);await publishKept(readerCacheKey('comic-index',book));}
      else if(job.kind==='comic-text'){await buildComicSearchIndex(generation);await publishKept(readerCacheKey('comic-text',book));}
      else if(job.kind==='mono'){await detectMonochromeBook(generation);await publishKept(readerCacheKey('mono',book));}
      else if(job.kind==='puzzle'){await detectPuzzleBook(generation);await publishKept(readerCacheKey('puzzle',book));}
      else if(job.kind==='balloons'){await detectComicPanels(at,false);await publishKept(comicPageKey('panels',at));await comicPageBalloons(at);await publishKept(comicPageKey('balloons',at));}
      else if(job.kind==='panels'||job.kind==='panels-rest'){if(job.kind==='panels'){await detectComicPanels(at,false);await publishKept(comicPageKey('panels',at));}
        let i=Math.max(0,Number(job.from)||0),batch=0;for(;i<records.length&&batch<PANEL_BATCH&&generation===readerGeneration;i++){if(i===at&&job.kind==='panels')continue;try{await detectComicPanels(i,false);await publishKept(comicPageKey('panels',i));batch++;}catch(error){console.warn('The panels of page '+(i+1)+' could not be found:',error);}}
        if(i<records.length)more={kind:'panels-rest',from:i};}
      else throw new Error('Nothing of the kind "'+job.kind+'" is found for a comic.');
    }else throw new Error('Nothing is found for a '+book.format+' this way.');
    progress('done');return {more};
  }finally{if(generation===readerGeneration){cleanReader();currentBook=null;}}
}

// ---- The balloons of a page ----
// A comic page's balloons are found once and kept for the session, in the page's own pixels: the text recognizer is
// run over the whole page at about 2400 pixels wide (where it reads comic lettering best), the lettering among what
// it finds is kept (dark words on pale ground that the recognizer is sure of — not what it makes of the art), and the
// shape around each piece of lettering is found (balloons.js). The panels of the page are then grown to hold their
// balloons whole, so that a panel on screen in an Animation Mode never cuts a balloon off; and the voice reader, the
// summaries and the search read the balloons' words — only theirs. The words are read a second time, balloon by
// balloon, from the balloon's own crop, when they are first wanted (that reads a clean balloon better than the page).
// Since 1.8.81 the recognizer is not run over the whole page but over crops of it, around the places the panel detector found lettering can be
// (lettering-crops.js): the art, which took most of its time and gave nothing, is left out, and the crops of one page are read at once, by as many
// engines as the pool has. What it reads is put back in its place on the page, and the rest goes as before — the lines kept, the balloons' shapes
// found on the whole page (a tail is cut where it is narrow, which a crop might not reach). A page the detector found no lettering on, or too much,
// is read whole, as before. What is read is kept between sessions (panel-cache.js).
const LETTERING_WIDTH=2400;
function letteringScale(pageWidth){return Math.min(3,Math.max(0.3,LETTERING_WIDTH/Math.max(1,pageWidth)));}
const shiftBox=(box,dx,dy)=>box?{x0:box.x0+dx,y0:box.y0+dy,x1:box.x1+dx,y1:box.y1+dy}:box;
// `picture` is the page for the shape search: {blob} its file (a comic page: the worker decodes it itself), or nothing — the page is then drawn here and
// handed over as a bitmap (a PDF page, drawn by the PDF engine).
async function pageBalloonsFromSource(source,pageWidth,pageHeight,urgent=false,crops=null,group=null,picture=null){const scale=letteringScale(pageWidth),width=Math.max(1,Math.round(pageWidth*scale)),height=Math.max(1,Math.round(pageHeight*scale)),draw=(x,y,w,h,dw,dh)=>{const canvas=document.createElement('canvas');canvas.width=Math.max(1,dw);canvas.height=Math.max(1,dh);const ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(source,x,y,w,h,0,0,canvas.width,canvas.height);return canvas;};
  let lines,whole=null;
  try{
    if(!crops?.length){whole=draw(0,0,pageWidth,pageHeight,width,height);({lines}=await recognizeCanvas(whole,{mode:'sparse',urgent,group}));}
    else lines=(await Promise.all(crops.map(async crop=>{const x=Math.max(0,Math.floor(crop.x*scale)),y=Math.max(0,Math.floor(crop.y*scale)),w=Math.max(1,Math.min(width,Math.ceil((crop.x+crop.w)*scale))-x),h=Math.max(1,Math.min(height,Math.ceil((crop.y+crop.h)*scale))-y),piece=draw(x/scale,y/scale,w/scale,h/scale,w,h);
      try{const {lines}=await recognizeCanvas(piece,{mode:'sparse',urgent,group});return lines.map(line=>({...line,box:shiftBox(line.box,x,y),words:(line.words||[]).map(word=>({...word,box:shiftBox(word.box,x,y)}))}));}
      finally{piece.width=piece.height=1;}}))).flat();
    const shown=picture?.blob?picture:{bitmap:await createImageBitmap(whole||(source.width===width&&source.height===height?source:draw(0,0,pageWidth,pageHeight,width,height)))};if(whole){whole.width=whole.height=1;whole=null;}   // (a PDF page, drawn here already at this size, goes as it is)
    const found=await findBalloons(shown,width,height,lines,{urgent,group}),back=box=>box?{x:box.x/scale,y:box.y/scale,w:box.w/scale,h:box.h/scale}:null;
    return found.map(balloon=>({box:back(balloon.box),shape:back(balloon.shape),parts:balloon.parts.map(part=>({text:part.text,confidence:part.confidence,box:back(part.box)})),refined:null}));}
  finally{if(whole)whole.width=whole.height=1;}}
// A comic page's balloons: {width, height, balloons} in the page image's pixels — as kept from an earlier reading, or read now (around the lettering the page's analysis found, when it is known).
// (The cache holds the promise, so two askers for one page share one reading.)
// (A reading begun for a page read ahead, when that page comes on screen, is brought to the front of the recognizer's line: expedite.)
const comicBalloonGroup=index=>'comic-balloons:'+readerGeneration+':'+index;
async function comicPageBalloons(index,urgent=false){if(comicBalloonCache.has(index)){if(urgent){expedite(comicBalloonGroup(index));expediteBalloons(comicBalloonGroup(index));}return comicBalloonCache.get(index);}const generation=readerGeneration,group=comicBalloonGroup(index),promise=(async()=>{const key=comicPageKey('balloons',index);let kept=key?unpackBalloons(await getReaderCache(key)):null;if(!kept&&currentBook?.remote){const got=await hostFinding('balloons',comicPages[index]?.name||index,{wait:PAGE_WAIT_MS});kept=unpackBalloons(got);if(kept&&key)setReaderCache(key,got);}if(kept)return kept;
    const image=await loadImage(comicUrls[index]),analysis=comicPanelCache.get(index),crops=analysis?letteringCrops(analysis.lettering,analysis.analysisWidth,image.naturalWidth,image.naturalHeight):null,record={width:image.naturalWidth,height:image.naturalHeight,balloons:await pageBalloonsFromSource(image,image.naturalWidth,image.naturalHeight,urgent,crops,group,{blob:await comicRecordBlob(comicPages[index])})};rememberComicBalloons(index,record,generation);return record;})();comicBalloonCache.set(index,promise);promise.then(record=>{if(comicBalloonCache.get(index)===promise){comicBalloonReady.set(index,record);recolorComicPage(index,record);}},()=>{});try{return await promise;}catch(error){comicBalloonCache.delete(index);throw error;}}
// A PDF page's balloons, in the pixels of the page drawn about 2400 wide; the words are read again from each balloon at once, while the drawing is there. Kept between sessions like a comic page's.
async function pdfPageBalloons(number,analysis=pdfPanelCache.get(number)){if(pdfBalloonCache.has(number))return pdfBalloonCache.get(number);const generation=readerGeneration,promise=(async()=>{const key=currentBook?.id?panelCacheKey('balloons',currentBook,'pdf'+number):null;let kept=key?unpackBalloons(await getReaderCache(key)):null;if(!kept&&currentBook?.remote){const got=await hostFinding('balloons','pdf'+number,{wait:PAGE_WAIT_MS});kept=unpackBalloons(got);if(kept&&key)setReaderCache(key,got);}if(kept)return kept;
    const page=await pdfDoc.getPage(number),canvas=await renderPdfPageCanvas(page,Math.min(4,Math.max(0.4,LETTERING_WIDTH/(page.view[2]-page.view[0]))));try{const crops=analysis?letteringCrops(analysis.lettering,analysis.analysisWidth,canvas.width,canvas.height):null,record={width:canvas.width,height:canvas.height,balloons:await pageBalloonsFromSource(canvas,canvas.width,canvas.height,false,crops)};await refineBalloons(record,canvas);if(key&&generation===readerGeneration){const packed=packBalloons(record);if(packed)keepFinding(key,packed);}return record;}finally{canvas.width=canvas.height=1;}})();pdfBalloonCache.set(number,promise);promise.then(record=>{if(pdfBalloonCache.get(number)===promise)pdfBalloonReady.set(number,record);},()=>{});try{return await promise;}catch(error){pdfBalloonCache.delete(number);throw error;}}
// The panels grown to hold the page's balloons; the panels as found are kept as `cores`, for telling which panel a balloon's words lie in.
function fitPanelsToBalloons(analysis,record){if(!analysis?.confident||!(analysis.panels?.length>1)||!record?.balloons?.length)return analysis;const k=analysis.width/record.width,balloons=record.balloons.map(balloon=>({...balloon,box:scaleBox(balloon.box,k),shape:balloon.shape?scaleBox(balloon.shape,k):null})),cores=analysis.panels.map(panel=>({...panel}));return {...analysis,cores,panels:extendPanelsWithBalloons(cores,balloons,analysis.width,analysis.height)};}
// Which panel (by its place in analysis.panels) each balloon belongs to; -1 for none.
function balloonPanels(record,analysis){if(!analysis||!(analysis.panels?.length>1))return record.balloons.map(()=>-1);const k=record.width/analysis.width,cores=(analysis.cores||analysis.panels).map(core=>scaleBox(core,k));return record.balloons.map(balloon=>balloonPanelIndex(balloon,cores,record.width,record.height));}
// The words of some balloons in reading order (rows from the top, left to right or right to left), a balloon per paragraph; a balloon of a few letters the recognizer was unsure of is left out.
function balloonsSpeech(balloons,rightToLeft){return orderBalloons(balloons.map(balloon=>({...balloon.box,balloon})),rightToLeft).map(item=>item.balloon).filter(balloonSure).map(balloon=>balloonText(balloon,rightToLeft)).filter(Boolean).join('\n\n');}
// The words of a whole page: panel by panel in reading order (the panels as the layout reads them), then any balloon in no panel.
function pageBalloonText(record,analysis,rightToLeft){const assigned=balloonPanels(record,analysis),parts=[];
  if(analysis&&analysis.panels.length>1){for(const panel of panelsInOrder(analysis)){const index=analysis.panels.indexOf(panel),text=balloonsSpeech(record.balloons.filter((balloon,at)=>assigned[at]===index),rightToLeft);if(text)parts.push(text);}const loose=balloonsSpeech(record.balloons.filter((balloon,at)=>assigned[at]<0),rightToLeft);if(loose)parts.push(loose);}
  else{const text=balloonsSpeech(record.balloons,rightToLeft);if(text)parts.push(text);}
  return parts.join('\n\n');}
// The words of one panel (an Animation Mode: the panel on screen).
function panelBalloonText(record,analysis,panel,rightToLeft){return balloonsSpeech(panelBalloonSet(record,analysis,panel),rightToLeft);}
// The balloons of one panel (an Animation Mode: the panel on screen).
function panelBalloonSet(record,analysis,panel){const index=analysis.panels.indexOf(panel),assigned=balloonPanels(record,analysis);return record.balloons.filter((balloon,at)=>assigned[at]===index);}
// The words of each balloon (of `some` of them, when given) read again from the balloon's own crop, all at once (the recognizer's block mode, on a clean crop, misses less than its
// sparse mode over the whole page): kept when they are more good words than the page's reading gave. A balloon of a few letters that reads differently on its own is no balloon at all
// (an "IN" the recognizer made of the art, which on a second look is "Wan"): it is marked junk, and the voice leaves it out. A balloon being read already is waited for, not read twice;
// `urgent` puts the readings ahead of pages read ahead for later.
async function refineBalloons(record,source,alive=()=>true,some=null,urgent=false){const scale=letteringScale(record.width),goodWords=text=>(String(text||'').match(/\p{L}{3,}/gu)||[]).length,letters=text=>(String(text||'').match(/\p{L}/gu)||[]).join('').toUpperCase();
  const todo=record.balloons.filter(balloon=>balloon.refined===null&&balloon.shape&&(!some||some.includes(balloon)));if(!todo.length||!alive())return;
  await Promise.all(todo.map(balloon=>balloon.refining||(balloon.refining=(async()=>{const shape=balloon.shape,canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(shape.w*scale));canvas.height=Math.max(1,Math.round(shape.h*scale));const ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(source,shape.x,shape.y,shape.w,shape.h,0,0,canvas.width,canvas.height);
    try{let best='';for(const mode of balloon.parts.length>1?['auto','block']:['block']){if(!alive())return;const {lines}=await recognizeCanvas(canvas,{mode,urgent});const text=lines.map(line=>line.words.filter(word=>word.confidence>=50||(/^[IAa]$/.test(word.text)&&word.confidence>=20)).map(word=>word.text).join(' ').trim()).filter(Boolean).join('\n');if(goodWords(text)>goodWords(best))best=text;}
      const given=balloon.parts.map(part=>part.text).join('\n');if(letters(given).length<4&&letters(best)!==letters(given))balloon.junk=true;balloon.refined=goodWords(best)>goodWords(given)?best:'';}
    catch(error){console.warn('A balloon could not be read again:',error);balloon.refined='';}
    finally{canvas.width=canvas.height=1;if(balloon.refined===null)balloon.refining=null;}})())));}
// A page's balloons read again, as soon as the page is shown, so that the voice has their words at once when it is asked for; what they say is kept with them.
async function refineComicPage(index){const generation=readerGeneration,record=await comicPageBalloons(index);if(record.balloons.some(balloon=>balloon.shape&&balloon.refined===null)){await refineBalloons(record,await loadImage(comicUrls[index]));rememberComicBalloons(index,record,generation);}}
// The lettering of a comic page, panel by panel in reading order (kept for the session: the voice reader, the
// summaries and the search all ask for it). `alive` says whether whoever asked still wants it.
async function comicPageLettering(index,rightToLeft,alive=()=>true){const key=index+(rightToLeft?':rtl':':ltr');if(comicLetteringCache.has(key))return comicLetteringCache.get(key);
  let analysis=null;try{analysis=await detectComicPanels(index);}catch(error){console.warn('The panels of page '+(index+1)+' could not be found:',error);}if(!alive())return '';
  const generation=readerGeneration,record=await comicPageBalloons(index);if(!alive())return '';await refineBalloons(record,await loadImage(comicUrls[index]),alive);if(!alive())return '';rememberComicBalloons(index,record,generation);
  const text=pageBalloonText(record,analysis,rightToLeft);comicLetteringCache.set(key,text);return text;}
async function voiceViewText(run){const format=currentBook.format,rightToLeft=isManga(),pdf=format==='PDF'&&!!pdfDoc,visual=isVisualFormat(format)&&comicPages.length>0;
  if(isAnimation()&&pdf){const page=await pdfDoc.getPage(pdfPage),layer=pageTextFromItems((await page.getTextContent()).items).text,analysis=pdfPanelCache.get(pdfPage);if(roughWordCount(layer)>=12&&(!analysis||analysis.panels.length<=1))return layer;if(!analysis)return '';const record=await pdfPageBalloons(pdfPage);if(run!==voiceRun)return '';const panels=panelsInOrder(analysis),panel=panels[Math.min(pdfPanelIndex,panels.length-1)];return analysis.panels.length>1?panelBalloonText(record,analysis,panel,rightToLeft):pageBalloonText(record,null,rightToLeft);}
  if(isAnimation()&&visual){const analysis=comicPanelCache.get(comicIndex);if(!analysis)return '';const record=await comicPageBalloons(comicIndex);if(run!==voiceRun)return '';const panels=panelsInOrder(analysis),panel=panels[Math.min(comicPanelIndex,panels.length-1)],some=analysis.panels.length>1?panelBalloonSet(record,analysis,panel):record.balloons;const generation=readerGeneration;await refineBalloons(record,await loadImage(comicUrls[comicIndex]),()=>run===voiceRun,some,true);if(run!==voiceRun)return '';rememberComicBalloons(comicIndex,record,generation);return analysis.panels.length>1?balloonsSpeech(some,rightToLeft):pageBalloonText(record,null,rightToLeft);}
  if(pdf||visual){const {first,last}=visiblePageRange(),parts=[];for(const number of pagesInReadingOrder(pageList(first,last),rightToLeft)){if(run!==voiceRun)return '';parts.push(pdf?await voicePdfPageText(number,rightToLeft,run):await comicPageLettering(number-1,rightToLeft,()=>run===voiceRun));}return parts.join('\n');}
  if(rendition&&epub)return epubVisibleText();
  if(foliateReader)return foliateVisibleText();
  return '';}
// A PDF page: its text layer; a page without one (a scan, a comic) is read for its balloons, panel by panel.
async function voicePdfPageText(number,rightToLeft,run){const page=await pdfDoc.getPage(number);let layer='';try{layer=pageTextFromItems((await page.getTextContent()).items).text;}catch{}if(roughWordCount(layer)>=12)return layer;
  let analysis=null;try{analysis=await loadPdfPanelPage(number);}catch(error){console.warn('The panels of page '+number+' could not be found:',error);}if(run!==voiceRun)return '';
  const record=await pdfPageBalloons(number);if(run!==voiceRun)return '';return pageBalloonText(record,analysis&&analysis.panels.length>1?analysis:null,rightToLeft);}
$('reader-voice').onclick=toggleVoice;$('reader-voice').addEventListener('pointerdown',holdVoiceStart);for(const type of ['pointerup','pointerleave','pointercancel'])$('reader-voice').addEventListener(type,holdVoiceEnd);$('reader-voice').addEventListener('contextmenu',event=>event.preventDefault());
$('reader-pen').onclick=()=>{if(!penAvailable())return;pdfInk.setActive(!pdfInk.isActive());showControls();};
// ---- Turning the book (Edit > Rotate) ----
// Every page of a PDF is looked at through a viewport that is turned by readerRotation degrees on top of the page's own rotation (the book's own document is shared with the cover and page-count jobs, so a
// stand-in that turns the pages is what the reader holds). A picture is turned in pixels (turnPicture), so what is shown is what is saved. The turn is applied by opening the book again with the number of degrees.
const turnedPages=new WeakMap();
function turnedPage(page){
  if(!turnedPages.has(page))turnedPages.set(page,new Proxy(page,{get(target,property){
    if(property==='getViewport')return parameters=>target.getViewport({...parameters,rotation:(((parameters?.rotation??target.rotate)+readerRotation)%360+360)%360});
    const value=target[property];return typeof value==='function'?value.bind(target):value;}}));
  return turnedPages.get(page);
}
function turnedDocument(documentProxy){
  return new Proxy(documentProxy,{get(target,property){
    if(property==='getPage')return async number=>turnedPage(await target.getPage(number));
    const value=target[property];return typeof value==='function'?value.bind(target):value;}});
}
async function turnPicture(blob,degrees){
  const bitmap=await createImageBitmap(blob),sideways=degrees%180!==0,canvas=document.createElement('canvas');canvas.width=sideways?bitmap.height:bitmap.width;canvas.height=sideways?bitmap.width:bitmap.height;
  const context=canvas.getContext('2d');context.translate(canvas.width/2,canvas.height/2);context.rotate(degrees*Math.PI/180);context.drawImage(bitmap,-bitmap.width/2,-bitmap.height/2);bitmap.close?.();
  const type=['image/jpeg','image/png','image/webp'].includes(blob.type)?blob.type:'image/png';
  return new Promise((resolve,reject)=>canvas.toBlob(out=>out?resolve(out):reject(new Error('The picture could not be turned.')),type,.95));
}
// A PDF or a picture that is open and has loaded can be turned; the app is told, so Edit > Rotate is on or off.
function canRotate(){return bookLoaded&&!!currentBook&&$('reader-backdrop').classList.contains('open')&&(currentBook.format==='PDF'||isImageFormat(currentBook.format));}
/* The pages of a PDF of this computer that has loaded can be deleted or moved (Edit > Delete Pages, Move Pages): a book of a shared library is on another computer, and a picture or a text book has no pages to take out. */
function canEditPages(){return canRotate()&&currentBook.format==='PDF'&&!currentBook.remote&&!String(currentBook.id).startsWith('h');}
/* Edit > Rotate, Insert Pages, Delete Pages and Move Pages are in the menu only while a PDF is open (1.9.15): the app is told when one is, and Rotate is on only for it. */
function isPdfOpen(){return canRotate()&&currentBook.format==='PDF';}
function reportRotatable(){try{window.leaf?.pdfOpen?.(isPdfOpen());window.leaf?.rotatable?.(isPdfOpen());window.leaf?.pagesEditable?.(canEditPages());}catch{}}
// What a close asks about: pen markings, pages that were turned, or pages that were deleted or moved (the book that is open is the changed book).
function hasMarkup(){return pdfInk.hasStrokes()||(readerRotation!==0&&canRotate())||(!!currentBook?.pageEditOf&&$('reader-backdrop').classList.contains('open'));}
// ---- The next book of a collection. A forward turn at the very end of a book that is one of a numbered collection (src.js nextBookToRead: "Batman 1" -> "Batman 2") opens the next book by itself. Every forward turn of every format asks hopAtEnd() first:
// the key and the click at the edge (navigatePage), the footer arrow, and for a PDF or a comic the code that turns its pages (advancePdf, advanceComic): there the turn is swallowed at the end, so it is asked before. The press must be a deliberate one (next-book.js).
let lastForwardAt=0,hopCooldownUntil=0,lastBookToast='',turnRepeats=false;
function bookEndHere(){
  if(!currentBook||!bookLoaded||bookOpening||bookFailed||hopping)return false;
  const format=currentBook.format;
  if(format==='EPUB'||format==='KEPUB')return !!rendition&&epubAtEnd(rendition.currentLocation?.());
  if(foliateReader)return !!foliateReader.lastLocation&&foliatePosition(foliateReader,foliateReader.lastLocation).atEnd===true;
  if(format==='PDF'){
    if(!pdfDoc||pdfContinuous||$('viewer').classList.contains('is-turning'))return false;
    if(isAnimation()){const panels=pdfPanelCache.get(pdfPage)?.panels;return pdfPage===pdfDoc.numPages&&!!panels&&pdfPanelIndex>=panels.length-1;}
    const pages=pageGroup(pdfDoc.numPages,pdfPage);return pages[pages.length-1]>=puzzleEnds(pdfDoc.numPages).last;
  }
  if(isVisualFormat(format)){
    if(!comicPages.length||$('viewer').classList.contains('is-turning'))return false;
    if(isAnimation()){const panels=comicPanelCache.get(comicIndex)?.panels;return comicIndex===comicPages.length-1&&!!panels&&comicPanelIndex>=panels.length-1;}
    const pages=pageGroup(comicPages.length,comicIndex+1);return pages[pages.length-1]>=puzzleEnds(comicPages.length).last;
  }
  return false;
}
function hopAtEnd(){syncNextBookButton();
  const now=Date.now(),sincePress=turnRepeats?0:now-lastForwardAt;lastForwardAt=now;
  if(!bookEndHere()||!shouldGoOn({atEnd:true,sincePress,reading:voiceOn,hopping,coolingDown:now<hopCooldownUntil}))return false;
  const found=nextBookToRead(currentBook),action=nextBookAction(found,{markup:hasMarkup(),toldLast:lastBookToast===currentBook.id});
  if(action==='last'){lastBookToast=currentBook.id;toast('That was the last book of '+found.name+'.');return false;}
  if(action==='markup'){toast('This book has pen markings or turned pages that are not saved. Close it first to decide; then the next book can open.');return false;}
  if(action!=='open')return false;
  void hopToBook(found.book);return true;
}
// The book that was finished is saved by openReader (its position with the last page, the time read) before the next one starts; fullscreen stays as it is; a book that was read to its end before starts again at its first page.
function fromTheStart(book){return {...book,progress:{...book.progress,value:0,page:1,scene:0,offset:0,locator:null,atEnd:false}};}
async function hopToBook(next){
  const previous=currentBook;hopping=true;hopCooldownUntil=Date.now()+1500;
  try{
    toast('Next: '+(next.title||next.filename));await openReader(next,{fromStart:bookIsRead(next)});
    if(bookFailed&&currentBook?.id===next.id&&previous){toast('"'+(next.title||next.filename)+'" could not be opened. Back to "'+(previous.title||previous.filename)+'".');await openReader(previous);}   // (the book that was finished was saved: it comes back at its end)
  }
  catch(error){console.warn('The next book could not be opened:',error);}
  finally{hopping=false;hopCooldownUntil=Date.now()+900;syncNextBookButton();}
}
// The footer arrow is greyed at the last page of a PDF or a comic by the code that draws the page; when a next book is waiting it is made to work again, and says so.
function syncNextBookButton(){
  const button=$('reader-next');if(!button)return;
  if(!button.disabled){if(button.dataset.nextBook&&!bookEndHere()){delete button.dataset.nextBook;button.title=button.dataset.plainTitle||'Next Page';}return;}
  if(voiceOn||!bookEndHere())return;
  const found=nextBookToRead(currentBook);if(!found.book)return;
  if(!button.dataset.nextBook)button.dataset.plainTitle=button.title;
  button.dataset.nextBook=found.book.id;button.title='Next Book: '+(found.book.title||found.book.filename);button.disabled=false;
}
// (what the person's last key press or click was, told before the page turns on it: a key that repeats, the second click of a double click)
function wireNextBookButton(){
  window.addEventListener('keydown',event=>{turnRepeats=event.repeat===true;},true);window.addEventListener('click',event=>{turnRepeats=event.detail>1;},true);
  const button=$('reader-next');if(button&&typeof MutationObserver!=='undefined')new MutationObserver(syncNextBookButton).observe(button,{attributes:true,attributeFilter:['disabled']});
}
export async function rotateBook(){
  if(!canRotate())return;
  if(pdfInk.hasStrokes()){toast('Save or take away the pen markings before turning the pages.');return;}
  pendingRotation=(readerRotation+90)%360;
  rotatingBook=true;
  try{await openReader(currentBook);}finally{rotatingBook=false;}
}
// The time a book is read for is counted while it is open and showing, and reported to the library (All Books > Time Read) every half minute and when the book is closed or the window hidden.
const readClock=createReadClock({active:()=>(!document.hidden||!!audioPlayer?.isPlaying())&&!!currentBook&&$('reader-backdrop').classList.contains('open'),bookId:()=>currentBook?.id||null,
  send:(id,seconds)=>{fetch('/api/book/'+id+'/read-time',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({seconds}),keepalive:true}).then(response=>response.ok?response.json():null).then(done=>{if(done)window.dispatchEvent(new CustomEvent('leaf-read-time',{detail:done}));}).catch(()=>{});}});
if(typeof window!=='undefined'){window.setInterval(()=>readClock.tick(),TICK_MS);window.addEventListener('beforeunload',()=>readClock.settle());document.addEventListener('visibilitychange',()=>{if(document.hidden)readClock.settle();});}
// Closing a book that has pen markings asks first: "Yes" writes them into a new copy of the book (the original is never changed), "No" leaves them out.
const INK_SAVE_LIMIT=1024**3;
function inkDialogOpen(){return !$('ink-dialog').hidden;}
function hideInkDialog(){$('ink-dialog').hidden=true;}
export function requestCloseReader(){
  if(!$('reader-backdrop').classList.contains('open')||inkDialogOpen())return;
  if(!hasMarkup()){closeReader();return;}
  const yes=$('ink-dialog-yes'),no=$('ink-dialog-no'),note=$('ink-dialog-note');yes.disabled=false;no.disabled=false;note.hidden=true;note.textContent='';$('ink-dialog').hidden=false;yes.focus();
}
// pdf.js writes the strokes as ink annotations after the original bytes of the file; the result goes to the book's own folder as a new file (or, for a computer reading a shared library, is downloaded).
async function saveInkCopy(){
  if(currentBook&&isImageFormat(currentBook.format)&&turnedPicture)return saveTurnedPicture();
  if(currentBook?.pageEditOf)return savePageEdits();
  if(!currentBook||currentBook.format!=='PDF'||!pdfDoc)throw new Error('This book is no longer open.');
  if(Number(currentBook.bytes)>INK_SAVE_LIMIT)throw new Error('This book is too large (over 1 GB) to save with pen markings.');
  const entries=inkAnnotations(pdfInk.pages());if(!entries.length&&!readerRotation)throw new Error('There are no markings to save.');
  const storage=pdfDoc.annotationStorage;let bytes;
  try{for(const {key,value} of entries)storage.setValue(key,value);if(readerRotation)storage.setValue('leaf-page-rotation',readerRotation);bytes=await pdfDoc.saveDocument();}finally{for(const {key} of entries)storage.remove(key);storage.remove('leaf-page-rotation');}
  if(['127.0.0.1','localhost','::1'].includes(location.hostname)){
    const response=await fetch('/api/book/'+currentBook.id+'/annotated',{method:'POST',headers:{'Content-Type':'application/pdf'},body:bytes}),result=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(result.error||'The copy could not be written.');window.dispatchEvent(new CustomEvent('leaf-library',{detail:result.library}));return result.name;
  }
  const name=String(currentBook.filename||'book.pdf').replace(/\.pdf$/i,'')+' (with pen markings).pdf',blob=new Blob([bytes],{type:'application/pdf'}),url=URL.createObjectURL(blob),link=document.createElement('a');try{await saveCachedBook(currentBook,blob,{markedUp:true});}catch(error){console.warn('The marked up copy could not be kept for offline reading:',error);}link.href=url;link.download=name;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);return name;
}
// A picture that was turned: the turned picture itself is the copy (a JPEG, PNG or WEBP stays what it is; any other picture is saved as a PNG).
async function saveTurnedPicture(){
  const blob=turnedPicture,extension=blob.type==='image/jpeg'?'jpg':blob.type==='image/webp'?'webp':'png';
  if(['127.0.0.1','localhost','::1'].includes(location.hostname)){
    const response=await fetch('/api/book/'+currentBook.id+'/annotated?ext='+extension,{method:'POST',headers:{'Content-Type':blob.type},body:blob}),result=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(result.error||'The copy could not be written.');window.dispatchEvent(new CustomEvent('leaf-library',{detail:result.library}));return result.name;
  }
  const name=String(currentBook.filename||'picture').replace(/\.[A-Za-z0-9]{1,8}$/,'')+' (with pen markings).'+extension,url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=name;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);return name;
}
// ---- Print (the printer button at the bottom right, or Ctrl+P): the page or the two pages on the screen, or the pages typed, on a printer chosen from the list, portrait or landscape.
// Each page is rendered here as a picture (a PDF page, a comic or picture page; a book with no fixed pages, such as an EPUB, prints what is on the screen) and handed to the app, which prints them.
let printState=null;
function printAvailable(){return !!(window.leaf?.listPrinters&&window.leaf?.printPages);}
function printDialogOpen(){return printState!==null;}   // (the dialog is put away for a moment while the page is photographed: it is still the one that has the keyboard)
function printTarget(){   // what the book can print: pages (of a PDF or of pictures) or just the screen
  if(!currentBook||!bookLoaded)return null;
  if(currentBook.format==='PDF'&&pdfDoc){const total=pdfDoc.numPages;return{kind:'pdf',total,pages:pageGroup(total,pdfPage)};}
  if(isVisualFormat(currentBook.format)&&comicPages.length){const total=comicPages.length;return{kind:'images',total,pages:isAnimation()?[comicIndex+1]:pageGroup(total,comicIndex+1)};}
  if(reflowableFormats.has(currentBook.format))return{kind:'screen',total:1,pages:[1]};
  return null;
}
async function printShape(target){   // the first page's shape sets the orientation that is offered first
  try{
    if(target.kind==='pdf'){const view=(await pdfDoc.getPage(target.pages[0])).getViewport({scale:1});return orientationFor(view.width,view.height);}
    if(target.kind==='images'){const record=comicPages[target.pages[0]-1],bitmap=await createImageBitmap(await comicRecordBlob(record)),shape=orientationFor(bitmap.width,bitmap.height);bitmap.close?.();return shape;}
    const box=$('viewer').getBoundingClientRect();return orientationFor(box.width,box.height);   // (a book with no fixed pages: the screen)
  }catch{}
  return 'portrait';
}
function printError(message){const error=$('print-error');error.textContent=message||'';error.hidden=!message;}
function printBusy(busy,text='',sending=false){for(const id of ['print-printer','print-portrait','print-landscape','print-go'])$(id).disabled=busy;if(busy)$('print-preview-prev').disabled=$('print-preview-next').disabled=true;else if(printState)previewNavUpdate(printState);$('print-pages').disabled=busy||printState?.target.kind==='screen';$('print-cancel').disabled=$('print-x').disabled=busy&&sending;const note=$('print-progress');note.textContent=text;note.hidden=!busy;}
// force: the job is over, or the book is being closed. Once the pages are with the printer they cannot be called back, so until the printer has answered Cancel, the x and Esc leave the menu (and its words) where it is.
export function closePrintDialog(force=false){
  if(!printState)return;
  if(printState.job?.sending&&!force)return;
  if(printState.job)printState.job.cancelled=true;
  previewCleanup(printState);
  $('print-backdrop').classList.remove('open');document.documentElement.classList.remove('print-capture');document.removeEventListener('keydown',onPrintKey,true);
  const back=printState.previous;printState=null;if(back?.isConnected)back.focus?.({preventScroll:true});
}
function onPrintKey(event){
  if(!printDialogOpen())return;
  if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closePrintDialog();}
  else if(event.key==='Enter'&&event.target?.tagName!=='SELECT'&&event.target?.tagName!=='BUTTON'){event.preventDefault();event.stopPropagation();runPrint();}
  else if((event.ctrlKey||event.metaKey)&&!event.altKey&&(event.key==='p'||event.key==='P')){event.preventDefault();event.stopPropagation();}
  else if(event.key==='Tab'){const order=[...$('print-backdrop').querySelectorAll('select,input,button')].filter(element=>!element.disabled&&element.offsetParent!==null&&!(element.type==='radio'&&!element.checked)),at=order.indexOf(document.activeElement);if(event.shiftKey&&at<=0){event.preventDefault();order.at(-1).focus();}else if(!event.shiftKey&&(at<0||at===order.length-1)){event.preventDefault();order[0].focus();}}
  else event.stopPropagation();   // (no page turns, zooming or search behind the dialog)
}
export async function openPrintDialog(){
  if(!printAvailable()||printDialogOpen())return;
  const target=printTarget();if(!target){toast(currentBook&&!bookLoaded?'Wait until the book has opened to print it.':'This book cannot be printed.');return;}
  // With the book's own page numbers (the footer) the box takes those, as long as the pages on the screen have one that leads back to them; otherwise (the front of the book, labels that repeat) it takes places in the file, and says so.
  const labels=target.kind==='pdf'?target.pages.map(readerPageLabel):target.pages.map(String),numbered=labels.every(label=>/^\d+$/.test(label)),usesBookNumbers=target.kind==='pdf'&&!!pdfPageNumbering&&numbered&&labels.every((label,at)=>pageForTypedNumber(label)===target.pages[at]);
  const resolve=usesBookNumbers?number=>pageForTypedNumber(String(number)):number=>(number>=1&&number<=target.total?number:null);
  printState={target,resolve,previous:document.activeElement,job:null,printers:[],label:usesBookNumbers?readerPageLabel:String,preview:{token:0,pages:[],index:0,cache:new Map(),timer:0,shown:null,screen:null,screenError:''}};
  const pagesField=$('print-pages'),select=$('print-printer');
  printError('');printBusy(false);$('print-heading').textContent='Print';
  pagesField.disabled=target.kind==='screen';pagesField.value=target.kind==='screen'?'The page on the screen':formatPageList(usesBookNumbers?labels.map(Number):target.pages);
  const typing='Type page numbers or ranges such as 5, 3-6 or 1, 4, 8-9';
  $('print-hint').textContent=target.kind==='screen'?'This book has no fixed pages, so the page you are looking at is printed as it appears.':usesBookNumbers?typing+': the numbers shown at the bottom left.':'The file has '+target.total+(target.total===1?' page':' pages')+'. '+typing+(pdfPageNumbering?', counting the pages of the file from the first one (not the numbers printed in the book).':'.');
  select.replaceChildren();const waiting=document.createElement('option');waiting.textContent='Looking for printers…';waiting.value='';select.appendChild(waiting);select.disabled=true;$('print-go').disabled=true;
  if(target.kind==='screen'){const started=printState;document.addEventListener('keydown',onPrintKey,true);await previewScreen(started);if(printState!==started)return;}
  $('print-backdrop').classList.add('open');document.addEventListener('keydown',onPrintKey,true);$('print-cancel').focus();   // (the keyboard is in the menu from the first moment, even when the book was a page frame)
  const state=printState;previewSheetUpdate();const firstPreview=refreshPrintPreview(state,{reset:true});const [shape,printers]=await Promise.all([printShape(target),Promise.resolve().then(()=>window.leaf.listPrinters()).catch(()=>[])]);
  $(shape==='landscape'?'print-landscape':'print-portrait').checked=true;previewSheetUpdate();
  if(printState!==state)return;
  select.replaceChildren();
  if(!printers.length){const none=document.createElement('option');none.value='';none.textContent='No printer found.';select.appendChild(none);select.disabled=true;$('print-go').disabled=true;printError('No printer is installed on this computer, or Windows\' print service is not running.');}
  else{for(const printer of printers){const option=document.createElement('option');option.value=printer.name;option.textContent=printer.displayName+(printer.isDefault?' (default)':'');select.appendChild(option);}select.disabled=false;$('print-go').disabled=false;select.value=(printers.find(printer=>printer.isDefault)||printers[0]).name;}
  state.printers=printers;if(!pagesField.disabled){pagesField.focus();pagesField.select();}else if(!select.disabled)select.focus();
  await firstPreview;
}
// ---- the preview of the sheet in the Print menu: the first page that will be printed (the arrows step through the others) as it will lie on the sheet, by the same rules as the printed document (print-pages.js: sheetGeometry, pictureOnSheet).
// The picture is drawn smaller than the printed one (PREVIEW_LONG_SIDE) by the same code that draws the printed one (renderForPrint), and carries the size of the picture that is printed, which is what decides where it lies.
const PREVIEW_PICTURES=6,PREVIEW_DELAY_MS=300;
function previewSheet(){return sheetGeometry($('print-landscape').checked?'landscape':'portrait',paperForLocale(typeof navigator==='undefined'?'':navigator.language));}
function previewSheetUpdate(){
  const state=printState;if(!state)return;
  const sheet=previewSheet(),box=$('print-sheet'),image=$('print-preview-img'),shown=state.preview.shown;
  box.style.setProperty('--sheet-w',String(sheet.widthIn));box.style.setProperty('--sheet-h',String(sheet.heightIn));box.dataset.orientation=sheet.widthIn>sheet.heightIn?'landscape':'portrait';
  if(shown){const at=pictureOnSheet(sheet,shown.width,shown.height);image.style.left=at.left+'%';image.style.top=at.top+'%';image.style.width=at.width+'%';image.style.height=at.height+'%';}
  $('print-preview-note').textContent='Shown on '+sheet.paper+' paper; the printer\'s own paper is used when it prints.';
}
function previewNavUpdate(state){
  const p=state.preview,count=p.pages.length,more=count>1,prev=$('print-preview-prev'),next=$('print-preview-next');
  prev.hidden=next.hidden=!more;prev.disabled=!more||p.index<=0;next.disabled=!more||p.index>=count-1;
  $('print-preview-caption').textContent=state.target.kind==='screen'?'The page on the screen':count?'Page '+state.label(p.pages[p.index])+(more?' · '+(p.index+1)+' of '+count:''):'';
}
function previewShow(state,picture,message){
  if(printState!==state)return;
  const image=$('print-preview-img'),empty=$('print-preview-empty');
  state.preview.shown=picture?{width:picture.width,height:picture.height}:null;
  if(picture){image.src=picture.url;image.alt='Preview of '+(state.target.kind==='screen'?'the page on the screen':'page '+state.label(state.preview.pages[state.preview.index]))+' on the sheet';image.hidden=false;empty.hidden=true;}
  else{image.hidden=true;image.removeAttribute('src');empty.textContent=message||'';empty.hidden=!message;}
  previewSheetUpdate();
}
async function previewPicture(state,number){
  const p=state.preview,hit=p.cache.get(number);
  if(hit){p.cache.delete(number);p.cache.set(number,hit);return hit;}
  const made=await renderForPrint(state.target,number,null,PREVIEW_LONG_SIDE),blob=new Blob([made.data],{type:made.type==='png'?'image/png':'image/jpeg'}),picture={url:URL.createObjectURL(blob),width:made.width,height:made.height};
  if(printState!==state){URL.revokeObjectURL(picture.url);return picture;}
  p.cache.set(number,picture);
  while(p.cache.size>PREVIEW_PICTURES){const oldest=p.cache.keys().next().value;URL.revokeObjectURL(p.cache.get(oldest).url);p.cache.delete(oldest);}
  return picture;
}
async function previewScreen(state){
  try{
    const shot=await photographScreen(null),blob=new Blob([shot.data],{type:'image/png'}),bitmap=await createImageBitmap(blob),picture={url:URL.createObjectURL(blob),width:bitmap.width,height:bitmap.height};bitmap.close?.();
    if(printState!==state){URL.revokeObjectURL(picture.url);return;}
    state.preview.screen=picture;
  }catch(error){if(printState===state)state.preview.screenError=error?.message||'The page could not be photographed for the preview.';}
}
async function refreshPrintPreview(state,{reset=false}={}){
  if(printState!==state||state.job)return;
  const p=state.preview,token=++p.token,parsed=state.target.kind==='screen'?{pages:[1]}:parsePageRanges($('print-pages').value,{resolve:state.resolve,max:state.target.total});
  if(parsed.error){p.pages=[];p.index=0;previewNavUpdate(state);previewShow(state,null,'Type the pages to print to see a preview.');return;}
  const same=p.pages.length===parsed.pages.length&&p.pages.every((page,at)=>page===parsed.pages[at]);
  p.pages=parsed.pages;if(!same||reset)p.index=0;p.index=Math.min(p.index,p.pages.length-1);previewNavUpdate(state);
  if(state.target.kind==='screen'){previewShow(state,p.screen,p.screenError||'The page could not be photographed for the preview.');return;}
  $('print-sheet').classList.add('loading');
  try{
    const picture=await previewPicture(state,p.pages[p.index]);
    if(printState!==state||p.token!==token)return;
    previewShow(state,picture,'');
  }catch(error){
    if(printState!==state||p.token!==token)return;
    console.warn('The print preview could not be drawn:',error);previewShow(state,null,'The preview could not be drawn.');
  }finally{if(printState===state&&p.token===token)$('print-sheet').classList.remove('loading');}
}
function schedulePrintPreview(){const state=printState;if(!state)return;clearTimeout(state.preview.timer);state.preview.timer=setTimeout(()=>refreshPrintPreview(state),PREVIEW_DELAY_MS);}
function stepPrintPreview(direction){
  const state=printState;if(!state||state.job)return;
  const p=state.preview,next=p.index+direction;if(next<0||next>=p.pages.length)return;
  p.index=next;refreshPrintPreview(state);
}
function previewCleanup(state){
  clearTimeout(state.preview.timer);state.preview.token++;
  for(const picture of state.preview.cache.values())URL.revokeObjectURL(picture.url);state.preview.cache.clear();
  if(state.preview.screen)URL.revokeObjectURL(state.preview.screen.url);state.preview.screen=null;
  const image=$('print-preview-img');image.hidden=true;image.removeAttribute('src');
}
const canvasJpeg=canvas=>new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('A page could not be prepared.')),'image/jpeg',.92));
async function renderForPrint(target,number,job,previewLong=0){
  if(target.kind==='pdf'){
    const page=await pdfDoc.getPage(number),base=page.getViewport({scale:1}),full=printSize(base.width,base.height,PRINT_LONG_SIDE),size=previewLong?printSize(base.width,base.height,Math.min(PRINT_LONG_SIDE,previewLong)):full,viewport=page.getViewport({scale:size.scale}),canvas=document.createElement('canvas');
    canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);
    try{await page.render({canvasContext:context,viewport}).promise;}finally{page.cleanup();}
    const blob=await canvasJpeg(canvas);canvas.width=canvas.height=0;return{type:'jpeg',data:await blob.arrayBuffer(),width:Math.ceil(base.width*full.scale),height:Math.ceil(base.height*full.scale)};
  }
  if(target.kind==='images'){
    const record=comicPages[number-1],blob=await comicRecordBlob(record),bitmap=await createImageBitmap(blob),limit=Math.min(Math.max(bitmap.width,bitmap.height),3300),full=printSize(bitmap.width,bitmap.height,limit),size=previewLong?printSize(bitmap.width,bitmap.height,Math.min(limit,previewLong)):full,canvas=document.createElement('canvas');
    canvas.width=size.width;canvas.height=size.height;const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close?.();
    const out=await canvasJpeg(canvas);canvas.width=canvas.height=0;return{type:'jpeg',data:await out.arrayBuffer(),width:full.width,height:full.height};
  }
  // a book with no fixed pages: what is on the screen. The dialog, the bars, the contents list and any message are put away while the picture is taken (class print-capture), so that only the page is in it.
  return photographScreen(job);
}
// (also taken once when the menu opens, for the preview; the menu is put away for the moment of the picture)
async function photographScreen(job){
  let shot;
  try{
    $('print-backdrop').classList.remove('open');document.documentElement.classList.add('print-capture');await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));await new Promise(resolve=>setTimeout(resolve,150));
    const box=$('viewer').getBoundingClientRect();shot=await window.leaf.captureViewer({x:Math.round(box.left),y:Math.round(box.top),width:Math.round(box.width),height:Math.round(box.height)});
  }finally{document.documentElement.classList.remove('print-capture');if(printState?.job===job)$('print-backdrop').classList.add('open');}
  if(!shot?.ok)throw new Error(shot?.error||'The page could not be captured.');
  return{type:'png',data:shot.png};
}
async function runPrint(){
  const state=printState;if(!state||state.job)return;
  const target=state.target,parsed=target.kind==='screen'?{pages:[1]}:parsePageRanges($('print-pages').value,{resolve:state.resolve,max:target.total});
  if(parsed.error){printError(parsed.error);$('print-pages').focus();return;}
  const printer=$('print-printer').value;if(!printer){printError('Choose a printer.');return;}
  const landscape=$('print-landscape').checked,job={cancelled:false};state.job=job;printError('');
  try{
    const pages=[];
    for(let index=0;index<parsed.pages.length;index++){
      if(job.cancelled)return;
      printBusy(true,'Preparing page '+(index+1)+' of '+parsed.pages.length+'…');
      {const picture=await renderForPrint(target,parsed.pages[index],job);pages.push({type:picture.type,data:picture.data});}
    }
    if(job.cancelled)return;
    printBusy(true,'Sending to the printer…',true);job.sending=true;
    let result;try{result=await window.leaf.printPages({deviceName:printer,landscape,pages});}finally{job.sending=false;}
    if(job.cancelled)return;
    if(!result?.ok)throw new Error(result?.error||'The pages could not be printed.');
    closePrintDialog(true);toast('Sent '+parsed.pages.length+(parsed.pages.length===1?' page':' pages')+' to '+(result.printer||'the printer')+'.');
  }catch(error){if(job.cancelled||printState!==state)return;state.job=null;printBusy(false);printError(error?.message||'The pages could not be printed.');}
}
$('print-go').onclick=runPrint;$('print-cancel').onclick=$('print-x').onclick=()=>closePrintDialog();$('print-backdrop').addEventListener('mousedown',event=>{if(event.target===$('print-backdrop')&&!printState?.job)closePrintDialog();});
$('print-pages').addEventListener('input',()=>{printError('');schedulePrintPreview();});
$('print-portrait').addEventListener('change',previewSheetUpdate);$('print-landscape').addEventListener('change',previewSheetUpdate);
$('print-preview-prev').onclick=()=>stepPrintPreview(-1);$('print-preview-next').onclick=()=>stepPrintPreview(1);
// ---- Edit > Delete Pages and Edit > Move Pages (1.9.13). The window for the pages (page-organizer.js) says which pages and where; the PDF is changed on a copy of the whole file (PDF.js extractPages, page-edit.js) and the book is reopened
// as a book of its own (a file in Leaf's folder, /api/page-edit) at the place the change leaves the reader. That book is marked up: closing it asks the question of the pen markings, Yes puts it over the marked up copy of the book, No throws it away.
let pageOrganizer=null;
function closePageOrganizer(force){pageOrganizer?.close(force);}
/* The changed book is thrown away. options: carry (the time read in it goes to the book it came from, a moment later: the last reports of the reader are still on their way), base and layout (the layout chosen while reading it goes to that book). */
function discardPageEdit(id,options={}){
  const send=()=>fetch('/api/page-edit/'+encodeURIComponent(id)+(options.carry?'?carry=1':''),{method:'DELETE'}).catch(()=>{});
  if(options.base&&options.layout)fetch('/api/book/'+encodeURIComponent(options.base)+'/layout',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({layout:options.layout})}).catch(()=>{});
  if(options.carry)setTimeout(send,400);else send();
}
function pageThumbnail(number){
  const generation=readerGeneration;
  return pdfDoc.getPage(number).then(async page=>{
    const base=page.getViewport({scale:1}),viewport=page.getViewport({scale:170/Math.max(base.width,base.height)}),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.ceil(viewport.width));canvas.height=Math.max(1,Math.ceil(viewport.height));
    const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);
    try{await page.render({canvasContext:context,viewport}).promise;}finally{page.cleanup();}
    return generation===readerGeneration?canvas:null;
  });
}
export function startPageEdit(kind,tell){
  if(!canEditPages()||!pdfDoc){toast(currentBook&&!bookLoaded?'Wait until the book has opened to change its pages.':'The pages of this book cannot be changed here.');return;}
  if(inkDialogOpen()||printDialogOpen()||summaryDialogOpen()||$('controls-backdrop').classList.contains('open'))return;
  if(pageOrganizer?.isOpen()){if(pageOrganizer.isBusy())return;pageOrganizer.close();}   /* (the other item of the menu: the window it asked for replaces this one) */
  if(pdfInk.hasStrokes()){toast('Save or take away the pen markings before changing the pages.');return;}
  if(readerRotation!==0){toast('Turn the pages back to how they were before changing the pages.');return;}
  if(Number(currentBook.bytes)>MAX_EDIT_BYTES){toast('This book is too large (over 500 MB) to change its pages.');return;}
  if(kind==='insert')return startInsertPages(tell);
  if(pdfDoc.numPages<2){toast(kind==='move'?'This book has one page: there is nothing to move.':'This book has one page. A book needs at least one page.');return;}
  pageOrganizer=pageOrganizer||createPageOrganizer({$});
  pageOrganizer.open(kind==='move'?'move':'delete',{total:pdfDoc.numPages,label:readerPageLabel,thumbnail:pageThumbnail,apply:applyPageEdit,note:pageNumberNote()});
}
/* Settings > PDF Tools (1.9.53): the book that is open and loaded, and Rotate / Insert / Delete / Move on a PDF of the library: it is opened in the reader and the tool of the Edit menu is started on it. */
export function openBookId(){return bookLoaded&&currentBook?currentBook.id:null;}
export async function runPageTool(book,kind,tell){
  if(!book)return;
  const ready=()=>!!(currentBook&&currentBook.id===book.id&&bookLoaded&&pdfDoc);
  if(!ready()){await openReader(book);const until=Date.now()+30000;while(Date.now()<until&&!ready()&&$('reader-backdrop').classList.contains('open'))await new Promise(resolve=>setTimeout(resolve,150));}
  if(!ready()){if($('reader-backdrop').classList.contains('open'))toast('The book did not open in time. Try again.');return;}
  if(kind==='rotate'){await rotateBook();return;}
  startPageEdit(kind,tell);
}
function pageNumberNote(){return pdfPageNumbering?'Page numbers are the places of the pages in the file, counting from the first page. The number printed on a page is shown in brackets when it is different.':'';}
/* Edit > Insert Pages (1.9.15). The app's file window picks the pictures (leaf:pick-insert-pictures). Their names say the order (page-edit.js orderPictures: "daw 4", "sdve 5", "qwd 7" go in as 4, 5, 7); a picture without a number, or two with the same number, leaves the order unclear: `tell` (the message window) says so and nothing else happens.
   Where they go is asked next, in the window of the pages. */
async function startInsertPages(tell){
  if(!window.leaf?.pickInsertPictures){toast('Pictures can only be put in a book in the Leaf app.');return;}
  const generation=readerGeneration,book=currentBook;let picked;
  try{picked=await window.leaf.pickInsertPictures();}catch(error){toast('The pictures could not be chosen: '+(error?.message||'unknown error.'));return;}
  if(generation!==readerGeneration||currentBook!==book||!canEditPages()||!pdfDoc||pageOrganizer?.isOpen()||inkDialogOpen()||printDialogOpen()||summaryDialogOpen())return;
  if(picked?.error){toast(picked.error);return;}
  const pictures=picked?.ok&&Array.isArray(picked.pictures)?picked.pictures:[];if(!pictures.length)return;
  const ordered=orderPictures(pictures.map(picture=>picture.name));
  if(ordered.error){(tell||((_title,text)=>toast(text)))(UNCLEAR_ORDER_TITLE,unclearOrderMessage(ordered));return;}
  const sorted=ordered.order.map(at=>pictures[at]);
  pageOrganizer=pageOrganizer||createPageOrganizer({$});
  pageOrganizer.open('insert',{total:pdfDoc.numPages,label:readerPageLabel,thumbnail:pageThumbnail,pictures:sorted.map(picture=>picture.name),apply:change=>applyPageEdit({...change,pictures:sorted}),note:pageNumberNote()});
}
/* A picture the window reads: every kind it can show (PNG, WebP, GIF, BMP, AVIF, and the JPEGs that cannot go in as they are), turned the way it was taken. */
async function decodePicture(bytes){
  const bitmap=await createImageBitmap(new Blob([bytes]));
  try{
    if(bitmap.width*bitmap.height>MAX_PICTURE_PIXELS)throw new Error('it has '+Math.round(bitmap.width*bitmap.height/1e6)+' million pixels');
    const canvas=document.createElement('canvas');canvas.width=bitmap.width;canvas.height=bitmap.height;
    const context=canvas.getContext('2d',{willReadFrequently:true});context.drawImage(bitmap,0,0);
    return {width:canvas.width,height:canvas.height,rgba:context.getImageData(0,0,canvas.width,canvas.height).data};
  }finally{bitmap.close?.();}
}
/* The pictures as the pages of a PDF, each the size of the page it goes in front of (the last page, at the end of the book), upright as that page is shown. */
/* What PDF.js leaves out when pictures are merged into the book (its page labels and Info strings: pdf-restore.js) is read from the book as it is open now. */
async function documentDataOf(){let info=null,labels=null;try{info=(await pdfDoc.getMetadata())?.info||null;}catch{}try{labels=await pdfDoc.getPageLabels();}catch{}return {info,labels};}
async function insertedPicturesPdf(change,total,bookBytes){
  const reference=await pdfDoc.getPage(Math.min(total,Math.max(1,change.before)));
  const view=reference.view,turned=reference.rotate%180!==0,width=Math.abs(view[2]-view[0])||612,height=Math.abs(view[3]-view[1])||792;
  const size=turned?{width:height,height:width}:{width,height},fit=Math.min(1,14400/Math.max(size.width,size.height));reference.cleanup?.();
  return picturesPdf(change.pictures,{sizes:()=>({width:size.width*fit,height:size.height*fit}),decode:decodePicture,maxBytes:Math.max(1,MAX_CHANGED_BYTES*0.95-Number(bookBytes||0))});
}
/* The change: the whole file is read, PDF.js writes the new one, the app keeps it as a book of its own, and the reader opens that book (the window stays as it is: fullscreen is not entered again). */
/* The new PDF is made here and handed to the app (the bytes of the file are let go when this returns); the answer is the record of the changed book. */
async function makePageEdit(change,earlier,generation){
  const baseId=earlier.pageEditOf||earlier.id,total=pdfDoc.numPages,gone=()=>generation!==readerGeneration;
  const bytes=await readWholeBook(earlier.id,MAX_EDIT_BYTES);if(gone())throw new Error('The book was closed.');
  const bookBytes=bytes.length,kept=change.kind==='insert'?await documentDataOf():null;
  let changed=await extractPdfPages(bytes,change.kind==='insert'?insertPageInfos(await insertedPicturesPdf(change,total,bookBytes),change.before):pageInfosFor(change.order,total));if(gone())throw new Error('The book was closed.');
  if(kept)changed=await restoreDocumentData(changed,{info:kept.info,labels:insertLabels(kept.labels,change.before,change.pictures.length)},total+change.pictures.length);
  if(gone())throw new Error('The book was closed.');
  const layout=layoutChangedThisSession&&validLayouts.has(readerLayout)?'&layout='+encodeURIComponent(readerLayout):'',landing=landingPage(change.kind,change.order,change.pages),from=earlier.pageEditOf?'&from='+encodeURIComponent(earlier.id):'';
  const response=await fetch('/api/page-edit?base='+encodeURIComponent(baseId)+'&pages='+(change.kind==='insert'?change.total:change.order.length)+'&page='+landing+layout+from,{method:'POST',headers:{'Content-Type':'application/pdf'},body:changed}),result=await response.json().catch(()=>({}));
  if(!response.ok||!result.book)throw new Error(result.error||'The changed pages could not be kept.');
  if(gone()){discardPageEdit(result.book.id);throw new Error('The book was closed.');}
  return result.book;
}
/* The change: the new PDF is made, the app keeps it as a book of its own, and the reader opens that book (the window stays as it is: fullscreen is not entered again). */
async function applyPageEdit(change){
  const earlier=currentBook,made=await makePageEdit(change,earlier,readerGeneration);
  rotatingBook=true;try{await openReader(made);}finally{rotatingBook=false;}
  /* the book was closed, or another book opened, while the changed one was loading: nothing is left to say or to keep */
  if(currentBook?.id!==made.id||!$('reader-backdrop').classList.contains('open')){discardPageEdit(made.id);return;}
  if(bookFailed){rotatingBook=true;try{await openReader(earlier);}finally{rotatingBook=false;}discardPageEdit(made.id);toast('The book with the changed pages could not be opened, so nothing was changed.');return;}
  if(earlier.pageEditOf)discardPageEdit(earlier.id);
  const count=change.pages.length,noun=count===1?' page':' pages';toast((change.kind==='insert'?'Inserted ':change.kind==='delete'?'Deleted ':'Moved ')+count+noun+'. When you close the book, Leaf asks whether to save the changes.');
}
/* Yes: the changed book is kept as the marked up copy of the book (the app writes it over the copy that is there). Pen markings or a turn made since go into the file first. */
async function savePageEdits(){
  if(!currentBook?.pageEditOf||currentBook.format!=='PDF')throw new Error('This book is no longer open.');
  if(!['127.0.0.1','localhost','::1'].includes(location.hostname))throw new Error('The pages can only be changed in the Leaf app.');
  const entries=inkAnnotations(pdfInk.pages());let bytes=null;
  if((entries.length||readerRotation)&&pdfDoc){const storage=pdfDoc.annotationStorage;try{for(const {key,value} of entries)storage.setValue(key,value);if(readerRotation)storage.setValue('leaf-page-rotation',readerRotation);bytes=await pdfDoc.saveDocument();}finally{for(const {key} of entries)storage.remove(key);storage.remove('leaf-page-rotation');}}
  /* what was read in the changed book (time, the place) is reported to it before it goes into the copy */
  readClock.settle();captureReadingPosition();commitContinuousProgress();flushSave();await new Promise(resolve=>setTimeout(resolve,250));
  if(markReadOnClose())await new Promise(resolve=>setTimeout(resolve,150));   /* (closing the changed book within its last ten pages: the mark reaches the changed book before it goes into the copy) */
  const response=await fetch('/api/page-edit/'+encodeURIComponent(currentBook.id)+'/save',{method:'POST',headers:{'Content-Type':'application/pdf'},...(bytes?{body:bytes}:{})}),result=await response.json().catch(()=>({}));
  if(!response.ok){const failure=new Error(result.error||'The changes could not be saved.');if(response.status===404)failure.noRetry=true;throw failure;}
  window.dispatchEvent(new CustomEvent('leaf-library',{detail:result.library}));return result.name;
}
$('ink-dialog-no').onclick=()=>{const edit=currentBook?.pageEditOf?currentBook.id:'',base=currentBook?.pageEditOf||'',layout=edit&&layoutChangedThisSession&&validLayouts.has(readerLayout)?readerLayout:'';hideInkDialog();closeReader();if(edit)discardPageEdit(edit,{carry:true,base,layout});};
$('ink-dialog-yes').onclick=async()=>{
  const yes=$('ink-dialog-yes'),no=$('ink-dialog-no'),note=$('ink-dialog-note'),edited=!!currentBook?.pageEditOf;yes.disabled=true;no.disabled=true;note.textContent=edited?'Saving the changes…':'Saving a copy with your pen markings…';note.hidden=false;
  try{const name=await saveInkCopy();hideInkDialog();closeReader();toast(edited?'Saved the changes in the marked-up copy: '+name:'Saved a copy with your pen markings: '+name);}
  catch(error){console.warn('Pen markings could not be saved:',error);const reason=error?.message||'unknown error.';note.textContent=(edited?(/^The /.test(reason)?'':'The changes could not be saved: '):'The copy could not be saved: ')+reason+(error?.noRetry?' Choose No to close the book.':' Choose Yes to try again, or No to close without saving.');yes.disabled=error?.noRetry===true;no.disabled=false;}
};
$('reader-manga').addEventListener('click',toggleMangaMode);
$('reader-layout').addEventListener('change',()=>{applyLayout();syncPuzzleOption();syncAnimationOptions();$('reader-layout').blur();});
// The button that shows the contents (three lines) is there only when the book has contents: it follows what is in the panel, whichever way and whenever the panel is filled (an EPUB's own contents, a PDF's outline or the chapters found in its text, the sections of a comic).
function syncContentsButton(){const has=[...$('toc').children].some(item=>item.tagName==='BUTTON'&&item.id!=='reader-toc-close');$('reader-toc-toggle').hidden=!has;if(!has)$('reader').classList.remove('toc-open');}
$('reader-toc-toggle').onclick=()=>$('reader').classList.toggle('toc-open');$('reader-toc-close').onclick=()=>$('reader').classList.remove('toc-open');syncContentsButton();new MutationObserver(syncContentsButton).observe($('toc'),{childList:true});
$('reader-fullscreen').onclick=()=>setReaderFullscreen('toggle-single');$('reader-fullscreen-2').onclick=()=>setReaderFullscreen('toggle-span');
// Only the desktop app can stretch its window over two monitors; in a browser (a phone, another computer) the button is not shown. The app tells the page when a span ends by itself (a monitor unplugged).
if(!window.leaf?.setFullscreen)$('reader-fullscreen-2').hidden=true;
if(window.leaf?.onFullscreenChanged)window.leaf.onFullscreenChanged(mode=>{if(!readerFullscreen&&!$('reader-backdrop').classList.contains('open'))return;readerFullscreen=mode!=='off';readerFullscreenSpan=mode==='span';if(!fullscreenPending)fullscreenWanted=currentFullscreenMode();syncFullscreenButtons();});$('viewer').addEventListener('dblclick',event=>handlePageDoubleClick(event));$('reader').addEventListener('contextmenu',handleReaderContextMenu);
// Leaf closed into the tray (Minimize to Tray) while a book is open in fullscreen: the window is made a normal one when it is put away, and when it is shown again the book goes fullscreen again,
// the way every book opens: across two monitors when two are connected, else on this one.
let resumeFullscreenAfterTray=false;
if(window.leaf?.onTrayVisibility)window.leaf.onTrayVisibility(state=>{
  const open=$('reader-backdrop').classList.contains('open');
  if(state==='hidden'){resumeFullscreenAfterTray=resumeFullscreenAfterTray||((open||bookOpening)&&fullscreenWanted!=='off');return;}   // (a second close while the first is under way does not take the wish away; every 'hidden' is followed by a 'shown')
  const again=resumeFullscreenAfterTray;resumeFullscreenAfterTray=false;
  if(again&&open&&!bookOpening)void enterBookFullscreen();
});
$('viewer').addEventListener('pointerdown',event=>{lastPointerType=event.pointerType;},true);$('viewer').addEventListener('pointerdown',handlePagePointerDown);$('viewer').addEventListener('pointermove',handlePagePointerMove);$('viewer').addEventListener('pointerup',handlePagePointerUp);$('viewer').addEventListener('pointercancel',handlePagePointerUp);$('viewer').addEventListener('click',event=>handlePageClick(event));$('viewer').addEventListener('pointermove',event=>{if(event.pointerType==='touch'||!isPdfAnnotatable()||!annotationsAllowed())return;const wrap=event.target?.closest?.('.pdf-page-wrap');if(wrap)void ensurePdfTextLayer(wrap);},{passive:true});$('viewer').addEventListener('pointerdown',pdfPointerDown,true);bindTouchSelect($('viewer'),{kind:'pdf'});document.addEventListener('mouseup',event=>{const press=pdfPress;pdfPress=null;if(press&&isPdfAnnotatable())setTimeout(()=>capturePdfSelection(press,{x:event.clientX,y:event.clientY}),0);});document.addEventListener('selectionchange',()=>{if(selectionMenu?.engine!=='pdf')return;const selection=window.getSelection();if(!selection||selection.isCollapsed)hideSelectionMenu();});
document.querySelector('.reader-content').addEventListener('click',event=>{if(event.target===event.currentTarget)handlePageClick(event);});   // (the empty strip beside the book area, while the window is stretched over two monitors of different sizes: it turns the page as the edge of the box does)
$('reader-close').onclick=requestCloseReader;
// The red x right of it exits the application (not in a browser, which has no application to exit).
if(window.leaf?.quitApp)$('reader-quit').onclick=()=>window.leaf.quitApp();else $('reader-quit').hidden=true;
$('reader-scrub-range').addEventListener('input',event=>previewReaderPage(event.target.value));$('reader-scrub-range').addEventListener('change',event=>{navigateToPage(event.target.value);readerScrubbing=false;$('reader-scrubber').classList.remove('is-scrubbing');updateScrubChapterLabel(readerScrubCurrent);});$('reader-scrub-range').addEventListener('pointerup',()=>{readerScrubbing=false;$('reader-scrubber').classList.remove('is-scrubbing');updateScrubChapterLabel(readerScrubCurrent);});$('page-input').addEventListener('focus',event=>{const input=event.target;setTimeout(()=>{if(document.activeElement===input)input.select();});});$('page-input').addEventListener('input',fitPageInput);$('page-input').addEventListener('blur',revertPageInput);
$('page-input').addEventListener('keydown',event=>{if(event.isComposing)return;if(event.key==='Enter'){event.preventDefault();event.stopPropagation();commitPageInput();}else if(event.key==='Escape'){event.preventDefault();event.stopPropagation();revertPageInput();event.target.blur();}});
$('reader-prev-chapter').onclick=()=>goToChapter(-1);$('reader-next-chapter').onclick=()=>goToChapter(1);
$('reader-zoom-range').addEventListener('input',event=>setZoom(event.target.value,false));$('reader-zoom-range').addEventListener('change',event=>setZoom(event.target.value,true));$('reader-zoom-out').onclick=()=>setZoom(readerZoom-10,true);$('reader-zoom-in').onclick=()=>setZoom(readerZoom+10,true);
$('reader-text-smaller').onclick=()=>{textFontSize=Math.max(70,textFontSize-10);updateTextControls();saveTextPreferences();};$('reader-text-larger').onclick=()=>{textFontSize=Math.min(200,textFontSize+10);updateTextControls();saveTextPreferences();};fillFontSelect($('reader-font-select'));$('reader-font-select').addEventListener('change',saveTextPreferences);wireNextBookButton();$('selection-copy').onclick=copySelection;$('selection-annotate').onclick=()=>openAnnotationSheet('create');$('reader-annotations-toggle').onclick=()=>toggleAnnotationsPanel();$('annotations-close').onclick=()=>toggleAnnotationsPanel(false);$('annotation-sheet-close').onclick=closeAnnotationSheet;$('annotation-sheet-create').onclick=createAnnotation;$('annotation-sheet-save').onclick=saveAnnotationEdit;$('annotation-sheet-cancel').onclick=()=>{if(annotationSheet){annotationSheet.mode='view';annotationSheet.color=annotationById(annotationSheet.id)?.color||annotationSheet.color;renderAnnotationSheet();}};$('annotation-sheet-edit').onclick=()=>{if(annotationSheet){annotationSheet.mode='edit';renderAnnotationSheet();setTimeout(()=>$('annotation-sheet-note-input').focus(),50);}};$('annotation-sheet-delete').onclick=()=>{if(annotationSheet?.id)armDelete(annotationSheet.id,$('annotation-sheet-delete'),()=>deleteAnnotation(annotationSheet.id));};$('annotation-sheet-more').onclick=()=>{if(annotationSheet){annotationSheet.expanded=!annotationSheet.expanded;renderAnnotationSheet();}};$('annotation-sheet').addEventListener('click',event=>{if(event.target===$('annotation-sheet'))closeAnnotationSheet();});document.addEventListener('pointerdown',event=>{if(!event.target?.closest?.('#selection-menu, #word-definition'))hideSelectionMenu();},true);$('word-definition-close').onclick=()=>hideWordDefinition();$('word-definition').addEventListener('mousedown',event=>event.preventDefault());$('word-definition-save').onclick=saveDefinitionToLexicon;onLexiconChange(()=>{if(definitionAnswer)syncLexiconButton();});
$('reader-print').onclick=openPrintDialog;if(!printAvailable())$('reader-print').hidden=true;   // (a browser has no printer to choose: the desktop app does)
$('viewer').addEventListener('wheel',event=>{if(!event.ctrlKey)return;event.preventDefault();setZoom(readerZoom+(event.deltaY<0?10:-10),true,0,false,{x:event.clientX,y:event.clientY});},{passive:false});

function chapterForPage(page){let match=null;for(const chapter of readerChapters){if(chapter.page>page)break;match=chapter;}return match;}
// The name of where the page is, shown under the page number above the circle of the scrubber: the section the page belongs to, else its chapter, else nothing (the ones the title of the reader shows).
function updateScrubChapterLabel(page){const label=$('reader-scrub-chapter'),{last}=visiblePageRangeFor(page),{chapter,section}=headingsForPage(readerChapters,readerSections,last),name=section?.label||chapter?.label||'';label.textContent=name;label.hidden=!name;placeScrubBubble();}
// The page number (and the name under it) sit right over the circle: the circle runs along the track from 6px in to 6px short of its end. The name is kept inside the scrubber (--scrub-label-shift).
function placeScrubBubble(){const bubble=$('reader-scrub-page'),track=$('reader-scrub-track'),scrubber=$('reader-scrubber'),label=$('reader-scrub-chapter');if(!bubble||!track||!scrubber||!label)return;const total=Math.max(1,readerPageCount),fraction=scrubShare(total<=1?0:(readerScrubCurrent-1)/(total-1)),x=track.offsetLeft+6+fraction*Math.max(0,track.clientWidth-12);bubble.style.left=x+'px';label.style.removeProperty('--scrub-label-shift');if(label.hidden)return;const room=scrubber.clientWidth,half=Math.min(label.offsetWidth,room)/2,shift=x<half?half-x:x>room-half?room-half-x:0;label.style.setProperty('--scrub-label-shift',Math.round(shift)+'px');}
function renderChapterTicks(){const container=$('reader-chapter-ticks'),track=$('reader-scrub-track');if(!container||!track)return;container.replaceChildren();const width=track.clientWidth,total=Math.max(1,readerPageCount);for(const chapter of readerChapters){if(chapter.page<1||chapter.page>total)continue;const tick=document.createElement('span');tick.className='reader-chapter-tick';const progress=total<=1?0:(chapter.page-1)/(total-1);tick.style.left=(6+scrubShare(progress)*Math.max(0,width-12))+'px';container.appendChild(tick);}}
// The pages on screen: a two-page layout shows a spread, so a chapter that starts on the right-hand page is
// already "here" for the next-chapter button and the left-hand page is what the previous-chapter button leaves from.
function visiblePageRange(){
  if(currentBook?.format==='PDF'&&pdfDoc&&!isAnimation()){const pages=pageGroup(pdfDoc.numPages,pdfPage);return {first:pages[0],last:pages[pages.length-1]};}
  if(currentBook&&isVisualFormat(currentBook.format)&&comicPages.length&&!isAnimation()){const pages=pageGroup(comicPages.length,comicIndex+1);return {first:pages[0],last:pages[pages.length-1]};}
  return {first:readerScrubCurrent,last:readerScrubCurrent};
}
function visiblePageRangeFor(page){if(currentBook?.format==='PDF'&&pdfDoc&&!isAnimation()){const pages=pageGroup(pdfDoc.numPages,page);return {first:pages[0],last:pages[pages.length-1]};}if(currentBook&&isVisualFormat(currentBook.format)&&comicPages.length&&!isAnimation()){const pages=pageGroup(comicPages.length,page);return {first:pages[0],last:pages[pages.length-1]};}return {first:page,last:page};}
// The number over the circle of the scrubber at the foot: the page, or both pages of a spread ("4–5") in a two-page layout; the cover alone, also where it is shown beside page 2.
function scrubPageLabel(page){const {first,last}=visiblePageRangeFor(page);return first===last||first===1?readerPageLabel(first):readerPageLabel(first)+'–'+readerPageLabel(last);}
// How far along the scrubber a share of the book stands, measured from the left end: as it is, but from the right end in a Manga orientation, where the line runs from right to left and the circle goes from the right end to the left as the pages go on.
function scrubShare(share){const value=Math.max(0,Math.min(1,Number(share)||0));return isManga()?1-value:value;}
function chapterIndexForPage(page){let index=-1;for(let i=0;i<readerChapters.length;i++){if(readerChapters[i].page>page)break;index=i;}return index;}
function updateChapterButtons(){const {first,last}=visiblePageRange();for(const [id,direction] of [['reader-prev-chapter',-1],['reader-next-chapter',1]]){const button=$(id);if(!button)continue;const available=direction>0?chapterIndexForPage(last)+1<readerChapters.length:readerChapters.some(chapter=>chapter.page<first);button.hidden=!readerChapters.length;button.disabled=!available;}}
// The chapter and the section under the title of the reader: the ones the page on screen belongs to (see sections.js).
// A line with nothing to say is not shown; the whole name is its hover text.
function setHeadingLine(id,item){const element=$(id),label=item?.label||'';element.textContent=label;element.hidden=!label;if(label)element.title=label;else element.removeAttribute('title');}
function updateReaderHeadings(page){const {last}=visiblePageRangeFor(page),{chapter,section}=headingsForPage(readerChapters,readerSections,last);setHeadingLine('reader-chapter',chapter);setHeadingLine('reader-section',section);updateScrubChapterLabel(page);}
// Sections come with their chapters (a new list of chapters brings its own sections, or none).
function setReaderSections(sections){const sorted=(sections||[]).filter(section=>section&&String(section.label||'').trim()&&Number.isFinite(Number(section.page))&&Number(section.page)>=1&&Number(section.page)<=Math.max(1,readerPageCount)).map(section=>({...section,label:String(section.label).replace(/\s+/g,' ').trim().slice(0,180),page:Math.round(Number(section.page))})).sort((a,b)=>a.page-b.page);readerSections=sorted;updateReaderHeadings(readerScrubCurrent);}
function setReaderChapters(chapters,sections=[]){const sorted=(chapters||[]).filter(chapter=>chapter&&String(chapter.label||'').trim()&&Number.isFinite(Number(chapter.page))&&Number(chapter.page)>=1&&Number(chapter.page)<=Math.max(1,readerPageCount)).map(chapter=>({...chapter,label:String(chapter.label).replace(/\s+/g,' ').trim(),page:Math.round(Number(chapter.page))})).sort((a,b)=>a.page-b.page);const pages=new Set();readerChapters=sorted.filter(chapter=>{if(pages.has(chapter.page))return false;pages.add(chapter.page);return true;});readerChapters.forEach(chapter=>{chapter.label=chapter.label.slice(0,180);});setReaderSections(sections);renderChapterTicks();updateScrubChapterLabel(readerScrubCurrent);updateChapterButtons(readerScrubCurrent);}
// The chapter buttons move relative to the chapter on screen. A jump that is still under way (the page has not
// changed yet) counts as arrived, so clicking again keeps moving through the chapters instead of repeating the
// same jump; the cursor is dropped as soon as the reader is somewhere else.
let chapterCursor=null;
function goToChapter(direction){
  if(!readerChapters.length)return;
  const {first,last}=visiblePageRange();let index;
  if(direction>0)index=Math.max(chapterIndexForPage(last),chapterCursor??-1)+1;
  else if(chapterCursor!==null)index=chapterCursor-1;// at the start of the chapter last jumped to: the one before it
  else{const current=chapterIndexForPage(first);index=current>=0&&first>readerChapters[current].page?current:current-1;}// past a chapter's start: back to its start; at it: the chapter before
  const chapter=readerChapters[index];if(!chapter)return;chapterCursor=index;
  if(typeof chapter.goTo==='function')chapter.goTo();else navigateToPage(chapter.page);
  updateChapterButtons();
}
// The home button (the house at the bottom of the reader) takes the reader to the book's own table of contents when the
// book has one — the page it names as its contents, not the panel at the side (the three-lines button opens that).
// An EPUB names it in its OPF guide (EPUB 2: <reference type="toc">), in the landmarks of its navigation document
// (EPUB 3), or as a "Contents" entry of the navigation itself; a MOBI in its guide, which foliate reads as landmarks.
function setContentsPageButton(go){const button=$('reader-return-toc');button.hidden=false;button.onclick=go;button.title=button.ariaLabel='Go to the Table of Contents';}
function contentsHrefFromLandmarks(landmarks,toc){const landmark=(landmarks||[]).find(item=>[].concat(item?.type||[]).some(type=>/^toc$/i.test(String(type))))||(landmarks||[]).find(item=>/^(?:table of )?contents$/i.test(String(item?.label||'').trim()));if(landmark?.href)return landmark.href;const entry=flattenToc(toc||[]).find(({item})=>/^(?:table of )?contents$/i.test(String(item.label||'').trim()));return entry?.item?.href||null;}
async function epubContentsHref(){try{const opf=await epub.load(epub.container.packagePath),references=[...(opf?.getElementsByTagName?.('reference')||[])],toc=references.find(reference=>/^toc$/i.test(reference.getAttribute('type')||''));if(toc?.getAttribute('href'))return toc.getAttribute('href');}catch{}return contentsHrefFromLandmarks(epub.navigation?.landmarks,epub.navigation?.toc);}
function flattenToc(items,depth=0,result=[]){for(const item of items||[]){result.push({item,depth});flattenToc(item.subitems||item.items||[],depth+1,result);}return result;}
function epubTocRows(items){const rows=flattenToc(items).map(({item,depth})=>{const section=epub?.spine?.get(item.href),locations=epub?.locations?._locations||[],locationIndex=section?locations.findIndex(cfi=>{try{return epub.locations.epubcfi.parse(cfi).spinePos>=section.index;}catch{return false;}}):-1,approximate=section&&epub?.spine?.spineItems?.length?section.index/epub.spine.spineItems.length:0,page=1+(locationIndex>=0?locationIndex:Math.round(approximate*Math.max(0,readerPageCount-1)));return {label:item.label||item.title||'',page,depth,href:item.href,goTo:()=>rendition?.display(item.href)};});return rows;}
async function pdfDestinationPage(destination){if(!pdfDoc||!destination)return null;try{const dest=typeof destination==='string'?await pdfDoc.getDestination(destination):destination;if(!dest?.length)return null;const first=dest[0];return Number.isInteger(first)?first+1:await pdfDoc.getPageIndex(first)+1;}catch{return null;}}
window.addEventListener('resize',renderChapterTicks);window.addEventListener('resize',placeScrubBubble);
// ---- Search in the book -------------------------------------------------------------------------------
// The search bar at the top of the reader (a magnifier button, a text box and a count). Typing searches the whole
// book and marks every match on the page scrubber in yellow; the button (or Enter) goes to the first match, then
// the next, and back to the first after the last. Ctrl+F opens the bar with the text box ready to type into.
// PDFs are searched through their text (gathered once per book and kept), EPUBs through their sections, and
// MOBI/AZW/FB2 books through the foliate reader's own search; comics and image books have no text to search.
const MAX_SEARCH_MATCHES=3000,SEARCH_DEBOUNCE_MS=220,PDF_TEXT_VERSION=1,COMIC_TEXT_VERSION=1;
let searchIndex=null,searchIndexBuild=null,searchQuery='',searchMatches=[],searchCursor=-1,searchRun=0,searchTimer=null,searchNotice='',epubSearchHighlight=null;
// The round ✕ at the right end of the search box shows while there is text to clear.
function syncSearchClear(){$('reader-search-clear').hidden=!$('reader-search-input').value;}
function resetReaderSearch(){searchRun++;searchIndex=null;searchIndexBuild=null;searchQuery='';searchMatches=[];searchCursor=-1;searchNotice='';epubSearchHighlight=null;clearTimeout(searchTimer);$('reader-search-input').value='';syncSearchClear();$('reader-search-count').textContent='';$('reader-search-marks').replaceChildren();syncSearchNav();}
function openReaderSearch(){if(!$('reader-backdrop').classList.contains('open'))return;$('reader').classList.remove('toc-open');showControls();const input=$('reader-search-input');input.focus();input.select();void ensureSearchIndex();}
function searchKind(){if(!currentBook)return 'none';if(currentBook.format==='PDF')return pdfDoc?'pdf':'none';if(rendition&&epub)return 'epub';if(foliateReader)return 'foliate';if(isVisualFormat(currentBook.format)&&comicPages.length)return 'comic';return 'none';}
function setSearchNotice(text){searchNotice=text;updateSearchCount();}
function updateSearchCount(){syncSearchNav();const label=$('reader-search-count');if(searchNotice){label.textContent=searchNotice;return;}if(!searchQuery){label.textContent='';return;}const kind=searchKind();if(kind==='none'){label.textContent='No text to search.';return;}if(!searchMatches.length){label.textContent=searchIndex||kind==='foliate'?'No matches':'';return;}const total=(searchMatches.length>=MAX_SEARCH_MATCHES?MAX_SEARCH_MATCHES+'+':searchMatches.length);label.textContent=searchCursor>=0?(searchCursor+1)+' of '+total:total+(searchMatches.length===1?' match':' matches');}
// Gathers what the search needs once per book: the text of every PDF page, or every EPUB section loaded.
function ensureSearchIndex(){if(searchIndex||searchIndexBuild)return searchIndexBuild||Promise.resolve(searchIndex);const kind=searchKind(),generation=readerGeneration;if(kind==='pdf')searchIndexBuild=buildPdfSearchIndex(generation);else if(kind==='epub')searchIndexBuild=buildEpubSearchIndex(generation);else if(kind==='comic')searchIndexBuild=buildComicSearchIndex(generation);else searchIndexBuild=Promise.resolve({kind});
  searchIndexBuild=searchIndexBuild.then(index=>{if(generation!==readerGeneration)return null;searchIndex=index;searchIndexBuild=null;setSearchNotice('');if(searchQuery)runSearch(searchQuery);return index;}).catch(error=>{console.warn('Search index could not be built:',error);if(generation===readerGeneration){searchIndexBuild=null;setSearchNotice('Search unavailable.');}return null;});return searchIndexBuild;}
async function buildPdfSearchIndex(generation){const document_=pdfDoc,total=document_.numPages,key=currentBook?.id?readerCacheKey('pdf-text',currentBook):null;let cached=key?await getReaderCache(key):undefined;if(generation!==readerGeneration)return null;
  const usable=value=>Boolean(value&&value.version===PDF_TEXT_VERSION&&Array.isArray(value.pages)&&value.pages.length===total);
  if(!usable(cached)&&currentBook?.remote){setSearchNotice('Asking the host for the text…');const got=await hostFinding('pdf-text');if(generation!==readerGeneration)return null;if(usable(got)){cached=got;if(key)setReaderCache(key,got);}}
  if(usable(cached))return {kind:'pdf',pages:cached.pages};
  const pages=[];for(let number=1;number<=total;number++){if(generation!==readerGeneration||pdfDoc!==document_)return null;if(number%5===1)setSearchNotice('Reading page '+number+' of '+total+'…');let text='';try{const page=await document_.getPage(number),content=await page.getTextContent();text=normalizeText(pageTextFromItems(content.items).text);}catch(error){console.warn('Text of page '+number+' could not be read for searching:',error);}pages.push(text);if(number%10===0)await new Promise(resolve=>setTimeout(resolve,0));}
  if(generation!==readerGeneration)return null;if(key&&pages.some(Boolean))keepFinding(key,{version:PDF_TEXT_VERSION,pages});return {kind:'pdf',pages};}
// A comic's pages have no text of their own: the lettering of each (balloons and captions, read by the text recognizer) is gathered once and kept with the book.
async function buildComicSearchIndex(generation){const pages_=comicPages,total=pages_.length,key=currentBook?.id?readerCacheKey('comic-text',currentBook):null;let cached=key?await getReaderCache(key):undefined;if(generation!==readerGeneration)return null;
  const usable=value=>Boolean(value&&value.version===COMIC_TEXT_VERSION&&Array.isArray(value.pages)&&value.pages.length===total);
  if(!usable(cached)&&currentBook?.remote){setSearchNotice('Asking the host for the lettering…');const got=await hostFinding('comic-text');if(generation!==readerGeneration)return null;if(usable(got)){cached=got;if(key)setReaderCache(key,got);}}
  if(usable(cached)){cached.pages.forEach((text,i)=>{if(!comicLetteringCache.has(i+':ltr'))comicLetteringCache.set(i+':ltr',text);});return {kind:'comic',pages:cached.pages};}
  const pages=[];let failed=0;for(let i=0;i<total;i++){if(generation!==readerGeneration||comicPages!==pages_)return null;setSearchNotice('Reading page '+(i+1)+' of '+total+'…');let text='';try{text=normalizeText(await comicPageLettering(i,false,()=>generation===readerGeneration&&comicPages===pages_));}catch(error){failed++;console.warn('The lettering of page '+(i+1)+' could not be read for searching:',error);}pages.push(text);}
  if(generation!==readerGeneration)return null;if(key&&!failed&&pages.some(Boolean))keepFinding(key,{version:COMIC_TEXT_VERSION,pages});return {kind:'comic',pages};}   // (an index with a page that could not be read is used for this session only: kept, its blank would be believed for good)
async function buildEpubSearchIndex(generation){const book=epub,items=book?.spine?.spineItems||[];for(let i=0;i<items.length;i++){if(generation!==readerGeneration||epub!==book)return null;if(i%5===0)setSearchNotice('Reading section '+(i+1)+' of '+items.length+'…');try{if(!items[i].document)await items[i].load(book.load.bind(book));}catch(error){console.warn('EPUB section could not be read for searching:',error);}}return {kind:'epub',sections:items};}
function scheduleSearch(){clearTimeout(searchTimer);searchTimer=setTimeout(()=>{searchTimer=null;runSearch($('reader-search-input').value);},SEARCH_DEBOUNCE_MS);}
async function runSearch(query){searchQuery=String(query||'');searchMatches=[];searchCursor=-1;const run=++searchRun,kind=searchKind();
  if(!normalizeQuery(searchQuery)||kind==='none'){renderSearchMarks();updateSearchCount();refreshPdfSearchOverlays();if(kind==='foliate')foliateReader?.clearSearch?.();clearEpubSearchHighlight();return;}
  if(kind==='foliate'){await searchFoliate(run);return;}
  const index=await ensureSearchIndex();if(run!==searchRun||!index)return;
  const total=Math.max(1,readerPageCount);
  if(index.kind==='pdf'||index.kind==='comic'){const pages=index.pages;for(let i=0;i<pages.length&&searchMatches.length<MAX_SEARCH_MATCHES;i++){const text=pages[i];if(!text)continue;for(const match of findMatches(text,searchQuery,MAX_SEARCH_MATCHES-searchMatches.length))searchMatches.push({page:i+1,position:i+1+match.offset/Math.max(1,text.length),offset:match.offset,length:match.length});}}
  else if(index.kind==='epub'){const sections=index.sections,count=Math.max(1,sections.length);for(let i=0;i<sections.length&&searchMatches.length<MAX_SEARCH_MATCHES;i++){const section=sections[i];if(!section?.document)continue;let found=[];try{found=section.find(normalizeQuery(searchQuery))||[];}catch{}found=found.filter(hit=>epubHitInBody(section,hit.cfi));found.slice(0,MAX_SEARCH_MATCHES-searchMatches.length).forEach((hit,k)=>{let fraction=null;if(epubLocationsReady&&epub?.locations){try{const percentage=epub.locations.percentageFromCfi(hit.cfi);if(Number.isFinite(percentage))fraction=percentage;}catch{}}if(fraction===null)fraction=(i+(k+0.5)/found.length)/count;searchMatches.push({cfi:hit.cfi,excerpt:hit.excerpt,position:1+fraction*(total-1)});});}}
  if(run!==searchRun)return;renderSearchMarks();updateSearchCount();refreshPdfSearchOverlays();}
// The foliate reader searches section by section and reports as it goes; its own annotations mark the matches on the page.
async function searchFoliate(run){const reader=foliateReader,sections=Math.max(1,reader?.book?.sections?.length||1),total=Math.max(1,readerPageCount);let sectionIndex=0,lastPaint=0;setSearchNotice('Searching…');
  try{for await(const result of reader.search({query:searchQuery,matchCase:false,matchDiacritics:false,matchWholeWords:false})){if(run!==searchRun||reader!==foliateReader)return;if(result==='done')break;if(typeof result.progress==='number'){sectionIndex=Math.max(0,Math.round(result.progress*sections)-1);continue;}
    if(result.subitems?.length){result.subitems.forEach((hit,k)=>{if(searchMatches.length<MAX_SEARCH_MATCHES)searchMatches.push({cfi:hit.cfi,excerpt:hit.excerpt,position:1+((sectionIndex+(k+0.5)/result.subitems.length)/sections)*(total-1)});});if(performance.now()-lastPaint>250){lastPaint=performance.now();renderSearchMarks();}}}}
  catch(error){console.warn('Search failed:',error);}
  if(run!==searchRun)return;setSearchNotice('');renderSearchMarks();updateSearchCount();}
// Yellow lines on the page scrubber, one per match (matches on the same pixel share a line); the current match stands out.
function renderSearchMarks(){const container=$('reader-search-marks'),track=$('reader-scrub-track');if(!container||!track)return;container.replaceChildren();if(!searchMatches.length)return;const width=track.clientWidth,total=Math.max(1,readerPageCount),seen=new Map();
  searchMatches.forEach((match,index)=>{const progress=total<=1?0:Math.max(0,Math.min(1,(match.position-1)/(total-1))),left=Math.round(6+scrubShare(progress)*Math.max(0,width-12));let mark=seen.get(left);if(!mark){mark=document.createElement('span');mark.className='reader-search-mark';mark.style.left=left+'px';container.appendChild(mark);seen.set(left,mark);}if(index===searchCursor)mark.classList.add('current');});}
function clearEpubSearchHighlight(){if(epubSearchHighlight&&rendition){try{rendition.annotations.remove(epubSearchHighlight,'highlight');}catch{}}epubSearchHighlight=null;}
// The button and Enter: the first match, then the next, around to the first again after the last (Shift+Enter goes back).
async function goToSearchMatch(step=1){const input=$('reader-search-input');if(!normalizeQuery(input.value)){openReaderSearch();return;}if(searchTimer){clearTimeout(searchTimer);searchTimer=null;await runSearch(input.value);}else if(input.value!==searchQuery)await runSearch(input.value);
  if(!searchMatches.length){updateSearchCount();return;}const count=searchMatches.length,skipped=puzzleSkipped();let cursor=searchCursor<0?(step>0?-1:0):searchCursor;for(let tries=0;tries<count;tries++){cursor=(cursor+step+count)%count;if(!skipped||!skipped.has(searchMatches[cursor].page))break;}searchCursor=cursor;await showSearchMatch(searchMatches[searchCursor]);}
// Takes the reader to a match (and draws it): the part of going to a match that is the same for Enter and for the arrow buttons.
async function showSearchMatch(match){const kind=searchKind();
  if(kind==='pdf'&&pdfContinuous){await pdfContinuous.goTo(match.page,{fraction:0});refreshPdfSearchOverlays();void revealCurrentPdfSearchHit();}
  else if(kind==='pdf'){const shown=pageGroup(pdfDoc.numPages,pdfPage).includes(match.page)&&!isAnimation();if(shown)refreshPdfSearchOverlays();else{$('viewer').dataset.page='';await showPdfPage(match.page);}if(!isAnimation())void revealCurrentPdfSearchHit();}
  else if(kind==='epub'){clearEpubSearchHighlight();try{await rendition.display(match.cfi);}catch(error){console.warn('Could not show the match:',error);}if(rendition){try{const onYellow=epubBackgroundIsYellow();rendition.annotations.add('highlight',match.cfi,{},null,'leaf-search-hit',{fill:searchHighlightColor(onYellow),'fill-opacity':onYellow?'.55':'.5','mix-blend-mode':'multiply'});epubSearchHighlight=match.cfi;}catch{}}}
  else if(kind==='foliate'){try{await foliateReader.goTo(match.cfi);}catch(error){console.warn('Could not show the match:',error);}}
  else if(kind==='comic'){if(!pageGroup(comicPages.length,comicIndex+1).includes(match.page)||isAnimation()){comicIndex=match.page-1;comicPanelIndex=0;await renderComicSpread();}}
  renderSearchMarks();updateSearchCount();}
// ---- The arrows beside the search box: the closest match on another page ----
// Usable while there are matches.
function syncSearchNav(){const has=searchMatches.length>0;$('reader-search-prev').disabled=!has;$('reader-search-next').disabled=!has;}
// Where a match lies against what is on screen (-1 before it, 0 on it, 1 after it): a PDF page or the two pages of a spread; the text on show in an EPUB, MOBI, AZW or FB2 book.
function searchViewLocator(){const kind=searchKind(),current=readerScrubCurrent,byPosition=match=>{const position=Number(match.position);return position<current?-1:position>=current+1?1:0;};
  if(kind==='pdf'){const {first,last}=pdfContinuous?(()=>{const page=pdfContinuous.centerPage();return {first:page,last:page};})():visiblePageRange();return match=>match.page<first?-1:match.page>last?1:0;}
  if(kind==='comic'){const {first,last}=visiblePageRange();return match=>match.page<first?-1:match.page>last?1:0;}
  if(kind==='epub'){try{const location=rendition.currentLocation(),start=location?.start?.cfi,end=location?.end?.cfi||start,compare=(a,b)=>epub.locations.epubcfi.compare(a,b);if(start)return match=>{try{return compare(match.cfi,start)<0?-1:compare(match.cfi,end)>0?1:0;}catch{return byPosition(match);}};}catch{}return byPosition;}
  if(kind==='foliate'){try{const here=foliateReader.lastLocation?.cfi;if(here){const from=CFI.collapse(here),to=CFI.collapse(here,true);return match=>{try{const at=CFI.collapse(match.cfi);return CFI.compare(at,from)<0?-1:CFI.compare(at,to)>=0?1:0;}catch{return byPosition(match);}};}}catch{}return byPosition;}
  return byPosition;}
// Right: the first match on a later page than the one on screen (never one on it); past the last match, round to the first of the book.
// Left: the last match on an earlier page; before the first match, round to the last of the book.
// Clicks on the arrows are taken one after the other (each step is worked out from where the one before left the reader), but a step that never ends does not block the next for more than a few seconds.
let searchStepChain=Promise.resolve();
function goToSearchPage(direction){searchStepChain=searchStepChain.catch(()=>{}).then(()=>Promise.race([stepSearchPage(direction),new Promise(resolve=>setTimeout(resolve,4000))]));return searchStepChain;}
async function stepSearchPage(direction){const input=$('reader-search-input');if(!normalizeQuery(input.value)){openReaderSearch();return;}if(searchTimer){clearTimeout(searchTimer);searchTimer=null;await runSearch(input.value);}else if(input.value!==searchQuery)await runSearch(input.value);
  if(!searchMatches.length){updateSearchCount();return;}const skipped=puzzleSkipped(),shown=skipped?searchMatches.filter(match=>!skipped.has(match.page)):searchMatches,step=shown.length?pageStepMatch(shown,direction,searchViewLocator()):-1,index=step<0?-1:searchMatches.indexOf(shown[step]);if(index<0)return;searchCursor=index;await showSearchMatch(searchMatches[index]);}
// ---- The colour of search hits: red-violet on a book whose pages are some hue of yellow ----
// A book's own document (EPUB, MOBI, AZW, FB2): the background colour of its <body>, or of <html> when the body has none.
// The dark page and light text of the EPUB reader (see its default theme), for a MOBI, AZW or FB2 page that has no background of its own; a book that paints its own page keeps its own colours. Whether it has one is looked at before this style is added.
/* The page of a text book: the colours chosen in Settings > Customization (theme.js; #171b20, #e7e4dd and #a9d7b8 while none was). */
function bookPaper(){return readerPaper(savedColors());}
function foliateDarkPage(){const paper=bookPaper();return 'html{background:'+paper.page+';color:'+paper.text+'}body{color:'+paper.text+'}a{color:'+paper.link+'}';}
const ownBackgroundDocs=new WeakMap();
function docHasOwnBackground(doc){if(ownBackgroundDocs.has(doc))return ownBackgroundDocs.get(doc);let own=false;try{const view=doc.defaultView;for(const element of [doc.body,doc.documentElement]){if(!element)continue;const color=parseCssColor(view.getComputedStyle(element).backgroundColor);if(color&&color.a>=0.5){own=true;break;}}}catch{}ownBackgroundDocs.set(doc,own);return own;}
const yellowDocs=new WeakMap();
function docBackgroundIsYellow(doc){if(!doc)return false;if(yellowDocs.has(doc))return yellowDocs.get(doc);let yellow=false;try{const view=doc.defaultView;for(const element of [doc.body,doc.documentElement]){if(!element)continue;const color=parseCssColor(view.getComputedStyle(element).backgroundColor);if(color&&color.a>=0.5){yellow=isYellowish(color.r,color.g,color.b);break;}}}catch{}yellowDocs.set(doc,yellow);return yellow;}
function epubBackgroundIsYellow(){try{return (rendition?.getContents?.()||[]).some(contents=>docBackgroundIsYellow(contents.document));}catch{return false;}}
// A PDF page: the colour most of its picture shares (sampled from a small copy of it), kept on the page.
function pdfPageIsYellow(wrap){if(!wrap)return false;if(wrap.dataset.yellowBackground)return wrap.dataset.yellowBackground==='1';const canvas=wrap.querySelector('canvas');if(!canvas||!canvas.width||!canvas.height)return false;let yellow=false;try{const size=48,probe=document.createElement('canvas');probe.width=probe.height=size;const context=probe.getContext('2d',{willReadFrequently:true});context.drawImage(canvas,0,0,canvas.width,canvas.height,0,0,size,size);yellow=pixelsAreYellowBackground(context.getImageData(0,0,size,size).data);}catch{}wrap.dataset.yellowBackground=yellow?'1':'0';return yellow;}
// A hit in a file's <head> (its <title>) is not on any page: only what is in the <body> is book text. CFI steps count elements, so the body is step 2 x (its place among <html>'s children).
function epubHitInBody(section,cfi){try{const doc=section.document,body=doc?.body,root=doc?.documentElement;if(!body||!root)return true;const step=Number(/!\/(\d+)/.exec(String(cfi))?.[1]);if(!step)return true;return step>=([...root.children].indexOf(body)+1)*2;}catch{return true;}}
// A search hit can lie far down a long page: once it is painted, the current one is scrolled to the middle of the screen.
async function revealCurrentPdfSearchHit(){for(let attempt=0;attempt<25;attempt++){const hit=$('viewer').querySelector('.pdf-search-hit.current');if(hit){hit.scrollIntoView({block:'center',inline:'nearest'});return;}await new Promise(resolve=>setTimeout(resolve,120));}}
// Matches on the PDF pages on screen are painted over the page in yellow; the current one is outlined.
function refreshPdfSearchOverlays(){if(!pdfDoc)return;for(const wrap of document.querySelectorAll('#viewer .pdf-page-wrap')){const layer=wrap.querySelector('.pdf-link-layer'),number=Number(wrap.dataset.pageNumber),viewport=wrap.leafViewport;if(!layer||!number||!viewport)continue;layer.querySelectorAll('.pdf-search-hit').forEach(hit=>hit.remove());void drawPdfSearchHits(layer,number,viewport,readerGeneration);}}
async function drawPdfSearchHits(layer,number,viewport,generation){const hits=searchMatches.filter(match=>match.page===number);if(!hits.length||!pdfDoc)return;const document_=pdfDoc,run=searchRun;let content;try{const page=await document_.getPage(number);content=await page.getTextContent();}catch{return;}if(run!==searchRun||generation!==readerGeneration)return;
  const {spans}=pageTextFromItems(content.items),onYellow=pdfPageIsYellow(layer.parentElement);layer.querySelectorAll('.pdf-search-hit').forEach(hit=>hit.remove());
  for(const hit of hits){for(const span of spansCovering(spans,hit.offset,hit.length)){const item=content.items[span.index],length=Math.max(1,span.end-span.start),from=Math.max(0,hit.offset-span.start)/length,to=Math.min(length,hit.offset+hit.length-span.start)/length;const x=Number(item.transform[4])||0,y=Number(item.transform[5])||0,width=Number(item.width)||0,height=Number(item.height)||Math.hypot(item.transform[0],item.transform[1])||10;const rect=viewport.convertToViewportRectangle([x+width*from,y-height*0.2,x+width*to,y+height]),box=document.createElement('span');box.className='pdf-search-hit'+(searchMatches[searchCursor]===hit?' current':'')+(onYellow?' on-yellow':'');box.style.left=Math.min(rect[0],rect[2])+'px';box.style.top=Math.min(rect[1],rect[3])+'px';box.style.width=Math.max(2,Math.abs(rect[2]-rect[0]))+'px';box.style.height=Math.max(2,Math.abs(rect[3]-rect[1]))+'px';layer.appendChild(box);}}}
$('reader-search-input').addEventListener('input',()=>{syncSearchClear();showControls();void ensureSearchIndex();scheduleSearch();});
$('reader-search-input').addEventListener('focus',()=>{showControls();void ensureSearchIndex();});
$('reader-search-input').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();void goToSearchMatch(event.shiftKey?-1:1);}else if(event.key==='Escape'){event.preventDefault();event.stopPropagation();const input=$('reader-search-input');if(input.value){input.value='';syncSearchClear();void runSearch('');}else input.blur();}});
$('reader-search-prev').onclick=()=>{void goToSearchPage(-1);};$('reader-search-next').onclick=()=>{void goToSearchPage(1);};
// The arrows keep the focus where it is (a mouse press must not take it from the search box, or the reader bar would hide).
for(const id of ['reader-search-prev','reader-search-next'])$(id).addEventListener('mousedown',event=>event.preventDefault());
// The ✕ erases the whole box and the search with it; the box keeps the focus (the mouse press must not take it, or the reader bar would hide) so typing can go on.
$('reader-search-clear').addEventListener('mousedown',event=>event.preventDefault());
$('reader-search-clear').addEventListener('click',()=>{const input=$('reader-search-input');clearTimeout(searchTimer);searchTimer=null;input.value='';syncSearchClear();void runSearch('');input.focus();});
window.addEventListener('resize',renderSearchMarks);
watchSpanLayout();
