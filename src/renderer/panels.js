// Comic panel ("scene") detection for Animation Mode.
//
// 1. The page is reduced to a content mask: every pixel that is not paper (the gutter colour, measured
//    from the page margins) is "ink", so borders, art, balloons and captions all count. Balloon-sized
//    enclosures of paper are filled in, so a balloon is one solid object rather than a thin outline.
// 2. Scanned pages are rarely perfectly straight; the small rotation is measured and undone, otherwise a
//    gutter that drifts a few pixels across the page is never a clean line.
// 3. Connected regions of ink are the candidate panels. A region that balloons or captions have glued
//    together is cut apart along its gutters (cuts tolerate a compact object crossing them), and what
//    crossed each gutter is remembered.
// 4. Panels that share a crossing object are linked into one scene, so text sitting between panels is
//    shown together with every panel it belongs to. Small text floating near a single panel joins that
//    panel. A broken panel outline changes nothing, since borders are never traced.
// 5. A page whose art runs off the page on most sides has no paper to hold panels apart: it is one picture,
//    and only panels with a frame of their own (an inset drawn over the picture) are scenes of their own.
//    The loose pieces of the picture (a ship, a group of figures, a balloon) are shown together as one.
// 6. A scene that lies across a border line that cuts the whole page (the shared top border of a row of panels,
//    black along most of the page's width) was made of panels that touch: the connected regions of step 3 could
//    not part them. The page is then cut again without regard to which ink touches which ("second reading": the
//    long straight black lines first, then clean gutters that have a border line along them), read into scenes
//    the same way, and the scenes of that reading replace the ones the first reading made around the scene.
//    Only when the second reading tiles the page cleanly; otherwise the first reading stands.
// 7. When the result is not trustworthy (no gutters, one full-bleed image, boxes that overlap, a jumble
//    of fragments) the page is returned as one scene, which the reader shows as "1 Page - Fit to Height".
//
// A scan often has a black border around the page (the scanner lid, or a digital page set in black); that
// border is trimmed away before the paper colour is read from the margins, otherwise the page reads as
// black paper with white panels and every light patch inside the art becomes a panel.

export const ANALYSIS_WIDTH = 800;

export const DEFAULT_OPTIONS = {
  minGutter: 0.004,        // thickness of a gutter, as a share of the page's smaller side
  maxCrossing: 0.42,       // a gutter line may be covered by ink up to this share and still be a gutter
  maxCrossingRuns: 4,      // ...provided the ink is a few solid objects, not scattered halftone
  linkMinWidth: 0.035,     // a crossing object narrower than this share of the gutter's length is a tail or noise
  minPanelWidth: 0.09,     // regions smaller than this (share of the page) are text, not panels
  minPanelHeight: 0.06,
  minPanelInk: 0.08,       // a panel has at least this much ink inside its box
  attachDistance: 0.03,    // floating text within this distance joins the nearest panel
  maxScenes: 16,
  minCoverage: 0.30,       // panels together should cover at least this share of the page
  mergeOverlap: 0.02,      // scenes whose boxes overlap by this share of the smaller box share content and are shown together
  maxSceneArea: 0.6,       // a merge that would produce a scene larger than this share of the page is not applied
  fullPageFraction: 0.7,   // one scene covering this much of the page means the page is a single picture
  maxResidualOverlap: 0.3, // overlaps left after merging (share of the page) mean the layout was misread
  nestedShare: 0.9,        // a scene whose box lies this much inside another scene's box shows the same art twice, and is dropped (an inset drawn over its picture stays)
  maxSwallow: 0.35,        // ...nor one whose box would cover this share of a panel that is not part of it
  padding: 0.006,          // margin added around each scene so borders are not clipped
  maxSkewDegrees: 2.5,
  rightToLeft: false,
  darkBorder: 0.1,         // a black strip along the page edge up to this share of the page is a scanner border, not the page
  shadow: 0.025,           // a strip of ink along the page edge up to this share of the page is a scanner's shadow and is left out
  lineCoverage: 0.9,       // a border line shared by two panels covers this share of a region's lines...
  maxLine: 0.025,          // ...and is no thicker than this share of the page (a thicker dark band is art)
  maxLineDepth: 3,         // border-line cuts are tried on a region and its first few pieces only
  bleedSides: 3,           // art reaching the page edge on this many sides makes the page one picture (step 5)
  bleedInk: 0.1,           // ...a side counts when no line of its margin band has less ink than this share
  framedEdge: 0.7,         // a panel of its own on such a page has ink along this share of each edge of its box
  detailArea: 0.08,        // ...and a loose piece smaller than this share of the page is a detail of the picture, not a panel
  splitLine: 0.8,          // second reading: a border line shared by panels is black along this share of a region's lines
  splitCrossing: 0.25,     // ...a gutter has at most this share of ink across it
  splitEdgeMin: 0.06,      // ...an object at the end of a gutter line this big (a balloon, not a thin border) leaves the end open
  splitEdgeMax: 0.25,      // ...and no bigger
  resplitMaxTangle: 0.05,  // ...and the second reading must leave no more than this share of the page where its scenes cross one another (a scene wholly inside another is an inset, not a crossing)
  resplitMinArea: 0.2,     // correction pass: only scenes this big (share of the page) are looked at
  resplitMerge: 0.05,      // ...and no scene of it holds two scenes of the first reading, each at least this share of the page, that the first reading kept apart
  resplitCover: 0.5,       // ...and every scene the second reading takes the place of is covered by scenes of its own by at least this share
  splitLineEdge: 0.5,      // ...a row beside a black line counts as part of it when it is black along this share (a line that lies across the pixel grid is black along most of one row and less of the next)
  splitRun: 0.2,           // ...and its dark is a thin run: no longer than this share of the page's smaller side across the line (0: any dark counts, a night sky too)
  splitThin: 0.5,          // ...and at least this share of the line is a line proper, a run no thicker than splitThinRun (the rest may be the dark of a picture beside it)
  splitThinRun: 0.03,
  splitSolid: 0.85,        // ...and its black stretches fill this share of the black it spans (hatching has breaks everywhere)
  splitStandOut: 0.5,      // ...and the lines beside it are black along less than this share
  splitFrame: 0.6,         // ...a gutter has a border line along it, on at least one side, black along this share of its length
};

const luminanceOf = (data, i) => (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000;

// ---------------------------------------------------------------------------------------------------
// Mask
// ---------------------------------------------------------------------------------------------------

// The paper colour comes from the page margins (the band just inside `frame`, the page with any scanner
// border trimmed off); black-gutter pages are recognised as well.
function estimateBackground(data, w, h, frame = { x: 0, y: 0, w, h }) {
  const samples = [], margin = Math.max(2, Math.round(Math.min(w, h) * 0.03)), step = 2;
  const x0 = frame.x, x1 = frame.x + frame.w, y0 = frame.y, y1 = frame.y + frame.h;
  for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) {
    if (y >= y0 + margin && y < y1 - margin && x >= x0 + margin && x < x1 - margin) continue;
    samples.push(luminanceOf(data, (y * w + x) * 4));
  }
  samples.sort((a, b) => a - b);
  const median = samples[Math.floor(samples.length / 2)] ?? 255, upper = samples[Math.floor(samples.length * 0.85)] ?? 255;
  if (median < 70) return { dark: true, threshold: Math.min(110, median + 45), paper: median };
  const paper = Math.max(median, upper);
  return { dark: false, threshold: Math.max(150, paper - 48), paper };
}

function buildMask(data, w, h, background) {
  const mask = new Uint8Array(w * h);
  for (let i = 0, p = 0; p < w * h; p++, i += 4) {
    const lum = luminanceOf(data, i);
    if (background.dark) mask[p] = lum > background.threshold ? 1 : 0;
    else { const r = data[i], g = data[i + 1], b = data[i + 2]; mask[p] = (lum < background.threshold || Math.max(r, g, b) - Math.min(r, g, b) > 60) ? 1 : 0; }
  }
  return mask;
}

