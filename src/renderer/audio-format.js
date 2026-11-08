// Audiobooks (1.9.52): what the library and the player both need to say about one: which formats are audio, and how a length of time is written.
export const AUDIO_FORMATS = new Set(['M4B', 'MP3', 'M4A', 'OPUS', 'OGG', 'FLAC']);
export const isAudioFormat = format => AUDIO_FORMATS.has(String(format || '').toUpperCase());

// 75 seconds as "1:15", 3,725 seconds as "1:02:05" (the clock of the player).
export function formatClock(seconds) {
  const total = Math.max(0, Math.floor(Number(seconds) || 0)), h = Math.floor(total / 3600), m = Math.floor(total / 60) % 60, s = total % 60;
  return h ? h + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0') : m + ':' + String(s).padStart(2, '0');
}
// A length of time for a cover: "12h 05m", "45m", "50s".
export function formatSpan(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0)), h = Math.floor(total / 3600), m = Math.floor(total / 60) % 60;
  if (h) return h + 'h ' + String(m).padStart(2, '0') + 'm';
  return m ? m + 'm' : total + 's';
}
// What the cover of an audiobook says where a book has its pages: its length, or what is left of it while it is being listened to.
export function audioLabel(book) {
  const total = Number(book?.audio?.duration) || 0; if (!total) return 'Audiobook';
  const progress = book.progress || {}, left = total * (1 - Math.max(0, Math.min(1, Number(progress.value) || 0)));
  return !progress.read && Number(progress.value) > 0.002 && Number(progress.value) < 0.98 ? formatSpan(left) + ' left' : formatSpan(total);
}
// The place a saved position names ("a:93500", milliseconds from the start of the book), or null.
export function placeOf(progress, totalMs) {
  const match = /^a:(\d+(?:\.\d+)?)$/.exec(String(progress?.locator || ''));
  if (match) return Math.max(0, Math.min(Number(match[1]), totalMs || Infinity));
  const value = Number(progress?.value);
  return Number.isFinite(value) && totalMs > 0 && value > 0 ? Math.min(value * totalMs, totalMs) : 0;
}
