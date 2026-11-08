// The links laid over a PDF page come from two places: the links the PDF carries itself (a publisher's clickable contents, cross-references, web
// addresses) and the contents entries Leaf finds on its own (so that a contents page is clickable in a PDF that has no links). On a contents page
// that has both, every entry would get two rectangles of two sizes, lighting up one on top of the other under the pointer: an entry of Leaf's own
// is left out where the PDF already has a link over the same text, and the publisher's link stands.

// The box of a rectangle given as [x1, y1, x2, y2] in either order.
export const boxOf = rect => ({ left: Math.min(rect[0], rect[2]), top: Math.min(rect[1], rect[3]), right: Math.max(rect[0], rect[2]), bottom: Math.max(rect[1], rect[3]) });

// Whether `box` lies mostly under one of `boxes`: at least `share` of its area (half, by default) is covered by a single one of them. A box of no area
// counts as covered when it lies inside one.
export function coveredBy(box, boxes, share = 0.5) {
  if (!box || !Array.isArray(boxes) || !boxes.length) return false;
  const area = Math.max(0, box.right - box.left) * Math.max(0, box.bottom - box.top);
  for (const other of boxes) {
    if (!other) continue;
    const width = Math.min(box.right, other.right) - Math.max(box.left, other.left), height = Math.min(box.bottom, other.bottom) - Math.max(box.top, other.top);
    if (area === 0) { if (width >= 0 && height >= 0) return true; continue; }
    if (width > 0 && height > 0 && width * height >= area * share) return true;
  }
  return false;
}