// Scanner edges often leave a dark strip or shadow along the page border; the analysis starts inside it.
// Works inward from `start` (the whole page, or a frame found before), trimming strips up to `limitShare`
// of the page; a strip thicker than that is left where it is, so the limit is set by what is looked for.
// With `run`, only the unbroken strip from the edge is trimmed (a black border ends where the page
// begins; a dark stripe of the art further in is not part of it).
function contentFrame(mask, w, h, start = { x: 0, y: 0, w, h }, limitShare = 0.04, run = false) {
  const x0 = start.x, x1 = start.x + start.w, y0 = start.y, y1 = start.y + start.h;
  const density = (fixed, vertical) => { let ink = 0; if (vertical) { for (let y = y0; y < y1; y++) ink += mask[y * w + fixed]; return ink / Math.max(1, y1 - y0); } for (let x = x0; x < x1; x++) ink += mask[fixed * w + x]; return ink / Math.max(1, x1 - x0); };
  const limit = Math.round(Math.min(w, h) * limitShare), strip = 0.4;
  const depth = (lineAt, vertical) => { let found = -1, misses = 0; for (let d = 0; d < limit; d++) { if (density(lineAt(d), vertical) >= strip) { found = d; misses = 0; } else if (run && ++misses > 1) break; } return found < 0 ? 0 : found + (run ? 1 : 3); };
  const left = depth(d => x0 + d, true), right = depth(d => x1 - 1 - d, true), top = depth(d => y0 + d, false), bottom = depth(d => y1 - 1 - d, false);
  return { x: x0 + left, y: y0 + top, w: Math.max(1, x1 - x0 - left - right), h: Math.max(1, y1 - y0 - top - bottom) };
}
// Black pixels only: what a scanner border or a black page surround is made of.
function darkMask(data, w, h, limit = 64) {
  const mask = new Uint8Array(w * h);
  for (let i = 0, p = 0; p < w * h; p++, i += 4) mask[p] = luminanceOf(data, i) < limit ? 1 : 0;
  return mask;
}
// The thin dark strokes of a mask, for the second reading's black lines: a dark pixel whose run of dark pixels across the line is no longer than `maxRun`. `h` holds those of lines that run along the rows (the dark
// runs are counted down each column), `v` those of lines that run down the columns. A border line is a thin run (with the dark of a picture touching it, a longer one, still within a few lines' thickness); the dark
// part of a picture (a night sky, a black panel) is a long one, and no line is made out of it where it lies beside the borders of the panels next to it.
function thinStrokes(dark, w, h, ...maxRuns) {
  const outs = maxRuns.map(() => ({ h: new Uint8Array(w * h), v: new Uint8Array(w * h) })), longest = Math.max(...maxRuns);
  const mark = (list, from, to, step, base, length) => { for (let i = 0; i < maxRuns.length; i++) if (length <= maxRuns[i]) { const marks = list(outs[i]); for (let k = from; k < to; k++) marks[base + k * step] = 1; } };
  // (a column at a time, down the picture's rows: the start of each column's run of dark is kept until the run ends)
  const start = new Int32Array(w).fill(-1);
  for (let y = 0; y <= h; y++) for (let x = 0; x < w; x++) {
    if (y < h && dark[y * w + x]) { if (start[x] < 0) start[x] = y; } else if (start[x] >= 0) { const length = y - start[x]; if (length <= longest) mark(out => out.h, start[x], y, w, x, length); start[x] = -1; }
  }
  for (let y = 0; y < h; y++) { let x = 0; while (x < w) { if (!dark[y * w + x]) { x++; continue; } let end = x; while (end < w && dark[y * w + end]) end++; if (end - x <= longest) mark(out => out.v, x, end, 1, y * w, end - x); x = end; } }
  return maxRuns.length === 1 ? outs[0] : outs;
}
// The sides on which the art runs to the edge of the page: no line of the margin band inside the frame
// is clean paper along (nearly) its whole length, so there is no margin on that side.
function bleedSides(mask, w, frame, o) {
  const band = Math.max(2, Math.round(Math.min(frame.w, frame.h) * 0.03)), clean = 1 - o.bleedInk;
  const paperShare = (fixed, vertical) => { let paper = 0, n = 0; if (vertical) { for (let y = frame.y; y < frame.y + frame.h; y++) { n++; paper += 1 - mask[y * w + fixed]; } } else { for (let x = frame.x; x < frame.x + frame.w; x++) { n++; paper += 1 - mask[fixed * w + x]; } } return n ? paper / n : 0; };
  const hasMargin = (lineAt, vertical) => { for (let d = 0; d < band; d++) if (paperShare(lineAt(d), vertical) >= clean) return true; return false; };
  const sides = [hasMargin(d => frame.y + d, false), hasMargin(d => frame.y + frame.h - 1 - d, false), hasMargin(d => frame.x + d, true), hasMargin(d => frame.x + frame.w - 1 - d, true)];
  return sides.filter(margin => !margin).length;
}
// Whether a box has ink along all four of its edges, as a panel with a frame (or art cut straight at a
// gutter) does; the loose silhouette of a ship or a figure does not. The line is looked for in a narrow band
// inside each edge (a stray pixel may push the box out a little), and the edge of a page cropped through
// its panels (a wall) counts as a frame.
function framed(mask, w, box, share, walls = null, frame = null) {
  const edge = (line, vertical, depth) => { let best = 0; for (let d = 0; d < depth; d++) { let ink = 0, n = 0; if (vertical) { const x = line(d); for (let y = box.y; y < box.y + box.h; y++) { n++; ink += mask[y * w + x]; } } else { const y = line(d); for (let x = box.x; x < box.x + box.w; x++) { n++; ink += mask[y * w + x]; } } best = Math.max(best, n ? ink / n : 0); } return best; };
  const bandY = Math.max(3, Math.round(box.h * 0.04)), bandX = Math.max(3, Math.round(box.w * 0.04));
  const wall = side => Boolean(walls && frame && walls[side] && (side === 'top' ? box.y <= frame.y : side === 'bottom' ? box.y + box.h >= frame.y + frame.h : side === 'left' ? box.x <= frame.x : box.x + box.w >= frame.x + frame.w));
  const top = wall('top') ? 1 : edge(d => Math.min(box.y + d, box.y + box.h - 1), false, bandY), bottom = wall('bottom') ? 1 : edge(d => Math.max(box.y + box.h - 1 - d, box.y), false, bandY);
  const left = wall('left') ? 1 : edge(d => Math.min(box.x + d, box.x + box.w - 1), true, bandX), right = wall('right') ? 1 : edge(d => Math.max(box.x + box.w - 1 - d, box.x), true, bandX);
  return Math.min(top, bottom, left, right) >= share;
}

// Small rotations are measured by looking for the angle at which the most rows and columns are clean.
// How many lines (rows and columns, every `sample`-th) are clean of ink when the page is read at an angle: the angle at which the most are clean is the skew.
function cleanLinesAt(mask, w, h, degrees, sample) {
  const t = Math.tan(degrees * Math.PI / 180), cx = w / 2, cy = h / 2;
  let clean = 0;
  for (let y = 0; y < h; y += sample) {
    let ink = 0, n = 0;
    for (let x = 0; x < w; x += sample) { const yy = Math.round(y + (x - cx) * t); if (yy < 0 || yy >= h) continue; n++; ink += mask[yy * w + x]; }
    if (n && ink / n <= 0.03) clean++;
  }
  for (let x = 0; x < w; x += sample) {
    let ink = 0, n = 0;
    for (let y = 0; y < h; y += sample) { const xx = Math.round(x - (y - cy) * t); if (xx < 0 || xx >= w) continue; n++; ink += mask[y * w + xx]; }
    if (n && ink / n <= 0.03) clean++;
  }
  return clean;
}
// The skew, to a quarter of a degree: a coarse pass (every half degree, every fourth line) finds the neighbourhood, a fine pass (every quarter
// degree around it, every second line) settles it — about a quarter of the work of trying every quarter degree at the fine sampling, which is
// what this did before, and the same answer. Ties go to the smaller angle, and a page with nothing to go by is not turned at all: the angle found
// counts only when a fair share of the page's lines are clean at it (2%: a page's gutters), and clearly more than are clean with the page as it is —
// on a page without gutters (a full-page picture, a cover) the angle is noise, and turning the page by it only loosens its boxes.
// (`trace`, when given, is filled with the angles tried and the sampling of each, for the tests.)
function estimateSkew(mask, w, h, maxDegrees, trace = null) {
  const better = (score, degrees, bestScore, best) => score > bestScore || (score === bestScore && Math.abs(degrees) < Math.abs(best));
  const measure = (degrees, sample) => { trace?.push([Math.round(degrees * 4) / 4, sample]); return cleanLinesAt(mask, w, h, degrees, sample); };
  let coarse = 0, coarseScore = -1;
  for (let degrees = -maxDegrees; degrees <= maxDegrees + 1e-9; degrees += 0.5) { const score = measure(degrees, 4); if (better(score, degrees, coarseScore, coarse)) { coarseScore = score; coarse = degrees; } }
  let best = 0, bestScore = -1, zero = -1;
  for (const degrees of [coarse - 0.25, coarse, coarse + 0.25]) { if (degrees < -maxDegrees - 1e-9 || degrees > maxDegrees + 1e-9) continue; const score = measure(degrees, 2); if (Math.abs(degrees) < 1e-9) zero = score; if (better(score, degrees, bestScore, best)) { bestScore = score; best = degrees; } }
  if (Math.abs(best) < 1e-9) return 0;
  if (zero < 0) zero = measure(0, 2);
  const lines = Math.ceil(w / 2) + Math.ceil(h / 2);
  return bestScore >= lines * 0.02 && bestScore > zero * 1.1 + 2 ? Math.round(best * 4) / 4 : 0;
}

// Nearest-neighbour rotation of the mask about the page centre; pixels from outside the page are paper.
function rotateMask(mask, w, h, degrees) {
  if (!degrees) return mask;
  const out = new Uint8Array(w * h), rad = -degrees * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad), cx = w / 2, cy = h / 2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = x - cx, dy = y - cy, sx = Math.round(cx + dx * cos - dy * sin), sy = Math.round(cy + dx * sin + dy * cos);
    if (sx >= 0 && sx < w && sy >= 0 && sy < h) out[y * w + x] = mask[sy * w + sx];
  }
  return out;
}

function rotateBoxBack(box, w, h, degrees) {
  if (!degrees) return box;
  const rad = degrees * Math.PI / 180, cos = Math.cos(rad), sin = Math.sin(rad), cx = w / 2, cy = h / 2;
  const corners = [[box.x, box.y], [box.x + box.w, box.y], [box.x, box.y + box.h], [box.x + box.w, box.y + box.h]].map(([x, y]) => { const dx = x - cx, dy = y - cy; return [cx + dx * cos - dy * sin, cy + dx * sin + dy * cos]; });
  const xs = corners.map(c => c[0]), ys = corners.map(c => c[1]), x = Math.max(0, Math.floor(Math.min(...xs))), y = Math.max(0, Math.floor(Math.min(...ys)));
  return { x, y, w: Math.min(w, Math.ceil(Math.max(...xs))) - x, h: Math.min(h, Math.ceil(Math.max(...ys))) - y };
}

// Paper that cannot be reached from the page margin is content when it is balloon-sized; a gutter that
// happens to be sealed at both ends must stay a gutter. The pockets filled (a balloon, a caption box, the paper
// inside a small panel) are the places lettering can be: each one's box is added to `enclosures`, when given.
function fillEnclosedPaper(mask, w, h, frame, enclosures = null) {
  const seen = new Uint8Array(w * h), stack = new Int32Array(w * h);
  let top = 0;
  const seed = p => { if (!mask[p] && !seen[p]) { seen[p] = 1; stack[top++] = p; } };
  const band = Math.max(2, Math.round(Math.min(w, h) * 0.03));
  for (let y = frame.y; y < frame.y + frame.h; y++) for (let x = frame.x; x < frame.x + frame.w; x++) {
    if (y - frame.y >= band && frame.y + frame.h - 1 - y >= band && x - frame.x >= band && frame.x + frame.w - 1 - x >= band) { x = frame.x + frame.w - band - 1; continue; }
    seed(y * w + x);
  }
  while (top) { const p = stack[--top], x = p % w; if (x > 0) seed(p - 1); if (x < w - 1) seed(p + 1); if (p >= w) seed(p - w); if (p < w * (h - 1)) seed(p + w); }
  const filled = new Uint8Array(mask), maxArea = w * h * 0.12, maxW = w * 0.55, maxH = h * 0.55;
  for (let start = 0; start < w * h; start++) {
    if (mask[start] || seen[start]) continue;
    let count = 0, minX = w, maxX = 0, minY = h, maxY = 0, top2 = 0;
    const region = [];
    stack[top2++] = start; seen[start] = 1;
    while (top2) {
      const p = stack[--top2], x = p % w, y = (p - x) / w;
      region.push(p); count++;
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (x > 0 && !mask[p - 1] && !seen[p - 1]) { seen[p - 1] = 1; stack[top2++] = p - 1; }
      if (x < w - 1 && !mask[p + 1] && !seen[p + 1]) { seen[p + 1] = 1; stack[top2++] = p + 1; }
      if (p >= w && !mask[p - w] && !seen[p - w]) { seen[p - w] = 1; stack[top2++] = p - w; }
      if (p < w * (h - 1) && !mask[p + w] && !seen[p + w]) { seen[p + w] = 1; stack[top2++] = p + w; }
    }
    if (count <= maxArea && maxX - minX + 1 <= maxW && maxY - minY + 1 <= maxH) { for (const p of region) filled[p] = 1; const body = enclosures && letteringBody(mask, w, region, minX, minY, maxX - minX + 1, maxY - minY + 1); if (body) enclosures.push(body); }
  }
  return filled;
}
// Whether a pocket of paper (`region`: its pixels; its box) could hold lettering, and where: its body — the rows where the pocket is at least a quarter
// as wide as at its widest (not the tail of a balloon, a thin run of paper down to the speaker) — is returned when there is room in it for a line of letters (a line is about 7 pixels
// tall at the analysed width), it is a fair share paper (a balloon is round, a caption box a box: not a sliver of paper between two strokes) and
// there is some ink within the pocket's own span — the letters — but not a thicket of it (a pocket in hatching). Most of the pockets of a page are in
// the art (between the strokes of a face, inside a letter), and this leaves those out; null for those.
function letteringBody(mask, w, region, x, y, bw, bh) {
  if (bw < 14 || bh < 9 || region.length < 100) return null;
  const first = new Int32Array(bh).fill(w), last = new Int32Array(bh).fill(-1), paper = new Int32Array(bh);
  for (const p of region) { const px = p % w, row = (p - px) / w - y; paper[row]++; if (px < first[row]) first[row] = px; if (px > last[row]) last[row] = px; }
  let widest = 0;
  for (let row = 0; row < bh; row++) if (last[row] >= first[row]) widest = Math.max(widest, last[row] - first[row] + 1);
  let top = -1, bottom = -1, left = w, right = -1, span = 0, inside = 0, held = 0;
  for (let row = 0; row < bh; row++) {
    if (last[row] < first[row] || last[row] - first[row] + 1 < widest * 0.25) continue;
    if (top < 0) top = row; bottom = row; left = Math.min(left, first[row]); right = Math.max(right, last[row]);
    const width = last[row] - first[row] + 1; span += width; inside += width - paper[row]; held += paper[row];
  }
  if (top < 0 || right - left + 1 < 14 || bottom - top + 1 < 9 || held < 100 || held < (right - left + 1) * (bottom - top + 1) * 0.3) return null;
  const share = inside / span;
  return share >= 0.03 && share <= 0.45 ? { x: left, y: y + top, w: right - left + 1, h: bottom - top + 1 } : null;
}

