// Settings > Library, the caches (1.9.21): what Leaf keeps on the drive to save time is drawn as a pie chart, one section for each of four caches, its size as the label; pointing at a section changes its colour and
// shows its name, a click outlines it and shows below the chart what the cache is, how much it takes, and a button that deletes it (after "Are you sure you want to delete this cache?"). There are two charts, side by side:
// this computer's (on the left) and, when it is connected to one, the host computer's (on the right), which work in the same way. The sizes come from the program (cache-report.cjs: GET /api/caches, and /api/host/caches for the host).
//
// The four caches carry the names of the four buttons they replaced. What is in the downloaded folder (what the host sent here) is counted there once: the coloured pages, the puzzle matches and the panels and indexes the
// host sent are parts of it, and the sections of the other three caches are the rest (so that the sections add up to what is on the drive).
export const CACHE_KINDS = [
  { key: 'downloaded', name: 'Delete Downloaded Content', hue: 205,
    help: 'When this computer reads a book of the library it is connected to, the host computer does the heavy work — coloring the pages of a black-and-white comic, finding the panels of a comic\'s pages, finding a book\'s contents page, chapters and page numbers, reading the text for searching — and sends the results here, where they are kept in a folder so that nothing is asked for twice. When the host cannot be reached, or the book is a downloaded copy, this computer does the work itself. Deleting the folder loses nothing but time: whatever is needed again is fetched from the host again.' },
  { key: 'colorized', name: 'Delete the Cache for All Colorized Books', hue: 150,
    help: 'Every page the colorization paints is kept on this computer, under its book, so that it is painted once: the pages painted here, and the pages painted by the host for a book of its library. The cache grows with the books you read in color; deleting it loses nothing but the time of painting again — a page is painted anew when it is next on screen.' },
  { key: 'puzzles', name: 'Delete the Cache for All Puzzle Books', hue: 35,
    help: 'A book with its solutions at the back (a last chapter called Solutions or Answers, or the word on page after page among its last sixteen) is a puzzle book: when it opens, Leaf matches every solution to its puzzle and keeps the matches — one record a solution, "Solution 1", "Solution 2"… — so that the Puzzle Book layout can show a puzzle beside the page with its solution. The matches stay when the book closes and when Leaf closes; deleting them loses nothing but the time of matching again, which happens when the book is next opened.' },
  { key: 'panels-indexes', name: 'Delete Local Cache for Finding Panels and Indexes', hue: 285,
    help: 'Leaf keeps what it finds, so that it is found once. Two of these caches are deleted here: the panels of the pages of a comic or a PDF that Animation Mode reads one panel at a time (with the balloons read on them), and the indexes of the books (the contents page and chapters Leaf finds for a PDF, the contents page it finds for a comic). They are kept on this computer, in the reader and in the program\'s folders — what this computer found itself and what the host sent for a book of its library — and they stay when a book closes and when Leaf closes. Deleting them loses nothing but time: the panels of a page and the index of a book are found again when the page or the book is next opened. The page numbers and the text kept for searching are other caches and stay.' },
];
export const CONFIRM_TEXT = 'Are you sure you want to delete this cache?';
export const MIN_ANGLE = 16;   // (degrees: the least a section is given, so that an empty or tiny cache can still be pointed at and clicked)
export const OUTSIDE_BELOW = 40;   // (a section narrower than this many degrees has its label outside the circle)

const n = value => Math.max(0, Number(value) || 0);

