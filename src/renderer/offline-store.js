const databaseName='leaf-book-library';
const storeName='books';
const progressStoreName='progress';
const cacheStoreName='reader-cache';
let databasePromise;

function database(){
  if(databasePromise)return databasePromise;
  databasePromise=new Promise((resolve,reject)=>{
    const request=indexedDB.open(databaseName,3);
    request.onupgradeneeded=()=>{const db=request.result;if(!db.objectStoreNames.contains(storeName))db.createObjectStore(storeName,{keyPath:'id'});if(!db.objectStoreNames.contains(progressStoreName))db.createObjectStore(progressStoreName,{keyPath:'id'});if(!db.objectStoreNames.contains(cacheStoreName))db.createObjectStore(cacheStoreName,{keyPath:'id'});};
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error||new Error('Local book storage is unavailable.'));
  });
  return databasePromise;
}

async function readRecord(id,store=storeName){
  const db=await database();
  return new Promise((resolve,reject)=>{
    const request=db.transaction(store,'readonly').objectStore(store).get(id);
    request.onsuccess=()=>resolve(request.result||null);
    request.onerror=()=>reject(request.error||new Error('Could not read local book storage.'));
  });
}

async function writeRecord(record,store=storeName){
  const db=await database();
  return new Promise((resolve,reject)=>{
    const transaction=db.transaction(store,'readwrite');
    transaction.objectStore(store).put(record);
    transaction.oncomplete=()=>resolve();
    transaction.onerror=()=>reject(transaction.error||new Error('Could not save to local book storage.'));
    transaction.onabort=()=>reject(transaction.error||new Error('Could not save to local book storage.'));
  });
}

export async function getCachedBookBlob(id){
  try{const record=await readRecord(id);return record?.blob instanceof Blob?record.blob:null;}catch{return null;}
}

export async function saveCachedBook(book,blob,{markedUp=false}={}){
  const record=await readRecord(book.id)||{id:book.id};
  await writeRecord({...record,filename:book.filename,format:book.format,blob,cachedAt:Date.now(),markedUp:!!markedUp});
  cachedInfo.set(String(book.id),{markedUp:!!markedUp,cachedAt:Date.now()});cachedChanged();
}

// Which books have a copy saved in this browser (downloaded, or saved with pen markings), kept in memory so a card can say so and offer "Remove local copy"
// without reading the database for every book. Filled by loadCachedBookIds() and kept up to date by saveCachedBook() and removeCachedBook().
const cachedInfo=new Map(),cacheListeners=new Set();
function cachedChanged(){for(const listener of cacheListeners){try{listener();}catch{}}}
export function onCachedBooksChange(listener){cacheListeners.add(listener);}
export function isBookCached(id){return cachedInfo.has(String(id));}
export function cachedBookInfo(id){return cachedInfo.get(String(id))||null;}
export async function loadCachedBookIds(){
  try{
    const db=await database();
    const records=await new Promise((resolve,reject)=>{const request=db.transaction(storeName,'readonly').objectStore(storeName).getAll();request.onsuccess=()=>resolve(request.result||[]);request.onerror=()=>reject(request.error);});
    cachedInfo.clear();for(const record of records)if(record?.blob instanceof Blob)cachedInfo.set(String(record.id),{markedUp:!!record.markedUp,cachedAt:Number(record.cachedAt)||0});
  }catch{}
  cachedChanged();
}
export async function removeCachedBook(id){
  const db=await database();
  await new Promise((resolve,reject)=>{const transaction=db.transaction(storeName,'readwrite');transaction.objectStore(storeName).delete(id);transaction.oncomplete=()=>resolve();transaction.onerror=()=>reject(transaction.error||new Error('Could not remove the saved copy.'));transaction.onabort=()=>reject(transaction.error||new Error('Could not remove the saved copy.'));});
  cachedInfo.delete(String(id));cachedChanged();
}

export async function savePendingProgress(id,progress){
  await writeRecord({id,...progress,updatedAt:Number(progress.updatedAt)||Date.now()},progressStoreName);
}

export async function getPendingProgress(){
  const db=await database();
  return new Promise((resolve,reject)=>{
    const request=db.transaction(progressStoreName,'readonly').objectStore(progressStoreName).getAll();
    request.onsuccess=()=>resolve((request.result||[]).map(({id,...progress})=>({id,progress})));
    request.onerror=()=>reject(request.error||new Error('Could not read saved progress.'));
  });
}

export async function clearPendingProgress(id,updatedAt){
  const record=await readRecord(id,progressStoreName);if(!record||Number(record.updatedAt)>Number(updatedAt))return;
  const db=await database();return new Promise((resolve,reject)=>{const transaction=db.transaction(progressStoreName,'readwrite');transaction.objectStore(progressStoreName).delete(id);transaction.oncomplete=()=>resolve();transaction.onerror=()=>reject(transaction.error||new Error('Could not clear saved progress.'));transaction.onabort=()=>reject(transaction.error||new Error('Could not clear saved progress.'));});
}

