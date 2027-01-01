/** Geometry of the vertical ribbon of pages. Pages are numbered from 1; arrays are indexed from 0. */

/** Top of every page in the ribbon. */
export function offsets(heights: number[], gap: number): number[] {
  const tops: number[] = [];
  let y = 0;
  for (const h of heights) { tops.push(y); y += h + gap; }
  return tops;
}

/** The page at height `y` of the ribbon; the gap under a page belongs to it. */
export function pageAt(tops: number[], y: number): number {
  let lo = 0;
  let hi = tops.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (tops[mid] <= y) lo = mid; else hi = mid - 1;
  }
  return lo + 1;
}

/** The page in the middle of the screen; at an end of the ribbon, the page at that end. */
export function currentPage(tops: number[], heights: number[], scrollTop: number, viewH: number): number {
  if (scrollTop <= 0) return 1;
  const n = tops.length;
  if (scrollTop + viewH >= tops[n - 1] + heights[n - 1] - 1) return n;
  return pageAt(tops, scrollTop + viewH / 2);
}

/** Pages to draw: those on screen and one on each side, at most `max`, the farthest dropped first. */
export function visiblePages(tops: number[], heights: number[], scrollTop: number, viewH: number, max: number): number[] {
  let first = pageAt(tops, scrollTop);
  // the screen may begin in the gap under a page
  if (first < tops.length && tops[first - 1] + heights[first - 1] <= scrollTop) first++;
  let last = Math.max(first, pageAt(tops, scrollTop + viewH - 1));
  first = Math.max(1, first - 1);
  last = Math.min(tops.length, last + 1);
  const middle = scrollTop + viewH / 2;
  const away = (p: number) => Math.max(tops[p - 1] - middle, middle - tops[p - 1] - heights[p - 1], 0);
  while (last - first + 1 > max) {
    if (away(first) >= away(last)) first++; else last--;
  }
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}
