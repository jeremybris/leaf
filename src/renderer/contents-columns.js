// The column of page numbers of a contents page that was recognised from a picture (a scanned book).
//
// The text recognizer reads such a page as a whole, and a whole page of small type, leader dots and faded print comes out in pieces: some entries are read, others are not, and a number is only ever as good as the line around it.
// What the eye finds first on a contents page is the column of page numbers: right-aligned, one to a row, running upwards from the top of the list to the bottom. So the column is found again, row by row, in the picture itself:
//   - the numbers the first reading did find say where the column is (numberColumnOf);
//   - the ink in that narrow strip falls into one band per row (inkBands, numberRows), whatever the recognizer made of it;
//   - the number of each band is cut out of its row by its own ink (numberExtent), read alone several ways (one word and one line, digits only, as printed and lifted from the background, at several sizes), and the readings vote (voteNumber);
//   - the numbers must run upwards: a faded digit is repaired by the rows around it (and by the bookmarks of the book, when it has them), a row that cannot be a page number is dropped, and so is a reading that half of the readings or fewer agree on unless a bookmark confirms it (orderNumbers);
//   - the title of each row is read from the picture to the left of its number, as far as the dot leaders (readTitles, titleEnd, titleOf, labelQuality); the bookmark that points at the same page gives its title when the book has bookmarks, and a title that cannot be read is called "Page N" (chooseLabel).
//   - a page's entries are then the rows of its columns and nothing else (refineContentsPage).
// Every row with a page number is an entry; what is a chapter and what a section is decided afterwards by the rules of chapters.js, which take a list in which nothing sets one entry apart from another as a list of chapters.
//
// Nothing here touches the page or the recognizer: the picture, the recognizer and the thresholding are handed in (`ports`), so that the same code runs in the reader and in the tests.

const digitsOf = number => String(number).length;
const median = values => { const sorted = values.filter(Number.isFinite).sort((a, b) => a - b); return sorted.length ? (sorted.length % 2 ? sorted[(sorted.length - 1) >> 1] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2) : NaN; };
const percentile = (values, share) => { const sorted = values.filter(Number.isFinite).sort((a, b) => a - b); return sorted.length ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(sorted.length * share)))] : NaN; };

export function editDistance(a, b) {
  a = String(a); b = String(b); let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { const row = [i]; for (let j = 1; j <= b.length; j++) row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); previous = row; }
  return previous[b.length];
}

// ---- Where the column is ----------------------------------------------------------------------------------------------------------------------------------------------
// From the entries the first reading made (see extractContentsEntries): the numbers among them whose right edges line up are the column (the others are numbers of the running text: a street, a year, an ISBN).
// Returns { right, left, digitWidth, height, members } in the units of the entries (points of the page), or null when no three numbers line up and run upwards down the page.
export function numberColumnOf(entries, { pageWidth, total }) {
  const cells = (entries || []).filter(entry => Number.isFinite(entry.number) && entry.number >= 1 && entry.number <= total && entry.numberBox && Number.isFinite(entry.numberBox.right) && !entry.rotated);
  if (cells.length < 3) return null;
  const tolerance = Math.max(3, pageWidth * 0.012), sorted = cells.slice().sort((a, b) => a.numberBox.right - b.numberBox.right), clusters = [];
  for (const cell of sorted) { const last = clusters[clusters.length - 1]; if (last && cell.numberBox.right - last.members[last.members.length - 1].numberBox.right <= tolerance && cell.numberBox.right - last.members[0].numberBox.right <= tolerance * 2) last.members.push(cell); else clusters.push({ members: [cell] }); }
  let best = null;
  for (const cluster of clusters) {
    if (cluster.members.length < 3) continue;
    const ordered = cluster.members.slice().sort((a, b) => a.order - b.order); let pairs = 0, rising = 0;
    for (let i = 1; i < ordered.length; i++) { pairs++; if (ordered[i].number > ordered[i - 1].number) rising++; }
    const share = pairs ? rising / pairs : 0, distinct = new Set(cluster.members.map(entry => entry.number)).size / cluster.members.length;
    if (share < 0.6 || distinct < 0.6) continue;
    const score = cluster.members.length * share * distinct; if (!best || score > best.score) best = { ...cluster, score };
  }
  if (!best) return null;
  const widths = best.members.map(entry => (entry.numberBox.right - entry.numberBox.left) / digitsOf(entry.number)), heights = best.members.map(entry => entry.numberBox.top - entry.numberBox.bottom);
  return { right: median(best.members.map(entry => entry.numberBox.right)), left: Math.min(...best.members.map(entry => entry.numberBox.left)), digitWidth: median(widths) || 5, height: median(heights) || 8, members: best.members, tolerance };
}

