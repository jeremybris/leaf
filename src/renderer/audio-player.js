// The audiobook player (1.9.52). One book is one or more audio files played in order as if they were one: the player thinks in the position from the start of the whole book (milliseconds),
// and finds the file and the place in it. The controls follow BookOrbit's player (AGPL-3.0, https://github.com/bookorbit/bookorbit): play and pause, back 10 s and forward 30 s (the seconds are
// the person's choice), the chapter before and after, a scrubber over the whole book with the time left, speed (0.5 to 3, in steps of 0.05), a sleep timer (15, 30, 45 or 60 minutes, or the end of the
// chapter), bookmarks (a tap near one takes it away), the volume, and the keys Space or K, Left or J, Right or L, Up and Down. It sits in the reader's window in place of a page.
import { formatClock, placeOf } from './audio-format.js';

export const SPEED_MIN = 0.5, SPEED_MAX = 3, SPEED_PRESETS = [0.75, 1, 1.25, 1.5, 1.75, 2];
export const SKIP_BACK_CHOICES = [5, 10, 15, 30], SKIP_FORWARD_CHOICES = [10, 15, 30, 60], SLEEP_MINUTES = [15, 30, 45, 60];
export const SAVE_EVERY_MS = 5000, BOOKMARK_NEAR_MS = 5000, SETTINGS_KEY = 'leaf-audio-settings';
export const DEFAULT_SETTINGS = { speed: 1, volume: 1, skipBack: 10, skipForward: 30 };

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
// The speed one step (0.05) faster or slower, held between 0.5 and 3 and kept to two decimals.
export const stepSpeed = (speed, direction) => clamp(Math.round((Number(speed) + direction * 0.05) * 100) / 100, SPEED_MIN, SPEED_MAX);
export const formatSpeed = speed => (Math.round(speed * 100) / 100) + '×';
// Where each file of the book begins (milliseconds from the start of the book), and the length of the whole.
export function startsOf(tracks) { let at = 0; return (tracks || []).map(track => { const start = at; at += Number(track.d) || 0; return start; }); }
// The file a position of the whole book is in and the place in it: the first file that ends after it, else the last.
export function locate(tracks, ms) {
  const starts = startsOf(tracks), position = Math.max(0, Number(ms) || 0);
  for (let index = 0; index < starts.length; index++) if (position < starts[index] + (Number(tracks[index].d) || 0) || index === starts.length - 1) return { index, offsetMs: Math.max(0, position - starts[index]), startMs: starts[index] };
  return { index: 0, offsetMs: 0, startMs: 0 };
}
// The chapter a position is in: the last one that starts at or before it (chapters are in order).
export function chapterAt(chapters, ms) { let found = -1; for (let i = 0; i < (chapters || []).length; i++) { if (chapters[i].startMs <= ms) found = i; else break; } return found; }
// The chapter before: when more than three seconds into a chapter, its own start; at its start, the one before.
export function previousChapterStart(chapters, ms) {
  const at = chapterAt(chapters, ms); if (at < 0) return 0;
  return ms - chapters[at].startMs > 3000 || at === 0 ? chapters[at].startMs : chapters[at - 1].startMs;
}
export function nextChapterStart(chapters, ms) { const at = chapterAt(chapters, ms); return chapters[at + 1] ? chapters[at + 1].startMs : null; }
export function loadSettings(storage) {
  try { const kept = JSON.parse(storage?.getItem(SETTINGS_KEY) || '{}'); return { speed: clamp(Number(kept.speed) || 1, SPEED_MIN, SPEED_MAX), volume: clamp(Number.isFinite(Number(kept.volume)) ? Number(kept.volume) : 1, 0, 1), skipBack: SKIP_BACK_CHOICES.includes(Number(kept.skipBack)) ? Number(kept.skipBack) : 10, skipForward: SKIP_FORWARD_CHOICES.includes(Number(kept.skipForward)) ? Number(kept.skipForward) : 30 }; } catch { return { ...DEFAULT_SETTINGS }; }
}