// Where the lettering of a page can be, as boxes of the analysed image: the pockets of paper closed in by ink (balloons, caption boxes — `enclosures`,
// from fillEnclosedPaper) and the loose pieces of ink that are not panels (`loose`: a caption with no box, lettering on the paper between panels),
// the loose pieces gathered into words and lines (pieces within about a piece's height of each other are one region) and a region lying in another
// made one with it. The reader has the text recognizer read only these, not the whole page: the art, which costs the recognizer most of its time
// and gives nothing, is left out. A lone speck is not lettering, and is not a region.
function letteringRegions(enclosures, loose, w, h) {
  const regions = enclosures.map(box => ({ x: box.x, y: box.y, w: box.w, h: box.h, kind: 'enclosure' }));
  const pieces = loose.filter(box => box.w * box.h >= 6 && box.w <= w * 0.5 && box.h <= h * 0.25).map(box => ({ x: box.x, y: box.y, w: box.w, h: box.h, pieces: 1 }));
  // (the reach is about a letter's height, 12 pixels at most: a big loose piece — a figure drawn with no border — gathers only what touches it)
  const near = (a, b) => { const reach = Math.max(3, Math.min(12, Math.round(Math.max(a.h, b.h) * 1.2))); return a.x - reach <= b.x + b.w && b.x - reach <= a.x + a.w && a.y - reach <= b.y + b.h && b.y - reach <= a.y + a.h; };
  for (let joined = true; joined;) {
    joined = false;
    for (let i = 0; i < pieces.length; i++) for (let j = i + 1; j < pieces.length;) {
      if (!near(pieces[i], pieces[j])) { j++; continue; }
      const a = pieces[i], b = pieces[j], x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
      pieces[i] = { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y, pieces: a.pieces + b.pieces }; pieces.splice(j, 1); joined = true;
    }
  }
  for (const piece of pieces) if (piece.pieces >= 2 || piece.w * piece.h >= 40) regions.push({ x: piece.x, y: piece.y, w: piece.w, h: piece.h, kind: 'loose' });
  const inside = (a, b) => a.x >= b.x && a.y >= b.y && a.x + a.w <= b.x + b.w && a.y + a.h <= b.y + b.h;
  return regions.filter((region, i) => !regions.some((other, j) => j !== i && inside(region, other) && !(inside(other, region) && j > i))).sort((a, b) => a.y - b.y || a.x - b.x);
}

// ---------------------------------------------------------------------------------------------------
// Regions
// ---------------------------------------------------------------------------------------------------

// Connected regions of ink within the frame. Returns their boxes and a label map, so a region can be
// analysed on its own even where another region's box overlaps it.
function components(mask, w, frame) {
  const labels = new Int32Array(mask.length), stack = new Int32Array(mask.length), boxes = [];
  const x0 = frame.x, x1 = frame.x + frame.w, y0 = frame.y, y1 = frame.y + frame.h;
  for (let sy = y0; sy < y1; sy++) for (let sx = x0; sx < x1; sx++) {
    const start = sy * w + sx;
    if (!mask[start] || labels[start]) continue;
    const label = boxes.length + 1;
    let top = 0, count = 0, minX = sx, maxX = sx, minY = sy, maxY = sy;
    stack[top++] = start; labels[start] = label;
    while (top) {
      const p = stack[--top], x = p % w, y = (p - x) / w;
      count++;
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (x > x0 && mask[p - 1] && !labels[p - 1]) { labels[p - 1] = label; stack[top++] = p - 1; }
      if (x < x1 - 1 && mask[p + 1] && !labels[p + 1]) { labels[p + 1] = label; stack[top++] = p + 1; }
      if (y > y0 && mask[p - w] && !labels[p - w]) { labels[p - w] = label; stack[top++] = p - w; }
      if (y < y1 - 1 && mask[p + w] && !labels[p + w]) { labels[p + w] = label; stack[top++] = p + w; }
    }
    boxes.push({ label, x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1, area: count });
  }
  return { boxes, labels };
}

// Ink profile of one line (row or column) of a region, counting only that region's own pixels.
function lineProfile(view, region, index, horizontal) {
  const { labels, label, w, walls, frame } = view, length = horizontal ? region.w : region.h, runs = [], joinGap = Math.max(3, Math.round(length * 0.012));
  let ink = 0, run = -1, lastInk = -10;
  const at = t => labels[horizontal ? (region.y + index) * w + region.x + t : (region.y + t) * w + region.x + index] === label;
  for (let t = 0; t < length; t++) {
    if (at(t)) { ink++; if (run < 0) run = t; else if (t - lastInk > joinGap) { runs.push([run, lastInk]); run = t; } lastInk = t; }
  }
  if (run >= 0) runs.push([run, lastInk]);
  // A gutter opens onto paper at both ends; a white band inside a bordered panel ends at the border lines.
  // Where the page was cropped through its panels (a black scanner border trimmed away), the edge of the
  // page stands for the border that was cut off: a line reaching that edge is not open there.
  const wallAtStart = walls && frame && (horizontal ? walls.left && region.x <= frame.x : walls.top && region.y <= frame.y);
  const wallAtEnd = walls && frame && (horizontal ? walls.right && region.x + region.w >= frame.x + frame.w : walls.bottom && region.y + region.h >= frame.y + frame.h);
  const open = length > 4 && !wallAtStart && !wallAtEnd && !at(0) && !at(1) && !at(length - 1) && !at(length - 2);
  return { coverage: ink / Math.max(1, length), runs, open };
}

function mergeRuns(runs, length) {
  const sorted = [...runs].sort((a, b) => a[0] - b[0]), merged = [], joinGap = Math.max(3, Math.round(length * 0.01));
  for (const run of sorted) { const last = merged[merged.length - 1]; if (last && run[0] <= last[1] + joinGap) last[1] = Math.max(last[1], run[1]); else merged.push([...run]); }
  return merged.map(([a, b]) => ({ from: a, to: b, width: (b - a + 1) / length }));
}

// Gutter bands across a region in one direction. Each band records the objects bridging it: stretches
// along the band that are ink in at least half of its lines.
function findGutters(view, region, horizontal, o) {
  const { page } = view, extent = horizontal ? region.h : region.w, length = horizontal ? region.w : region.h;
  const minGutter = Math.max(2, Math.round(Math.min(page.w, page.h) * o.minGutter)), minPanel = horizontal ? page.h * o.minPanelHeight : page.w * o.minPanelWidth;
  const bands = [];
  let start = -1, presence = null;
  const closeBand = end => {
    if (start >= 0 && end - start >= minGutter && start >= minPanel * 0.5 && extent - end >= minPanel * 0.5) {
      const needed = Math.max(1, Math.ceil((end - start) * 0.5)), runs = [];
      let run = -1;
      for (let t = 0; t <= length; t++) { const bridging = t < length && presence[t] >= needed; if (bridging && run < 0) run = t; else if (!bridging && run >= 0) { runs.push([run, t - 1]); run = -1; } }
      bands.push({ start, end, crossings: mergeRuns(runs, length) });
    }
    start = -1; presence = null;
  };
  for (let index = 0; index < extent; index++) {
    const profile = lineProfile(view, region, index, horizontal);
    if (profile.open && profile.coverage <= o.maxCrossing && profile.runs.length <= o.maxCrossingRuns) {
      if (start < 0) { start = index; presence = new Uint16Array(length); }
      for (const [a, b] of profile.runs) for (let t = a; t <= b; t++) presence[t]++;
    } else closeBand(index);
  }
  closeBand(extent);
  return bands;
}

// Border lines across a region in one direction: thin bands of lines that are ink nearly end to end, as the
// line two panels share is when they are drawn with one stroke between them and no gutter. A thick dark
// band is art (a night sky), not a line.
function findLines(view, region, horizontal, o) {
  const { page, dark, labels, label, w } = view, extent = horizontal ? region.h : region.w, length = horizontal ? region.w : region.h;
  if (!dark) return [];
  // Black ink of this region along one line, as a share of the line: a border line is black, a coloured fill is not.
  const blackCoverage = index => { let ink = 0; for (let t = 0; t < length; t++) { const p = horizontal ? (region.y + index) * w + region.x + t : (region.y + t) * w + region.x + index; if (dark[p] && labels[p] === label) ink++; } return ink / Math.max(1, length); };
  const minGutter = Math.max(2, Math.round(Math.min(page.w, page.h) * o.minGutter)), maxLine = Math.max(minGutter, Math.round(Math.min(page.w, page.h) * o.maxLine)), minPanel = horizontal ? page.h * o.minPanelHeight : page.w * o.minPanelWidth;
  const bands = [];
  let start = -1;
  const closeBand = end => { if (start >= 0 && end - start >= minGutter && end - start <= maxLine && start >= minPanel * 0.5 && extent - end >= minPanel * 0.5) bands.push({ start, end, crossings: [], line: true }); start = -1; };
  for (let index = 0; index < extent; index++) {
    if (blackCoverage(index) >= o.lineCoverage) { if (start < 0) start = index; } else closeBand(index);
  }
  closeBand(extent);
  return bands;
}

