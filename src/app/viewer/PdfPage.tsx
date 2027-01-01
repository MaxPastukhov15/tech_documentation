import { useEffect, useRef } from 'preact/hooks';
import type { PDFDocumentProxy } from '../pdf';
import { pdfjs } from '../pdf';
import { countRender } from '../pdfCache';
import type { PageLink } from '../../parser/types';
import { LinkLayer } from './LinkLayer';

export interface PdfPageProps {
  doc: PDFDocumentProxy;
  pdfPage: number; // 1-based
  scale: number; // device-pixel render scale (canvas pixels per PDF unit)
  highlight?: string[];
  /** Given the first highlighted place instead of it being scrolled to here. */
  onFound?: (el: Element) => void;
  /** The page is on screen with its text, or could not be drawn. */
  onDrawn?: () => void;
  links?: PageLink[];
  onLink?: (l: PageLink) => void;
  /** Off for a picture-only view: no selectable text, no highlight. */
  textLayer?: boolean;
}

export function PdfPage({ doc, pdfPage, scale, highlight, onFound, onDrawn, links, onLink, textLayer: withText = true }: PdfPageProps) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const textBox = useRef<HTMLDivElement>(null);
  const hlKey = highlight ? highlight.join('|') : '';
  const scrolled = useRef(''); // the page and highlight already scrolled to

  useEffect(() => {
    let cancelled = false;
    let renderTask: { cancel(): void; promise: Promise<unknown> } | null = null;
    let textTask: { cancel(): void } | null = null;
    let page: Awaited<ReturnType<PDFDocumentProxy['getPage']>> | null = null;

    (async () => {
      page = await doc.getPage(pdfPage);
      if (cancelled) return;
      const dpr = Math.max(1, window.devicePixelRatio || 1);
      const viewport = page.getViewport({ scale });
      const cssViewport = page.getViewport({ scale: scale / dpr });
      const cv = canvas.current!;
      cv.width = Math.floor(viewport.width);
      cv.height = Math.floor(viewport.height);
      cv.style.width = `${cssViewport.width}px`;
      cv.style.height = `${cssViewport.height}px`;
      const wrap = box.current!;
      wrap.style.width = `${cssViewport.width}px`;
      wrap.style.height = `${cssViewport.height}px`;
      const ctx = cv.getContext('2d');
      if (!ctx) return;
      countRender(doc);
      renderTask = page.render({ canvasContext: ctx, canvas: cv, viewport });
      try {
        await renderTask.promise;
      } catch {
        if (!cancelled) onDrawn?.();
        return;
      }
      if (cancelled) return;
      if (!withText) { onDrawn?.(); return; }
      const tb = textBox.current!;
      tb.textContent = ''; // replaceChildren() is Chrome 86+
      tb.style.setProperty('--total-scale-factor', String(scale / dpr));
      tb.style.setProperty('--scale-round-x', '1px');
      tb.style.setProperty('--scale-round-y', '1px');
      const tl = new pdfjs.TextLayer({
        textContentSource: page.streamTextContent(),
        container: tb,
        viewport: cssViewport,
      });
      textTask = tl;
      try {
        await tl.render();
      } catch {
        if (!cancelled) onDrawn?.();
        return;
      }
      if (cancelled) return;
      onDrawn?.();
      if (!highlight || highlight.length === 0) return;
      let first: Element | null = null;
      tb.querySelectorAll('span').forEach((s) => {
        const t = s.textContent || '';
        if (highlight.some((h) => t.includes(h))) {
          s.classList.add('hl');
          if (!first) first = s;
        }
      });
      if (first && onFound) { onFound(first); return; }
      // once: a re-opened document or a new scale must not throw the reader back
      const target = `${pdfPage}|${hlKey}`;
      if (first && scrolled.current !== target) {
        scrolled.current = target;
        (first as Element).scrollIntoView({ block: 'center', inline: 'center' });
      }
    })().catch(() => {});

    return () => {
      cancelled = true;
      try { renderTask?.cancel(); } catch { /* ignore */ }
      try { textTask?.cancel(); } catch { /* ignore */ }
      const cv = canvas.current;
      if (cv) { cv.width = 0; cv.height = 0; }
      page?.cleanup();
    };
  }, [doc, pdfPage, scale, hlKey, withText]);

  return (
    <div class="pdf-page" ref={box}>
      <canvas ref={canvas} />
      {withText && <div class="textLayer" ref={textBox} />}
      {links && links.length > 0 && onLink && <LinkLayer links={links} onLink={onLink} />}
    </div>
  );
}
