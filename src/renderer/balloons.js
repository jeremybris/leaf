// The lettering in the speech balloons and caption boxes of a comic page. The voice reader reads only that (not
// sound effects, signs or lettering drawn on the art, and not what the text recognizer makes of the art itself),
// and so does the search in a comic.
//
// The text recognizer, run over a panel in its sparse mode, reports lines of words with its confidence in each.
// Lettering in a balloon is dark marks on white (or on the pale tint of a caption box), so a line of it stands on
// pale ground and is surrounded by pale ground; the recognizer reads it with confidence; and its letters are of
// much the same height as the page's other lettering. A line "read" off the art fails one of these: it stands on
// colour or shading, the recognizer is unsure of it, or it is a single tall mark. The lines that pass are grouped
// into balloons (lines one below the other, overlapping sideways) and put in reading order.

export const DEFAULT_LETTERING_OPTIONS = {
  lightLum: 172,        // a pixel at least this bright is pale ground (white paper, the tint of a caption box)...
  maxSaturation: 0.45,  // ...when it is not a strong colour (a yellow face is bright too)
  darkLum: 115,         // a pixel at most this dark is ink (lettering, outlines)
  minConfidence: 58,    // the recognizer's confidence in a line's words, on average, at least
  minLetters: 2,        // a line has at least this many letters...
  minLetterShare: 0.4,  // ...which are at least this share of its characters (not "2%" or "V4")
  ring: 0.5,            // the line's box is grown by this share of its height on every side to look at its surroundings...
  minPale: 0.72,        // ...where at least this share of what is not ink is pale ground
  minInner: 0.2,        // at least this share of the line's own box is pale ground (dark marks on white)
  maxHeightRatio: 2.2,  // a line more than this many times as tall as the page's typical line is not lettering (a sound effect read as letters)...
  minLines: 4,          // ...a test made only once the page has this many lines to tell the typical height from
  joinGap: 2,           // lines of one balloon stand one below the other within this many line heights (a line the recognizer missed leaves a gap of one)...
  joinOverlap: 0.25,    // ...and overlap sideways by at least this share of the narrower line
};

const lum = (data, p) => (data[p * 4] * 299 + data[p * 4 + 1] * 587 + data[p * 4 + 2] * 114) / 1000;
const LETTER = /\p{L}/gu;

// The lines of lettering among `lines` (as recognizeCanvas returns them: words with their confidence and boxes in
// the canvas's pixels), judged against `data`, the RGBA of that canvas (`w` x `h`). Returns the lines kept, each
// {text, box, confidence, pale, inner}; with `options.debug`, the rejected lines are on `.rejected` with the reason.
export function letteringLines(lines, data, w, h, options = {}) {
  const o = { ...DEFAULT_LETTERING_OPTIONS, ...options }, kept = [], rejected = options.debug ? [] : null;
  const reject = (line, why, extra) => { if (rejected) rejected.push({ text: lineText(line), box: line.box, why, ...extra }); };
  for (const line of lines || []) {
    const words = (line.words || []).filter(word => String(word.text || '').trim()), text = words.map(word => String(word.text).trim()).join(' '), box = line.box || line.bbox;
    if (!words.length || !box) continue;
    const letters = (text.match(LETTER) || []).length, characters = text.replace(/\s+/g, '').length;
    if (letters < o.minLetters || letters < characters * o.minLetterShare) { reject(line, 'letters', { letters }); continue; }
    const confidence = words.reduce((sum, word) => sum + (Number(word.confidence) || 0), 0) / words.length;
    if (confidence < o.minConfidence) { reject(line, 'confidence', { confidence: Math.round(confidence) }); continue; }
    const height = Math.max(1, box.y1 - box.y0), grow = Math.round(height * o.ring);
    const inner = ground(data, w, h, box.x0, box.y0, box.x1, box.y1, o).paleShare;
    if (inner < o.minInner) { reject(line, 'inner', { inner: +inner.toFixed(2) }); continue; }
    const around = ground(data, w, h, box.x0 - grow, box.y0 - grow, box.x1 + grow, box.y1 + grow, o).paleOfGround;
    if (around < o.minPale) { reject(line, 'pale', { pale: +around.toFixed(2) }); continue; }
    kept.push({ text, box: { x0: box.x0, y0: box.y0, x1: box.x1, y1: box.y1 }, confidence: Math.round(confidence), pale: +around.toFixed(2), inner: +inner.toFixed(2) });
  }
  // A line far taller than the rest is not lettering: a sound effect, or a stroke of the art, that the recognizer read as letters.
  let out = kept;
  if (kept.length >= o.minLines) {
    const heights = kept.map(line => line.box.y1 - line.box.y0).sort((a, b) => a - b), typical = heights[Math.floor(heights.length / 2)];
    out = kept.filter(line => { const tall = line.box.y1 - line.box.y0 > typical * o.maxHeightRatio; if (tall && rejected) rejected.push({ text: line.text, box: line.box, why: 'height', height: line.box.y1 - line.box.y0, typical }); return !tall; });
  }
  if (rejected) out.rejected = rejected;
  return out;
}
function lineText(line) { return (line.words || []).map(word => String(word.text || '').trim()).filter(Boolean).join(' '); }