function inkBox(view, region) {
  const { labels, label, w } = view;
  let minX = region.x + region.w, maxX = region.x - 1, minY = region.y + region.h, maxY = region.y - 1, ink = 0;
  for (let y = region.y; y < region.y + region.h; y++) for (let x = region.x; x < region.x + region.w; x++) {
    if (labels[y * w + x] !== label) continue;
    ink++; if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  if (!ink) return null;
  return { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1, ink: ink / Math.max(1, (maxX - minX + 1) * (maxY - minY + 1)) };
}

// Whether a band of the page (between two pieces) is a jumble of ink rather than a gutter: most of its lines
// are crossed by more separate objects than a gutter ever is (a balloon or two), as the outlines of clouds,
// lettering, or a figure's detail are. A blurred border beside a narrow gutter is one long run, not a jumble.
function jumbledBand(mask, w, page, o, x0, x1, y0, y1, horizontal) {
  const length = horizontal ? x1 - x0 : y1 - y0, extent = horizontal ? y1 - y0 : x1 - x0, joinGap = Math.max(3, Math.round(length * 0.012));
  let jumbled = 0;
  for (let index = 0; index < extent; index++) {
    let runs = 0, lastInk = -10;
    for (let t = 0; t < length; t++) { const p = horizontal ? (y0 + index) * w + x0 + t : (y0 + t) * w + x0 + index; if (mask[p]) { if (t - lastInk > joinGap) runs++; lastInk = t; } }
    if (runs >= 2 * o.maxCrossingRuns) jumbled++;   // twice what a gutter with a balloon or two across it shows
  }
  return extent > 0 && jumbled / extent >= 0.6;
}
function joinAcrossNoGutter(panels, mask, w, page, o, joins) {
  const list = panels.map(panel => ({ ...panel, box: { ...panel.box }, ids: [panel.id] }));
  const maxGap = Math.round(Math.min(page.w, page.h) * 0.12), minGutter = Math.max(2, Math.round(Math.min(page.w, page.h) * o.minGutter));
  let joined = true;
  while (joined) {
    joined = false;
    outer: for (let i = 0; i < list.length; i++) for (let j = 0; j < list.length; j++) {
      if (i === j) continue;
      const a = list[i].box, b = list[j].box;
      // a above b, or a left of b
      for (const horizontal of [true, false]) {
        const aEnd = horizontal ? a.y + a.h : a.x + a.w, bStart = horizontal ? b.y : b.x, space = bStart - aEnd;
        if (space < 2 * minGutter || space > maxGap) continue;   // pieces a cut parted (a shared line, a gutter) stay parted
        const o0 = Math.max(horizontal ? a.x : a.y, horizontal ? b.x : b.y), o1 = Math.min(horizontal ? a.x + a.w : a.y + a.h, horizontal ? b.x + b.w : b.y + b.h), overlap = o1 - o0;
        if (overlap < 0.6 * Math.max(horizontal ? a.w : a.h, horizontal ? b.w : b.h)) continue;   // pieces of one panel are about as wide as each other
        // The band between them is read across both pieces' whole extent, as a gutter runs the width of the panels it parts.
        const u0 = Math.min(horizontal ? a.x : a.y, horizontal ? b.x : b.y), u1 = Math.max(horizontal ? a.x + a.w : a.y + a.h, horizontal ? b.x + b.w : b.y + b.h);
        const jumbled = horizontal ? jumbledBand(mask, w, page, o, u0, u1, aEnd, bStart, true) : jumbledBand(mask, w, page, o, aEnd, bStart, u0, u1, false);
        if (!jumbled) continue;
        const inkA = a.ink * a.w * a.h, inkB = b.ink * b.w * b.h, combined = union(a, b);
        joins.push({ a: { ...a }, b: { ...b }, horizontal });
        list[i] = { id: list[i].id, ids: [...list[i].ids, ...list[j].ids], box: { ...combined, ink: (inkA + inkB) / (combined.w * combined.h) } };
        list.splice(j, 1); joined = true; break outer;
      }
    }
  }
  return list;
}

// Pieces with no frame of their own that no gutter parts — the two fists, the figure and the balloon of a
// borderless panel drawn straight on the paper — are one panel. They are cut apart as the page is: by bands
// clear of every loose piece across the whole set, one way and then the other, down to sets that no band
// parts. Each such set is one group.
function groupLoosePieces(pieces, minGutter, horizontal, stuck, groups) {
  if (pieces.length < 2) { if (pieces.length) groups.push(pieces); return; }
  const start = box => horizontal ? box.y : box.x, end = box => horizontal ? box.y + box.h : box.x + box.w;
  const sorted = [...pieces].sort((a, b) => start(a) - start(b)), runs = [];
  let run = [sorted[0]], reach = end(sorted[0]);
  for (const piece of sorted.slice(1)) {
    if (start(piece) - reach >= minGutter) { runs.push(run); run = [piece]; reach = end(piece); } else { run.push(piece); reach = Math.max(reach, end(piece)); }
  }
  runs.push(run);
  if (runs.length === 1) { if (stuck) groups.push(pieces); else groupLoosePieces(pieces, minGutter, !horizontal, true, groups); return; }
  for (const part of runs) groupLoosePieces(part, minGutter, !horizontal, false, groups);
}

// Whether the pieces that line bands would cut a region into are panels: every piece that holds ink is at
// least one and a half panels' minimum width (or height) across. A strip between two border lines that holds
// nothing (a gutter) does not count; a strip of picture between the bars of a window does, and is too narrow.
function piecesArePanels(view, region, bands, horizontal, o) {
  const { labels, label, w, page } = view, extent = horizontal ? region.h : region.w, minPiece = (horizontal ? page.h * o.minPanelHeight : page.w * o.minPanelWidth) * 1.5;
  const edges = [0, ...bands.flatMap(band => [band.start, band.end]), extent];
  for (let i = 0; i < edges.length; i += 2) {
    const from = edges[i], to = edges[i + 1];
    if (to - from <= 0) continue;
    let ink = 0, n = 0;
    for (let a = from; a < to; a++) for (let b = 0; b < (horizontal ? region.w : region.h); b++) { n++; if (labels[horizontal ? (region.y + a) * w + region.x + b : (region.y + b) * w + region.x + a] === label) ink++; }
    if (ink / Math.max(1, n) >= 0.2 && to - from < minPiece) return false;
  }
  return true;
}

// Recursive cut of one region. Adds leaves (sub-regions) and links (leaf id pairs bridged by an object).
function segment(view, region, o, horizontal, depth, out) {
  let bands = depth > 12 ? [] : findGutters(view, region, horizontal, o);
  if (!bands.length && depth <= 12) { const other = findGutters(view, region, !horizontal, o); if (other.length) { bands = other; horizontal = !horizontal; } }
  // Without a gutter, panels may still be parted by a border line they share. The pieces such lines make must
  // be panels: the bars of a window inside one panel would cut it into strips too narrow to be panels, and
  // those lines are left alone.
  if (!bands.length && depth <= o.maxLineDepth) {
    const lineBands = h => { const found = findLines(view, region, h, o); return found.length && piecesArePanels(view, region, found, h, o) ? found : []; };
    bands = lineBands(horizontal);
    if (!bands.length) { const other = lineBands(!horizontal); if (other.length) { bands = other; horizontal = !horizontal; } }
  }
  if (out.trace && bands.length) out.trace.push({ depth, label: view.label, region, horizontal, bands: bands.map(band => [band.start, band.end, band.crossings.length]) });
  if (!bands.length) { out.leaves.push({ ...region, id: out.leaves.length, label: view.label }); return; }
  const pieces = [];
  let cursor = 0;
  for (const band of bands) { pieces.push({ from: cursor, to: band.start }); cursor = band.line ? band.start : band.end; }
  pieces.push({ from: cursor, to: horizontal ? region.h : region.w });
  const childLeaves = [];
  for (const piece of pieces) {
    const child = horizontal ? { x: region.x, y: region.y + piece.from, w: region.w, h: piece.to - piece.from } : { x: region.x + piece.from, y: region.y, w: piece.to - piece.from, h: region.h };
    const before = out.leaves.length;
    if (child.w > 0 && child.h > 0) segment(view, child, o, !horizontal, depth + 1, out);
    childLeaves.push(out.leaves.slice(before));
  }
  for (let index = 0; index < bands.length; index++) {
    for (const crossing of bands[index].crossings) {
      if (crossing.width < o.linkMinWidth) continue;
      const span = { from: (horizontal ? region.x : region.y) + crossing.from, to: (horizontal ? region.x : region.y) + crossing.to };
      const touches = leaf => { const a = horizontal ? leaf.x : leaf.y, b = a + (horizontal ? leaf.w : leaf.h) - 1; return Math.min(b, span.to) - Math.max(a, span.from) >= 0; };
      for (const a of childLeaves[index].filter(touches)) for (const b of childLeaves[index + 1].filter(touches)) out.links.push([a.id, b.id]);
    }
  }
}

// ---------------------------------------------------------------------------------------------------
// Second reading
// ---------------------------------------------------------------------------------------------------

// The cuts above go by connected regions of ink, and panels that touch (a picture drawn up to the border line of the panels below it, a hand reaching over a neighbour's edge) are one region,
// which its own gutters cannot always part. This cut looks at the page as a whole, whichever ink touches whichever: a band across a region is a separator when it is a long straight black line (a
// border two panels share) or a clean gutter (a line of paper with at most a balloon or two across it, open at both ends), and the black lines come first, since they hold even where the paper between
// two panels is crossed by a picture. The region is first shrunk to its ink, so a gutter is judged between the objects it parts and not against the page margin.
function shrinkToInk(ctx, region) {
  const { mask, w } = ctx;
  let x0 = region.x + region.w, x1 = region.x - 1, y0 = region.y + region.h, y1 = region.y - 1;
  for (let y = region.y; y < region.y + region.h; y++) for (let x = region.x; x < region.x + region.w; x++) if (mask[y * w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < x0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

// The black lines of a cut that leave pieces fit to be panels (the second reading's counterpart of piecesArePanels). A piece is solid when it is at least one and a half panels' minimum width (or height) across.
// Pieces that are not, side by side, make a run, and a run no wider than two border lines' thickness is the gap between a pair of lines (the gutter of two bordered panels, which a balloon may cross; the gap of
// a double line). A wider run of such pieces that holds a picture, or of three or more of them, is a strip of picture cut by lines drawn across it (the bars of a window, the rules of a notebook, a shelf, speed lines, a strip of caption):
// those lines are not borders between panels and are dropped (the lines between the pieces of the run; the lone line beside a lone strip), and the rest of the cut stands, if it leaves solid pieces.
function blackCutsMakePanels(ctx, region, bands, horizontal, o) {
  const { mask, w, page } = ctx, extent = horizontal ? region.h : region.w, across = horizontal ? region.w : region.h, side = Math.min(page.w, page.h);
  const minPiece = (horizontal ? page.h * o.minPanelHeight : page.w * o.minPanelWidth) * 1.5, gapMax = Math.round(side * o.maxLine) * 2, fringe = Math.max(2, Math.round(side * o.minGutter)) * 2 + 1;
  const inked = piece => {
    let ink = 0;
    for (let a = piece.from; a < piece.to; a++) for (let b = 0; b < across; b++) if (mask[horizontal ? (region.y + a) * w + region.x + b : (region.y + b) * w + region.x + a]) ink++;
    return ink / ((piece.to - piece.from) * across) >= 0.2;
  };
  let kept = bands;
  while (kept.length) {
    const edges = [0, ...kept.flatMap(band => [band.start, band.end]), extent];
    let run = [], bad = null;
    const strips = () => {
      const span = run.length ? run[run.length - 1].to - run[0].from : 0;
      if (!bad && span > gapMax && (run.length >= 3 || run.some(piece => piece.to - piece.from > fringe && inked(piece)))) bad = [run[0].k, run[run.length - 1].k];
      run = [];
    };
    for (let i = 0, k = 0; i < edges.length; i += 2, k++) {
      const piece = { from: edges[i], to: edges[i + 1], k };
      if (piece.to - piece.from <= 0) continue;
      if (piece.to - piece.from >= minPiece) strips(); else run.push(piece);
    }
    strips();
    if (!bad) break;
    // (the line k lies between the pieces k and k + 1)
    const drop = new Set();
    // (a run of three or more strips is lines drawn across a picture over and over, bars or speed lines, and the lines on both sides of it are of the same kind; two strips side by side lie between real borders and a line between them)
    if (bad[1] - bad[0] >= 2) for (let k = bad[0] - 1; k <= bad[1]; k++) drop.add(k); else if (bad[1] > bad[0]) drop.add(bad[0]); else { drop.add(bad[0] - 1); drop.add(bad[0]); }
    kept = kept.filter((_, k) => !drop.has(k));
  }
  return kept;
}
// Separator bands across a region in one direction: `black` bands (thin, and black along `splitLine` of the line) or `white` bands (gutters).
function splitBands(ctx, region, horizontal, o, black) {
  const { mask, w, page } = ctx, dark = horizontal ? ctx.dark.wide.h : ctx.dark.wide.v, thin = horizontal ? ctx.dark.thin.h : ctx.dark.thin.v, extent = horizontal ? region.h : region.w, length = horizontal ? region.w : region.h;
  const joinGap = Math.max(3, Math.round(length * 0.012)), reach = Math.max(3, Math.round(length * 0.012));
  const minGutter = Math.max(2, Math.round(Math.min(page.w, page.h) * o.minGutter)), maxLine = Math.max(minGutter, Math.round(Math.min(page.w, page.h) * o.maxLine));
  const minPiece = (horizontal ? page.h * o.minPanelHeight : page.w * o.minPanelWidth) * 0.5;
  const lineAt = index => ({ base: horizontal ? (region.y + index) * w + region.x : region.y * w + region.x + index, step: horizontal ? 1 : w });
  // How far the ink that touches an end of the line reaches in (an ink pixel within `reach` of the end counts as touching it): none at all, or an object of a balloon's size, leaves the end open;
  // the thin border line of a panel just inside the end closes it.
  const edgeOpen = (base, step, from, direction) => {
    let first = -1;
    for (let t = 0; t < reach && t < length; t++) if (mask[base + (from + direction * t) * step]) { first = t; break; }
    if (first < 0) return true;
    let run = 0;
    while (first + run < length && mask[base + (from + direction * (first + run)) * step]) run++;
    const size = first + run;
    return size >= o.splitEdgeMin * length && size <= o.splitEdgeMax * length;
  };
  // The share of a line that is black (the dark stretches, joined across small breaks).
  const blackShareIn = (marks, index) => {
    const { base, step } = lineAt(index);
    let span = 0, last = -10, start = -1, raw = 0;
    for (let t = 0; t < length; t++) if (marks[base + t * step]) { raw++; if (start < 0) start = t; else if (t - last > joinGap) { span += last - start + 1; start = t; } last = t; }
    if (start >= 0) span += last - start + 1;
    // (the share counted straight, and the share with the small breaks between the stretches filled: a border line is both black and unbroken, hatching is only the second)
    return Math.min(span / length, raw / length / o.splitSolid);
  };
  const blackShare = index => blackShareIn(dark, index);
  // A black line is made of the rows that are black along it (splitLine), and of the rows beside them that are black along splitLineEdge: hysteresis, so that a line which lies across the pixel grid, black along
  // most of one row and less of the next (how it falls depends on the scale of the scan), is as thick as it is.
  const solidRows = black ? Array.from({ length: extent }, (_, index) => blackShare(index) >= o.splitLine && blackShareIn(thin, index) >= o.splitThin) : null;
  const isBand = new Array(extent).fill(false);
  for (let index = 0; index < extent; index++) {
    const { base, step } = lineAt(index);
    let ink = 0, runs = 0, lastInk = -10;
    for (let t = 0; t < length; t++) { if (mask[base + t * step]) { ink++; if (t - lastInk > joinGap) runs++; lastInk = t; } }
    if (black) isBand[index] = solidRows[index] || ((solidRows[index - 1] || solidRows[index + 1]) && blackShare(index) >= o.splitLineEdge);
    else isBand[index] = length > 4 && ink <= o.splitCrossing * length && runs <= o.maxCrossingRuns && edgeOpen(base, step, 0, 1) && edgeOpen(base, step, length - 1, -1);
  }
  const bands = [];
  let start = -1;
  const close = end => {
    if (start < 0) return;
    const thickness = end - start;
    // A gutter parts panels when a border line runs along it on at least one side: a gap between loose pieces of art is a stretch of one picture.
    // A border line stands out from what lies beside it; a band of black that the lines around it match is the dark part of the art (a night sky, a head of hair, a fade to black).
    const aside = Math.max(2, Math.round(minGutter));
    const standsOut = !black || (start - aside >= 0 && blackShare(start - aside) < o.splitStandOut) || (end - 1 + aside < extent && blackShare(end - 1 + aside) < o.splitStandOut);
    const framedSide = black || [1, 2, 3].some(d => (start - d >= 0 && blackShare(start - d) >= o.splitFrame) || (end - 1 + d < extent && blackShare(end - 1 + d) >= o.splitFrame));
    if (standsOut && framedSide && thickness >= (black ? 2 : minGutter) && (!black || thickness <= maxLine) && start >= minPiece && extent - end >= minPiece) {
      // The objects that bridge a gutter: stretches along it that are ink in at least half of its lines.
      const needed = Math.max(1, Math.ceil(thickness * 0.5)), presence = new Uint16Array(length), crossings = [];
      if (!black) for (let index = start; index < end; index++) { const { base, step } = lineAt(index); for (let t = 0; t < length; t++) if (mask[base + t * step]) presence[t]++; }
      const mergeGap = Math.max(3, Math.round(length * 0.01));
      let run = -1;
      for (let t = 0; t <= length; t++) {
        const bridging = !black && t < length && presence[t] >= needed;
        if (bridging && run < 0) run = t;
        else if (!bridging && run >= 0) { const last = crossings[crossings.length - 1]; if (last && run <= last.to + mergeGap) last.to = t - 1; else crossings.push({ from: run, to: t - 1 }); run = -1; }
      }
      // A border line is cut out with the fringe of its anti-aliasing and the slant of a scan, a pixel or two on each side, which would otherwise be left behind as a sliver of ink.
      const fringe = black ? Math.max(1, Math.round(minGutter * 0.67)) : 0;
      bands.push({ start: Math.max(0, start - fringe), end: Math.min(extent, end + fringe), line: black, crossings: crossings.map(c => ({ ...c, width: (c.to - c.from + 1) / length })) });
    }
    start = -1;
  };
  for (let index = 0; index < extent; index++) { if (isBand[index]) { if (start < 0) start = index; } else close(index); }
  close(extent);
  return black && bands.length ? blackCutsMakePanels(ctx, region, bands, horizontal, o) : bands;
}

// Recursive cut of a region into leaves, with the pairs of leaves that an object bridges across a gutter (`links`).
function splitRegion(ctx, region0, horizontal, depth, out, o) {
  const region = shrinkToInk(ctx, region0);
  if (!region) return;
  let bands = [];
  if (depth <= 12) for (const black of [true, false]) {
    bands = splitBands(ctx, region, horizontal, o, black);
    if (!bands.length) { const other = splitBands(ctx, region, !horizontal, o, black); if (other.length) { bands = other; horizontal = !horizontal; } }
    if (bands.length) break;
  }
  if (!bands.length) { out.leaves.push({ ...region, id: out.leaves.length }); return; }
  if (out.trace) out.trace.push({ split: true, depth, region: { ...region }, horizontal, bands: bands.map(band => [band.start, band.end, band.line ? 'line' : 'gap', band.crossings.length]) });
  const pieces = [];
  let cursor = 0;
  for (const band of bands) { pieces.push({ from: cursor, to: band.start }); cursor = band.end; }
  pieces.push({ from: cursor, to: horizontal ? region.h : region.w });
  const childLeaves = [];
  for (const piece of pieces) {
    const child = horizontal ? { x: region.x, y: region.y + piece.from, w: region.w, h: piece.to - piece.from } : { x: region.x + piece.from, y: region.y, w: piece.to - piece.from, h: region.h };
    const before = out.leaves.length;
    if (child.w > 0 && child.h > 0) splitRegion(ctx, child, !horizontal, depth + 1, out, o);
    childLeaves.push(out.leaves.slice(before));
  }
  // The leaves on the two sides of a border line are parted: no scene is made of both.
  if (bands.some(band => band.line)) (out.parted ||= []).push(childLeaves.map(list => new Set(list.map(leaf => leaf.id))));
  for (let index = 0; index < bands.length; index++) for (const crossing of bands[index].crossings) {
    if (crossing.width < o.linkMinWidth) continue;
    const span = { from: (horizontal ? region.x : region.y) + crossing.from, to: (horizontal ? region.x : region.y) + crossing.to };
    const touches = leaf => { const a = horizontal ? leaf.x : leaf.y, b = a + (horizontal ? leaf.w : leaf.h) - 1; return Math.min(b, span.to) - Math.max(a, span.from) >= 0; };
    for (const a of childLeaves[index].filter(touches)) for (const b of childLeaves[index + 1].filter(touches)) out.links.push([a.id, b.id]);
  }
}

// The border lines that cut the whole page, which the second reading's first cut would make: where a line black along most of the page (a row of panels' shared top border) is found
// across it, the page is read in tiers, and no scene should lie across such a line.
function pageTiers(ctx, frame, o) {
  const region = shrinkToInk(ctx, frame);
  if (!region) return [];
  for (const horizontal of [true, false]) {
    const bands = splitBands(ctx, region, horizontal, o, true);
    if (bands.length) return bands.map(band => ({ horizontal, at: (horizontal ? region.y : region.x) + (band.start + band.end) / 2, from: horizontal ? region.x : region.y, to: horizontal ? region.x + region.w : region.y + region.h }));
  }
  return [];
}
// A scene lies across such a line when a good part of its box (a normal panel's worth) is on each side of it.
function acrossTier(scene, tier) {
  const start = tier.horizontal ? scene.y : scene.x, size = tier.horizontal ? scene.h : scene.w, along = tier.horizontal ? [scene.x, scene.x + scene.w] : [scene.y, scene.y + scene.h];
  const reach = Math.min(along[1], tier.to) - Math.max(along[0], tier.from);
  return reach >= (along[1] - along[0]) * 0.5 && tier.at - start >= size * 0.15 && start + size - tier.at >= size * 0.15;
}

// ---------------------------------------------------------------------------------------------------
// Scenes
// ---------------------------------------------------------------------------------------------------

const gap = (a, b) => Math.max(Math.max(a.x, b.x) - Math.min(a.x + a.w, b.x + b.w), Math.max(a.y, b.y) - Math.min(a.y + a.h, b.y + b.h), 0);
const union = (a, b) => { const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }; };
// Is a scene that lies inside another scene's box a piece of that scene's own picture (to be dropped), or a panel of its own that the other scene's box was stretched over (to be kept)? Judged on their own ink:
// the pieces overlap (a figure inside its panel), or a stretch of paper between them that is wider than any gutter (a balloon's white inside: 4% to 15% of the page) and no straight edge parts them. A real panel
// lies behind a gutter, a few pixels from the other panel's ink (page 23 and page 123 of Shomin Sample Volume 01), whatever the shape of its edge.
function nestedIsOnePicture(small, big, mask, w, h) {
  if (!small.core || !big.core) return true;
  if (overlapArea(small.core, big.core) > 0) return !facingEdgesStraight(mask, w, small.core, big.core);
  const between = gap(small.core, big.core), side = Math.min(w, h);
  return between >= side * 0.04 && between <= side * 0.15 && !facingEdgesStraight(mask, w, small.core, big.core);
}
// Scenes that lie inside another scene (1.9.30). A borderless panel can fall into two loose pieces that the grouping step may not join (the joined box would cover too much of a neighbour),
// leaving the whole panel and, nested in it, one of its pieces: Animation Mode then showed the same art twice, zoomed in on the piece, then on the whole. A scene with at least `share` of its box inside the box of a
// larger scene is dropped, the larger one stays. An inset (a framed scene, drawn over its picture) and the picture it is drawn over (the background scene) are never taken for a nested copy. Returns the scenes kept.
// `together(small, big)` says whether the two are one picture (detectPanels: their own ink is near and no straight edge parts them, the test the grouping step uses); where a big scene has grown over panels of its own,
// which a straight gutter parts from it, the small scenes are real panels and are kept.
function dropNestedScenes(scenes, share = 0.9, together = () => true) {
  const area = box => box.w * box.h;
  let kept = scenes.slice(), dropped = true;
  while (dropped) {
    dropped = false;
    for (const small of kept.slice().sort((a, b) => area(a) - area(b))) {
      if (small.framed || small.background || area(small) <= 0) continue;
      const big = kept.find(other => other !== small && !other.background && (area(other) > area(small) || (area(other) === area(small) && kept.indexOf(other) < kept.indexOf(small))) && overlapArea(small, other) >= area(small) * share && together(small, other));
      if (big) { kept = kept.filter(scene => scene !== small); dropped = true; break; }
    }
  }
  return kept;
}
const overlapArea = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

// Whether two boxes face each other across a gutter, each ending in a straight edge: along the stretch where
// they overlap, the ink of each ends on (nearly) the same line in most columns (or rows), as art cut at a
// gutter does; the outline of a figure or a ship ends at a different height everywhere, and a figure standing
// beside a cut edge is not parted from it by a gutter.
function facingEdgesStraight(mask, w, a, b) {
  const vertical = Math.max(a.y, b.y) >= Math.min(a.y + a.h, b.y + b.h);   // one above the other
  const first = vertical ? (a.y < b.y ? a : b) : (a.x < b.x ? a : b), second = first === a ? b : a;
  const o0 = vertical ? Math.max(a.x, b.x) : Math.max(a.y, b.y), o1 = vertical ? Math.min(a.x + a.w, b.x + b.w) : Math.min(a.y + a.h, b.y + b.h);
  // Too short a stretch to tell a cut edge from a gentle curve: not straight.
  if (o1 - o0 < Math.min(w, mask.length / w) * 0.25) return false;
  const edge = (box, atEnd) => {
    const depth = Math.max(4, Math.round((vertical ? box.h : box.w) * 0.3)), positions = [];
    for (let t = o0; t < o1; t++) {
      let found = -1;
      for (let d = 0; d < depth; d++) {
        const line = atEnd ? (vertical ? box.y + box.h - 1 - d : box.x + box.w - 1 - d) : (vertical ? box.y + d : box.x + d);
        if (line < 0 || line >= (vertical ? mask.length / w : w)) break;
        if (mask[vertical ? line * w + t : t * w + line]) { found = d; break; }
      }
      positions.push(found);
    }
    // Straight, if tilted (a scan is seldom level, and some layouts slant their panels): most columns end close
    // to one line fitted through them, in up to three stretches (a row of panels of different heights).
    const points = positions.map((p, i) => [i, p]).filter(([, p]) => p >= 0);
    if (points.length < positions.length * 0.6) return false;
    const stretches = Math.min(3, Math.max(1, Math.round(points.length / 120)));
    let inliers = 0;
    for (let k = 0; k < stretches; k++) {
      const part = points.slice(Math.floor(k * points.length / stretches), Math.floor((k + 1) * points.length / stretches));
      inliers += lineInliers(part, 4);
    }
    return inliers >= positions.length * 0.75;
  };
  return edge(first, true) && edge(second, false);
}

// How many of the points lie within `tolerance` of a straight line fitted through them (fitted twice, the
// second time without the points that strayed furthest, so a balloon's tail does not pull the line away).
function lineInliers(points, tolerance) {
  const fit = pts => { const n = pts.length; let sx = 0, sy = 0, sxx = 0, sxy = 0; for (const [x, y] of pts) { sx += x; sy += y; sxx += x * x; sxy += x * y; } const d = n * sxx - sx * sx; const b = Math.abs(d) < 1e-9 ? 0 : (n * sxy - sx * sy) / d; return { a: (sy - b * sx) / n, b }; };
  if (points.length < 2) return 0;
  let line = fit(points);
  const residuals = points.map(([x, y]) => Math.abs(y - (line.a + line.b * x))).sort((p, q) => p - q), cut = residuals[Math.floor(residuals.length / 2)] * 2 + 1;
  const kept = points.filter(([x, y]) => Math.abs(y - (line.a + line.b * x)) <= cut);
  if (kept.length >= 2) line = fit(kept);
  return points.filter(([x, y]) => Math.abs(y - (line.a + line.b * x)) <= tolerance).length;
}

// Reading order (1.9.31): by recursive cuts, the way a person reads a page. The panels are cut into an upper and a lower group by a horizontal line that crosses (almost) none of them, each group is ordered
// in turn, and the groups follow one another; where no horizontal line will do (a tall panel stands beside a stack of others) the cut is a vertical line, and its groups are read left to right, or right to left.
// A panel may cross the line a little (a balloon's reach, a padded box): up to CUT_TOLERANCE of its own length on the shorter side. Where neither cut is found the panels are ordered row by row, as before.
// (Rows alone were not enough: a tall panel made every panel that overlapped it one row, and a row is read by its right edges, so a panel 18 px further right came before the panel above it.)
const CUT_TOLERANCE = 0.3;
function bestCut(boxes, horizontal) {
  const start = box => (horizontal ? box.y : box.x), size = box => Math.max(1, horizontal ? box.h : box.w), end = box => start(box) + size(box), centre = box => start(box) + size(box) / 2;
  const sorted = [...boxes].sort((a, b) => centre(a) - centre(b) || start(a) - start(b));
  let best = null;
  for (let k = 1; k < sorted.length; k++) {
    const upper = sorted.slice(0, k), lower = sorted.slice(k);
    for (const line of [...upper.map(end), ...lower.map(start)]) {
      let cross = 0;
      for (const box of upper) cross = Math.max(cross, (end(box) - line) / size(box));
      for (const box of lower) cross = Math.max(cross, (line - start(box)) / size(box));
      if (!best || cross < best.cross - 1e-9) best = { cross, upper, lower };
    }
  }
  return best;
}
function rowsOrder(boxes, rightToLeft) {
  const rows = [];
  for (const box of [...boxes].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows.find(candidate => { const overlap = Math.min(candidate.bottom, box.y + box.h) - Math.max(candidate.top, box.y); return overlap > 0 && overlap >= 0.5 * Math.min(box.h, candidate.bottom - candidate.top); });
    if (row) { row.items.push(box); row.top = Math.min(row.top, box.y); row.bottom = Math.max(row.bottom, box.y + box.h); }
    else rows.push({ top: box.y, bottom: box.y + box.h, items: [box] });
  }
  rows.sort((a, b) => a.top - b.top);
  return rows.flatMap(row => row.items.sort((a, b) => rightToLeft ? (b.x + b.w) - (a.x + a.w) : a.x - b.x));
}
function orderByCuts(boxes, rightToLeft) {
  if (boxes.length < 2) return boxes;
  const across = bestCut(boxes, true), down = bestCut(boxes, false), acrossOk = across && across.cross <= CUT_TOLERANCE, downOk = down && down.cross <= CUT_TOLERANCE;
  // Rows first (a page is read row by row) unless the horizontal line is not clean and the vertical one is cleaner: a tall panel standing beside a stack is cut off by the vertical line.
  const rows = acrossOk && (!downOk || across.cross <= 0.05 || across.cross <= down.cross);
  if (rows) return [...orderByCuts(across.upper, rightToLeft), ...orderByCuts(across.lower, rightToLeft)];
  if (downOk) { const first = orderByCuts(down.upper, rightToLeft), second = orderByCuts(down.lower, rightToLeft); return rightToLeft ? [...second, ...first] : [...first, ...second]; }
  return rowsOrder(boxes, rightToLeft);
}
export function readingOrder(boxes, rightToLeft = false) {
  return orderByCuts([...boxes].sort((a, b) => a.y - b.y || a.x - b.x), rightToLeft);
}

// The scenes of one reading of the page: the pieces the cuts left (`leaves`, and `links`, the pairs of pieces an object bridges) are sorted into panels and text, the text goes with the nearest panel, bridged panels
// and panels that overlap are shown together, loose pieces of a borderless panel are grouped, nested copies are dropped. `labels` says which ink belongs to which region (a leaf's own ink is its label's pixels
// inside its box); `out` carries the trace and receives the joins. Everything the reading found goes to `debug`.
function readScenes(env, leaves, links, labels, out, debug) {
  const { o, w, h, page, mask, walls, frame, bleed, background, options } = env;
  const items = leaves.map(leaf => ({ id: leaf.id, box: inkBox({ labels, label: leaf.label, w }, leaf) })).filter(item => item.box);
  // A panel is big enough and holds ink — or is a frame with little inside it (a border drawn around paper or loose pieces).
  const isPanel = ({ box }) => box.w >= w * o.minPanelWidth && box.h >= h * o.minPanelHeight && (box.ink >= o.minPanelInk || framed(mask, w, box, o.framedEdge, walls, frame));
  let panels = items.filter(isPanel);
  const text = items.filter(item => !isPanel(item));
  // Two panel-sized pieces that lie one above the other (or side by side) with a jumble of ink between them
  // rather than a gutter are parts of one panel whose border the mask did not close (a page cropped through
  // its panels, a border fused with a neighbour's).
  panels = joinAcrossNoGutter(panels, mask, w, page, o, out.joins = []);
  for (const panel of panels) { panel.framed = framed(mask, w, panel.box, o.framedEdge, walls, frame); panel.core = { ...panel.box }; }   // the panel's own ink, before text is attached
  Object.assign(debug, { leaves: leaves.length, joins: out.joins.length, panels: panels.length, framedPanels: panels.filter(panel => panel.framed).length, text: text.length, links: links.length, boxes: options.debugBoxes ? panels.map(panel => ({ ...panel.box, ink: +panel.box.ink.toFixed(2), framed: panel.framed })) : undefined, trace: out.trace || undefined, joinsList: options.debugJoins ? out.joins : undefined });
  if (panels.length < 2) return { panels, text, scenes: [], backgroundScene: null, early: 'no-panels' };
  // Floating text goes with the nearest panel; links that involve it are carried over to that panel.
  const owner = new Map(), reach = Math.min(w, h) * o.attachDistance;
  for (const item of text) {
    let best = null, bestGap = Infinity;
    for (const panel of panels) { const distance = gap(panel.box, item.box); if (distance < bestGap) { bestGap = distance; best = panel; } }
    // Text beside a panel is small next to it; a strip of art running the height of the page is not its text.
    if (best && bestGap <= reach && item.box.w <= best.box.w && item.box.h <= best.box.h) { if (options.debugAttach) (debug.attached ||= []).push({ item: { ...item.box }, to: { ...best.core } }); best.box = { ...best.box, ...union(best.box, item.box) }; owner.set(item.id, best.id); }
  }
  // Scenes start as one per panel. Panels bridged by a crossing object, or whose boxes overlap because a
  // balloon of one is drawn over the other, are shown together, unless the combined box would grow past
  // most of the page or swallow a panel that is not involved: then they stay separate, and the balloon is
  // still complete inside the panel it belongs to.
  let scenes = panels.map(panel => ({ ...panel.box, ids: new Set([panel.id]), framed: panel.framed, core: panel.core }));
  // A piece lying inside another's own ink (lettering, a balloon, a figure inside its panel) belongs to it. The
  // panel's own ink is what counts, not its box grown by attached text, which may reach over a neighbour.
  const inside = (small, big) => overlapArea(big.core, small.core) >= small.core.w * small.core.h * 0.9;
  // (Second reading only: leaves on the two sides of a border line the cut followed are parted, and no scene is made of both.)
  const parted = (a, b) => (env.parted || []).some(sides => { const sa = sides.findIndex(side => [...a.ids].some(id => side.has(id))), sb = sides.findIndex(side => [...b.ids].some(id => side.has(id))); return sa >= 0 && sb >= 0 && sa !== sb; });
  let absorbed = true;
  while (absorbed) {
    absorbed = false;
    outer: for (let i = 0; i < scenes.length; i++) for (let j = 0; j < scenes.length; j++) {
      if (i === j) continue;
      const big = scenes[i], small = scenes[j];
      if (small.core.w * small.core.h < big.core.w * big.core.h && inside(small, big)) { if (out.trace) out.trace.push({ absorb: [big.x, big.y, big.w, big.h], small: [small.x, small.y, small.w, small.h] }); scenes[i] = { ...union(big, small), ids: new Set([...big.ids, ...small.ids]), framed: big.framed, core: big.core }; scenes.splice(j, 1); absorbed = true; break outer; }
    }
  }
  // On a page whose art runs off the edges (step 5), the pieces of the picture that have no frame of their own
  // — silhouettes, figures, balloons — are one scene, the picture, when what lies between them is not a gutter
  // but a stretch of the picture: neither piece ends in a straight edge there. Borderless panels parted by a
  // real gutter end straight, where the art is cut, and stay apart. A framed box is an inset drawn over the picture.
  // (On black paper, black art and the paper are one and the same, so such a page always counts as running off its edges.)
  let backgroundScene = null;
  if (bleed >= o.bleedSides || background.dark) {
    const loose = () => scenes.filter(scene => !scene.framed);
    let joined = true;
    while (joined) {
      joined = false;
      const pieces = loose();
      outer: for (let i = 0; i < pieces.length; i++) for (let j = i + 1; j < pieces.length; j++) {
        const a = pieces[i], b = pieces[j];
        // Pieces near each other are one picture unless a straight edge parts them; on black paper, where the art's own
        // black holds the pieces apart, pieces that lie over one another are one picture as well.
        // (Judged on each piece's own ink, not on a box grown by attached text.)
        const overlapping = background.dark && overlapArea(a.core, b.core) >= 0.5 * Math.min(a.core.w * a.core.h, b.core.w * b.core.h);
        if (parted(a, b) || (!overlapping && (gap(a.core, b.core) > Math.min(w, h) * 0.12 || facingEdgesStraight(mask, w, a.core, b.core)))) continue;
        const merged = { ...union(a, b), ids: new Set([...a.ids, ...b.ids]), framed: false, background: true, core: union(a.core, b.core) };
        if (out.trace) out.trace.push({ picture: [a.x, a.y, a.w, a.h], with: [b.x, b.y, b.w, b.h] });
        scenes = scenes.filter(scene => scene !== a && scene !== b); scenes.push(merged); joined = true; break outer;
      }
    }
    backgroundScene = scenes.find(scene => scene.background) || null;
    // Pieces inside the picture belong to it.
    if (backgroundScene) for (const scene of scenes.filter(scene => scene !== backgroundScene && !scene.framed && inside(scene, backgroundScene))) { scenes = scenes.filter(item => item !== scene); Object.assign(backgroundScene, union(backgroundScene, scene)); for (const id of scene.ids) backgroundScene.ids.add(id); }
    // A small loose piece left over on such a page — a lit face, a window in the night, a figure off by itself —
    // is a detail of the picture, not a panel of its own: it goes with the nearest scene that is not an inset.
    if (backgroundScene) for (const scene of scenes.filter(scene => scene !== backgroundScene && !scene.framed && scene.w * scene.h < w * h * o.detailArea)) {
      const hosts = scenes.filter(other => other !== scene && !other.framed);
      if (!hosts.length) continue;
      const host = hosts.reduce((best, other) => gap(other, scene) < gap(best, scene) ? other : best);
      if (out.trace) out.trace.push({ detail: [scene.x, scene.y, scene.w, scene.h], of: [host.x, host.y, host.w, host.h] });
      scenes = scenes.filter(item => item !== scene); Object.assign(host, union(host, scene), { core: union(host.core, scene.core) }); for (const id of scene.ids) host.ids.add(id);
    }
  }
  debug.backgroundScene = Boolean(backgroundScene);
  const owned = id => { const panel = panels.find(item => item.ids.includes(id)); const root = panel ? panel.id : owner.get(id); return scenes.find(scene => scene.ids.has(root)); };
  const canMerge = (a, b) => {
    if (a.background || b.background) return null;   // an inset stays apart from the picture it is drawn over
    if (parted(a, b)) return null;
    const combined = union(a, b);
    // A piece lying inside the other's own ink (lettering, a balloon inside its panel) joins it whatever the size: the scene does not grow.
    const contained = inside(a, b) || inside(b, a);
    if (!contained && combined.w * combined.h > w * h * o.maxSceneArea) return null;
    if (!contained) for (const other of scenes) { if (other === a || other === b) continue; if (overlapArea(combined, other) > other.w * other.h * o.maxSwallow) return null; }
    return { ...combined, ids: new Set([...a.ids, ...b.ids]), framed: a.framed || b.framed, core: union(a.core, b.core) };
  };
  const apply = (a, b, why) => { const merged = canMerge(a, b); if (!merged) return false; if (out.trace) out.trace.push({ merge: why, a: [a.x, a.y, a.w, a.h], b: [b.x, b.y, b.w, b.h] }); scenes = scenes.filter(scene => scene !== a && scene !== b); scenes.push(merged); return true; };
  for (const [a, b] of links) { const sa = owned(a), sb = owned(b); if (sa && sb && sa !== sb) apply(sa, sb, 'link'); }
  // The loose pieces of a borderless panel drawn straight on the paper (no frame, and no band of paper that
  // parts them) are one scene: the two fists, the figure and the balloon. As on a page whose art runs off its
  // edges, pieces near each other are one picture unless a straight edge parts them — the border of a panel
  // the mask could not close still ends straight where it was cut. The scene must not swallow a panel that is
  // not part of it; then the pieces stay as they are. (A group that covers most of the page makes the page one
  // picture, which the full-page check below turns into the whole page.)
  const groups = [], near = Math.min(w, h) * 0.12;
  groupLoosePieces(scenes.filter(scene => !scene.framed && !scene.background), Math.max(2, Math.round(Math.min(w, h) * o.minGutter)), true, false, groups);
  let grouped = 0;
  for (const group of groups.filter(group => group.length > 1)) {
    if (out.trace) out.trace.push({ stuck: group.map(piece => [piece.x, piece.y, piece.w, piece.h]) });
    // Within the group, the pieces that go together: joined pairwise, through any piece between them.
    const sets = group.map(piece => [piece]);
    for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length; j++) {
      const a = group[i], b = group[j];
      if (out.trace) out.trace.push({ pair: [[a.core.x, a.core.y, a.core.w, a.core.h], [b.core.x, b.core.y, b.core.w, b.core.h]], gap: gap(a.core, b.core), straight: facingEdgesStraight(mask, w, a.core, b.core) });
      if (gap(a.core, b.core) > near || facingEdgesStraight(mask, w, a.core, b.core) || parted(a, b)) continue;
      const sa = sets.find(set => set.includes(a)), sb = sets.find(set => set.includes(b));
      if (sa !== sb) { sa.push(...sb); sets.splice(sets.indexOf(sb), 1); }
    }
    for (const set of sets.filter(set => set.length > 1)) {
      const combined = set.reduce((acc, piece) => union(acc, piece));
      if (set.some((a, i) => set.some((b, j) => i < j && parted(a, b)))) continue;
      if (scenes.some(other => !set.includes(other) && overlapArea(combined, other) > other.w * other.h * o.maxSwallow)) continue;
      if (out.trace) out.trace.push({ group: set.map(piece => [piece.x, piece.y, piece.w, piece.h]) });
      scenes = scenes.filter(scene => !set.includes(scene));
      scenes.push({ ...combined, ids: new Set(set.flatMap(piece => [...piece.ids])), framed: false, core: set.map(piece => piece.core).reduce((acc, core) => union(acc, core)) });
      grouped++;
    }
  }
  debug.groups = grouped;
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < scenes.length; i++) for (let j = i + 1; j < scenes.length; j++) {
      const a = scenes[i], b = scenes[j], smaller = Math.min(a.w * a.h, b.w * b.h);
      if (smaller > 0 && overlapArea(a, b) >= smaller * o.mergeOverlap && apply(a, b, 'overlap')) { merged = true; break outer; }
    }
  }
  scenes = dropNestedScenes(scenes, o.nestedShare, (small, big) => nestedIsOnePicture(small, big, mask, w, h));
  const coverage = panels.reduce((sum, panel) => sum + panel.box.w * panel.box.h, 0) / (w * h);
  return { panels, text, scenes, backgroundScene, coverage, early: null };
}

