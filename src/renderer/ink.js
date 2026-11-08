// Pen markings on PDF pages.
//
// A stroke is {color, width, points}: `color` a hex string, `width` in points of the page, `points` [[x, y], ...] in the page's own coordinates
// (PDF user space, points, origin at the bottom left), so a stroke stays where it was drawn at every zoom, layout and window size. The
// strokes of a book are kept per page number (1-based) and shown in a vector layer (SVG, so a page tens of thousands of points tall is no
// problem) laid over each page picture. The pen draws, the eraser takes away whole strokes it touches, undo and redo step through changes.
// When the book is saved the strokes are written as real ink annotations into a copy of the PDF (see inkAnnotations).

const SVG_NS = 'http://www.w3.org/2000/svg';
export const INK_COLORS = [['Black', '#1b1b1b'], ['Red', '#e03131'], ['Blue', '#1c7ed6'], ['Green', '#2f9e44'], ['Orange', '#f08c00']];
export const INK_WIDTHS = [['Thin', 1.5], ['Medium', 3], ['Thick', 6]];
export const ERASER_RADIUS = 9;          // screen pixels
const MIN_POINT_GAP = 0.5;               // points of the page: closer points add nothing
const round2 = value => Math.round(value * 100) / 100;

export function distanceToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, lengthSquared = dx * dx + dy * dy;
  if (!lengthSquared) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

// Does the eraser (a circle of `radius` page points at x, y) touch the stroke, whose line has its own thickness?
export function strokeTouches(stroke, x, y, radius) {
  const reach = radius + stroke.width / 2, points = stroke.points || [];
  if (points.length === 1) return Math.hypot(x - points[0][0], y - points[0][1]) <= reach;
  for (let i = 1; i < points.length; i++) if (distanceToSegment(x, y, points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]) <= reach) return true;
  return false;
}

// Every pointer position since the last event (a fast pen moves far between two events), or the event itself.
// The pen draws with the mouse and with a stylus; a finger does not draw: with the pen on, touch works as it always does (pinching, swiping, tapping, panning are the page's).
export const drawsWith = pointerType => pointerType !== 'touch';
const eventsOf = event => { const list = event.getCoalescedEvents?.() || []; return list.length ? list : [event]; };
export const farEnough = (from, to) => Math.hypot(to[0] - from[0], to[1] - from[1]) >= MIN_POINT_GAP;