// The ground in a box of the image: the share of its pixels that are pale, and the share of its pixels that are not
// ink which are pale (what the lettering stands on, without the lettering).
function ground(data, w, h, x0, y0, x1, y1, o) {
  let pale = 0, notInk = 0, total = 0;
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(h, Math.ceil(y1)); y++) for (let x = Math.max(0, Math.floor(x0)); x < Math.min(w, Math.ceil(x1)); x++) {
    const p = y * w + x, value = lum(data, p);
    total++;
    if (value <= o.darkLum) continue;
    notInk++;
    if (value < o.lightLum) continue;
    const r = data[p * 4], g = data[p * 4 + 1], b = data[p * 4 + 2], top = Math.max(r, g, b);
    if ((top - Math.min(r, g, b)) / Math.max(1, top) <= o.maxSaturation) pale++;
  }
  return { paleShare: total ? pale / total : 0, paleOfGround: notInk ? pale / notInk : 0 };
}

// The lines grouped into balloons: a line joins the balloon whose last line it stands under, close below it and
// overlapping it sideways. Returns the balloons, each {x, y, w, h, lines, text} with its lines top to bottom.
export function groupLettering(lines, options = {}) {
  const o = { ...DEFAULT_LETTERING_OPTIONS, ...options }, sorted = [...lines].sort((a, b) => a.box.y0 - b.box.y0 || a.box.x0 - b.box.x0), balloons = [];
  for (const line of sorted) {
    const height = Math.max(1, line.box.y1 - line.box.y0);
    const home = balloons.find(balloon => {
      const last = balloon.lines[balloon.lines.length - 1], lastHeight = Math.max(1, last.box.y1 - last.box.y0);
      const gap = line.box.y0 - last.box.y1, overlap = Math.min(line.box.x1, last.box.x1) - Math.max(line.box.x0, last.box.x0);
      return gap <= Math.min(height, lastHeight) * o.joinGap && gap > -Math.min(height, lastHeight) * 0.6 && overlap >= Math.min(line.box.x1 - line.box.x0, last.box.x1 - last.box.x0) * o.joinOverlap;
    });
    if (home) { home.lines.push(line); home.x0 = Math.min(home.x0, line.box.x0); home.y0 = Math.min(home.y0, line.box.y0); home.x1 = Math.max(home.x1, line.box.x1); home.y1 = Math.max(home.y1, line.box.y1); }
    else balloons.push({ x0: line.box.x0, y0: line.box.y0, x1: line.box.x1, y1: line.box.y1, lines: [line] });
  }
  return balloons.map(balloon => ({ x: balloon.x0, y: balloon.y0, w: balloon.x1 - balloon.x0, h: balloon.y1 - balloon.y0, lines: balloon.lines, text: balloon.lines.map(line => line.text).join('\n'), confidence: Math.round(balloon.lines.reduce((sum, line) => sum + (Number(line.confidence) || 0), 0) / balloon.lines.length) }));
}