const ICON = {
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l11-6.5z" fill="currentColor"/></svg>',
  pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/></svg>',
  back: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 12a7.5 7.5 0 1 0 2.4-5.5M4 4v4.5h4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  forward: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.5 12a7.5 7.5 0 1 1-2.4-5.5M20 4v4.5h-4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  prev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4v16M19 5L9 12l10 7z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
  next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 4v16M5 5l10 7-10 7z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>',
  chapters: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6.5h16M4 12h16M4 17.5h10" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>',
  bookmark: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  sleep: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  speed: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 17a8 8 0 1 1 16 0M12 17l4-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  volume: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  mute: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4zM16 9.5l5 5M21 9.5l-5 5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6m4-6v6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};
const el = (tag, className, html) => { const node = document.createElement(tag); if (className) node.className = className; if (html !== undefined) node.innerHTML = html; return node; };
const text = (tag, className, value) => { const node = el(tag, className); node.textContent = value; return node; };

// host: { trackUrl(i), coverUrl, save(value, extra), bookmarks(), addBookmark(positionMs, title), removeBookmark(id), toast(message), storage, onPlayingChange(playing) }.
export function createAudioPlayer({ root, book, info, host }) {
  const tracks = (info.tracks || []).map(track => ({ n: track.n, d: Number(track.d) || 0 })), starts = startsOf(tracks);
  const total = Number(info.durationMs) || tracks.reduce((sum, track) => sum + track.d, 0), chapters = (info.chapters || []).filter(chapter => chapter.startMs >= 0 && chapter.startMs < Math.max(total, 1));
  const settings = loadSettings(host.storage);
  const audio = new Audio(); audio.preload = 'metadata'; audio.defaultPlaybackRate = settings.speed; audio.playbackRate = settings.speed; audio.volume = settings.volume;   // (loading a file puts the speed back to the default one: so that is set too)
  let index = 0, loading = null, playing = false, destroyed = false, saveTimer = 0, ticker = 0, lastSaveAt = 0, ended = false, dragging = null, mutedFrom = 0, errorShown = false;
  let sleep = null;   // { kind: 'minutes', endsAt } or { kind: 'chapter', chapterStart }
  const ui = {}; let popover = null, sheet = null;

  const position = () => clamp((starts[index] || 0) + (loading ? Number(loading.offsetMs) || 0 : (Number(audio.currentTime) || 0) * 1000), 0, total || Infinity);   // (while a file loads, the place asked for is the place: the element says 0 until it has the file)
  const currentChapter = () => chapters[chapterAt(chapters, position())] || null;

  // ---- the sound
  function loadTrack(i, offsetMs = 0, play = false) {
    index = clamp(i, 0, Math.max(0, tracks.length - 1)); ended = false; errorShown = false; hideError();
    loading = { offsetMs, play };
    audio.src = host.trackUrl(index); audio.load();
  }
  audio.addEventListener('loadedmetadata', () => {
    if (destroyed || !loading) return;
    const { offsetMs, play } = loading; loading = null;
    try { audio.currentTime = Math.max(0, offsetMs) / 1000; } catch {}
    if (!tracks[index].d && Number.isFinite(audio.duration)) { tracks[index].d = Math.round(audio.duration * 1000); starts.splice(0, starts.length, ...startsOf(tracks)); }
    if (play) startPlaying(); else paint();
  });
  audio.addEventListener('playing', () => setPlaying(true));
  audio.addEventListener('pause', () => { if (!loading && !audio.ended) setPlaying(false); });
  audio.addEventListener('ended', () => {
    if (index < tracks.length - 1) loadTrack(index + 1, 0, true);
    else { ended = true; setPlaying(false); saveNow(true); host.toast?.('The end of the audiobook.'); }
  });
  audio.addEventListener('error', () => { setPlaying(false); showError(audio.error); });
  audio.addEventListener('seeked', () => { paint(); saveNow(); });
  function startPlaying() { const promise = audio.play(); if (promise && promise.catch) promise.catch(error => { if (error?.name !== 'AbortError') showError(error); }); }
  function setPlaying(value) {
    if (destroyed || playing === value) { paint(); return; }
    if (value && sleep && ((sleep.kind === 'minutes' && Date.now() >= sleep.endsAt) || (sleep.kind === 'chapter' && (currentChapter()?.startMs ?? 0) !== sleep.chapterStart))) sleep = null;   // (a timer that ran out while paused must not stop the next listening)
    playing = value; root.classList.toggle('is-playing', value);
    clearInterval(ticker); ticker = 0; if (value) ticker = setInterval(tick, 250);
    if (!value) { clearTimeout(saveTimer); saveTimer = 0; saveNow(); }
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = value ? 'playing' : 'paused';
    host.onPlayingChange?.(value); paint();
  }
  function tick() {
    if (destroyed) return;
    paint();
    if (playing && Date.now() - lastSaveAt >= SAVE_EVERY_MS) saveNow();
    checkSleep();
  }
  function saveNow(atEnd = false) {
    if (destroyed && !atEnd) return; lastSaveAt = Date.now();
    const ms = Math.round(position()); host.save?.(total > 0 ? ms / total : 0, { locator: 'a:' + ms, page: 1, atEnd: atEnd || ended });
  }
  function seekTo(ms, { play = playing } = {}) {
    const target = clamp(ms, 0, Math.max(0, total - 1)), where = locate(tracks, target);
    ended = false;
    if (where.index === index && !loading && audio.readyState >= 1) { audio.currentTime = where.offsetMs / 1000; if (play && audio.paused) startPlaying(); paint(); saveNow(); }
    else loadTrack(where.index, where.offsetMs, play);
    paint();
  }
  function pausePlayback() { if (loading) loading.play = false; audio.pause(); setPlaying(false); }   // (a file that is still loading would otherwise start by itself when it is ready)
  const togglePlay = () => {
    if (loading) { if (loading.play) pausePlayback(); else loading.play = true; return; }
    if (playing) audio.pause(); else if (!audio.src) loadTrack(index, position() - (starts[index] || 0), true); else { if (ended) seekTo(0, { play: true }); else startPlaying(); }
  };
  const skip = seconds => { seekTo(position() + seconds * 1000); bubble(seconds); };
  const previousChapter = () => { if (chapters.length) seekTo(previousChapterStart(chapters, position())); };
  const nextChapter = () => { const next = nextChapterStart(chapters, position()); if (next !== null) seekTo(next); };

  // ---- speed, volume, skips (kept for next time)
  function remember() { try { host.storage?.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch {} }
  function setSpeed(value) { settings.speed = clamp(Math.round(value * 100) / 100, SPEED_MIN, SPEED_MAX); audio.defaultPlaybackRate = settings.speed; audio.playbackRate = settings.speed; remember(); paint(); }
  function setVolume(value) { settings.volume = clamp(value, 0, 1); audio.volume = settings.volume; remember(); paint(); }
  function toggleMute() { if (settings.volume > 0) { mutedFrom = settings.volume; setVolume(0); } else setVolume(mutedFrom || 1); }

  // ---- the sleep timer
  function setSleep(next) { sleep = next; closePopover(); paint(); }
  function checkSleep() {
    if (!sleep || !playing) return;
    if (sleep.kind === 'minutes' && Date.now() >= sleep.endsAt) { sleep = null; pausePlayback(); host.toast?.('Sleep timer: paused.'); paint(); }
    else if (sleep.kind === 'chapter' && (currentChapter()?.startMs ?? 0) !== sleep.chapterStart) { sleep = null; pausePlayback(); host.toast?.('Sleep timer: paused at the end of the chapter.'); paint(); }
  }
  const sleepLabel = () => {
    if (!sleep) return 'Sleep'; if (sleep.kind === 'chapter') return 'Ch.';
    const left = Math.max(0, Math.round((sleep.endsAt - Date.now()) / 1000)); return left >= 60 ? Math.ceil(left / 60) + 'm' : left + 's';
  };

  // ---- bookmarks
  const bookmarks = () => (host.bookmarks?.() || []).map(item => ({ id: item.id, title: item.text || '', ms: placeOf({ locator: item.locator }, total) })).sort((a, b) => a.ms - b.ms);
  function toggleBookmark() {
    const here = position(), near = bookmarks().find(mark => Math.abs(mark.ms - here) < BOOKMARK_NEAR_MS);
    if (near) { host.removeBookmark(near.id); host.toast?.('Bookmark removed.'); }
    else { const chapter = currentChapter(); host.addBookmark(here, (chapter?.title ? chapter.title + ' - ' : '') + formatClock(here / 1000)); host.toast?.('Bookmark added.'); }
    paint(); if (sheet) renderSheet();
  }

  // ---- what is on the screen
  function build() {
    root.replaceChildren();
    const view = el('div', 'audio-view'); ui.view = view;
    ui.backdrop = el('div', 'audio-backdrop'); ui.backdrop.style.backgroundImage = 'url("' + host.coverUrl + '")';
    const main = el('div', 'audio-main');
    ui.cover = el('div', 'audio-cover'); const image = new Image(); image.alt = ''; image.src = host.coverUrl; image.onerror = () => { image.remove(); ui.cover.classList.add('no-picture'); ui.cover.textContent = (book.title || book.filename || '?').trim().slice(0, 1).toUpperCase(); }; ui.cover.appendChild(image);
    const titles = el('div', 'audio-titles');
    titles.append(text('h2', 'audio-title', book.title || book.filename || 'Audiobook'));
    const by = [book.author && book.author, info.narrators?.length ? 'Narrated by ' + info.narrators.join(', ') : ''].filter(Boolean);
    for (const line of by) titles.appendChild(text('p', 'audio-by', line));
    ui.chapterTitle = text('p', 'audio-chapter', ''); titles.appendChild(ui.chapterTitle);
    // the scrubber over the whole book
    const seek = el('div', 'audio-seek'); ui.elapsed = text('span', 'audio-time', '0:00'); ui.remaining = text('span', 'audio-time', '-0:00');
    const rail = el('div', 'audio-rail'); ui.range = el('input', 'audio-range'); ui.range.type = 'range'; ui.range.min = '0'; ui.range.max = String(Math.max(1, Math.round(total / 1000))); ui.range.step = '1'; ui.range.value = '0'; ui.range.setAttribute('aria-label', 'Position in the Book');
    ui.ticks = el('div', 'audio-ticks'); ui.tip = el('output', 'audio-tip'); ui.tip.hidden = true; rail.append(ui.range, ui.ticks, ui.tip); seek.append(ui.elapsed, rail, ui.remaining);
    // the controls
    const transport = el('div', 'audio-transport');
    ui.prev = button('audio-btn', ICON.prev, 'Previous Chapter', previousChapter); ui.back = skipButton(ICON.back, 'back'); ui.play = button('audio-btn audio-play', ICON.play, 'Play', togglePlay); ui.forward = skipButton(ICON.forward, 'forward'); ui.next = button('audio-btn', ICON.next, 'Next Chapter', nextChapter);
    transport.append(ui.prev, ui.back, ui.play, ui.forward, ui.next);
    const utility = el('div', 'audio-utility');
    ui.speed = utilityButton('speed', '1×', 'Playback Speed', () => popup('speed')); ui.chapters = utilityButton('chapters', 'Chapters', 'Chapters and Bookmarks', () => openSheet()); ui.mark = utilityButton('bookmark', 'Bookmark', 'Add a Bookmark Here (B)', toggleBookmark);
    ui.sleep = utilityButton('sleep', 'Sleep', 'Sleep Timer', () => popup('sleep')); ui.volume = utilityButton('volume', 'Volume', 'Volume (click to mute)', () => popup('volume'));
    utility.append(ui.speed, ui.chapters, ui.mark, ui.sleep, ui.volume);
    ui.error = el('div', 'audio-error'); ui.error.hidden = true;
    ui.bubble = el('span', 'audio-bubble'); ui.bubble.hidden = true;
    main.append(ui.cover, titles, seek, transport, utility, ui.error);
    ui.popover = el('div', 'audio-popover'); ui.popover.hidden = true;
    ui.sheet = el('aside', 'audio-sheet'); ui.sheet.hidden = true;
    view.append(ui.backdrop, main, ui.bubble, ui.popover, ui.sheet); root.appendChild(view);
    for (const chapter of chapters) if (chapter.startMs > 0 && total > 0) { const tick = el('i', 'audio-tick'); tick.style.left = (chapter.startMs / total * 100) + '%'; ui.ticks.appendChild(tick); }
    ui.range.addEventListener('input', () => { dragging = Number(ui.range.value) * 1000; paint(); });
    ui.range.addEventListener('change', () => { const to = Number(ui.range.value) * 1000; dragging = null; seekTo(to); });
    ui.range.addEventListener('pointermove', event => { const box = ui.range.getBoundingClientRect(); if (!box.width) return; const at = clamp((event.clientX - box.left) / box.width, 0, 1) * total, chapter = chapters[chapterAt(chapters, at)]; ui.tip.hidden = false; ui.tip.textContent = formatClock(at / 1000) + (chapter?.title ? ' · ' + chapter.title : ''); ui.tip.style.left = clamp(event.clientX - box.left, 0, box.width) + 'px'; });
    ui.range.addEventListener('pointerleave', () => { ui.tip.hidden = true; });
    ui.prev.hidden = ui.next.hidden = !chapters.length; ui.chapters.querySelector('span').textContent = chapters.length ? 'Chapters' : 'Bookmarks';
    view.addEventListener('pointerdown', event => { if (popover && !event.target.closest('.audio-popover, .audio-utility button')) closePopover(); });
  }
  function button(className, svg, label, onClick) { const node = el('button', className, svg); node.type = 'button'; node.title = label; node.setAttribute('aria-label', label); node.addEventListener('click', onClick); return node; }
  function skipButton(svg, direction) { const node = button('audio-btn audio-skip', svg + '<b></b>', '', () => skip(direction === 'back' ? -settings.skipBack : settings.skipForward)); return node; }
  function utilityButton(icon, label, title, onClick) { const node = button('audio-util', ICON[icon] + '<span></span>', title, onClick); node.querySelector('span').textContent = label; return node; }
  function bubble(seconds) { ui.bubble.textContent = (seconds > 0 ? '+' : '') + seconds + 's'; ui.bubble.hidden = false; ui.bubble.classList.remove('fly'); void ui.bubble.offsetWidth; ui.bubble.classList.add('fly'); clearTimeout(bubble.timer); bubble.timer = setTimeout(() => { ui.bubble.hidden = true; }, 700); }

  function paint() {
    if (destroyed || !ui.view) return;
    const ms = dragging ?? position(), left = Math.max(0, total - ms);
    ui.elapsed.textContent = formatClock(ms / 1000); ui.remaining.textContent = '-' + formatClock(left / 1000);
    if (dragging === null) ui.range.value = String(Math.round(ms / 1000));
    ui.play.innerHTML = playing ? ICON.pause : ICON.play; ui.play.title = ui.play.ariaLabel = playing ? 'Pause' : 'Play';
    const chapter = chapters[chapterAt(chapters, ms)]; ui.chapterTitle.textContent = chapter?.title || (tracks.length > 1 ? 'File ' + (index + 1) + ' of ' + tracks.length : '');
    ui.back.querySelector('b').textContent = settings.skipBack; ui.forward.querySelector('b').textContent = settings.skipForward;
    ui.speed.querySelector('span').textContent = formatSpeed(settings.speed);
    ui.sleep.querySelector('span').textContent = sleepLabel(); ui.sleep.classList.toggle('on', Boolean(sleep));
    ui.volume.innerHTML = (settings.volume === 0 ? ICON.mute : ICON.volume) + '<span>Volume</span>';
    const near = bookmarks().find(mark => Math.abs(mark.ms - ms) < BOOKMARK_NEAR_MS); ui.mark.classList.toggle('on', Boolean(near)); ui.mark.title = ui.mark.ariaLabel = near ? 'Remove This Bookmark (B)' : 'Add a Bookmark Here (B)';
    updateMediaSession();
  }
  // ---- the pop-ups (speed, sleep, volume) and the sheet of chapters and bookmarks
  function popup(kind) {
    if (popover === kind) { closePopover(); return; }
    popover = kind; const box = ui.popover; box.replaceChildren(); box.dataset.kind = kind; box.hidden = false;
    if (kind === 'speed') {
      const row = el('div', 'audio-stepper'); const down = button('audio-step', '−', 'Slower', () => { setSpeed(stepSpeed(settings.speed, -1)); fill(); }), up = button('audio-step', '+', 'Faster', () => { setSpeed(stepSpeed(settings.speed, 1)); fill(); }), now = text('output', 'audio-speed-now', ''); row.append(down, now, up);
      const presets = el('div', 'audio-presets'); for (const value of SPEED_PRESETS) { const preset = text('button', 'audio-preset', formatSpeed(value)); preset.type = 'button'; preset.addEventListener('click', () => { setSpeed(value); fill(); }); presets.appendChild(preset); }
      function fill() { now.textContent = formatSpeed(settings.speed); for (const preset of presets.children) preset.classList.toggle('on', preset.textContent === formatSpeed(settings.speed)); } fill(); box.append(row, presets);
    } else if (kind === 'sleep') {
      for (const minutes of SLEEP_MINUTES) box.appendChild(item(minutes + ' Minutes', () => setSleep({ kind: 'minutes', endsAt: Date.now() + minutes * 60000 })));
      const end = item('End of Chapter', () => setSleep({ kind: 'chapter', chapterStart: currentChapter()?.startMs ?? 0 })); if (!chapters.length) { end.disabled = true; end.title = 'No chapters.'; } box.appendChild(end);
      if (sleep?.kind === 'minutes') box.appendChild(item('+ 15 Minutes', () => setSleep({ kind: 'minutes', endsAt: sleep.endsAt + 15 * 60000 })));
      if (sleep) { const cancel = item('Cancel (' + sleepLabel() + ' left)', () => setSleep(null)); cancel.classList.add('danger'); box.appendChild(cancel); }
    } else if (kind === 'volume') {
      const slider = el('input'); slider.type = 'range'; slider.min = '0'; slider.max = '1'; slider.step = '0.05'; slider.value = String(settings.volume); slider.setAttribute('aria-label', 'Volume'); const level = text('output', 'audio-speed-now', Math.round(settings.volume * 100) + '%');
      slider.addEventListener('input', () => { setVolume(Number(slider.value)); level.textContent = Math.round(settings.volume * 100) + '%'; });
      const mute = item(settings.volume > 0 ? 'Mute' : 'Unmute', () => { toggleMute(); slider.value = String(settings.volume); level.textContent = Math.round(settings.volume * 100) + '%'; mute.textContent = settings.volume > 0 ? 'Mute' : 'Unmute'; });
      box.append(text('h4', '', 'Volume'), slider, level, mute);
      box.appendChild(text('h4', '', 'Skip Back'));
      const back = el('div', 'audio-presets'); for (const value of SKIP_BACK_CHOICES) { const choice = text('button', 'audio-preset' + (value === settings.skipBack ? ' on' : ''), value + ' s'); choice.type = 'button'; choice.addEventListener('click', () => { settings.skipBack = value; remember(); paint(); for (const sibling of back.children) sibling.classList.toggle('on', sibling === choice); }); back.appendChild(choice); } box.appendChild(back);
      box.appendChild(text('h4', '', 'Skip Forward'));
      const fwd = el('div', 'audio-presets'); for (const value of SKIP_FORWARD_CHOICES) { const choice = text('button', 'audio-preset' + (value === settings.skipForward ? ' on' : ''), value + ' s'); choice.type = 'button'; choice.addEventListener('click', () => { settings.skipForward = value; remember(); paint(); for (const sibling of fwd.children) sibling.classList.toggle('on', sibling === choice); }); fwd.appendChild(choice); } box.appendChild(fwd);
    }
    function item(label, onClick) { const node = text('button', 'audio-item', label); node.type = 'button'; node.addEventListener('click', onClick); return node; }
  }
  function closePopover() { popover = null; if (ui.popover) ui.popover.hidden = true; }
  function openSheet() { closePopover(); sheet = sheet || (chapters.length ? 'chapters' : 'bookmarks'); ui.sheet.hidden = false; renderSheet(); }
  function closeSheet() { sheet = null; if (ui.sheet) ui.sheet.hidden = true; }
  function renderSheet() {
    const box = ui.sheet; box.replaceChildren();
    const head = el('div', 'audio-sheet-head'); const tabs = el('div', 'audio-tabs');
    for (const [kind, label] of [['chapters', 'Chapters'], ['bookmarks', 'Bookmarks']]) { const tab = text('button', 'audio-tab' + (sheet === kind ? ' on' : ''), label); tab.type = 'button'; tab.addEventListener('click', () => { sheet = kind; renderSheet(); }); tabs.appendChild(tab); }
    const close = button('audio-sheet-close', '×', 'Close', closeSheet); head.append(tabs, close); box.appendChild(head);
    const list = el('div', 'audio-sheet-list');
    if (sheet === 'chapters') {
      if (!chapters.length) list.appendChild(text('p', 'audio-empty', 'No chapters available.'));
      const here = chapterAt(chapters, position());
      chapters.forEach((chapter, i) => { const end = chapters[i + 1]?.startMs ?? total, row = el('button', 'audio-row' + (i === here ? ' current' : '')); row.type = 'button'; row.append(text('span', 'audio-row-title', chapter.title || 'Chapter ' + (i + 1)), text('span', 'audio-row-time', formatClock(chapter.startMs / 1000) + ' · ' + formatClock((end - chapter.startMs) / 1000))); row.addEventListener('click', () => { seekTo(chapter.startMs); closeSheet(); }); list.appendChild(row); });
    } else {
      const marks = bookmarks(); if (!marks.length) { list.appendChild(text('p', 'audio-empty', 'No bookmarks yet.')); list.appendChild(text('p', 'audio-hint', 'Press the bookmark button (or B) to keep your place.')); }
      for (const mark of marks) { const row = el('div', 'audio-row'); const go = el('button', 'audio-row-go'); go.type = 'button'; go.append(text('span', 'audio-row-title', mark.title || formatClock(mark.ms / 1000)), text('span', 'audio-row-time', formatClock(mark.ms / 1000))); go.addEventListener('click', () => { seekTo(mark.ms); closeSheet(); }); const del = button('audio-row-del', ICON.trash, 'Remove This Bookmark', () => { host.removeBookmark(mark.id); renderSheet(); paint(); }); row.append(go, del); list.appendChild(row); }
    }
    box.appendChild(list);
  }
  function showError(error) {
    if (destroyed || errorShown || !ui.error) return; errorShown = true;
    const message = error?.code === 4 || error?.message ? 'This audio file could not be played.' : 'The audiobook could not be played.';
    ui.error.replaceChildren(text('span', '', message)); const retry = text('button', 'audio-item', 'Try Again'); retry.type = 'button'; retry.addEventListener('click', () => loadTrack(index, position() - (starts[index] || 0), true)); ui.error.appendChild(retry);
    if (index < tracks.length - 1) { const next = text('button', 'audio-item', 'Skip to the Next File'); next.type = 'button'; next.addEventListener('click', () => loadTrack(index + 1, 0, true)); ui.error.appendChild(next); }
    ui.error.hidden = false;
  }
  function hideError() { if (ui.error) ui.error.hidden = true; }

  // ---- the keyboard and the media keys
  function handleKey(event) {
    if (destroyed || event.ctrlKey || event.metaKey || event.altKey) return false;
    if (event.target?.closest?.('input[type="text"],textarea,select,[contenteditable="true"]')) return false;
    const key = event.key;
    if ((key === ' ' || key === 'k' || key === 'K') && !(key === ' ' && event.target?.closest?.('button'))) { togglePlay(); return true; }
    if (key === 'ArrowLeft' || key === 'j' || key === 'J') { skip(-settings.skipBack); return true; }
    if (key === 'ArrowRight' || key === 'l' || key === 'L') { skip(settings.skipForward); return true; }
    if (key === 'ArrowUp') { setVolume(settings.volume + 0.1); return true; }
    if (key === 'ArrowDown') { setVolume(settings.volume - 0.1); return true; }
    if (key === 'n' || key === 'N') { nextChapter(); return true; }
    if (key === 'p' || key === 'P') { previousChapter(); return true; }
    if (key === 'b' || key === 'B') { toggleBookmark(); return true; }
    if (key === '[') { setSpeed(stepSpeed(settings.speed, -1)); return true; }
    if (key === ']') { setSpeed(stepSpeed(settings.speed, 1)); return true; }
    return false;
  }
  let sessionKey = '';
  function updateMediaSession() {
    if (!('mediaSession' in navigator) || destroyed) return;
    const key = (book.title || '') + '|' + (currentChapter()?.title || ''); if (key === sessionKey) return; sessionKey = key;
    try { navigator.mediaSession.metadata = new MediaMetadata({ title: currentChapter()?.title || book.title || 'Audiobook', artist: book.author || '', album: book.title || '', artwork: [{ src: new URL(host.coverUrl, location.href).href, sizes: '512x512' }] }); } catch {}
  }
  function bindMediaSession() {
    if (!('mediaSession' in navigator)) return;
    const set = (name, handler) => { try { navigator.mediaSession.setActionHandler(name, handler); } catch {} };
    set('play', () => { if (!playing) togglePlay(); }); set('pause', () => { if (playing) togglePlay(); }); set('seekbackward', () => skip(-settings.skipBack)); set('seekforward', () => skip(settings.skipForward));
    set('previoustrack', previousChapter); set('nexttrack', nextChapter); set('seekto', details => { if (Number.isFinite(details?.seekTime)) seekTo(details.seekTime * 1000 + 0); });
  }
  function unbindMediaSession() {
    if (!('mediaSession' in navigator)) return;
    for (const name of ['play', 'pause', 'seekbackward', 'seekforward', 'previoustrack', 'nexttrack', 'seekto']) { try { navigator.mediaSession.setActionHandler(name, null); } catch {} }
    try { navigator.mediaSession.metadata = null; navigator.mediaSession.playbackState = 'none'; } catch {}
  }

  // ---- go
  build(); bindMediaSession();
  const start = placeOf(book.progress, total), where = locate(tracks, start >= total - 1000 ? 0 : start);
  loadTrack(where.index, where.offsetMs, false); paint();
  return {
    togglePlay, skip, seekTo, handleKey, setSpeed, toggleBookmark, nextChapter, previousChapter, setSleep,
    isPlaying: () => playing, positionMs: () => position(), totalMs: () => total, state: () => ({ index, playing, speed: settings.speed, volume: settings.volume, sleep, ended, chapters: chapters.length, tracks: tracks.length }),
    // the keys: the pop-up or the sheet that is open gives way first
    closeOverlay() { if (popover) { closePopover(); return true; } if (sheet) { closeSheet(); return true; } return false; },
    // within the last two minutes of the book (the last tenth of a book shorter than twenty minutes)
    nearEnd() { const left = total - position(); return total > 0 && (ended || left <= Math.min(120000, total * 0.1)); },
    flush() { saveNow(); },
    destroy() {
      if (destroyed) return; saveNow(); destroyed = true; clearInterval(ticker); clearTimeout(saveTimer); unbindMediaSession();
      try { audio.pause(); audio.removeAttribute('src'); audio.load(); } catch {}
      root.classList.remove('is-playing'); root.replaceChildren();
    },
  };
}
