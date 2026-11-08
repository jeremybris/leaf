// Recognised text without the engine: the pieces of the OCR path that only need the recognised lines and the
// rendered page (weighing lines for bold text, turning words into PDF.js-style text items).

// The words of a recognised line worth keeping: read with some confidence, and rid of leader dots. A title
// set against a run of leader dots is often read as one word with the dots and whatever the engine made of
// them ("GLOBES.....cocvurs", confidence low): the title before the dots is kept, a number after them is
// kept as a word of its own, and the rest goes.
const LEADER_RUN = /[.․…·•_]{3,}/;
export function usableWords(words) {
  const kept = [];
  for (const word of words || []) {
    const text = String(word.text || '').trim(), box = word.bbox || word.box;
    if (!text || !box) continue;
    const run = LEADER_RUN.exec(text);
    if (run && run.index > 0) {
      const prefix = text.slice(0, run.index).trim(), suffix = text.slice(run.index + run[0].length).trim(), width = box.x1 - box.x0;
      const cut = x => box.x0 + width * x / text.length;
      // The engine rates such a word at no confidence at all; a plain word of letters before the dots is kept anyway.
      if (/^\p{L}[\p{L}'’&,.-]{2,}$/u.test(prefix)) kept.push({ text: prefix.replace(/[,.]+$/, ''), confidence: Math.max(word.confidence, 30), box: { x0: box.x0, y0: box.y0, x1: cut(run.index), y1: box.y1 } });
      if (/^\d{1,4}$/.test(suffix)) kept.push({ text: suffix, confidence: word.confidence, box: { x0: cut(text.length - suffix.length), y0: box.y0, x1: box.x1, y1: box.y1 } });
      continue;
    }
    if (word.confidence >= 30) kept.push({ text, confidence: word.confidence, box });
  }
  return kept;
}

// How well a page was read: the words of three letters or more, and the numbers, read with good confidence.
export function ocrQuality(result) {
  let quality = 0;
  for (const line of result?.lines || []) for (const word of line.words) if (word.confidence >= 60 && /(?:\p{L}{3}|^\d{1,4}$)/u.test(word.text)) quality++;
  return quality;
}

// Bold text on a contents page marks its chapters, but recognition reports no font weight. The weight of a
// line is measured instead: the ink in its words (how dark the box of each word is, averaged over the box)
// compared with the ink of the ordinary lines on the page. Bold strokes are about twice as wide as regular
// ones, so bold lines carry clearly more ink per area than the page's typical line; a line with at least
// 1.45 times the typical ink is marked bold. Nothing is marked when the page has no such contrast.
const BOLD_RATIO = 1.45, MIN_BOLD_LIFT = 0.05;
export function weighLines(canvas, lines) {
  const width = canvas.width, height = canvas.height;
  if (!width || !height || !lines.length) return;
  const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data;
  const ink = box => {
    const x0 = Math.max(0, Math.floor(box.x0)), x1 = Math.min(width, Math.ceil(box.x1)), y0 = Math.max(0, Math.floor(box.y0)), y1 = Math.min(height, Math.ceil(box.y1));
    let total = 0, count = 0;
    for (let y = y0; y < y1; y++) for (let x = x0, offset = (y * width + x0) * 4; x < x1; x++, offset += 4) { total += 255 - (pixels[offset] * 0.299 + pixels[offset + 1] * 0.587 + pixels[offset + 2] * 0.114); count++; }
    return count ? { weight: total / (255 * count), area: count } : null;
  };
  for (const line of lines) {
    let total = 0, area = 0;
    for (const word of line.words) { const measure = ink(word.box); if (!measure) continue; word.weight = measure.weight; total += measure.weight * measure.area; area += measure.area; }
    line.weight = area ? total / area : 0;
  }
  // The typical line: the median weight of lines that hold a word of letters (stray marks and lone numbers left out).
  const typical = lines.filter(line => line.weight > 0 && line.words.some(word => /[a-z]{3}/i.test(word.text))).map(line => line.weight).sort((a, b) => a - b);
  if (typical.length < 3) return;
  const body = typical[Math.floor(typical.length / 2)], threshold = Math.max(body * BOLD_RATIO, body + MIN_BOLD_LIFT);
  const bold = lines.filter(line => line.weight >= threshold);
  // Bold lines stand out from the page; when half the lines or more would qualify, the page has no contrast to speak of.
  if (bold.length >= lines.length / 2) return;
  for (const line of bold) line.bold = true;
}

// Recognised text mistakes the digit 1 for a bar, an I or an l when the typeface draws it as a plain stroke
// ("I28", "|4"): inside a run of digits, those glyphs are the digit 1. Leader dots that were read as part
// of the number ("..78") are not part of it.
const BAR_DIGITS = /^(?=.*\d)[\dIl|]{2,4}$/;
export function ocrNumberText(text) {
  const trimmed = String(text).replace(/^[.․…·•_,:]+(?=[\dIl|]{1,4}$)/, '');
  return BAR_DIGITS.test(trimmed) ? trimmed.replace(/[Il|]/g, '1') : trimmed;
}
const BAR = /^[Il|]$/, DIGITS = /^\d{1,3}$/;

// Converts recognised words into the text items PDF.js produces, in PDF user space (origin bottom-left),
// so the contents-page analysis can treat recognised pages exactly like pages with a text layer.
export function ocrItems(result, scale, pageHeight) {
  const items = [];
  for (const line of result.lines) {
    // Every word of a line shares the line's baseline, so descenders do not push words onto separate lines.
    const size = Math.max(4, Math.min(line.rowHeight, line.box.y1 - line.box.y0) / scale), y = pageHeight - line.baseline / scale;
    const words = line.words.slice();
    // A plain-stroke 1 read as a bar of its own right before the rest of its number ("|" "4" for 14) rejoins it.
    for (let i = 0; i + 1 < words.length; i++) {
      const bar = words[i], digits = words[i + 1];
      if (!BAR.test(bar.text) || !DIGITS.test(digits.text) || digits.box.x0 - bar.box.x1 > (line.box.y1 - line.box.y0) * 0.6) continue;
      words.splice(i, 2, { ...digits, text: '1' + digits.text, box: { x0: bar.box.x0, y0: Math.min(bar.box.y0, digits.box.y0), x1: digits.box.x1, y1: Math.max(bar.box.y1, digits.box.y1) } });
    }
    for (const word of words) {
      const x = word.box.x0 / scale, width = (word.box.x1 - word.box.x0) / scale, height = (word.box.y1 - word.box.y0) / scale;
      items.push({ str: ocrNumberText(word.text), transform: [size, 0, 0, size, x, y], width, height, fontName: line.bold ? 'ocr-bold' : 'ocr', bold: Boolean(line.bold), weight: line.weight, hasEOL: false, ocr: true });
    }
  }
  return items;
}

// Contents pages set in a light typeface, or printed beside a dark picture, lose their text to the engine's
// page-wide threshold. Text is made black on white by comparing every pixel with its surroundings instead:
// a pixel darker than the mean of the square around it (radius `radius`) by `delta` of full scale is ink.
export function thresholdImage(imageData, radius = 15, delta = 0.12) {
  const { width, height, data } = imageData, gray = new Float32Array(width * height), integral = new Float64Array((width + 1) * (height + 1)), stride = width + 1;
  for (let i = 0; i < width * height; i++) gray[i] = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
  for (let y = 1; y <= height; y++) { let row = 0; for (let x = 1; x <= width; x++) { row += gray[(y - 1) * width + (x - 1)]; integral[y * stride + x] = integral[(y - 1) * stride + x] + row; } }
  const cut = delta * 255;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const x0 = Math.max(0, x - radius), x1 = Math.min(width, x + radius + 1), y0 = Math.max(0, y - radius), y1 = Math.min(height, y + radius + 1);
    const sum = integral[y1 * stride + x1] - integral[y0 * stride + x1] - integral[y1 * stride + x0] + integral[y0 * stride + x0], mean = sum / ((x1 - x0) * (y1 - y0));
    const value = gray[y * width + x] < mean - cut ? 0 : 255, offset = (y * width + x) * 4;
    data[offset] = data[offset + 1] = data[offset + 2] = value; data[offset + 3] = 255;
  }
  return imageData;
}