// Per-book results that are expensive to compute but stable for a given file: EPUB pagination, the
// PDF contents-page scan. Keys carry the file's size and modification time, so a replaced file is
// recomputed rather than served stale results. Everything here is a cache; failures are ignored.
export function readerCacheKey(kind,book){return kind+':'+book.id+':'+(Number(book.bytes)||0)+':'+(Number(book.modified)||0);}
export async function getReaderCache(id){
  try{const record=await readRecord(id,cacheStoreName);return record?record.value:undefined;}catch{return undefined;}
}
export async function setReaderCache(id,value){
  try{await writeRecord({id,value,savedAt:Date.now()},cacheStoreName);}catch{}
}
// The findings of the host's books kept here (their ids begin with "h": the panels, balloons, contents, text and colour verdicts fetched from the host or worked out here) let go — Settings > Library's "Delete downloaded content" (1.8.84).
export async function clearHostReaderCache(){
  try{const db=await database();await new Promise((resolve,reject)=>{const transaction=db.transaction(cacheStoreName,'readwrite'),store=transaction.objectStore(cacheStoreName),request=store.openCursor();request.onsuccess=()=>{const cursor=request.result;if(!cursor)return;if(/^[a-z-]+:h[a-f0-9]+:/.test(String(cursor.key)))cursor.delete();cursor.continue();};transaction.oncomplete=()=>resolve();transaction.onerror=()=>reject(transaction.error);transaction.onabort=()=>reject(transaction.error);});}catch{}
}

// The puzzle caches (1.8.89): the `puzzle` finding of each puzzle book and its "Solution 1", "Solution 2"… records — measured ({records, books, bytes}: the bytes as their JSON) and deleted. They stay through the closing of a book and of Leaf: only this empties them (Settings > Library).
export async function puzzleReaderCacheSize(){
  try{const db=await database();return await new Promise((resolve,reject)=>{const transaction=db.transaction(cacheStoreName,'readonly'),request=transaction.objectStore(cacheStoreName).openCursor();let records=0,bytes=0;const books=new Set();request.onsuccess=()=>{const cursor=request.result;if(!cursor){resolve({records,books:books.size,bytes});return;}const key=String(cursor.key);if(/^(?:puzzle|solution):/.test(key)){records++;books.add(key.split(':')[1]);try{bytes+=JSON.stringify(cursor.value).length;}catch{}}cursor.continue();};request.onerror=()=>reject(request.error);});}
  catch{return {records:0,books:0,bytes:0};}
}
export async function clearPuzzleReaderCache(){
  try{const db=await database();await new Promise((resolve,reject)=>{const transaction=db.transaction(cacheStoreName,'readwrite'),request=transaction.objectStore(cacheStoreName).openCursor();request.onsuccess=()=>{const cursor=request.result;if(!cursor)return;if(/^(?:puzzle|solution):/.test(String(cursor.key)))cursor.delete();cursor.continue();};transaction.oncomplete=()=>resolve();transaction.onerror=()=>reject(transaction.error);});}
  catch(error){console.warn('The puzzle caches could not be cleared:',error);}
}

// The caches of the panels found on comic pages (the `panels` records, and the `balloons` read on them) and of the indexes (the `pdf-index` and `comic-index` records: a book's contents page and chapters) in the reader's store (1.9.7):
// measured — {panels:{records,bytes}, indexes:{records,bytes}}, the bytes as their JSON — and deleted: Settings > Library's "Delete local cache for finding panels and indexes". Only the keys are read to tell the records apart; the others (the text of a book, say) are not opened.
const panelCacheRecord=/^(?:panels|balloons):/,indexCacheRecord=/^(?:pdf-index|comic-index):/;
export async function findingReaderCacheSize(){
  const sizes={panels:{records:0,bytes:0},indexes:{records:0,bytes:0}};
  try{const db=await database();await new Promise((resolve,reject)=>{const transaction=db.transaction(cacheStoreName,'readonly'),store=transaction.objectStore(cacheStoreName),request=store.openKeyCursor();request.onsuccess=()=>{const cursor=request.result;if(!cursor)return;const key=String(cursor.key),part=panelCacheRecord.test(key)?sizes.panels:indexCacheRecord.test(key)?sizes.indexes:null;if(part){const read=store.get(cursor.key);read.onsuccess=()=>{part.records++;try{part.bytes+=JSON.stringify(read.result)?.length||0;}catch{}};}cursor.continue();};request.onerror=()=>reject(request.error);transaction.oncomplete=()=>resolve();transaction.onerror=()=>reject(transaction.error);transaction.onabort=()=>reject(transaction.error);});}
  catch(error){console.warn('The caches for panels and indexes could not be measured:',error);}
  return sizes;
}
export async function clearFindingReaderCache(){
  const db=await database();await new Promise((resolve,reject)=>{const transaction=db.transaction(cacheStoreName,'readwrite'),store=transaction.objectStore(cacheStoreName),request=store.openKeyCursor();request.onsuccess=()=>{const cursor=request.result;if(!cursor)return;const key=String(cursor.key);if(panelCacheRecord.test(key)||indexCacheRecord.test(key))store.delete(cursor.key);cursor.continue();};request.onerror=()=>reject(request.error);transaction.oncomplete=()=>resolve();transaction.onerror=()=>reject(transaction.error);transaction.onabort=()=>reject(transaction.error);});
}
