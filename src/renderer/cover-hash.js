// Whether two covers are the same picture. A cover is boiled down to a "difference hash": the picture shrunk to nine
// columns by eight rows of grey, and for each row, whether each cell is brighter than the one to its right — 64 bits
// that stay the same through resizing, recompression and small changes of brightness, and differ for a different
// picture. Two covers are alike when few of the bits differ.

export const HASH_COLUMNS = 9, HASH_ROWS = 8, ALIKE_DISTANCE = 10;   // (of 64 bits; two scans of one cover differ by a handful, two covers by about half)

// The hash of a picture given as RGBA pixels `w` wide and `h` tall (any size: the cells are averages over the picture). 16 hex digits.
export function coverHash(data, w, h) {
  if (!data || !w || !h) return '';
  const cell = new Float64Array(HASH_COLUMNS * HASH_ROWS), count = new Float64Array(HASH_COLUMNS * HASH_ROWS);
  for (let y = 0; y < h; y++) {
    const row = Math.min(HASH_ROWS - 1, Math.floor(y * HASH_ROWS / h));
    for (let x = 0; x < w; x++) {
      const column = Math.min(HASH_COLUMNS - 1, Math.floor(x * HASH_COLUMNS / w)), p = (y * w + x) * 4, at = row * HASH_COLUMNS + column;
      cell[at] += (data[p] * 299 + data[p + 1] * 587 + data[p + 2] * 114) / 1000; count[at]++;
    }
  }
  let bits = '';
  for (let row = 0; row < HASH_ROWS; row++) {
    let byte = 0;
    for (let column = 0; column < HASH_COLUMNS - 1; column++) {
      const left = cell[row * HASH_COLUMNS + column] / Math.max(1, count[row * HASH_COLUMNS + column]), right = cell[row * HASH_COLUMNS + column + 1] / Math.max(1, count[row * HASH_COLUMNS + column + 1]);
      byte = (byte << 1) | (left > right ? 1 : 0);
    }
    bits += byte.toString(16).padStart(2, '0');
  }
  return bits;
}

// How many of the 64 bits differ (64 when either hash is missing).
export function hashDistance(a, b) {
  if (!a || !b || a.length !== b.length) return 64;
  let distance = 0;
  for (let i = 0; i < a.length; i += 2) { let bits = parseInt(a.slice(i, i + 2), 16) ^ parseInt(b.slice(i, i + 2), 16); while (bits) { distance += bits & 1; bits >>= 1; } }
  return distance;
}

// Whether two covers are the same picture: true, false, or null when either is not known yet.
export function coversAlike(a, b, limit = ALIKE_DISTANCE) {
  if (!a || !b) return null;
  return hashDistance(a, b) <= limit;
}