// The balloons of a page: the groups of lettering (groupLettering) each with the shape around it, groups that share one
// shape (the lobes of a joined balloon) made one balloon. Each is {box, shape, parts}: `box` the lettering's box, `shape`
// the balloon's (null when none was found), `parts` the groups [{text, box}] it is made of. `data` is the RGBA of the
// image the groups' boxes are in.
export function pageBalloons(groups, data, w, h, options = {}) {
  const found = (groups || []).map(group => ({ box: { x: group.x, y: group.y, w: group.w, h: group.h }, shape: balloonShape(data, w, h, group, options.shape), parts: [{ text: group.text, confidence: group.confidence, box: { x: group.x, y: group.y, w: group.w, h: group.h } }] }));
  const balloons = [];
  for (const balloon of found) {
    const same = balloons.find(other => other.shape && (balloon.shape ? overlapShare(other.shape, balloon.shape) >= 0.6 : overlapShare(other.shape, balloon.box) >= 0.8));   // (one shape, or words lying in another's shape: one balloon)
    if (same) { same.parts.push(...balloon.parts); same.box = union(same.box, balloon.box); if (balloon.shape) same.shape = union(same.shape, balloon.shape); }
    else balloons.push(balloon);   // (a group with no shape, lying in no other's, stays a balloon of its own: its words' box)
  }
  return balloons;
}
const union = (a, b) => { const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y); return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y }; };
const overlapArea = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const overlapShare = (a, b) => overlapArea(a, b) / Math.max(1, Math.min(a.w * a.h, b.w * b.h));
// A balloon's words in reading order: the words the recognizer read in the balloon's own crop when it did better
// (`refined`), else its parts — the lobes of a joined balloon, side by side, as columns left to right (right to left
// when `rightToLeft`), each column top to bottom — tidied.
export function balloonText(balloon, rightToLeft = false) {
  if (typeof balloon.refined === 'string' && balloon.refined) return tidyLettering(balloon.refined);
  const parts = (balloon.parts || []).map(part => ({ ...part.box, text: part.text })), columns = [];
  for (const part of parts.slice().sort((a, b) => a.x - b.x)) {
    const column = columns.find(candidate => Math.min(candidate.x1, part.x + part.w) - Math.max(candidate.x0, part.x) >= Math.min(part.w, candidate.x1 - candidate.x0) * 0.3);
    if (column) { column.parts.push(part); column.x0 = Math.min(column.x0, part.x); column.x1 = Math.max(column.x1, part.x + part.w); }
    else columns.push({ x0: part.x, x1: part.x + part.w, parts: [part] });
  }
  columns.sort((a, b) => rightToLeft ? b.x1 - a.x1 : a.x0 - b.x0);
  return tidyLettering(columns.flatMap(column => column.parts.sort((a, b) => a.y - b.y).map(part => String(part.text || '').trim())).filter(Boolean).join('\n'));   // (tidied as one: a sentence may run from one lobe into the next)
}
// The box a balloon takes on the page: its shape when one was found, else its lettering's box grown by a line's height (the outline is close around the words).
export function balloonExtent(balloon) {
  if (balloon.shape) return balloon.shape;
  const lines = Math.max(1, (balloon.parts || []).reduce((sum, part) => sum + String(part.text || '').split('\n').length, 0)), line = balloon.box.h / lines;
  return { x: balloon.box.x - line, y: balloon.box.y - line, w: balloon.box.w + 2 * line, h: balloon.box.h + 2 * line };
}
// A panel grown for a balloon does not take over the better part of another panel (1.9.32): where the grown box would cover more than `share` of a neighbour (as it was found), the growth is cut back at the
// neighbour's edge, on the side where the panel lies. A balloon whose shape reaches that far is two balloons joined through the white of a gutter (page 21 of Shomin Sample Volume 02: the balloon of the small panel above
// and that of the wide panel below were one shape, and the panel above grew over half the panel below, which then came after it in the reading order). A balloon that overlaps a neighbour only a little still grows its panel.
function keepOffNeighbours(home, grown, panels, index, tolerance, share) {
  let box = grown;
  panels.forEach((other, at) => {
    if (at === index || !(overlapArea(box, other) - overlapArea(home, other) > other.w * other.h * share)) return;
    const cuts = [];
    if (home.y + home.h <= other.y + tolerance) cuts.push({ ...box, h: Math.max(home.y + home.h, other.y) - box.y });
    if (home.y >= other.y + other.h - tolerance) { const top = Math.min(home.y, other.y + other.h); cuts.push({ ...box, y: top, h: box.y + box.h - top }); }
    if (home.x + home.w <= other.x + tolerance) cuts.push({ ...box, w: Math.max(home.x + home.w, other.x) - box.x });
    if (home.x >= other.x + other.w - tolerance) { const left = Math.min(home.x, other.x + other.w); cuts.push({ ...box, x: left, w: box.x + box.w - left }); }
    if (cuts.length) box = cuts.reduce((best, cut) => (cut.w * cut.h > best.w * best.h ? cut : best));
  });
  return box;
}
// The panels of a page grown to hold their balloons whole: a balloon belongs to the panel its words lie in (or mostly
// in; a balloon in no panel goes to the nearest one, when that is near), and the panel's box is grown to take in the
// whole of the balloon's shape, so that the panel on screen in an Animation Mode never cuts a balloon off. Returns new
// panel boxes, in the panels' order; `w` and `h` are the page's size, which the boxes stay within.
export function extendPanelsWithBalloons(panels, balloons, w, h, options = {}) {
  const out = panels.map(panel => ({ ...panel }));
  if (!out.length) return out;
  for (const balloon of balloons || []) {
    const index = balloonPanelIndex(balloon, panels, w, h, options);
    if (index < 0) continue;
    const extent = balloonExtent(balloon), grown = keepOffNeighbours(out[index], union(out[index], extent), panels, index, Math.max(2, 0.01 * Math.min(w, h)), options.swallow ?? 0.25), x = Math.max(0, grown.x), y = Math.max(0, grown.y);
    out[index] = { ...out[index], x, y, w: Math.min(w, grown.x + grown.w) - x, h: Math.min(h, grown.y + grown.h) - y };
  }
  return out;
}
// Which of `panels` (as found, before they were grown) a balloon belongs to: the one its words' centre lies in, else the one its words overlap most, else
// the nearest when that is within a tenth of the page; -1 for none.
export function balloonPanelIndex(balloon, panels, w, h, options = {}) {
  const near = (options.near ?? 0.1) * Math.min(w, h), words = balloon.box, cx = words.x + words.w / 2, cy = words.y + words.h / 2;
  let index = panels.findIndex(panel => cx >= panel.x && cx <= panel.x + panel.w && cy >= panel.y && cy <= panel.y + panel.h);
  if (index < 0) { let best = -1, bestArea = 0; panels.forEach((panel, at) => { const area = overlapArea(panel, words); if (area > bestArea) { bestArea = area; best = at; } }); index = best; }
  if (index < 0) { let best = -1, bestGap = Infinity; panels.forEach((panel, at) => { const gap = Math.max(0, panel.x - (words.x + words.w), words.x - (panel.x + panel.w)) + Math.max(0, panel.y - (words.y + words.h), words.y - (panel.y + panel.h)); if (gap < bestGap) { bestGap = gap; best = at; } }); if (bestGap <= near) index = best; }
  return index;
}
// Whether a balloon's words are worth saying: not one marked junk; a balloon of three letters or fewer (an "IN" read off a sign, an "AD" off a sound effect) only
// when it is made of words (SHORT_WORDS) and the recognizer was quite sure of it; longer lettering always.
export function balloonSure(balloon, minShortConfidence = 85) {
  if (balloon.junk) return false;   // (read again on its own, it was something else: a mark on the art)
  const parts = balloon.parts || [], text = parts.map(part => String(part.text || '')).join('\n'), letters = (text.match(/\p{L}/gu) || []).length;
  if (letters >= 4) return true;
  const confidence = parts.length ? parts.reduce((sum, part) => sum + (Number(part.confidence) || 0), 0) / parts.length : 0;
  const words = text.toLowerCase().match(/\p{L}+/gu) || [];
  return letters > 0 && confidence >= minShortConfidence && words.every(word => SHORT_WORDS.has(word));   // (an "SN" or an "AD" is no balloon, however sure the recognizer)
}