// What the sanity checks make of a reading: the scenes in reading order and padded, or the reason the page is shown as one scene.
function judgeReading(env, reading, debug) {
  const { o, w, h, skew } = env;
  if (reading.early) return { reason: reading.early };
  let { scenes } = reading;
  const { coverage } = reading;
  // Overlaps between scenes mean a misread layout, except an inset lying over the picture it is drawn on.
  let residual = 0;
  for (let i = 0; i < scenes.length; i++) for (let j = i + 1; j < scenes.length; j++) { if ((scenes[i].background && scenes[j].framed) || (scenes[j].background && scenes[i].framed)) continue; residual += overlapArea(scenes[i], scenes[j]); }
  const largest = Math.max(...scenes.map(scene => scene.w * scene.h)) / (w * h);
  Object.assign(debug, { scenes: scenes.length, coverage, residual: residual / (w * h), largest });
  if (scenes.length > o.maxScenes || coverage < o.minCoverage) return { reason: 'coverage' };
  if (scenes.length === 1) return { reason: 'single-group' };
  if (largest >= o.fullPageFraction && !reading.backgroundScene) return { reason: 'full-page' };
  if (residual > w * h * o.maxResidualOverlap) return { reason: 'overlap' };
  const pad = Math.round(Math.min(w, h) * o.padding);
  scenes = readingOrder(scenes, o.rightToLeft).map(box => rotateBoxBack(box, w, h, skew)).map(box => { const x = Math.max(0, box.x - pad), y = Math.max(0, box.y - pad); return { x, y, w: Math.min(w, box.x + box.w + pad) - x, h: Math.min(h, box.y + box.h + pad) - y }; });
  return { panels: scenes };
}

