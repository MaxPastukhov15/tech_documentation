import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { PageLink } from '../../parser/types';
import type { PDFDocumentProxy } from '../pdf';
import { PdfPage } from './PdfPage';
import { fitScale } from './canvasSize';
import './viewer.css';

export interface ViewerProps {
  doc: PDFDocumentProxy;
  pageCount: number;
  initialPage: number;
  highlight?: string[];
  header?: string;
  /** Short mark of the document, shown next to the path. */
  tag?: string;
  labelOf: (pdfPage: number) => string;
  onPageChange: (pdfPage: number) => void;
  onBookmark: () => void;
  linksOf?: (pdfPage: number) => PageLink[];
  onLink?: (l: PageLink) => void;
  footer?: ComponentChildren;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 4;
const SWIPE_PX = 60;
const TAP_SLOP_PX = 10; // a finger that moved further was dragging, not tapping

export function Viewer(props: ViewerProps) {
  const { doc, pageCount, header, tag, labelOf, highlight } = props;
  const [page, setPage] = useState(Math.min(Math.max(1, props.initialPage), pageCount));
  const [zoom, setZoom] = useState(1);
  const [pageSize, setPageSize] = useState<[number, number]>([595, 842]);
  const [cssW, setCssW] = useState(360);
  const body = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const zoomRef = useRef(1);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef({ startX: 0, startY: 0, startDist: 0, pinching: false, ratio: 1, moved: false });

  useEffect(() => {
    const el = body.current;
    if (!el) return;
    setCssW(el.clientWidth || 360);
    const onResize = () => setCssW(el.clientWidth || 360);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    let alive = true;
    doc.getPage(page).then((p) => {
      if (!alive) return;
      const v = p.getViewport({ scale: 1 });
      setPageSize([v.width, v.height]);
    }).catch(() => {});
    return () => { alive = false; };
  }, [doc, page]);

  // by page only: a re-opened document must not throw the reader back to the top
  useEffect(() => {
    props.onPageChange(page);
    if (body.current) { body.current.scrollTop = 0; body.current.scrollLeft = 0; }
  }, [page]);

  const go = (p: number) => {
    if (p < 1 || p > pageCount) return;
    zoomRef.current = 1;
    setZoom(1);
    setPage(p);
  };

  const dpr = Math.max(1, window.devicePixelRatio || 1);
  const scale = fitScale(pageSize[0], pageSize[1], cssW, dpr, zoom);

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
    }
  };
  const onMove = (e: PointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    if (Math.hypot(e.clientX - g.startX, e.clientY - g.startY) > TAP_SLOP_PX) g.moved = true;
    if (!g.pinching && pointers.current.size === 1 && body.current) {
      // touch-action: none disables native scrolling, so scroll manually:
      // zoomed = free pan; zoom 1 = vertical only (horizontal is the page swipe, handled in onUp)
      if (zoomRef.current > 1) body.current.scrollLeft -= e.clientX - prev.x;
      body.current.scrollTop -= e.clientY - prev.y;
    }
    if (g.pinching && pointers.current.size >= 2 && g.startDist > 0) {
      const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoomRef.current * (dist() / g.startDist)));
      // live preview via CSS transform; real re-render happens when the gesture ends
      if (inner.current) {
        inner.current.style.transformOrigin = '0 0';
        inner.current.style.transform = `scale(${z / zoomRef.current})`;
      }
      g.ratio = z / zoomRef.current;
    }
  };
  const onCancel = (e: PointerEvent) => {
    // browser aborted the gesture: drop it, no page change / zoom commit
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2 && gesture.current.pinching) {
      if (inner.current) inner.current.style.transform = '';
      gesture.current.pinching = false; gesture.current.startDist = 0; gesture.current.ratio = 1;
    }
  };
  const onUp = (e: PointerEvent) => {
    const g = gesture.current;
    const wasPinch = g.pinching;
    const p = pointers.current.get(e.pointerId);
    pointers.current.delete(e.pointerId);
    if (wasPinch) {
      if (pointers.current.size < 2 && g.startDist > 0) {
        const z = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoomRef.current * g.ratio));
        if (inner.current) inner.current.style.transform = '';
        zoomRef.current = z;
        setZoom(z);
        g.pinching = false; g.startDist = 0;
        pointers.current.clear();
      }
      return;
    }
    if (p && zoomRef.current === 1) {
      const dx = e.clientX - g.startX;
      const dy = e.clientY - g.startY;
      if (Math.abs(dx) > SWIPE_PX && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? page + 1 : page - 1);
    }
  };
  // the click that follows a drag or a pinch is not a tap
  const follow = (l: PageLink) => {
    if (!gesture.current.moved) props.onLink?.(l);
  };
  const label = labelOf(page);
  const path = header ? `${header} › ${label}` : label;
  const slots: number[] = [];
  for (let p = page - 1; p <= page + 1; p++) if (p >= 1 && p <= pageCount) slots.push(p);

  return (
    <div class="viewer">
      <div class="viewer-bar">
        <span class="path">{path}</span>
        {tag && <b class="badge">{tag}</b>}
        <button aria-label="В закладки" onClick={props.onBookmark}>★</button>
      </div>
      <div
        class="viewer-body"
        ref={body}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onCancel}
      >
        <div ref={inner}>
          {slots.map((p) => (
            <div key={p} class={p === page ? 'viewer-slot cur' : 'viewer-slot'}>
              <PdfPage doc={doc} pdfPage={p} scale={scale} highlight={p === props.initialPage ? highlight : undefined}
                links={props.linksOf?.(p)} onLink={follow} />
            </div>
          ))}
        </div>
      </div>
      {props.footer}
      <div class="viewer-nav">
        <button aria-label="Назад" disabled={page <= 1} onClick={() => go(page - 1)}>‹</button>
        <span>{label}</span>
        <button aria-label="Вперёд" disabled={page >= pageCount} onClick={() => go(page + 1)}>›</button>
      </div>
    </div>
  );
}
