import { loadPdf, type PDFDocumentProxy } from './pdf';

/**
 * Open PDFs shared by the viewer, the preview and the thumbnails.
 * The cache owns them: nobody else calls `destroy` on a document it gave out.
 * It may close one at any time to free memory; whoever still needs it calls `get` again.
 */
export interface PdfCache {
  /** One open document per Blob; the same Blob gets the same Promise until that document is closed. */
  get(blob: Blob): Promise<PDFDocumentProxy>;
  /** Closes the documents whose Blob is not in the list (after a catalog update). */
  retain(blobs: Blob[]): void;
  /** Closes everything: the app went to the background. */
  releaseAll(): void;
  /** Closes the documents that have drawn more than `renders` pages: pdf.js keeps what it parsed for them. */
  releaseHeavy(renders: number): void;
  dispose(): void;
}

const renders = new WeakMap<PDFDocumentProxy, number>();
const closed = new WeakSet<PDFDocumentProxy>();

/** To be called for every page the viewer draws from a document; thumbnails do not count. */
export function countRender(doc: PDFDocumentProxy): void {
  renders.set(doc, (renders.get(doc) ?? 0) + 1);
}

/** Tells a failure caused by the cache closing the document from a broken page. */
export function wasClosed(doc: PDFDocumentProxy): boolean {
  return closed.has(doc);
}

interface Entry { opening: Promise<PDFDocumentProxy>; doc?: PDFDocumentProxy }

export function createPdfCache(open: (blob: Blob) => Promise<PDFDocumentProxy> = loadPdf): PdfCache {
  const entries = new Map<Blob, Entry>();

  const closeIf = (unwanted: (blob: Blob, entry: Entry) => boolean) => {
    for (const [blob, entry] of entries) {
      if (!unwanted(blob, entry)) continue;
      entries.delete(blob);
      entry.opening.then(d => { closed.add(d); return d.loadingTask.destroy(); }).catch(() => {});
    }
  };
  const releaseAll = () => closeIf(() => true);

  return {
    get(blob) {
      const known = entries.get(blob);
      if (known) return known.opening;
      const entry: Entry = { opening: open(blob) };
      entries.set(blob, entry);
      entry.opening.then(
        d => { entry.doc = d; },
        // forget a failure, so that the next call tries again
        () => { if (entries.get(blob) === entry) entries.delete(blob); },
      );
      return entry.opening;
    },
    retain(blobs) {
      const keep = new Set(blobs);
      closeIf(blob => !keep.has(blob));
    },
    releaseAll,
    releaseHeavy(limit) {
      closeIf((_, { doc }) => !!doc && (renders.get(doc) ?? 0) > limit);
    },
    dispose: releaseAll,
  };
}