// What the program measured (the parts as they are kept, cache-report.cjs) added up for the chart: one object for each cache, its `bytes` what the section stands for.
export function summarizeCaches(raw, reader = raw && raw.reader) {
  const r = reader || {}, rp = r.puzzles || {}, rpa = r.panels || {}, rin = r.indexes || {}, d = raw?.downloaded || {}, c = raw?.colorized || {}, p = raw?.puzzles || {}, pa = raw?.panels || {}, ix = raw?.indexes || {};
  const colorizedOwn = c.own || {}, hostPainted = c.hostPainted || {}, puzzlesOwn = p.own || {}, puzzlesSent = p.hostSent || {}, panelsOwn = pa.own || {}, indexesOwn = ix.own || {};
  const panelsBytes = n(panelsOwn.bytes) + n(rpa.bytes), indexesBytes = n(indexesOwn.bytes) + n(rin.bytes);
  const out = {
    downloaded: { bytes: n(d.bytes), files: n(d.files) },
    colorized: { bytes: n(colorizedOwn.bytes), files: n(colorizedOwn.files), books: n(colorizedOwn.books), hostPainted: { bytes: n(hostPainted.bytes), files: n(hostPainted.files), books: n(hostPainted.books) } },
    puzzles: { bytes: n(puzzlesOwn.bytes) + n(rp.bytes), files: n(puzzlesOwn.files), records: n(rp.records), books: Math.max(n(rp.books), n(puzzlesOwn.books)), matches: Math.max(0, n(rp.records) - n(rp.books)), hostSent: { bytes: n(puzzlesSent.bytes), files: n(puzzlesSent.files), books: n(puzzlesSent.books) } },
    'panels-indexes': { bytes: panelsBytes + indexesBytes, files: n(panelsOwn.files) + n(indexesOwn.files), records: n(rpa.records) + n(rin.records), panels: { bytes: panelsBytes }, indexes: { bytes: indexesBytes }, hostSent: { bytes: n(pa.hostSent?.bytes) + n(ix.hostSent?.bytes), files: n(pa.hostSent?.files) + n(ix.hostSent?.files) } },
  };
  out.total = out.downloaded.bytes + out.colorized.bytes + out.puzzles.bytes + out['panels-indexes'].bytes;
  return out;
}
// Whether the cache holds anything of its own, and whether deleting it would take anything (what the host sent for it is emptied with it).
export const isEmpty = (kind, s) => !s ? true : kind === 'downloaded' ? !s.files : kind === 'colorized' ? !s.files : kind === 'puzzles' ? !(s.records || s.files) : !(s.records || s.files);
export function canDelete(kind, s) {
  if (!s) return false;
  if (!isEmpty(kind, s)) return true;
  if (kind === 'colorized') return n(s.hostPainted?.files) > 0;
  if (kind === 'puzzles') return n(s.hostSent?.files) > 0;
  if (kind === 'panels-indexes') return n(s.hostSent?.files) > 0;
  return false;
}
const plural = (count, one, many = one + 's') => count + ' ' + (count === 1 ? one : many);
// The label of a section: the space it takes, as the Settings menu says it.
export const showSize = (bytes, formatSize) => { const b = n(bytes); return b === 0 ? '0 KB' : b < 1024 ? 'under 1 KB' : formatSize(b); };
// What is said below the chart about a cache (the lines that were in the Settings menu, with the parts that are counted in the downloaded folder said as such).
export function cacheFacts(kind, s, formatSize) {
  if (!s) return [];
  const size = showSize(s.bytes, formatSize), lines = [];
  if (kind === 'downloaded') lines.push(s.files ? formatSize(n(s.bytes)) + ' in ' + plural(s.files, 'file') : 'Nothing downloaded yet.');
  else if (kind === 'colorized') {
    lines.push(s.files ? size + ' in ' + plural(s.files, 'page') + ' of ' + plural(s.books, 'book') : 'No pages have been colored yet.');
    if (n(s.hostPainted?.files)) lines.push(plural(s.hostPainted.files, 'page') + ' painted by the host (' + showSize(s.hostPainted.bytes, formatSize) + ') ' + (s.hostPainted.files === 1 ? 'is' : 'are') + ' kept in the downloaded content and counted there; they go with this cache too.');
  } else if (kind === 'puzzles') {
    lines.push(s.records || s.files ? size + ' for ' + plural(s.books, 'puzzle book') + ' (' + s.matches + ' solutions matched)' : 'No puzzle book has been matched yet.');
    if (n(s.hostSent?.files)) lines.push('The matches the host sent (' + showSize(s.hostSent.bytes, formatSize) + ') are kept in the downloaded content and counted there; they go with this cache too.');
  } else {
    lines.push(s.records || s.files ? size + ' (panels ' + showSize(s.panels?.bytes, formatSize) + ', indexes ' + showSize(s.indexes?.bytes, formatSize) + ')' : 'Nothing is kept.');
    if (n(s.hostSent?.files)) lines.push('The panels and indexes the host sent (' + showSize(s.hostSent.bytes, formatSize) + ') are kept in the downloaded content and counted there; they go with this cache too.');
  }
  return lines;
}

