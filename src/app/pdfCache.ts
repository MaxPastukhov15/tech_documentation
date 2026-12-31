import { loadPdf, type PDFDocumentProxy } from './pdf';

/**
 * Open PDFs shared by the viewer, the preview and the thumbnails.
 * The cache owns them: nobody else calls `destroy` on a document it gave out.
 */
export interface PdfCache {
  /** One open document per Blob; the same Blob gets the same Promise. */
  get(blob: Blob): Promise<PDFDocumentProxy>;
  /** Closes the documents whose Blob is not in the list (after a catalog update). */
  retain(blobs: Blob[]): void;
  dispose(): void;
}

export function createPdfCache(open: (blob: Blob) => Promise<PDFDocumentProxy> = loadPdf): PdfCache {
  const docs = new Map<Blob, Promise<PDFDocumentProxy>>();

  const retain = (blobs: Blob[]) => {
    const keep = new Set(blobs);
    for (const [blob, doc] of docs) {
      if (keep.has(blob)) continue;
      docs.delete(blob);
      doc.then(d => d.loadingTask.destroy()).catch(() => {});
    }
  };

  return {
    get(blob) {
      let doc = docs.get(blob);
      if (!doc) {
        const opening = open(blob);
        docs.set(blob, (doc = opening));
        // forget a failure, so that the next call tries again
        opening.catch(() => { if (docs.get(blob) === opening) docs.delete(blob); });
      }
      return doc;
    },
    retain,
    dispose: () => retain([]),
  };
}
