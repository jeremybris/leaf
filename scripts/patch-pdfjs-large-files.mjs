import fs from 'node:fs';
import path from 'node:path';

const workerPath = path.join(process.cwd(), 'node_modules', 'pdfjs-dist', 'legacy', 'build', 'pdf.worker.mjs');
if (!fs.existsSync(workerPath)) throw new Error('PDF.js worker was not found. Install the project dependencies before building.');

let source = fs.readFileSync(workerPath, 'utf8');
const unpatched = source;
// Each patch below is safe to run again: it is skipped when the worker already carries it.
const hasSparseBuffers = source.includes('class SparseByteBuffer {') && source.includes('this.bytes instanceof SparseByteBuffer ? this.bytes : this.bytes.buffer');

function replaceExactly(before, after, label) {
  if (source.includes(after)) return;
  const occurrences = source.split(before).length - 1;
  if (occurrences !== 1) throw new Error(`Expected one ${label} in the PDF.js worker, found ${occurrences}. The PDF.js version may have changed.`);
  source = source.replace(before, after);
}

const sparseBuffer = `class SparseByteBuffer {
  constructor(length, pageSize = 1024 * 1024) {
    this.length = length;
    this.byteLength = length;
    this.pageSize = pageSize;
    this.pages = new Map();
    return new Proxy(this, {
      get(target, property, receiver) {
        if (typeof property === "string" && /^(0|[1-9]\\d*)$/.test(property)) {
          return target.getByte(Number(property));
        }
        return Reflect.get(target, property, receiver);
      },
      set(target, property, value, receiver) {
        if (typeof property === "string" && /^(0|[1-9]\\d*)$/.test(property)) {
          target.setByte(Number(property), value);
          return true;
        }
        return Reflect.set(target, property, value, receiver);
      }
    });
  }
  getByte(index) {
    if (index < 0 || index >= this.length) return undefined;
    const pageIndex = Math.floor(index / this.pageSize);
    return this.pages.get(pageIndex)?.[index - pageIndex * this.pageSize] ?? 0;
  }
  setByte(index, value) {
    if (index < 0 || index >= this.length) return;
    const pageIndex = Math.floor(index / this.pageSize), pageStart = pageIndex * this.pageSize;
    let page = this.pages.get(pageIndex);
    if (!page) {
      page = new Uint8Array(Math.min(this.pageSize, this.length - pageStart));
      this.pages.set(pageIndex, page);
    }
    page[index - pageStart] = Number(value) & 255;
  }
  set(source, offset = 0) {
    if (source instanceof ArrayBuffer) source = new Uint8Array(source);
    else if (!ArrayBuffer.isView(source)) source = new Uint8Array(source);
    for (let sourceOffset = 0; sourceOffset < source.length;) {
      const targetOffset = offset + sourceOffset;
      if (targetOffset < 0 || targetOffset >= this.length) break;
      const pageIndex = Math.floor(targetOffset / this.pageSize), pageStart = pageIndex * this.pageSize;
      const pageOffset = targetOffset - pageStart;
      const count = Math.min(source.length - sourceOffset, this.pageSize - pageOffset, this.length - targetOffset);
      let page = this.pages.get(pageIndex);
      if (!page) {
        page = new Uint8Array(Math.min(this.pageSize, this.length - pageStart));
        this.pages.set(pageIndex, page);
      }
      page.set(source.subarray(sourceOffset, sourceOffset + count), pageOffset);
      sourceOffset += count;
    }
  }
  subarray(begin = 0, end = this.length) {
    begin = Number.isFinite(Number(begin)) ? Math.trunc(Number(begin)) : 0;
    end = Number.isFinite(Number(end)) ? Math.trunc(Number(end)) : this.length;
    begin = begin < 0 ? Math.max(this.length + begin, 0) : Math.min(begin, this.length);
    end = end < 0 ? Math.max(this.length + end, 0) : Math.min(end, this.length);
    if (end <= begin) return new Uint8Array(0);
    const result = new Uint8Array(end - begin);
    for (let targetOffset = 0; targetOffset < result.length;) {
      const sourceOffset = begin + targetOffset, pageIndex = Math.floor(sourceOffset / this.pageSize);
      const pageStart = pageIndex * this.pageSize, pageOffset = sourceOffset - pageStart;
      const count = Math.min(result.length - targetOffset, this.pageSize - pageOffset);
      const page = this.pages.get(pageIndex);
      if (page) result.set(page.subarray(pageOffset, pageOffset + count), targetOffset);
      targetOffset += count;
    }
    return result;
  }
}
`;

