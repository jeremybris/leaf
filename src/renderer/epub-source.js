import ePub from 'epubjs';
import { readerCacheKey, getReaderCache, setReaderCache } from './offline-store.js';

// epub.js decides how to open a book from the *shape* of its input. A string URL without a
// ".epub" extension (like /api/book/<id>/file) is treated as an unpacked directory, so it tries
// to fetch <url>/META-INF/container.xml, gets a 404, and never loads. Always hand it the bytes.
export async function fetchBookBytes(url){
  const response=await fetch(url);
  if(!response.ok){let message='This book file could not be read from the library.';try{message=(await response.json()).error||message;}catch{}throw new Error(message);}
  return response.arrayBuffer();
}

// epub.js never settles book.opened / book.ready when a file fails to open; it only emits
// "openFailed". Wrap it so a damaged or unsupported EPUB rejects instead of hanging forever.
export async function openEpubDocument(data){
  const publication=ePub(data);
  try{await new Promise((resolve,reject)=>{publication.on('openFailed',()=>reject(new Error('This EPUB could not be opened. The file may be damaged or incomplete.')));publication.opened.then(resolve,reject);});}
  catch(error){publication.destroy();throw error;}
  return publication;
}

// Pagination ("locations") is the slow part of opening an EPUB: epub.js walks every section of the book
// to place a marker every 1500 characters. It used to run twice on a first open (once for the library's
// page count, once for the reader) and again on every later open. The result only depends on the file,
// so it is generated once per book and reloaded from the local cache afterwards.
const LOCATION_INTERVAL=1500,generating=new Map();
export async function loadEpubLocations(publication,book){
  await publication.ready;
  const key=book?.id?readerCacheKey('epub-locations',book):null;
  const load=saved=>{if(typeof saved!=='string'||saved.length<=2)return false;try{publication.locations.load(saved);return publication.locations.length()>0;}catch{return false;}};
  if(key){
    if(load(await getReaderCache(key)))return publication.locations;
    // The library's page count and the reader can ask for the same book at once; let the second wait for the first.
    const pending=generating.get(key);if(pending&&load(await pending.catch(()=>null)))return publication.locations;
  }
  const work=(async()=>{await publication.locations.generate(LOCATION_INTERVAL);const saved=publication.locations.save();if(key&&publication.locations.length()>0)await setReaderCache(key,saved);return saved;})();
  if(key){const tracked=work.catch(()=>null).finally(()=>{if(generating.get(key)===tracked)generating.delete(key);});generating.set(key,tracked);}
  await work;
  return publication.locations;
}