// ---- The geometry
// The angle of each section (degrees, adding up to 360): by the space it takes, none less than `min` (a cache that is empty can still be pointed at); when nothing takes any space the sections are equal.
export function sliceAngles(values, min = MIN_ANGLE) {
  const sizes = values.map(n), count = sizes.length, total = sizes.reduce((sum, value) => sum + value, 0);
  if (!count) return [];
  if (!total) return sizes.map(() => 360 / count);
  const floor = Math.min(min, 360 / count), angles = sizes.map(value => 360 * value / total), fixed = new Array(count).fill(false);
  for (let round = 0; round < count; round++) {
    let changed = false; for (let i = 0; i < count; i++) if (!fixed[i] && angles[i] < floor) { angles[i] = floor; fixed[i] = true; changed = true; }
    if (!changed) break;
    const taken = angles.reduce((sum, angle, i) => sum + (fixed[i] ? angle : 0), 0), loose = angles.reduce((sum, angle, i) => sum + (fixed[i] ? 0 : angle), 0);
    if (loose <= 0) break;
    const scale = (360 - taken) / loose; for (let i = 0; i < count; i++) if (!fixed[i]) angles[i] *= scale;
  }
  const sum = angles.reduce((a, b) => a + b, 0); angles[angles.length - 1] += 360 - sum;
  return angles;
}
const point = (cx, cy, radius, degrees) => { const radians = (degrees - 90) * Math.PI / 180; return [cx + radius * Math.cos(radians), cy + radius * Math.sin(radians)]; };
const fmt = value => Math.round(value * 100) / 100;
// The outline of a section from `from` to `to` degrees (clockwise from the top).
export function slicePath(cx, cy, radius, from, to) {
  const [x1, y1] = point(cx, cy, radius, from), [x2, y2] = point(cx, cy, radius, to), large = to - from > 180 ? 1 : 0;
  return 'M' + fmt(cx) + ' ' + fmt(cy) + 'L' + fmt(x1) + ' ' + fmt(y1) + 'A' + radius + ' ' + radius + ' 0 ' + large + ' 1 ' + fmt(x2) + ' ' + fmt(y2) + 'Z';
}
// Where a section's label stands: inside the section for a wide one, outside the circle (with a side to anchor to) for a narrow one.
export function labelPlace(cx, cy, radius, from, to) {
  const middle = (from + to) / 2, wide = to - from >= OUTSIDE_BELOW;
  const [x, y] = point(cx, cy, wide ? radius * 0.6 : radius + 9, middle), cosine = Math.cos((middle - 90) * Math.PI / 180);
  return { x: fmt(x), y: fmt(y + 4), inside: wide, anchor: wide ? 'middle' : cosine >= 0 ? 'start' : 'end', middle };
}
export const sliceColors = hue => ({ fill: 'hsl(' + hue + ' 42% 38%)', hover: 'hsl(' + ((hue + 28) % 360) + ' 62% 44%)' });

// A cache emptied wherever this computer keeps it: the reader's records (the window's store) and the program's folders, each on its own, so that one that fails does not stop the other; what failed is told in the error.
export async function emptyEverywhere(kind, { clearReader, clearFolders }) {
  const failed = [];
  try { await clearReader(kind); } catch (error) { failed.push('the records of the reader (' + (error?.message || 'unknown error') + ')'); }
  try { await clearFolders(kind); } catch (error) { failed.push('the folders of the program (' + (error?.message || 'unknown error') + ')'); }
  if (failed.length) throw new Error('not deleted from ' + failed.join(' and from '));
}