export function hexToRgb(hex) {
  const match = /^#?([0-9a-f]{6})$/i.exec(String(hex || ''));
  const value = match ? parseInt(match[1], 16) : 0x1b1b1b;
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

// The strokes of every page (Map: page number -> strokes) as the entries pdf.js takes into a saved copy: one ink annotation per page and
// per pen (colour and width), holding that pen's strokes of the page. Each is {key, value} for pdfDocument.annotationStorage.setValue.
export function inkAnnotations(pages) {
  const entries = [];
  let counter = 0;
  for (const [number, strokes] of pages || []) {
    const groups = new Map();
    for (const stroke of strokes || []) {
      if (!stroke?.points?.length) continue;
      const key = stroke.color + '|' + stroke.width;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(stroke);
    }
    for (const list of groups.values()) {
      const { color, width } = list[0], lines = [], points = [];
      let left = Infinity, bottom = Infinity, right = -Infinity, top = -Infinity;
      for (const stroke of list) {
        // a dot is a line of one point twice, so that it is drawn
        const path = stroke.points.length === 1 ? [stroke.points[0], stroke.points[0]] : stroke.points, flat = [], line = [];
        for (const [x, y] of path) {
          const px = round2(x), py = round2(y);
          flat.push(px, py); line.push(NaN, NaN, NaN, NaN, px, py);
          left = Math.min(left, px); right = Math.max(right, px); bottom = Math.min(bottom, py); top = Math.max(top, py);
        }
        lines.push(line); points.push(flat);
      }
      // (a reader takes a line thicker than half the box as an error and draws it thin, so a flat stroke gets a box as tall as its line is thick)
      const pad = width + 1, id = 'pdfjs_internal_editor_leaf' + (++counter);
      entries.push({ key: id, value: { annotationType: 15, pageIndex: number - 1, color: hexToRgb(color), thickness: width, opacity: 1, rotation: 0, rect: [left - pad, bottom - pad, right + pad, top + pad], paths: { lines, points }, structTreeParentId: null, id, isCopy: false } });
    }
  }
  return entries;
}

export const countStrokes = pages => { let total = 0; for (const strokes of (pages || new Map()).values()) total += strokes.length; return total; };

// ---- The drawing layer and its tools ----

// `ui`: {reader, bar, pen, undo, redo} elements; the tools in `bar` are the buttons marked data-ink-tool / data-ink-color / data-ink-width.
// `onChange` is told when the set of strokes changes (the reader keeps "there are markings to save" from it); `onActiveChange` when the pen is turned on or off (the reader switches the annotations of a PDF off while the pen is on, 1.9.51).
export function createInk({ ui, onChange = () => {}, onActiveChange = () => {} }) {
  const state = { active: false, tool: 'pen', color: INK_COLORS[0][1], width: INK_WIDTHS[1][1] };
  const pages = new Map(), layers = new Set();
  let history = [], cursor = 0;

  const strokesOf = number => pages.get(number) || [];
  const setStrokes = (number, strokes) => { if (strokes.length) pages.set(number, strokes); else pages.delete(number); };

  function pathData(layer, stroke) {
    const { viewport } = layer, v = stroke.points.map(([x, y]) => viewport.convertToViewportPoint(x, y)).map(([x, y]) => [round2(x), round2(y)]);
    if (v.length === 1) return `M${v[0][0]} ${v[0][1]}l0.01 0`;
    let d = `M${v[0][0]} ${v[0][1]}`;
    for (let i = 1; i < v.length - 1; i++) d += `Q${v[i][0]} ${v[i][1]} ${round2((v[i][0] + v[i + 1][0]) / 2)} ${round2((v[i][1] + v[i + 1][1]) / 2)}`;
    return d + `L${v[v.length - 1][0]} ${v[v.length - 1][1]}`;
  }
  function makePath(layer, stroke) {
    const path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', pathData(layer, stroke)); path.setAttribute('stroke', stroke.color); path.setAttribute('stroke-width', String(round2(stroke.width * layer.viewport.scale)));
    path.setAttribute('fill', 'none'); path.setAttribute('stroke-linecap', 'round'); path.setAttribute('stroke-linejoin', 'round');
    return path;
  }
  function drawLayer(layer) { layer.svg.replaceChildren(...strokesOf(layer.number).map(stroke => makePath(layer, stroke))); }
  function redrawPage(number) { for (const layer of layers) { if (!layer.svg.isConnected && layer.wasConnected) { layers.delete(layer); continue; } if (layer.svg.isConnected) layer.wasConnected = true; if (layer.number === number) drawLayer(layer); } }

  function syncUi() {
    ui.reader.classList.toggle('ink-on', state.active); ui.bar.hidden = !state.active;
    ui.pen.classList.toggle('active', state.active); ui.pen.setAttribute('aria-pressed', String(state.active));
    for (const button of ui.bar.querySelectorAll('[data-ink-tool]')) { const on = button.dataset.inkTool === state.tool; button.classList.toggle('active', on); button.setAttribute('aria-pressed', String(on)); }
    for (const button of ui.bar.querySelectorAll('[data-ink-color]')) { const on = button.dataset.inkColor === state.color; button.classList.toggle('active', on); button.setAttribute('aria-pressed', String(on)); }
    for (const button of ui.bar.querySelectorAll('[data-ink-width]')) { const on = Number(button.dataset.inkWidth) === state.width; button.classList.toggle('active', on); button.setAttribute('aria-pressed', String(on)); }
    ui.undo.disabled = cursor <= 0; ui.redo.disabled = cursor >= history.length;
    ui.reader.classList.toggle('ink-erasing', state.active && state.tool === 'eraser');
  }
  function record(number, before, after) {
    history.splice(cursor); history.push({ number, before, after }); cursor = history.length; setStrokes(number, after.slice());
    redrawPage(number); syncUi(); onChange();
  }
  function step(direction) {
    const target = direction < 0 ? cursor - 1 : cursor; if (target < 0 || target >= history.length) return;
    const entry = history[target]; setStrokes(entry.number, (direction < 0 ? entry.before : entry.after).slice()); cursor += direction;
    redrawPage(entry.number); syncUi(); onChange();
  }

  // pointer -> page coordinates
  function toPage(layer, event) {
    const rect = layer.svg.getBoundingClientRect(), { viewport } = layer;
    const x = (event.clientX - rect.left) * viewport.width / Math.max(1, rect.width), y = (event.clientY - rect.top) * viewport.height / Math.max(1, rect.height);
    return viewport.convertToPdfPoint(x, y);
  }

  function attach(wrap, number, viewport) {
    wrap.querySelector(':scope > .ink-layer')?.remove();
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'ink-layer'); svg.setAttribute('viewBox', `0 0 ${viewport.width} ${viewport.height}`); svg.setAttribute('preserveAspectRatio', 'none');
    const layer = { svg, number, viewport, wasConnected: false }; layers.add(layer);
    let drawing = null, erasing = null, lastPointerType = 'mouse';
    const eraseAt = point => {
      const radius = ERASER_RADIUS / viewport.scale, before = erasing.before, kept = strokesOf(number).filter(stroke => !strokeTouches(stroke, point[0], point[1], radius));
      if (kept.length !== strokesOf(number).length) { erasing.changed = true; setStrokes(number, kept); redrawPage(number); }
      return before;
    };
    svg.addEventListener('pointerdown', event => {
      lastPointerType = event.pointerType || lastPointerType;
      if (!drawsWith(event.pointerType) || !state.active || drawing || erasing || (event.pointerType === 'mouse' && event.button !== 0)) return;
      event.preventDefault(); event.stopPropagation();
      try { svg.setPointerCapture(event.pointerId); } catch { /* the pointer is gone */ }
      const point = toPage(layer, event);
      if (state.tool === 'eraser') { erasing = { id: event.pointerId, before: strokesOf(number).slice(), changed: false }; eraseAt(point); return; }
      const stroke = { color: state.color, width: state.width, points: [point] }, live = makePath(layer, stroke);
      svg.appendChild(live); drawing = { id: event.pointerId, stroke, live };
    });
    svg.addEventListener('pointermove', event => {
      if (erasing && event.pointerId === erasing.id) { event.preventDefault(); for (const e of eventsOf(event)) eraseAt(toPage(layer, e)); return; }
      if (!drawing || event.pointerId !== drawing.id) return;
      event.preventDefault();
      for (const e of eventsOf(event)) {
        const point = toPage(layer, e), points = drawing.stroke.points;
        if (farEnough(points[points.length - 1], point)) points.push(point);
      }
      drawing.live.setAttribute('d', pathData(layer, drawing.stroke));
    });
    const finish = event => {
      if (erasing && event.pointerId === erasing.id) { const { before, changed } = erasing; erasing = null; if (changed) { const after = strokesOf(number).slice(); setStrokes(number, before.slice()); record(number, before, after); } return; }
      if (!drawing || event.pointerId !== drawing.id) return;
      const { stroke, live } = drawing; drawing = null; live.remove();
      record(number, strokesOf(number).slice(), [...strokesOf(number), stroke]);
    };
    svg.addEventListener('pointerup', finish); svg.addEventListener('pointercancel', finish);
    svg.addEventListener('click', event => {
      if (!state.active) return;
      if (!drawsWith(event.pointerType || lastPointerType)) {
        // a tap of a finger is an ordinary tap on the page (it goes on to the viewer); the layer is in the way of a link under it, so the tap is handed to that link
        const link = (document.elementsFromPoint?.(event.clientX, event.clientY) || []).find(element => element.classList?.contains('pdf-link'));
        if (link) { event.preventDefault(); event.stopPropagation(); link.click(); }
        return;
      }
      event.preventDefault(); event.stopPropagation();
    });
    wrap.appendChild(svg); drawLayer(layer);
  }

  const setTool = tool => { state.tool = tool; syncUi(); };
  const setColor = color => { state.color = color; state.tool = 'pen'; syncUi(); };
  const setWidth = width => { state.width = width; if (state.tool === 'eraser') state.tool = 'pen'; syncUi(); };
  ui.bar.addEventListener('click', event => {
    const button = event.target.closest('button'); if (!button || !ui.bar.contains(button)) return;
    if (button.dataset.inkTool) setTool(button.dataset.inkTool);
    else if (button.dataset.inkColor) setColor(button.dataset.inkColor);
    else if (button.dataset.inkWidth) setWidth(Number(button.dataset.inkWidth));
    else if (button === ui.undo) step(-1); else if (button === ui.redo) step(1);
  });
  // (a press on the tools must not take the keyboard focus from where it is)
  ui.bar.addEventListener('mousedown', event => event.preventDefault());

  syncUi();
  return {
    attach, redrawPage, undo: () => step(-1), redo: () => step(1),
    isActive: () => state.active,
    setActive(on) { const was = state.active; state.active = !!on; syncUi(); if (was !== state.active) onActiveChange(state.active); },
    hasStrokes: () => countStrokes(pages) > 0,
    strokeCount: () => countStrokes(pages),
    pages: () => pages,
    // a book was closed or another opened: nothing is kept
    reset() { const was = state.active; pages.clear(); layers.clear(); history = []; cursor = 0; state.active = false; state.tool = 'pen'; syncUi(); if (was) onActiveChange(false); },
    // (for the tests) what is selected now
    state: () => ({ ...state }),
  };
}