// A rule or a frame running down beside the numbers is ink on every row and would join every row into one band: vertical runs of ink far longer than a digit are taken out. (`minRun`: pixels.)
export function clearRules(ink, width, height, minRun) {
  for (let x = 0; x < width; x++) {
    let start = -1;
    for (let y = 0; y <= height; y++) {
      const on = y < height && ink[y * width + x] === 1;
      if (on && start < 0) start = y;
      if (!on && start >= 0) { if (y - start >= minRun) for (let k = start; k < y; k++) ink[k * width + x] = 0; start = -1; }
    }
  }
}

// ---- Rows --------------------------------------------------------------------------------------------------------------------------------------------------------------
// `ink` is a Uint8Array of the pixels of a strip, 1 where there is ink (what thresholding made black). Returns the runs of rows that carry ink: [{ top, bottom }] in strip pixels.
export function inkBands(ink, width, height) {
  const floor = Math.max(2, Math.round(width * 0.04)), counts = new Uint32Array(height);
  for (let y = 0; y < height; y++) { let n = 0; for (let x = 0; x < width; x++) n += ink[y * width + x]; counts[y] = n; }
  const bands = []; let start = -1;
  for (let y = 0; y <= height; y++) { const on = y < height && counts[y] >= floor; if (on && start < 0) start = y; if (!on && start >= 0) { bands.push({ top: start, bottom: y - 1 }); start = -1; } }
  // a digit with a hairline gap in it (a faded print) is one band, not two
  const merged = []; for (const band of bands) { const last = merged[merged.length - 1]; if (last && band.top - last.bottom <= 2) last.bottom = band.bottom; else merged.push({ ...band }); }
  return merged;
}
// The bands that are rows of numbers: as tall as the digits (the tall ones; specks and the edge of a frame are not), and no closer to each other than the rows of a list are. Returns [{ top, bottom, center, height }] and the pitch (the distance between rows).
export function numberRows(bands) {
  const sized = bands.map(band => ({ ...band, height: band.bottom - band.top + 1, center: (band.top + band.bottom) / 2 })).filter(band => band.height >= 4);
  if (!sized.length) return { rows: [], pitch: NaN, height: NaN };
  const heights = sized.map(band => band.height), reference = percentile(heights, 0.6), tall = sized.filter(band => band.height >= reference * 0.62 && band.height <= reference * 1.8);
  if (!tall.length) return { rows: [], pitch: NaN, height: reference };
  const gaps = []; for (let i = 1; i < tall.length; i++) gaps.push(tall[i].center - tall[i - 1].center);
  const smallest = gaps.length ? Math.min(...gaps.filter(gap => gap >= reference * 0.8)) : NaN, pitch = Number.isFinite(smallest) ? median(gaps.filter(gap => gap <= smallest * 1.35)) : reference * 1.6;
  const rows = []; for (const band of tall) { const last = rows[rows.length - 1]; if (last && band.center - last.center < pitch * 0.7) { if (band.height > last.height) rows[rows.length - 1] = band; } else rows.push(band); }
  return { rows, pitch, height: reference };
}
// Where the number of a row stands: the columns of ink that are tall (as tall as a third of the row at least: the dots of the leaders are not), taken from the right edge of the strip while the gaps between glyphs stay small.
// `ink` is the strip's ink, `top` and `bottom` the row in its pixels. Returns { left, right } (strip pixels, `right` the last column of ink), or null when the row has no such ink; what lies further left than `widest` pixels from the right edge is not part of the number.
export function numberExtent(ink, width, top, bottom, widest = Infinity) {
  const height = bottom - top + 1, tall = Math.max(3, Math.round(height * 0.3)), runs = []; let start = -1, end = -1;
  for (let x = 0; x <= width; x++) {
    let on = false; if (x < width) { let n = 0; for (let y = top; y <= bottom; y++) n += ink[y * width + x]; on = n >= tall; }
    if (on) { if (start < 0) start = x; end = x; } else if (start >= 0 && (x - end > 1 || x === width)) { runs.push({ left: start, right: end }); start = -1; }
  }
  if (!runs.length) return null;
  const gap = Math.max(4, height * 0.45); let first = runs.length - 1; while (first > 0 && runs[first].left - runs[first - 1].right <= gap) first--;
  const right = runs[runs.length - 1].right; while (first < runs.length - 1 && right - runs[first].left + 1 > widest) first++;
  return { left: runs[first].left, right };
}
// Dot leaders ("........") run along the baseline: ink in the lower part of the row and next to none above it. `ink` is the strip to the left of the numbers, `top` and `bottom` the row in its pixels.
export function hasLeaders(ink, width, top, bottom) {
  const middle = top + Math.round((bottom - top + 1) * 0.5); let upper = 0, lower = 0;
  for (let y = top; y <= bottom; y++) for (let x = 0; x < width; x++) if (ink[y * width + x]) { if (y < middle) upper++; else lower++; }
  return lower >= 3 && upper <= lower * 0.25;
}