// ---- The drawing
const SVG = 'http://www.w3.org/2000/svg';
const VIEW = { width: 320, height: 290, cx: 160, cy: 145, radius: 105 };
// One pie chart: `side` is 'local' or 'host'. update({ title, summary, message }) draws it; the chart keeps which section is selected.
export function createCachePie({ doc, side, formatSize, requestDelete, confirm }) {
  const make = (tag, className, text) => { const el = doc.createElement(tag); if (className) el.className = className; if (text !== undefined) el.textContent = text; return el; };
  const root = make('section', 'cache-chart'); root.dataset.side = side;
  const titleEl = make('h5', 'cache-chart-title'), figure = make('div', 'cache-figure'), tip = make('div', 'cache-tip'), note = make('p', 'cache-chart-note'), detail = make('div', 'cache-detail');
  tip.hidden = true; tip.setAttribute('role', 'status'); detail.hidden = true; detail.setAttribute('aria-live', 'polite');
  const svg = doc.createElementNS(SVG, 'svg'); svg.setAttribute('viewBox', '0 0 ' + VIEW.width + ' ' + VIEW.height); svg.setAttribute('role', 'group'); svg.setAttribute('aria-label', side === 'host' ? 'Caches on the Host Computer' : 'Caches on This Computer');
  figure.append(svg, tip); root.append(titleEl, figure, note, detail);
  let summary = null, selected = null, hovered = null, busy = false, shown = [];

  function showTip(kind, place) {
    const info = CACHE_KINDS.find(item => item.key === kind); if (!info) return;
    tip.textContent = info.name; tip.style.left = (place.x / VIEW.width * 100) + '%'; tip.style.top = (Math.max(18, place.y - (place.inside ? 24 : 18)) / VIEW.height * 100) + '%'; tip.hidden = false;
  }
  function hideTip() { tip.hidden = true; tip.textContent = ''; }
  function setHover(kind, place) { hovered = kind; for (const item of shown) item.path.classList.toggle('is-hover', item.kind === kind); if (kind) showTip(kind, place); else hideTip(); }
  function select(kind) { selected = kind; draw(); drawDetail(); }

  function draw() {
    while (svg.firstChild) svg.removeChild(svg.firstChild); shown = [];
    const values = CACHE_KINDS.map(info => summary ? summary[info.key].bytes : 0), angles = sliceAngles(values), order = [];
    let at = 0; CACHE_KINDS.forEach((info, i) => { order.push({ info, from: at, to: at + angles[i], bytes: values[i], index: i }); at += angles[i]; });
    // the selected section is drawn last, so that its outline is whole
    const drawOrder = [...order].sort((a, b) => (a.info.key === selected) - (b.info.key === selected));
    for (const item of drawOrder) {
      const { info } = item, colors = sliceColors(info.hue), place = labelPlace(VIEW.cx, VIEW.cy, VIEW.radius, item.from, item.to), size = summary ? showSize(item.bytes, formatSize) : '';
      const group = doc.createElementNS(SVG, 'g'); group.setAttribute('class', 'cache-slice-group');
      const path = doc.createElementNS(SVG, 'path'); path.setAttribute('d', slicePath(VIEW.cx, VIEW.cy, VIEW.radius, item.from, item.to)); path.setAttribute('class', 'cache-slice' + (summary ? '' : ' is-empty') + (info.key === selected ? ' is-selected' : '') + (info.key === hovered ? ' is-hover' : ''));
      path.setAttribute('style', '--slice:' + colors.fill + ';--slice-hover:' + colors.hover); path.setAttribute('tabindex', summary ? '0' : '-1'); path.setAttribute('role', 'button'); path.setAttribute('aria-pressed', info.key === selected ? 'true' : 'false'); path.setAttribute('aria-label', info.name + (summary ? ': ' + size : '')); path.dataset.kind = info.key;
      if (summary) {
        path.addEventListener('mouseenter', () => setHover(info.key, place)); path.addEventListener('mouseleave', () => setHover(null)); path.addEventListener('focus', () => setHover(info.key, place)); path.addEventListener('blur', () => setHover(null));
        path.addEventListener('click', () => select(info.key)); path.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); select(info.key); } });
      }
      group.appendChild(path);
      if (summary) { const label = doc.createElementNS(SVG, 'text'); label.setAttribute('class', 'cache-size-label' + (place.inside ? '' : ' is-outside')); label.setAttribute('x', String(place.x)); label.setAttribute('y', String(place.y)); label.setAttribute('text-anchor', place.anchor); label.textContent = size; group.appendChild(label); }
      svg.appendChild(group); shown.push({ kind: info.key, path });
    }
  }
  function drawDetail() {
    detail.replaceChildren();
    if (!summary) { detail.hidden = true; return; }
    detail.hidden = false;
    const info = CACHE_KINDS.find(item => item.key === selected);
    if (!info) { detail.appendChild(make('p', 'cache-detail-hint', 'Click a section of the chart to see what it holds.')); return; }
    const s = summary[info.key], deletable = canDelete(info.key, s);
    detail.appendChild(make('h5', 'cache-detail-name', info.name));
    detail.appendChild(make('p', 'cache-detail-help', info.help));
    for (const line of cacheFacts(info.key, s, formatSize)) detail.appendChild(make('p', 'settings-model-status cache-detail-facts', line));
    const actions = make('div', 'settings-model-actions'), button = make('button', 'btn secondary small cache-delete'); button.type = 'button'; button.textContent = 'Delete Cache'; button.disabled = !deletable || busy;
    button.addEventListener('click', async () => {
      if (button.disabled) return; button.disabled = true;
      try { if (!(await confirm(CONFIRM_TEXT))) { button.disabled = !canDelete(info.key, summary && summary[info.key]); return; } busy = true; await requestDelete(info.key); }
      finally { busy = false; }
    });
    actions.appendChild(button); detail.appendChild(actions);
  }
  return {
    element: root,
    // `title`: the words above the chart; `summary`: from summarizeCaches (null while it is measured or when it could not be); `message`: what is said under the chart instead of the details.
    update({ title, summary: next, message = '' }) {
      summary = next || null; titleEl.textContent = title || ''; note.textContent = message; note.hidden = !message; hovered = null; hideTip();
      if (!summary) selected = null; draw(); drawDetail();
    },
    select, selected: () => selected, hidden: value => { root.hidden = Boolean(value); },
  };
}

