import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { PageLink } from '../../parser/types';
import type { PDFDocumentProxy } from '../pdf';
import type { Slot } from '../book';
import { PdfPage } from './PdfPage';
import { fitScale } from './canvasSize';
import { currentPage, offsets, pageAt, visiblePages } from './ribbon';
import './viewer.css';

/** Pages of the ribbon are numbered from 1: page `i` is `slots[i - 1]`. */
export interface ViewerProps {
  /** The pages of the ribbon, each a page of one of `docs`. */
  slots: Slot[];
  /** Open documents by id; a page whose document is not here yet keeps its place empty. */
  docs: Record<string, PDFDocumentProxy>;
  initialPage: number;
  highlight?: string[];
  /** The path above the page, such as «IVAPER 62 › Импост». */
  header?: ComponentChildren;
  /** Shown after the path, when given. */
  labelOf?: (page: number) => string;
  /** The page in the middle of the screen changed. */
  onPageChange: (page: number) => void;
  onBookmark: () => void;
  linksOf?: (page: number) => PageLink[];
  /** `page` is the page the link was tapped on: several are on screen. */
  onLink?: (l: PageLink, page: number) => void;
  footer?: ComponentChildren;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const TAP_SLOP_PX = 10; // a finger that moved further was dragging, not tapping
const GAP = 8; // between pages, css px
const MAX_PAGES = 4; // canvases alive at once
const MAX_PAGES_ZOOMED = 3; // a zoomed canvas takes up to 64 MB
// a fling faster than this (css px per ms) is not worth drawing: the pages are gone before they appear
const FLING = 2.5;
const FLING_PAUSE_MS = 120;

const sameList = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => v === b[i]);

