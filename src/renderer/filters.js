// The filters of All Books that are on together. Each filter is { kind, value }: unread, reading, finished, duplicates, favorites and downloaded have no value; format and length have the name of the format or of the length.
// A book is shown when it passes every group of the filters that are on; within a group one filter is enough:
//   status      Unread Books, Currently Reading, Finished (a book is one of the three: two on means "either")
//   duplicates  Duplicates
//   favorites   Favorites
//   downloaded  Downloaded (the books that have a copy saved on this computer)
//   format      the formats that are on (a book has one format: PDF and EPUB on means "either")
//   length      the lengths that are on (likewise)
// With nothing on, every book is shown. Nothing here touches the page: the page keeps the list, and asks these functions what a click does and what a book needs to pass.
export const FILTER_GROUPS = { unread: 'status', reading: 'status', finished: 'status', duplicates: 'duplicates', favorites: 'favorites', downloaded: 'downloaded', format: 'format', length: 'length' };
const HAS_VALUE = new Set(['format', 'length']);
const same = (a, b) => a.kind === b.kind && (a.value ?? null) === (b.value ?? null);

// One filter as it is kept: a known kind, with a value (a text) only where the kind has one; anything else is nothing.
function clean(kind, value, validValue) {
  if (typeof kind !== 'string' || !Object.prototype.hasOwnProperty.call(FILTER_GROUPS, kind)) return null;
  if (!HAS_VALUE.has(kind)) return { kind, value: null };
  return typeof value === 'string' && value && validValue(kind, value) ? { kind, value } : null;
}

export const hasFilter = (filters, kind, value = null) => filters.some(filter => same(filter, { kind, value: HAS_VALUE.has(kind) ? value : null }));
export const hasKind = (filters, kind) => filters.some(filter => filter.kind === kind);

// The filters after a click on one: it is turned on (last), or, when it was on, off. A click on something that is no filter changes nothing.
export function toggleFilter(filters, kind, value = null, validValue = () => true) {
  const wanted = clean(kind, value, validValue); if (!wanted) return filters.slice();
  return filters.some(filter => same(filter, wanted)) ? filters.filter(filter => !same(filter, wanted)) : [...filters, wanted];
}

// What was saved (a list of filters, or the one filter that earlier versions saved, or anything at all) as a list that can be used: no unknown kind, no format or length without a name that exists, no filter twice, "all" is no filter.
export function normalizeFilters(saved, validValue = () => true) {
  const list = Array.isArray(saved) ? saved : saved && typeof saved === 'object' ? [saved] : [], result = [];
  for (const item of list.slice(0, 40)) { const filter = item && typeof item === 'object' ? clean(item.kind, item.value, validValue) : null; if (filter && !result.some(other => same(other, filter))) result.push(filter); }
  return result;
}

// Whether a book passes: `test(filter)` says whether it passes one filter. Every group that has a filter on must be passed by at least one of its filters.
export function matchesFilters(filters, test) {
  const groups = new Map();
  for (const filter of filters) { const group = FILTER_GROUPS[filter.kind]; if (!groups.has(group)) groups.set(group, []); groups.get(group).push(filter); }
  for (const list of groups.values()) if (!list.some(test)) return false;
  return true;
}

// What the chip says: nothing on is "All", one filter is its name, more are counted.
export function describeFilters(filters, labelOf) {
  if (!filters.length) return 'All';
  return filters.length === 1 ? labelOf(filters[0]) : filters.length + ' Filters';
}
// The same, in full, for the tooltip and the screen reader.
export const listFilters = (filters, labelOf) => filters.map(labelOf).join(', ');