// ---- Numbers -----------------------------------------------------------------------------------------------------------------------------------------------------------
// Several readings of one number (strings): the one that most of them agree on. Returns { text, share, candidates: [{ text, count }] } or null when none of them is a number.
export function voteNumber(reads) {
  const counts = new Map(); let total = 0;
  for (const read of reads || []) { const digits = String(read || '').replace(/\D/g, ''); if (!digits || digits.length > 4) continue; counts.set(digits, (counts.get(digits) || 0) + 1); total++; }
  if (!total) return null;
  const candidates = [...counts.entries()].map(([text, count]) => ({ text, count })).sort((a, b) => b.count - a.count || b.text.length - a.text.length);
  return { text: candidates[0].text, share: candidates[0].count / total, candidates };
}
// The page numbers of the rows, top to bottom, made to run upwards. `readings` are what voteNumber said of each row (null: nothing readable); `hints` are the numbers the bookmarks of the book say its chapters begin on (printed numbers).
// A number is kept when it was read clearly; a faded one is repaired by the rows around it: the numbers that fit between its neighbours and look like what was read (a digit lost or misread: "1" or "24" for 15 or 29), preferring the numbers the bookmarks give.
// Returns one { number, share, repaired } or null per row.
// what a reading costs when half of the readings or fewer agree on it: more than leaving the row out, so that only a bookmark's confirmation (or the rows around it) can make it a number
const DOUBTFUL = 1.8;
// what the same number twice in a row costs: more than a repair by the bookmarks, less than leaving the row out, so that only a number that was read clearly stands twice
const SAME_PAGE = 1.2;
export function orderNumbers(readings, { total, hints = [] }) {
  const hintSet = new Set(hints.filter(Number.isFinite)), rows = readings.length, options = [];
  for (const reading of readings) {
    const found = new Map();
    if (reading) { for (const candidate of reading.candidates.slice(0, 4)) { const value = Number(candidate.text); if (value >= 1 && value <= total) { const share = candidate.count / Math.max(1, reading.candidates.reduce((sum, c) => sum + c.count, 0)); found.set(value, { value, cost: (1 - share) * 1.2 + (share <= 0.5 && !hintSet.has(value) ? DOUBTFUL : 0), read: true }); } }
      // a bookmark repairs a reading that lost a digit or misread one (the bookmark's page is as long as the reading or longer): a reading of more digits than the bookmark's page is another page, not a damaged one
      for (const hint of hintSet) { const near = reading.candidates.some(candidate => candidate.text.length <= String(hint).length && (editDistance(candidate.text, hint) <= 1 || (candidate.text.length < String(hint).length && (String(hint).startsWith(candidate.text) || String(hint).endsWith(candidate.text))))); if (near && !found.has(hint)) found.set(hint, { value: hint, cost: 0.35, read: false }); } }
    // a row whose number could not be read at all may still take a number the bookmarks give: the rows around it say which
    if (!reading) for (const hint of hintSet) found.set(hint, { value: hint, cost: 1.1, read: false });
    // a clearly read number that no bookmark confirms is dearer when a bookmark's page lies one digit away from it
    if (hintSet.size) for (const option of found.values()) if (option.read && !hintSet.has(option.value) && [...found.values()].some(other => hintSet.has(other.value))) option.cost += 0.6;
    options.push([...found.values()]);
  }
  // cheapest way through the rows with rising numbers (two entries may be on one page: the same number twice, at a price); a row may be left without one (its number was unreadable), at a price.
  // A layer per row: the cheapest way to have reached each "last number given so far".
  const SKIP = 2.2, trail = []; let layer = new Map([[0, { cost: 0 }]]);
  for (let i = 0; i < rows; i++) {
    const next = new Map(), step = new Map(), relax = (state, cost, from, take) => { if (!next.has(state) || cost < next.get(state).cost) { next.set(state, { cost }); step.set(state, { from, take }); } };
    for (const [last, { cost }] of layer) { relax(last, cost + SKIP, last, null); for (const option of options[i]) if (option.value >= last) relax(option.value, cost + option.cost + (option.value === last ? SAME_PAGE : 0), last, option); }
    trail.push(step); layer = next;
  }
  let state = [...layer.entries()].sort((a, b) => a[1].cost - b[1].cost)[0][0]; const result = new Array(rows).fill(null);
  for (let i = rows - 1; i >= 0; i--) { const { from, take } = trail[i].get(state); if (take) { const reading = readings[i]; result[i] = { number: take.value, share: reading ? reading.share : 0, repaired: !(take.read && reading && reading.text === String(take.value)) }; } state = from; }
  return result;
}

