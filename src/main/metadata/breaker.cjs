// A source that does not answer is left alone for a while. A catalogue that refuses every request (a robot check, a 403, no connection to it) would otherwise be asked again for every book, and every book
// would wait for its refusal (and for the place in the queue the refused request took). After THRESHOLD answers that failed in a row the source is skipped for half a minute (a break in the connection is over by then); then one book is let through
// to try it again (half open), and a source that answers again is back at once, while one that fails again is skipped for twice as long (up to MAX).
// A pause the site asked for (Retry-After) and a search that was stopped are not failures of the source.
function createBreaker({ now = Date.now, threshold = 3, base = 30 * 1000, max = 20 * 60 * 1000, onOpen = () => {}, onClose = () => {} } = {}) {
  const sources = new Map();
  const of = id => { let source = sources.get(id); if (!source) { source = { failures: 0, openUntil: 0, probing: false, backoff: 0 }; sources.set(id, source); } return source; };
  return {
    // Whether the source is asked now. A source that was skipped and whose time is up is asked by one book at a time (until that answer is in).
    allow(id) {
      const source = of(id);
      if (source.failures < threshold) return true;
      if (now() < source.openUntil || source.probing) return false;
      source.probing = true; return true;
    },
    success(id) { const source = of(id), was = source.failures >= threshold; source.failures = 0; source.openUntil = 0; source.backoff = 0; source.probing = false; if (was) onClose(id); },
    failure(id, reason) {
      const source = of(id), probe = source.probing; source.probing = false;
      if (source.failures >= threshold && !probe && now() < source.openUntil) return;   // (an answer that was already on its way when the source was skipped)
      source.failures++;
      if (source.failures >= threshold) { source.backoff = Math.min(max, source.backoff ? source.backoff * 2 : base); source.openUntil = now() + source.backoff; onOpen(id, reason, source.backoff, source.failures); }
    },
    neutral(id) { of(id).probing = false; },
    isOpen(id) { const source = of(id); return source.failures >= threshold && (now() < source.openUntil || source.probing); },
    reset() { sources.clear(); },
    state() { return [...sources].map(([id, source]) => ({ id, failures: source.failures, openUntil: source.openUntil, probing: source.probing })); },
  };
}

module.exports = { createBreaker };
