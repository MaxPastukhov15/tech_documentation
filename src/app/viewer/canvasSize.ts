export const MAX_SIDE = 4096;
export const MAX_AREA = 16e6;

/** Render scale: fit page width to cssW*dpr*zoom, clamped so canvas side <= 4096 and area <= 16e6. */
export function fitScale(pageW: number, pageH: number, cssW: number, dpr: number, zoom: number): number {
  const wanted = (cssW * dpr * zoom) / pageW;
  const bySide = MAX_SIDE / Math.max(pageW, pageH);
  const byArea = Math.sqrt(MAX_AREA / (pageW * pageH));
  return Math.min(wanted, bySide, byArea);
}
