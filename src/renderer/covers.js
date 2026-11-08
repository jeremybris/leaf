import { fetchBookBytes, openEpubDocument } from './epub-source.js';
import { acquirePdfDocument, releasePdfDocument } from './pdf-documents.js';
import { toJpeg } from 'html-to-image';
import { openArchive, archiveImageEntries } from './archive.js';
import { pdfCoverOnThread } from './pdf-cover-pool.js';

if(!Map.prototype.getOrInsertComputed)Object.defineProperty(Map.prototype,'getOrInsertComputed',{configurable:true,writable:true,value:function(key,callback){if(this.has(key))return this.get(key);const value=callback(key);this.set(key,value);return value;}});
if(!WeakMap.prototype.getOrInsertComputed)Object.defineProperty(WeakMap.prototype,'getOrInsertComputed',{configurable:true,writable:true,value:function(key,callback){if(this.has(key))return this.get(key);const value=callback(key);this.set(key,value);return value;}});
// A cover is painted on a canvas the CPU keeps (willReadFrequently): reading a graphics-card canvas back to encode it held the window's one thread for about 15 ms per cover, three times as long as the CPU canvas needs, and with a few thousand books to cover that thread was the slowest part of the whole scan.
function coverCanvas(width,height){const canvas=document.createElement('canvas');canvas.width=width;canvas.height=height;const context=canvas.getContext('2d',{willReadFrequently:true});context.fillStyle='#fff';context.fillRect(0,0,width,height);return {canvas,context};}
const coverData=canvas=>canvas.toDataURL('image/jpeg',.84);

// pdf.js paints a page in slices of 15 ms and waits for an animation frame between them. A window that is minimized or covered by others is given no frames, so every PDF cover stopped half way until the window was looked at again (a scan of a few hundred PDFs "stalled" for minutes and then finished within a second). The cover is painted as for printing, which waits for no frame, and its slices are separated by a message instead: a hidden window still gets those, and the window's other work still gets its turn between two slices.
const sliceChannel=new MessageChannel(),slicesWaiting=[];sliceChannel.port1.onmessage=()=>{const next=slicesWaiting.shift();if(next)next();};
const continueSoon=resume=>{slicesWaiting.push(resume);sliceChannel.port2.postMessage(0);};
// The covers of the PDFs in a library are made on threads of their own (pdf-cover-pool.js). A book of 1 GiB or more, a page the threads cannot paint faithfully and any trouble with the threads are left to the window, which paints the page as it always did.
const THREAD_COVER_LIMIT_BYTES=1024*1024*1024;
async function pdfCover(book){
  const url='/api/book/'+book.id+'/file';
  if(!(Number(book.bytes)>=THREAD_COVER_LIMIT_BYTES)){try{return await pdfCoverOnThread(url);}catch{}}
  try{
    const documentProxy=await acquirePdfDocument(url,{url}),page=await documentProxy.getPage(1),base=page.getViewport({scale:1});
    const viewport=page.getViewport({scale:Math.min(1.2,380/base.width,540/base.height)}),{canvas,context}=coverCanvas(Math.ceil(viewport.width),Math.ceil(viewport.height));
    const painting=page.render({canvasContext:context,viewport,background:'rgb(255,255,255)',intent:'print'});painting.onContinue=continueSoon;await painting.promise;
    try{return coverData(canvas);}finally{page.cleanup();}
  }finally{releasePdfDocument(url);}
}