// Balloons in reading order within a panel: rows from the top down (a balloon joins a row it overlaps by half its
// height), left to right in a row — right to left when `rightToLeft`.
export function orderBalloons(balloons, rightToLeft = false) {
  const items = [...balloons].sort((a, b) => a.y - b.y || a.x - b.x), rows = [];
  for (const item of items) {
    const row = rows.find(candidate => Math.min(candidate.bottom, item.y + item.h) - Math.max(candidate.top, item.y) >= Math.min(item.h, candidate.bottom - candidate.top) * 0.5);
    if (row) { row.items.push(item); row.top = Math.min(row.top, item.y); row.bottom = Math.max(row.bottom, item.y + item.h); }
    else rows.push({ top: item.y, bottom: item.y + item.h, items: [item] });
  }
  rows.sort((a, b) => a.top - b.top);
  return rows.flatMap(row => row.items.sort((a, b) => rightToLeft ? (b.x + b.w) - (a.x + a.w) : a.x - b.x));
}

// Lettering as the recognizer reads it from a balloon, tidied for comics: a lone lowercase l among capitals is an I,
// a zero in a word an O, a pipe an I; the hyphen that breaks a word over a line is mended; and lettering set
// all in capitals is put in sentence case, so a voice says the words rather than spelling them.
export function tidyLettering(text) {
  let out = String(text || '').replace(/\r\n?/g, '\n');
  const letters = out.replace(/[^A-Za-z]/g, ''), upper = letters.replace(/[^A-Z]/g, '').length, capitals = letters.length >= 4 && upper >= letters.length * 0.7;
  if (capitals) {
    out = out.replace(/(?<=[A-Z]|^|\s)l(?=[A-Z]|\s|$|['’.,!?])/g, 'I').replace(/\|/g, 'I').replace(/(?<=^|\s)1(?=\s|['’])/g, 'I');
    // Digits inside a word of capitals are letters misread (1S, S0, T00) — unless the word is the kind that has digits (B52, 3D, 1ST).
    out = out.replace(/[A-Z0-9]*[A-Z][A-Z0-9]*/g, word => /^[A-Z]+$|[2-46-9]|^\d+(?:ST|ND|RD|TH|D|AM|PM)$/.test(word) ? word : word.replace(/0/g, 'O').replace(/1/g, 'I').replace(/5/g, 'S'));
  }
  out = out.replace(/(?<=^|\s)[|l](?=\s|$|['’.,!?])/g, 'I');   // (a pipe or a lone l standing as a word is an I, in any lettering)
  out = out.replace(/(\w)-\n\s*(\w)/g, '$1$2').replace(/[ \t]*\n[ \t]*/g, ' ').replace(/\s+/g, ' ').trim();
  // A contraction that lost its apostrophe gets it back; a mark standing alone (the ? on the last line of a balloon) joins the word before it; a scrap of no letters at
  // all, or of one or two letters that are no word at the start or the end (the recognizer's reading of a tail or an edge of the art in the crop), goes.
  out = out.replace(/(?<![\p{L}'’])(\p{L}+)(?![\p{L}'’])/gu, word => { const fixed = CONTRACTIONS[word.toLowerCase()]; return fixed ? (word[0] === word[0].toUpperCase() ? fixed[0].toUpperCase() + fixed.slice(1) : fixed) : word; });
  const words = out.replace(/\s+([?!.,;:…]+)(?=\s|$)/g, '$1').split(' ').filter(Boolean), scrap = word => /^\p{L}{1,2}$/u.test(word) && !SHORT_WORDS.has(word.toLowerCase());
  out = words.filter((word, at) => /[\p{L}\p{N}]/u.test(word) && !(scrap(word) && (at === 0 || at === words.length - 1))).join(' ');   // (a bare scrap at either end: the edge of the crop; one with a mark, or in the middle, is kept — a name, a plan B)
  return capitals ? sentenceCase(out) : out;
}
// The words of one to three letters that a balloon may hold on its own ("No.", "Hm?", "Oh!"), and that a scrap of one or two letters in a balloon may be.
export const SHORT_WORDS = new Set(('a i o ah am an as at aw ay be by do eh er ew go ha he hi hm ho if in is it me mm my no of oh oi ok on or ow so to uh um up us we ye yo ya ma pa mr ms dr tv ' +
  'aah ack ahh and any are ask bad bah bet big bit boo boy but bye can cry cut dad did die duh eek eww far few for gah get god got gun had has hat hee heh her hey hid him his hit hmm hot how huh ' +
  'ill its jet kid law lay let lie lot low mad man may men mom nah new nor not now off old one ooh ouch our out own pay put ran red run sad saw say see set she shh sir sit six son sun ten the tie too ' +
  'top try two ugh urk use was way wee wet wha who why wow yay yep yes yet you yup').split(/\s+/));
const CONTRACTIONS = { youd: "you'd", youre: "you're", youll: "you'll", youve: "you've", theyd: "they'd", theyre: "they're", theyll: "they'll", theyve: "they've", weve: "we've", dont: "don't", didnt: "didn't", doesnt: "doesn't", isnt: "isn't", wasnt: "wasn't", arent: "aren't", werent: "weren't", hasnt: "hasn't", havent: "haven't", hadnt: "hadn't", wouldnt: "wouldn't", couldnt: "couldn't", shouldnt: "shouldn't", wont: "won't", cant: "can't", im: "I'm", ive: "I've", whats: "what's", thats: "that's", theres: "there's", heres: "here's", wheres: "where's", hes: "he's", shes: "she's", whos: "who's" };
function sentenceCase(text) {
  const lower = text.replace(/(?<![0-9A-Za-z])[A-Z][A-Z'’]*(?![0-9A-Za-z])/g, word => word.toLowerCase());   // (a word with a digit in it, B52 or 3D, is left as it is)
  return lower.replace(/(^|[.!?…]["”’')\]]*\s+)(\p{Ll})/gu, (match, before, letter) => before + letter.toUpperCase()).replace(/(^|[^\p{L}])i(?=['’]|$|[^\p{L}])/gu, '$1I');
}

// The shape of a balloon around its lettering: the pale patch the text stands in, closed in by the balloon's outline.
// It is found by flooding outward from the text through pale pixels, within a window a few times the size of the
// text. The ink is thickened a little first (a closing), so that a hairline gap in the outline does not let the flood
// out; but a balloon's tail is often left open at its tip, and the flood runs out through it onto the white of the
// page. So the flood is then opened: thinned by `cut` pixels, which severs it at any passage narrower than twice
// that (the mouth of a tail, a gap in the outline) — the piece that lies around the text is the balloon's body —
// and thickened back by as much, within the flood. Returns the body's box in the image's pixels, with the outline's
// own thickness added around it, or null when no closed shape was found (the text stands on an open white
// background, or in a box drawn with no outline): the caller then keeps the text's own box.
export const DEFAULT_SHAPE_OPTIONS = { darkLum: 115, closeGap: 2, reaches: [1.5, 3.5], maxWindow: 0.6, cuts: [0.004, 0.007, 0.011, 0.016], minCut: 3, halfFrom: 250000 };
// (reaches: the window around the text, as multiples of the text's size, tried in turn — a balloon much bigger than its words, a lobe of a joined one, needs the
// wider window; maxWindow caps the window at this share of the page. cuts: as shares of the image's width, tried in turn: a wider cut severs a wider tail, at the cost
// of a tighter balloon's margin. halfFrom: a window of more pixels than this is worked at half size, see shapeWithin.)
export function balloonShape(data, w, h, textBox, options = {}) {
  const o = { ...DEFAULT_SHAPE_OPTIONS, ...options };
  let partial = null;
  for (const reach of o.reaches) {
    const found = shapeWithin(data, w, h, textBox, reach, o);
    if (found.shape && !found.outside) return found.shape;
    if (found.shape) partial = found.shape;   // (a body that comes up to the window's edge: the balloon may go on beyond it — a wider window is tried, and this kept in case none can be)
    if (!found.outside) return null;          // (the text stands in nothing closed; a wider window would not change that)
    if (found.capped) break;
  }
  return partial;
}
function shapeWithin(data, w, h, textBox, reach, o) {
  const tx0 = Math.max(0, Math.floor(textBox.x)), ty0 = Math.max(0, Math.floor(textBox.y)), tx1 = Math.min(w, Math.ceil(textBox.x + textBox.w)), ty1 = Math.min(h, Math.ceil(textBox.y + textBox.h));
  if (tx1 <= tx0 || ty1 <= ty0) return { shape: null, outside: false };
  const cap = Math.round(Math.min(w, h) * o.maxWindow), grow = Math.min(cap, Math.round(Math.max(tx1 - tx0, ty1 - ty0) * reach)), capped = grow >= cap;
  const x0 = Math.max(0, tx0 - grow), y0 = Math.max(0, ty0 - grow), x1 = Math.min(w, tx1 + grow), y1 = Math.min(h, ty1 + grow), ww = x1 - x0, wh = y1 - y0;
  // A big window is worked at half size (1.8.81): every cell of the small window is dark when any of the page's pixels in it is, so no wall is lost, and
  // the gaps, cuts and margins below are halved with it. The shape comes back in the page's pixels, a pixel or two wider at most, and the work is a
  // quarter — the shape search was the cost of a page's balloons (a page's windows run to millions of pixels each).
  const f = ww * wh > o.halfFrom ? 2 : 1, dw = Math.ceil(ww / f), dh = Math.ceil(wh / f), n = dw * dh, scaled = v => Math.max(1, Math.round(v / f));
  const closeGap = scaled(o.closeGap);
  // The ink within the window, thickened and thinned again (a closing): gaps narrower than twice closeGap are sealed.
  let walls = new Uint8Array(n);
  for (let y = 0; y < wh; y++) for (let x = 0; x < ww; x++) { const p = ((y + y0) * w + (x + x0)) * 4; if ((data[p] * 299 + data[p + 1] * 587 + data[p + 2] * 114) / 1000 <= o.darkLum) walls[Math.floor(y / f) * dw + Math.floor(x / f)] = 1; }
  walls = boxDilate(walls, dw, dh, closeGap); walls = boxErode(walls, dw, dh, closeGap);
  // The text's box in the (small) window's cells.
  const bx0 = Math.floor((tx0 - x0) / f), by0 = Math.floor((ty0 - y0) / f), bx1 = Math.ceil((tx1 - x0) / f), by1 = Math.ceil((ty1 - y0) / f);
  // The flood: from every open pixel of the text's box (grown by a couple of pixels), outward through open pixels.
  const flood = new Uint8Array(n), stack = new Int32Array(n);
  let top = 0;
  for (let y = Math.max(0, by0 - scaled(2)); y < Math.min(dh, by1 + scaled(2)); y++) for (let x = Math.max(0, bx0 - scaled(2)); x < Math.min(dw, bx1 + scaled(2)); x++) { const p = y * dw + x; if (!walls[p] && !flood[p]) { flood[p] = 1; stack[top++] = p; } }
  while (top) {
    const p = stack[--top], x = p % dw;
    if (x > 0 && !walls[p - 1] && !flood[p - 1]) { flood[p - 1] = 1; stack[top++] = p - 1; }
    if (x < dw - 1 && !walls[p + 1] && !flood[p + 1]) { flood[p + 1] = 1; stack[top++] = p + 1; }
    if (p >= dw && !walls[p - dw] && !flood[p - dw]) { flood[p - dw] = 1; stack[top++] = p - dw; }
    if (p < n - dw && !walls[p + dw] && !flood[p + dw]) { flood[p + dw] = 1; stack[top++] = p + dw; }
  }
  // The opening: the flood thinned, cut into pieces at its narrow passages. The balloon's body is the piece that
  // surrounds the text (its box holds the text's, give or take the cut: the margin around the words, when it is wide
  // all round) and does not reach the window's edge; failing that, the pieces beside the text (within a cut or two of
  // its box: the margin in fragments, where the outline hugs the words), as long as none of them reaches the window's
  // edge. The page's own edge does not count: beyond it is nothing. A piece that reaches the window's edge is the
  // outside, flooded through a passage wider than the cut, taking the body with it: the next, wider cut is tried.
  let body = null, labels = null, cut = 0, sawOutside = false;
  for (const share of o.cuts) {
    cut = scaled(Math.max(o.minCut, Math.round(w * share)));
    const thinned = boxErode(flood, dw, dh, cut), found = components(thinned, dw, dh, 1);
    const near = { x0: bx0 - 2 * cut - scaled(4), y0: by0 - 2 * cut - scaled(4), x1: bx1 + 2 * cut + scaled(4), y1: by1 + 2 * cut + scaled(4) }, beside = [];
    let around = null, leaked = false;
    for (const box of found.boxes) {
      if (box.x >= near.x1 || box.x + box.w <= near.x0 || box.y >= near.y1 || box.y + box.h <= near.y0) continue;
      const outside = (box.x <= cut && x0 > 0) || (box.y <= cut && y0 > 0) || (box.x + box.w >= dw - cut && x1 < w) || (box.y + box.h >= dh - cut && y1 < h);
      const surrounds = box.x <= bx0 + cut && box.y <= by0 + cut && box.x + box.w >= bx1 - cut && box.y + box.h >= by1 - cut;
      if (outside) leaked = true;
      else if (surrounds && (!around || box.area > around.area)) around = box;
      else beside.push(box);
    }
    if (around) { body = [around]; labels = found.labels; break; }
    if (leaked) { sawOutside = true; continue; }
    if (beside.length) { body = beside; labels = found.labels; break; }
  }
  if (!body) return { shape: null, outside: sawOutside, capped };
  const wanted = new Set(body.map(box => box.label)), piece = new Uint8Array(n); for (let p = 0; p < n; p++) if (wanted.has(labels[p])) piece[p] = 1;
  const shape = boxDilate(piece, dw, dh, cut);
  let minX = dw, maxX = -1, minY = dh, maxY = -1, area = 0;
  for (let p = 0; p < n; p++) { if (!shape[p] || !flood[p]) continue; const x = p % dw, y = (p - x) / dw; area++; if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  if (maxX < 0) return { shape: null, outside: sawOutside, capped };
  const pad = o.closeGap + 2, sx = Math.max(0, x0 + minX * f - pad), sy = Math.max(0, y0 + minY * f - pad);
  const shapeBox = { x: sx, y: sy, w: Math.min(w, x0 + Math.min(ww, (maxX + 1) * f) + pad) - sx, h: Math.min(h, y0 + Math.min(wh, (maxY + 1) * f) + pad) - sy, area: area * f * f };
  if (shapeBox.w >= cap && shapeBox.h >= cap) return { shape: null, outside: true, capped };   // (as big as the window may get, both ways: the page's white, not a balloon)
  // A body that comes within a cut of the window's edge (not the page's) may be the part of a bigger balloon the window holds, its thin end beyond the edge thinned away with the cut.
  const atEdge = (minX <= cut && x0 > 0) || (minY <= cut && y0 > 0) || (maxX >= dw - 1 - cut && x1 < w) || (maxY >= dh - 1 - cut && y1 < h);
  return { shape: shapeBox, outside: atEdge, capped };
}
// Dilation and erosion of a mask by a square of half-width r, by running sums along the rows and then the columns (the cost does not grow with r).
function boxSums(mask, w, h, r) {
  const rows = new Int32Array(w * h), out = new Int32Array(w * h);
  for (let y = 0; y < h; y++) { let sum = 0; const row = y * w; for (let x = 0; x < Math.min(w, r); x++) sum += mask[row + x]; for (let x = 0; x < w; x++) { if (x + r < w) sum += mask[row + x + r]; if (x - r - 1 >= 0) sum -= mask[row + x - r - 1]; rows[row + x] = sum; } }
  for (let x = 0; x < w; x++) { let sum = 0; for (let y = 0; y < Math.min(h, r); y++) sum += rows[y * w + x]; for (let y = 0; y < h; y++) { if (y + r < h) sum += rows[(y + r) * w + x]; if (y - r - 1 >= 0) sum -= rows[(y - r - 1) * w + x]; out[y * w + x] = sum; } }
  return out;
}
function boxDilate(mask, w, h, r) { if (r <= 0) return mask; const sums = boxSums(mask, w, h, r), out = new Uint8Array(w * h); for (let p = 0; p < w * h; p++) out[p] = sums[p] > 0 ? 1 : 0; return out; }
function boxErode(mask, w, h, r) {   // (beyond the window counts as empty, so the edge of the window is thinned away too)
  if (r <= 0) return mask; const sums = boxSums(mask, w, h, r), out = new Uint8Array(w * h), full = (2 * r + 1) * (2 * r + 1);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = y * w + x; out[p] = x >= r && y >= r && x < w - r && y < h - r && sums[p] === full ? 1 : 0; }
  return out;
}
// Connected regions of a mask (4-connected): their labels and boxes.
function components(mask, w, h, minArea = 1) {
  const labels = new Int32Array(w * h), boxes = [], stack = new Int32Array(w * h);
  let next = 0;
  for (let start = 0; start < w * h; start++) {
    if (!mask[start] || labels[start]) continue;
    const label = ++next;
    let top = 0; stack[top++] = start; labels[start] = label;
    let minX = w, maxX = -1, minY = h, maxY = -1, area = 0, edge = false;
    while (top) {
      const p = stack[--top], x = p % w, y = (p - x) / w;
      area++;
      if (x < minX) minX = x; if (x > maxX) maxX = x; if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) edge = true;
      if (x > 0 && mask[p - 1] && !labels[p - 1]) { labels[p - 1] = label; stack[top++] = p - 1; }
      if (x < w - 1 && mask[p + 1] && !labels[p + 1]) { labels[p + 1] = label; stack[top++] = p + 1; }
      if (y > 0 && mask[p - w] && !labels[p - w]) { labels[p - w] = label; stack[top++] = p - w; }
      if (y < h - 1 && mask[p + w] && !labels[p + w]) { labels[p + w] = label; stack[top++] = p + w; }
    }
    if (area >= minArea) boxes.push({ label, x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1, area, edge });
  }
  return { labels, boxes };
}

// The lettering of a panel: the lines of lettering among `lines`, grouped into balloons, in reading order (right
// to left when `rightToLeft`), each balloon {x, y, w, h, lines, text} with its text tidied.
export function letteringBalloons(lines, data, w, h, { rightToLeft = false, ...options } = {}) {
  const kept = letteringLines(lines, data, w, h, options);
  return orderBalloons(groupLettering(kept, options), rightToLeft).map(balloon => ({ ...balloon, text: tidyLettering(balloon.text) })).filter(balloon => balloon.text);
}
// ...and as text, one balloon per line.
export function letteringText(lines, data, w, h, options = {}) { return letteringBalloons(lines, data, w, h, options).map(balloon => balloon.text).join('\n'); }