// The Yes / No question: resolves true for Yes, false for No, for Esc and for a click beside it.
export function createYesNo({ doc, backdrop, text, yes, no }) {
  let resolver = null;
  const close = answer => { backdrop.classList.remove('open'); const done = resolver; resolver = null; if (done) done(answer); };
  yes.addEventListener('click', () => close(true)); no.addEventListener('click', () => close(false));
  backdrop.addEventListener('click', event => { if (event.target === backdrop) close(false); });
  doc.addEventListener('keydown', event => { if (resolver && event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(false); } }, true);
  return question => new Promise(resolve => { if (resolver) resolver(false); resolver = resolve; if (question) text.textContent = question; backdrop.classList.add('open'); no.focus(); });
}

// The two charts of Settings > Library. `measureLocal()` / `measureHost()` answer with what the program measured; `deleteLocal(kind)` / `deleteHost(kind)` empty a cache and answer when it is done.
export function createCacheCharts({ doc, root, formatSize, confirm, measureLocal, deleteLocal, measureHost, deleteHost, toast = () => {} }) {
  const kindName = kind => CACHE_KINDS.find(item => item.key === kind)?.name || kind;
  const sides = {};
  function side(name, title, measure, remove) {
    const pie = createCachePie({ doc, side: name, formatSize, confirm, requestDelete: async kind => {
      try { await remove(kind); toast('The cache was deleted.'); }
      catch (error) { toast('The cache could not be deleted: ' + (error?.message || 'unknown error')); }
      await refresh(name);
    } });
    sides[name] = { pie, title, measure, last: null };
    root.appendChild(pie.element);
  }
  async function refresh(name) {
    const entry = sides[name]; if (!entry) return;
    const title = typeof entry.title === 'function' ? entry.title() : entry.title;
    if (!entry.last) entry.pie.update({ title, summary: null, message: 'Measuring…' });
    try { const raw = await entry.measure(); entry.last = summarizeCaches(raw); entry.pie.update({ title, summary: entry.last, message: '' }); }
    catch (error) { entry.last = null; entry.pie.update({ title, summary: null, message: (name === 'host' ? 'The host computer\'s caches could not be measured: ' : 'The caches could not be measured: ') + (error?.message || 'unknown error') }); }
  }
  side('local', 'This Computer', measureLocal, deleteLocal);
  side('host', () => 'Host Computer' + (sides.host?.hostName ? ' — ' + sides.host.hostName : ''), measureHost, deleteHost);
  sides.host.pie.hidden(true);
  return {
    // Draws both: the host's chart only when this computer is connected to one (`host`: { name } or null).
    async refresh({ host = null } = {}) {
      sides.host.hostName = host?.name || ''; sides.host.pie.hidden(!host); if (!host) sides.host.last = null;
      await Promise.all([refresh('local'), host ? refresh('host') : Promise.resolve()]);
    },
    pies: () => ({ local: sides.local.pie, host: sides.host.pie }),
    kindName,
  };
}