if (!hasSparseBuffers) {
replaceExactly('class Stream extends BaseStream {', `${sparseBuffer}class Stream extends BaseStream {`, 'Stream declaration');
replaceExactly(
  'this.bytes = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);',
  'this.bytes = arrayBuffer instanceof SparseByteBuffer || arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);',
  'Stream byte storage',
);
replaceExactly(
  `clone() {
    return new Stream(this.bytes.buffer, this.start, this.end - this.start, this.dict.clone());
  }`,
  `clone() {
    if (this.bytes instanceof SparseByteBuffer) {
      const stream = this.makeSubStream(this.start, this.end - this.start, this.dict?.clone?.() || null);
      stream.pos = this.pos;
      return stream;
    }
    return new Stream(this.bytes.buffer, this.start, this.end - this.start, this.dict.clone());
  }`,
  'Stream clone',
);
replaceExactly(
  `makeSubStream(start, length, dict = null) {
    return new Stream(this.bytes.buffer, start, length, dict);
  }`,
  `makeSubStream(start, length, dict = null) {
    return new Stream(this.bytes instanceof SparseByteBuffer ? this.bytes : this.bytes.buffer, start, length, dict);
  }`,
  'Stream substream',
);
replaceExactly(
  'super(new Uint8Array(length), 0, length, null);',
  'super(new SparseByteBuffer(length), 0, length, null);',
  'ChunkedStream allocation',
);
replaceExactly(
  'new Uint8Array(stream.bytes.buffer, stream.start, stream.end - stream.start)',
  'stream.getByteRange(stream.start, stream.end)',
  'stream byte hashing',
);
}
// Saving pen markings appends them to the file's own bytes (an incremental update), which must be a real Uint8Array:
// a document loaded in ranges keeps its bytes in the sparse buffer above, which has no .at() and cannot be copied
// with Uint8Array.set(). Saving asks for the whole file first, so every byte is there when this runs.
replaceExactly(
  'originalData: stream.bytes,',
  'originalData: stream.bytes instanceof SparseByteBuffer ? stream.bytes.subarray(0, stream.bytes.length) : stream.bytes,',
  'saved document bytes',
);

// Rotating a book: the reader puts the number of degrees to turn every page by (90, 180 or 270) into the annotation storage under "leaf-page-rotation" while it saves. Each page is then
// written again, as an incremental update like the pen's, with its own /Rotate (what it was, inherited or not, plus the turn); nothing else of the file is changed.
replaceExactly(
  `promises.push(pdfManager.getPage(pageIndex).then(function (page) {
            const task = new WorkerTask(\`Save: page \${pageIndex}\`);`,
  `promises.push(pdfManager.getPage(pageIndex).then(function (page) {
            const leafTurn = annotationStorage && typeof annotationStorage.get === "function" ? annotationStorage.get("leaf-page-rotation") : null;
            if (Number.isInteger(leafTurn) && leafTurn % 90 === 0 && leafTurn % 360 !== 0 && page.ref) {
              const leafRotated = page.pageDict.clone();
              leafRotated.set("Rotate", ((page.rotate + leafTurn) % 360 + 360) % 360);
              changes.put(page.ref, { data: leafRotated });
            }
            const task = new WorkerTask(\`Save: page \${pageIndex}\`);`,
  'saving page rotation',
);

// A cross-reference stream stores every object's byte offset in a few bytes; PDF.js assembled them with
// `offset << 8 | byte`, which is 32-bit signed arithmetic in JavaScript: an offset of 2 GiB or more came out
// negative, every object past that point looked misplaced, and the file was taken for damaged, so PDF.js asked
// for the whole file to rebuild its table (a 3.6 GB book never opened). Multiplying keeps the full value.
replaceExactly('offset = offset << 8 | offsetByte;', 'offset = offset * 256 + offsetByte;', 'XRef stream offset decoding');

if (source === unpatched) {
  console.log('PDF.js worker already supports large files.');
} else {
  fs.writeFileSync(workerPath, source, 'utf8');
  console.log('Patched PDF.js for large files' + (hasSparseBuffers ? '' : ' (document ranges in sparse 1 MiB segments)') + ' (cross-reference offsets past 2 GiB).');
}
