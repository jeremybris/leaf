// Find text and redact: the words, phrases and patterns to look for, turned into regular expressions (checked here), and the search itself. The search runs in a worker (redact-search-worker.js) that is stopped when a pattern takes too long,
// so that a pattern that never ends cannot hold the window.
const escapeRegex = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const WORD = '[\\p{L}\\p{N}_]';

// Patterns for the things people want gone: a few common kinds, chosen by a box each.
export const PRESETS = [
  { id: 'email', label: 'Email Addresses', source: '[\\p{L}\\p{N}._%+\\-]+@[\\p{L}\\p{N}.\\-]+\\.\\p{L}{2,}' },
  { id: 'url', label: 'Web Addresses', source: '(?:https?:\\/\\/|www\\.)[^\\s<>"\']+' },
  { id: 'phone', label: 'Phone Numbers', source: '(?<![\\p{N}])(?:\\+\\d{1,3}[ .\\-]?)?(?:\\(\\d{2,4}\\)[ .\\-]?|\\d{2,4}[ .\\-])\\d{3,4}[ .\\-]\\d{3,4}(?![\\p{N}])' },
  { id: 'long-number', label: 'Long Numbers (cards, accounts, identity numbers)', source: '(?<![\\p{N}])\\d(?:[ \\-]?\\d){8,18}(?![\\p{N}])' },
];
export const LIMITS = { terms: 200, termLength: 300, matchesPerPage: 3000 };

// form: { terms (one per line), presets: [ids], matchCase, wholeWord, pattern (each line is a pattern, not a word) } -> { matchers: [{ source, flags }] } or { error }
export function matchersFor(form) {
  const lines = [...new Set(String(form.terms ?? '').split(/\r?\n/).map(line => line.trim()).filter(Boolean))], flags = 'gu' + (form.matchCase ? '' : 'i'), matchers = [];
  if (lines.length > LIMITS.terms) return { error: 'There are too many words to look for (' + LIMITS.terms + ' at most).' };
  for (const line of lines) if (line.length > LIMITS.termLength) return { error: 'A word or pattern is too long (' + LIMITS.termLength + ' letters at most): "' + line.slice(0, 30) + '…".' };
  if (form.pattern) {
    for (const line of lines) {
      let regex; try { regex = new RegExp(line, flags); } catch (error) { return { error: 'The pattern "' + line + '" is not valid (' + String(error?.message || '').replace(/^Invalid regular expression: /, '').slice(0, 100) + ').' }; }
      if (regex.test('')) return { error: 'The pattern "' + line + '" matches nothing at all, so it would cover everything.' };
      matchers.push({ source: line, flags });
    }
  } else if (lines.length) {
    const body = lines.sort((a, b) => b.length - a.length).map(line => line.split(/\s+/).map(escapeRegex).join('\\s+')).join('|');
    matchers.push({ source: form.wholeWord ? '(?<!' + WORD + ')(?:' + body + ')(?!' + WORD + ')' : body, flags });
  }
  for (const id of form.presets || []) {
    const preset = PRESETS.find(item => item.id === id); if (!preset) return { error: 'This kind of text is not known.' };
    matchers.push({ source: preset.source, flags: 'gu' });
  }
  if (!matchers.length) return { error: 'Type the words to cover, or choose a kind of text.' };
  return { matchers };
}

// text, matchers -> sorted, joined [start, end) ranges of every match (at most LIMITS.matchesPerPage)
export function searchRanges(text, matchers) {
  const ranges = [];
  for (const { source, flags } of matchers) {
    const regex = new RegExp(source, flags.includes('g') ? flags : flags + 'g'); let match;
    while ((match = regex.exec(text)) && ranges.length < LIMITS.matchesPerPage) {
      if (!match[0].length) { regex.lastIndex++; continue; }
      ranges.push([match.index, match.index + match[0].length]);
    }
  }
  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const joined = [];
  for (const range of ranges) { const last = joined[joined.length - 1]; if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]); else joined.push([range[0], range[1]]); }
  return joined;
}

// The searcher: the worker when there is one (a pattern that takes more than `timeoutMs` ends the search with an error), else the search done here.
export function createSearcher({ timeoutMs = 8000, makeWorker = typeof Worker === 'function' ? () => new Worker(new URL('./redact-search-worker.js', import.meta.url), { type: 'module' }) : null } = {}) {
  let worker = null, counter = 0;
  const stop = () => { try { worker?.terminate(); } catch {} worker = null; };
  return {
    search(text, matchers) {
      if (!makeWorker) return Promise.resolve(searchRanges(text, matchers));
      return new Promise((resolve, reject) => {
        const id = ++counter; worker = worker || makeWorker();
        const timer = setTimeout(() => { stop(); reject(new Error('Looking for the words took too long. A pattern that is very long or repeats itself can do that: make it shorter or simpler.')); }, timeoutMs);
        worker.onmessage = event => { if (event.data?.id !== id) return; clearTimeout(timer); resolve(event.data.ranges || []); };
        worker.onerror = event => { clearTimeout(timer); stop(); reject(new Error(String(event?.message || 'The search could not run.'))); };
        worker.postMessage({ id, text, matchers });
      });
    },
    close: stop,
  };
}