// ---- Titles ------------------------------------------------------------------------------------------------------------------------------------------------------------
// How much of a reading looks like words: the share of its letters that stand in words of three letters or more made of letters only (a misread title is a string of fragments and punctuation).
export function labelQuality(label) {
  const words = String(label || '').split(/\s+/).filter(Boolean); let letters = 0, good = 0;
  for (const word of words) { const only = word.replace(/[^\p{L}]/gu, ''), count = only.length; letters += count; if (count >= 3 && /^[\p{L}][\p{L}'’&.,:;()-]*$/u.test(word) && /[aeiouyáéíóúàèìòùäöüAEIOUY]/i.test(only)) good += count; else if (count >= 1 && /^(?:a|an|of|in|on|to|or|and|the|for|by|at|it|is)$/i.test(only)) good += count; }
  return letters ? good / letters : 0;
}
// The title in the lines of a reading of a row ({ words: [{ text, confidence, box }], box }): the words from the left, each read with some confidence and made of letters; the first thing that is not (the leader dots, what the recognizer made of them, a page number) ends the line.
// Returns { text, quality }: quality is the share of the letters that stand in real-looking words, times how sure the recognizer was of them (0 to 1).
const SHORT_WORDS = /^(?:a|an|of|in|on|to|or|and|the|for|by|at|it|is|as|be|we|my|no|so|up|us|vs|&)$/i;
export function titleOf(lines) {
  const ordered = (lines || []).slice().sort((a, b) => (a.box ? a.box.y0 : 0) - (b.box ? b.box.y0 : 0)), kept = []; let letters = 0, weighted = 0;
  for (const line of ordered) {
    const words = (line.words || []).slice().sort((a, b) => (a.box ? (a.box.x0 ?? 0) : 0) - (b.box ? (b.box.x0 ?? 0) : 0));
    for (const word of words) {
      const raw = String(word.text || '').trim(), bare = raw.replace(/^[^\p{L}\p{N}&]+/u, '').replace(/[^\p{L}\p{N}&:;,!?)'’]+$/u, ''), count = (bare.match(/\p{L}/gu) || []).length, confidence = Number.isFinite(word.confidence) ? word.confidence : 100;
      if (!bare || (count === 0 && bare !== '&') || /\.{2,}|[._]{2}/.test(raw) || (count <= 2 && !SHORT_WORDS.test(bare)) || confidence < 40) break;
      kept.push(bare); letters += count; weighted += count * confidence;
    }
  }
  const joined = kept.join(' ').replace(/\s+/g, ' ').trim(); if (!joined) return { text: '', quality: 0 };
  return { text: joined, quality: Math.min(1, labelQuality(joined) * (weighted / Math.max(1, letters) / 100)) };
}
// The words of a reading of a row: leader dots and the dots' debris are not words; a page number left at the end is not part of the title.
export function cleanTitle(text) {
  let words = String(text || '').replace(/[|¦_~=•·․…]+/g, ' ').split(/\s+/).filter(Boolean);
  words = words.filter(word => !/^[.,:;'"`´‘’“”\-–—*+°^<>(){}\[\]\\\/]*$/.test(word)).map(word => word.replace(/^[.,;:'"`´]+(?=\p{L})/u, '').replace(/[.]{2,}.*$/, '').replace(/[.,:;]+$/, match => match.length > 1 ? '' : match));
  while (words.length && /^\d{1,4}$/.test(words[words.length - 1])) words.pop();
  return words.join(' ').replace(/\s+/g, ' ').trim();
}

// ---- The whole thing ---------------------------------------------------------------------------------------------------------------------------------------------------
// `page` is a picture of the page: { canvas, scale (pixels per point), width, height (points) }. `entries` are what the first reading made of it. `hints`: [{ number, label }] (the printed page and the title of each chapter bookmark of the book).
// `ports`: { makeCanvas(width, height) -> canvas, recognize(canvas, { mode, digits }) -> { lines: [{ words: [{ text, confidence, box }], box }] }, threshold(imageData) -> imageData }.
// Returns { entries, rows } (entries in the shape extractContentsEntries makes, rows with how each number was found), or null when there is no column to read.
export async function readNumberColumn({ page, entries, total, hints = [], ports, alive = () => true }) {
  const column = numberColumnOf(entries, { pageWidth: page.width, total }); if (!column) return null;
  const { canvas, scale } = page, canvasHeight = canvas.height, canvasWidth = canvas.width, maxDigits = digitsOf(total);
  // the strip: from a digit and a half to the left of the widest number to a little beyond the right edge of the column, down the whole page below the top of the list
  const slack = column.digitWidth * 0.9, right = Math.min(canvasWidth, Math.ceil((column.right + slack) * scale)), left = Math.max(0, Math.floor((column.right - (maxDigits + 0.5) * column.digitWidth * 1.05 - column.tolerance) * scale));
  const topMost = Math.max(...column.members.map(entry => entry.numberBox.top)), stripTop = Math.max(0, Math.floor((page.height - topMost - column.height * 18) * scale)), stripBottom = canvasHeight;
  if (right - left < 8 || stripBottom - stripTop < 20) return null;
  const strip = ports.makeCanvas(right - left, stripBottom - stripTop); strip.getContext('2d').drawImage(canvas, left, stripTop, right - left, stripBottom - stripTop, 0, 0, right - left, stripBottom - stripTop);
  const inked = ports.threshold(strip.getContext('2d').getImageData(0, 0, strip.width, strip.height)), ink = new Uint8Array(strip.width * strip.height); for (let i = 0; i < ink.length; i++) ink[i] = inked.data[i * 4] < 128 ? 1 : 0;
  clearRules(ink, strip.width, strip.height, Math.max(40, Math.round(column.height * scale * 5)));
  const found = numberRows(inkBands(ink, strip.width, strip.height)), { pitch, height: digitHeight } = found;
  // The rows of a list stand at the pitch of the list: a lone mark far above or below it (a running head, a folio) is no row. The rows are cut into runs where the gap is more than three pitches and a half; a run is kept when it has three rows or more or the first reading found a number of the column in it.
  const memberCentres = column.members.map(entry => (page.height - (entry.numberBox.top + entry.numberBox.bottom) / 2) * scale - stripTop), runs = [];
  for (const row of found.rows) { const last = runs[runs.length - 1]; if (last && row.center - last[last.length - 1].center <= pitch * 3.5) last.push(row); else runs.push([row]); }
  let rows = runs.filter(run => run.length >= 3 || run.some(row => memberCentres.some(centre => Math.abs(centre - row.center) <= pitch * 0.6))).flat(); if (!rows.length) rows = runs.slice().sort((a, b) => b.length - a.length)[0] || [];
  if (rows.length < 3) return null;
  // the leaders to the left of the numbers (the part of the page between the title and the column)
  const leaderWidth = Math.max(8, Math.round(column.digitWidth * 6 * scale)), leaderLeft = Math.max(0, left - leaderWidth), leaderCanvas = ports.makeCanvas(left - leaderLeft || 1, strip.height);
  let leaders = rows.map(() => false); if (left - leaderLeft >= 8) { leaderCanvas.getContext('2d').drawImage(canvas, leaderLeft, stripTop, left - leaderLeft, strip.height, 0, 0, left - leaderLeft, strip.height); const leaderInk = ports.threshold(leaderCanvas.getContext('2d').getImageData(0, 0, leaderCanvas.width, leaderCanvas.height)), flat = new Uint8Array(leaderCanvas.width * leaderCanvas.height); for (let i = 0; i < flat.length; i++) flat[i] = leaderInk.data[i * 4] < 128 ? 1 : 0; leaders = rows.map(row => hasLeaders(flat, leaderCanvas.width, row.top, row.bottom)); }
  // A list that runs on dot leaders has them on every row: the rows without them above the first or below the last leadered row are the running text (a paragraph ends in the same strip), and are not read. A row between leadered rows is a row of the list: its title may run so close to the numbers that no leaders are left.
  const leadered = leaders.filter(Boolean).length, usesLeaders = leadered >= Math.max(3, rows.length * 0.4);
  if (usesLeaders) { const first = leaders.indexOf(true), last = leaders.lastIndexOf(true), keep = rows.map((row, index) => leaders[index] || (index > first && index < last)); rows = rows.filter((row, index) => keep[index]); leaders = leaders.filter((flag, index) => keep[index]); }
  // each row read alone as a number: the strip's row as it is and thresholded, once and twice the size, as one word and as one line, digits only
  const readings = [], extents = [];
  for (let index = 0; index < rows.length; index++) {
    if (!alive()) return null;
    const row = rows[index];
    // the number is cut out of its row by its own ink, the leaders and whatever else stands to its left left behind
    const extent = numberExtent(ink, strip.width, row.top, row.bottom, (maxDigits + 1) * column.digitWidth * scale * 1.3), side = Math.max(4, Math.round(digitHeight * 0.3)), from = extent ? Math.max(0, extent.left - side) : 0, to = extent ? Math.min(strip.width, extent.right + 1 + side) : strip.width, border = Math.round(digitHeight * 0.6);
    const pad = Math.max(3, Math.round(digitHeight * 0.25)), top = Math.max(0, row.top - pad), cellHeight = Math.min(strip.height, row.bottom + pad) - top, reads = [];
    for (const [thresholded, grow] of [[[15, 0.12], 1], [null, 1], [[15, 0.12], 2], [null, 2], [[8, 0.08], 3], [[8, 0.08], 2]]) {
      const cell = ports.makeCanvas((to - from + 2 * border) * grow, (cellHeight + 2 * border) * grow), context = cell.getContext('2d'); context.fillStyle = '#fff'; context.fillRect(0, 0, cell.width, cell.height);
      const part = ports.makeCanvas(to - from, cellHeight), partContext = part.getContext('2d'); partContext.drawImage(strip, from, top, to - from, cellHeight, 0, 0, to - from, cellHeight);
      if (thresholded) partContext.putImageData(ports.threshold(partContext.getImageData(0, 0, part.width, part.height), thresholded[0], thresholded[1]), 0, 0);
      context.drawImage(part, 0, 0, part.width, part.height, border * grow, border * grow, part.width * grow, part.height * grow);
      for (const mode of ['word', 'line']) { try { const result = await ports.recognize(cell, { mode, digits: true }); reads.push(result.lines.map(line => line.words.map(word => word.text).join('')).join('')); } catch { /* a cell that cannot be read is one vote fewer */ } }
    }
    readings.push(voteNumber(reads)); extents.push(extent);
  }
  const ordered = orderNumbers(readings, { total, hints: hints.map(hint => hint.number) });
  const kept = []; for (let i = 0; i < rows.length; i++) if (ordered[i]) kept.push({ row: rows[i], index: i, ...ordered[i] });
  if (kept.length < 3) return null;
  return { column, strip: { left, top: stripTop, width: strip.width, height: strip.height }, pitch, digitHeight, rows: kept, ink, leaders, allRows: rows, readings, extents, ordered };
}

// ---- Titles and entries ------------------------------------------------------------------------------------------------------------------------------------------------
// Where the titles begin: the left edge most of the numbered entries of the first reading share (a title that was read in part starts further right, a number of the running text further left).
export function titleLeftOf(entries, column, pageWidth) {
  const lefts = column.members.map(entry => entry.box && entry.box.left).filter(left => Number.isFinite(left) && left < column.right - pageWidth * 0.2).sort((a, b) => a - b), tolerance = Math.max(4, pageWidth * 0.01);
  let best = null; for (const left of lefts) { const group = lefts.filter(other => Math.abs(other - left) <= tolerance); if (!best || group.length > best.length) best = group; }
  return best && best.length >= 2 ? Math.min(...best) - 2 : Math.max(0, column.right - pageWidth * 0.5);
}
// Where the title in a crop ends: the ink above the line the dot leaders run on is the title (the leaders sit on the baseline, and the lower part of the crop is left out of the count); a gap wider than `gap` pixels ends it.
// `ink` is the crop's ink (1 = ink), `lowerFrom` the first pixel row of the leaders' part. Returns the first pixel column after the title (0 when there is no ink at all).
export function titleEnd(ink, width, height, lowerFrom, gap) {
  let end = 0, run = 0, seen = false;
  for (let x = 0; x < width; x++) {
    let on = false; for (let y = 0; y < Math.min(height, lowerFrom) && !on; y++) if (ink[y * width + x]) on = true;
    if (on) { seen = true; end = x + 1; run = 0; } else if (seen && ++run > gap) break;
  }
  return end;
}
// The title of each kept row, read from the picture to the left of its number: the lines of text between the row above and this row's number (a title may take two lines, the number standing on the second), read as a block, as the page is and thresholded; the better reading is kept.
// Returns an array, one { text, quality } per kept row of `found` (text '' when nothing readable stands there).
export async function readTitles({ page, found, titleLeft, ports, alive = () => true }) {
  const { canvas, scale } = page, left = Math.max(0, Math.floor(titleLeft * scale)), right = Math.max(left + 8, found.strip.left), titles = [];
  for (const item of found.rows) {
    if (!alive()) return titles;
    const row = item.row, previous = found.allRows[item.index - 1], gap = previous ? row.top - previous.bottom : 0, digit = found.digitHeight;
    const topOf = gap > digit * 1.8 ? Math.max(previous.bottom + 3, row.top - digit * 2.2) : row.top - digit * 0.4, top = Math.max(0, Math.floor(found.strip.top + topOf)), bottom = Math.min(canvas.height, Math.ceil(found.strip.top + row.bottom + digit * 0.4)), height = bottom - top; let width = right - left;
    if (width < 8 || height < 6) { titles.push({ text: '', quality: 0 }); continue; }
    // the title ends where the ink above the leaders' line does: the crop is cut there, so that the leaders are not read at all
    let reach = width;
    try {
      const whole = ports.makeCanvas(width, height), wholeContext = whole.getContext('2d'); wholeContext.drawImage(canvas, left, top, width, height, 0, 0, width, height);
      const inked = ports.threshold(wholeContext.getImageData(0, 0, width, height)), flat = new Uint8Array(width * height); for (let i = 0; i < flat.length; i++) flat[i] = inked.data[i * 4] < 128 ? 1 : 0;
      const lowerFrom = Math.round(found.strip.top + row.top + (row.bottom - row.top + 1) * 0.55 - top), ends = titleEnd(flat, width, height, lowerFrom, Math.max(6, digit * 1.6));
      if (ends >= 8) reach = Math.min(width, ends + Math.round(digit * 0.4));
    } catch { /* the whole width is read */ }
    width = reach;
    let best = { text: '', quality: 0 };
    for (const [thresholded, grow] of [[null, 1], [[15, 0.12], 1], [[10, 0.08], 1.5]]) {
      const crop = ports.makeCanvas(Math.round(width * grow), Math.round(height * grow)), context = crop.getContext('2d'); context.fillStyle = '#fff'; context.fillRect(0, 0, crop.width, crop.height);
      const part = ports.makeCanvas(width, height), partContext = part.getContext('2d'); partContext.drawImage(canvas, left, top, width, height, 0, 0, width, height);
      if (thresholded) partContext.putImageData(ports.threshold(partContext.getImageData(0, 0, width, height), thresholded[0], thresholded[1]), 0, 0);
      context.drawImage(part, 0, 0, width, height, 0, 0, crop.width, crop.height);
      try { const reading = titleOf((await ports.recognize(crop, { mode: 'block' })).lines); if (reading.text && (reading.quality > best.quality + 0.03 || !best.text)) best = reading; } catch { /* a title that cannot be read is left to the bookmarks */ }
    }
    titles.push(best);
  }
  return titles;
}
// A label for a row: the title of the bookmark that points at the same page (the book's own name for it, as the side panel shows it), else what was read of the picture when it was read well enough, else "Page N".
export function chooseLabel({ read, firstReading, hint, number }) {
  if (hint && hint.label) return hint.label;
  const candidates = [read, firstReading].filter(candidate => candidate && candidate.text && (candidate.text.match(/\p{L}/gu) || []).length >= 4).sort((a, b) => b.quality - a.quality);
  if (candidates[0] && candidates[0].quality >= 0.55) return candidates[0].text;
  return 'Page ' + number;
}
// The entries (in the shape extractContentsEntries makes) of the rows of a page: top to bottom, each with its title, its page number and where it stands on the page (points, origin at the bottom left), so that it can be made a link.
// The rows of a list are one size, whatever their bands measured (a pixel or two, a speck joined to a number): `size` is given, or the middle of what the bands measured.
export function columnEntries({ page, found, titles, titleLeft, firstPass = [], hints = [], size: given = NaN }) {
  const { scale } = page, entries = [], usual = Number.isFinite(given) ? given : median(found.rows.map(item => Math.max(4, (item.row.bottom - item.row.top + 1) / scale / 0.72)));
  found.rows.forEach((item, position) => {
    const row = item.row, centre = page.height - (found.strip.top + row.center) / scale, size = usual;
    const digits = digitsOf(item.number), digitWidth = found.column.digitWidth, right = found.column.right + digitWidth * 0.5;
    const near = firstPass.find(entry => entry.number === item.number && entry.label && Math.abs(-entry.order - centre) <= size * 1.2), firstReading = near ? { text: near.label, quality: labelQuality(near.label) * 0.85 } : null;
    const hint = hints.find(candidate => candidate.number === item.number), label = chooseLabel({ read: titles[position], firstReading, hint, number: item.number });
    const top = centre + size * 0.75, bottom = centre - size * 0.35;
    entries.push({ label, number: item.number, numberSize: size, bareNumber: null, numberBox: { left: right - digits * digitWidth, right, bottom, top }, numberDetached: false, size, numberFirst: false, labelStart: titleLeft, bold: false, fontName: 'ocr', rotated: false, order: -(centre - size * 0.25), start: titleLeft, box: { left: titleLeft, right, bottom, top }, column: titleLeft, indent: 0, indented: false, columnRow: true, numberCorrected: item.repaired });
  });
  return entries;
}

// Where the rows of a column stand on the page (points, origin at the bottom left): from the titles' left edge to a little past the numbers, from the row above the first to the row below the last.
export function columnRectangle(made, { page, found, titleLeft }) {
  const pitch = found.pitch / page.scale;
  return { left: titleLeft - 3, right: found.column.right + found.column.digitWidth * 1.5, top: Math.max(...made.map(entry => entry.box.top)) + pitch * 0.6, bottom: Math.min(...made.map(entry => entry.box.bottom)) - pitch * 0.6 };
}
const stands = (entry, rectangle) => Boolean(entry.box) && entry.box.right >= rectangle.left && entry.box.left <= rectangle.right && entry.box.top >= rectangle.bottom && entry.box.bottom <= rectangle.top;
const alignedWith = (entry, column) => Boolean(entry.numberBox) && Math.abs(entry.numberBox.right - column.right) <= column.tolerance * 2;
// The whole of it for one page: the column's rows, their titles, and the entries made of them. A page may run its list in two or three columns: each is read in turn, the next among the entries the columns before it do not account for.
// The entries of the page are then the rows of its columns and nothing else: what the first reading made of the rest of the page (the running text, a street number, a year, a title set large) is no part of the list, and would only mislead the judging of what is a chapter.
// `firstHadChapters`: whether the first reading made chapters of the page. Returns { entries, rows (the rows of all the columns), columns, found (the first column's) } or null when the page has no column to read, or the column adds nothing to the first reading (the caller keeps the first reading).
export async function refineContentsPage({ page, entries, total, hints = [], firstHadChapters = true, ports, alive = () => true }) {
  const columns = [], covered = entry => columns.some(column => stands(entry, column.rectangle) || alignedWith(entry, column.found.column));
  let sharedSize = NaN;
  for (let pass = 0; pass < 3 && alive(); pass++) {
    const rest = (entries || []).filter(entry => !covered(entry)), found = await readNumberColumn({ page, entries: rest, total, hints, ports, alive }); if (!found || !alive()) break;
    // a list with its numbers in front of its titles is not read this way: the first reading stands
    if (found.column.members.filter(entry => entry.numberFirst).length > found.column.members.length / 2) break;
    const titleLeft = titleLeftOf(rest, found.column, page.width), titles = await readTitles({ page, found, titleLeft, ports, alive }); if (!alive()) break;
    // one size for the rows of the page: what the bands of the first column measured, in the other columns too unless they measure clearly otherwise
    const measured = median(found.rows.map(item => Math.max(4, (item.row.bottom - item.row.top + 1) / page.scale / 0.72))), size = Number.isFinite(sharedSize) && Math.abs(measured - sharedSize) <= sharedSize * 0.25 ? sharedSize : measured; if (!Number.isFinite(sharedSize)) sharedSize = size;
    const made = columnEntries({ page, found, titles, titleLeft, firstPass: rest, hints, size }), rectangle = columnRectangle(made, { page, found, titleLeft });
    // the first reading found more numbered entries in this strip than the column has rows: it is not a column of the list after all
    if (rest.filter(entry => stands(entry, rectangle) && Number.isFinite(entry.number)).length > made.length) break;
    columns.push({ found, made, rectangle });
  }
  if (!columns.length) return null;
  const made = columns.flatMap(column => column.made), members = columns.flatMap(column => column.found.column.members);
  // The refinement stands only when it adds to the first reading:
  //  - when the first reading made chapters of the page: it found rows the first reading missed (a first reading that found nearly all of them also found how they are set: that is better judged by what the type says); a first reading that made no chapters of the page is replaced whenever the column reads well;
  //  - it still has most of the numbers the first reading found (a refinement that lost them found another list);
  //  - its numbers reach into the book (a column of small numbers is a table, not a contents list).
  const numbers = new Set(made.map(entry => entry.number)), reach = Math.max(...made.map(entry => entry.number));
  if ((firstHadChapters && made.length < Math.max(members.length + 3, Math.ceil(members.length * 1.15))) || members.filter(entry => numbers.has(entry.number)).length < members.length * 0.3 || reach < total * 0.25) return null;
  // (no level is inferred for the rows: nothing about how a title is set could be told from the picture, and rows that cannot be told apart are chapters)
  return { entries: made, rows: made.length, columns: columns.length, found: columns[0].found };
}
