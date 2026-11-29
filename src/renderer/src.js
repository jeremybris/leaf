import './style.css';
import { setupTitleBar } from './titlebar.js';
import { setupReaderUi } from './reader-compact.js';
import { setupCursorHide } from './cursor-hide.js';
import { setupLexicon, loadLexicon, findBookFor } from './lexicon.js';
import { describeUpdate } from './update-progress.js';
import { createViewHistory, backFallback } from './view-history.js';
import { libraryTabs, booksOfLibraryTab } from './library-tabs.js';
import { foldersOf, inFolder, atFolder, hostPlaced } from './book-folders.js';
import { isAudioFormat, audioLabel } from './audio-format.js';
import { coverThreadCount } from './pdf-cover-pool.js';
import { EXAMINABLE_FORMATS } from './first-page-text.js';
import { coverName, wordsToCheck } from './cover-names.js';
import { poolLimit, ocrStatus } from './ocr.js';
import { createBulkActions, hostBooksOf, colourableHostBooksOf } from './bulk-actions.js';
import { createHoverHold } from './hover-hold.js';
import { createCacheCharts, createYesNo, emptyEverywhere } from './cache-chart.js';
import { railLayout } from './alphabet-rail.js';
import { saveCachedBook, removeCachedBook, isBookCached, cachedBookInfo, loadCachedBookIds, onCachedBooksChange, getPendingProgress, clearPendingProgress, clearHostReaderCache, puzzleReaderCacheSize, clearPuzzleReaderCache, findingReaderCacheSize, clearFindingReaderCache } from './offline-store.js';
import { groupIntoCollections, collageBooks, fanShape, seriesOf, nextInSeries } from './collections.js';
import { adoptFavoriteCollections, groupFavoriteSeries, favoritePosters } from './favorite-collections.js';
import { ORIENTATIONS, orientationLabel, commonOrientation, orientationNote, splitBookIds, changeSummary } from './bulk-layout.js';
import { seriesView, parseSeriesView, folderView, parseFolderView, scopeRoot } from './view-scope.js';
import { createBookEditor, penIcon } from './book-editor.js';
import { findDuplicates, pagesOf } from './duplicates.js';
import { coverHash, coversAlike } from './cover-hash.js';
import { readingDays } from './reading-days.js';
import { MENU_COLLECTIONS, collectionView, collectionIdOfView, findCollection, collectionHas, collectionsByName, recentCollections, collectionBooks, collectionsWithBook, needsViewAll } from './user-collections.js';
import { SORTS, sortLabel, validSort, sortArrow, sortBooks as orderBooks } from './book-sort.js';
import { SHELF_MODES, validShelf, shelfLabel, allBooksFolderRoot } from './shelf-mode.js';
import { wireSettingsHelp } from './settings-help.js';
import { readStatus, isRead, percentRead } from './read-state.js';
import { hasFilter, hasKind, toggleFilter, normalizeFilters, matchesFilters, describeFilters, listFilters } from './filters.js';
import { COVER_ZOOM_DEFAULT, normalizeCoverZoom, coverScale, coverColumnsOnPhones, coverZoomText, parseCoverZoomRecord, chooseCoverZoom } from './cover-zoom.js';
import { createCoverStop, coverBarState } from './cover-stop.js';
import { wireCustomizationTab } from './customization-tab.js';
import { createCardWindow, firstShownIndex } from './lazy-cards.js';
import { compareNames } from './collate.js';
import { setMotion, motionOn } from './motion.js';
import { setShelves, shelvesOn, applyShelves, shelvesWanted } from './shelves.js';
import './book-editor.css';
import './pdf-continuous.css';
import './ui/index.css';   // (2.0: the design layer. It must stay the LAST style sheet: the two sheets above belong to parts that are fetched later, and are named here so that they come before it)
// (2.0, a faster start) reader.js, and everything only the reader needs, is fetched and run when it is first needed, not when the library starts. The names are the ones that were imported: every call keeps its text.
let readerModule=null,readerLoading=null;
const whenIdle=(work,timeout)=>{if(typeof requestIdleCallback==='function')requestIdleCallback(()=>work(),{timeout});else setTimeout(work,Math.min(timeout,300));};
const loadReader=()=>readerLoading||(readerLoading=import('./reader.js').then(module=>{readerModule=module;return module;},error=>{readerLoading=null;throw error;}));   // (a fetch that failed is not kept: the next use asks again)
const withReader=work=>loadReader().then(work,error=>{console.warn('The reader could not be loaded:',error);try{toast('The reader could not be loaded. Try again.');}catch{}});
const openReader=(...args)=>withReader(reader=>reader.openReader(...args));
const openReaderFromOutside=book=>withReader(reader=>reader.openReaderFromOutside(book));
const requestCloseReader=()=>{readerModule?.requestCloseReader();};
const rotateBook=()=>withReader(reader=>reader.rotateBook());
const getBookPageCount=book=>loadReader().then(reader=>reader.getBookPageCount(book));
const prepareFindings=(...args)=>loadReader().then(reader=>reader.prepareFindings(...args));
const goToLexiconWord=entry=>withReader(reader=>reader.goToLexiconWord(entry));
const startPageEdit=(...args)=>withReader(reader=>reader.startPageEdit(...args));
const runPageTool=(...args)=>loadReader().then(reader=>reader.runPageTool(...args));
const openBookId=()=>readerModule?readerModule.openBookId():null;
// The cover scan and the look at a book's first page (PDF.js, the archive readers) are fetched when there is a book to work on.
let pdfDocumentsModule=null;
const notePdfDocuments=()=>{import('./pdf-documents.js').then(module=>{pdfDocumentsModule=module;}).catch(()=>{});};
const loadCovers=()=>{notePdfDocuments();return import('./covers.js');};
const loadFirstPage=()=>{notePdfDocuments();return import('./first-page.js');};
const createFirstPageCover=book=>loadCovers().then(module=>module.createFirstPageCover(book));
const examineFirstPage=book=>loadFirstPage().then(module=>module.examineFirstPage(book));
const readFirstPageLines=(book,options)=>loadFirstPage().then(module=>module.readFirstPageLines(book,options));
const pdfLoaderStatus=()=>pdfDocumentsModule?pdfDocumentsModule.pdfLoaderStatus():{open:0,loading:0,waiting:0,stillLoading:[],pendingRanges:0,oldestRange:null,rangesRead:0,bytesRead:0};