export function Viewer(props: ViewerProps) {
  const { slots, docs, header, labelOf, highlight } = props;
  const pageCount = slots.length;
  const [initial] = useState(() => Math.min(Math.max(1, props.initialPage), pageCount));
  const [current, setCurrent] = useState(initial);
  const [pages, setPages] = useState([initial]); // those that are drawn
  // the page being opened is drawn first, on its own: its neighbours would only slow it down
  const [alone, setAlone] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [view, setView] = useState({ w: 360, h: 640 });
  const [sizes, setSizes] = useState(() => new Map<number, [number, number]>());
  const guess = useRef<[number, number]>([595, 842]); // for pages not yet measured: the first one measured
  const body = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const zoomRef = useRef(1);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef({ startX: 0, startY: 0, startDist: 0, midX: 0, midY: 0, pinching: false, ratio: 1, moved: false });
  // the point of the ribbon to keep in place when page sizes, zoom or the screen change:
  // `frac` of the height of `page` at `y` px from the top of the screen, `fx` of the width at `x` px
  const anchor = useRef({ page: initial, frac: 0, y: 0, fx: 0.5, x: 180 });
  const ownTop = useRef(-1); // the scrollTop set here, so that its event is not taken for the reader's
  const highlighted = useRef(false);
  const seenTop = useRef(0); // where the ribbon was when last looked at
  const moved = useRef({ top: 0, at: 0 }); // the last scroll of the reader, to tell its speed
  const later = useRef<number | undefined>(undefined);
  const ready = sizes.size > 0;

  const dpr = Math.max(1, window.devicePixelRatio || 1);
  const layout = useMemo(() => {
    const scales: number[] = [];
    const widths: number[] = [];
    const heights: number[] = [];
    let width = view.w;
    for (let p = 1; p <= pageCount; p++) {
      const [w, h] = sizes.get(p) ?? guess.current;
      const scale = fitScale(w, h, view.w, dpr, zoom);
      scales.push(scale);
      widths.push((w * scale) / dpr);
      heights.push((h * scale) / dpr);
      width = Math.max(width, widths[p - 1]);
    }
    // read before the new sizes reach the screen, which may clamp the position
    const at = body.current?.scrollTop ?? 0;
    return { scales, widths, heights, width, tops: offsets(heights, GAP), at };
  }, [sizes, view.w, zoom, pageCount, dpr]);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const applied = useRef({ ...layout, heights: [] as number[] }); // the one on screen; none yet

  const viewHeight = () => body.current?.clientHeight || view.h;
  const draw = (scrollTop: number) => {
    const { tops, heights } = layoutRef.current;
    clearTimeout(later.current);
    later.current = undefined;
    const max = zoomRef.current > 1 ? MAX_PAGES_ZOOMED : MAX_PAGES;
    const next = visiblePages(tops, heights, scrollTop, viewHeight(), max);
    setPages(old => (sameList(old, next) ? old : next));
  };

  const anchorAt = (y: number, { tops, heights }: typeof layout) => {
    const a = anchor.current;
    a.page = pageAt(tops, y);
    a.frac = (y - tops[a.page - 1]) / heights[a.page - 1];
    a.y = 0;
  };

  const onScroll = () => {
    const el = body.current;
    if (!el || !ready) return;
    const { tops, heights, width } = layoutRef.current;
    const a = anchor.current;
    a.x = el.clientWidth / 2;
    a.fx = (el.scrollLeft + a.x) / width;
    const y = el.scrollTop;
    seenTop.current = y;
    if (Math.abs(y - ownTop.current) < 1) return;
    ownTop.current = -1;
    highlighted.current = true; // the reader has moved on
    setAlone(false);
    anchorAt(y, layoutRef.current);
    setCurrent(currentPage(tops, heights, y, viewHeight()));
    const now = performance.now();
    const fling = Math.abs(y - moved.current.top) > FLING * (now - moved.current.at);
    moved.current = { top: y, at: now };
    clearTimeout(later.current);
    later.current = undefined;
    if (fling) later.current = window.setTimeout(drawWhenStill, FLING_PAUSE_MS, y);
    else draw(y);
  };
  // on a busy page the timer may come before the next scroll event: look where the ribbon really is
  const drawWhenStill = (seen: number) => {
    const y = body.current?.scrollTop ?? seen;
    if (Math.abs(y - seen) < 1) draw(y);
    else later.current = window.setTimeout(drawWhenStill, FLING_PAUSE_MS, y);
  };
  useEffect(() => () => clearTimeout(later.current), []);

  // before the paint: the page on screen must not be seen jumping
  useLayoutEffect(() => {
    const el = body.current;
    const previous = applied.current;
    applied.current = layout;
    if (!el || !ready) return;
    const { tops, heights, width } = layout;
    const a = anchor.current;
    // the reader may have scrolled on, the event still on its way: keep the place they are at now.
    // Not on the first layout: there is nothing of theirs to keep yet.
    const now = layout === previous ? el.scrollTop : layout.at;
    const movedOn = previous.heights.length > 0 && seenTop.current >= 0 && Math.abs(now - seenTop.current) >= 1;
    if (movedOn) {
      anchorAt(now, previous);
      a.x = el.clientWidth / 2;
      a.fx = (el.scrollLeft + a.x) / previous.width;
      highlighted.current = true;
      setAlone(false);
    }
    const top = Math.max(0, tops[a.page - 1] + a.frac * heights[a.page - 1] - a.y);
    const left = Math.max(0, a.fx * width - a.x);
    // a write stops the momentum of a scroll on iOS: only when something has to be corrected
    if (Math.abs(top - el.scrollTop) >= 1) {
      el.scrollTop = top;
      ownTop.current = el.scrollTop;
      moved.current = { top: el.scrollTop, at: 0 }; // a jump made here is not a fling
    }
    if (Math.abs(left - el.scrollLeft) >= 1) el.scrollLeft = left;
    seenTop.current = el.scrollTop;
    // another page may be in the middle: after a pinch, or when the reader has moved on
    if (movedOn || a.y !== 0) setCurrent(currentPage(tops, heights, el.scrollTop, viewHeight()));
    if (later.current === undefined) draw(el.scrollTop); // a fling draws when it pauses
  }, [layout, view.h]);

  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth || 360;
      const h = el.clientHeight || 640;
      setView(v => (v.w === w && v.h === h ? v : { w, h }));
    };
    measure();
    // the width also changes when a scrollbar appears, the height when the return button does
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(el);
    window.addEventListener('resize', measure);
    // two fingers zoom the ribbon: the browser must not scroll it with them
    const onTouchMove = (e: TouchEvent) => { if (e.touches.length > 1) e.preventDefault(); };
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
      el.removeEventListener('touchmove', onTouchMove);
    };
  }, []);

  // sizes of the pages about to be drawn; a re-opened document gives the same ones
  useEffect(() => {
    for (const p of pages) {
      const slot = slots[p - 1];
      const doc = slot && docs[slot.doc];
      if (sizes.has(p) || !doc) continue;
      // not dropped when the reader moves on: the page has this size whenever it is reached again
      doc.getPage(slot.pdfPage).then(page => {
        const v = page.getViewport({ scale: 1 });
        setSizes(old => {
          if (old.has(p)) return old;
          if (old.size === 0) guess.current = [v.width, v.height];
          return new Map(old).set(p, [v.width, v.height]);
        });
      }).catch(() => {});
    }
  }, [docs, slots, pages]);

  useEffect(() => { props.onPageChange(current); }, [current]);

  const onFound = (el: Element) => {
    if (highlighted.current) return;
    highlighted.current = true;
    el.scrollIntoView({ block: 'center', inline: 'center' });
    onScroll();
  };

  const dist = () => {
    const [a, b] = [...pointers.current.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  const onDown = (e: PointerEvent) => {
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (pointers.current.size === 1) {
      g.startX = e.clientX; g.startY = e.clientY; g.pinching = false; g.ratio = 1; g.moved = false;
    } else if (pointers.current.size === 2) {
      g.pinching = true; g.startDist = dist(); g.moved = true;
      const [a, b] = [...pointers.current.values()];
      const box = body.current!.getBoundingClientRect();
      g.midX = (a.x + b.x) / 2 - box.left;
      g.midY = (a.y + b.y) / 2 - box.top;
      if (inner.current) {
        inner.current.style.transformOrigin = `${body.current!.scrollLeft + g.midX}px ${body.current!.scrollTop + g.midY}px`;
      }
    }
  };
  const onMove = (e: PointerEvent) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (Math.hypot(e.clientX - g.startX, e.clientY - g.startY) > TAP_SLOP_PX) g.moved = true;
    if (g.pinching && pointers.current.size >= 2 && g.startDist > 0) {
      const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoomRef.current * (dist() / g.startDist)));
      g.ratio = z / zoomRef.current;
      // live preview via CSS transform; real re-render happens when the gesture ends
      if (inner.current) inner.current.style.transform = `scale(${g.ratio})`;
    }
  };
  const endPinch = () => {
    const g = gesture.current;
    if (inner.current) inner.current.style.transform = '';
    g.pinching = false; g.startDist = 0; g.ratio = 1;
  };
  const onCancel = (e: PointerEvent) => {
    // the browser took the gesture over (native scrolling): no zoom commit
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2 && gesture.current.pinching) endPinch();
  };
  const onUp = (e: PointerEvent) => {
    const g = gesture.current;
    pointers.current.delete(e.pointerId);
    if (!g.pinching || pointers.current.size >= 2) return;
    const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoomRef.current * g.ratio));
    const el = body.current;
    endPinch();
    pointers.current.clear();
    if (!el || !ready || z === zoomRef.current) return;
    const { tops, heights, width } = layoutRef.current;
    const y = el.scrollTop + g.midY;
    const page = pageAt(tops, y);
    anchor.current = {
      page, frac: (y - tops[page - 1]) / heights[page - 1], y: g.midY,
      fx: (el.scrollLeft + g.midX) / width, x: g.midX,
    };
    highlighted.current = true;
    seenTop.current = el.scrollTop;
    zoomRef.current = z;
    setZoom(z);
    setAlone(false);
  };
  // the click that follows a drag or a pinch is not a tap
  const follow = (l: PageLink, page: number) => {
    if (!gesture.current.moved) props.onLink?.(l, page);
  };
  const label = labelOf?.(current) ?? '';
  const drawn = new Set(!ready ? [] : alone ? pages.filter(p => p === initial) : pages);

  return (
    <div class="viewer">
      <div class="viewer-bar">
        <span class="path">{header}{header && label ? ' › ' : ''}{label}</span>
        <button aria-label="В закладки" onClick={props.onBookmark}>★</button>
      </div>
      <div
        class={zoom > 1 ? 'viewer-body zoomed' : 'viewer-body'}
        ref={body}
        onScroll={onScroll}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onCancel}
      >
        <div ref={inner} style={{ width: `${layout.width}px` }}>
          {ready && layout.heights.map((h, i) => {
            const p = i + 1;
            const doc = docs[slots[i].doc];
            return (
              <div
                key={p}
                class={p === current ? 'viewer-slot cur' : 'viewer-slot'}
                style={{ width: `${layout.widths[i]}px`, height: `${h}px` }}
              >
                {drawn.has(p) && sizes.has(p) && doc && (
                  <PdfPage doc={doc} pdfPage={slots[i].pdfPage} scale={layout.scales[i]}
                    highlight={p === initial ? highlight : undefined} onFound={onFound}
                    onDrawn={p === initial ? () => setAlone(false) : undefined}
                    links={props.linksOf?.(p)} onLink={l => follow(l, p)} />
                )}
              </div>
            );
          })}
        </div>
      </div>
      {props.footer}
    </div>
  );
}