// The correction pass (resplit). Scenes the first reading made can be stretched over other panels: a box grown by attached text, a merge across a picture that touches a neighbour. A scene is composite when
// it holds two or more framed scenes of the second reading (each a panel of normal size drawn with its own border) and it lies partly over another scene, which a stretched box does and an inset (a small scene
// lying wholly inside a picture) does not. Where one is found, the scenes that belong together with it (those that overlap one another, transitively, in either reading) are read again, as the second reading
// has them; scenes elsewhere on the page stay as they were.
// The share of the page where scenes lie partly over one another (not counting a scene that lies wholly inside another).
function tangledShare(scenes, pageArea) {
  let tangled = 0;
  for (let i = 0; i < scenes.length; i++) for (let j = i + 1; j < scenes.length; j++) {
    const over = overlapArea(scenes[i], scenes[j]), smaller = Math.min(scenes[i].w * scenes[i].h, scenes[j].w * scenes[j].h);
    if (over > 0 && over < smaller * 0.85) tangled += over;
  }
  return tangled / pageArea;
}
function resplitScenes(env, first, again, tiers, debug) {
  const { o, w, h } = env, alt = again.reading, area = box => box.w * box.h, shared = (a, b) => overlapArea(a, b);
  const composite = first.scenes.filter(scene => area(scene) >= w * h * o.resplitMinArea && tiers.some(tier => acrossTier(scene, tier)));
  if (!composite.length) return null;
  // The cluster: scenes of both readings, linked when they overlap.
  const nodes = [...first.scenes.map(scene => ({ scene, alt: false })), ...alt.scenes.map(scene => ({ scene, alt: true }))];
  const seen = new Set(), queue = composite.map(scene => nodes.find(node => node.scene === scene));
  for (const node of queue) seen.add(node);
  while (queue.length) {
    const node = queue.pop();
    for (const other of nodes) if (!seen.has(other) && other.alt !== node.alt && shared(node.scene, other.scene) >= Math.min(area(node.scene), area(other.scene)) * 0.1) { seen.add(other); queue.push(other); }
  }
  const inCluster = box => nodes.some(node => seen.has(node) && overlapArea(node.scene, { x: box.x + box.w / 2, y: box.y + box.h / 2, w: 1, h: 1 }) > 0);
  const scenes = [...first.scenes.filter(scene => !seen.has(nodes.find(node => node.scene === scene))), ...alt.scenes.filter(scene => seen.has(nodes.find(node => node.scene === scene)))];
  const panels = [...first.panels.filter(panel => !inCluster(panel.box)), ...alt.panels.filter(panel => inCluster(panel.box))];
  debug.resplit = { composite: composite.map(scene => [scene.x, scene.y, scene.w, scene.h]), cluster: [...seen].length };
  // The second reading takes the place of the scenes it replaces only if it holds what they held: each scene of any size that goes is covered by scenes of the second reading (a panel that goes with nothing in
  // its place, cut into slivers by the lines drawn across it, is a panel lost).
  const keptAlt = alt.scenes.filter(scene => seen.has(nodes.find(node => node.scene === scene)));
  const covered = scene => keptAlt.reduce((sum, other) => sum + overlapArea(scene, other), 0) >= area(scene) * o.resplitCover;
  if (first.scenes.some(scene => seen.has(nodes.find(node => node.scene === scene)) && area(scene) >= w * h * 0.02 && !covered(scene))) { debug.resplit.refused = 'lost'; return null; }
  // The second reading finds the gutters between panels less readily than the first (its lines are the long ones), so it can run two panels the first reading kept apart together: no scene of it holds two panel-sized scenes of the first.
  const apart = first.scenes.filter(scene => area(scene) >= w * h * o.resplitMerge);
  if (keptAlt.some(scene => apart.filter(other => overlapArea(scene, other) >= area(other) * 0.8).length >= 2)) { debug.resplit.refused = 'merged'; return null; }
  return { ...first, scenes, panels, coverage: panels.reduce((sum, panel) => sum + panel.box.w * panel.box.h, 0) / (w * h) };
}