const $ = id => document.getElementById(id);
const isLocalApp=['127.0.0.1','localhost','::1'].includes(location.hostname);
const workerMode=new URLSearchParams(location.search).get('worker')==='1';   // (the hidden worker window, 1.8.84: see runFindingsWorker)
const state = { books: [], libraryPath: '', libraryPaths:[], libraryNames:{}, libraryDefaultLayouts:{}, defaultReadingLayout:'single-fit', defaultMangaLayout:'manga-offset', cacheTrashCount:0, libraryFolderNames:{}, libraryRoots:[], hostLibraryRoots:[], folderCoverUrls:{}, libraryName:'', libraryLabel:'', view: 'Home', query: '', selected: null, favorites: new Set(), favoriteCollections: new Set(), expandedFolders:new Set(['']), splitCollections:new Set(), duplicateIds:new Set(), duplicateGroups:[], filters:[], sort:'title', shelf:'books', userCollections:[], profiles:[], activeProfile:'leaf', hostConnection:null, minimizeToTray:false, networkEnabled:false, networkLocalOnly:false, networkUrls:[], networkPin:'' };
const allBooksScrollStoragePrefix='leaf-all-books-scroll-v1:';
const esc = s => String(s || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let toastTimer;
export function toast(text) { const el = $('toast'); el.textContent = text; el.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 3200); }
async function request(url, options) { const response = await fetch(url, { headers: { ...(options?.body ? { 'Content-Type':'application/json' } : {}), ...(options?.headers || {}) }, ...options }); const body = await response.json().catch(() => ({})); if (response.status===401&& !isLocalApp) $('remote-login-backdrop').classList.add('open'); if (!response.ok) throw new Error(body.error || 'Request failed.'); return body; }
const reading = b => readStatus(b.progress);
const formatSize = n => n > 1024 ** 3 ? (n / 1024 ** 3).toFixed(1) + ' GB' : n > 1024 ** 2 ? (n / 1024 ** 2).toFixed(1) + ' MB' : Math.round(n / 1024) + ' KB';
// coverStamp changes when a cover is replaced in the book editor, so the browser does not keep showing the old picture.
const coverUrl = book => '/api/book/'+book.id+'/cover?v='+(book.coverGenerated?'first-page':encodeURIComponent(book.cover||'metadata'))+(book.coverStamp?'&t='+book.coverStamp:'');
// Books are sorted by the sort title set in the book editor when there is one (by title, or by file name where lists already used that).
const sortName = book => String(book.sortTitle||'').trim()||book.title||book.filename||'';
const sortFileName = book => String(book.sortTitle||'').trim()||book.filename||book.title||'';
const byTitleName = (a,b) => compareNames(sortName(a),sortName(b));
const authorText = book => book.author||(Array.isArray(book.authors)?book.authors.join(', '):'');
const paletteFor = book => 'palette-' + ((parseInt(String(book.hostId || book.id).slice(0, 2), 16) || 0) % 6 + 1);
// The cards that are in the window now (a stand-in counts: it has the place of its card), found by halving over the cards that are on show: a list of thousands is not walked card by card.
function cardsInView(){
  const cards=[...document.querySelectorAll('.book-card')].filter(card=>card.offsetParent),shown=[];
  for(let at=firstShownIndex(cards);at<cards.length;at++){const box=cards[at].getBoundingClientRect();if(box.top>=window.innerHeight)break;if(box.bottom>0)shown.push(cards[at]);}
  return shown;
}
function setCover(el, book, eager=false) { if (!book || (!book.coverGenerated && !book.cover)) return false;el.classList.add('has-cover');const image=document.createElement('img');image.className='cover-art';image.alt='';image.loading=eager?'eager':'lazy';image.decoding='async';image.onerror=()=>{image.remove();el.classList.remove('has-cover');};image.src=coverUrl(book);el.prepend(image);return true; }
// The tabs under LIBRARIES (library-tabs.js): the library folders of this computer, and those of the library it is connected to or shows, one tab for a name, the same in every profile.
function libraryRootFolders(){
  return libraryTabs({paths:state.libraryPaths,folderNames:state.libraryFolderNames,roots:state.libraryRoots,hostRoots:state.hostLibraryRoots,books:state.books,pathName,hideEmpty:true});
}
function makeDotsIcon(){const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.classList.add('dots-svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');for(const y of [5,12,19]){const dot=document.createElementNS('http://www.w3.org/2000/svg','circle');dot.setAttribute('cx','12');dot.setAttribute('cy',String(y));dot.setAttribute('r','2');svg.appendChild(dot);}return svg;}   /* (three vertical dots: the button of a library tab opens its menu) */
function makeBookshelfIcon(){const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.classList.add('nav-svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');const path=document.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d','M3.5 20h17M5.5 20V7h3.5v13M10.5 20V4h3.5v16M15.3 20l1.6-11 3.5.6-1.6 10.4');svg.appendChild(path);return svg;}
function makeLibraryRootTab(root){
  const view='folder:'+encodeURIComponent(root.name),entry=document.createElement('div');entry.className='library-root-entry';const button=document.createElement('button');button.type='button';const here=parseFolderView(scopeRoot(state.view))?.path??null;button.className='nav library-root-tab'+(here!==null&&(here===root.name||here.startsWith(root.name+'/'))?' active':'');button.dataset.view=view;
  const icon=document.createElement('span');icon.className='nav-icon';icon.appendChild(makeBookshelfIcon());const label=document.createElement('span');label.className='library-root-name nav-label';label.textContent=root.name;label.title=root.name;const count=document.createElement('em');count.textContent=root.count;button.append(icon,label,count);button.title=root.name;button.onclick=()=>setView(view);
  if(!root.local||!isLocalApp){entry.classList.add('library-root-shared');button.title=root.name+(state.hostConnection?.status==='connected'&&isLocalApp?' (a library folder of '+state.hostConnection.name+')':'');entry.append(button);return entry;}
  const edit=document.createElement('button');edit.type='button';edit.className='library-root-edit';edit.appendChild(makeDotsIcon());edit.title='Options for '+root.name+' Library';edit.setAttribute('aria-label','Options for the '+root.name+' Library');edit.setAttribute('aria-haspopup','dialog');edit.setAttribute('aria-expanded','false');edit.onclick=event=>{event.stopPropagation();openLibraryMenu(root,edit);};entry.append(button,edit);return entry;
}
function renderFolders(){
  const roots=libraryRootFolders(),tabs=$('library-root-tabs');
  $('library-root-label').hidden=!roots.length;
  tabs.replaceChildren(...roots.map(makeLibraryRootTab));
  renderCollectionsTab();renderHostStatus();
}
// ---- Collections the person makes (⋮ on a cover > Add to Collection). They all live in ONE tab of the sidebar, "Collections" (under Favorites): its page shows a folder for each of them, in alphabetical order, with Rename and Delete on the
// folder's cover, and a folder opens the books of that collection. They are not the series "collections" of All Books.
function makeFolderIcon(){const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.classList.add('nav-svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');const path=document.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d','M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z');svg.appendChild(path);return svg;}
function renderCollectionsTab(){
  const tab=$('collections-tab');if(!tab)return;
  tab.hidden=!isLocalApp;tab.classList.toggle('active',state.view==='Collections'||collectionIdOfView(state.view)!==null);   // (the tab stays lit while one of its collections is open)
  const total=String(isLocalApp?state.userCollections.length:0),count=$('collections-count');if(count&&count.textContent!==total)count.textContent=total;
}
function adoptUserCollections(list){if(Array.isArray(list))state.userCollections=list;renderCollectionsTab();if(collectionIdOfView(state.view)!==null||state.view==='Collections')render();}
// One dialog for naming, renaming and deleting. submit(name) returns the message to show when it did not work (the dialog stays open), or null when it did (it closes).
function openCollectionDialog({eyebrow,title,text='',confirm,cancelLabel='Cancel',value='',input=true,danger=false,returnTo=null,submit}){
  return new Promise(resolve=>{
    const backdrop=$('collection-backdrop'),field=$('collection-name'),error=$('collection-error'),ok=$('collection-confirm'),cancel=$('collection-cancel'),previous=returnTo||document.activeElement,openedAt=Date.now();
    $('collection-eyebrow').textContent=eyebrow;$('collection-heading').textContent=title;const note=$('collection-text');note.textContent=text;note.hidden=!text;
    field.hidden=!input;field.value=value;error.hidden=true;error.textContent='';ok.textContent=confirm;ok.classList.toggle('danger',danger);ok.disabled=false;cancel.textContent=cancelLabel;
    let busy=false,done=false;
    const finish=result=>{if(done)return;done=true;backdrop.classList.remove('open');ok.onclick=cancel.onclick=backdrop.onclick=backdrop.onmousedown=field.oninput=null;document.removeEventListener('keydown',onKey,true);if(previous?.isConnected)previous.focus?.({preventScroll:true});else if(returnTo)$('collections-tab')?.focus?.({preventScroll:true});resolve(result);};
    const go=async()=>{
      if(busy||done)return;busy=true;ok.disabled=true;error.hidden=true;
      let message=null;try{message=await submit(input?field.value:null);}catch(failure){message=failure?.message||'This did not work.';}
      busy=false;if(done)return;ok.disabled=false;
      if(message){error.textContent=message;error.hidden=false;(input?field:ok).focus();return;}
      finish(true);
    };
    const onKey=event=>{
      if(document.body.classList.contains('reader-open'))return;   // (a book that Windows opened covers this dialog: the keys are the reader's)
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();finish(false);}
      else if(event.key==='Enter'&&event.target===field){event.preventDefault();event.stopPropagation();go();}
      else if(event.key==='Tab'){const order=[...(input?[field]:[]),cancel,ok].filter(element=>!element.disabled),at=order.indexOf(document.activeElement);if(event.shiftKey&&at<=0){event.preventDefault();order.at(-1).focus();}else if(!event.shiftKey&&(at<0||at===order.length-1)){event.preventDefault();order[0].focus();}}
    };
    document.addEventListener('keydown',onKey,true);field.oninput=()=>{error.hidden=true;};ok.onclick=go;cancel.onclick=()=>finish(false);let pressedOnBackdrop=false;backdrop.onmousedown=event=>{pressedOnBackdrop=event.target===backdrop;};backdrop.onclick=event=>{const clean=pressedOnBackdrop&&event.target===backdrop&&Date.now()-openedAt>400;pressedOnBackdrop=false;if(clean)finish(false);};   // a drag that ends outside the box, or the second click of a double click on the button that opened it, does not close it
    backdrop.classList.add('open');if(input){field.focus();field.select();}else cancel.focus();
  });
}
const quoted=name=>'"'+name+'"';
// ---- Profiles: the letter at the top right is the profile button. Its menu lists the profiles of this computer (the one with the tick is the active one, the one this computer logs in to when it starts), chooses one, makes a new one, renames and deletes.
// A profile has its own reading progress, page layouts, annotations and marked up copies; the books and everything else are the same for every profile. The letter is the first letter of the active profile's name ("Leaf" at first).
const activeProfileOf=()=>state.profiles.find(item=>item.id===state.activeProfile)||state.profiles[0]||{id:'leaf',name:'Leaf'};
const profileInitial=name=>{const first=Array.from(String(name||'').trim())[0];return first?first.toLocaleUpperCase():'L';};
function renderProfileButton(){
  const button=$('profile-btn');if(!button)return;const profile=activeProfileOf();
  button.textContent=profileInitial(profile.name);button.title='Profile: '+profile.name;button.setAttribute('aria-label','Profile: '+profile.name+'. Choose a profile.');button.disabled=!isLocalApp;
}
function adoptProfiles(data){if(Array.isArray(data?.profiles)&&data.profiles.length){state.profiles=data.profiles;state.activeProfile=data.activeProfile||state.activeProfile;renderProfileButton();if(!$('profile-menu').hidden)buildProfileMenu();}}
function closeProfileMenu(){const menu=$('profile-menu');if(!menu||menu.hidden)return;menu.hidden=true;$('profile-btn').setAttribute('aria-expanded','false');}
function buildProfileMenu(){
  const menu=$('profile-menu'),head=document.createElement('div');menu.replaceChildren();head.className='profile-menu-head';head.textContent='Profiles';menu.appendChild(head);
  const tool=(text,label,handler,disabled=false)=>{const button=document.createElement('button');button.type='button';button.className='profile-tool';button.textContent=text;button.title=label;button.setAttribute('aria-label',label);button.disabled=disabled;button.onclick=event=>{event.stopPropagation();handler();};return button;};
  for(const profile of state.profiles){
    const row=document.createElement('div'),on=profile.id===state.activeProfile,pick=document.createElement('button'),check=document.createElement('span'),name=document.createElement('span');row.className='profile-row';
    pick.type='button';pick.className='profile-pick'+(on?' is-active':'');pick.setAttribute('role','menuitemradio');pick.setAttribute('aria-checked',on?'true':'false');check.className='profile-pick-check';check.textContent=on?'✓':'';name.className='profile-pick-name';name.textContent=profile.name;name.title=profile.name;pick.append(check,name);pick.onclick=event=>{event.stopPropagation();chooseProfile(profile.id);};
    row.append(pick,tool('✎','Rename '+profile.name,()=>{closeProfileMenu();renameProfile(profile);}),tool('🗑','Delete '+profile.name,()=>{closeProfileMenu();deleteProfile(profile);},state.profiles.length<2));menu.appendChild(row);
  }
  const add=document.createElement('button');add.type='button';add.className='profile-new';add.setAttribute('role','menuitem');add.textContent='+ New Profile…';add.onclick=event=>{event.stopPropagation();closeProfileMenu();createProfile();};menu.appendChild(add);
}
function toggleProfileMenu(){const menu=$('profile-menu');if(!menu.hidden){closeProfileMenu();return;}closeFilterMenu();closeSortMenu();closeShelfMenu();closeBookMenus();buildProfileMenu();menu.hidden=false;$('profile-btn').setAttribute('aria-expanded','true');menu.querySelector('.profile-pick.is-active,.profile-pick')?.focus({preventScroll:true});}
async function refreshProfiles(){const data=await request('/api/profiles');state.profiles=data.profiles;state.activeProfile=data.active;renderProfileButton();}
// The active profile changed: its progress, layouts, annotations and marked up copies are the ones the library shows (and the host's books are asked for as that profile).
async function chooseProfile(id){setTimeout(()=>{void loadLexicon();},1500);
  closeProfileMenu();if(id===state.activeProfile)return;
  try{const data=await request('/api/profiles/active',{method:'POST',body:JSON.stringify({id})});applyLibraryState(data);adoptProfiles(data);render();coverSweep();toast('Profile: '+activeProfileOf().name+'.');}
  catch(error){toast(error.message);}
}
function createProfile(){
  return openCollectionDialog({eyebrow:'Profile',title:'New Profile',text:'A profile has its own reading progress, page layouts, annotations and marked-up copies. Choose it in the profile menu to read as it.',confirm:'Create',returnTo:$('profile-btn'),submit:async name=>{
    try{const reply=await request('/api/profiles',{method:'POST',body:JSON.stringify({name})});state.profiles=reply.profiles;state.activeProfile=reply.active;renderProfileButton();toast('Created the profile '+quoted(reply.profile.name)+'.');return null;}catch(error){return error.message;}
  }});
}
function renameProfile(profile){
  return openCollectionDialog({eyebrow:'Profile',title:'Rename Profile',confirm:'Rename',value:profile.name,returnTo:$('profile-btn'),submit:async name=>{
    try{const reply=await request('/api/profiles/'+encodeURIComponent(profile.id),{method:'PUT',body:JSON.stringify({name})});state.profiles=reply.profiles;state.activeProfile=reply.active;renderProfileButton();toast('Renamed to '+quoted(reply.profile.name)+'.');return null;}catch(error){return error.message;}
  }});
}
function deleteProfile(profile){
  return openCollectionDialog({eyebrow:'Delete Profile',title:'Delete '+quoted(profile.name)+'?',text:'Its reading progress, page layouts, annotations and marked-up copies are no longer shown on this computer (the files of its marked-up copies stay in your book folders). The books are not touched.'+(profile.id===state.activeProfile?' Another profile becomes the active one.':''),confirm:'Delete Profile',input:false,danger:true,returnTo:$('profile-btn'),submit:async()=>{
    try{const data=await request('/api/profiles/'+encodeURIComponent(profile.id),{method:'DELETE'});applyLibraryState(data);adoptProfiles(data);render();coverSweep();toast('Deleted the profile '+quoted(profile.name)+'.');return null;}catch(error){return error.message;}
  }});
}
async function addBookToCollection(id,book){
  const collection=findCollection(state.userCollections,id),title=book.title||book.filename;
  if(collectionHas(collection,book.id)){toast(quoted(title)+' is already in '+quoted(collection.name)+'.');return;}
  try{const reply=await request('/api/collections/'+encodeURIComponent(id)+'/books',{method:'POST',body:JSON.stringify({bookId:book.id})});adoptUserCollections(reply.userCollections);toast('Added '+quoted(title)+' to '+quoted(reply.collection.name)+'.');}
  catch(error){toast(error.message);loadState();}
}
function createCollectionFor(book,returnTo=null){
  const title=book?(book.title||book.filename):'';
  return openCollectionDialog({eyebrow:'New Collection',title:'Create New Collection',text:book?quoted(title)+' will be added to it.':'',confirm:'Create',returnTo,submit:async name=>{
    try{const reply=await request('/api/collections',{method:'POST',body:JSON.stringify({name,bookId:book?.id})});adoptUserCollections(reply.userCollections);toast('Created '+quoted(reply.collection.name)+(book&&reply.collection.bookIds.includes(book.id)?' and added '+quoted(title)+'.':'.'));return null;}catch(error){return error.message;}
  }});
}
function renameUserCollection(collection,returnTo=null){
  return openCollectionDialog({eyebrow:'Collection',title:'Rename Collection',confirm:'Rename',value:collection.name,returnTo,submit:async name=>{
    try{const reply=await request('/api/collections/'+encodeURIComponent(collection.id),{method:'PUT',body:JSON.stringify({name})});adoptUserCollections(reply.userCollections);toast('Renamed to '+quoted(reply.collection.name)+'.');return null;}catch(error){return error.message;}
  }});
}
function deleteUserCollection(collection,returnTo=null){
  return openCollectionDialog({eyebrow:'Delete Collection',title:'Delete '+quoted(collection.name)+'?',text:'The books stay in your library; only the collection is taken away.',confirm:'Delete Collection',input:false,danger:true,returnTo,submit:async()=>{
    try{const reply=await request('/api/collections/'+encodeURIComponent(collection.id),{method:'DELETE'});adoptUserCollections(reply.userCollections);toast('Deleted '+quoted(collection.name)+'.');return null;}catch(error){return error.message;}
  }});
}
// A double click on a poster (or on "Collections ›") must not go on to open the book that is under the pointer when its second click arrives: clicks are ignored for a moment after the page has changed.
let collectionClicksOffUntil=0;const guardCollectionClicks=()=>{collectionClicksOffUntil=Date.now()+400;};
document.addEventListener('click',event=>{if(Date.now()<collectionClicksOffUntil){event.stopPropagation();event.preventDefault();}},true);
// A collection is a folder on the Collections page, drawn as a poster the way a media library shows its collections: a collage of its books' covers (one cover for a single book, a folder for an empty collection) with its name and
// its number of books under it. The ⋮ on the cover has Open, Rename and Delete; a click anywhere else on it opens the collection.
function makeCollage(books,key=''){const collage=document.createElement('div');collage.className='collection-collage fan-'+fanShape(key);for(const book of books){const tile=document.createElement('div');tile.className='collage-tile '+paletteFor(book);if(book.coverGenerated||book.cover){const image=document.createElement('img');image.alt='';image.loading='lazy';image.decoding='async';image.onerror=()=>image.remove();image.src=coverUrl(book);tile.appendChild(image);}collage.appendChild(tile);}return collage;}
function makeUserCollectionCard(collection){
  const books=collectionBooks(state.books,collection).sort(byTitleName),card=document.createElement('article');card.className='book-card collection-card user-collection-card';card.dataset.collection=collection.id;
  const total=Array.isArray(collection.bookIds)?collection.bookIds.length:0,away=!books.length&&total>0,count=books.length+' '+(books.length===1?'book':'books'),summaryText=books.length?count:away?total+' '+(total===1?'book':'books')+' not available now':'No books yet.';   // (books of a host library that is not connected are away, not gone)
  const open=()=>{guardCollectionClicks();setView(collectionView(collection.id));};
  const cover=document.createElement('div');cover.className='book-cover collection-cover '+(books[0]?paletteFor(books[0]):'palette-1');cover.title='Open '+collection.name;cover.tabIndex=0;cover.setAttribute('role','button');cover.setAttribute('aria-label',collection.name+' collection, '+(books.length?count:away?summaryText:'no books yet'));
  if(books.length>1){cover.classList.add('is-fan');cover.appendChild(makeCollage(collageBooks({books}),collection.id||collection.name));}else if(books.length===1)setCover(cover,books[0]);else{cover.classList.add('is-empty');cover.appendChild(makeFolderIcon());}
  cover.append(makeCollectionHeart('u:'+collection.id,collection.name));   /* (1.9.38: no label of the number of books on the cover; it is under it) */addCollectionProgress(cover,books);
  cover.addEventListener('keydown',event=>{if(event.target&&event.target!==cover)return;if(event.key==='Enter'||event.key===' '){event.preventDefault();open();}});
  const actions=document.createElement('div');actions.className='book-actions';const more=document.createElement('button');more.type='button';more.className='book-more-btn';more.title='Collection Options';more.setAttribute('aria-label','Options for the '+collection.name+' Collection');more.setAttribute('aria-haspopup','menu');more.setAttribute('aria-expanded','false');more.textContent='⋮';
  const menu=document.createElement('div');menu.className='book-menu';menu.setAttribute('role','menu');menu.hidden=true;
  const addOption=(label,className,handler)=>{const option=document.createElement('button');option.type='button';option.className='book-menu-item'+(className?' '+className:'');option.setAttribute('role','menuitem');option.textContent=label;option.onclick=event=>{event.stopPropagation();closeBookMenus();handler();};menu.appendChild(option);return option;};
  addOption('Open Collection','',open);bulkActions.menuItems(menu,()=>collectionBooks(state.books,collection),more);addOption('Rename Collection…','',()=>renameUserCollection(collection,more));addOption('Change Reading Orientation for All Books…','book-menu-wrap',()=>changeOrientationOf(collection.name,()=>collectionBooks(state.books,collection),more,Array.isArray(collection.bookIds)?collection.bookIds.length:0));addOption('Delete Collection','book-menu-remove',()=>deleteUserCollection(collection,more));
  more.onclick=event=>{event.stopPropagation();const opening=menu.hidden;closeBookMenus();menu.hidden=!opening;more.setAttribute('aria-expanded',String(opening));card.classList.toggle('book-menu-open',opening);alignCoverMenu(menu,card);};
  actions.append(more,menu);
  const title=document.createElement('div');title.className='book-title';title.textContent=collection.name;title.title=collection.name;
  const summary=document.createElement('div');summary.className='book-author';summary.textContent=summaryText;
  card.append(cover,actions,title,summary);card.addEventListener('click',event=>{if(event.target.closest('.book-more-btn,.book-menu'))return;open();});return card;
}
// The Collections page: one poster for each collection (alphabetical), in the same grid as the books.
function renderCollectionsOverview(list){
  const shelf=$('shelf');shelf.classList.remove('grouped','folder-browser');
  shelf.replaceChildren(...list.map(makeUserCollectionCard));
}
// One collection opened: "Collections › its name" to go back to the folders, then its books.
function renderUserCollectionBooks(collection,books){showCollectionDownloads(books);
  const shelf=$('shelf'),fragment=document.createDocumentFragment();shelf.classList.remove('grouped');shelf.classList.add('folder-browser');
  const crumbs=document.createElement('nav');crumbs.className='folder-breadcrumbs';const root=document.createElement('button');root.type='button';root.textContent='Collections';root.onclick=()=>{guardCollectionClicks();setView('Collections');};const separator=document.createElement('span');separator.textContent='›';const crumb=document.createElement('button');crumb.type='button';crumb.textContent=collection.name;crumb.disabled=true;crumbs.append(root,separator,crumb);fragment.appendChild(crumbs);
  if(books.length){const grid=document.createElement('div');grid.className='shelf folder-books-grid';cardWindow.begin(books.length);cardWindow.append(grid,books,bookCards);fragment.appendChild(grid);}
  shelf.replaceChildren(fragment);
}
async function removeBookFromCollection(id,book){
  const collection=findCollection(state.userCollections,id),title=book.title||book.filename;
  try{const reply=await request('/api/collections/'+encodeURIComponent(id)+'/books/'+encodeURIComponent(book.id),{method:'DELETE'});adoptUserCollections(reply.userCollections);toast('Removed '+quoted(title)+' from '+quoted(reply.collection?.name||collection?.name||'the collection')+'.');}
  catch(error){toast(error.message);loadState();}
}
// "View All Collections": a pop-up with every collection, alphabetical and scrollable; the one that is clicked gets the book that the pop-up was opened for.
function openAllCollectionsDialog(book,returnTo=null){
  return new Promise(resolve=>{
    const backdrop=$('all-collections-backdrop'),list=$('all-collections-list'),close=$('all-collections-close'),previous=returnTo||document.activeElement,openedAt=Date.now(),title=book.title||book.filename;
    $('all-collections-text').textContent=quoted(title)+' will be added to the collection you choose.';
    let done=false;
    const finish=chosen=>{if(done)return;done=true;backdrop.classList.remove('open');close.onclick=backdrop.onclick=backdrop.onmousedown=null;list.replaceChildren();document.removeEventListener('keydown',onKey,true);if(previous?.isConnected)previous.focus?.({preventScroll:true});else if(returnTo)$('collections-tab')?.focus?.({preventScroll:true});resolve(chosen);};
    const rows=collectionsByName(state.userCollections).map(collection=>{
      const row=document.createElement('button');row.type='button';row.className='all-collections-item';row.setAttribute('role','menuitem');row.title=collection.name;row.dataset.collection=collection.id;
      const name=document.createElement('span');name.className='all-collections-name';name.textContent=collection.name;const meta=document.createElement('span');meta.className='all-collections-meta';
      const member=collectionHas(collection,book.id),count=collectionBooks(state.books,collection).length;meta.textContent=member?'✓ in it':count+(count===1?' book':' books');if(member){row.classList.add('is-member');row.setAttribute('aria-label',collection.name+' (this book is in it)');}
      row.append(name,meta);row.onclick=event=>{event.stopPropagation();if(Date.now()-openedAt<400)return;   // (the second click of a double click on "View All Collections" lands on a row)
      finish(collection.id);addBookToCollection(collection.id,book);};return row;
    });
    list.replaceChildren(...rows);
    const onKey=event=>{
      if(document.body.classList.contains('reader-open'))return;   // (a book that Windows opened covers this dialog: the keys are the reader's)
      if(event.key==='Enter'&&event.repeat){event.preventDefault();event.stopPropagation();return;}   // (an Enter that is held down opened the pop-up: it picks nothing)
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();finish(null);}
      else if(event.key==='ArrowDown'||event.key==='ArrowUp'||event.key==='Home'||event.key==='End'){const at=rows.indexOf(document.activeElement);if(!rows.length)return;event.preventDefault();event.stopPropagation();const next=event.key==='Home'?0:event.key==='End'?rows.length-1:at<0?0:(at+(event.key==='ArrowDown'?1:-1)+rows.length)%rows.length;rows[next].focus({preventScroll:false});}
      else if(event.key==='Tab'){const order=[...rows,close],at=order.indexOf(document.activeElement);if(event.shiftKey&&at<=0){event.preventDefault();order.at(-1).focus();}else if(!event.shiftKey&&(at<0||at===order.length-1)){event.preventDefault();order[0].focus();}}
    };
    document.addEventListener('keydown',onKey,true);close.onclick=()=>finish(null);let pressedOnBackdrop=false;backdrop.onmousedown=event=>{pressedOnBackdrop=event.target===backdrop;};backdrop.onclick=event=>{const clean=pressedOnBackdrop&&event.target===backdrop&&Date.now()-openedAt>400;pressedOnBackdrop=false;if(clean)finish(null);};
    backdrop.classList.add('open');(rows[0]||close).focus();
  });
}
// "Change reading orientation for all books" (1.9.11, bulk-layout.js): a pop-up with the ten orientations a person can choose, one ticked at a time (the one every book has, when they agree) and "Change orientation" (nothing
// is changed by choosing a row: a collection can have hundreds of books). Resolves with the orientation chosen, or null.
function openOrientationDialog({name,books,returnTo=null}){
  return new Promise(resolve=>{
    const backdrop=$('orientation-backdrop'),list=$('orientation-list'),note=$('orientation-note'),apply=$('orientation-apply'),cancel=$('orientation-cancel'),previous=returnTo||document.activeElement,openedAt=Date.now(),count=books.length;
    $('orientation-text').textContent=count===1?'Choose how the book of '+quoted(name)+' is shown when read.':'Choose how the '+count+' books of '+quoted(name)+' are shown when read.';
    let chosen=commonOrientation(books),done=false;
    const finish=value=>{if(done)return;done=true;backdrop.classList.remove('open');cancel.onclick=apply.onclick=backdrop.onclick=backdrop.onmousedown=null;list.replaceChildren();document.removeEventListener('keydown',onKey,true);if(previous?.isConnected)previous.focus?.({preventScroll:true});resolve(value);};
    const rows=ORIENTATIONS.map(([value,label])=>{const row=document.createElement('button');row.type='button';row.className='orientation-item';row.setAttribute('role','radio');row.dataset.layout=value;const mark=document.createElement('span');mark.className='orientation-mark';mark.setAttribute('aria-hidden','true');const text=document.createElement('span');text.textContent=label;row.append(mark,text);row.onclick=event=>{event.stopPropagation();chosen=value;sync();};return row;});
    const sync=()=>{for(const row of rows){const on=row.dataset.layout===chosen;row.setAttribute('aria-checked',String(on));row.tabIndex=on||(!chosen&&row===rows[0])?0:-1;}apply.disabled=!chosen;const text=orientationNote(books,chosen);note.textContent=text;note.hidden=!text;};
    const onKey=event=>{
      if(document.body.classList.contains('reader-open'))return;
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();finish(null);return;}
      if(['ArrowDown','ArrowRight','ArrowUp','ArrowLeft','Home','End'].includes(event.key)&&rows.includes(document.activeElement)){event.preventDefault();event.stopPropagation();const at=rows.indexOf(document.activeElement),next=event.key==='Home'?0:event.key==='End'?rows.length-1:(at+(event.key==='ArrowDown'||event.key==='ArrowRight'?1:-1)+rows.length)%rows.length;chosen=rows[next].dataset.layout;sync();rows[next].focus({preventScroll:false});return;}
      if(event.key==='Tab'){const order=[rows.find(row=>row.tabIndex===0)||rows[0],cancel,...(apply.disabled?[]:[apply])],at=order.indexOf(document.activeElement);if(event.shiftKey&&at<=0){event.preventDefault();order.at(-1).focus();}else if(!event.shiftKey&&(at<0||at===order.length-1)){event.preventDefault();order[0].focus();}}
    };
    list.replaceChildren(...rows);sync();document.addEventListener('keydown',onKey,true);
    cancel.onclick=()=>finish(null);apply.onclick=()=>{if(Date.now()-openedAt<400||!chosen)return;finish(chosen);};
    let pressedOnBackdrop=false;backdrop.onmousedown=event=>{pressedOnBackdrop=event.target===backdrop;};backdrop.onclick=event=>{const clean=pressedOnBackdrop&&event.target===backdrop&&Date.now()-openedAt>400;pressedOnBackdrop=false;if(clean)finish(null);};
    backdrop.classList.add('open');(rows.find(row=>row.tabIndex===0)||rows[0]).focus();
  });
}
// The books of a collection as they are now (the card was made some time ago: its books may have been changed since).
const booksNowOf=books=>{const byId=new Map(state.books.map(book=>[book.id,book]));return (books||[]).map(book=>byId.get(book.id)).filter(Boolean);};
// The menu item: the pop-up for the books of the collection, then the change. `booksOf()` gives the books when the item is clicked.
async function changeOrientationOf(name,booksOf,returnTo=null,known=0){
  const books=booksOf();if(!books.length){toast(known>0?'The books of this collection are not available now: the library they come from is not connected.':'There are no books in this collection to change.');return;}
  const layout=await openOrientationDialog({name,books,returnTo});if(!layout)return;
  await changeOrientationForAll(books,layout);
}
// The orientation of the books changed: the books of this computer in one request (saved once), the books of a shared library one by one through the host (four at a time); what was changed is put in the list in one go and the page is
// drawn again (the cards hold the books as they were).
async function changeOrientationForAll(books,layout){
  const {local,hosted}=splitBookIds(books),done=new Map();let failed=0;
  if(local.length){
    let at=0;try{for(;at<local.length;at+=2000){const reply=await request('/api/books/layout',{method:'PUT',body:JSON.stringify({layout,ids:local.slice(at,at+2000)})});for(const item of reply.updated||[])done.set(item.id,{layout:item.layout,layoutSet:true,layoutAt:item.layoutAt});failed+=(reply.missing||[]).length;}}
    catch(error){if(!done.size){toast(error.message||'The reading orientation could not be changed.');return;}failed+=local.length-at;}
  }
  let next=0;const worker=async()=>{while(next<hosted.length){const id=hosted[next++];try{await request('/api/book/'+id+'/layout',{method:'PUT',body:JSON.stringify({layout})});done.set(id,{layout,layoutSet:true});}catch{failed++;}}};
  await Promise.all(Array.from({length:Math.min(4,hosted.length)},worker));
  if(done.size){state.books=state.books.map(book=>done.has(book.id)?{...book,...done.get(book.id)}:book);render();}
  toast(changeSummary(orientationLabel(layout),done.size,failed));
}
// ---- The library of another computer that this one is connected to (one at a time): its books are shown with this computer's own while the connection is up, and are gone while it is down.
function makeHostIcon(){const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');svg.classList.add('nav-svg');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');const path=document.createElementNS('http://www.w3.org/2000/svg','path');path.setAttribute('d','M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 0c2.5 2.4 3.8 5.4 3.8 9s-1.3 6.6-3.8 9m0-18C9.5 5.4 8.2 8.4 8.2 12s1.3 6.6 3.8 9M3 12h18');svg.appendChild(path);return svg;}
let hostTabKey='';
function renderHostStatus(){
  const host=state.hostConnection,text=$('health-text');
  if(text)text.textContent=!isLocalApp||!host?.saved?'Library is ready.':host.status==='connected'?'Connected to '+host.name+'.':host.status==='rejected'?'PIN refused by '+host.name+'.':'Waiting for '+host.name+'…';
  const tabs=$('host-library-tabs');if(!tabs)return;
  const shown=isLocalApp&&host?.status==='connected',count=shown?state.books.filter(book=>book.remote||book.hostCopy).length:0,key=JSON.stringify([shown,shown?host.name:'',count,state.view]);
  if(key===hostTabKey)return;hostTabKey=key;   // rebuilt only when something it shows changed
  if(!shown){tabs.replaceChildren();return;}
  const button=document.createElement('button');button.type='button';button.className='nav library-root-tab host-library-tab'+(scopeRoot(state.view)==='host'?' active':'');button.dataset.view='host';button.title='The Library of '+host.name;
  const icon=document.createElement('span');icon.className='nav-icon';icon.appendChild(makeHostIcon());const label=document.createElement('span');label.className='library-root-name nav-label';label.textContent=host.name;const number=document.createElement('em');number.textContent=String(count);
  button.append(icon,label,number);button.onclick=()=>setView('host');tabs.replaceChildren(button);
}
// The reader's red × says what it does: it exits Leaf, or, with Minimize to Tray checked, closes it into the tray.
function syncQuitButton(){const button=$('reader-quit');if(!button)return;const toTray=!!state.minimizeToTray;button.title=toTray?'Close Leaf (it keeps running in the tray)':'Exit Leaf';button.setAttribute('aria-label',toTray?'Close the Application (it keeps running in the tray)':'Exit Application');}
const SUBMENU_SWITCH_MS=260;
const openSubmenus=new Set();   // (the submenus that are open, so that closing them on every scroll does not search the whole page for them)
function closeCollectionSubmenus(){if(!openSubmenus.size)return;for(const sub of openSubmenus){sub.hidden=true;sub.parentElement?.querySelector('.book-menu-parent')?.setAttribute('aria-expanded','false');}openSubmenus.clear();}
// A row of a cover's ⋮ menu with a right arrow that opens a submenu: to the right of the menu, on hover or click and with the keys. fill(sub) makes its rows each time it opens, so they are always the current ones.
// The submenu is fixed to the window, so a row of covers that scrolls, or a card at the edge of the page, does not cut it off.
function makeMenuSub(labelText,fill){
  const wrap=document.createElement('div');wrap.className='book-menu-sub';
  const parent=document.createElement('button');parent.type='button';parent.className='book-menu-item book-menu-parent';parent.setAttribute('role','menuitem');parent.setAttribute('aria-haspopup','menu');parent.setAttribute('aria-expanded','false');
  const label=document.createElement('span');label.textContent=labelText;const arrow=document.createElement('span');arrow.className='book-menu-arrow';arrow.setAttribute('aria-hidden','true');arrow.textContent='›';parent.append(label,arrow);
  const sub=document.createElement('div');sub.className='book-submenu';sub.setAttribute('role','menu');sub.hidden=true;wrap.append(parent,sub);
  let timer=0;
  const place=()=>{
    const menu=wrap.parentElement?.getBoundingClientRect()||parent.getBoundingClientRect(),row=parent.getBoundingClientRect(),width=sub.offsetWidth,height=sub.offsetHeight,room=document.documentElement.clientWidth;
    let left=menu.right+2;if(left+width>room-8)left=Math.max(8,menu.left-width-2);
    sub.style.left=Math.round(left)+'px';sub.style.top=Math.round(Math.max(8,Math.min(row.top-5,window.innerHeight-height-8)))+'px';
  };
  const open=focusFirst=>{clearTimeout(timer);closeCollectionSubmenus();sub.replaceChildren();fill(sub);sub.hidden=false;openSubmenus.add(sub);parent.setAttribute('aria-expanded','true');place();if(focusFirst)sub.querySelector('button')?.focus({preventScroll:true});};
  const close=()=>{clearTimeout(timer);sub.hidden=true;openSubmenus.delete(sub);parent.setAttribute('aria-expanded','false');};
  parent.onclick=event=>{event.stopPropagation();open(false);};
  // The pointer on its way from one submenu to its list may cross the other row of the menu: when another submenu is open this one takes its place only after a short wait (and not at all if the pointer has left by then).
  wrap.addEventListener('mouseenter',()=>{clearTimeout(timer);if(!sub.hidden)return;if(openSubmenus.size)timer=setTimeout(()=>open(false),SUBMENU_SWITCH_MS);else open(false);});
  wrap.addEventListener('mouseleave',()=>{clearTimeout(timer);timer=setTimeout(close,220);});
  parent.addEventListener('keydown',event=>{if(event.key==='ArrowRight'||event.key==='Enter'||event.key===' '){event.preventDefault();event.stopPropagation();open(true);}});
  sub.addEventListener('keydown',event=>{
    const items=[...sub.querySelectorAll('button')],at=items.indexOf(document.activeElement);
    if(event.key==='ArrowLeft'){event.preventDefault();event.stopPropagation();close();parent.focus({preventScroll:true});}
    else if(event.key==='ArrowDown'||event.key==='ArrowUp'){event.preventDefault();event.stopPropagation();items[(at+(event.key==='ArrowDown'?1:-1)+items.length)%items.length]?.focus();}
  });
  return {wrap,parent,sub};
}
// "Add to Collection ›" in a cover's ⋮ menu: when more than five collections exist it starts with "View All Collections" (a pop-up with all of them), then come the five that changed last (the latest first), then "Create New Collection".
// "Remove from ›" is there only for a book that is in a collection; its submenu lists the collections the book is in, and a click takes the book out of that one.
function makeCollectionMenuItems(book){
  const add=makeMenuSub('Add to Collection',sub=>{
    if(needsViewAll(state.userCollections)){
      const all=document.createElement('button');all.type='button';all.className='book-menu-item book-submenu-viewall';all.setAttribute('role','menuitem');all.textContent='View All Collections…';
      all.onclick=event=>{event.stopPropagation();const trigger=add.wrap.parentElement?.previousElementSibling||null;closeBookMenus();openAllCollectionsDialog(book,trigger);};sub.appendChild(all);
      const top=document.createElement('div');top.className='book-submenu-divider';sub.appendChild(top);
    }
    for(const collection of recentCollections(state.userCollections,MENU_COLLECTIONS)){
      const item=document.createElement('button');item.type='button';item.className='book-menu-item book-submenu-item';item.setAttribute('role','menuitem');item.title=collection.name;
      const name=document.createElement('span');name.className='book-submenu-name';name.textContent=collection.name;item.appendChild(name);
      if(collectionHas(collection,book.id)){item.classList.add('is-member');const mark=document.createElement('span');mark.className='book-submenu-mark';mark.setAttribute('aria-hidden','true');mark.textContent='✓';item.appendChild(mark);item.setAttribute('aria-label',collection.name+' (this book is in it)');}
      item.onclick=event=>{event.stopPropagation();closeBookMenus();addBookToCollection(collection.id,book);};
      sub.appendChild(item);
    }
    if(sub.querySelector('.book-submenu-item')){const line=document.createElement('div');line.className='book-submenu-divider';sub.appendChild(line);}
    const create=document.createElement('button');create.type='button';create.className='book-menu-item book-submenu-create';create.setAttribute('role','menuitem');create.textContent='Create New Collection…';
    create.onclick=event=>{event.stopPropagation();const trigger=add.wrap.parentElement?.previousElementSibling||null;closeBookMenus();createCollectionFor(book,trigger);};sub.appendChild(create);
  });
  const remove=makeMenuSub('Remove From',sub=>{
    for(const collection of collectionsWithBook(state.userCollections,book.id)){
      const item=document.createElement('button');item.type='button';item.className='book-menu-item book-submenu-item book-submenu-remove';item.setAttribute('role','menuitem');item.title='Take This Book Out of '+collection.name;
      const name=document.createElement('span');name.className='book-submenu-name';name.textContent=collection.name;item.appendChild(name);
      item.onclick=event=>{event.stopPropagation();closeBookMenus();removeBookFromCollection(collection.id,book);};
      sub.appendChild(item);
    }
  });
  // "Remove from" is made when the menu opens (refresh): a book put in a collection a moment ago has it, one taken out of its last collection does not.
  const refresh=()=>{add.wrap.hidden=!isLocalApp;remove.wrap.hidden=!(isLocalApp&&collectionsWithBook(state.userCollections,book.id).length>0);};
  add.wrap.hidden=!isLocalApp;remove.wrap.hidden=true;   // (not worked out for every cover when the page is built, only when its menu opens)
  return {add:add.wrap,remove:remove.wrap,refresh};
}
// (a scroll inside a submenu, a long list, does not close it; any other scroll does)
window.addEventListener('scroll',event=>{if(event.target instanceof Element&&event.target.closest('.book-submenu'))return;closeCollectionSubmenus();},{passive:true,capture:true});window.addEventListener('resize',closeCollectionSubmenus);
function closeBookMenus(){closeCollectionSubmenus();document.querySelectorAll('.book-menu:not([hidden])').forEach(menu=>{menu.hidden=true;menu.previousElementSibling?.setAttribute('aria-expanded','false');menu.closest('.book-card,.folder-card')?.classList.remove('book-menu-open');});}
document.addEventListener('pointerdown',event=>{if(!event.target.closest('.book-actions'))closeBookMenus();if(!event.target.closest('.filter-anchor')&&Date.now()>=filterClicksOffUntil)closeFilterMenu();if(!event.target.closest('.filter-anchor')){closeSortMenu();closeShelfMenu();}});
document.addEventListener('keydown',event=>{if(event.key==='Escape'){const menu=document.querySelector('.book-menu:not([hidden])'),trigger=menu?.previousElementSibling;closeBookMenus();trigger?.focus();if(!$('filter-menu')?.hidden){closeFilterMenu();$('filter-button').focus();}if(!$('sort-menu')?.hidden){closeSortMenu();$('sort-button').focus();}if(!$('shelf-menu')?.hidden){closeShelfMenu();$('shelf-button').focus();}}});
async function downloadBook(book,button){
  button.disabled=true;button.textContent='Downloading…';
  try{
    const response=await fetch('/api/book/'+book.id+'/file');if(response.status===401&&!isLocalApp)$('remote-login-backdrop').classList.add('open');if(!response.ok){const result=await response.json().catch(()=>({}));throw new Error(result.error||'Could not download this book.');}
    const blob=await response.blob(),url=URL.createObjectURL(blob),anchor=document.createElement('a');anchor.href=url;anchor.download=book.filename||book.title||'book';anchor.hidden=true;document.body.appendChild(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),300000);
    try{await saveCachedBook(book,blob);button.textContent='Download Again';toast('Downloaded '+(book.title||book.filename)+' to this computer. Leaf will read its saved copy and sync progress when connected.');}
    catch{button.textContent='Download';toast('The file was downloaded, but Leaf could not keep an offline reading copy. Check this browser\'s storage space.');}
  }catch(error){button.textContent='Download';toast(error.message||'Could not download this book.');}
  finally{button.disabled=false;}
}
// "Mark Book as Read" / "Mark Book as Unread" in the ⋮ menu of a cover. The mark is part of the book's reading position (progress.read: see read-state.js), so for a book of a shared library it is written to the host too.
async function setBookRead(book,read){
  const name=book.title||book.filename;
  try{
    const updated=await request('/api/book/'+book.id+'/progress',{method:'POST',body:JSON.stringify({read})});
    if(!updated||updated.id!==book.id)throw new Error('The library did not answer for this book.');
    state.books=state.books.map(item=>item.id===updated.id?updated:item);updateFilterCacheForBook(updated);render();
    toast('Marked "'+name+'" as '+(read?'read.':'unread.'));
  }catch(error){toast(error?.message||'Could not change this book.');}
}
// "Download" in the app for a book that is streamed from a shared library: the file is saved in this computer's own library as a marked up copy (see downloadHostBook in main.cjs).
const downloadsRunning=new Set();
function showDownloadProgress(progress){const percent=progress&&progress.total>0?Math.min(99,Math.floor(progress.received*100/progress.total)):null;document.querySelectorAll('[data-download-for="'+progress?.id+'"]').forEach(button=>{button.textContent=percent===null?'Downloading…':'Downloading… '+percent+'%';});}
async function downloadHostBook(book,button){
  if(downloadsRunning.has(book.id))return;
  const name=book.title||book.filename;downloadsRunning.add(book.id);button.disabled=true;button.textContent='Downloading…';toast('Downloading "'+name+'"…');
  try{
    const result=await window.leaf.downloadHostBook(book.id);
    if(!result?.ok)throw new Error(result?.error||'Could not download this book.');
    if(result.library)window.dispatchEvent(new CustomEvent('leaf-library',{detail:result.library}));
    toast(result.already?'"'+name+'" was downloaded before: its copy is in '+result.folder+'.':'Downloaded "'+name+'" to '+result.folder+'. The copy is in your library now, tagged Marked Up.');
  }catch(error){toast(error?.message||'Could not download this book.');}
  finally{downloadsRunning.delete(book.id);button.disabled=false;button.textContent='Download';document.querySelectorAll('[data-download-for="'+book.id+'"]').forEach(item=>{item.disabled=false;item.textContent='Download';});}
}
// "Remove local copy": on this computer, the marked up copy made from a book (a file beside the original, moved to the Recycle Bin; the original comes back into the library);
// on another computer's view of a shared library, the copy saved there (downloaded, or saved with pen markings). A question comes first.
function askRemoveLocalCopy(text){return new Promise(resolve=>{const backdrop=$('local-copy-backdrop'),yes=$('local-copy-confirm'),no=$('local-copy-cancel');$('local-copy-text').textContent=text;const done=answer=>{backdrop.classList.remove('open');yes.onclick=no.onclick=backdrop.onclick=null;document.removeEventListener('keydown',onKey,true);resolve(answer);};const onKey=event=>{if(document.body.classList.contains('reader-open'))return;if(event.key==='Escape'){event.preventDefault();event.stopPropagation();done(false);}};document.addEventListener('keydown',onKey,true);yes.onclick=()=>done(true);no.onclick=()=>done(false);backdrop.onclick=event=>{if(event.target===backdrop)done(false);};backdrop.classList.add('open');no.focus();});}
async function removeLocalCopy(book,{hasCopies,ownCopy,forget}){
  const name=book.title||book.filename;
  try{
    if(isLocalApp){
      const count=hasCopies?book.markedUpCopies.length:1;
      const text=book.downloadedFrom?'"'+name+'" in your library is the copy you downloaded from '+(book.downloadedFrom.name||'a shared library')+' ('+book.filename+'). Removing it moves that file to the Recycle Bin; the book stays in the shared library, and comes back there with the heart of this copy and, when that library is connected, the page and read mark of this copy.':ownCopy&&!hasCopies?'"'+name+'" in the library is your marked-up copy ('+book.filename+'). Removing it moves that file to the Recycle Bin and brings the original book back into the library. The pen markings in the copy are lost; the original file is not changed.':'This moves '+(count===1?'the marked-up copy':count+' marked-up copies')+' of "'+name+'" to the Recycle Bin. The pen markings in '+(count===1?'it':'them')+' are lost; the original book is not changed.';
      if(!await askRemoveLocalCopy(text))return;
      const result=await window.leaf.removeLocalCopy(book.id);
      if(!result?.ok){if(result?.gone)forget();toast(result?.error||'Could not remove the local copy.');return;}
      if(result.library)window.dispatchEvent(new CustomEvent('leaf-library',{detail:result.library}));
      toast('Removed the local copy of '+name+'.');
    }else{
      const text=(cachedBookInfo(book.id)?.markedUp?'The copy of "'+name+'" kept on this computer has your pen markings; removing it loses them (the file saved to your Downloads folder is not touched). ':'This removes the copy of "'+name+'" kept on this computer for offline reading. ')+'The book stays in the shared library.';
      if(!await askRemoveLocalCopy(text))return;
      await removeCachedBook(book.id);toast('Removed the local copy of '+name+' from this computer.');
    }
  }catch(error){toast(error?.message||'Could not remove the local copy.');}
}
// "Delete All Local Copies" in the menu of a collection (2.0.13, bulk-actions.js): what this window can remove. In the app, the copies downloaded from a shared library (main.cjs moves the files to the Recycle Bin); in a browser on another computer, the books kept there for offline reading.
function deleteLocalCopiesBridge(){
  if(isLocalApp){if(!window.leaf?.removeDownloadedCopies)return null;return{isCached:()=>false,confirm:askRemoveLocalCopy,remove:async ids=>{const result=await window.leaf.removeDownloadedCopies(ids);if(result?.library)window.dispatchEvent(new CustomEvent('leaf-library',{detail:result.library}));return result;}};}
  return{isCached:id=>isBookCached(id),confirm:askRemoveLocalCopy,remove:async ids=>{let removed=0,failed=0;for(const id of ids){try{await removeCachedBook(id);removed++;}catch{failed++;}}render();return{removed,failed};}};
}
async function syncPendingProgress(){
  try{
    const pending=await getPendingProgress();let changed=false;
    for(const item of pending){
      const book=state.books.find(candidate=>candidate.id===item.id);if(!book)continue;
      const savedAt=Number(item.progress.updatedAt)||0,hostAt=Number(book.progress?.updatedAt)||0;
      if(savedAt>hostAt){try{const updated=await request('/api/book/'+item.id+'/progress',{method:'POST',body:JSON.stringify(item.progress)});state.books=state.books.map(candidate=>candidate.id===item.id?updated:candidate);updateFilterCacheForBook(updated);changed=true;await clearPendingProgress(item.id,savedAt);}catch{return;}}
      else await clearPendingProgress(item.id,savedAt);
    }
    if(changed)render();
  }catch{}
}
const pageCountQueue=[],pageCountQueued=new Set(),pageCountFailed=new Set(),pageCountStreamed=new Set(),pageCountRetryAt=new Map();let pageCountWorkers=0,pageCountStreamedBusy=0;
// A streamed book whose count failed (the network blinked, or the file cannot be counted) is tried again after ten minutes, not at every redraw.
const pageCountRetryWait=book=>Boolean(book.remote)&&(pageCountRetryAt.get(book.id)||0)>Date.now();
// The reading progress of a collection or of books grouped together (1.9.37): the pages read of all its books out of the pages of all of them (a book that is read counts whole; the others by their position). Books whose page count is not known yet are left out.
function collectionProgress(books){let total=0,done=0;for(const book of books||[]){const pages=Number(book.pageCount);if(!Number.isInteger(pages)||pages<1)continue;total+=pages;done+=isRead(book)?pages:Math.min(pages,Math.round(Math.max(0,Math.min(1,Number(book.progress&&book.progress.value)||0))*pages));}return total?{total,done}:null;}
function addCollectionProgress(cover,books){const p=collectionProgress(books);if(!p||p.done<=0)return;const bar=document.createElement('div');bar.className='book-progress collection-progress';bar.title=p.done.toLocaleString()+' of '+p.total.toLocaleString()+' pages read';const fill=document.createElement('i');fill.style.width=Math.round(p.done/p.total*100)+'%';bar.appendChild(fill);cover.appendChild(bar);}
function bookPageLabel(book){if(book.audio)return audioLabel(book);const total=Number(book.pageCount);if(!Number.isInteger(total)||total<1)return pageCountFailed.has(book.id)||pageCountRetryWait(book)?'Page count unavailable.':'Calculating page count…';const saved=book.progress||{},page=['EPUB','KEPUB','MOBI','AZW3','AZW','FB2'].includes(book.format)?Math.ceil((Number(saved.value)||0)*total):Number(saved.page)||1;return `${Math.max(1,Math.min(total,page))}/${total} Pages`;}
let sortRenderTimer=null;
// What page counts shape: the order by pages or progress, a Length filter (a book with no count is in none of them) and the Duplicates filter. When a count is found the view is drawn again, not more than once a second (three for the orders, whose lists are long)
// and not only after the last count, which in a long run would be never; and once more when the counting is over.
const countsShapeView=()=>isBrowseView()&&(['pages','progress'].includes(validSort(state.sort))||state.filters.some(filter=>filter.kind==='length'||filter.kind==='duplicates'));
function scheduleSortRender(){if(!countsShapeView()||sortRenderTimer)return;sortRenderTimer=setTimeout(()=>{sortRenderTimer=null;if(countsShapeView())render();},['pages','progress'].includes(validSort(state.sort))?3000:1000);}
// The books of a shared library are counted over the network, so only while a filter needs it (Length, Duplicates), two at a time like the others (each count is kept on the host: once is enough for every computer),
// and the ones that were not taken yet are let go when the filter is turned off or the person leaves All Books.
const countsWanted=()=>isBrowseView()&&state.filters.some(filter=>filter.kind==='length'||filter.kind==='duplicates');
const streamedCountsLeft=()=>pageCountStreamed.size+pageCountStreamedBusy;
// Duplicates and lengths are judged by page count, which is worked out lazily: while such a filter is on every book gets one (the books of a shared library too), when the filter is turned on, when it comes back, and when the books change (a scan, the host's list).
const requestCountsForFilters=()=>{if(countsWanted())for(const book of scopeBooks())requestPageCount(book,true,true);};
function dropStreamedCounts(){if(!pageCountStreamed.size)return;const keep=pageCountQueue.filter(book=>!pageCountStreamed.has(book.id));for(const book of pageCountQueue)if(pageCountStreamed.has(book.id))pageCountQueued.delete(book.id);pageCountQueue.length=0;pageCountQueue.push(...keep);pageCountStreamed.clear();}
function updatePageCountLabels(book){scheduleSortRender();state.books=state.books.map(item=>item.id===book.id?{...item,pageCount:book.pageCount}:item);updateFilterCacheForBook(book);scheduleDuplicateRefresh();const current=state.books.find(item=>item.id===book.id)||book;document.querySelectorAll('[data-page-count-for="'+book.id+'"]').forEach(label=>{label.textContent=bookPageLabel(current);});}
async function runPageCountQueue(){while(pageCountWorkers<2&&pageCountQueue.length){const book=pageCountQueue.shift(),streamed=pageCountStreamed.delete(book.id);if(state.books.some(item=>item.id===book.id&&Number(item.pageCount)>0)){pageCountQueued.delete(book.id);continue;}pageCountWorkers++;if(streamed)pageCountStreamedBusy++;getBookPageCount(book).then(async pageCount=>{if(!Number.isInteger(pageCount)||pageCount<1)throw new Error('No pages found');const updated={...book,pageCount};updatePageCountLabels(updated);try{const saved=await request('/api/book/'+book.id+'/page-count',{method:'PUT',body:JSON.stringify({pageCount})});updatePageCountLabels(saved);}catch{}}).catch(()=>{if(book.remote)pageCountRetryAt.set(book.id,Date.now()+600000);else pageCountFailed.add(book.id);document.querySelectorAll('[data-page-count-for="'+book.id+'"]').forEach(label=>{label.textContent=bookPageLabel(book);});}).finally(()=>{pageCountQueued.delete(book.id);pageCountWorkers--;if(streamed)pageCountStreamedBusy--;runPageCountQueue();});}if(!pageCountQueue.length&&!pageCountWorkers)scheduleSortRender();}
// bulk: every book that a filter or an order needs counted. The books of a shared library are left out of an order's bulk (they are counted when they come into view) and counted for a filter (streamed).
function requestPageCount(book,bulk=false,streamed=false){if(book.audio)return;if(bulk&&book.remote&&!streamed)return;if(pageCountRetryWait(book))return;if(!bulk)pageCountStreamed.delete(book.id);if(Number(book.pageCount)>0||pageCountQueued.has(book.id)||pageCountFailed.has(book.id))return;pageCountQueued.add(book.id);if(bulk&&book.remote)pageCountStreamed.add(book.id);pageCountQueue.push(book);runPageCountQueue();}
const pageCountObserver=new IntersectionObserver(entries=>{for(const entry of entries){if(!entry.isIntersecting)continue;pageCountObserver.unobserve(entry.target);const book=state.books.find(item=>item.id===entry.target.dataset.pageCountFor);if(book)requestPageCount(book);}},{rootMargin:'350px'});
// ---- Long lists of covers (lazy-cards.js): a list of more than 400 cards is laid out with a light stand-in for each and the cards near the window are built as it moves. A card is built from the book as it is now (state.books is replaced, not changed, when a book changes).
const cardWindow=createCardWindow();
let bookMapOf=null,bookMap=new Map();
const bookNow=book=>{if(bookMapOf!==state.books){bookMapOf=state.books;bookMap=new Map();for(const item of state.books)if(!bookMap.has(item.id))bookMap.set(item.id,item);}return bookMap.get(book.id)||book;};
const bookStub=book=>{const element=document.createElement('article');element.className='book-card card-stub';element.dataset.id=book.id;return element;};
const collectionStub=collection=>{const element=document.createElement('article');element.className='book-card collection-card card-stub';element.dataset.collection=collection.key;return element;};
const dropCardObservers=card=>{const label=card.querySelector('.book-page-count');if(label)pageCountObserver.unobserve(label);};
const posterStub=collection=>{const element=document.createElement('article');element.className='book-card collection-card user-collection-card card-stub';element.dataset.collection=collection.id;return element;};
const bookCards={make:book=>makeCard(bookNow(book)),stub:bookStub,release:dropCardObservers,keyOf:book=>book.id};
const shelfCards={make:item=>item.poster?makeUserCollectionCard(item.poster):item.collection?makeCollectionCard(item.collection):makeCard(bookNow(item.book)),stub:item=>item.poster?posterStub(item.poster):item.collection?collectionStub(item.collection):bookStub(item.book),release:dropCardObservers,keyOf:item=>item.poster?'u:'+item.poster.id:item.collection?'c:'+item.collection.key:item.book.id};
// The heart of a card. A heart taken off while the view lists only favorites (the Favorites filter of All Books, or the Favorites tab) makes the card leave at once and the next one slide under the pointer:
// the second click of a double click would take that book's heart off too, so clicks on hearts are ignored for a moment after. A heart the computer sharing the library refuses is put back.
let heartClicksOffUntil=0;
const heartRemovesCard=()=>(isBrowseView()&&hasKind(state.filters,'favorites'))||scopeRoot(state.view)==='Favorites';
function toggleFavorite(book){
  if(Date.now()<heartClicksOffUntil)return;
  const next=!state.favorites.has(book.id);
  state.favorites=new Set(state.favorites);   // (a new set, not the same one changed: see duplicateIdsHere)
  if(next)state.favorites.add(book.id);else state.favorites.delete(book.id);
  const current=state.books.find(x=>x.id===book.id);if(current)current.favorite=next;
  if(!next&&heartRemovesCard())heartClicksOffUntil=Date.now()+450;
  render();
  request('/api/book/'+book.id,{method:'PUT',body:JSON.stringify({favorite:next})}).catch(err=>{
    if(state.favorites.has(book.id)===next){state.favorites=new Set(state.favorites);if(next)state.favorites.delete(book.id);else state.favorites.add(book.id);const again=state.books.find(x=>x.id===book.id);if(again)again.favorite=!next;render();}
    toast(err.message);
  });
}
// The heart of a collection (1.9.11): on the cover of a series card and of a collection of the person's, where the heart of a book is. The books of a favorite collection are not hearted; the Favorites tab and the Favorites filter show the
// collection as one card (favorite-collections.js). A heart taken off while the list shows only favorites makes the card leave at once, like a book's (heartClicksOffUntil). Only the computer that has the library changes them.
function toggleCollectionFavorite(key){
  if(Date.now()<heartClicksOffUntil)return;
  const next=!state.favoriteCollections.has(key);
  state.favoriteCollections=new Set(state.favoriteCollections);
  if(next)state.favoriteCollections.add(key);else state.favoriteCollections.delete(key);
  if(!next&&heartRemovesCard())heartClicksOffUntil=Date.now()+450;
  render();
  request('/api/favorite-collections',{method:'PUT',body:JSON.stringify({key,favorite:next})}).catch(error=>{
    if(state.favoriteCollections.has(key)===next){state.favoriteCollections=new Set(state.favoriteCollections);if(next)state.favoriteCollections.delete(key);else state.favoriteCollections.add(key);render();}
    toast(error.message);
  });
}
function makeCollectionHeart(key,name){
  const on=Boolean(state.favoriteCollections?.has(key)),heart=document.createElement('button');heart.type='button';heart.className='favorite-btn collection-favorite-btn';heart.classList.toggle('is-favorite',on);heart.textContent=on?'♥':'♡';
  heart.title=on?'Take the '+name+' Collection off the Favorites':'Make the '+name+' Collection a Favorite';heart.setAttribute('aria-label',heart.title);heart.setAttribute('aria-pressed',String(on));heart.hidden=!isLocalApp;
  heart.onclick=event=>{event.stopPropagation();toggleCollectionFavorite(key);};return heart;
}
// The ⋮ menu of a cover is 185 px wide. On a narrow cover it starts at the cover's left edge and runs to the right; where that would run out of the window (the last covers of a row, and small covers are narrow) it ends at the cover's right edge instead.
function alignCoverMenu(menu,card){const box=card.getBoundingClientRect();menu.classList.toggle('book-menu-align-left',box.left+185<=document.documentElement.clientWidth);}   /* (2.0.7: the options button is at the bottom left of the cover, so its menu begins at the left edge of the cover whenever there is room for it) */function makeCard(book) {
  const card = document.createElement('article'); card.className = 'book-card' + (isAudioFormat(book.format) ? ' audio-card' : ''); card.dataset.id = book.id;
  const cover = document.createElement('div'); cover.className = 'book-cover ' + paletteFor(book); cover.title = 'Read ' + book.title; cover.setAttribute('aria-label','Cover Art for '+(book.title||book.filename));setCover(cover, book);
  cover.addEventListener('click', e => { if (e.target.closest('.favorite-btn,.book-more-btn,.book-menu')) return; openReader(book); });
  const fav = document.createElement('button'); fav.className='favorite-btn'; fav.title='Toggle Favorite'; fav.textContent=state.favorites.has(book.id)?'♥':'♡'; fav.classList.toggle('is-favorite',state.favorites.has(book.id));
  fav.onclick=e=>{e.stopPropagation();toggleFavorite(book);};
  const actions=document.createElement('div');actions.className='book-actions';
  // The pen at the top left of a cover (shown on hover, like the ⋮ at the top right) opens the book editor; other computers cannot change the library.
  const edit=document.createElement('button');edit.type='button';edit.className='book-edit-btn';edit.title='Edit Details';edit.setAttribute('aria-label','Edit '+(book.title||book.filename));edit.innerHTML=penIcon();edit.hidden=!isLocalApp;   /* (1.9.40: on every cover; the details of a host's book are sent to the host) */edit.onclick=event=>{event.stopPropagation();closeBookMenus();openBookEditor(book.id);};
  const more=document.createElement('button');more.type='button';more.className='book-more-btn';more.title='Book Options';more.setAttribute('aria-label','Options for '+(book.title||book.filename));more.setAttribute('aria-haspopup','menu');more.setAttribute('aria-expanded','false');more.textContent='⋮';
  const menu=document.createElement('div');menu.className='book-menu';menu.setAttribute('role','menu');menu.hidden=true;
  // The menu is made when it is opened (and made again each time, so it is always the current one): a cover that is only looked at does not carry it.
  const fillMenu=()=>{
    // A marked up copy stands in for its original in the library; on its cover the menu opens its folder and removes it. On another computer, "Remove local copy" removes the copy saved there.
    const hasCopies=!!(isLocalApp&&book.markedUpCopies?.length),ownCopy=!!(isLocalApp&&(book.markedUpFrom||book.downloadedFrom)),localCopy=!!(window.leaf?.markedUpCopy&&window.leaf?.removeLocalCopy&&(hasCopies||ownCopy));
    const openFolder=document.createElement('button');openFolder.type='button';openFolder.className='book-menu-item';openFolder.setAttribute('role','menuitem');openFolder.textContent='Open Containing Folder';openFolder.hidden=!isLocalApp||!!book.remote||(ownCopy&&!hasCopies);openFolder.onclick=async event=>{event.stopPropagation();closeBookMenus();try{const result=await window.leaf.openBookFolder(book.id);if(!result?.ok)toast(result?.error||'Could not open this book\'s folder.');}catch(error){toast(error.message||'Could not open this book\'s folder.');}};
    // Only when a marked up copy (written when a book with pen markings is closed and saved) exists beside this book; other computers cannot open folders.
    const markedUpFolder=document.createElement('button');markedUpFolder.type='button';markedUpFolder.className='book-menu-item book-menu-wrap';markedUpFolder.setAttribute('role','menuitem');markedUpFolder.textContent='Open Containing Folder for Marked-Up Copy';markedUpFolder.hidden=!localCopy;
    const forgetMarkedUp=()=>{delete book.markedUpCopies;markedUpFolder.hidden=true;removeLocal.hidden=true;};
    markedUpFolder.onclick=async event=>{event.stopPropagation();closeBookMenus();try{const result=await window.leaf.markedUpCopy(book.id,true);if(!result?.ok){if(result?.gone)forgetMarkedUp();toast(result?.error||'Could not open the marked-up copy\'s folder.');}}catch(error){toast(error.message||'Could not open the marked-up copy\'s folder.');}};
    const removeLocal=document.createElement('button');removeLocal.type='button';removeLocal.className='book-menu-item';removeLocal.setAttribute('role','menuitem');removeLocal.textContent='Remove Local Copy';removeLocal.hidden=isLocalApp?!localCopy:!isBookCached(book.id);
    removeLocal.onclick=async event=>{event.stopPropagation();closeBookMenus();await removeLocalCopy(book,{hasCopies,ownCopy,forget:forgetMarkedUp});};
    // "Colorize entire book" (1.8.87): the whole book coloured in the background and saved beside it as its coloured copy; a book in colour already is refused with a message.
    const colourWhole=document.createElement('button');colourWhole.type='button';colourWhole.className='book-menu-item';colourWhole.setAttribute('role','menuitem');colourWhole.dataset.colorizeFor=book.id;const colourJob=colourJobs.get(book.remote?downloadedCopyOf(book)?.id:book.id);colourWhole.textContent=colourJobLabel(colourJob);colourWhole.hidden=!isLocalApp||!isColourable(book);colourWhole.disabled=Boolean(colourJob&&(colourJob.state==='queued'||colourJob.state==='colouring'));colourWhole.onclick=event=>{event.stopPropagation();closeBookMenus();colorizeWholeBook(book);};
    const download=document.createElement('button');download.type='button';download.className='book-menu-item';download.setAttribute('role','menuitem');download.dataset.downloadFor=book.id;download.textContent=isLocalApp?(downloadsRunning.has(book.id)?'Downloading…':'Download'):isBookCached(book.id)?'Download Again':'Download';download.hidden=isLocalApp&&!(book.remote&&window.leaf?.downloadHostBook)||!!book.audio?.tracks;download.disabled=isLocalApp&&downloadsRunning.has(book.id);download.onclick=event=>{event.stopPropagation();closeBookMenus();if(isLocalApp)downloadHostBook(book,download);else downloadBook(book,download);};
    // Directly under "Add to Collection": the book is read, or not (a check mark at the bottom left of its cover says so).
    const markRead=document.createElement('button');markRead.type='button';markRead.className='book-menu-item';markRead.setAttribute('role','menuitem');markRead.textContent=isRead(book)?'Mark Book as Unread':'Mark Book as Read';markRead.onclick=event=>{event.stopPropagation();closeBookMenus();const current=state.books.find(item=>item.id===book.id)||book;setBookRead(current,!isRead(current));};
    const remove=document.createElement('button');remove.type='button';remove.className='book-menu-item book-menu-remove';remove.setAttribute('role','menuitem');remove.textContent='Remove From Library';remove.hidden=!isLocalApp||!!book.remote;remove.onclick=async event=>{event.stopPropagation();closeBookMenus();try{await request('/api/book/'+book.id,{method:'DELETE'});state.books=state.books.filter(item=>item.id!==book.id);state.favorites.delete(book.id);dropBookFromFilterCache(book.id);render();updateCoverProgress();scheduleDuplicateRefresh();toast('Book removed from Leaf. The file remains on your computer.');if(book.markedUpFrom)loadState();}catch(error){toast(error.message);}};
    const regroup=document.createElement('button');regroup.type='button';regroup.className='book-menu-item';regroup.setAttribute('role','menuitem');regroup.textContent='Group Into Collection Again';const series=seriesOf(book);regroup.hidden=!(series&&state.splitCollections.has(series.key)&&scopeBooks().filter(item=>seriesOf(item)?.key===series.key).length>=2);regroup.onclick=event=>{event.stopPropagation();closeBookMenus();setCollectionSplit(series.key,false,series.name);};
    // "Go to Collection" (2.0.11): the collection Leaf made of this book and the others of its series, opened. Not there for a book that is in no such collection (it stands alone, or its collection was taken apart), nor on the page of that collection itself.
    const goCollection=document.createElement('button');goCollection.type='button';goCollection.className='book-menu-item';goCollection.setAttribute('role','menuitem');goCollection.textContent='Go to Collection';const ownCollection=autoCollectionOf(book);goCollection.hidden=!ownCollection||parseSeriesView(state.view)?.key===ownCollection.key;if(ownCollection)goCollection.title='Open the '+ownCollection.name+' Collection';
    goCollection.onclick=event=>{event.stopPropagation();closeBookMenus();const found=autoCollectionOf(book);if(!found)return;setView(seriesView(found.key,found.inScope&&isBrowseView()&&scopeName()?state.view:''));};
    const collectionItems=makeCollectionMenuItems(book);menu.replaceChildren();menu.append(openFolder,collectionItems.add,goCollection,markRead,colourWhole,download,collectionItems.remove,markedUpFolder,removeLocal,regroup,remove);collectionItems.refresh();
  };
  more.onclick=event=>{event.stopPropagation();const open=menu.hidden;closeBookMenus();if(open)fillMenu();menu.hidden=!open;more.setAttribute('aria-expanded',String(open));card.classList.toggle('book-menu-open',open);alignCoverMenu(menu,card);};
  actions.append(edit,more,menu);cover.appendChild(fav);if(isRead(book)){const done=document.createElement('span');done.className='read-badge';done.textContent='✓';done.title='Read';done.setAttribute('role','img');done.setAttribute('aria-label','Read');cover.appendChild(done);}if(isDownloaded(book)){const got=document.createElement('span');got.className='downloaded-badge';got.innerHTML=DOWNLOADED_ICON;got.title='Downloaded: a copy of this book is saved on this computer';got.setAttribute('role','img');got.setAttribute('aria-label','Downloaded');cover.appendChild(got);}card.append(cover,actions);
  const title = document.createElement('div'); title.className = 'book-title'; title.textContent = book.title || book.filename;
  const author = document.createElement('div'); author.className = 'book-author'; const who=authorText(book); author.textContent = who; author.hidden=!who;
  const pageCount=document.createElement('div');pageCount.className='book-author book-page-count';pageCount.dataset.pageCountFor=book.id;pageCount.textContent=bookPageLabel(book);if(!Number(book.pageCount)&&!pageCountFailed.has(book.id))pageCountObserver.observe(pageCount);
  const tags = document.createElement('div'); tags.className = 'book-tags'; {const cached=!isLocalApp?cachedBookInfo(book.id):null,kind=book.markedUpFrom||book.downloadedFrom||book.markedUp||cached?.markedUp?'Marked up':cached?'Downloaded':'';if(kind){const x=document.createElement('span');x.className='tag '+(kind==='Marked up'?'marked-tag':'downloaded-tag');x.textContent=kind==='Marked up'?'Marked Up':kind;x.title=kind==='Marked up'?(book.downloadedFrom?'Your copy, downloaded from '+(book.downloadedFrom.name||'a shared library')+'; the book there is unchanged.':'Your copy with pen markings; the original file is unchanged.'):'Saved on this computer for offline reading.';tags.appendChild(x);}} /* (1.9.34: no "On <host>" label under the covers of a host's books) */ const twinsHere=duplicateIdsHere();if(twinsHere.has(book.id)){const x=document.createElement('span');x.className='tag duplicate-tag';x.textContent='Duplicate';const twinGroup=state.duplicateGroups.find(group=>group.books.some(item=>item.id===book.id)),twins=(twinGroup?.books||[]).filter(item=>item.id!==book.id&&twinsHere.has(item.id));x.title=(twinGroup?.reason==='size'?'Similar name and about the same file size (within 5 MB) as ':'Same title and about the same number of pages as ')+(twins.map(item=>item.filename).join(', ')||'another book')+'.';tags.appendChild(x);} (book.genres || []).slice(0,2).forEach(g => { const x = document.createElement('span'); x.className = 'tag'; x.textContent = g; tags.appendChild(x); });
  card.append(title, pageCount, tags);   // (1.9.35: the author is not written under the cover; book.authors stays in the details, the editor, the search and the sort)
  { const percent = percentRead(book); if (percent > 0) { const badge = document.createElement('span'); badge.className = 'percent-badge'; badge.textContent = percent + '%'; badge.title = percent + '% read'; badge.setAttribute('role', 'img'); badge.setAttribute('aria-label', percent + ' per cent read'); cover.appendChild(badge); } }   /* (2.0.7: how much of the book is read, at the top right of its cover; the options button is at the bottom left) */
  if (reading(book) === 'Reading') { const p = document.createElement('div'); p.className = 'book-progress'; const i = document.createElement('i'); i.style.width = Math.round((book.progress.value || 0) * 100) + '%'; p.appendChild(i); cover.appendChild(p); }
  card.addEventListener('click', e => { if (e.target === cover || cover.contains(e.target) || e.target.closest('.book-actions')) return; showDetails(book); }); return card;
}
const sortBooks=items=>items.slice().sort((a,b)=>compareNames(sortFileName(a),sortFileName(b)));
function booksInside(folder){const hostOnly=hostPage();return sortBooks(scopeBooks().filter(book=>folder?bookInFolder(book,folder,hostOnly):foldersOf(book,hostOnly).some(Boolean)));}
function childFolderPaths(parent){const prefix=parent?parent+'/':'',hostOnly=hostPage();const paths=new Set();for(const book of scopeBooks())for(const folder of foldersOf(book,hostOnly)){if(!folder||!folder.startsWith(prefix))continue;const remainder=folder.slice(prefix.length);if(remainder){const child=remainder.split('/')[0];paths.add(parent?parent+'/'+child:child);}}return [...paths].sort((a,b)=>a.localeCompare(b,undefined,{numeric:true,sensitivity:'base'}));}
function makeFolderCard(folder){
  const contents=booksInside(folder),first=contents[0],children=childFolderPaths(folder),card=document.createElement('article');card.className='folder-card';card.dataset.folder=folder;card.title='Open '+folder;
  const main=document.createElement('button');main.type='button';main.className='folder-card-main';main.title='Open '+folder;
  const cover=document.createElement('span');cover.className='folder-card-cover book-cover '+(first?paletteFor(first):'palette-1');cover.setAttribute('aria-hidden','true');if(first)setCover(cover,first);
  const customCover=state.folderCoverUrls[folder];if(customCover){const image=document.createElement('img');image.className='cover-art folder-custom-cover';image.alt='';image.loading='lazy';image.decoding='async';image.onerror=()=>image.remove();image.src=customCover;cover.replaceChildren(image);cover.classList.add('has-cover');}
  const copy=document.createElement('span');copy.className='folder-card-copy';const name=document.createElement('span');name.className='folder-card-name';name.textContent=folder.split('/').at(-1)||folder;const summary=document.createElement('span');summary.className='folder-card-summary';summary.textContent=contents.length+' '+(contents.length===1?'book':'books')+(children.length?' · '+children.length+' '+(children.length===1?'folder':'folders'):'');copy.append(name,summary);main.append(cover,copy);main.onclick=()=>setView(folderView(folder,pageTab()),{shelf:'folders'});
  if(!contents.some(book=>!book.remote&&!hostPlaced(book,folder))){card.append(main);return card;}   // (a folder of a host's library only: it is opened, it has no menu of this computer's)
  const actions=document.createElement('div');actions.className='book-actions folder-actions';const more=document.createElement('button');more.type='button';more.className='book-more-btn';more.title='Folder Options';more.setAttribute('aria-label','Options for '+(folder.split('/').at(-1)||folder));more.setAttribute('aria-haspopup','menu');more.setAttribute('aria-expanded','false');more.textContent='⋮';
  const menu=document.createElement('div');menu.className='book-menu';menu.setAttribute('role','menu');menu.hidden=true;
  const addOption=(label,handler,hidden=false)=>{const option=document.createElement('button');option.type='button';option.className='book-menu-item';option.setAttribute('role','menuitem');option.textContent=label;option.hidden=hidden;option.onclick=async event=>{event.stopPropagation();closeBookMenus();await handler(option);};menu.appendChild(option);return option;};
  addOption('Show Location in File Explorer',async()=>{try{const result=await request('/api/folder/open',{method:'POST',body:JSON.stringify({folder})});if(!result.ok)toast(result.error||'Could not open this folder.');}catch(error){toast(error.message||'Could not open this folder.');}},!isLocalApp);
  addOption('Rename Folder in Leaf…',async()=>{const current=folder.split('/').at(-1)||folder,next=window.prompt('Rename This Folder in Leaf',current);if(next===null||!next.trim()||next.trim()===current)return;try{const result=await request('/api/folder/rename',{method:'PUT',body:JSON.stringify({folder,name:next.trim()})});state.books=result.books||state.books;state.folderCoverUrls=result.folderCoverUrls||state.folderCoverUrls;{const page=parseFolderView(state.view);if(page){const viewed=page.path;if(viewed===result.oldFolder||viewed.startsWith(result.oldFolder+'/'))state.view=folderView(result.folder+viewed.slice(result.oldFolder.length),page.scope);}}render();toast('Folder renamed in Leaf. Its computer folder name is unchanged.');}catch(error){toast(error.message||'Could not rename the folder.');}});
  addOption('Change Cover Picture…',async()=>{const input=document.createElement('input');input.type='file';input.accept='image/*';input.hidden=true;document.body.append(input);input.onchange=async()=>{const file=input.files?.[0];input.remove();if(!file)return;try{const bitmap=await createImageBitmap(file),scale=Math.min(1,1000/bitmap.width,1400/bitmap.height),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close?.();const result=await request('/api/folder/cover',{method:'PUT',body:JSON.stringify({folder,data:canvas.toDataURL('image/jpeg',.84)})});state.folderCoverUrls={...state.folderCoverUrls,...(result.folderCoverUrls||{})};render();toast('Folder cover updated.');}catch(error){toast(error.message||'Could not update the folder cover.');}};input.click();});
  more.onclick=event=>{event.stopPropagation();const open=menu.hidden;closeBookMenus();menu.hidden=!open;more.setAttribute('aria-expanded',String(open));card.classList.toggle('book-menu-open',open);menu.classList.toggle('book-menu-align-left',card.getBoundingClientRect().right>innerWidth-210);};actions.append(more,menu);card.append(main,actions);return card;
}
function renderFolderBrowser(parent,books,folders){
  const shelf=$('shelf'),fragment=document.createDocumentFragment();shelf.classList.remove('grouped');shelf.classList.add('folder-browser');
  const crumbs=document.createElement('nav');crumbs.className='folder-breadcrumbs';const tab=pageTab(),root=document.createElement('button');root.type='button';root.textContent=scopeLabel(tab);root.onclick=()=>setView(tab||'All books',{shelf:'folders'});crumbs.appendChild(root);
  let path='';for(const part of parent.split('/').filter(Boolean)){const crumbPath=path?path+'/'+part:part;path=crumbPath;const separator=document.createElement('span');separator.textContent='›';const crumb=document.createElement('button');crumb.type='button';crumb.textContent=part;crumb.onclick=()=>setView(folderView(crumbPath,tab),{shelf:'folders'});crumbs.append(separator,crumb);}fragment.appendChild(crumbs);
  if(folders.length){const folderGrid=document.createElement('div');folderGrid.className='folder-browser-grid';folderGrid.append(...folders.map(makeFolderCard));fragment.appendChild(folderGrid);}
  if(books.length){const section=document.createElement('section');section.className='folder-books-section';const heading=document.createElement('h3');heading.textContent='Books in This Folder';const grid=document.createElement('div');grid.className='shelf folder-books-grid';cardWindow.begin(books.length);cardWindow.append(grid,books,bookCards);section.append(heading,grid);fragment.appendChild(section);}
  shelf.replaceChildren(fragment);
}
// Collections in the All Books view: a series of numbered books shown as one card (see collections.js).
async function setCollectionSplit(key,split,name){
  try{const result=await request('/api/collections/split',{method:'PUT',body:JSON.stringify({key,split})});state.splitCollections=new Set(result.splitCollections||[]);if(Array.isArray(result.favoriteCollections))state.favoriteCollections=adoptFavoriteCollections(result.favoriteCollections);render();toast(split?'"'+name+'" is now shown as separate books.':'"'+name+'" is grouped into a collection again.');}
  catch(error){toast(error.message||'Could not change this collection.');}
}
// The collection Leaf made that a book is in (its series, when at least one other book of the library is of it and the collection was not taken apart): { key, name, inScope } - inScope: the tab that is open has two of its books or more, so its page can be the tab's own. null: none.
function autoCollectionOf(book){const series=seriesOf(book);if(!series||state.splitCollections.has(series.key))return null;const same=item=>seriesOf(item)?.key===series.key;if(state.books.filter(same).length<2)return null;return {key:series.key,name:collectionName(series.key),inScope:scopeBooks().filter(same).length>=2};}
function collectionName(key){for(const book of state.books){const series=seriesOf(book);if(series?.key===key)return series.name;}return 'Collection';}
function makeCollectionCard(collection){
  const card=document.createElement('article');card.className='book-card collection-card';card.dataset.collection=collection.key;
  const open=()=>{if(parseSeriesView(state.view))return;setView(seriesView(collection.key,isBrowseView()&&scopeName()?state.view:''));};   // (a click on the cover reaches the cover's handler and then the card's: the second one finds the page open already, and must not open it again from there)
  const cover=document.createElement('div');cover.className='book-cover collection-cover '+paletteFor(collection.books[0]);cover.title='Open the '+collection.name+' Collection';cover.setAttribute('aria-label',collection.name+' collection, '+collection.books.length+' books');
  // The cover is the covers of the first four books, fanned out like magazines on a table (2.0.7; it was four rectangles): the first book in front, the next three behind it; a smaller collection repeats its first book in the empty places.
  cover.classList.add('is-fan');const collage=document.createElement('div');collage.className='collection-collage fan-'+fanShape(collection.key);
  for(const book of collageBooks(collection)){const tile=document.createElement('div');tile.className='collage-tile '+paletteFor(book);if(book.coverGenerated||book.cover){const image=document.createElement('img');image.alt='';image.loading='lazy';image.decoding='async';image.onerror=()=>image.remove();image.src=coverUrl(book);tile.appendChild(image);}collage.appendChild(tile);}
  cover.append(collage,makeCollectionHeart('s:'+collection.key,collection.name));addCollectionProgress(cover,collection.books);cover.addEventListener('click',event=>{if(event.target.closest('.book-more-btn,.book-menu'))return;open();});
  const actions=document.createElement('div');actions.className='book-actions';
  const more=document.createElement('button');more.type='button';more.className='book-more-btn';more.title='Collection Options';more.setAttribute('aria-label','Options for the '+collection.name+' Collection');more.setAttribute('aria-haspopup','menu');more.setAttribute('aria-expanded','false');more.textContent='⋮';
  const menu=document.createElement('div');menu.className='book-menu';menu.setAttribute('role','menu');menu.hidden=true;
  const addOption=(label,handler)=>{const option=document.createElement('button');option.type='button';option.className='book-menu-item';option.setAttribute('role','menuitem');option.textContent=label;option.onclick=event=>{event.stopPropagation();closeBookMenus();handler();};menu.appendChild(option);return option;};
  addOption('Open Collection',open);
  const orientation=addOption('Change Reading Orientation for All Books…',()=>changeOrientationOf(collection.name,()=>booksNowOf(collection.books),more));orientation.classList.add('book-menu-wrap');orientation.hidden=!isLocalApp;
  bulkActions.menuItems(menu,()=>booksNowOf(collection.books),more);   /* (Download all books, Colorize all books: bulk-actions.js) */
  addOption('Split Apart Collection',()=>setCollectionSplit(collection.key,true,collection.name));
  more.onclick=event=>{event.stopPropagation();const opening=menu.hidden;closeBookMenus();menu.hidden=!opening;more.setAttribute('aria-expanded',String(opening));card.classList.toggle('book-menu-open',opening);alignCoverMenu(menu,card);};
  actions.append(more,menu);card.append(cover,actions);
  const title=document.createElement('div');title.className='book-title';title.textContent=collection.name;title.title=collection.name;
  const summary=document.createElement('div');summary.className='book-author';summary.textContent=collection.books.length+' books';
  card.append(title,summary);card.addEventListener('click',event=>{if(event.target.closest('.book-actions'))return;open();});return card;
}
// The two round buttons beside Back on the page of a collection (2.0.12): Download All Books and Download All Colorized Books, for the books of the collection that are on the host. Not there on the computer that shares its library (its books are
// its own), nor for a collection with no book of the host left to download.
let collectionPageBooks=[];
function showCollectionDownloads(books){const all=$('collection-download-all'),coloured=$('collection-download-colored');if(!all||!coloured)return;collectionPageBooks=Array.isArray(books)?books:[];const can=isLocalApp&&Boolean(window.leaf?.downloadHostBook);all.hidden=!(can&&hostBooksOf(collectionPageBooks).length>0);coloured.hidden=!(can&&colourableHostBooksOf(collectionPageBooks,isColourable).length>0);}
function renderCollectionBrowser(key,books,scope=''){
  showCollectionDownloads(books);
  const shelf=$('shelf'),fragment=document.createDocumentFragment(),name=collectionName(key);shelf.classList.remove('grouped');shelf.classList.add('folder-browser');
  const crumbs=document.createElement('nav');crumbs.className='folder-breadcrumbs';const root=document.createElement('button');root.type='button';root.textContent=scopeLabel(scope);root.onclick=()=>setView(scope||'All books');const separator=document.createElement('span');separator.textContent='›';const crumb=document.createElement('button');crumb.type='button';crumb.textContent=name;crumb.disabled=true;crumbs.append(root,separator,crumb);fragment.appendChild(crumbs);
  if(books.length){const grid=document.createElement('div');grid.className='shelf folder-books-grid';cardWindow.begin(books.length);cardWindow.append(grid,books,bookCards);fragment.appendChild(grid);}
  shelf.replaceChildren(fragment);
}
// The letters on the right of "All books" stay in view while the page scrolls, so all of them have to fit: under the sticky title bar and filter bar, above the progress
// bar at the bottom when it shows, and (at the top of the page, where they start lowest) below where they begin. Each letter is made only as tall as that allows.
let railFit='',railStick=null;
/* How much of the foot of the window the bars cover (the details bar, the cover bar and, since 1.9.16, the bar of the downloads: they stand one above the other): from the top of the highest that is shown to the bottom of the window. */
function coveredByBars(){let top=window.innerHeight;for(const id of ['metadata-progress-panel','cover-progress-panel','download-progress-panel']){const panel=$(id);if(!panel||panel.hidden)continue;const rect=panel.getBoundingClientRect();if(rect.height>0)top=Math.min(top,rect.top);}return Math.max(0,window.innerHeight-top);}
function fitAlphabetRail(){
  const browser=$('all-books-browser'),rail=$('alphabet-scroll');if(!browser||!rail||browser.hidden||rail.hidden)return;
  const count=rail.children.length;if(!count)return;
  const heightOf=element=>{if(!element||element.hidden)return 0;const style=getComputedStyle(element);return style.display==='none'?0:element.getBoundingClientRect().height;};
  const filters=$('filter-bar'),titleStrip=(()=>{try{return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tb'))||0;}catch{return 0;}})(),stickyTop=Math.ceil(titleStrip+heightOf(document.querySelector('.topbar'))+(filters&&getComputedStyle(filters).position==='sticky'?heightOf(filters):0))+10;   /* (the pinned top bar hangs under the strip of the title bar: the letters start under it) */
  const layout=railLayout({viewportHeight:window.innerHeight,stickyTop,pageTop:browser.getBoundingClientRect().top+window.scrollY,covered:coveredByBars(),count});
  railStick=layout;const key=[count,layout.follow,layout.letterHeight,layout.gap,layout.maxHeight].join(':');
  if(key!==railFit){railFit=key;rail.style.setProperty('--alpha-letter-h',layout.letterHeight+'px');rail.style.setProperty('--alpha-gap',layout.gap+'px');rail.style.maxHeight=layout.maxHeight+'px';}
  placeAlphabetRail();updateAlphabetPosition();
}
// The letters are fixed to the window, not "sticky": a sticky box is pushed up when the list ends above the bottom of the page, which left the first letters under the header.
// At the top of the page they start where the list starts, then move up with it until they are just under the header, and stay there.
// The letter whose section is at the top of the window is lit, so the letters show where in the list you are (and the rail scrolls to keep it in view when it is taller than the window).
function updateAlphabetPosition(){
  const rail=$('alphabet-scroll'),browser=$('all-books-browser');if(!rail||!browser||browser.hidden||rail.hidden)return;
  const sections=[...$('all-books-letter-content').querySelectorAll('.alphabet-section')];if(!sections.length)return;
  const line=(railStick?railStick.top:130)+20,atEnd=window.innerHeight+window.scrollY>=document.documentElement.scrollHeight-2;
  let current=sections[0];for(const section of sections){if(section.getBoundingClientRect().top<=line)current=section;else break;}
  if(atEnd)current=sections.at(-1);
  const letter=current.id.slice('book-letter-'.length);
  for(const button of rail.children){
    const on=button.textContent===letter;button.classList.toggle('is-current',on);if(on)button.setAttribute('aria-current','location');else button.removeAttribute('aria-current');
    if(on){if(button.offsetTop<rail.scrollTop)rail.scrollTop=button.offsetTop;else if(button.offsetTop+button.offsetHeight>rail.scrollTop+rail.clientHeight)rail.scrollTop=button.offsetTop+button.offsetHeight-rail.clientHeight;}
  }
}
function placeAlphabetRail(){
  const browser=$('all-books-browser'),rail=$('alphabet-scroll');if(!browser||!rail||browser.hidden||rail.hidden||!railStick)return;
  const box=browser.getBoundingClientRect();
  rail.style.left=Math.round(box.right-30)+'px';rail.style.top=Math.round(railStick.follow?Math.max(railStick.top,box.top):railStick.top)+'px';
}
// "Reading now": a section for each day a book was read on, the newest day first and, inside it, the book read last first.
function daySections(books,unknownLabel,oldestFirst=false){
  return readingDays(books,Date.now(),unknownLabel,oldestFirst).map(day=>{
    const section=document.createElement('section');section.className='alphabet-section reading-day';section.dataset.day=day.key;
    const heading=document.createElement('h3');heading.textContent=day.label;
    const grid=document.createElement('div');grid.className='shelf alphabet-book-grid';section.append(heading,grid);cardWindow.append(grid,day.books,bookCards);return section;
  });
}
function renderReadingByDay(books){
  const shelf=$('shelf');shelf.classList.remove('folder-browser');shelf.classList.add('grouped');
  cardWindow.begin(books.length);shelf.replaceChildren(...daySections(books,'Earlier'));
}
// All Books in an order other than By Title: "Recently Read" in day sections like Reading now (books never read in a last section), the others as one list.
function renderSortedBooks(books,sort){
  const content=$('all-books-letter-content'),ordered=orderBooks(books,sort,state.sortReverse===true);cardWindow.begin(ordered.length);
  if(sort==='recent'){content.replaceChildren(...daySections(ordered,'Not Read Yet',state.sortReverse===true));return;}
  const grid=document.createElement('div');grid.className='shelf alphabet-book-grid sorted-books';grid.dataset.sort=sort;content.replaceChildren(grid);cardWindow.append(grid,ordered,bookCards);
}
// The favorite collections of the person's in the other orders (Recently Read, Number of Pages...): a section of posters above the books (in By Title they stand among the cards, by name).
function drawFavoritePosters(posters){
  if(!posters.length)return;
  const content=$('all-books-letter-content'),section=document.createElement('section');section.className='alphabet-section favorite-collections-section';
  const heading=document.createElement('h3');heading.textContent=posters.length===1?'Favorite Collection':'Favorite Collections';
  const grid=document.createElement('div');grid.className='shelf alphabet-book-grid';grid.append(...posters.map(makeUserCollectionCard));section.append(heading,grid);content.prepend(section);
}
// With the Duplicates filter on, the order chosen is set aside: the copies of one book stand side by side, a section per book (its title and how many copies), the sections in title order.
function renderDuplicateGroups(books){
  const content=$('all-books-letter-content'),shown=new Set(books.map(book=>book.id)),sections=[],kept=[];
  for(const group of state.duplicateGroups||[]){const copies=group.books.filter(book=>shown.has(book.id));if(copies.length<2)continue;kept.push([group,copies]);}
  cardWindow.begin(kept.reduce((total,[,copies])=>total+copies.length,0));
  for(const [group,copies] of kept){
    const section=document.createElement('section');section.className='alphabet-section duplicate-group';section.dataset.key=String(group.key||group.title);
    const heading=document.createElement('h3');heading.textContent=group.title+' · '+copies.length+' copies';
    const grid=document.createElement('div');grid.className='shelf alphabet-book-grid';section.append(heading,grid);cardWindow.append(grid,copies,bookCards);sections.push(section);}
  content.replaceChildren(...sections);
}
function renderAlphabeticalBooks(books,{collections=true,favorites=false,posters=[],reverse=false}={}){
  const content=$('all-books-letter-content'),rail=$('alphabet-scroll'),groups=new Map();
  // Numbered series appear as one collection card each; every other book appears on its own. A filter shows books one by one.
  const grouped=collections?groupIntoCollections(books,state.splitCollections):favorites?groupFavoriteSeries(books,state.favoriteCollections,state.splitCollections,seriesOf,groupIntoCollections):{collections:[],singles:books},items=[...grouped.collections.map(collection=>({name:collection.name,collection})),...posters.map(collection=>({name:collection.name,poster:collection})),...grouped.singles.map(book=>({name:sortName(book),book}))];
  cardWindow.begin(items.length);
  for(const item of items.sort((a,b)=>(reverse?-1:1)*compareNames(a.name,b.name))){
    const initial=String(item.name).normalize('NFD').replace(/\p{Diacritic}/gu,'').charAt(0).toUpperCase(),letter=/^[A-Z]$/.test(initial)?initial:'#';
    if(!groups.has(letter))groups.set(letter,[]);groups.get(letter).push(item);
  }
  const keys=[...groups.keys()].sort((a,b)=>a==='#'?1:b==='#'?-1:(reverse?-1:1)*a.localeCompare(b));   /* (the number sign comes last whichever way the letters run) */
  content.replaceChildren(...keys.map(letter=>{
    const section=document.createElement('section');section.className='alphabet-section';section.id='book-letter-'+letter;
    const heading=document.createElement('h3');heading.textContent=letter;
    const grid=document.createElement('div');grid.className='shelf alphabet-book-grid';section.append(heading,grid);cardWindow.append(grid,groups.get(letter),shelfCards);return section;
  }));
  rail.replaceChildren(...keys.map(letter=>{const button=document.createElement('button');button.type='button';button.className='alphabet-letter';button.textContent=letter;button.setAttribute('aria-label','Jump to '+(letter==='#'?'Other':letter)+' Titles');button.onclick=()=>document.getElementById('book-letter-'+letter)?.scrollIntoView({behavior:cardWindow.isWindowed()||!motionOn()?'instant':'smooth',block:'start'});return button;}));requestAnimationFrame(fitAlphabetRail);
}
// A library folder's tab in the sidebar (and a folder inside it) is All Books limited to the books in that folder and in the folders inside it; the Favorites tab is All Books limited to the favorite books, and the tab of the host's library (the library this computer is connected to)
// is All Books limited to the books of the host: each has the same filter bar, orders, Books/Folders layout, letters and kept place, remembered for the tab. scopeName() says which limit is on ('' for All Books itself).
const browseFolder=()=>{const page=parseFolderView(state.view);return page?page.path:null;};
const folderScope=()=>parseFolderView(state.view)?.scope||'';
const isBrowseView=()=>state.view==='All books'||state.view.startsWith('folder:')||state.view==='Favorites'||state.view==='host';
const bookInFolder=(book,folder,hostOnly=false)=>inFolder(book,folder,hostOnly);
const hostPage=()=>scopeRoot(state.view)==='host';
// scopeTest(view) says which books the tab or the page named `view` shows ('' is every book): the books with a heart, the host's books, the books of a folder (and the folders inside it) - a folder opened from the Favorites tab or the host's tab is both (view-scope.js).
const scopeTest=view=>{if(!view)return()=>true;if(view==='Favorites')return book=>state.favorites.has(book.id)||(state.favoriteCollections?.size>0&&!!seriesOf(book)?.key&&state.favoriteCollections.has('s:'+seriesOf(book).key));if(view==='host')return book=>!!(book.remote||book.hostCopy);const page=parseFolderView(view);if(!page)return()=>true;const inner=scopeTest(page.scope);return book=>bookInFolder(book,page.path,page.scope==='host')&&inner(book);};
const bookInScopeView=(book,view)=>scopeTest(view)(book);
// scopeView() is the tab (or the page) whose books the page that is shown belongs to: the page itself for a tab and for a folder, the tab a collection was opened from for a collection ('' for a collection of All Books). scopeName() names it ('' for All Books and the pages of no tab), scopeBooks() is its books.
const scopeView=()=>{const series=parseSeriesView(state.view);return series?series.scope:state.view;};
const scopeName=()=>{const view=scopeView(),page=parseFolderView(view);return page&&page.path?(page.scope?'folder@'+page.scope+':':'folder:')+page.path:view==='Favorites'?'favorites':view==='host'?'host':'';};
const scopeBooks=()=>scopeName()?state.books.filter(scopeTest(scopeView())):state.books;
// A page opened from one of those tabs holds the books of the tab only (view-scope.js): a collection of series opened from a collection card, a folder opened from a folder card of the Folders layout. scopeLabel is the name of a tab or a page; pageTab() is the tab the page that is shown
// hands on to the pages opened from it: the Favorites tab or the host's tab itself, or the tab a folder page was opened from ('' in All Books and in a library folder's tab, whose folders are inside it already).
const scopeLabel=view=>{const page=view?parseFolderView(view):null;return view==='Favorites'?'Favorites':view==='host'?(state.hostConnection?.name||'Host Library'):page?(page.path.split('/').filter(Boolean).at(-1)||state.libraryName||'Library'):'All Books';};
const pageTab=()=>state.view==='Favorites'||state.view==='host'?state.view:folderScope();
function isAllBooksBrowseVisible(){return isBrowseView()&&!state.query.trim()&&!$('all-books-browser').hidden;}
function allBooksScrollStorageKey(){
  const roots=(state.libraryPaths||[]).map(root=>String(root||'').trim().replace(/[\\/]+$/,'').toLowerCase()).filter(Boolean).sort();
  const identity=roots.length?roots.join('\u001f'):String(state.libraryPath||state.libraryLabel||'default').toLowerCase();
  const folder=browseFolder();return allBooksScrollStoragePrefix+identity+(folder?(folderScope()?'::folder@'+folderScope()+'::':'::folder::')+folder:state.view==='Favorites'?'::favorites':state.view==='host'?'::host':'');
}
function captureAllBooksScrollPosition(){
  if(!isAllBooksBrowseVisible())return null;
  const position={scrollY:window.scrollY,bookId:null,offset:0,filters:state.filters.map(filter=>({kind:filter.kind,value:filter.value})),sort:validSort(state.sort),reverse:state.sortReverse===true,shelf:validShelf(state.shelf)};
  {const cards=$('all-books-letter-content').querySelectorAll('.book-card[data-id]'),at=firstShownIndex(cards);   // (the first card in the window, found by halving: a list of thousands is not walked card by card)
    if(at<cards.length){const rect=cards[at].getBoundingClientRect();if(rect.top<window.innerHeight){position.bookId=cards[at].dataset.id;position.offset=rect.top;}}}
  try{localStorage.setItem(allBooksScrollStorageKey(),JSON.stringify(position));}catch{}
  return position;
}
// The layout chosen (Books or Folders) is written into the remembered position by itself: with the folders shown there is no list to capture a position of.
function saveAllBooksShelf(){try{const position=readAllBooksScrollPosition()||{scrollY:0,bookId:null,offset:0,filters:[],sort:'title'};position.shelf=validShelf(state.shelf);localStorage.setItem(allBooksScrollStorageKey(),JSON.stringify(position));}catch{}}
function readAllBooksScrollPosition(){
  try{const value=JSON.parse(localStorage.getItem(allBooksScrollStorageKey())||'null');if(value&&Number.isFinite(Number(value.scrollY)))return value;}catch{}
  return null;
}
// The filter chosen in All Books is remembered with the scroll position, so coming back to the tab (or reopening
// the app) shows the same view.
function restoreAllBooksFilter(){const position=readAllBooksScrollPosition();state.sort=validSort(position?.sort);state.sortReverse=position?.reverse===true;state.shelf=validShelf(position?.shelf);if(state.sort==='pages'||state.sort==='progress')for(const book of scopeBooks())requestPageCount(book,true);state.filters=normalizeFilters(position&&position.filters!==undefined?position.filters:position?.filter,filterValueExists);requestCountsForFilters();}
function restoreAllBooksScrollPosition(position=readAllBooksScrollPosition()){
  if(!position)return;
  requestAnimationFrame(()=>requestAnimationFrame(()=>{
    if(!isAllBooksBrowseVisible())return;
    const anchor=position.bookId&&$('all-books-letter-content').querySelector('.book-card[data-id="'+CSS.escape(String(position.bookId))+'"]');
    if(anchor){const top=window.scrollY+anchor.getBoundingClientRect().top-(Number(position.offset)||0);window.scrollTo(0,Math.max(0,top));}
    else window.scrollTo(0,Math.max(0,Number(position.scrollY)||0));
  }));
}
let allBooksScrollSaveTimer;
window.addEventListener('scroll',()=>{
  if(!isAllBooksBrowseVisible())return;
  clearTimeout(allBooksScrollSaveTimer);
  allBooksScrollSaveTimer=setTimeout(captureAllBooksScrollPosition,120);
},{passive:true});
window.addEventListener('pagehide',()=>{clearTimeout(allBooksScrollSaveTimer);captureAllBooksScrollPosition();});
window.addEventListener('resize',()=>{const topbar=document.querySelector('.topbar');if(topbar&&isBrowseView())document.documentElement.style.setProperty('--topbar-height',topbar.getBoundingClientRect().height+'px');});
// --- Duplicates and the All Books filter -------------------------------------------------------------
const FORMAT_FILTERS=[['PDF',['PDF']],['CBZ',['CBZ']],['CBR',['CBR']],['EPUB',['EPUB']],['KEPUB',['KEPUB']],['MOBI',['MOBI']],['AZW3',['AZW3']],['AZW',['AZW']],['FB2',['FB2']],['Zip/Rar/Rar5',['ZIP','RAR','RAR5']],['7zip',['7Z']],['Raw Images',['JPG','JPEG','PNG','GIF','WEBP','BMP','AVIF']],['M4B',['M4B']],['MP3',['MP3']],['M4A',['M4A']],['OPUS',['OPUS']],['OGG',['OGG']],['FLAC',['FLAC']]];
const LENGTH_FILTERS=[['1-20 Pages',1,20],['20-50 Pages',21,50],['50-100 Pages',51,100],['100-200 Pages',101,200],['200-500 Pages',201,500],['500-1000 Pages',501,1000],['1000 Pages+',1001,Infinity]];
const filterValueExists=(kind,value)=>kind==='format'?FORMAT_FILTERS.some(([label])=>label===value):kind==='length'?LENGTH_FILTERS.some(([label])=>label===value):false;
function filterLabel(filter){
  if(filter.kind==='duplicates')return 'Duplicates';if(filter.kind==='unread')return 'Unread Books';if(filter.kind==='reading')return 'Currently Reading';if(filter.kind==='finished')return 'Finished';if(filter.kind==='favorites')return 'Favorites';if(filter.kind==='downloaded')return 'Downloaded';
  if(filter.kind==='format')return FORMAT_FILTERS.find(([label])=>label===filter.value)?.[0]||'Format';
  if(filter.kind==='length')return LENGTH_FILTERS.find(([label])=>label===filter.value)?.[0]||'Length';
  return 'All';
}
// The filters that are on together (state.filters): a book is shown when it passes every group of them (see filters.js).
const matchesActiveFilters=book=>matchesFilters(state.filters,filter=>matchesFilter(book,filter));
const onlyFilter=kind=>state.filters.length===1&&state.filters[0].kind===kind;
// A book is downloaded when a copy of it is saved on this computer: in the app, the copy of a streamed book that was downloaded into the library (it is a file here, and says where it came from); in a browser, a copy kept for offline reading.
const isDownloaded=book=>isLocalApp?Boolean(book.downloadedFrom||book.downloaded):isBookCached(book.id);
// The mark on the cover of a downloaded book: a hollow arrow going down into a tray, inside a circle like the heart and the check mark (the strokes are wide apart enough to stay hollow at 100% scaling).
const DOWNLOADED_ICON='<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M10.2 2.6h3.6v7.4h3.4L12 16.2 6.8 10h3.4z"/><path d="M4.5 15.8V20h15v-4.2"/></svg>';
function matchesFilter(book,filter){
  const sets=filterSets();
  switch(filter.kind){
    case 'duplicates':return duplicateIdsHere().has(book.id);
    case 'unread':return sets.unread.has(book.id);
    case 'reading':return sets.reading.has(book.id);
    case 'finished':return sets.finished.has(book.id);
    case 'favorites':return state.favorites.has(book.id)||(state.favoriteCollections?.size>0&&!!seriesOf(book)?.key&&state.favoriteCollections.has('s:'+seriesOf(book).key));
    case 'downloaded':return isDownloaded(book);
    case 'format':return Boolean(sets.format.get(filter.value)?.has(book.id));
    case 'length':return Boolean(sets.length.get(filter.value)?.has(book.id));
    default:return true;
  }
}
// In a folder's tab (and in the Favorites tab and the host's) the duplicates are the copies that are both in that tab: a book whose twin is elsewhere is not one there. (Worked out once for the books, the groups, the favorites and the tab.)
function duplicateIdsHere(){
  const scope=scopeName();if(!scope)return state.duplicateIds;
  const memo=duplicateIdsHere.memo;if(memo&&memo.groups===state.duplicateGroups&&memo.books===state.books&&memo.scope===scope&&memo.favorites===state.favorites&&memo.size===state.favorites.size&&memo.favoriteCollections===state.favoriteCollections)return memo.ids;
  const ids=new Set(),inside=new Set(scopeBooks().map(book=>book.id));
  for(const group of state.duplicateGroups||[]){const copies=group.books.filter(book=>inside.has(book.id));if(copies.length>=2)for(const book of copies)ids.add(book.id);}
  duplicateIdsHere.memo={groups:state.duplicateGroups,books:state.books,scope,favorites:state.favorites,size:state.favorites.size,favoriteCollections:state.favoriteCollections,ids};return ids;
}
// --- Filter cache ------------------------------------------------------------------------------------
// Which books each filter shows is worked out once and kept: as a set of ids per filter in memory, updated when a
// book is added, removed, counted or read, and saved with the library so the next launch starts from it instead of
// going through every book again. A signature of the books (id, format, page count, reading state) marks the
// library the cache was built from. Only the books of this computer are saved and signed: the books of a shared library this computer is connected to
// (book.remote) are the host's, change without this computer knowing, and are worked out again, from the list the host sent, whenever the library is loaded.
let filterCache=null,filterCacheSaveTimer=null;
const ownBooks=()=>state.books.filter(book=>!book.remote);
const formatLabelFor=book=>FORMAT_FILTERS.find(([,formats])=>formats.includes(String(book.format||'').toUpperCase()))?.[0]||null;
const lengthLabelFor=book=>{const pages=pagesOf(book);if(pages===null)return null;return LENGTH_FILTERS.find(([,min,max])=>pages>=min&&pages<=max)?.[0]||null;};
const bookFilterSignature=book=>book.id+':'+String(book.format||'').toUpperCase()+':'+(pagesOf(book)||0)+':'+reading(book);
function librarySignature(){const own=ownBooks();let hash=5381;for(const part of own.map(bookFilterSignature).sort()){for(let i=0;i<part.length;i++)hash=((hash*33)^part.charCodeAt(i))>>>0;hash=((hash*33)^124)>>>0;}return own.length+'-'+hash.toString(16);}
function emptyFilterSets(){return {unread:new Set(),reading:new Set(),finished:new Set(),format:new Map(FORMAT_FILTERS.map(([label])=>[label,new Set()])),length:new Map(LENGTH_FILTERS.map(([label])=>[label,new Set()]))};}
function addBookToFilterSets(sets,book){const status=reading(book);if(status==='Unread')sets.unread.add(book.id);if(status==='Reading')sets.reading.add(book.id);if(status==='Finished')sets.finished.add(book.id);const format=formatLabelFor(book);if(format)sets.format.get(format).add(book.id);const length=lengthLabelFor(book);if(length)sets.length.get(length).add(book.id);}
function removeBookFromFilterSets(sets,id){sets.unread.delete(id);sets.reading.delete(id);sets.finished.delete(id);for(const set of sets.format.values())set.delete(id);for(const set of sets.length.values())set.delete(id);}
function buildFilterCache(){const sets=emptyFilterSets();for(const book of state.books)addBookToFilterSets(sets,book);filterCache={signature:librarySignature(),sets};scheduleFilterCacheSave();return filterCache;}
// A saved cache is adopted when it was built from exactly these books; otherwise it is rebuilt.
function adoptSavedFilterCache(saved){
  if(!saved||typeof saved!=='object'||saved.signature!==librarySignature())return false;
  const sets=emptyFilterSets(),known=new Set(ownBooks().map(book=>book.id)),take=list=>(Array.isArray(list)?list:[]).filter(id=>known.has(id));
  for(const id of take(saved.unread))sets.unread.add(id);for(const id of take(saved.reading))sets.reading.add(id);for(const id of take(saved.finished))sets.finished.add(id);
  for(const [label,set] of sets.format)for(const id of take(saved.format?.[label]))set.add(id);
  for(const [label,set] of sets.length)for(const id of take(saved.length?.[label]))set.add(id);
  for(const book of state.books)if(book.remote)addBookToFilterSets(sets,book);   // (the books of a shared library are not in what was saved: they are as the host's list says they are now)
  filterCache={signature:saved.signature,sets};return true;
}
function filterSets(){return (filterCache||buildFilterCache()).sets;}
// One book changed (page count arrived, reading state moved): its entries are refreshed without touching the rest.
function updateFilterCacheForBook(book){if(!filterCache)return;removeBookFromFilterSets(filterCache.sets,book.id);const current=state.books.find(item=>item.id===book.id);if(current)addBookToFilterSets(filterCache.sets,current);if(current?.remote)return;filterCache.signature=null;scheduleFilterCacheSave();}   // (the signature of all the books is worked out when the cache is saved, once, and not at every page count that comes in)
function dropBookFromFilterCache(id){if(!filterCache)return;removeBookFromFilterSets(filterCache.sets,id);filterCache.signature=null;scheduleFilterCacheSave();}
function scheduleFilterCacheSave(){if(!isLocalApp)return;clearTimeout(filterCacheSaveTimer);filterCacheSaveTimer=setTimeout(()=>{if(!filterCache)return;filterCache.signature=filterCache.signature||librarySignature();const {sets}=filterCache,own=new Set(ownBooks().map(book=>book.id)),keep=set=>[...set].filter(id=>own.has(id)),lists=map=>Object.fromEntries([...map].map(([label,set])=>[label,keep(set)]));request('/api/filter-cache',{method:'PUT',body:JSON.stringify({signature:filterCache.signature,unread:keep(sets.unread),reading:keep(sets.reading),finished:keep(sets.finished),format:lists(sets.format),length:lists(sets.length)})}).catch(()=>{});},1500);}
const filterCount=(kind,value)=>{if(scopeName())return scopeBooks().reduce((total,book)=>total+(matchesFilter(book,{kind,value})?1:0),0);const sets=filterSets();if(kind==='duplicates')return state.duplicateIds.size;if(kind==='unread')return sets.unread.size;if(kind==='reading')return sets.reading.size;if(kind==='finished')return sets.finished.size;if(kind==='favorites')return state.books.reduce((total,book)=>total+(matchesFilter(book,{kind:'favorites'})?1:0),0)+(isLocalApp&&state.favoriteCollections?.size>0?(state.userCollections||[]).filter(collection=>state.favoriteCollections.has('u:'+collection.id)).length:0);if(kind==='downloaded')return state.books.reduce((total,book)=>total+(isDownloaded(book)?1:0),0);if(kind==='format')return sets.format.get(value)?.size||0;if(kind==='length')return sets.length.get(value)?.size||0;return state.books.length;};
// A filter that has no books is not in the menu (one that is on stays: it can be turned off, and it explains an empty list); a row that opens a submenu (Format, Length) is there when something in it is. "All" is not a filter: it is always there (it has no test here).
const filterRowShown=(kind,value=null)=>filterCount(kind,value)>0||hasFilter(state.filters,kind,value);
const filterGroupShown=kind=>(kind==='format'?FORMAT_FILTERS:LENGTH_FILTERS).some(([label])=>filterRowShown(kind,label));
// The filters that are on are changed to `filters`: the books are shown again from the top. The menu stays open (with its ticks and numbers drawn again, and the keyboard where it was) for the next click.
function applyFilters(filters){
  const focused=menuFocusIndex();state.filters=filters;requestCountsForFilters();
  if(filters.some(filter=>filter.kind==='duplicates'))refreshDuplicates();
  scrollToResults();render();scrollToResults();captureAllBooksScrollPosition();
  redrawFilterMenu(focused);
}
// The books are shown from their first card. With the menu open the page must not jump (the menu hangs from the filter bar, which is pinned once the page is scrolled, and a long submenu is reached by scrolling): the page goes only as far up as
// the place where the pinned bar sits right above the first card, and stays where it is when it is above that; with the menu closed it goes to the top, as it always did.
function scrollToResults(){
  const menu=$('filter-menu'),browser=$('all-books-browser'),bar=$('filter-bar'),topbar=document.querySelector('.topbar');
  if(menu.hidden||typeof browser?.getBoundingClientRect!=='function'||typeof bar?.getBoundingClientRect!=='function'||!topbar){window.scrollTo(0,0);return;}
  const barInTop=typeof topbar.contains==='function'&&topbar.contains(bar),titleStrip=(()=>{try{return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--tb'))||0;}catch{return 0;}})(),pinned=browser.getBoundingClientRect().top+window.scrollY-titleStrip-topbar.getBoundingClientRect().height-(barInTop?0:bar.getBoundingClientRect().height)-6;   /* (the filter bar is part of the top bar now: its height is counted there) */
  window.scrollTo(0,Math.max(0,Math.min(window.scrollY,pinned)));
}
// The open menu is drawn again at its level (the ticks), with the keyboard on the same row; the numbers beside the rows are put right in place while the menu stays as it is (something counted, a book read).
const menuFocusIndex=()=>{const menu=$('filter-menu');return menu.hidden?-1:[...menu.children].indexOf(document.activeElement);};
// (the keyboard is on the same row afterwards, or on the nearest row that is shown when that one has gone with the click; a submenu that has nothing left goes back to the first level)
function redrawFilterMenu(focused=menuFocusIndex()){
  const menu=$('filter-menu');if(menu.hidden)return;
  const level=filterMenuLevel!=='root'&&!filterGroupShown(filterMenuLevel)?'root':filterMenuLevel;if(level!==filterMenuLevel)focused=focused<0?-1:0;
  buildFilterMenu(level);if(focused<0)return;
  const rows=[...menu.children],usable=child=>!child.hidden&&Boolean(child.getAttribute('role')),target=[...rows.slice(focused).filter(usable),...rows.slice(0,focused).filter(usable).reverse()][0];
  target?.focus?.({preventScroll:true});
}
// While the menu is open the numbers follow what is counted, in place; which rows are shown is decided when the menu opens and after each click, never under a pointer that is resting on a row.
function refreshFilterMenuCounts(){
  const menu=$('filter-menu');if(!menu||menu.hidden)return;
  for(const button of menu.querySelectorAll('[data-count-of]')){const [kind,value]=button.getAttribute('data-count-of').split('|'),amount=button.querySelector('.filter-amount'),text=String(filterCount(kind,value||null));if(amount&&amount.textContent!==text)amount.textContent=text;}
}
// A click on a filter turns it on, and a click on one that is on turns it off.
const toggleFilterOn=(kind,value=null)=>applyFilters(toggleFilter(state.filters,kind,value,filterValueExists));
const clearFilters=()=>applyFilters([]);
let filterMenuLevel='root';
// The menu changes under the pointer when a row is clicked (a submenu opens, a row goes, the list below changes): the second click of a double click must not close the menu or go on to open the book that is under the pointer then, so for a moment after a click in the menu
// a click that is a repeat of the last one (event.detail above 1) is stopped, and a press outside the menu does not close it.
let filterClicksOffUntil=0;
document.addEventListener('click',event=>{if(event.detail>1&&Date.now()<filterClicksOffUntil){event.stopPropagation();event.preventDefault();}},true);
function closeFilterMenu(){const menu=$('filter-menu');if(!menu||menu.hidden)return;menu.hidden=true;$('filter-button').setAttribute('aria-expanded','false');filterMenuLevel='root';}
function buildFilterMenu(level){
  const menu=$('filter-menu'),on=(kind,value=null)=>hasFilter(state.filters,kind,value);menu.replaceChildren();filterMenuLevel=level;
  // A filter that is on has a tick (and says so to a screen reader); a row that opens a submenu has one too when something in it is on, with its arrow after it.
  const item=(label,{selected=false,arrow=false,back=false,toggle=false,count=null,of=null,shown=true,onSelect}={})=>{const button=document.createElement('button');button.type='button';button.hidden=!shown;if(of)button.setAttribute('data-count-of',of[0]+'|'+(of[1]||''));button.className='filter-menu-item'+(selected?' is-selected':'')+(back?' filter-menu-back':'');button.setAttribute('role',toggle?'menuitemcheckbox':'menuitem');if(toggle)button.setAttribute('aria-checked',selected?'true':'false');const text=document.createElement('span');text.textContent=(back?'‹  ':'')+label;button.appendChild(text);const side=document.createElement('span');side.className='filter-side';if(count!==null){const amount=document.createElement('span');amount.className='filter-amount';amount.textContent=String(count);side.appendChild(amount);}if(selected){const check=document.createElement('span');check.className='filter-check';check.textContent='✓';side.appendChild(check);}if(arrow){const more=document.createElement('span');more.className='filter-arrow';more.textContent='›';side.appendChild(more);}if(side.childNodes.length)button.appendChild(side);button.onclick=event=>{event.stopPropagation();if(event.detail>1)return;filterClicksOffUntil=Date.now()+450;onSelect();};menu.appendChild(button);return button;};   // (the second click of a double click lands on whatever the first one drew under the pointer: it is ignored)
  const divider=(shown=true)=>{const line=document.createElement('div');line.className='filter-menu-divider';line.hidden=!shown;menu.appendChild(line);};
  // (each row says whether it is shown: a filter that has no books is not, unless it is on)
  const row=(kind,value,label)=>item(label,{toggle:true,selected:on(kind,value),count:filterCount(kind,value),of:[kind,value],shown:filterRowShown(kind,value),onSelect:()=>toggleFilterOn(kind,value)});
  if(level==='format'){item('Format',{back:true,onSelect:()=>buildFilterMenu('root')});divider();for(const [label] of FORMAT_FILTERS)row('format',label,label);return;}
  if(level==='length'){item('Length',{back:true,onSelect:()=>buildFilterMenu('root')});divider();for(const [label] of LENGTH_FILTERS)row('length',label,label);return;}
  item('All',{selected:!state.filters.length,count:filterCount('all'),of:['all'],onSelect:clearFilters});
  row('duplicates',null,'Duplicates');row('unread',null,'Unread Books');row('reading',null,'Currently Reading');row('finished',null,'Finished');row('favorites',null,'Favorites');row('downloaded',null,'Downloaded');
  divider(filterGroupShown('format')||filterGroupShown('length'));
  item('Format',{arrow:true,selected:hasKind(state.filters,'format'),shown:filterGroupShown('format'),onSelect:()=>buildFilterMenu('format')});
  item('Length',{arrow:true,selected:hasKind(state.filters,'length'),shown:filterGroupShown('length'),onSelect:()=>buildFilterMenu('length')});
}
function toggleFilterMenu(){const menu=$('filter-menu');if(!menu.hidden){closeFilterMenu();return;}closeSortMenu();closeShelfMenu();closeBookMenus();buildFilterMenu('root');menu.hidden=false;$('filter-button').setAttribute('aria-expanded','true');}
// The order of All Books: a second button beside the filter button, with its own menu (By Title is the alphabetical view that was always there).
function closeSortMenu(){const menu=$('sort-menu');if(!menu||menu.hidden)return;menu.hidden=true;$('sort-button').setAttribute('aria-expanded','false');}
function buildSortMenu(){
  const menu=$('sort-menu');menu.replaceChildren();
  for(const [key,label] of SORTS){const button=document.createElement('button');button.type='button';button.className='filter-menu-item'+(validSort(state.sort)===key?' is-selected':'');button.setAttribute('role','menuitem');button.dataset.sort=key;const text=document.createElement('span');text.textContent=label;button.appendChild(text);if(validSort(state.sort)===key){const side=document.createElement('span');side.className='filter-side';const check=document.createElement('span');check.className='filter-check sort-arrow';check.textContent=sortArrow(state.sortReverse===true);side.appendChild(check);button.appendChild(side);button.title=state.sortReverse===true?'Click again to turn the order round (it is turned round now).':'Click again to turn the order round.';}button.onclick=event=>{event.stopPropagation();setSort(key);};menu.appendChild(button);}
}
function toggleSortMenu(){const menu=$('sort-menu');if(!menu.hidden){closeSortMenu();return;}closeFilterMenu();closeShelfMenu();closeBookMenus();buildSortMenu();menu.hidden=false;$('sort-button').setAttribute('aria-expanded','true');}
// The layout of All Books: the "Books" button between the filter button and the order button, with its own menu of two (see shelf-mode.js). Folders hides the other two buttons and shows the folder cards a library's tab shows.
function closeShelfMenu(){const menu=$('shelf-menu');if(!menu||menu.hidden)return;menu.hidden=true;$('shelf-button').setAttribute('aria-expanded','false');}
function buildShelfMenu(){
  const menu=$('shelf-menu');menu.replaceChildren();
  for(const [key,label] of SHELF_MODES){const button=document.createElement('button');button.type='button';button.className='filter-menu-item'+(validShelf(state.shelf)===key?' is-selected':'');button.setAttribute('role','menuitem');button.dataset.shelf=key;const text=document.createElement('span');text.textContent=label;button.appendChild(text);if(validShelf(state.shelf)===key){const side=document.createElement('span');side.className='filter-side';const check=document.createElement('span');check.className='filter-check';check.textContent='\u2713';side.appendChild(check);button.appendChild(side);}button.onclick=event=>{event.stopPropagation();setShelf(key);};menu.appendChild(button);}
}
function toggleShelfMenu(){const menu=$('shelf-menu');if(!menu.hidden){closeShelfMenu();return;}closeFilterMenu();closeSortMenu();closeBookMenus();buildShelfMenu();menu.hidden=false;$('shelf-button').setAttribute('aria-expanded','true');}
function setShelf(mode){closeShelfMenu();if(isAllBooksBrowseVisible())captureAllBooksScrollPosition();state.shelf=validShelf(mode);saveAllBooksShelf();window.scrollTo(0,0);render();window.scrollTo(0,0);if(state.shelf==='books')captureAllBooksScrollPosition();}
function setSort(sort){
  const again=validSort(sort)===validSort(state.sort);state.sort=validSort(sort);state.sortReverse=again?state.sortReverse!==true:false;
  if(!$('sort-menu').hidden)buildSortMenu();
  if(state.sort==='pages'||state.sort==='progress')for(const book of scopeBooks())requestPageCount(book,true);   // a book's pages are worked out lazily; every book gets a count
  window.scrollTo(0,0);render();window.scrollTo(0,0);captureAllBooksScrollPosition();
}
function updateFilterBar(shown,count){
  const bar=$('filter-bar'),main=document.querySelector('.main'),topbar=document.querySelector('.topbar');if(!bar)return;bar.hidden=!shown;main?.classList.toggle('pinned-topbar',shown);
  if(shown&&topbar)document.documentElement.style.setProperty('--topbar-height',topbar.getBoundingClientRect().height+'px');
  if(!shown){closeFilterMenu();closeSortMenu();closeShelfMenu();return;}
  const folders=validShelf(state.shelf)==='folders';$('shelf-label').textContent=shelfLabel(state.shelf);$('shelf-button').classList.toggle('is-active',folders);$('filter-anchor').hidden=folders;$('sort-anchor').hidden=folders;$('filter-count').hidden=folders;if(folders){closeFilterMenu();closeSortMenu();}
  const active=state.filters.length>0;$('filter-label').textContent=describeFilters(state.filters,filterLabel);$('filter-button').title=active?'Filters on: '+listFilters(state.filters,filterLabel):'Filter the Books Shown';$('filter-button').classList.toggle('is-active',active);$('filter-clear').hidden=!active;$('filter-count').textContent=String(count);$('sort-label').textContent=sortLabel(state.sort)+' '+sortArrow(state.sortReverse===true);$('sort-button').classList.toggle('is-active',validSort(state.sort)!=='title');{const duplicates=hasKind(state.filters,'duplicates');$('sort-button').disabled=duplicates;$('sort-button').title=duplicates?'With the Duplicates filter on, the copies of a book are shown side by side; the order does not apply.':'Choose the Order of the Books';}
  const left=countsWanted()?streamedCountsLeft():0,note=$('filter-note');if(note){note.hidden=!left;note.textContent=left?'Counting the pages of '+left.toLocaleString()+' streamed book'+(left===1?'':'s')+' for the filters. They join the list as they are counted.':'';}
  refreshFilterMenuCounts();
}
let duplicateRefreshTimer=null,duplicateSignature='';
function scheduleDuplicateRefresh(){clearTimeout(duplicateRefreshTimer);duplicateRefreshTimer=setTimeout(refreshDuplicates,400);}
// ---- The covers of books with alike titles, compared (see duplicates.js): each cover's hash (cover-hash.js), worked out once per cover and kept, in memory and
// in localStorage, under the book's id and the cover it had (a cover made again is hashed again). Only the covers the duplicate rule asks for are ever hashed.
const COVER_HASH_STORE='leaf-cover-hashes',COVER_HASH_LIMIT=6000;
let coverHashes=null,coverHashing=new Set(),coverHashSaveTimer=null;
function loadCoverHashes(){if(coverHashes)return coverHashes;coverHashes=new Map();try{const saved=JSON.parse(localStorage.getItem(COVER_HASH_STORE)||'{}');for(const [id,entry] of Object.entries(saved))if(entry&&typeof entry.v==='string'&&typeof entry.hash==='string')coverHashes.set(id,entry);}catch{}return coverHashes;}
function saveCoverHashes(){clearTimeout(coverHashSaveTimer);coverHashSaveTimer=setTimeout(()=>{coverHashSaveTimer=null;try{const entries=[...loadCoverHashes().entries()].slice(-COVER_HASH_LIMIT);localStorage.setItem(COVER_HASH_STORE,JSON.stringify(Object.fromEntries(entries)));}catch{}},1500);}
const coverVersion=book=>(book.coverGenerated||book.cover)?coverUrl(book):'';
// The hash of a book's cover as known now ('' for a book that has no cover yet; null when it has one that is not hashed yet).
function knownCoverHash(book){const version=coverVersion(book);if(!version)return '';const entry=loadCoverHashes().get(book.id);return entry&&entry.v===version?entry.hash:null;}
function coverAlike(a,b){const x=knownCoverHash(a),y=knownCoverHash(b);if(x===null||y===null||x===''||y==='')return null;return coversAlike(x,y);}
// Hashes the covers of these books (those with a cover that is not hashed yet), then has the duplicates looked at again.
function hashCovers(ids){for(const id of ids){const book=state.books.find(item=>item.id===id);if(!book||knownCoverHash(book)!==null||coverHashing.has(id))continue;coverHashing.add(id);const version=coverVersion(book);
    const image=new Image();image.decoding='async';image.onload=()=>{let hash='';try{const canvas=document.createElement('canvas');canvas.width=36;canvas.height=32;const ctx=canvas.getContext('2d',{willReadFrequently:true});ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.drawImage(image,0,0,36,32);hash=coverHash(ctx.getImageData(0,0,36,32).data,36,32);}catch{}coverHashing.delete(id);if(hash){loadCoverHashes().set(id,{v:version,hash});saveCoverHashes();scheduleDuplicateRefresh();}};
    image.onerror=()=>{coverHashing.delete(id);};image.src=version;}}
// Recomputes the duplicate list from the books and their page counts; when it changes, the cards are refreshed and
// the list is saved with the library (and written to duplicates.txt beside the cover scan log). Books whose covers
// the rule still needs to see are hashed, and the list is recomputed once they are.
function refreshDuplicates(){
  clearTimeout(duplicateRefreshTimer);const found=findDuplicates(state.books,undefined,undefined,{coverAlike}),signature=JSON.stringify(found.groups.map(group=>group.books.map(book=>book.id)));
  if(found.wanted.length)hashCovers(found.wanted);
  if(signature===duplicateSignature){const shown=groups=>JSON.stringify((groups||[]).map(group=>[group.reason||'pages',group.title])),stale=shown(state.duplicateGroups)!==shown(found.groups);state.duplicateIds=found.ids;state.duplicateGroups=found.groups;if(stale)render();return;}   /* (2.0: the groups that were saved are the groups of today: they are on the cards already, nothing is drawn or sent again) */
  duplicateSignature=signature;state.duplicateIds=found.ids;state.duplicateGroups=found.groups;
  render();
  if(isLocalApp)request('/api/duplicates',{method:'PUT',body:JSON.stringify({groups:found.groups.map(group=>({title:group.title,books:group.books.map(book=>book.id)}))})}).catch(()=>{});
}
// The `count` books with the biggest stamp, the biggest first (books with the same stamp keep their order). One pass over the library: sorting all of it to show twenty books took longest of anything on the Home page. A stamp of 0 or less leaves a book out unless `zero` is set.
function newestBooks(books,count,stamp,zero=false){
  const top=[];
  for(const book of books){const at=stamp(book);if(!zero&&!(at>0))continue;if(top.length===count&&at<=top[count-1][0])continue;let i=top.length;while(i>0&&top[i-1][0]<at)i--;top.splice(i,0,[at,book]);if(top.length>count)top.pop();}
  return top.map(entry=>entry[1]);
}
function render() {
  if(collectionIdOfView(state.view)!==null&&!findCollection(state.userCollections,collectionIdOfView(state.view))){state.view='Collections';document.querySelectorAll('.nav').forEach(n=>n.classList.toggle('active',n.dataset.view==='Collections'));}   // the collection that was open is gone: back to the folders of the collections
  if(scopeRoot(state.view)==='host'&&state.hostConnection?.status!=='connected'){state.view='Home';document.querySelectorAll('.nav').forEach(n=>n.classList.toggle('active',n.dataset.view==='Home'));}   // the connection is gone: its books are not shown
  const preservedAllBooksPosition=isAllBooksBrowseVisible()?captureAllBooksScrollPosition():null;
  cardWindow.begin(0);   // (the list drawn below says how long it is)
  const query = state.query.trim().toLowerCase();
  const homeView = state.view === 'Home' && !query;
  $('home-shelves').hidden = !homeView;
  $('library-shelf-section').hidden = homeView;
  $('home-lower').hidden = homeView;
  $('continue-card').hidden = true;
  if (homeView) {
    const opened = newestBooks(state.books, 20, book => Number(book.lastOpenedAt || book.progress?.updatedAt) || 0);
    const added = newestBooks(state.books, 20, book => book.addedAt || book.modified || 0, true);
    const hearted = newestBooks(state.books.filter(book => state.favorites.has(book.id)), 20, book => Number(book.lastOpenedAt || book.progress?.updatedAt) || 0, true);
    $('recent-opened-shelf').replaceChildren(...opened.map(makeCard));
    $('recent-favorites-shelf').replaceChildren(...hearted.map(makeCard));
    $('recent-added-shelf').replaceChildren(...added.map(makeCard));
  }
  const selectedFolder=browseFolder(),hostOnlyPage=hostPage(),folderScopeValue=selectedFolder!==null?folderScope():'',folderScopeTest=folderScopeValue?scopeTest(folderScopeValue):null,collectionPage=parseSeriesView(state.view),selectedCollection=collectionPage?collectionPage.key:null,collectionScope=collectionPage?collectionPage.scope:'',collectionScopeTest=collectionScope?scopeTest(collectionScope):null;
  const userCollection=findCollection(state.userCollections,collectionIdOfView(state.view)),userCollectionIds=new Set(userCollection?.bookIds||[]);
  const collectionsList=isLocalApp?collectionsByName(state.userCollections):[],overview=!query&&state.view==='Collections';   // (the Collections page: a folder for each collection)
  const allBooksView=!query&&isBrowseView(),allBooksFolders=allBooksView&&validShelf(state.shelf)==='folders',allBooksList=allBooksView&&!allBooksFolders,filtering=isBrowseView()&&!allBooksFolders&&state.filters.length>0;
  const folderBrowser=!query&&allBooksFolders,browserPath=selectedFolder!==null?selectedFolder:allBooksFolders?allBooksFolderRoot(libraryRootFolders().map(root=>root.name)):'';
  $('all-books-browser').hidden=!allBooksList;
  $('shelf').hidden=allBooksList;
  const genreName=state.view.startsWith('genre:')?state.view.slice(6).toLowerCase():null;
  // (a view that shows every book, with nothing searched or filtered, is the list itself: it is not copied book by book)
  let visible = !(userCollection||state.view==='host'||state.view==='Reading'||state.view==='Favorites'||genreName!==null||selectedFolder||folderBrowser||selectedCollection!==null||filtering||query) ? state.books : state.books.filter(b => {
    if (userCollection&&!userCollectionIds.has(b.id)) return false;
    if (state.view==='host'&&!(b.remote||b.hostCopy)) return false;
    if (state.view === 'Reading' && reading(b) !== 'Reading') return false;
    if (state.view === 'Favorites' && !state.favorites.has(b.id) && !(state.favoriteCollections.size>0&&!!seriesOf(b)?.key&&state.favoriteCollections.has('s:'+seriesOf(b).key))) return false;
    if (genreName!==null && !(b.genres || []).some(g => g.toLowerCase() === genreName)) return false;
    if(selectedFolder!==null&&selectedFolder&&!inFolder(b,selectedFolder,hostOnlyPage))return false;
    if(folderBrowser&&!atFolder(b,browserPath,hostOnlyPage))return false;
    if(folderScopeTest&&!folderScopeTest(b))return false;
    if(selectedCollection!==null&&(seriesOf(b)?.key!==selectedCollection||(collectionScopeTest&&!collectionScopeTest(b))))return false;
    if(filtering&&!matchesActiveFilters(b))return false;
    if(!query)return true;
    const haystack = [b.title,b.author,b.isbn,b.description,b.format,...(b.genres||[])].join(' ').toLowerCase();
    return haystack.includes(query);
  });
  const favoritesList=allBooksList&&!query&&(scopeRoot(state.view)==='Favorites'||(isBrowseView()&&hasKind(state.filters,'favorites'))),otherFilters=state.filters.filter(filter=>filter.kind!=='favorites'),favoritePosterList=favoritesList&&isLocalApp&&(state.view==='Favorites'||scopeView()==='All books')&&!hasKind(state.filters,'duplicates')?favoritePosters(state.userCollections,state.favoriteCollections,otherFilters.length?{booksOf:collection=>collectionBooks(state.books,collection),passes:book=>matchesFilters(otherFilters,filter=>matchesFilter(book,filter))}:{}):[];
  $('crumb').textContent = selectedFolder!==null ? [scopeLabel(folderScopeValue),...selectedFolder.split('/').filter(Boolean)].join(' / ') : selectedCollection!==null ? scopeLabel(collectionScope)+' / '+collectionName(selectedCollection) : state.view==='host' ? (state.hostConnection?.name||'Host Library') : userCollection ? 'Collections / '+userCollection.name : state.view.startsWith('genre:') ? state.view.slice(6) : state.view;
  showCollectionDownloads(null);   /* (shown again by the page of a collection as it is drawn) */
  {const showBack=selectedFolder!==null||selectedCollection!==null||!!userCollection;$('back-btn').hidden=!showBack;$('breadcrumb').hidden=showBack;}   // (a collection or a folder that is open has the arrow, not the text)
  $('shelf-title').textContent = query ? 'Search Results' : selectedCollection!==null ? collectionName(selectedCollection) : selectedFolder!==null ? (selectedFolder.split('/').filter(Boolean).at(-1)||state.libraryName||'Library') : state.view==='host' ? (state.hostConnection?.name||'Host Library') : userCollection ? userCollection.name : state.view === 'Collections' ? 'Collections' : state.view === 'Home' ? 'Recently Added' : state.view === 'All books' ? 'All Books' : state.view === 'Reading' ? 'Reading Now' : state.view === 'Favorites' ? 'Favorites' : state.view.slice(6);
  const childFolders=folderBrowser?childFolderPaths(browserPath):[];
  $('book-total').textContent = overview?collectionsList.length+(collectionsList.length===1?' collection':' collections'):folderBrowser?childFolders.length+' folders · '+(allBooksFolders?scopeBooks().length:visible.length)+' '+((allBooksFolders?scopeBooks().length:visible.length)===1?'book':'books'):visible.length+(visible.length===1?' book':' books');
  if(favoritePosterList.length)$('book-total').textContent+=' · '+favoritePosterList.length+(favoritePosterList.length===1?' collection':' collections');
  let inProgress = 0, finishedCount = 0; for (const b of state.books) { const status = reading(b); if (status === 'Reading') inProgress++; else if (status === 'Finished') finishedCount++; }
  $('side-count').textContent = state.books.length; $('reading-count').textContent = inProgress;
  $('library-path').textContent = state.libraryLabel || state.libraryPath || 'Choose a book folder to begin.';
  $('choose-btn').textContent=state.libraryPaths.length?'Manage Library Folders':'Choose Library Folder…';
  document.body.classList.toggle('off-home',state.view!=='Home');   /* (2.0.7: away from the Home tab the top bar is one row: Back, the filter, the folders and the order, the search, and Settings at the right end; see body.off-home in style.css) */
  {const onHome=isLocalApp&&state.view==='Home'&&!state.books.length;$('choose-btn').hidden=!onHome;$('add-btn').hidden=!onHome;}   /* (2.0.7: the two buttons are in Settings > Library; they are at the top of the Home tab only while there is no book at all, so that a new library can be begun from there; in a browser, which has no folders of its own, nowhere) */
  $('activity').textContent = state.libraryLabel ? state.books.length + ' books · ' + inProgress + ' in progress · ' + finishedCount + ' finished · Files remain on your Leaf PC.' : 'Your library is stored on this PC.';
  updateFilterBar(isBrowseView(),visible.length);
  if(allBooksList){const sort=validSort(state.sort),duplicates=hasKind(state.filters,'duplicates');$('alphabet-scroll').hidden=sort!=='title'||duplicates;if(duplicates)renderDuplicateGroups(visible);else if(sort==='title')renderAlphabeticalBooks(visible,{collections:!filtering,favorites:favoritesList,posters:favoritePosterList,reverse:state.sortReverse===true});else{renderSortedBooks(visible,sort);drawFavoritePosters(favoritePosterList);}}else if(selectedCollection!==null&&!query){renderCollectionBrowser(selectedCollection,visible.slice().sort(byTitleName),collectionScope);}else if(folderBrowser){const directBooks=visible.slice().sort(byTitleName);renderFolderBrowser(browserPath,directBooks,childFolders);}else if(state.view==='Reading'){renderReadingByDay(visible);}else if(overview){renderCollectionsOverview(collectionsList);}else if(userCollection){renderUserCollectionBooks(userCollection,visible.slice().sort(byTitleName));}else if(state.view==='host'){const shelf=$('shelf'),sorted=visible.slice().sort(byTitleName);shelf.classList.remove('grouped','folder-browser');shelf.replaceChildren();cardWindow.begin(sorted.length);cardWindow.append(shelf,sorted,bookCards);}else{const shelf=$('shelf');shelf.classList.remove('grouped','folder-browser');shelf.replaceChildren();if(!homeView){cardWindow.begin(visible.length);cardWindow.append(shelf,visible,bookCards);}}   // (the Home page shows its two rows; the list of every book under them is not drawn: nobody can see it)
  if(allBooksList){if($('shelf').firstChild)$('shelf').replaceChildren();}else if($('all-books-letter-content').firstChild){$('all-books-letter-content').replaceChildren();$('alphabet-scroll').replaceChildren();}   // (only the list that is shown is kept on the page)
  cardWindow.finish();renderFolders();
  const hasVisibleContent=allBooksList?visible.length>0||favoritePosterList.length>0:overview?collectionsList.length>0:visible.length>0||childFolders.length>0;$('empty').classList.toggle('show',!hasVisibleContent);
  $('empty').querySelector('h2').textContent = state.books.length ? (query ? 'No books match that search.' : filtering ? (onlyFilter('duplicates')?'No duplicate books found.':onlyFilter('favorites')?'No favorite books yet.':onlyFilter('finished')?'No finished books yet.':onlyFilter('downloaded')?'No downloaded books.':state.filters.length>1?'No books match these filters.':'No books match this filter.') : selectedFolder!==null?'This folder is empty.':selectedCollection!==null?'This collection has no books any more.':overview?'No collections yet.':userCollection?'This collection is empty.':state.view==='host'?'The host library has no books to show.':'No books in this view yet.') : 'Your first shelf is waiting.';
  $('empty').querySelector('p').textContent = state.books.length ? (query?'Try another title, author, ISBN, genre or folder.':filtering?(onlyFilter('duplicates')?'Duplicates are books that share a title and have about the same number of pages. Page counts are still being worked out for books that have none yet.':onlyFilter('favorites')?'Clear the filter with the ×, then click the ♡ on a book to make it a favorite.':onlyFilter('finished')?'A book is finished when its last page has been read, or when "Mark Book as Read" is chosen in the ⋮ menu of its cover. Clear the filter with the × to show every book.':onlyFilter('downloaded')?'A downloaded book has a copy saved on this computer. Clear the filter with the ×, then open the ⋮ menu of a streamed book and choose Download.':state.filters.length>1?'Turn some of the filters off in the menu, or clear them all with the × to show every book.':'Choose another filter, or clear it with the × to show every book.'):overview?'Open the ⋮ menu on a book, choose Add to Collection, then Create New Collection.':userCollection?'Open the ⋮ menu on a book and choose Add to Collection to put it here.':'Choose a folder in the sidebar to browse its books and subfolders.') : isLocalApp ? 'Choose the folder where you keep your EPUB, PDF, CBR and CBZ books. Leaf scans it and saves your progress on this PC.' : 'The shared library is empty right now.';
  $('empty-choose').textContent = state.books.length ? 'Choose Library Folder…' : 'Choose My Book Folder…';$('empty-choose').hidden=(filtering&&state.books.length>0)||!isLocalApp||!!userCollection||overview||scopeRoot(state.view)==='host';$('user-collection-actions').hidden=!(isLocalApp&&userCollection);
  const genres = []; {const seen = new Set(); outer: for (const b of state.books) for (const g of b.genres || []) if (g && !seen.has(g)) { seen.add(g); genres.push(g); if (genres.length === 12) break outer; }}
  $('genres').parentElement.hidden=!genres.length;   // (a genre is there when a book has it: no sample genres with no books in them)
  $('genres').replaceChildren(...genres.map(g => { const btn=document.createElement('button');btn.className='genre-chip';btn.textContent=g;btn.onclick=()=>{state.view='genre:'+g;state.query='';$('search').value='';document.querySelectorAll('.nav').forEach(n=>n.classList.remove('active'));render();window.scrollTo(0,0);};return btn; }));
  if(pageCountStreamed.size&&!countsWanted())dropStreamedCounts();
  if(preservedAllBooksPosition)restoreAllBooksScrollPosition(preservedAllBooksPosition);
  updateCoverProgress();
}
async function loadState() { if(workerMode){document.body.classList.add('worker-mode');void runFindingsWorker();return;}   // (the hidden worker window shows no library: it works, see runFindingsWorker)
  try { const data = await request('/api/state'); state.useGpu=data.useGpu!==false;state.gpuAvailable=data.gpuAvailable!==false;state.autoColorize=data.autoColorize!==false;if(isLocalApp)pollColourJobs();state.libraryPath=data.libraryPath||'';state.libraryPaths=data.libraryPaths||[];state.libraryNames=data.libraryNames||{};state.libraryDefaultLayouts=data.libraryDefaultLayouts||{};state.defaultReadingLayout=data.defaultReadingLayout||'single-fit';state.defaultMangaLayout=data.defaultMangaLayout||'manga-offset';state.cacheTrashCount=data.cacheTrashCount||0;state.libraryFolderNames=data.libraryFolderNames||{};state.libraryRoots=data.libraryRoots||[];state.hostLibraryRoots=data.hostLibraryRoots||[];state.folderCoverUrls=data.folderCoverUrls||{};state.splitCollections=new Set(Array.isArray(data.splitCollections)?data.splitCollections:[]);scheduleDuplicateRefresh();state.libraryName=data.libraryName||'';state.libraryLabel=data.libraryLabel||data.libraryPath||'';state.networkEnabled=!!data.networkEnabled;state.networkLocalOnly=!!data.networkLocalOnly;state.networkUrls=data.networkUrls||[];state.networkPin=data.networkPin||'';state.hostConnection=data.hostConnection||null;adoptProfiles(data);state.minimizeToTray=!!data.minimizeToTray;state.startOnLogin=!!data.startOnLogin;if(data.metadataSettings)state.metadataSettings=data.metadataSettings;if(data.appVersion!==undefined){state.appVersion=data.appVersion||'';}if(data.hostCovers)state.hostCovers=data.hostCovers;syncQuitButton();state.books=data.books||[];applySavedDuplicates(data);releaseCoverRetries(state.books);state.userCollections=Array.isArray(data.userCollections)?data.userCollections:[];state.favorites=new Set(state.books.filter(b=>b.favorite).map(b=>b.id));state.favoriteCollections=adoptFavoriteCollections(data.favoriteCollections);if(!adoptSavedFilterCache(data.filterCache))buildFilterCache();requestCountsForFilters();render();await syncPendingProgress();metadataSweep();whenIdle(()=>{examineFirstPages('pending');coverSweep();},2000);whenIdle(()=>{loadReader().catch(()=>{});},4000); } catch(e) { if(e.message!=='Enter your library PIN to connect.')toast(e.message); } }
function pathName(value){return String(value||'').split(/[\\/]/).filter(Boolean).at(-1)||'';}
// What the scan says when it is done. A computer connected to a shared library scans its own folders and asks the host to scan its folders too: the message says what each found (or why the host was not scanned).
function scanSummary(scan,total){
  const found=total+' books found',host=scan?.host;if(!host)return 'Library scan complete · '+found;
  const name=host.name||'the host computer',news=count=>count===1?'1 new book':count>0?count+' new books':'no new books';
  if(!host.ok)return 'Library scan complete on this computer · '+found+' · '+name+' was not scanned: '+host.error;
  return 'Library scan complete on this computer and on '+name+' · '+found+' · '+news(Number(scan.added)||0)+' here, '+news(Number(host.added)||0)+' on '+name;
}
async function scan() { try { const data=await request('/api/scan',{method:'POST',body:'{}'});applyLibraryState(data);render();coverStop.resume();coverSweep();toast(scanSummary(data.scan,state.books.length)); } catch(e) { toast(e.message); } }
async function chooseLibrary() { if(state.libraryPaths.length){openLibrarySettings();return;}const data=await window.leaf.chooseLibrary(); if(data){applyLibraryState(data);state.view='Home';render();coverSweep();toast('Library folder connected.');} }
async function addBooks() { const data=await window.leaf.addBooks(); if(data){applyLibraryState(data);render();coverSweep();toast(data.added ? data.added+' book files added.' : 'Library updated.');} }
let settingsDraftLibraryPaths=[],settingsDraftLibraryNames={},settingsEditingLibrary=null,settingsEditingOriginal='',settingsDraftDefaultLayout='single-fit',settingsDraftMangaLayout='manga-offset',editingRootPath='';
function renderLibraryFolderList(){
  const list=$('library-folder-list');list.replaceChildren();
  if(!settingsDraftLibraryPaths.length){const empty=document.createElement('div');empty.className='settings-empty';empty.textContent='No folders are connected. Add a folder to start your library.';list.appendChild(empty);return;}
  settingsDraftLibraryPaths.forEach((folder,index)=>{const row=document.createElement('div');row.className='library-folder-row';const icon=document.createElement('span');icon.className='library-folder-icon';icon.textContent='▱';const details=document.createElement('span');details.className='library-folder-details';const visibleName=settingsDraftLibraryNames[folder]||state.libraryFolderNames[folder]||pathName(folder)||folder;
    if(settingsEditingLibrary===folder){const input=document.createElement('input');input.className='library-folder-name-input';input.value=visibleName;input.maxLength=80;input.setAttribute('aria-label','Rename Library in Leaf');input.oninput=()=>{settingsDraftLibraryNames[folder]=input.value;};input.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();input.blur();}else if(event.key==='Escape'){input.value=settingsEditingOriginal;settingsDraftLibraryNames[folder]=settingsEditingOriginal;settingsEditingLibrary=null;renderLibraryFolderList();}};input.onblur=()=>{const value=input.value.trim();settingsDraftLibraryNames[folder]=value||settingsEditingOriginal;settingsEditingLibrary=null;renderLibraryFolderList();};details.append(input);requestAnimationFrame(()=>{input.focus();input.select();});}
    else{const name=document.createElement('strong');name.textContent=visibleName;details.append(name);}
    const fullPath=document.createElement('small');fullPath.textContent=folder;details.append(fullPath);
    const rename=document.createElement('button');rename.type='button';rename.className='library-folder-rename';rename.textContent='✎';rename.title='Rename Library in Leaf';rename.setAttribute('aria-label','Rename '+visibleName+' in Leaf');rename.onclick=()=>{settingsEditingLibrary=folder;settingsEditingOriginal=settingsDraftLibraryNames[folder]||visibleName;renderLibraryFolderList();};
    const remove=document.createElement('button');remove.type='button';remove.className='library-folder-remove';remove.textContent='🗑';remove.title='Remove This Folder From Leaf';remove.setAttribute('aria-label','Remove '+folder+' From This Library');remove.onclick=()=>{settingsDraftLibraryPaths.splice(index,1);delete settingsDraftLibraryNames[folder];settingsEditingLibrary=null;renderLibraryFolderList();};row.append(icon,details,rename,remove);list.appendChild(row);});
}
function resetLibraryDraft(){settingsDraftLibraryPaths=[...state.libraryPaths];settingsDraftLibraryNames=Object.fromEntries(settingsDraftLibraryPaths.map(folder=>[folder,state.libraryFolderNames[folder]||pathName(folder)]));settingsEditingLibrary=null;}
// The tabs of Settings: Library (folders, cache and logs), Application (reading orientation, tray, startup), Sharing, Metadata, Customization (the colors, 1.9.14), PDF Tools (1.9.53), Convert (changing the format of files, 1.8.75) and Clean Up. A window without a Convert or Customization tab (a browser on another computer) cycles over the ones it has.
const SETTINGS_TABS=['library','application','sharing','metadata','customization','pdftools','convert','cleanup'];let settingsTab='library';const settingsTabNames=()=>SETTINGS_TABS.filter(name=>$('settings-tab-'+name));
function showSettingsTab(name){settingsHelp?.hide();settingsTab=SETTINGS_TABS.includes(name)&&$('settings-tab-'+name)?name:'library';for(const tab of document.querySelectorAll('#settings-tab-list .settings-tab')){const on=tab.dataset.tab===settingsTab;tab.classList.toggle('active',on);tab.setAttribute('aria-selected',on?'true':'false');tab.tabIndex=on?0:-1;}for(const panel of document.querySelectorAll('#library-settings-backdrop .settings-panel'))panel.hidden=panel.dataset.panel!==settingsTab;$('metadata-tools').hidden=settingsTab!=='metadata'||!isLocalApp;syncMetadataButton(lastMetadataStatus);colours?.show(settingsTab==='customization');if(settingsTab==='cleanup')refreshCaches();if(settingsTab==='sharing')void startSharing();const dialog=document.querySelector('#library-settings-backdrop .dialog');if(dialog)dialog.scrollTop=0;}
let settingsHelp=null,colours=null;
async function saveColours(){const done=await colours.save();if(done.ok){if(done.changed)toast('Colors saved.');return true;}if(done.error)toast(done.error);else if(done.blocked)toast('Some colors would be hard to read, so nothing was saved. See the Customization tab.');return false;}
function wireSettingsTabs(){const list=$('settings-tab-list');if(!list)return;settingsHelp=wireSettingsHelp(document.querySelector('#library-settings-backdrop .dialog'),$('settings-help-tip'));for(const tab of list.querySelectorAll('.settings-tab'))tab.onclick=()=>showSettingsTab(tab.dataset.tab);list.addEventListener('keydown',event=>{const names=settingsTabNames(),at=names.indexOf(settingsTab);let next=null;if(event.key==='ArrowRight')next=names[(at+1)%names.length];else if(event.key==='ArrowLeft')next=names[(at+names.length-1)%names.length];else if(event.key==='Home')next=names[0];else if(event.key==='End')next=names[names.length-1];if(!next)return;event.preventDefault();showSettingsTab(next);list.querySelector('.settings-tab.active')?.focus();});}
function openLibrarySettings(){resetLibraryDraft();refreshModelStatus();refreshVoicesStatus();refreshColorizerStatus();refreshGpuStatus();void wireSettingsTools();$('auto-colorize').checked=state.autoColorize!==false;settingsDraftDefaultLayout=state.defaultReadingLayout;$('default-reading-layout').value=settingsDraftDefaultLayout;settingsDraftMangaLayout=state.defaultMangaLayout;$('default-manga-layout').value=settingsDraftMangaLayout;$('minimize-to-tray').checked=!!state.minimizeToTray;$('start-on-login').checked=!!state.startOnLogin;$('animations').checked=motionOn();$('open-next-book').checked=nextBookEnabled();colours?.open();fillMetadataSettings();fillUpdateSettings();showSettingsTab(settingsTab);$('cache-trash-count').textContent=state.cacheTrashCount+' cached items';$('open-leaf-folder').hidden=!isLocalApp;renderLibraryFolderList();$('library-settings-backdrop').classList.add('open');}
// (the folders, their names and the default orientation are not what was saved with the library)
function settingsDraftChangesLibrary(){return JSON.stringify(settingsDraftLibraryPaths)!==JSON.stringify(state.libraryPaths)||JSON.stringify(settingsDraftLibraryNames)!==JSON.stringify(Object.fromEntries(state.libraryPaths.map(folder=>[folder,state.libraryFolderNames[folder]||pathName(folder)])))||settingsDraftDefaultLayout!==state.defaultReadingLayout||settingsDraftMangaLayout!==state.defaultMangaLayout;}
function cancelLibrarySettings(){settingsHelp?.hide();$('library-settings-backdrop').classList.remove('open');colours?.cancel();resetLibraryDraft();stopModelPolling();stopVoicesPolling();}
function openLibraryRootSettings(root){editingRootPath=root.path;$('library-root-name-input').value=root.name;$('library-root-default-layout').value=state.libraryDefaultLayouts[root.path]||'';$('library-root-settings-backdrop').classList.add('open');}
function closeLibraryRootSettings(){$('library-root-settings-backdrop').classList.remove('open');editingRootPath='';}
async function saveLibraryRootSettings(){const button=$('library-root-settings-save');button.disabled=true;try{const data=await request('/api/settings/library-root',{method:'PUT',body:JSON.stringify({root:editingRootPath,name:$('library-root-name-input').value.trim(),defaultLayout:$('library-root-default-layout').value})});applyLibraryState(data);render();closeLibraryRootSettings();toast('Library tab settings saved.');}catch(error){toast(error.message);}finally{button.disabled=false;}}
async function addLibraryFolder(){const folder=await window.leaf.pickLibraryFolder();if(!folder)return;const normalized=value=>String(value).replace(/[\\/]+$/,'').toLowerCase();if(settingsDraftLibraryPaths.some(item=>normalized(item)===normalized(folder))){toast('That folder is already in your library.');return;}settingsDraftLibraryPaths.push(folder);settingsDraftLibraryNames[folder]=pathName(folder);renderLibraryFolderList();}
// Settings > Metadata: the matcher's switch, whether its covers replace the file's, the catalogue keys and the Amazon site.
// The sources that take a key (Settings > Metadata): a box each, a link to the page that issues the key, a Test button and a status line.
const KEY_SOURCES=[['google','Google Books',true],['hardcover','Hardcover',true],['comicvine','ComicVine',true]];
const keyTestResults={};
function fillMetadataSettings(){const settings=state.metadataSettings||{};$('metadata-covers').checked=settings.covers!==false;$('metadata-all-shops').checked=settings.allShops!==false;$('metadata-amazon-domain').value=settings.amazonDomain||'com';for(const [id] of KEY_SOURCES){$('metadata-key-'+id).value=settings.keys?.[id]||'';delete keyTestResults[id];}renderKeyStatuses();}
// What each key's line says: no key, a saved key (the source is in the searches), a key typed but not yet saved, or what Test found.
function renderKeyStatuses(){const saved=state.metadataSettings?.keys||{};for(const [id,name,required] of KEY_SOURCES){const box=$('metadata-key-'+id),status=$('metadata-key-status-'+id);if(!box||!status)continue;const typed=box.value.trim(),tested=keyTestResults[id];let text,kind='';
  if(tested&&tested.key===typed){text=tested.message+(tested.ok?(typed!==(saved[id]||'')?' Press Save to keep the key.':' The key is saved.'):(tested.final?'':' Check the key and try again.'));kind=tested.ok?'ok':'bad';}
  else if(!typed)text=required?'Not connected: '+name+' needs a key.':'No key: '+name+' is searched with the shared allowance.';
  else if(typed===(saved[id]||''))text='Key saved: '+name+' is included in searches.',kind='ok';
  else text='Key entered: press Save to connect '+name+', or Test to try it first.',kind='pending';
  status.textContent=text;status.className='settings-key-status'+(kind?' '+kind:'');
  if(kind==='bad'&&tested&&tested.link&&/^https:\/\/console\.cloud\.google\.com\//.test(tested.link.url)){const link=document.createElement('a');link.href=tested.link.url;link.target='_blank';link.rel='noopener noreferrer';link.textContent=tested.link.label||'Open the Page';status.append(' ',link);}}}
// "Connected: Hardcover, ComicVine" after a save, naming the sources whose keys are in.
function describeKeys(keys){const names=KEY_SOURCES.filter(([id])=>keys?.[id]).map(([,name])=>name);return names.length?'Metadata settings saved. Connected with a key: '+names.join(', ')+'.':'';}
async function testMetadataKey(id){const box=$('metadata-key-'+id),button=document.querySelector('[data-test-key="'+id+'"]'),status=$('metadata-key-status-'+id);const key=box.value.trim();if(!key){box.focus();renderKeyStatuses();return;}
  button.disabled=true;button.textContent='Testing…';status.textContent='Trying the key…';status.className='settings-key-status pending';
  try{const result=await request('/api/settings/metadata/test',{method:'POST',body:JSON.stringify({source:id,key})});keyTestResults[id]={key,ok:!!result.ok,message:result.message||(result.ok?'Connected.':'The key was refused.'),final:!!result.final,link:result.link||null};}
  catch(error){keyTestResults[id]={key,ok:false,message:error.message};}
  finally{button.disabled=false;button.textContent='Test';renderKeyStatuses();}}
function readMetadataSettings(){return {covers:$('metadata-covers').checked,allShops:$('metadata-all-shops').checked,amazonDomain:$('metadata-amazon-domain').value,keys:Object.fromEntries(KEY_SOURCES.map(([id])=>[id,$('metadata-key-'+id).value.trim()]))};}
function metadataSettingsChanged(){const now=readMetadataSettings(),was=state.metadataSettings||{};return now.covers!==(was.covers!==false)||now.allShops!==(was.allShops!==false)||now.amazonDomain!==(was.amazonDomain||'com')||JSON.stringify(now.keys)!==JSON.stringify(Object.fromEntries(KEY_SOURCES.map(([id])=>[id,was.keys?.[id]||''])));}
async function saveLibrarySettings(){
  settingsDraftDefaultLayout=$('default-reading-layout').value;settingsDraftMangaLayout=$('default-manga-layout').value;
  if(colours){const locked=[$('library-settings-save'),$('library-settings-cancel'),$('library-settings-close')].filter(Boolean);for(const button of locked)button.disabled=true;$('library-settings-save').textContent='Saving…';let kept=false;try{kept=await saveColours();}finally{for(const button of locked)button.disabled=false;$('library-settings-save').textContent='Save';}if(!kept||!$('library-settings-backdrop').classList.contains('open'))return;}
  if(metadataSettingsChanged()){try{const done=await request('/api/settings/metadata',{method:'PUT',body:JSON.stringify(readMetadataSettings())});state.metadataSettings=done.metadataSettings;toast(describeKeys(state.metadataSettings.keys)||'Metadata settings saved.');}catch(error){toast(error.message);}}
  const startupWanted=$('start-on-login').checked;
  if(startupWanted!==!!state.startOnLogin){try{const done=await request('/api/settings/startup',{method:'PUT',body:JSON.stringify({enabled:startupWanted})});state.startOnLogin=!!done.startOnLogin;toast(startupWanted?(done.applied===false?'Start Leaf on Startup is saved, but Windows did not take the entry'+(done.reason?': '+done.reason:'.'):'Leaf will start when Windows starts.'):'Leaf will no longer start with Windows.');}catch(error){toast(error.message);}}
  const trayWanted=$('minimize-to-tray').checked,trayChanged=trayWanted!==!!state.minimizeToTray;
  if(!trayChanged&&JSON.stringify(settingsDraftLibraryPaths)===JSON.stringify(state.libraryPaths)&&JSON.stringify(settingsDraftLibraryNames)===JSON.stringify(Object.fromEntries(state.libraryPaths.map(folder=>[folder,state.libraryFolderNames[folder]||pathName(folder)])))&&settingsDraftDefaultLayout===state.defaultReadingLayout&&settingsDraftMangaLayout===state.defaultMangaLayout){cancelLibrarySettings();return;}
  const save=$('library-settings-save'),cancel=$('library-settings-cancel');save.disabled=true;cancel.disabled=true;save.textContent='Saving…';
  let trayWarning='';
  try{
  if(trayChanged){const done=await request('/api/settings/tray',{method:'PUT',body:JSON.stringify({enabled:trayWanted})});state.minimizeToTray=!!done.minimizeToTray;syncQuitButton();if(trayWanted&&!done.trayWorks){trayWarning='The system tray is not available on this computer, so closing the window will still exit Leaf.';toast(trayWarning);}else if(!settingsDraftChangesLibrary())toast(trayWanted?'Minimize to Tray is on: closing the window leaves Leaf running in the tray.':'Minimize to Tray is off.');}
  if(!settingsDraftChangesLibrary()){cancelLibrarySettings();return;}
  const names=Object.fromEntries(settingsDraftLibraryPaths.map(folder=>[folder,settingsDraftLibraryNames[folder]||pathName(folder)]));const data=await request('/api/settings/library',{method:'PUT',body:JSON.stringify({libraryPaths:settingsDraftLibraryPaths,libraryNames:names,defaultReadingLayout:settingsDraftDefaultLayout,defaultMangaLayout:settingsDraftMangaLayout})});applyLibraryState(data);state.view='Home';state.query='';$('search').value='';render();updateCoverProgress();coverSweep();cancelLibrarySettings();toast('Library folders saved. Files remain on your computer.'+(trayWarning?' '+trayWarning:''));}
  catch(error){toast(error.message);}
  finally{save.disabled=false;cancel.disabled=false;save.textContent='Save';}
}
function applySavedDuplicates(data){if(!Array.isArray(data.duplicates))return;const groups=data.duplicates.map(group=>({title:group.title,books:(group.books||[]).map(id=>state.books.find(book=>book.id===id)).filter(Boolean)})).filter(group=>group.books.length>=2);state.duplicateGroups=groups;state.duplicateIds=new Set(groups.flatMap(group=>group.books.map(book=>book.id)));duplicateSignature=JSON.stringify(data.duplicates.map(group=>(group.books||[]).map(String)));}   /* (the ids as they were saved: a group that lost a book since differs from the groups of today, and the saved list is written again) */
function applyLibraryState(data){state.libraryPath=data.libraryPath||'';state.libraryPaths=data.libraryPaths||[];state.libraryNames=data.libraryNames||{};state.libraryDefaultLayouts=data.libraryDefaultLayouts||{};state.defaultReadingLayout=data.defaultReadingLayout||state.defaultReadingLayout;state.defaultMangaLayout=data.defaultMangaLayout||state.defaultMangaLayout;state.cacheTrashCount=data.cacheTrashCount||0;state.libraryFolderNames=data.libraryFolderNames||{};state.libraryRoots=data.libraryRoots||[];state.hostLibraryRoots=data.hostLibraryRoots||[];state.folderCoverUrls=data.folderCoverUrls||{};if(Array.isArray(data.splitCollections))state.splitCollections=new Set(data.splitCollections);state.libraryName=data.libraryName||'';state.libraryLabel=data.libraryLabel||'';state.hostConnection=data.hostConnection||null;adoptProfiles(data);if(data.metadataSettings)state.metadataSettings=data.metadataSettings;if(data.appVersion!==undefined){state.appVersion=data.appVersion||'';}if(data.hostCovers)state.hostCovers=data.hostCovers;if(data.minimizeToTray!==undefined){state.minimizeToTray=!!data.minimizeToTray;state.startOnLogin=!!data.startOnLogin;syncQuitButton();}state.books=data.books||[];releaseCoverRetries(state.books);if(Array.isArray(data.userCollections))state.userCollections=data.userCollections;state.favorites=new Set(state.books.filter(book=>book.favorite).map(book=>book.id));if(Array.isArray(data.favoriteCollections))state.favoriteCollections=adoptFavoriteCollections(data.favoriteCollections);if(!adoptSavedFilterCache(data.filterCache))buildFilterCache();requestCountsForFilters();scheduleDuplicateRefresh();}
// Settings > Application: the local language model for summaries. Its state is read from the main process (the file is
// there or not; a download is under way), and read again every second while a download runs and the dialog is open.
let modelPollTimer=0,modelStatus=null;
const formatGb=bytes=>bytes>=1024**3?(bytes/1024**3).toFixed(2)+' GB':Math.round(bytes/1024**2)+' MB';
function stopModelPolling(){clearTimeout(modelPollTimer);modelPollTimer=0;}
async function refreshModelStatus(){stopModelPolling();if(!isLocalApp){$('settings-model').hidden=true;return;}$('settings-model').hidden=false;try{modelStatus=await request('/api/model/status');}catch(error){modelStatus=null;$('settings-model-status').textContent='The model status could not be read: '+(error?.message||'unknown error');$('settings-model-status').classList.add('error');return;}renderModelStatus();if(modelStatus.downloading&&$('library-settings-backdrop').classList.contains('open'))modelPollTimer=setTimeout(refreshModelStatus,1000);}
function renderModelStatus(){const status=modelStatus,line=$('settings-model-status'),bar=$('settings-model-progress');if(!status)return;$('settings-model-name').textContent=status.model?.name||'the local language model';$('settings-model-size').textContent=status.model?.about||'about 1.1 GB';line.classList.remove('error');
  if(status.downloading){const {received,total,percent}=status.downloading;line.textContent='Downloading… '+formatGb(received)+(total?' of '+formatGb(total)+' ('+percent+'%)':'');bar.hidden=false;$('settings-model-bar').style.width=(percent||0)+'%';}
  else if(status.downloaded){line.textContent='Downloaded ('+formatGb(status.bytes)+' on disk). Summaries use it, on this computer'+(status.loaded?'; it is loaded in memory right now, on '+(status.engine&&status.engine!=='cpu'?'the graphics card ('+status.engine.toUpperCase()+')':'the processor'):status.gpuWanted===false?'; on the processor (the graphics card is not used, see the top of this tab)':'; on the graphics card when the computer has one, else on the processor')+'.';bar.hidden=true;}
  else{line.textContent=status.downloadError?'The download did not finish: '+status.downloadError+' Click Download to try again (it resumes where it stopped).':'Not downloaded. Summaries pick the key sentences of the text until it is.';if(status.downloadError)line.classList.add('error');bar.hidden=true;}
  $('model-download').hidden=Boolean(status.downloading||status.downloaded);$('model-cancel').hidden=!status.downloading;$('model-delete').hidden=!status.downloaded||Boolean(status.downloading);$('model-delete').disabled=Boolean(status.busy);$('model-delete').title=status.busy?'A summary is being made with the model right now.':'';}
async function downloadModel(){const button=$('model-download');button.disabled=true;try{modelStatus=await request('/api/model/download',{method:'POST',body:'{}'});renderModelStatus();toast('Downloading the local language model ('+(modelStatus.model?.about||'about 1.1 GB')+'). You can keep using Leaf meanwhile.');modelPollTimer=setTimeout(refreshModelStatus,1000);}catch(error){toast('The download could not start: '+(error?.message||'unknown error'));}finally{button.disabled=false;}}
async function cancelModelDownload(){try{modelStatus=await request('/api/model/download/cancel',{method:'POST',body:'{}'});}catch{}await refreshModelStatus();}
async function deleteModel(){const button=$('model-delete');if(button.dataset.confirm!=='1'){button.dataset.confirm='1';button.textContent='Click Again to Delete the Model';clearTimeout(Number(button.dataset.timer));button.dataset.timer=String(setTimeout(()=>{button.dataset.confirm='';button.textContent='Delete Local Language Model';},5000));return;}
  clearTimeout(Number(button.dataset.timer));button.dataset.confirm='';button.textContent='Delete Local Language Model';button.disabled=true;try{modelStatus=await request('/api/model',{method:'DELETE'});renderModelStatus();toast('The local language model was deleted. Summaries pick the key sentences of the text again.');}catch(error){toast('The model could not be deleted: '+(error?.message||'unknown error'));}finally{button.disabled=false;}}
// Settings > Application: the voices of the voice reader (the Piper engine and two voices), downloaded, chosen and deleted here.
let voicesPollTimer=0,voicesStatus=null;
function stopVoicesPolling(){clearTimeout(voicesPollTimer);voicesPollTimer=0;}
async function refreshVoicesStatus(){stopVoicesPolling();if(!isLocalApp){$('settings-voices').hidden=true;return;}$('settings-voices').hidden=false;try{voicesStatus=await request('/api/voice/status');}catch(error){voicesStatus=null;$('settings-voices-status').textContent='The voices could not be looked up: '+(error?.message||'unknown error');$('settings-voices-status').classList.add('error');return;}renderVoicesStatus();if(voicesStatus.downloading&&$('library-settings-backdrop').classList.contains('open'))voicesPollTimer=setTimeout(refreshVoicesStatus,1000);}
function renderVoicesStatus(){const status=voicesStatus,line=$('settings-voices-status'),bar=$('settings-voices-progress');if(!status)return;line.classList.remove('error');const names=status.voices.filter(voice=>voice.downloaded).map(voice=>voice.name);
  if(status.downloading){const d=status.downloading,what=d.step==='runtime'?'the speech engine':'the voice '+(status.voices.find(voice=>voice.id===d.step)?.name||d.step);line.textContent='Downloading '+what+' ('+(d.done+1)+' of '+d.of+')… '+formatGb(d.received)+(d.total?' of '+formatGb(d.total)+' ('+d.percent+'%)':'');bar.hidden=false;$('settings-voices-bar').style.width=(d.percent||0)+'%';}
  else if(status.ready){line.textContent='Downloaded: the speech engine and the voice'+(names.length>1?'s ':' ')+names.join(' and ')+' ('+formatGb(status.bytes)+' on disk). The voice reader uses them, on this computer.';bar.hidden=true;}
  else{line.textContent=status.downloadError?'The download did not finish: '+status.downloadError+' Click Download Voices to try again (it resumes where it stopped).':'Not downloaded. The voice reader uses the voices of this computer until they are.';if(status.downloadError)line.classList.add('error');bar.hidden=true;}
  $('voices-download').hidden=Boolean(status.downloading||status.ready);$('voices-cancel').hidden=!status.downloading;$('voices-delete').hidden=!(status.ready||status.runtime?.downloaded||status.voices.some(voice=>voice.downloaded))||Boolean(status.downloading);
  const select=$('voice-select');for(const option of select.options){const voice=status.voices.find(item=>item.id===option.value);option.disabled=Boolean(voice&&!voice.downloaded&&status.ready);}select.value=status.settings?.voice||select.options[0].value;$('voice-rate').value=String(status.settings?.rate||1);select.disabled=!status.ready;}
async function downloadVoices(){const button=$('voices-download');button.disabled=true;try{voicesStatus=await request('/api/voice/download',{method:'POST',body:'{}'});renderVoicesStatus();toast('Downloading the speech engine and the voices (about 150 MB). You can keep using Leaf meanwhile.');voicesPollTimer=setTimeout(refreshVoicesStatus,1000);}catch(error){toast('The download could not start: '+(error?.message||'unknown error'));}finally{button.disabled=false;}}
// The colorization model (1.8.82): a file the person chooses; its state is shown here.
let colorizerStatus=null;
async function refreshColorizerStatus(){if(!isLocalApp){$('settings-colorizer').hidden=true;return;}$('settings-colorizer').hidden=false;try{colorizerStatus=await request('/api/colorizer/status');}catch(error){colorizerStatus=null;$('settings-colorizer-status').textContent='The model status could not be read: '+(error?.message||'unknown error');$('settings-colorizer-status').classList.add('error');return;}renderColorizerStatus();}
function renderColorizerStatus(){const status=colorizerStatus,line=$('settings-colorizer-status');if(!status)return;line.classList.remove('error');
  if(status.installed)line.textContent=(status.builtin?'The built-in model':'Your chosen model')+' ('+(status.modelBytes/1e6).toFixed(0)+' MB'+(status.denoiser?', with the denoiser':'')+'). '+(status.engine?'Pages are painted on the '+(status.engine==='gpu'?'graphics card (DirectML)':'processor')+'.':'Black-and-white comics are colored as they are read.')+(status.error?' Last problem: '+status.error:'');
  else line.textContent=status.error?'No model. '+status.error:'No model: choose manga-colorizer.onnx (and, if you have it, manga-denoiser.onnx) with the button below. Until then black-and-white comics are shown as they are.';
  if(status.error)line.classList.add('error');$('colorizer-delete').hidden=!(status.installed&&!status.builtin);}
async function chooseColorizerModel(){const button=$('colorizer-choose');button.disabled=true;try{colorizerStatus=await request('/api/colorizer/choose',{method:'POST',body:'{}'});renderColorizerStatus();}catch(error){toast(error?.message||'The model could not be installed.');}finally{button.disabled=false;}}
async function deleteColorizerModel(){const button=$('colorizer-delete');if(button.dataset.confirm!=='1'){button.dataset.confirm='1';button.textContent='Click Again to Go Back to the Built-In Model';setTimeout(()=>{button.dataset.confirm='';button.textContent='Use the Built-In Model';},4000);return;}button.dataset.confirm='';button.textContent='Use the Built-In Model';try{colorizerStatus=await request('/api/colorizer/model',{method:'DELETE'});renderColorizerStatus();}catch(error){toast(error?.message||'The model could not be removed.');}}
async function cancelVoicesDownload(){try{voicesStatus=await request('/api/voice/download/cancel',{method:'POST',body:'{}'});}catch{}await refreshVoicesStatus();}
async function deleteVoices(){const button=$('voices-delete');if(button.dataset.confirm!=='1'){button.dataset.confirm='1';button.textContent='Click Again to Delete the Voices';clearTimeout(Number(button.dataset.timer));button.dataset.timer=String(setTimeout(()=>{button.dataset.confirm='';button.textContent='Delete Voices';},5000));return;}
  clearTimeout(Number(button.dataset.timer));button.dataset.confirm='';button.textContent='Delete Voices';button.disabled=true;try{voicesStatus=await request('/api/voice',{method:'DELETE'});renderVoicesStatus();toast('The voices were deleted. The voice reader uses the voices of this computer again.');}catch(error){toast('The voices could not be deleted: '+(error?.message||'unknown error'));}finally{button.disabled=false;}}
async function saveVoiceSettings(){try{voicesStatus=await request('/api/voice/settings',{method:'PUT',body:JSON.stringify({voice:$('voice-select').value,rate:Number($('voice-rate').value)})});renderVoicesStatus();}catch(error){toast('The voice settings could not be saved: '+(error?.message||'unknown error'));}}
// Settings > Metadata > "Delete all Metadata": asked first, in the pop-up that sits over Settings; the main process then sets every book back to what its file says (the host and the other profiles follow).
async function deleteAllMetadata(){
  if(!isLocalApp)return;
  if(metadataBusy()){toast('A search for metadata is running. Cancel it first.');return;}
  let result=null;
  const asked=await openCollectionDialog({eyebrow:'Metadata',title:'Delete all metadata?',text:'The details of every book are deleted: the title and author go back to what the file says, and the summary, publisher, release date, genres, ISBN, ratings and the covers you chose or the catalogs gave are removed. Books downloaded from a shared library lose their details on the host as well. Reading progress, annotations, favorites and collections stay. This cannot be undone.',confirm:'Delete All Metadata',input:false,danger:true,submit:async()=>{try{result=await request('/api/metadata/delete',{method:'POST',body:'{}'});return null;}catch(error){return error?.message||'The details could not be deleted.';}}});
  if(!asked)return;
  await refreshBooksQuietly();
  toast('Deleted the metadata of '+(result?.books||0)+((result?.books||0)===1?' book.':' books.'));
}
// Settings > Application > "Search for an update": GitHub is asked for the newest release (the address is kept after the first search); a newer one is offered in a pop-up over Settings. Yes downloads it, with the progress here, and Leaf
// closes and opens again by itself once the installer has replaced it; No leaves things as they were.
let updatePollTimer=0,updateBusy=false;
function setUpdateStatus(text,bad=false){const line=$('settings-update-status');line.textContent=text;line.classList.toggle('error',bad);}
function fillUpdateSettings(){
  const block=$('settings-update');block.hidden=!isLocalApp;if(!isLocalApp)return;
  if(updateBusy)return;
  setUpdateStatus('You have version '+(state.appVersion||'?')+'.');
  request('/api/update/status').then(status=>{if(status.phase==='downloading'||status.phase==='installing'){updateBusy=true;$('update-check').disabled=true;pollUpdate();}}).catch(()=>{});
}
async function searchForUpdate(){
  if(!isLocalApp||updateBusy)return;
  const button=$('update-check'),release=()=>{updateBusy=false;button.disabled=false;};
  updateBusy=true;button.disabled=true;setUpdateStatus('Looking for an update on GitHub…');
  let result;
  try{result=await request('/api/update/check',{method:'POST',body:'{}'});}
  catch(error){setUpdateStatus(error?.message||'The update could not be looked for.',true);release();return;}
  if(result.status!=='newer'){setUpdateStatus(result.message||'There is nothing to update.',result.status==='error');release();return;}
  setUpdateStatus('Version '+result.latest+' is available. You have version '+result.current+'.');
  const yes=await openCollectionDialog({eyebrow:'Update',title:'Do you want to download version '+result.latest+'?',text:'You have version '+result.current+'. Leaf downloads the new version, replaces this one, and opens again by itself.',confirm:'Yes',cancelLabel:'No',input:false,submit:async()=>{try{await request('/api/update/download',{method:'POST',body:'{}'});return null;}catch(error){return error?.message||'The download could not start.';}}});
  if(!yes){release();return;}
  pollUpdate();
}
async function pollUpdate(){
  clearTimeout(updatePollTimer);
  let status;try{status=await request('/api/update/status');}catch{updatePollTimer=setTimeout(pollUpdate,1500);return;}
  renderUpdateDialog(status);
  const box=$('settings-update-progress'),cancel=$('update-cancel');
  if(status.phase==='downloading'){
    const percent=status.total?Math.min(100,Math.floor(status.received/status.total*100)):0;
    box.hidden=false;cancel.hidden=false;$('settings-update-bar').style.width=percent+'%';
    setUpdateStatus('Downloading version '+status.latest+'… '+(status.total?percent+'% ('+formatGb(status.received)+' of '+formatGb(status.total)+')':formatGb(status.received)));
    updatePollTimer=setTimeout(pollUpdate,700);return;
  }
  box.hidden=true;cancel.hidden=true;
  if(status.phase==='installing'){setUpdateStatus('Installing version '+status.latest+'. Leaf closes now and opens again by itself in a minute or so.');updatePollTimer=setTimeout(pollUpdate,1500);return;}
  updateBusy=false;$('update-check').disabled=false;
  setUpdateStatus(status.message||('You have version '+(status.current||state.appVersion)+'.'),status.phase==='failed');
}
async function cancelUpdateDownload(){try{await request('/api/update/cancel',{method:'POST',body:'{}'});}catch{}pollUpdate();}
// The pop-up that follows an update from the Yes to the end (update-progress.js says what it shows at each stage): the download with its real percentage, the install, and, in the Leaf that opens afterwards, how it went. It stays until the update is over;
// only Cancel download (while downloading) and the button at the end close it.
let updateDialogMode='';
function renderUpdateDialog(status){
  const view=describeUpdate(status,formatGb),backdrop=$('update-backdrop');
  if(!view){if(updateDialogMode){backdrop.classList.remove('open');updateDialogMode='';}return;}
  const changed=view.mode!==updateDialogMode;updateDialogMode=view.mode;
  $('update-eyebrow').textContent=view.eyebrow;$('update-heading').textContent=view.heading;$('update-text').textContent=view.text;$('update-detail').textContent=view.detail;
  const track=$('update-track'),bar=$('update-bar');track.hidden=view.bar==='none';track.classList.toggle('busy',view.bar==='busy');bar.style.width=view.bar==='percent'?view.percent+'%':'';
  if(view.bar==='percent')track.setAttribute('aria-valuenow',String(view.percent));else track.removeAttribute('aria-valuenow');
  $('update-steps').replaceChildren(...view.steps.map(step=>{const item=document.createElement('li');item.className=step.state;item.textContent=step.label;if(step.state==='active')item.setAttribute('aria-current','step');return item;}));
  const cancel=$('update-dialog-cancel'),ok=$('update-dialog-ok');cancel.hidden=view.action!=='cancel';ok.hidden=view.action!=='close';ok.textContent=view.okLabel||'OK';
  backdrop.classList.add('open');
  if(changed)(view.action==='cancel'?cancel:view.action==='close'?ok:$('update-dialog')).focus({preventScroll:true});
}
function closeUpdateDialog(){
  const mode=updateDialogMode;$('update-backdrop').classList.remove('open');updateDialogMode='';
  if(mode==='done'||mode==='unfinished')request('/api/update/ack',{method:'POST',body:'{}'}).catch(()=>{});
}
document.addEventListener('keydown',event=>{
  if(!updateDialogMode||document.body.classList.contains('reader-open'))return;
  if(event.key==='Escape'){event.preventDefault();event.stopPropagation();if(updateDialogMode!=='downloading'&&updateDialogMode!=='installing')closeUpdateDialog();}
  else if(event.key==='Tab'){event.preventDefault();event.stopPropagation();const buttons=[$('update-dialog-cancel'),$('update-dialog-ok')].filter(button=>!button.hidden);(buttons[0]||$('update-dialog')).focus({preventScroll:true});}
},true);
// When Leaf's window is opened or loaded again while an update is being downloaded or installed, the pop-up comes back; and the Leaf that opens after an update says how it went.
async function resumeUpdateDialog(){
  if(!isLocalApp)return;if(workerMode)return;   // (the hidden worker window has no dialogs)
  let status;try{status=await request('/api/update/status');}catch{return;}
  if(status.phase==='downloading'||status.phase==='installing'){updateBusy=true;$('update-check').disabled=true;pollUpdate();}
  else if(status.outcome)renderUpdateDialog(status);
}
async function emptyCacheTrash(){if(!state.cacheTrashCount){toast('There are no deleted-library caches to clear.');return;}const button=$('empty-cache-trash');button.disabled=true;try{const result=await request('/api/settings/cache-trash/empty',{method:'POST',body:'{}'});state.cacheTrashCount=0;$('cache-trash-count').textContent='0 cached items';toast('Removed '+result.removed+' cached items.');}catch(error){toast(error.message);}finally{button.disabled=false;}}
const coverAttempts=new Set(),coverCompletedIds=new Set(),coverFailures=new Set(),coverFailureReasons=new Map();let coverSweepPromise=null;
// Cancel on the cover bar (cover-stop.js): the books the scan was stopped for are left alone until Scan library or the next start.
const coverStop=createCoverStop();
// A cover that was chosen was taken away (on the host, or on another profile's copy): the book is without a cover picture and its cover stamp moved, so the first page's cover is made again, whatever happened before in this session.
// A book that leaves the library and comes back under the same id (a downloaded copy is removed and downloaded again: the same file name in the same folder) is a new book: what this session tried and found for the old one is not known for it, so its cover is made again. The time it was added tells.
const coverStampSeen=new Map(),coverAddedSeen=new Map();
function releaseCoverRetries(books){for(const book of books){if(book.remote)continue;const seen=coverStampSeen.get(book.id),added=coverAddedSeen.get(book.id),stamp=book.coverStamp||0,when=book.addedAt||0;if(!book.coverGenerated&&((seen!==undefined&&seen!==stamp)||(added!==undefined&&added!==when))){coverAttempts.delete(book.id);coverCompletedIds.delete(book.id);coverFailures.delete(book.id);coverFailureReasons.delete(book.id);}coverStampSeen.set(book.id,stamp);coverAddedSeen.set(book.id,when);}}
// The covers of a shared library come to this computer by themselves (main process, host-covers.cjs); while that goes on, the bar at the foot shows how far it is.
function showHostCoverProgress(panel){const covers=state.hostCovers,percent=covers.total?Math.round(covers.done/covers.total*100):0;panel.hidden=false;$('cover-progress-label').textContent='Downloading covers from '+(state.hostConnection?.name||'the shared library');$('cover-progress-count').textContent=covers.done+' / '+covers.total;$('cover-progress-fill').style.width=percent+'%';$('cover-progress-track').setAttribute('aria-valuenow',String(percent));const log=$('cover-progress-log');if(log)log.hidden=true;showCoverCancel(covers.running?(covers.halted?'stopping':'cancel'):'none',true);}
let hostCoversBusy=false;
async function refreshHostCovers(){
  if(!isLocalApp||hostCoversBusy)return;
  if(state.hostConnection?.status!=='connected'){if(state.hostCovers?.running){state.hostCovers={...state.hostCovers,running:false};updateCoverProgress();}return;}
  hostCoversBusy=true;
  try{const status=await request('/api/host-covers'),before=state.hostCovers;state.hostCovers=status;if(!before||before.running!==status.running||before.done!==status.done||before.total!==status.total||before.halted!==status.halted)updateCoverProgress();}
  catch{}
  finally{hostCoversBusy=false;}
}
if(isLocalApp)setInterval(refreshHostCovers,2500);
function updateCoverProgress(){
  const panel=$('cover-progress-panel');if(!panel)return;const hosted=isLocalApp&&!!state.hostCovers?.running&&state.hostCovers.done<state.hostCovers.total&&state.books.some(book=>book.remote);if(!isLocalApp||!state.books.some(book=>!book.remote)){if(hosted)showHostCoverProgress(panel);else panel.hidden=true;return;}panel.hidden=false;
  const ownBooks=state.books.filter(book=>!book.remote),activeIds=new Set(ownBooks.map(book=>book.id)),generatedIds=new Set(ownBooks.filter(book=>book.coverGenerated).map(book=>book.id)),generated=generatedIds.size,completedElsewhere=[...coverCompletedIds].filter(id=>activeIds.has(id)&&!generatedIds.has(id)).length,total=ownBooks.length,completed=Math.min(total,generated+completedElsewhere),failures=[...coverFailures].filter(id=>activeIds.has(id)&&!generatedIds.has(id)).length,percent=total?Math.round(completed/total*100):0,left=ownBooks.filter(book=>!generatedIds.has(book.id)&&!coverCompletedIds.has(book.id)&&coverStop.isLeft(book)).length,bar=coverBarState({total,completed,failures,left,sweeping:!!coverSweepPromise,stopping:coverStop.stopping});
  // The bar is only shown while covers are being found, or when some could not be made; a fully scanned library needs no bar (nor does one whose scan was stopped, when every book it did not finish was left alone).
  panel.hidden=bar.hidden;if(panel.hidden&&hosted){showHostCoverProgress(panel);return;}
  $('cover-progress-label').textContent=bar.label;let logButton=$('cover-progress-log');if(!logButton){logButton=document.createElement('button');logButton.id='cover-progress-log';logButton.type='button';logButton.className='cover-progress-log';logButton.textContent='View Log';logButton.title='Open the cover scan log, which lists every book without a cover and why.';logButton.onclick=()=>window.leaf?.openCoverLog?.();$('cover-progress-label').after(logButton);}logButton.hidden=!(bar.log&&window.leaf?.openCoverLog);$('cover-progress-count').textContent=completed+' / '+total;$('cover-progress-fill').style.width=percent+'%';$('cover-progress-track').setAttribute('aria-valuenow',String(percent));showCoverCancel(bar.cancel,false);
}
// The Cancel at the right end of the cover bar (1.8.74): shown while a scan runs (or, when the bar is the one for the covers of a shared library, while those are coming in); "Stopping…" while the covers in hand finish.
function showCoverCancel(mode,host){
  const button=$('cover-cancel');if(!button)return;const what=host?'Downloading Covers From the Shared Library':'the Cover Scan';
  button.hidden=mode==='none';button.disabled=mode==='stopping';button.textContent=mode==='stopping'?'Stopping…':'Cancel';
  button.title=mode==='stopping'?'Stopping: what is being done now finishes first':'Cancel '+what+': the covers already '+(host?'downloaded':'made')+' are kept';button.setAttribute('aria-label',mode==='stopping'?'Stopping '+what:'Cancel '+what);
}
async function cancelCoverScan(){
  if(!isLocalApp)return;
  if(coverSweepPromise){if(!coverStop.stopping)stopCoverScan();return;}
  const covers=state.hostCovers;
  if(covers?.running&&!covers.halted){try{state.hostCovers=await request('/api/host-covers/cancel',{method:'POST',body:'{}'});updateCoverProgress();toast('Stopped downloading covers from '+(state.hostConnection?.name||'the shared library')+': the covers already downloaded are kept.');}catch(error){toast(error.message);}}
}
function stopCoverScan(){coverStop.stop(state.books.filter(book=>!book.remote&&!book.coverGenerated&&!coverCompletedIds.has(book.id)));updateCoverProgress();}
// The scan has ended: after a Cancel the bar goes, and the person is told what is kept; when Scan library was pressed meanwhile, it starts again.
function coverBarNow(){updateCoverProgress();}
function settleCoverStop(){
  const wasStopping=coverStop.stopping,restart=coverStop.settled();
  if(restart){void coverSweep();return;}
  updateCoverProgress();
  const pending=state.books.some(book=>!book.remote&&!book.audio&&!book.coverGenerated&&!coverAttempts.has(book.id)&&!coverStop.isLeft(book));
  if(wasStopping){const left=state.books.filter(book=>!book.remote&&!book.coverGenerated&&!coverCompletedIds.has(book.id)&&coverStop.isLeft(book)).length;toast(left?'Cover scan stopped: the covers made so far are kept. Scan Library goes on with the other '+left+(left===1?' book.':' books.'):'The cover scan had just finished.');}
  if(pending)void coverSweep();
}
// The cards show the covers that came in: all the covers of a short while are put on the cards in one pass over them (a card list is long, and a library of thousands of books gets a cover every few milliseconds).
function updateGeneratedCovers(books){
  if(!books.length)return;const byId=new Map(books.map(book=>[book.id,book]));
  for(const card of document.querySelectorAll('.book-card[data-id]')){const book=byId.get(card.dataset.id);if(!book)continue;const cover=card.querySelector('.book-cover');if(cover){cover.querySelectorAll(':scope > .cover-art').forEach(image=>image.remove());cover.classList.remove('has-cover');setCover(cover,book,true);}}
  for(const card of document.querySelectorAll('.folder-card[data-folder]')){if(card.querySelector('.folder-custom-cover'))continue;const first=booksInside(card.dataset.folder)[0],book=first&&byId.get(first.id);if(book){const cover=card.querySelector('.folder-card-cover');if(cover){cover.replaceChildren();cover.classList.remove('has-cover');setCover(cover,book,true);}}}
  for(const card of document.querySelectorAll('.user-collection-card[data-collection]')){const collection=findCollection(state.userCollections,card.dataset.collection);if(collection&&books.some(book=>collectionHas(collection,book.id)))card.replaceWith(makeUserCollectionCard(collection));}   // (a poster shows the covers of its books)
}
const coverRefreshWaiting=new Map();let coverRefreshTimer=0;
function queueCoverRefresh(updated){if(updated)coverRefreshWaiting.set(updated.id,updated);if(!coverRefreshTimer)coverRefreshTimer=setTimeout(flushCoverRefresh,150);}
function flushCoverRefresh(){clearTimeout(coverRefreshTimer);coverRefreshTimer=0;const books=[...coverRefreshWaiting.values()];coverRefreshWaiting.clear();updateCoverProgress();updateGeneratedCovers(books);}
// Archives and EPUBs of 64 MiB or more are covered two at a time, however many cores there are: the library reads most archives a page at a time, but one it cannot read in pieces (and an EPUB) is brought into this window whole and holds as much memory as the file is big while its cover is made, and which ones those are is not known beforehand.
const WHOLE_FILE_COVER_FORMATS=new Set(['CBR','CBZ','ZIP','RAR','RAR5','7Z','EPUB','KEPUB']),WHOLE_FILE_COVER_BYTES=64*1024*1024;let wholeFileCovers=0;const wholeFileCoversWaiting=[];
function coverSlot(book){
  if(!WHOLE_FILE_COVER_FORMATS.has(String(book.format||'').toUpperCase())||!(Number(book.bytes)>=WHOLE_FILE_COVER_BYTES))return Promise.resolve(()=>{});
  return new Promise(resolve=>{const grant=()=>{wholeFileCovers++;let released=false;resolve(()=>{if(released)return;released=true;wholeFileCovers--;const next=wholeFileCoversWaiting.shift();if(next)next();});};if(wholeFileCovers<2)grant();else wholeFileCoversWaiting.push(grant);});
}
// The PDFs of a scan are made on the cover threads (which the processor's fastest cores are busy with) and the other books by the window and the library's readers: the two kinds are worked on at the same time, so a scan of both takes about as long as the longer of the two and not the two together.
// A PDF worker makes only PDFs (so the window side never has more than one book per core in hand: a comic's page is a big picture in memory); a worker for the other books takes a PDF when there is nothing else left. The books on the screen come first within each kind.
function coverLanes(pending,cpuCount){
  const isPdf=book=>String(book.format||'').toUpperCase()==='PDF',lists={pdf:pending.filter(isPdf),other:pending.filter(book=>!isPdf(book))},cursors={pdf:0,other:0};
  const take=lane=>{for(const name of lane==='pdf'?['pdf']:['other','pdf']){const list=lists[name];while(cursors[name]<list.length){const book=list[cursors[name]++];if(!book.coverGenerated&&!coverAttempts.has(book.id))return book;}}return null;};
  const workers=[...Array.from({length:Math.min(lists.pdf.length,coverThreadCount(cpuCount)+2)},()=>'pdf'),...Array.from({length:Math.min(lists.other.length,cpuCount)},()=>'other')];
  return {take,workers};
}
async function coverSweep(){
  if(!isLocalApp)return;if(coverSweepPromise)return coverSweepPromise;
  coverSweepPromise=(async()=>{const visible=new Set(cardsInView().map(card=>card.dataset.id));
    while(true){const pending=state.books.filter(book=>!book.remote&&!book.audio&&!book.coverGenerated&&!coverAttempts.has(book.id)&&!coverStop.isLeft(book)).sort((a,b)=>Number(visible.has(b.id))-Number(visible.has(a.id)));if(!pending.length||coverStop.stopping)break;
      const {take,workers}=coverLanes(pending,Math.max(1,Number(navigator.hardwareConcurrency)||4));
      await Promise.all(workers.map(async lane=>{for(;;){if(coverStop.stopping)break;const book=take(lane);if(!book)break;coverAttempts.add(book.id);
        const release=await coverSlot(book);if(coverStop.stopping){coverAttempts.delete(book.id);release();break;}const started=Date.now();logCoverEvent(book,'started');let stalled=false;const stallTimer=setTimeout(()=>{stalled=true;logCoverEvent(book,'stalled',Date.now()-started,'Cover extraction has taken over 45 seconds.');},45000);
        try{const data=await createFirstPageCover(book);clearTimeout(stallTimer);if(!data)throw new Error('No cover image could be extracted.');const updated=await request('/api/book/'+book.id+'/cover',{method:'PUT',body:JSON.stringify({data})});state.books=state.books.map(item=>item.id===updated.id?updated:item);coverCompletedIds.add(book.id);coverFailures.delete(book.id);logCoverEvent(book,'completed',Date.now()-started,stalled?'Finished after the stall threshold.':'');queueCoverRefresh(updated);}
        catch(error){clearTimeout(stallTimer);coverCompletedIds.add(book.id);coverFailures.add(book.id);const reason=error?.message||'Cover extraction failed.';coverFailureReasons.set(book.id,reason);console.warn('Could not generate first-page cover for '+book.filename+': '+reason);logCoverEvent(book,'failed',Date.now()-started,reason);queueCoverRefresh();}finally{release();}
      }}));
    }
    flushCoverRefresh();const activeIds=new Set(state.books.map(book=>book.id)),failedIds=[...coverFailures].filter(id=>activeIds.has(id)&&!state.books.find(book=>book.id===id)?.coverGenerated);
    if(coverAttempts.size)request('/api/cover-log',{method:'POST',body:JSON.stringify({event:'summary',scanned:[...coverAttempts].filter(id=>activeIds.has(id)).length,found:state.books.filter(book=>book.coverGenerated&&coverAttempts.has(book.id)).length,left:state.books.filter(book=>!book.remote&&!book.coverGenerated&&!coverCompletedIds.has(book.id)&&(coverStop.stopping||coverStop.isLeft(book))).length,failedIds,reasons:Object.fromEntries(failedIds.map(id=>[id,coverFailureReasons.get(id)||'']))})}).catch(()=>{});
  })().finally(()=>{coverSweepPromise=null;settleCoverStop();});coverBarNow();return coverSweepPromise;
}
function logCoverEvent(book,event,elapsedMs=0,message=''){request('/api/cover-log',{method:'POST',body:JSON.stringify({bookId:book.id,event,elapsedMs,message})}).catch(()=>{});}
// The metadata matcher runs in the main process when "Search for Metadata" is pressed. The library follows it here:
// while it works, the status bar shows which book it is on; as books are matched, the library is read again so their
// covers, authors and genres appear. Alongside, this window looks at the first page of each book being matched
// (first-page.js) and tells the main process what it saw, which settles whether that page or the catalogues' art is the cover.
let metadataWatch=null,metadataRevision=-1,examineProgress=null,lastMetadataStatus=null,examineRun=null,examineStop=false;
// Whether the search is under way in any of its parts: the matcher (running, or settling covers), or this window looking at first pages.
const metadataBusy=()=>!!(lastMetadataStatus&&(lastMetadataStatus.running||lastMetadataStatus.covers>0))||!!examineRun;
async function searchMetadata(){
  if(!isLocalApp)return;const btn=$('metadata-btn');if(btn.disabled||metadataBusy())return;btn.disabled=true;
  try{const started=await request('/api/metadata/search',{method:'POST',body:'{}'});
    if(!started.added&&!(started.covers>0)){toast(started.total?'Every book already has its details. Use "Match Details" on a book to search for it again.':'There are no books to search for.');btn.disabled=false;return;}
    toast(started.added?'Searching the catalogs for '+started.added+(started.added===1?' book…':' books…'):'Choosing the covers that a stopped search left…');renderMetadataProgress(started);metadataSweep();examineFirstPages();}
  catch(e){toast(e.message);btn.disabled=false;}
}
// The button (Settings > Metadata, bottom left) starts the search, and while the search is under way it stops it; the progress bar at the foot has a Cancel of its own.
function syncMetadataButton(status){const btn=$('metadata-btn');if(!btn)return;const busy=!!(status&&(status.running||status.covers>0))||!!examineRun,stopping=!!(status&&status.stopping)||(examineStop&&!!examineRun);btn.disabled=stopping;btn.textContent=stopping?'Stopping…':busy?'Cancel Search':'Search for Metadata';btn.classList.toggle('danger',busy&&!stopping);const wipe=$('metadata-delete');if(wipe){wipe.disabled=busy;wipe.title=busy?'Cancel the search first.':'Delete All Metadata: take the details of every book away';}btn.title=busy?'Cancel the Search: the books looked up so far keep their details':'Search for Metadata: look up every book that has no details yet in the online catalogs (Google Books, Open Library, Apple Books, Audible, Goodreads, Amazon…)';const cancel=$('metadata-cancel');if(cancel){cancel.hidden=!busy;cancel.disabled=stopping;cancel.textContent=stopping?'Stopping…':'Cancel';cancel.setAttribute('aria-label',stopping?'Stopping the Search for Details':'Cancel the Search for Details');}}
// Stops the search where it is: the matcher gives up the books it has not started (those it is on finish their look, and keep what they found), this window stops looking at first pages.
async function cancelMetadataSearch(){
  if(!isLocalApp||!metadataBusy())return;examineStop=true;
  try{const status=await request('/api/metadata/cancel',{method:'POST',body:'{}'});renderMetadataProgress(status);toast(status.running||status.stopping?'Stopping the search: the books being looked up now finish first.':'The search was stopped. What it found is kept; Search for Metadata goes on from there.');}
  catch(e){toast(e.message);}
}
async function metadataSweep() {
  if(!isLocalApp||metadataWatch)return;
  metadataWatch=(async()=>{try{for(let idle=0;idle<4;){let status;try{status=await request('/api/metadata/status');}catch{break;}const busy=status.running||status.covers>0||!!examineRun;renderMetadataProgress(status);if(status.revision!==metadataRevision){metadataRevision=status.revision;if(metadataRevision>0)await refreshBooksQuietly();}if(!busy){idle++;}else idle=0;await new Promise(resolve=>setTimeout(resolve,busy?2000:1500));}}finally{metadataWatch=null;renderMetadataProgress({running:false});}})();
}
// The books whose first page has not been looked at: after the button, the books being searched for and those whose match
// waits on it; at start-up (scope 'pending'), only the latter, so a library is never read through unasked.
const coverWaits=book=>book.metadata?.status==='matched'&&(!book.metadata.coverDecision||book.metadata.coverDecision.choice==='pending');
// How many books have their first page looked at at once: as many as there are text recognition engines to read them, and a little over, for the books that need no reading.
const examineBooksAtOnce=()=>Math.max(2,Math.min(6,poolLimit()+2));
// Archives that are read whole into memory (7z and tar comics: the library cannot read them in pieces) are examined two at a time, however many books are at hand.
const wholeFileGate={active:0,waiting:[]};
async function examineWhole(book,work){if(!/^(CB7|CBT|7Z)$/i.test(String(book.format||'')))return work();while(wholeFileGate.active>=2)await new Promise(resolve=>wholeFileGate.waiting.push(resolve));wholeFileGate.active++;try{return await work();}finally{wholeFileGate.active--;wholeFileGate.waiting.shift()?.();}}
async function examineFirstPages(scope='search'){
  if(!isLocalApp||examineRun)return examineRun;examineStop=false;
  examineRun=(async()=>{
    const pending=state.books.filter(book=>!book.remote&&!book.firstPage&&!book.customCover&&EXAMINABLE_FORMATS.has(String(book.format||'').toUpperCase())&&(coverWaits(book)||(scope==='search'&&book.metadata?.status!=='matched')));
    if(!pending.length)return;
    examineProgress={done:0,total:pending.length};let cursor=0;
    await Promise.all(Array.from({length:Math.min(examineBooksAtOnce(),pending.length)},async()=>{while(cursor<pending.length&&!examineStop){const book=pending[cursor++];
      let facts;try{facts=await examineWhole(book,()=>examineFirstPage(book));}catch(error){facts={failed:true,reason:error?.message||'The first page could not be examined.'};}
      try{const saved=await request('/api/book/'+book.id+'/first-page',{method:'PUT',body:JSON.stringify(examineStop?{...facts,settle:false}:facts)});state.books=state.books.map(item=>item.id===saved.id?{...item,firstPage:saved.firstPage,pageCount:saved.pageCount}:item);if(Number(saved.pageCount)>0)updatePageCountLabels(saved);}catch{}
      examineProgress.done++;renderMetadataProgress(lastMetadataStatus);}}));
  })().finally(()=>{examineRun=null;examineProgress=null;renderMetadataProgress(lastMetadataStatus);metadataSweep();});
  return examineRun;
}
async function refreshBooksQuietly(){try{const data=await request('/api/state');const selected=state.selected?.id;applyLibraryState(data);render();coverSweep();if(selected){const book=state.books.find(item=>item.id===selected);if(book&&$('details-backdrop').classList.contains('open'))showDetails(book);}}catch{}}
function renderMetadataProgress(status){const panel=$('metadata-progress-panel');if(!panel)return;if(status&&typeof status.running==='boolean')lastMetadataStatus=status;const current=lastMetadataStatus||{running:false},later=current.later||{total:0,done:0},firstLooksOver=!!(current.running&&current.total>0&&current.done>=current.total&&later.total>later.done);syncMetadataButton(current);const busy=!!(current.running||current.covers>0),examining=examineProgress&&examineProgress.done<examineProgress.total;if(!busy&&!examining){panel.hidden=true;return;}panel.hidden=false;
  $('metadata-progress-label').textContent=current.running?(firstLooksOver?'Adding ratings and details from the shops…':'Matching book details…')+(current.current?' '+current.current:''):current.covers>0?'Choosing covers…':'Looking at first pages…';
  $('metadata-progress-count').textContent=current.running?(firstLooksOver?later.done+' / '+later.total:current.done+' / '+current.total):examining?examineProgress.done+' / '+examineProgress.total:'';
  const percent=current.running&&current.total?Math.round((firstLooksOver?later.done/later.total:current.done/current.total)*100):examining?Math.round(examineProgress.done/examineProgress.total*100):100;$('metadata-progress-fill').style.width=percent+'%';$('metadata-progress-track').setAttribute('aria-valuenow',String(percent));}
async function showDetails(book) {
  state.selected=book; $('detail-title').textContent=book.title; $('detail-author').textContent=book.author||'Author unknown'; $('detail-status').textContent=reading(book)+' · '+book.format+' · '+formatSize(book.bytes);
  $('detail-title-input').value=book.title||''; $('detail-author-input').value=book.author||''; $('detail-isbn').value=book.isbn||''; $('detail-description').value=book.description||''; $('detail-cover').style.backgroundImage=book.coverGenerated||book.cover?'url('+coverUrl(book)+')':''; $('detail-cover').style.backgroundSize='cover';
  $('detail-genres').replaceChildren(...(book.genres||[]).slice(0,8).map(g=>{const x=document.createElement('span');x.className='tag';x.textContent=g;return x;}));
  renderDetailMetadata(book);
  for(const id of ['detail-title-input','detail-author-input','detail-isbn','detail-description'])$(id).disabled=!!book.remote;$('save-details').hidden=!!book.remote;$('identify-btn').hidden=!!book.remote;   // a host's book is changed on the host
 $('details-backdrop').classList.add('open');
}
// What the catalogues gave the book (Settings > Metadata): publisher, release date, ratings, where it was matched. "…" marks what no catalogue had.
const MISSING='…';
function formatStars(rating){if(!rating||!Number.isFinite(Number(rating.stars)))return '';const value=Math.round(Number(rating.stars)*10)/10,full=Math.max(0,Math.min(5,Math.round(value)));return '★'.repeat(full)+'☆'.repeat(5-full)+' '+value.toFixed(1);}
function renderDetailMetadata(book){
  const meta=book.metadata||{},matched=meta.status==='matched';
  $('detail-publisher').textContent=book.publisher||meta.publisher||MISSING;$('detail-released').textContent=book.releaseDate||meta.releaseDate||MISSING;
  const ratings=$('detail-ratings');ratings.replaceChildren();
  const list=Array.isArray(meta.ratings)&&meta.ratings.length?meta.ratings:[];
  if(!list.length){const none=document.createElement('span');none.className='detail-rating-none';none.textContent=MISSING;ratings.appendChild(none);}
  for(const rating of list.slice(0,5)){const row=document.createElement(rating.url?'a':'span');row.className='detail-rating'+(rating===list[0]?' detail-rating-main':'');if(rating.url){row.href=rating.url;row.target='_blank';row.rel='noopener noreferrer';}const stars=document.createElement('span');stars.className='detail-rating-stars';stars.textContent=formatStars(rating);const source=document.createElement('span');source.className='detail-rating-source';source.textContent=rating.sourceName+(rating.count?' · '+Number(rating.count).toLocaleString()+' ratings':'');row.append(stars,source);ratings.appendChild(row);}
  const line=$('detail-match');
  if(matched){const when=meta.checkedAt?new Date(meta.checkedAt).toLocaleDateString():'';const decision=meta.coverDecision||{};line.textContent='Matched to '+(meta.sourceName||'a catalog')+(meta.title&&meta.title!==book.title?' as "'+meta.title+'"':'')+(when?' on '+when:'')+(decision.choice==='online'?' · cover from '+(decision.source||meta.coverSource||'the catalogs')+(decision.reason?' ('+decision.reason+')':''):decision.choice==='local'?' · cover from the book\'s first page'+(decision.reason?' ('+decision.reason+')':''):decision.choice==='pending'?' · cover not decided yet (the first page has not been looked at)':'');line.className='metadata-help';}
  else if(meta.status==='none'){line.textContent='No catalog matched this book'+(meta.checkedAt?' (checked '+new Date(meta.checkedAt).toLocaleDateString()+')':'')+'. Details can be typed in, or searched for again with "Search for Metadata" (Settings > Metadata) or Match Details.';line.className='metadata-help';}
  else if(meta.status==='offline'){line.textContent='Not matched yet: there was no internet connection when "Search for Metadata" was pressed. Press it again when the computer is online.';line.className='metadata-help';}
  else if(meta.status==='failed'){line.textContent='Not matched yet: the catalogs did not answer the last time. Press "Search for Metadata" again, or Match Details.';line.className='metadata-help';}
  else{line.textContent='Not searched for yet. "Search for Metadata" (Settings > Metadata, bottom left) looks up every book that has no details; Match Details looks up this one.';line.className='metadata-help';}
  const button=$('match-btn');button.hidden=!!book.remote||!isLocalApp;
}
async function matchDetails(){
  if(!state.selected)return;const btn=$('match-btn');btn.disabled=true;btn.textContent='Matching…';
  try{const updated=await request('/api/book/'+state.selected.id+'/match',{method:'POST',body:'{}'});state.books=state.books.map(b=>b.id===updated.id?updated:b);state.selected=updated;showDetails(updated);render();toast(updated.metadata?.status==='matched'?'Matched to '+updated.metadata.sourceName:'No catalog matched this book.');}
  catch(e){toast(e.message);}finally{btn.disabled=false;btn.textContent='Match Details';}
}
async function identify() {
  if (!state.selected) return; const btn=$('identify-btn'); btn.disabled=true;btn.textContent='Looking Up…';
  try { const updated=await request('/api/book/'+state.selected.id+'/identify',{method:'POST',body:JSON.stringify({isbn:$('detail-isbn').value})}); state.books=state.books.map(b=>b.id===updated.id?updated:b);state.selected=updated;showDetails(updated);render();toast('Book identified · metadata saved.'); }
  catch(e){toast(e.message);} finally{btn.disabled=false;btn.textContent='Identify Book';}
}
async function saveDetails() {
  if(!state.selected)return;try{const updated=await request('/api/book/'+state.selected.id,{method:'PUT',body:JSON.stringify({title:$('detail-title-input').value,author:$('detail-author-input').value,isbn:$('detail-isbn').value,description:$('detail-description').value})});state.books=state.books.map(b=>b.id===updated.id?updated:b);state.selected=updated;render();$('details-backdrop').classList.remove('open');toast('Book details saved.');}catch(e){toast(e.message);}
}
// The book editor behind the pen on a cover (title, sort title, tags, cover picture, file location); see book-editor.js.
const bookEditor=createBookEditor({request,toast,coverUrl,
  showInFolder:isLocalApp?book=>{window.leaf?.openBookFolder?.(book.id).then(result=>{if(!result?.ok)toast(result?.error||'Could not open this book\'s folder.');}).catch(error=>toast(error.message||'Could not open this book\'s folder.'));}:null,
  onSaved:(updated,{cover})=>{
    state.books=state.books.map(item=>item.id===updated.id?updated:item);
    // A cover put back to the book's own is made again by the cover scan.
    if(cover==='reset'){coverAttempts.delete(updated.id);coverCompletedIds.delete(updated.id);coverFailures.delete(updated.id);coverStop.forget(updated.id);}
    render();updateCoverProgress();scheduleDuplicateRefresh();if(cover==='reset')void coverSweep();
  }});
function openBookEditor(id){const book=state.books.find(item=>item.id===id);if(book)bookEditor.open(book);}
// --- Sharing & connecting to other libraries ------------------------------------------------------------
let sharingPollTimer=null,sharingStatus=null;
// The connection details (home network, Windows Firewall, over the internet) are folded under the pairing PIN: the arrow right of the PIN points right when they are folded and down when they are open (the window keeps them as they were while it is drawn again).
let sharingDetailsOpen=false;
function makeDetailsToggle(details){
  const button=document.createElement('button');button.type='button';button.className='network-details-toggle';button.setAttribute('aria-controls','network-details');
  button.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m9 5.5 6.5 6.5L9 18.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const sync=()=>{button.setAttribute('aria-expanded',sharingDetailsOpen?'true':'false');const label=sharingDetailsOpen?'Hide the Connection Details':'Show the Connection Details';button.title=label;button.setAttribute('aria-label',label);details.hidden=!sharingDetailsOpen;};
  button.onclick=()=>{sharingDetailsOpen=!sharingDetailsOpen;sync();};sync();return button;
}
const sharingRow=(icon,title,text,tone='')=>{const row=document.createElement('div');row.className='sharing-row'+(tone?' is-'+tone:'');const glyph=document.createElement('span');glyph.className='sharing-icon';glyph.textContent=icon;const body=document.createElement('div');body.className='sharing-body';const head=document.createElement('div');head.className='sharing-title';head.textContent=title;const copy=document.createElement('div');copy.className='sharing-text';if(text instanceof Node)copy.appendChild(text);else copy.textContent=text;body.append(head,copy);row.append(glyph,body);return row;};
const rowAction=(row,label,handler)=>{const button=document.createElement('button');button.type='button';button.className='btn secondary small';button.textContent=label;button.onclick=async()=>{button.disabled=true;try{await handler(button);}finally{button.disabled=false;}};row.appendChild(button);return button;};
const linkWithCopy=(url,note='')=>{const wrap=document.createElement('span');const link=document.createElement('a');link.href=url;link.textContent=url;link.onclick=event=>{event.preventDefault();navigator.clipboard?.writeText(url).then(()=>toast('Address copied.')).catch(()=>{});};wrap.appendChild(link);if(note){const extra=document.createElement('span');extra.textContent=' '+note;wrap.appendChild(extra);}return wrap;};
// Words about the connection: Leaf chooses it by itself (the home network while this computer and the other one are on the same network, otherwise the internet), so there is nothing to tick.
function renderScopeCopy(){
  $('remote-connect-note').textContent='Show the books of a library shared from another computer here, next to your own. On your home network Leaf finds shared libraries by itself; from another network, enter the address and the PIN shown in that computer\'s Settings > Sharing. Leaf chooses the connection by itself: when the other computer is on your home network, everything stays on your home network and Leaf does not ask your router to open a port. A computer connects to one library at a time and reconnects by itself; its books are shown only while the connection is up. Your books are never shared with it: only your reading progress and the marked-up copies you make are sent back.';
  $('remote-address').placeholder='Address of the other computer, e.g. 192.168.1.20 or 203.0.113.4:47281';
}
function renderNetworkInfo() {
  renderScopeCopy();
  const box=$('network-info');box.replaceChildren();const status=sharingStatus,local=status?!!status.localOnly:!!state.networkLocalOnly,reason=status?.localReason||'',urls=status&&status.enabled===state.networkEnabled&&Array.isArray(status.lanUrls)?status.lanUrls:state.networkUrls;
  if(!state.networkEnabled){const msg=document.createElement('div');msg.className='muted';msg.textContent='Sharing is off. Your books are available only inside this app.';box.appendChild(msg);return;}
  const pin=document.createElement('div');pin.innerHTML='<span class="muted" style="display:block;font-size:11px;margin-bottom:4px">Pairing PIN — enter it on the other computer</span><div class="network-pin-line"><span class="network-pin">'+esc(state.networkPin||'────')+'</span></div>';box.appendChild(pin);const way=document.createElement('div');way.className='muted network-way';way.textContent=local?(reason==='host'?'Connection: your home network only for now, because this computer is connected to a library on your home network.':reason==='forced'?'Connection: your home network only (Leaf was started with LEAF_LOCAL_ONLY=1).':'Connection: your home network only for now, because a computer on your home network is connected.'):'Connection: your home network, and the internet when your router allows it.';box.appendChild(way);const details=document.createElement('div');details.id='network-details';details.className='network-details';details.hidden=!sharingDetailsOpen;pin.querySelector('.network-pin-line').appendChild(makeDetailsToggle(details));box.appendChild(details);
  // Home network
  const lan=document.createElement('div');if(!urls.length)lan.textContent='No active Wi-Fi or Ethernet address was found on this computer.';else{lan.append('Other computers on your home network find this library by themselves in their own Settings > Sharing, or can use: ');urls.forEach((url,index)=>{if(index)lan.append(' · ');lan.appendChild(linkWithCopy(url));});}
  details.appendChild(sharingRow('🏠','On Your Home Network',lan,urls.length?'good':'bad'));
  // Firewall
  if(status){const firewall=status.firewall;const row=sharingRow(firewall==='allowed'?'✓':firewall==='blocked'?'!':'?','Windows Firewall',firewall==='allowed'?'Connections to port '+status.port+' are allowed.':firewall==='blocked'?'Windows Firewall is not letting other computers reach port '+status.port+'. Allow it (Windows will ask for permission).'+(status.firewallMessage?' '+status.firewallMessage:''):'Could not check the firewall. If other computers cannot connect, allow inbound TCP port '+status.port+' in Windows Defender Firewall.',firewall==='allowed'?'good':firewall==='blocked'?'bad':'');if(firewall!=='allowed')rowAction(row,'Allow Through Firewall',async()=>{sharingStatus=await window.leaf.sharingAllowFirewall();renderNetworkInfo();toast(sharingStatus.firewall==='allowed'?'Windows Firewall now allows Leaf.':(sharingStatus.firewallMessage||'The firewall rule was not added.'));});details.appendChild(row);}
  // Internet
  if(status){const net=status.internet||{status:'off'};let row;const asking=net.status==='checking'||(net.status==='local-only'&&!local);
    if(local)row=sharingRow('🔒','Over the Internet',(reason==='forced'?'Off. Leaf was started with LEAF_LOCAL_ONLY=1, so it':(reason==='host'?'Off for now. This computer is connected to a library on your home network, so Leaf':'Off for now. A computer on your home network is connected, so Leaf'))+' does not ask your router to forward a port, does not look up your public address, and answers only devices on your home network.'+(reason==='forced'?'':' It opens the library to the internet again when no computer on your home network is connected.'));
  else if(asking)row=sharingRow('…','Over the Internet',net.status==='checking'?(net.message||'Checking your router…'):'Asking your router to forward port '+status.port+'…','busy');
    else if(net.status==='mapped'){const text=document.createElement('span');text.append('Reachable at ');text.appendChild(linkWithCopy(net.publicUrl));text.append('. '+net.message+' Give that address and the PIN to the other computer.');row=sharingRow('🌐','Over the Internet',text,'good');}
    else{const text=document.createElement('span');text.append(net.message||'Not available.');if(net.publicUrl){text.append(' Once forwarded, the address is ');text.appendChild(linkWithCopy(net.publicUrl));text.append('.');}row=sharingRow('🌐','Over the Internet',text,'bad');}
    if(!local&&!asking)rowAction(row,'Try Again',async()=>{sharingStatus=await window.leaf.sharingRetryInternet();renderNetworkInfo();});details.appendChild(row);}
}
function renderLibraryLists(){
  const status=sharingStatus,found=$('discovered-libraries');found.replaceChildren();renderHostPanel();
  const discoveredList=status?.discovered||[];
  const libraryRow=(entry,meta)=>{const row=document.createElement('div');row.className='library-row';const copy=document.createElement('div');copy.className='library-copy';const name=document.createElement('span');name.className='library-name';name.textContent=entry.name||entry.url;const detail=document.createElement('span');detail.className='library-meta';detail.textContent=meta;copy.append(name,detail);row.appendChild(copy);const use=document.createElement('button');use.type='button';use.className='btn small';use.textContent='Use';use.title='Fill in its address, then type its PIN.';use.onclick=()=>{$('remote-address').value=entry.url.replace(/^https?:\/\//,'');$('host-pin').focus();};row.appendChild(use);return row;};
  if(discoveredList.length)for(const entry of discoveredList)found.appendChild(libraryRow(entry,entry.url+' · '+entry.books+' books · found on your network'));
  else{const none=document.createElement('div');none.className='muted';none.textContent='No shared Leaf libraries found on your network right now. Turn on sharing on the other computer, or enter its address below.';found.appendChild(none);}
}
// The connection: while there is one the form is replaced by what it is and the way to end it (a computer has one host at a time; to use another it must first disconnect from this one).
function renderHostPanel(){
  const host=sharingStatus?.host||state.hostConnection,saved=!!host?.saved;
  $('host-connected').hidden=!saved;$('host-connect-form').hidden=saved;if(!saved)return;
  const words={connected:'Connected to ',offline:'Waiting for ',connecting:'Connecting to ',rejected:'Cannot sign in to ',blocked:'Not connecting to '};
  $('host-status').textContent=(words[host.status]||'')+(host.name||host.url);
  $('host-status-detail').textContent=host.status==='connected'?host.books+' books of this library are shown with yours. Only your reading progress and the marked-up copies you make are sent to it; your own books are never shared with it.'+(host.network==='home'?' It is on your home network, so the connection stays on your home network.':host.network==='internet'?' The connection goes over the internet.':'')
    :host.status==='rejected'||host.status==='blocked'?(host.message||'The connection cannot be made.')
    :host.url+' cannot be reached right now, so its books are hidden. Leaf keeps trying by itself and shows them again when the connection is back.';
}
function disconnectFromHost(){
  const host=sharingStatus?.host||state.hostConnection;if(!host?.saved)return;
  return openCollectionDialog({eyebrow:'Disconnect',title:'Disconnect from '+quoted(host.name||host.url)+'?',text:'Its books are no longer shown here, and the saved PIN is erased. Your own books are not affected, and the progress and marked-up copies already sent to it stay there. To connect again you need its address and PIN.',confirm:'Disconnect',input:false,danger:true,submit:async()=>{
    try{const result=await window.leaf.disconnectHost();sharingStatus=result;state.hostConnection=result?.host||null;state.books=state.books.filter(book=>!book.remote);renderLibraryLists();render();toast('Disconnected from '+quoted(host.name||host.url)+'.');return null;}catch(error){return error.message;}
  }});
}
async function refreshSharingStatus(query=false){if(!isLocalApp||!window.leaf?.sharingStatus)return;try{sharingStatus=query?await window.leaf.sharingRefresh():await window.leaf.sharingStatus();}catch{return;}renderNetworkInfo();renderLibraryLists();}
async function connectToLibrary(address){
  const error=$('remote-connect-error'),button=$('remote-connect');error.textContent='';
  if((sharingStatus?.host||state.hostConnection)?.saved){error.textContent='Disconnect from the library this computer is connected to before connecting to another.';return;}
  button.disabled=true;
  try{const result=await window.leaf.connectLibrary(address,$('host-pin').value);if(!result?.ok)throw new Error(result?.error||'Could not connect to that library.');$('host-pin').value='';$('remote-address').value='';toast('Connected to '+quoted(result.host?.name||'the library')+'.');await refreshSharingStatus();}
  catch(e){error.textContent=e.message;}finally{button.disabled=false;}
}
// The Sharing tab of Settings (1.9.42; it was the Sharing & settings window behind a button of the sidebar): shown, it reads the state of sharing and asks about it every three seconds, until another tab or no Settings is shown.
async function startSharing() {
  if(!isLocalApp)return;try{const data=await request('/api/state');state.networkEnabled=!!data.networkEnabled;state.networkLocalOnly=!!data.networkLocalOnly;state.networkUrls=data.networkUrls||[];state.networkPin=data.networkPin||'';$('network-enabled').checked=state.networkEnabled;renderNetworkInfo();renderLibraryLists();refreshSharingStatus(true);clearInterval(sharingPollTimer);sharingPollTimer=setInterval(()=>{if(settingsTab!=='sharing'||!$('library-settings-backdrop').classList.contains('open')){clearInterval(sharingPollTimer);return;}refreshSharingStatus();},3000);}catch(e){toast(e.message);}
}
async function toggleNetwork() {
  try{const data=await request('/api/settings/network',{method:'PUT',body:JSON.stringify({enabled:$('network-enabled').checked})});state.networkEnabled=data.networkEnabled;state.networkUrls=data.networkUrls||[];state.networkPin=data.networkPin||'';renderNetworkInfo();toast(state.networkEnabled?'Sharing is on.':'Sharing is off.');setTimeout(()=>refreshSharingStatus(),800);setTimeout(()=>refreshSharingStatus(),4000);}
  catch(e){$('network-enabled').checked=state.networkEnabled;toast(e.message);}
}
async function connectRemote() {
  const button=$('remote-login');button.disabled=true;
  try{const pin=$('remote-pin').value.normalize('NFKC').toUpperCase().replace(/[^A-Z0-9]/g,'');const response=await fetch('/api/remote/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({pin})});const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||'Could not connect.');$('remote-login-backdrop').classList.remove('open');$('remote-login-error').textContent='';await loadState();}
  catch(e){$('remote-login-error').textContent=e.message;}finally{button.disabled=false;}
}
// The pages that were shown before this one (view-history.js): the arrow at the top left of a collection or a folder goes back to the last of them. Going back is not a new page, so it does not add to them.
const viewHistory=createViewHistory();let viewGoingBack=false;
// "Open the next book of a collection" (Settings > Application, on unless it was turned off): the reader asks which book follows the one it is at the end of (collections.js nextInSeries over the books that are shown).
const NEXT_BOOK_KEY='leaf-open-next-book';
const nextBookEnabled=()=>{try{return localStorage.getItem(NEXT_BOOK_KEY)!=='0';}catch{return true;}};
const setNextBookEnabled=on=>{try{localStorage.setItem(NEXT_BOOK_KEY,on?'1':'0');}catch{}};
export function nextBookToRead(book){return nextBookEnabled()?nextInSeries(book,state.books,state.splitCollections):{book:null,last:false,name:''};}
// `shelf` carries the layout on into the folder that is opened from the folders shown (a folder card, a crumb): going down the folders stays in the folders, whatever the folder had remembered.
function setView(view,{shelf=null}={}) {if(isAllBooksBrowseVisible())captureAllBooksScrollPosition();clearTimeout(allBooksScrollSaveTimer);if(!viewGoingBack&&view!==state.view)viewHistory.push({view:state.view,shelf:isBrowseView()?state.shelf:null});state.view=view;state.query='';$('search').value='';if(isBrowseView()){restoreAllBooksFilter();if(shelf){state.shelf=validShelf(shelf);saveAllBooksShelf();}}document.querySelectorAll('.nav').forEach(n=>n.classList.toggle('active',n.dataset.view===scopeRoot(view)));render();if(isBrowseView()&&readAllBooksScrollPosition())restoreAllBooksScrollPosition();else window.scrollTo(0,0);}
document.querySelectorAll('.nav[data-view]').forEach(n=>n.addEventListener('click',()=>setView(n.dataset.view)));
// A page that is gone (a collection of yours that was deleted, a series that is no more) is passed over on the way back.
function viewStillExists(view){const page=parseSeriesView(view);if(page)return state.books.some(book=>seriesOf(book)?.key===page.key&&bookInScopeView(book,page.scope));const folder=parseFolderView(view);if(folder&&folder.scope)return state.books.some(book=>bookInScopeView(book,view));const id=collectionIdOfView(view);return id?!!findCollection(state.userCollections,id):true;}
function goBack(){const target=viewHistory.back(state.view,{exists:viewStillExists,fallback:view=>backFallback(view,isBrowseView()?state.shelf:null)});if(!target)return;viewGoingBack=true;try{setView(target.view,target.shelf?{shelf:target.shelf}:{});}finally{viewGoingBack=false;}}
$('back-btn').onclick=goBack;
$('collection-rename-btn').onclick=()=>{const collection=findCollection(state.userCollections,collectionIdOfView(state.view));if(collection)renameUserCollection(collection);};
$('collection-delete-btn').onclick=()=>{const collection=findCollection(state.userCollections,collectionIdOfView(state.view));if(collection)deleteUserCollection(collection);};
$('search').addEventListener('input',e=>{if(isAllBooksBrowseVisible())captureAllBooksScrollPosition();state.query=e.target.value;render();if(!state.query.trim()&&isBrowseView())restoreAllBooksScrollPosition();});
$('profile-btn').onclick=event=>{event.stopPropagation();toggleProfileMenu();};document.addEventListener('pointerdown',event=>{if(!event.target.closest?.('#profile-anchor'))closeProfileMenu();},true);document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!$('profile-menu').hidden){event.preventDefault();event.stopPropagation();closeProfileMenu();$('profile-btn').focus({preventScroll:true});}},true);renderProfileButton();$('filter-button').onclick=event=>{event.stopPropagation();toggleFilterMenu();};$('sort-button').onclick=event=>{event.stopPropagation();toggleSortMenu();};$('shelf-button').onclick=event=>{event.stopPropagation();toggleShelfMenu();};$('filter-clear').onclick=()=>{closeFilterMenu();clearFilters();};
// The menu stays open for the next click, so it also closes when the keyboard leaves it (Tab out of the last row), as it does for a click outside it or Esc.
{const anchor=$('filter-menu')?.parentElement;anchor?.addEventListener('focusout',event=>{if(event.relatedTarget&&!anchor.contains(event.relatedTarget))closeFilterMenu();});}
$('choose-btn').onclick=$('empty-choose').onclick=chooseLibrary; $('add-btn').onclick=addBooks; $('scan-btn').onclick=scan; $('metadata-btn').onclick=()=>{if(metadataBusy())cancelMetadataSearch();else searchMetadata();};$('metadata-delete').onclick=deleteAllMetadata;$('update-check').onclick=searchForUpdate;$('update-cancel').onclick=cancelUpdateDownload;$('update-dialog-cancel').onclick=cancelUpdateDownload;$('update-dialog-ok').onclick=closeUpdateDialog;$('open-next-book').onchange=event=>setNextBookEnabled(event.target.checked);$('animations').onchange=event=>setMotion(event.target.checked);$('metadata-cancel').onclick=cancelMetadataSearch;$('cover-cancel').onclick=cancelCoverScan; $('library-settings-btn').onclick=openLibrarySettings;
applyShelves(shelvesWanted());$('shelves').checked=shelvesOn();$('shelves').onchange=event=>{setShelves(event.target.checked);render();};   /* (2.0.12: Shelves, Settings > Customization: shelves.js; the box is in step with the page from the start, and the cards are drawn again for their new height) */
setupTitleBar();setupReaderUi();/* (2.0.7: the compact reading interface on a phone: reader-compact.js) */setupCursorHide();setupLexicon({toast,goTo:async entry=>{const book=findBookFor(entry,state.books);if(!book){toast('That book is not in your library right now, so the word cannot be shown in it.');return;}await openReader(book);await goToLexiconWord(entry);},closeOthers:()=>{closeProfileMenu();closeFilterMenu();closeSortMenu();closeShelfMenu();closeBookMenus();}});$('add-library-folder').onclick=addLibraryFolder;$('settings-add-books').onclick=addBooks;$('settings-manage-folders').onclick=()=>{$('library-folder-list').scrollIntoView({block:'nearest',behavior:'smooth'});$('add-library-folder').focus();};   /* (2.0.7: Manage Library Folders and Add Books, moved here from the top of the Home tab; the folders are the list right under them) */wireSettingsTabs();/* (2.0) Settings > Convert and Settings > PDF Tools are fetched and wired when Settings is first opened */let settingsToolsWired=null;const wireSettingsTools=()=>settingsToolsWired||(settingsToolsWired=(!$('settings-panel-convert')&&!$('settings-panel-pdftools'))?Promise.resolve():Promise.all([import('./convert-tab.js'),import('./pdf-tools-tab.js')]).then(([{wireConvertTab},{wirePdfToolsTab}])=>{wireConvertTab({request,toast,leaf:window.leaf});wirePdfToolsTab({request,toast,leaf:window.leaf,getBooks:()=>state.books,openBookId,runPageTool:async(book,kind)=>{await saveLibrarySettings();if($('library-settings-backdrop').classList.contains('open'))return;return runPageTool(book,kind,showMessage);}});if(!$('settings-tab-'+settingsTab))showSettingsTab('library');}).catch(error=>{settingsToolsWired=null;console.warn('The tools of Settings could not be loaded:',error);}));for(const button of document.querySelectorAll('[data-test-key]'))button.onclick=()=>testMetadataKey(button.dataset.testKey);for(const [id] of KEY_SOURCES)$('metadata-key-'+id).addEventListener('input',renderKeyStatuses);$('open-metadata-log').onclick=()=>window.leaf?.openMetadataLog?.();$('model-download').onclick=downloadModel;$('model-cancel').onclick=cancelModelDownload;$('model-delete').onclick=deleteModel;$('voices-download').onclick=downloadVoices;$('voices-cancel').onclick=cancelVoicesDownload;$('voices-delete').onclick=deleteVoices;$('colorizer-choose').onclick=chooseColorizerModel;$('colorizer-delete').onclick=deleteColorizerModel;$('voice-select').onchange=$('voice-rate').onchange=saveVoiceSettings;$('library-settings-save').onclick=saveLibrarySettings;$('library-settings-cancel').onclick=$('library-settings-close').onclick=cancelLibrarySettings;
colours=wireCustomizationTab({request,toast,isLocal:isLocalApp,reveal:()=>showSettingsTab('customization')});
$('library-root-settings-save').onclick=saveLibraryRootSettings;$('library-root-settings-cancel').onclick=$('library-root-settings-close').onclick=closeLibraryRootSettings;$('library-root-settings-backdrop').addEventListener('click',event=>{if(event.target===$('library-root-settings-backdrop'))closeLibraryRootSettings();});$('default-reading-layout').onchange=event=>settingsDraftDefaultLayout=event.target.value;$('default-manga-layout').onchange=event=>settingsDraftMangaLayout=event.target.value;$('empty-cache-trash').onclick=emptyCacheTrash;$('use-gpu').onchange=event=>setUseGpu(event.target.checked);$('auto-colorize').onchange=event=>setAutoColorize(event.target.checked);$('message-ok').onclick=$('message-close').onclick=closeMessage;$('message-backdrop').addEventListener('click',event=>{if(event.target===$('message-backdrop'))closeMessage();});$('open-cover-scan-log').onclick=()=>window.leaf.openCoverLog().then(error=>{if(error)toast(error);}).catch(error=>toast(error.message));$('open-reader-log').onclick=()=>window.leaf.openReaderLog().then(error=>{if(error)toast(error);}).catch(error=>toast(error.message));$('open-leaf-folder').onclick=()=>window.leaf.openLeafFolder().then(error=>{if(error)toast(error);}).catch(error=>toast(error.message));
$('network-enabled').onchange=toggleNetwork;$('remote-connect').onclick=()=>connectToLibrary($('remote-address').value);$('remote-address').addEventListener('keydown',e=>{if(e.key==='Enter')connectToLibrary($('remote-address').value);});$('host-pin').addEventListener('keydown',e=>{if(e.key==='Enter')connectToLibrary($('remote-address').value);});$('host-disconnect').onclick=disconnectFromHost; $('remote-login').onclick=connectRemote; $('remote-pin').addEventListener('keydown',e=>{if(e.key==='Enter')connectRemote();});
$('identify-btn').onclick=identify; $('match-btn').onclick=matchDetails; $('save-details').onclick=saveDetails;
document.querySelectorAll('[data-close]').forEach(b=>b.addEventListener('click',()=>$(b.dataset.close).classList.remove('open')));
// Help > Controls (the application menu asks for it): the explanation of how to turn the page and bring up the reading interface. Esc closes it before the reader behind it can see the key.
let controlsReturnFocus=null;
function closeControls(){$('controls-backdrop').classList.remove('open');const back=controlsReturnFocus;controlsReturnFocus=null;if(back?.isConnected)back.focus?.({preventScroll:true});}
function openControls(sections){const body=$('controls-body');body.replaceChildren();for(const section of sections){const heading=document.createElement('h3');heading.textContent=section.heading;body.appendChild(heading);const list=document.createElement('dl');for(const [name,text] of section.items){const term=document.createElement('dt');term.textContent=name;const detail=document.createElement('dd');detail.textContent=text;list.append(term,detail);}body.appendChild(list);}controlsReturnFocus=document.activeElement&&document.activeElement!==document.body?document.activeElement:null;$('controls-backdrop').classList.add('open');document.querySelector('.controls-dialog').scrollTop=0;$('controls-close').focus({preventScroll:true});}
window.leaf?.onShowControls?.(sections=>openControls(sections));
// Edit > Rotate (the application menu asks for it): turn every page of the open book.
window.leaf?.onRotate?.(()=>{rotateBook();});
window.leaf?.onPageEdit?.(kind=>{startPageEdit(kind,showMessage);});
$('controls-backdrop').addEventListener('click',e=>{if(e.target===$('controls-backdrop'))closeControls();});$('controls-x').addEventListener('click',closeControls);$('controls-close').addEventListener('click',closeControls);
// While it is open the dialog has the keyboard: Esc closes it (the reader behind does not see the key), Tab stays among its two buttons.
document.addEventListener('keydown',event=>{if(!$('controls-backdrop').classList.contains('open'))return;if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeControls();}else if(event.key==='Tab'){const items=[...document.querySelectorAll('.controls-dialog button')].filter(button=>!button.disabled);if(items.length){event.preventDefault();event.stopPropagation();const at=items.indexOf(document.activeElement),step=event.shiftKey?-1:1;items[at<0?(step>0?0:items.length-1):(at+step+items.length)%items.length].focus();}}},true);
$('details-backdrop').addEventListener('click',e=>{if(e.target===$('details-backdrop'))e.currentTarget.classList.remove('open');});
$('reader-close').onclick=requestCloseReader; $('reader-backdrop').addEventListener('click',e=>{if(e.target===$('reader-backdrop'))requestCloseReader();});
// A copy of a book saved from the reader (with pen markings) is a new book in the library.
window.addEventListener('leaf-library',event=>{if(!event.detail)return;applyLibraryState(event.detail);render();coverSweep();syncPendingProgress();});   // (progress kept while the host library was out of reach is sent when its books are back)
// On another computer: which books have a copy saved here (downloaded, or saved with pen markings); the cards say so, and follow when that changes.
onCachedBooksChange(()=>render());if(!isLocalApp)loadCachedBookIds();
// The letters of "All books" follow the room the window leaves them (window size, the header, the progress bar at the bottom).
{const refit=()=>requestAnimationFrame(fitAlphabetRail);window.addEventListener('resize',refit);window.addEventListener('scroll',()=>requestAnimationFrame(()=>{placeAlphabetRail();updateAlphabetPosition();}),{passive:true});if(window.ResizeObserver){const observer=new ResizeObserver(refit);for(const element of [document.querySelector('.topbar'),$('filter-bar'),$('all-books-browser'),$('cover-progress-panel')])if(element)observer.observe(element);}}
if(window.ResizeObserver){const barObserver=new ResizeObserver(()=>requestAnimationFrame(fitAlphabetRail));for(const id of ['metadata-progress-panel','download-progress-panel'])if($(id))barObserver.observe($(id));}   /* (the rail keeps clear of the bars that were added after it was made) */
// This computer: the library changed behind the window's back (a marked up copy was deleted in Explorer: the original shows again).
window.leaf?.onLibraryChanged?.(library=>window.dispatchEvent(new CustomEvent('leaf-library',{detail:library})));window.leaf?.onDownloadProgress?.(showDownloadProgress);
// A book Windows asked Leaf to open (double-clicked in File Explorer, "Open with", or named on the command line): the book opens in the reader, or the reason it cannot is shown.
window.leaf?.onOpenFile?.(request=>{if(!request?.book){toast(request?.error||'Leaf could not open that file.');return;}closeControls();openReaderFromOutside(request.book);});
// While a book is open the library behind it is not drawn again for every page that is saved (with thousands of books each drawing took a tenth of a second and more of the one thread the reader turns its pages on): it is drawn when the book is closed.
let drawWhenReaderCloses=false;
const drawLibraryAgain=()=>{if(document.body.classList.contains('reader-open')){drawWhenReaderCloses=true;return;}render();};
new MutationObserver(()=>{if(drawWhenReaderCloses&&!document.body.classList.contains('reader-open')){drawWhenReaderCloses=false;render();}}).observe(document.body,{attributes:true,attributeFilter:['class']});
window.addEventListener('leaf-progress',e=>{state.books=state.books.map(b=>b.id===e.detail.id?e.detail:b);updateFilterCacheForBook(e.detail);drawLibraryAgain();});
window.addEventListener('leaf-read-time',e=>{const {id,readSeconds}=e.detail||{};state.books=state.books.map(b=>b.id===id?{...b,readSeconds}:b);if(isBrowseView()&&validSort(state.sort)==='time')drawLibraryAgain();});
window.addEventListener('leaf-opened',e=>{state.books=state.books.map(b=>b.id===e.detail.id?e.detail:b);updateFilterCacheForBook(e.detail);drawLibraryAgain();});
window.addEventListener('leaf-page-count',async e=>{const {id,pageCount}=e.detail||{};const book=state.books.find(b=>b.id===id);if(!book||Number(book.pageCount)>0||!Number.isInteger(pageCount)||pageCount<1)return;pageCountFailed.delete(id);updatePageCountLabels({...book,pageCount});try{const saved=await request('/api/book/'+id+'/page-count',{method:'PUT',body:JSON.stringify({pageCount})});updatePageCountLabels(saved);}catch{}});
window.addEventListener('leaf-layout',e=>{state.books=state.books.map(b=>b.id===e.detail.id?e.detail:b);});
window.addEventListener('leaf-colorize',e=>{state.books=state.books.map(b=>b.id===e.detail.id?e.detail:b);});
window.addEventListener('online',syncPendingProgress);
document.addEventListener('visibilitychange',()=>{if(!document.hidden){syncPendingProgress();if(!isLocalApp)loadCachedBookIds();}});   // (another tab of this browser may have saved or removed a copy meanwhile: the marks and the Downloaded filter follow)
setInterval(syncPendingProgress,30000);

if(!isLocalApp){$('choose-btn').hidden=true;$('add-btn').hidden=true;$('scan-btn').hidden=true;$('metadata-btn').hidden=true;$('library-settings-btn').hidden=true;}
// A menu that opens under a button or a cover can reach past the edge of the window (a narrow window, a monitor turned to portrait) or past the edge of the row of Home it is in (a row cuts off what hangs out of it).
// Whenever one is shown it is moved sideways, just as far as it needs (and no further than the left edge of the window or of its row).
const keptInsideMenus='#filter-menu,#sort-menu,#shelf-menu,.book-menu';
function keepMenuInside(menu){
  menu.style.left='';menu.style.right='';
  const box=menu.getBoundingClientRect(),row=menu.closest('.shelf.home-row'),room=row?row.getBoundingClientRect():null;
  const left=Math.max(8,room?room.left:0),right=Math.min(document.documentElement.clientWidth-8,room?room.right:Infinity);
  let move=0;if(box.right>right)move=right-box.right;if(box.left+move<left)move=left-box.left;
  if(move){menu.style.left=Math.round(menu.offsetLeft+move)+'px';menu.style.right='auto';}
}
new MutationObserver(records=>{for(const record of records){const menu=record.target;if(menu.nodeType===1&&!menu.hidden&&menu.matches(keptInsideMenus))keepMenuInside(menu);}}).observe(document.body,{subtree:true,attributes:true,attributeFilter:['hidden']});
window.addEventListener('resize',()=>{for(const menu of document.querySelectorAll(keptInsideMenus))if(!menu.hidden)keepMenuInside(menu);});
// The size of the covers. The slider at the top (left of the search) picks a place on a scale (cover-zoom.js) and the page is drawn from the one number --cover-scale, so nothing is drawn again when it moves.
// The place is kept with the time it was chosen by the window (localStorage: a browser has nothing else) and, in the app, by the app too (ui-settings.json, see main/ui-settings.cjs). At the start the one chosen last is the place:
// the window can be behind (the program was ended before its storage was written) and so can the app (the person closed the window within 0.4 s of a move, or a write failed). The window's copy is what the first cover is drawn from.
// ---- The downloaded findings (1.8.84): what this computer fetched from its host — the colourings of pages, the panels and balloons, the contents pages and chapters, the text of the host's
// books — are kept in a folder of their own; Settings > Library says how much there is and lets it all go (and the window's own cache of the host's books' findings with it).
// ---- Whole books coloured (1.8.87). "Colorize entire book" in a cover's ⋮ menu (and every book given a heart, by the program) has the hidden worker window colour every page of the book and
// save the pages beside the original as its coloured copy, which then stands in for it in the library as a copy with pen markings does. A book of the host is downloaded first and its copy
// coloured. A book that is in colour already cannot be coloured, and a message says so. How the jobs go is asked of the program while any runs (colourJobs), and the menu shows it.
const COLOURABLE=new Set(['PDF','CBR','CBZ','ZIP','RAR','RAR5','7Z','JPG','JPEG','PNG','GIF','WEBP','BMP','AVIF']),isColourable=book=>COLOURABLE.has(String(book?.format||'').toUpperCase());
const colourJobs=new Map();let colourPoll=0;
const downloadedCopyOf=book=>state.books.find(item=>item.downloadedFrom&&item.downloadedFrom.id===(book.hostId||String(book.id).replace(/^h/,'')));
function colourJobLabel(job){if(!job)return 'Colorize Entire Book';if(job.state==='queued')return 'Coloring… (waiting)';if(job.state==='colouring')return 'Coloring… '+(job.total?job.done+'/'+job.total:'');return 'Colorize Entire Book';}
// ---- Rename books based on covers (1.9.78, Settings > Metadata; cover-names.js) ----
// The front cover of every book of this computer is read for its title, author and description (first-page.js reads it as lines, cover-names.js makes the name, the dictionary
// says which words are English). The author and the description found are filled in where the book had none; the titles found are shown in a list — the name a book has, an
// arrow, the name its cover gives — each ticked to be renamed, and Rename books renames the ticked ones (their title, kept as typed). The other settings of the Metadata tab
// are hidden until the list has been dealt with (revealed stays revealed while Leaf runs).
const coverRename={revealed:false,running:null,stop:false,found:[],library:''};   /* (library: the name of the library tab whose books are read, 1.9.89) */
if(new URLSearchParams(location.search).has('debug'))window.__leafCovers={readFirstPageLines,coverName,wordsToCheck};   // (for a harness: the pieces of the reading of a cover)
const coverRenameable=book=>!book.remote&&!book.audio&&EXAMINABLE_FORMATS.has(String(book.format||'').toUpperCase());
function renderCoverRenameProgress(done,total,current){const bar=$('rename-covers-progress');bar.hidden=total<=0;$('rename-covers-bar').style.width=(total?Math.round(done/total*100):0)+'%';$('rename-covers-status').textContent=total?'Reading the covers'+(coverRename.library?' of '+coverRename.library:'')+'… '+done+' of '+total+(current?' · '+current:''):'';}
// The words of English among some words, asked of the dictionary at once: a function word → yes/no (every word unknown when the dictionary is not installed).
async function englishWords(words){if(!words.length)return ()=>false;try{const answer=await Promise.race([request('/api/dictionary/known',{method:'POST',body:JSON.stringify({words})}),new Promise((_,reject)=>setTimeout(()=>reject(new Error('The dictionary did not answer.')),15000))]);const known=answer.known||{};return word=>known[word]===true;}catch{return ()=>false;}}
/* The books are read at a time limit: a cover that does not come in 90 seconds is skipped and written to the reader log (Open reader log), so one book cannot hold the run for ever. */
const COVER_READ_LIMIT_MS=90000,COVER_SLOW_MS=15000;
/* What the readers were waiting for, for the log: the PDF loader (documents open and loading, those waiting for a slot) and the text recognizer (started, busy, pages queued). */
function coverRenameWaits(){const parts=[];try{const loader=pdfLoaderStatus();parts.push('PDF loader: '+loader.open+' open, '+loader.loading+' loading'+(loader.waiting?', '+loader.waiting+' waiting for a slot':'')+(loader.stillLoading.length?' [still loading: '+loader.stillLoading.join(', ')+']':''));}catch{}try{const recognizer=ocrStatus();parts.push('text recognition: '+(recognizer.failed?'failed':recognizer.started?'started':'not started')+', '+(recognizer.busy?'busy':'idle')+', '+recognizer.queued+' pages queued');}catch{}return parts.length?' | '+parts.join(' | '):'';}
const coverRenameLog=line=>request('/api/reader-log',{method:'POST',body:JSON.stringify({line})}).catch(()=>{});
function readCoverWithin(book,stopped){const work=readCoverName(book);work.catch(()=>{});let timer;return Promise.race([work,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Object.assign(new Error('The cover was not read in '+Math.round(COVER_READ_LIMIT_MS/1000)+' seconds, so the book was skipped.'),{timedOut:true})),COVER_READ_LIMIT_MS);}),stopped.then(()=>({book,title:'',author:'',description:'',found:{},why:'stopped'}))]).finally(()=>clearTimeout(timer));}
let libraryMenuRoot=null,libraryMenuAnchor=null;   /* (the tab whose three dots opened the pop-up, and the button) */
/* (1.9.89) The three dots of a library tab open a pop-up in the middle of the window (it was a menu dropped beside the button): the library's name on top, its two choices under it. Esc, ×, or a click outside closes it. */
function openLibraryMenu(root,anchor){closeLibraryMenu();libraryMenuRoot=root;libraryMenuAnchor=anchor;$('library-menu-title').textContent=root.name;$('library-menu-rename-note').textContent='Reads the front cover of every book in '+root.name+' and offers the names, authors and descriptions found there.';anchor.setAttribute('aria-expanded','true');$('library-menu-backdrop').classList.add('open');$('library-menu-tab').focus();}
function closeLibraryMenu(giveFocusBack=false){const backdrop=$('library-menu-backdrop');if(!backdrop||!backdrop.classList.contains('open'))return;backdrop.classList.remove('open');const anchor=libraryMenuAnchor;anchor?.setAttribute('aria-expanded','false');libraryMenuAnchor=null;if(giveFocusBack)anchor?.focus();}
async function readCoverName(book){
  const read=await examineWhole(book,()=>readFirstPageLines(book));if(!read.lines.length)return {book,title:'',author:'',description:'',found:{},why:'the book opens on a page of text, not a cover'};
  const known=await englishWords(wordsToCheck(read.lines));
  return {book,...coverName(read.lines,{height:read.height,fileName:book.filename||'',folder:String(book.folder||'').split(/[\\/]/).filter(Boolean).pop()||'',known})};}
/* (1.9.89) Only the books of the library tab whose three dots were pressed are read (the books its tab shows: library-tabs.js booksOfLibraryTab), not every book of this computer. */
async function startCoverRename(root){
  if(!isLocalApp||!root)return;
  if(coverRename.running){toast('The covers of '+coverRename.library+' are still being read. Cancel that first, or wait for it to finish.');return coverRename.running;}
  const books=booksOfLibraryTab(state.books,root).filter(coverRenameable);if(!books.length){toast('There are no books in '+root.name+' whose covers can be read.');return;}
  coverRename.library=root.name;
  coverRename.stop=false;coverRename.found=[];coverRename.wake=null;coverRename.stopSignal=new Promise(resolve=>{coverRename.wake=resolve;});$('rename-covers-run').hidden=false;$('rename-covers-cancel').hidden=false;renderCoverRenameProgress(0,books.length,'');const active=new Map();coverRenameLog('COVER RENAME  started: '+books.length+' books in "'+root.name+'"');coverRename.beat=setInterval(()=>{if(!active.size)return;coverRenameLog('COVER RENAME  still reading: '+[...active.values()].map(item=>'"'+(item.book.title||item.book.filename||'')+'" ('+item.book.format+', '+Math.round((Date.now()-item.started)/1000)+' s)').join(', ')+coverRenameWaits());},30000);
  coverRename.running=(async()=>{
    let cursor=0,done=0;const results=[];
    await Promise.all(Array.from({length:Math.min(examineBooksAtOnce(),books.length)},async()=>{while(cursor<books.length&&!coverRename.stop){const book=books[cursor++];
      const started=Date.now();active.set(book.id,{book,started});
      try{results.push(await readCoverWithin(book,coverRename.stopSignal));}catch(error){results.push({book,title:'',author:'',description:'',found:{},why:error?.message||'The cover could not be read.'});if(error?.timedOut||Date.now()-started>COVER_SLOW_MS)coverRenameLog('COVER RENAME  '+(error?.timedOut?'SKIPPED':'FAILED')+' "'+(book.title||book.filename||'')+'" ('+book.format+') after '+Math.round((Date.now()-started)/1000)+' s: '+(error?.message||'unknown error'));}
      finally{active.delete(book.id);if(Date.now()-started>COVER_SLOW_MS)coverRenameLog('COVER RENAME  slow: "'+(book.title||book.filename||'')+'" ('+book.format+') took '+Math.round((Date.now()-started)/1000)+' s');}
      done++;renderCoverRenameProgress(done,books.length,book.title||book.filename||'');}}));
    coverRename.found=results;
    // the author and the description found go to the books that have none (not as typed by the person: a catalogue match may still better them)
    let authors=0,descriptions=0;
    for(const item of results){const fill={};if(item.author&&!(item.book.author||'').trim())fill.author=item.author;if(item.description&&!(item.book.description||'').trim())fill.description=item.description;if(!Object.keys(fill).length)continue;
      try{const updated=await request('/api/book/'+item.book.id,{method:'PUT',body:JSON.stringify({...fill,fromCover:true})});state.books=state.books.map(b=>b.id===updated.id?updated:b);if(fill.author)authors++;if(fill.description)descriptions++;}catch{}}
    coverRename.filled={authors,descriptions,read:results.length,stopped:coverRename.stop};
    if(authors||descriptions)render();
    showCoverRenameList(results.filter(item=>item.title&&item.title!==(item.book.title||'')));
  })().catch(error=>{toast('The covers could not be read: '+(error?.message||'unknown error'));coverRenameLog('COVER RENAME  failed: '+(error?.message||'unknown error'));}).finally(()=>{coverRename.running=null;clearInterval(coverRename.beat);$('rename-covers-run').hidden=true;$('rename-covers-cancel').hidden=true;renderCoverRenameProgress(0,0,'');coverRenameLog('COVER RENAME  finished: '+coverRenameSummary());});
  return coverRename.running;}
function coverRenameSummary(){const f=coverRename.filled;if(!f)return 'Read the front covers to find the books’ titles, authors and descriptions.';const titles=coverRename.found.filter(item=>item.title&&item.title!==(item.book.title||'')).length;return (f.stopped?'Stopped after ':'Read ')+f.read+' cover'+(f.read===1?'':'s')+': '+titles+' new title'+(titles===1?'':'s')+', '+f.authors+' author'+(f.authors===1?'':'s')+' and '+f.descriptions+' description'+(f.descriptions===1?'':'s')+' filled in.';}
function stopCoverRename(){coverRename.stop=true;coverRename.wake?.();$('rename-covers-cancel').hidden=true;$('rename-covers-status').textContent='Stopping after the covers being read…';}
// The list: a row a book — ticked, the name it has, an arrow, the name its cover gives. All ticked to begin with; the box at the top ticks and unticks them all.
function showCoverRenameList(items){
  const list=$('rename-covers-list');list.replaceChildren();coverRename.rows=items;$('rename-covers-note').textContent='The books of '+coverRename.library+' whose covers name them differently from their files. Untick a book to keep its name.';
  if(!items.length){const empty=document.createElement('p');empty.className='rename-covers-empty';empty.textContent='No cover in '+coverRename.library+' names a book differently from its file'+(coverRename.filled?.read?' ('+coverRename.filled.read+' cover'+(coverRename.filled.read===1?'':'s')+' read).':'.')+' Nothing to rename.';list.appendChild(empty);}
  for(const [index,item] of items.entries()){const row=document.createElement('label');row.className='rename-covers-row';row.setAttribute('role','listitem');const box=document.createElement('input');box.type='checkbox';box.checked=true;box.dataset.index=String(index);box.onchange=()=>{row.classList.toggle('off',!box.checked);syncCoverRenameAll();};
    const old=document.createElement('span');old.className='old';old.textContent=item.book.title||item.book.filename||'';const arrow=document.createElement('span');arrow.className='rename-covers-arrow';arrow.setAttribute('aria-hidden','true');arrow.textContent='→';const now=document.createElement('span');now.className='new';now.textContent=item.title;now.title=item.author?'Author on the cover: '+item.author:'';
    row.append(box,old,arrow,now);list.appendChild(row);}
  $('rename-covers-all').checked=true;$('rename-covers-all').disabled=!items.length;$('rename-covers-apply').disabled=!items.length;$('rename-covers-apply').textContent=items.length?'Rename Books':'Rename Books';
  $('rename-covers-backdrop').classList.add('open');(items.length?$('rename-covers-apply'):$('rename-covers-skip')).focus();}
function syncCoverRenameAll(){const boxes=[...$('rename-covers-list').querySelectorAll('input[type=checkbox]')];const on=boxes.filter(box=>box.checked).length;$('rename-covers-all').checked=on===boxes.length&&boxes.length>0;$('rename-covers-all').indeterminate=on>0&&on<boxes.length;$('rename-covers-apply').disabled=!on;}
function closeCoverRenameList(){$('rename-covers-backdrop').classList.remove('open');}
// Rename books: the ticked books take the names their covers gave (kept as a typed title, so a scan leaves them), and the list closes.
async function applyCoverRenames(){
  const rows=coverRename.rows||[],picked=[...$('rename-covers-list').querySelectorAll('input[type=checkbox]')].filter(box=>box.checked).map(box=>rows[Number(box.dataset.index)]).filter(Boolean);
  const button=$('rename-covers-apply');button.disabled=true;let renamed=0,failed=0;
  for(const item of picked){try{const updated=await request('/api/book/'+item.book.id,{method:'PUT',body:JSON.stringify({title:item.title})});state.books=state.books.map(b=>b.id===updated.id?updated:b);renamed++;}catch{failed++;}}
  if(renamed)render();toast(renamed?renamed+(renamed===1?' book was':' books were')+' renamed after '+(renamed===1?'its cover':'their covers')+(failed?'; '+failed+' could not be.':'.'):'No book was renamed.');
  closeCoverRenameList();}
$('library-menu-tab').onclick=()=>{const root=libraryMenuRoot;closeLibraryMenu();if(root)openLibraryRootSettings(root);};$('library-menu-rename').onclick=()=>{const root=libraryMenuRoot;closeLibraryMenu();if(root)startCoverRename(root);};$('library-menu-close').onclick=()=>closeLibraryMenu(true);$('library-menu-backdrop').addEventListener('click',event=>{if(event.target===$('library-menu-backdrop'))closeLibraryMenu(true);});
document.addEventListener('keydown',event=>{if(!$('library-menu-backdrop').classList.contains('open'))return;if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeLibraryMenu(true);}else if(event.key==='Tab'){const items=[$('library-menu-tab'),$('library-menu-rename'),$('library-menu-close')],at=items.indexOf(document.activeElement);event.preventDefault();event.stopPropagation();items[(at<0?0:at+(event.shiftKey?items.length-1:1))%items.length].focus();}},true);
$('rename-covers-cancel').onclick=stopCoverRename;$('rename-covers-apply').onclick=applyCoverRenames;$('rename-covers-skip').onclick=$('rename-covers-close').onclick=closeCoverRenameList;
$('rename-covers-all').onchange=()=>{const on=$('rename-covers-all').checked;for(const box of $('rename-covers-list').querySelectorAll('input[type=checkbox]')){box.checked=on;box.closest('.rename-covers-row')?.classList.toggle('off',!on);}$('rename-covers-apply').disabled=!on;};
$('rename-covers-backdrop').addEventListener('click',event=>{if(event.target===$('rename-covers-backdrop'))closeCoverRenameList();});
document.addEventListener('keydown',event=>{if(!$('rename-covers-backdrop').classList.contains('open'))return;if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeCoverRenameList();}},true);
function showMessage(title,text){$('message-title').textContent=title;$('message-text').textContent=text;$('message-backdrop').classList.add('open');$('message-ok').focus();}
function closeMessage(){$('message-backdrop').classList.remove('open');}
/* (the message can be over the reader: Escape closes it, and no key reaches the book behind it) */
document.addEventListener('keydown',event=>{if(!$('message-backdrop').classList.contains('open'))return;if(event.key==='Escape'){event.preventDefault();event.stopPropagation();closeMessage();}else if(event.key==='Tab'){event.preventDefault();event.stopPropagation();$('message-ok').focus();}else event.stopPropagation();},true);
async function colorizeWholeBook(book){
  if(!isColourable(book)){showMessage('Cannot colorize this book','Only comics, pictures and PDFs can be colorized.');return;}
  let target=book;
  if(book.remote){const copy=downloadedCopyOf(book);if(copy)target=copy;else{if(!window.leaf?.downloadHostBook){toast('This book has to be downloaded first.');return;}toast('Downloading "'+(book.title||book.filename)+'" first; its copy will be colored.');try{const result=await window.leaf.downloadHostBook(book.id);if(!result?.ok)throw new Error(result?.error||'Could not download this book.');if(result.library)window.dispatchEvent(new CustomEvent('leaf-library',{detail:result.library}));target=state.books.find(item=>item.id===result.id)||{id:result.id,title:book.title,filename:book.filename,format:book.format};}catch(error){toast(error?.message||'Could not download this book.');return;}}}
  try{const job=await request('/api/book/'+target.id+'/colorize-book',{method:'POST',body:'{}'});
    if(job.state==='in-colour'){showMessage('Cannot colorize this book','This book cannot be colorized because it is already in color.');return;}
    if(job.state==='not-colourable'){showMessage('Cannot colorize this book',job.error||'Only comics, pictures and PDFs can be colorized.');return;}
    if(job.state==='done'&&job.existing){toast('"'+(book.title||book.filename)+'" has a colored copy already: '+(job.copy?.name||''));return;}
    if(job.state==='failed'){showMessage('The book could not be colorized',job.error||'The coloring could not be started.');return;}
    colourJobs.set(target.id,{...job,title:book.title||book.filename});
    // (the worker first looks whether the book is black and white at all: the word about the colouring waits for that, so a book in colour gets its message and no promise)
    let seen=job;for(let i=0;i<15&&seen.state==='queued';i++){await new Promise(resolve=>setTimeout(resolve,1000));try{seen=await request('/api/book/'+target.id+'/colorize-book');}catch{break;}}
    colourJobs.set(target.id,{...seen,title:book.title||book.filename});
    if(seen.state==='in-colour'){showMessage('Cannot colorize this book','This book cannot be colorized because it is already in color.');return;}
    if(seen.state==='failed'){showMessage('The book could not be colorized',seen.error||'The coloring could not be started.');return;}
    toast('Coloring "'+(book.title||book.filename)+'" in the background. Its colored copy will appear in the library when every page is done.');pollColourJobs();}
  catch(error){showMessage('The book could not be colorized',error?.message||'The coloring could not be started.');}
}
function pollColourJobs(){if(colourPoll)return;const tick=async()=>{colourPoll=0;if(!isLocalApp)return;let data;try{data=await request('/api/colorize-book');}catch{return;}let running=0;
    for(const job of data.jobs||[]){const before=colourJobs.get(job.bookId);colourJobs.set(job.bookId,{...job,title:job.title||before?.title||''});if(job.state==='queued'||job.state==='colouring')running++;
      else if(before&&(before.state==='queued'||before.state==='colouring')){const name=job.title||before.title||'the book';if(job.state==='done')toast('"'+name+'" is colored: its copy '+(job.copy?.name?'"'+job.copy.name+'" ':'')+'is in the library now.');else if(job.state==='in-colour'){if(!job.auto)showMessage('Cannot colorize this book','This book cannot be colorized because it is already in color.');}else if(job.state==='failed')toast('"'+name+'" could not be colored: '+(job.error||'unknown error'));if(job.state==='done')loadState();}}
    document.querySelectorAll('[data-colorize-for]').forEach(button=>{const job=colourJobs.get(button.dataset.colorizeFor);button.textContent=colourJobLabel(job);button.disabled=Boolean(job&&(job.state==='queued'||job.state==='colouring'));});
    if(running)colourPoll=setTimeout(tick,3000);};colourPoll=setTimeout(tick,1500);}
async function setAutoColorize(on){try{const done=await request('/api/settings/auto-colorize',{method:'PUT',body:JSON.stringify({enabled:on})});state.autoColorize=done.autoColorize!==false;toast(on?'Black-and-white books are colored as they are read.':'Books are no longer colored by themselves; the paintbrush in the reader colors a book when you want it.');}catch(error){toast(error.message);$('auto-colorize').checked=state.autoColorize!==false;}}
// ---- The graphics card (1.8.86): Settings > Application's first box. The program says whether the computer has a card the heavy work can use (gpu.cjs) and whether it is wanted; the
// box is greyed out, with the reason, when there is none. The choice is kept by the program (library.json) and read by the reader (gpuPreferred) for its canvases and by the painter for its model.
export const gpuPreferred=()=>state.useGpu!==false&&state.gpuAvailable!==false;
// Whether black-and-white books are coloured as they are read (Settings > Library, 1.8.87); a book whose paintbrush was ever turned keeps its own choice (reader.js colorWanted).
export const autoColorizePreferred=()=>state.autoColorize!==false;
async function refreshGpuStatus(){const box=$('use-gpu'),line=$('gpu-status');if(!isLocalApp){$('settings-gpu').hidden=true;return;}$('settings-gpu').hidden=true;
  try{const gpu=await request('/api/gpu');state.useGpu=gpu.useGpu!==false;state.gpuAvailable=Boolean(gpu.available);box.checked=gpu.available&&gpu.useGpu!==false;box.disabled=!gpu.available;line.classList.toggle('unavailable',!gpu.available);
    line.textContent=gpu.available?('Graphics card: '+(gpu.name||'found')+'. '+(gpu.useGpu!==false?(gpu.colorEngine==='gpu'?'Pages are being painted on it.':gpu.colorEngine==='cpu'?'The model could not use it for the last painting, so the processor painted.':'It will paint the pages and prepare them for the finders.'):'Not used: the processor does the work.')):('The graphics card is not available for this computer. '+(gpu.reason||''));}
  catch(error){line.textContent='The graphics card could not be looked at: '+(error?.message||'unknown error');box.disabled=true;}}
async function setUseGpu(on){const box=$('use-gpu');box.disabled=true;try{const done=await request('/api/settings/gpu',{method:'PUT',body:JSON.stringify({enabled:on})});state.useGpu=done.useGpu!==false;toast(on?'The graphics card will be used from the next page painted.':'The processor will do the work from the next page painted.');}catch(error){toast(error.message);}await refreshGpuStatus();await refreshColorizerStatus();}
// ---- The caches (1.9.21): Settings > Clean Up (1.9.22; it was in Library) draws what Leaf keeps on the drive as two pie charts, this computer's and the host's (cache-chart.js; the sizes and the means to empty a cache: cache-report.cjs, GET /api/caches and DELETE /api/caches/<kind>).
// This page measures and empties its own records itself (the reader's store); a computer asked about its caches by another one has them measured and emptied by its hidden window (window.__leafCaches, below).
if(!isLocalApp||workerMode){$('settings-tab-cleanup')?.remove();$('settings-panel-cleanup')?.remove();$('settings-tab-sharing')?.remove();$('settings-panel-sharing')?.remove();}
if(typeof window.leaf?.pdfToolsPick!=='function'){$('settings-tab-pdftools')?.remove();$('settings-panel-pdftools')?.remove();}if(typeof window.leaf?.convertPickFiles!=='function'){$('settings-tab-convert')?.remove();$('settings-panel-convert')?.remove();}   // (2.0: the two tabs are wired when Settings is first opened; where they cannot work, a browser on another computer, they are taken away now and not then)
const cacheChartRoot=$('cache-charts');
const cacheCharts=cacheChartRoot?createCacheCharts({doc:document,root:cacheChartRoot,formatSize,toast,confirm:createYesNo({doc:document,backdrop:$('cache-confirm-backdrop'),text:$('cache-confirm-text'),yes:$('cache-confirm-yes'),no:$('cache-confirm-no')}),
  measureLocal:async()=>{const [parts,puzzles,found]=await Promise.all([request('/api/caches?reader=0'),puzzleReaderCacheSize(),findingReaderCacheSize()]);return {...parts,reader:{puzzles,panels:found.panels,indexes:found.indexes}};},
  deleteLocal:kind=>emptyEverywhere(kind,{clearReader:()=>kind==='downloaded'?clearHostReaderCache():kind==='puzzles'?clearPuzzleReaderCache():kind==='panels-indexes'?clearFindingReaderCache():Promise.resolve(),clearFolders:()=>request('/api/caches/'+encodeURIComponent(kind)+'?reader=0',{method:'DELETE'})}),
  measureHost:()=>request('/api/host/caches'),deleteHost:kind=>request('/api/host/caches/'+encodeURIComponent(kind),{method:'DELETE'})}):null;
function refreshCaches(){if(!cacheCharts)return;const host=state.hostConnection?.status==='connected'?{name:state.hostConnection.name||''}:null;void cacheCharts?.refresh({host});}
window.__leafCaches={measure:async()=>{const [puzzles,found]=await Promise.all([puzzleReaderCacheSize(),findingReaderCacheSize()]);return {puzzles,panels:found.panels,indexes:found.indexes};},clear:async kind=>{if(kind==='downloaded')await clearHostReaderCache();else if(kind==='puzzles')await clearPuzzleReaderCache();else if(kind==='panels-indexes')await clearFindingReaderCache();}};
// ---- The hidden worker window (1.8.84): this page, opened by the program with ?worker=1 and never shown, takes the work the computers connected to this one ask for (GET /api/work/next:
// the panels and balloons of a comic's pages, a contents page and its chapters, a PDF's page numbering, the text for searching, whether a book is black and white) and does it as the
// reader would (prepareFindings), telling the program what it finds as it goes; then it asks for more.
async function runFindingsWorker(){for(;;){let job=null;try{const response=await fetch('/api/work/next?wait=25000');if(response.ok)job=(await response.json()).job;else await new Promise(resolve=>setTimeout(resolve,2000));}catch{await new Promise(resolve=>setTimeout(resolve,2000));continue;}if(!job)continue;
    let error='',more=null;try{const result=await prepareFindings(job.book,job);if(result&&typeof result==='object'&&result.more)more=result.more;}catch(cause){error=cause?.message||String(cause);console.warn('The work on '+job.kind+' of '+(job.book?.title||job.bookId)+' failed:',cause);}
    try{await fetch('/api/work/done',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:job.id,error,more})});}catch{}}}
