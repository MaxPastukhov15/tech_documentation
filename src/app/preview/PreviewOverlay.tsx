import { createContext, type ComponentChildren } from 'preact';
import { useContext, useEffect, useRef, useState } from 'preact/hooks';
import type { PDFDocumentProxy } from '../pdf';
import type { PdfCache } from '../pdfCache';
import { watchVisibility } from '../visibility';
import { PdfPage } from '../viewer/PdfPage';
import { fitScale } from '../viewer/canvasSize';
import '../viewer/viewer.css';
import { useLongPress } from './useLongPress';
import { nextState, replaceEntry } from '../router';
import { holdThumbs, ThumbContext } from '../thumbs/Thumb';

export interface PreviewTarget { doc: string; pdfPage: number; href: string }

export const PreviewContext = createContext<(t: PreviewTarget) => void>(() => {});

/** A row that opens its page on a tap and shows it large on a long press. */
export function PreviewLink({ doc, pdfPage, href, children, ...rest }:
  PreviewTarget & { class: string; children: ComponentChildren }) {
  const open = useContext(PreviewContext);
  const press = useLongPress(() => open({ doc, pdfPage, href }));
  return <a {...rest} href={href} draggable={false} {...press}>{children}</a>;
}

interface OverlayProps {
  /** null while the PDF is being opened */
  doc: PDFDocumentProxy | null;
  pdfPage: number;
  href: string;
  onClose: () => void;
  error?: string;
}

export function PreviewOverlay({ doc, pdfPage, href, onClose, error }: OverlayProps) {
  const [scale, setScale] = useState(0);
  // the finger that opened the preview is still down: its release must not count
  const armed = useRef(false);

  useEffect(() => {
    if (!doc) return;
    let alive = true;
    doc.getPage(pdfPage).then(p => {
      if (!alive) return;
      const v = p.getViewport({ scale: 1 });
      // the whole page on screen, with room around it to tap and close
      const width = Math.min(window.innerWidth - 32, (window.innerHeight - 128) * v.width / v.height);
      setScale(fitScale(v.width, v.height, width, Math.max(1, window.devicePixelRatio || 1), 1));
    }).catch(() => {});
    return () => { alive = false; };
  }, [doc, pdfPage]);

  return (
    <div
      class="preview" role="dialog" aria-label="Предпросмотр страницы"
      onPointerDown={() => { armed.current = true; }}
      onContextMenu={e => e.preventDefault()}
      onClick={e => {
        if (!armed.current) return;
        if ((e.target as Element).closest('.preview-page')) replaceEntry(href);
        else onClose();
      }}
    >
      <button class="preview-close" aria-label="Закрыть превью" onClick={e => { e.stopPropagation(); onClose(); }}>✕</button>
      <div class="preview-page" role="link" aria-label="Открыть страницу">
        {error
          ? <p>{error}</p>
          : doc && scale ? <PdfPage doc={doc} pdfPage={pdfPage} scale={scale} textLayer={false} /> : <p>Открываем…</p>}
      </div>
    </div>
  );
}

/** Gets the PDF for the one preview that can be open; it stays open in the cache. */
function PreviewHost({ blob, pdfCache, target, onClose }:
  { blob?: Blob; pdfCache: PdfCache; target: PreviewTarget; onClose: () => void }) {
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState('');
  const thumbs = useContext(ThumbContext);
  useEffect(() => (thumbs ? holdThumbs(thumbs) : undefined), [thumbs]);

  useEffect(() => {
    let alive = true;
    let latest = 0;
    const load = () => {
      const attempt = ++latest;
      (async () => {
        if (!blob) throw new Error('no file');
        const d = await pdfCache.get(blob);
        if (alive && attempt === latest) { setDoc(d); setError(''); }
      })().catch(() => { if (alive && attempt === latest) setError('Не удалось открыть файл'); });
    };
    load();
    const unwatch = watchVisibility(load); // closed in the background: get a fresh one
    return () => { alive = false; unwatch(); };
  }, [blob]);

  return <PreviewOverlay doc={doc} pdfPage={target.pdfPage} href={target.href} onClose={onClose} error={error} />;
}

/** `nav` counts navigations: any of them closes the preview. */
export function PreviewProvider({ pdfs, pdfCache, nav, children }:
  { pdfs?: Record<string, Blob>; pdfCache: PdfCache; nav: number; children: ComponentChildren }) {
  const [target, setTarget] = useState<PreviewTarget | null>(null);
  const [open] = useState(() => (t: PreviewTarget) => {
    // an entry of its own, so the system "Back" closes the preview and stays on the list
    // the list stays right behind: the page opened from the preview replaces this entry
    history.pushState(nextState(history.state, { preview: true, prev: location.hash }), '');
    setTarget(t);
  });
  useEffect(() => { setTarget(null); }, [nav]);
  useEffect(() => {
    const onPop = () => setTarget(null);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const close = () => {
    setTarget(null);
    if ((history.state as { preview?: boolean } | null)?.preview) history.back();
  };

  return (
    <PreviewContext.Provider value={open}>
      {children}
      {target && <PreviewHost blob={pdfs?.[target.doc]} pdfCache={pdfCache} target={target} onClose={close} />}
    </PreviewContext.Provider>
  );
}