export function detectPanels(data, width, height, options = {}) {
  const o = { ...DEFAULT_OPTIONS, ...options }, w = width, h = height, page = { w, h };
  const whole = { panels: [{ x: 0, y: 0, w, h }], confident: false };
  if (w < 40 || h < 40) return whole;
  // A black border around the page (a scanner's, or a digital page set in black) is trimmed first, and the paper colour read inside it.
  const black = darkMask(data, w, h), border = contentFrame(black, w, h, { x: 0, y: 0, w, h }, o.darkBorder, true);
  // Inside a black border the page is cropped to its panels already, and the page edge stands for their borders
  // (walls); otherwise a scanner's shadow along an edge is left out.
  const walls = { left: border.x > 0, top: border.y > 0, right: border.x + border.w < w, bottom: border.y + border.h < h };
  const trimmed = walls.left || walls.top || walls.right || walls.bottom;
  const background = estimateBackground(data, w, h, border), raw = buildMask(data, w, h, background), frame = trimmed ? border : contentFrame(raw, w, h, border, o.shadow, true);
  const bleed = bleedSides(raw, w, border, o);
  // (The masks are turned by -skew: estimateSkew measures how far the lines slope, rotateMask turns the picture the other way. Until 1.8.81 they were
  // turned by +skew, which doubled the slope instead of taking it out — the panels were still found, but their boxes came out loose on a skewed scan.)
  const enclosures = [], skew = estimateSkew(raw, w, h, o.maxSkewDegrees), straight = rotateMask(raw, w, h, -skew), mask = fillEnclosedPaper(straight, w, h, frame, enclosures), dark = rotateMask(black, w, h, -skew);
  let lines = null;
  const lineDark = () => lines ||= (() => { const side = Math.min(w, h), limit = share => share > 0 ? Math.round(side * share) : Infinity, [wide, thin] = thinStrokes(dark, w, h, limit(o.splitRun), o.splitThin > 0 ? limit(o.splitThinRun) : limit(o.splitRun)); return { wide, thin }; })();
  const { boxes, labels } = components(mask, w, frame), out = { leaves: [], links: [], trace: options.trace ? [] : null };
  for (const blob of boxes) {
    if (blob.area < 6) continue;
    const view = { labels, label: blob.label, w, page, walls, frame, dark };
    if (blob.w < w * o.minPanelWidth || blob.h < h * o.minPanelHeight) { out.leaves.push({ x: blob.x, y: blob.y, w: blob.w, h: blob.h, id: out.leaves.length, label: blob.label }); continue; }
    segment(view, { x: blob.x, y: blob.y, w: blob.w, h: blob.h }, o, true, 0, out);
  }
  const env = { o, w, h, page, mask, walls, frame, bleed, background, options, skew };
  const debug = { skew, border, bleed };
  let first = readScenes(env, out.leaves, out.links, labels, out, debug);
  // Where lettering can be (letteringRegions), in the page's own frame: the reader has the text recognizer read only these.
  const lettering = letteringRegions(enclosures, first.text.map(item => item.box), w, h).map(region => ({ ...rotateBoxBack(region, w, h, skew), kind: region.kind }));
  // The correction pass: a scene lying across a border line that cuts the whole page is read again.
  if (!first.early && !options.noResplit) {
    const big = first.scenes.filter(scene => scene.w * scene.h >= w * h * o.resplitMinArea), tiers = big.length ? pageTiers({ mask, dark: lineDark(), w, page }, frame, o) : [];
    if (big.some(scene => tiers.some(tier => acrossTier(scene, tier)))) {
      const again = readAgain(env, lineDark(), enclosures, options);
      // (the second reading is taken only when it tiles the page: one scene over most of the page is a picture it has not parted, and scenes that cross one another are the sign of a page it misread too)
      debug.correction = { tiers: tiers.length, again: again.reading.early || again.verdict.reason || (again.debug.largest >= o.fullPageFraction ? 'full-page' : tangledShare(again.reading.scenes, w * h) > o.resplitMaxTangle ? 'tangled' : null) };
      if (!debug.correction.again) {
        // (and then only as a whole: the scenes of the first reading it takes the place of must be held by it, and it must still be a reading that passes the sanity checks)
        const fixed = resplitScenes(env, first, again, tiers, debug), reason = fixed && judgeReading(env, fixed, {}).reason;
        debug.correction.fixed = !!fixed && !reason;
        if (fixed && !reason) first = fixed;
      }
    }
  }
  const verdict = judgeReading(env, first, debug);
  // (debugAlt: the second reading is kept in the debug output, for looking at it.)
  if (options.debugAlt) {
    debug.alt = readAgain(env, lineDark(), enclosures, options);
  }
  if (verdict.reason) return { ...whole, background, debug, lettering, reason: verdict.reason };
  return { panels: verdict.panels, confident: true, background, panelCount: first.panels.length, lettering, debug };
}