/* The cover under the pointer keeps its lift when the list is drawn again (hover-hold.js, 1.9.20): the card that takes its place looks hovered at once instead of falling and rising again. */
const hoverHold=createHoverHold();
{const drawList=render;render=function(...args){const under=hoverHold.before();try{return drawList.apply(this,args);}finally{hoverHold.after(under);}};}
$('collection-download-all').onclick=()=>bulkActions.downloadAll(()=>collectionPageBooks);$('collection-download-colored').onclick=()=>bulkActions.downloadAllColorized(()=>collectionPageBooks);
const bulkActions=createBulkActions({document,$,state,request,toast,isLocalApp,isColourable,hasDownload:()=>Boolean(window.leaf?.downloadHostBook),localCopies:deleteLocalCopiesBridge(),loadState:()=>loadState(),closeBookMenus});
if(!workerMode)bulkActions.init();
const coverZoomStorageKey='leaf-cover-zoom-v1';
let coverZoom=COVER_ZOOM_DEFAULT,coverZoomAt=0,coverZoomTouched=false,coverZoomSendTimer=0;
const storedCoverZoom=()=>{try{return parseCoverZoomRecord(localStorage.getItem(coverZoomStorageKey));}catch{return null;}};
const storeCoverZoom=(value,at)=>{try{localStorage.setItem(coverZoomStorageKey,JSON.stringify({value,at}));}catch{}};
function applyCoverZoom(value){
  coverZoom=normalizeCoverZoom(value);const root=document.documentElement.style,text=coverZoomText(coverZoom);
  root.setProperty('--cover-scale',String(coverScale(coverZoom)));root.setProperty('--cover-cols-phone',String(coverColumnsOnPhones(coverZoom)));
  const range=$('cover-zoom-range');if(range){range.value=String(coverZoom);range.title='Cover Size '+text;range.setAttribute('aria-valuetext',text);}
}
function sendCoverZoom(leaving){
  clearTimeout(coverZoomSendTimer);coverZoomSendTimer=0;if(!isLocalApp)return;
  request('/api/settings/cover-size',{method:'PUT',body:JSON.stringify({value:coverZoom,at:coverZoomAt}),keepalive:leaving===true}).catch(()=>{});
}
// A list that is far longer or shorter with larger or smaller covers must not carry the person away from where they were: the book nearest the middle of the window stays where it is on the screen.
function coverAnchor(){
  const middle=window.innerHeight/2;let nearest=null,gap=Infinity;
  for(const card of cardsInView()){const box=card.getBoundingClientRect();const away=Math.abs((box.top+box.bottom)/2-middle);if(away<gap){gap=away;nearest=card;}}
  return nearest?{card:nearest,top:nearest.getBoundingClientRect().top}:null;
}
function applyCoverZoomHere(value){
  const anchor=coverAnchor();applyCoverZoom(value);
  if(anchor?.card.isConnected){const moved=anchor.card.getBoundingClientRect().top-anchor.top;if(Math.abs(moved)>=1)window.scrollBy({top:moved,left:0,behavior:'instant'});}
}
function changeCoverZoom(value){applyCoverZoomHere(value);coverZoomTouched=true;coverZoomAt=Date.now();storeCoverZoom(coverZoom,coverZoomAt);clearTimeout(coverZoomSendTimer);if(isLocalApp)coverZoomSendTimer=setTimeout(sendCoverZoom,400);}
// What the app has kept, asked once at the start: the place that was chosen last wins (the window takes the app's and keeps a copy, or tells the app its own). A person who moved the slider before the answer came keeps what they chose.
async function syncCoverZoomWithApp(){
  if(!isLocalApp)return;
  let answer=null;try{answer=await request('/api/settings/cover-size');}catch{return;}
  if(coverZoomTouched)return;
  const choice=chooseCoverZoom(storedCoverZoom(),parseCoverZoomRecord({value:answer?.coverZoom,at:answer?.coverZoomAt}));
  if(!choice)return;
  coverZoomAt=choice.at;applyCoverZoomHere(choice.value);
  if(choice.keep)storeCoverZoom(choice.value,choice.at);
  if(choice.tell)sendCoverZoom();
}
function initCoverZoom(){
  const mine=storedCoverZoom();coverZoomAt=mine?mine.at:0;applyCoverZoom(mine?mine.value:COVER_ZOOM_DEFAULT);
  const range=$('cover-zoom-range'),normal=$('cover-zoom-reset');
  range.addEventListener('input',()=>changeCoverZoom(range.value));
  normal.addEventListener('click',()=>changeCoverZoom(COVER_ZOOM_DEFAULT));
  window.addEventListener('pagehide',()=>{if(coverZoomSendTimer)sendCoverZoom(true);});
  syncCoverZoomWithApp();
}
initCoverZoom();
loadState();
resumeUpdateDialog();
