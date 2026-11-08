// The worker of Find text and redact: looks for the matches of the patterns in the text of one page (redact-search.js), so that a pattern that never ends can be stopped by ending the worker.
import { searchRanges } from './redact-search.js';
self.onmessage = event => {
  const { id, text, matchers } = event.data || {};
  try { self.postMessage({ id, ranges: searchRanges(String(text || ''), matchers || []) }); } catch (error) { self.postMessage({ id, ranges: [], error: String(error?.message || error) }); }
};
