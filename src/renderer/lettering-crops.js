// Where to have the text recognizer read a comic page (1.8.81). The panel detector reports where lettering can be — the pockets of paper closed in
// by ink (balloons, caption boxes) and the loose pieces of ink that are no panel (a caption with no box, words on the paper between panels), as
// boxes of the image it analysed. The recognizer used to read the whole page, drawn about 2400 pixels wide, and spent most of its time on the art,
// which gave it nothing; now it reads crops of the page around those boxes, each grown a little (the words at a balloon's edge, which the recognizer
// wants a margin around), crops that overlap made one. A page with no such boxes, or so many of them (or so large) that the crops would come to
// much of the page, is read whole, as before.

export const CROP_OPTIONS = {
  enclosurePad: 0.06,   // a pocket of paper is grown by this share of its larger side on every side (the outline around it, and a little paper beyond)...
  enclosureMin: 6,      // ...and at least this many pixels of the analysed image
  loosePad: 0.35,       // loose words are grown by this share of their larger side on every side (the balloon around them, when there is one)...
  looseMin: 10,         // ...at least this many pixels of the analysed image...
  looseMax: 40,         // ...and at most this many (a big loose piece is not lettering, whatever else it is)
  minSide: 32,          // a crop is at least this many pixels of the page each way (the recognizer wants an image, not a sliver)
  maxCrops: 40,         // more crops than this, or...
  maxCover: 0.5,        // ...crops covering more than this share of the page: the page is read whole
};

const clampBox = (box, w, h) => { const x = Math.max(0, Math.floor(box.x)), y = Math.max(0, Math.floor(box.y)); return { x, y, w: Math.min(w, Math.ceil(box.x + box.w)) - x, h: Math.min(h, Math.ceil(box.y + box.h)) - y }; };
const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const union = (a, b) => { const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }; };

// The crops to read, in the page's pixels: `lettering` as the detector reports it (boxes of an image `analysisWidth` wide, each with its `kind`),
// for a page `pageWidth` x `pageHeight`. Null when the whole page is to be read.
export function letteringCrops(lettering, analysisWidth, pageWidth, pageHeight, options = {}) {
  const o = { ...CROP_OPTIONS, ...options };
  if (!Array.isArray(lettering) || !lettering.length || !(analysisWidth > 0) || !(pageWidth > 0) || !(pageHeight > 0)) return null;
  const k = pageWidth / analysisWidth;
  let crops = [];
  for (const region of lettering) {
    if (!region || !(region.w > 0) || !(region.h > 0)) continue;
    const pad = region.kind === 'loose' ? Math.min(o.looseMax, Math.max(o.looseMin, Math.max(region.w, region.h) * o.loosePad)) : Math.max(o.enclosureMin, Math.max(region.w, region.h) * o.enclosurePad);
    let x = (region.x - pad) * k, y = (region.y - pad) * k, w = (region.w + 2 * pad) * k, h = (region.h + 2 * pad) * k;
    if (w < o.minSide) { x -= (o.minSide - w) / 2; w = o.minSide; } if (h < o.minSide) { y -= (o.minSide - h) / 2; h = o.minSide; }
    if (x + w > pageWidth) x = pageWidth - w; if (y + h > pageHeight) y = pageHeight - h; if (x < 0) x = 0; if (y < 0) y = 0;   // (moved inside the page, rather than cut, when it can be)
    const crop = clampBox({ x, y, w, h }, pageWidth, pageHeight);
    if (crop.w > 0 && crop.h > 0) crops.push(crop);
  }
  // Crops that overlap are one crop (a balloon's words and the pocket they stand in, two balloons side by side), until none do.
  for (let joined = true; joined;) {
    joined = false;
    for (let i = 0; i < crops.length; i++) for (let j = i + 1; j < crops.length;) {
      if (!overlaps(crops[i], crops[j])) { j++; continue; }
      crops[i] = union(crops[i], crops[j]); crops.splice(j, 1); joined = true;
    }
  }
  if (!crops.length) return null;
  const cover = crops.reduce((sum, crop) => sum + crop.w * crop.h, 0) / (pageWidth * pageHeight);
  if (crops.length > o.maxCrops || cover > o.maxCover) return null;
  return crops.sort((a, b) => a.y - b.y || a.x - b.x);
}