// A second reading of the page for the correction pass: the page cut again without regard to which pieces of ink touch, at the long straight border lines and the clean gutters, and read into scenes the way the first reading is.
function readAgain(env, dark, enclosures, options) {
  const { o, w, page, mask, frame } = env;
  const cut = { leaves: [], links: [], trace: options.trace ? [] : null };
  splitRegion({ mask, dark, w, page }, { x: frame.x, y: frame.y, w: frame.w, h: frame.h }, true, 0, cut, o);
  // One label for all ink: a leaf's own ink is whatever ink lies inside its box.
  const labels = new Int32Array(mask.length);
  for (let p = 0; p < mask.length; p++) if (mask[p]) labels[p] = 1;
  for (const leaf of cut.leaves) leaf.label = 1;
  const debug = {}, out = { leaves: cut.leaves, links: cut.links, trace: options.trace ? [] : null };
  const reading = readScenes({ ...env, parted: cut.parted }, cut.leaves, cut.links, labels, out, debug);
  const verdict = judgeReading(env, reading, debug);
  return { debug, verdict, reading, cut, trace: out.trace };
}

export const _internals = { thinStrokes, dropNestedScenes, facingEdgesStraight, estimateBackground, buildMask, contentFrame, darkMask, bleedSides, framed, estimateSkew, cleanLinesAt, rotateMask, rotateBoxBack, fillEnclosedPaper, letteringRegions, components, findGutters };