const rasterImage=/\.(jpe?g|png|gif|webp|bmp|avif)$/i;
// Prefer the image the book itself calls its cover; most EPUBs open on exactly that picture.
async function epubCoverImage(publication){
  let target=null;
  // 1. The cover declared in the package document (EPUB 3 properties="cover-image", or the EPUB 2 <meta name="cover">).
  try{await publication.loaded.cover;if(publication.cover)target=publication.cover;}catch{}
  // 2. Otherwise the first image on the first page, which is how many books without a declared cover present one.
  if(!target){
    const section=publication.spine?.spineItems?.[0];
    if(section){
      try{const contents=await section.load(publication.load.bind(publication)),node=contents?.querySelector?.('img[src],image'),src=node?.getAttribute('src')||node?.getAttribute('xlink:href')||node?.getAttribute('href');if(src&&!/^(data|https?|blob):/i.test(src))target=new URL(src,'file://'+section.url).pathname;}catch{}
    }
  }
  if(!target||!rasterImage.test(target))return null;
  const blob=await publication.archive?.getBlob(target);
  return blob?imageCover(target,new Uint8Array(await blob.arrayBuffer())):null;
}
// 3. Last resort for books that open on text: paint the first page and photograph it.
async function epubRenderedCover(publication){
  const host=document.createElement('div');host.className='cover-render-stage';host.style.cssText='position:fixed;left:-10000px;top:0;width:540px;height:760px;overflow:hidden;background:#fff;pointer-events:none;z-index:-1';document.body.appendChild(host);let rendition;
  try{
    rendition=publication.renderTo(host,{width:540,height:760,flow:'paginated',spread:'none',allowScriptedContent:false});
    rendition.themes.default({'body':{'font-family':'Georgia,serif','line-height':'1.55','color':'#282720'}});
    await rendition.display();await publication.ready;
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    const frame=host.querySelector('iframe'),body=frame?.contentDocument?.body;if(!body)throw new Error('Could not render the first EPUB page');
    // cacheBust appends a query string to every image URL; epub.js serves book images from blob: URLs, which a query string breaks.
    return await toJpeg(body,{width:540,height:760,backgroundColor:'#fff',quality:.84,pixelRatio:.72,cacheBust:false});
  }finally{rendition?.destroy();host.remove();}
}
async function epubCover(book){
  const publication=await openEpubDocument(await fetchBookBytes('/api/book/'+book.id+'/file'));
  try{return (await epubCoverImage(publication))||(await epubRenderedCover(publication));}
  finally{publication.destroy();}
}

async function archiveCover(book){
  // (peek: the library gives the list of pages and the first picture of any archive, whatever its size, without the rest of it)
  const archive=await openArchive('/api/book/'+book.id+'/file',book.filename,{bytes:book.bytes,peek:true});
  try{const files=await archiveImageEntries(archive);if(!files.length)throw new Error('The archive has no image pages');
    // The first page is the cover; if it cannot be decoded, the next readable page stands in for it.
    let lastError=null;for(const entry of files.slice(0,3)){try{const file=await entry.file.extract();return await imageCover(entry.path+entry.file.name,file);}catch(error){lastError=error;}}
    throw new Error('The first pages could not be decoded as images'+(lastError?.message?' ('+lastError.message+')':''));}
  finally{await archive.close();}
}
async function imageCover(name,bytes){
  const mime=/\.png$/i.test(name)?'image/png':/\.webp$/i.test(name)?'image/webp':/\.gif$/i.test(name)?'image/gif':/\.bmp$/i.test(name)?'image/bmp':'image/jpeg',bitmap=await createImageBitmap(new Blob([bytes],{type:mime}));
  try{const scale=Math.min(1,380/bitmap.width,540/bitmap.height),{canvas,context}=coverCanvas(Math.max(1,Math.round(bitmap.width*scale)),Math.max(1,Math.round(bitmap.height*scale)));context.drawImage(bitmap,0,0,canvas.width,canvas.height);return coverData(canvas);}finally{bitmap.close();}
}
async function imageFileCover(book){const response=await fetch('/api/book/'+book.id+'/file');if(!response.ok)throw new Error('Could not read the image');return imageCover(book.filename,new Uint8Array(await response.arrayBuffer()));}

const unsupportedCoverFormats={MOBI:'Leaf does not generate covers from MOBI files.',AZW:'Leaf does not generate covers from AZW files.',AZW3:'Leaf does not generate covers from AZW3 files.',FB2:'Leaf does not generate covers from FB2 files.'};
// Resolves to a data URL, or throws with the reason no cover could be made (the reason goes into the cover scan log).
export async function createFirstPageCover(book){
  if(book.format==='PDF')return pdfCover(book);
  if(book.format==='EPUB'||book.format==='KEPUB')return epubCover(book);
  if(['CBR','CBZ','ZIP','RAR','RAR5','7Z'].includes(book.format))return archiveCover(book);
  if(['JPG','JPEG','PNG','GIF','WEBP','BMP','AVIF'].includes(book.format))return imageFileCover(book);
  throw new Error(unsupportedCoverFormats[book.format]||('Leaf does not generate covers from '+book.format+' files.'));
}
