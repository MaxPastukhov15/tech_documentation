import type { CatalogData } from '../../parser/types';
import { loadPdf, type PDFDocumentProxy } from '../pdf';
import { renderThumb } from './renderThumb';
import { createThumbQueue } from './thumbQueue';
import { thumbKey, type ThumbStore } from './thumbStore';

export interface ThumbService {
  /** Object URL of the thumb, or null while there is none. */
  url(doc: string, pdfPage: number): string | null;
  want(doc: string, pdfPage: number, visible: boolean): void;
  progress(): { done: number; total: number };
  pause(): void;
  resume(): void;
  subscribe(cb: () => void): () => void;
  /** Stops the queue, closes the PDFs and revokes the URLs. */
  dispose(): void;
}

const whenIdle = (cb: () => void) => {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(() => cb());
  else setTimeout(cb, 200); // iOS Safari
};

const nextFrame = (cb: () => void) => {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => cb());
  else setTimeout(cb, 16);
};

/** One service per installed catalog: it queues every page of every document. */
export function createThumbService({
  catalog, pdfs, store, load = loadPdf, render = renderThumb, idle = whenIdle, gapMs = 150, frame = nextFrame,
}: {
  catalog: CatalogData;
  pdfs: Record<string, Blob>;
  store: ThumbStore;
  load?: (blob: Blob) => Promise<PDFDocumentProxy>;
  render?: (doc: PDFDocumentProxy, pdfPage: number) => Promise<Blob>;
  idle?: (cb: () => void) => void;
  gapMs?: number;
  frame?: (cb: () => void) => void;
}): ThumbService {
  const pages = new Map<string, { doc: string; pdfPage: number }>();
  const hashes: Record<string, string> = {};
  for (const d of catalog.documents) {
    hashes[d.id] = d.pdfHash;
    for (const p of d.pages) pages.set(thumbKey(d.id, d.pdfHash, p.pdfPage), { doc: d.id, pdfPage: p.pdfPage });
  }
  const keyOf = (doc: string, pdfPage: number) => thumbKey(doc, hashes[doc] ?? '', pdfPage);

  const urls = new Map<string, string>();
  const listeners = new Set<() => void>();
  const open = new Map<string, Promise<PDFDocumentProxy>>();
  let disposed = false;
  let announcing = false;

  // at startup thumbs arrive one by one: tell the UI once per frame
  const notify = () => {
    if (announcing) return;
    announcing = true;
    frame(() => {
      announcing = false;
      listeners.forEach(cb => cb());
    });
  };

  const openDoc = (doc: string) => {
    let pdf = open.get(doc);
    if (!pdf) {
      pdf = load(pdfs[doc]);
      open.set(doc, pdf);
      pdf.catch(() => open.delete(doc));
    }
    return pdf;
  };

  const queue = createThumbQueue({
    store, idle, gapMs,
    async render(key) {
      // dispose() may have run while the queue was reading the store: opening now would leak
      if (disposed) throw new Error('disposed');
      const { doc, pdfPage } = pages.get(key)!;
      const pdf = await openDoc(doc);
      if (disposed) throw new Error('disposed');
      return render(pdf, pdfPage);
    },
  });

  /** Reads a stored thumb; does not wait for the queue, which may be paused. */
  async function show(key: string) {
    if (urls.has(key)) return;
    const blob = await store.get(key);
    if (!blob || disposed || urls.has(key)) return;
    urls.set(key, URL.createObjectURL(blob));
    notify();
  }
  queue.onReady(key => { show(key).catch(() => {}); });

  store.keepOnly(catalog.documents.map(d => thumbKey(d.id, d.pdfHash, 0).slice(0, -1)))
    .catch(() => {})
    .then(() => {
      if (!disposed) for (const key of pages.keys()) queue.want(key, false);
    });

  return {
    url: (doc, pdfPage) => urls.get(keyOf(doc, pdfPage)) ?? null,
    want(doc, pdfPage, visible) {
      const key = keyOf(doc, pdfPage);
      if (disposed || !pages.has(key) || urls.has(key)) return;
      show(key).catch(() => {});
      queue.want(key, visible);
    },
    progress: () => ({ done: urls.size, total: pages.size }),
    pause: () => queue.pause(),
    resume() { if (!disposed) queue.resume(); },
    subscribe(cb) {
      listeners.add(cb);
      return () => { listeners.delete(cb); };
    },
    dispose() {
      disposed = true;
      queue.pause();
      listeners.clear();
      for (const pdf of open.values()) pdf.then(d => d.loadingTask.destroy()).catch(() => {});
      open.clear();
      urls.forEach(u => URL.revokeObjectURL(u));
      urls.clear();
    },
  };
}
