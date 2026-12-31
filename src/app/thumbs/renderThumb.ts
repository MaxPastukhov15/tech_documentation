import type { PDFDocumentProxy } from '../pdf';
import { countRender } from '../pdfCache';

const MAX_WIDTH = 320;

/** The only part of thumbnails that needs a real canvas. */
export async function renderThumb(doc: PDFDocumentProxy, pdfPage: number, cssWidth = 160): Promise<Blob> {
  const page = await doc.getPage(pdfPage);
  const canvas = document.createElement('canvas');
  try {
    const width = Math.min(MAX_WIDTH, cssWidth * (window.devicePixelRatio || 1));
    const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    countRender(doc);
    await page.render({ canvasContext: canvas.getContext('2d')!, canvas, viewport }).promise;
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(b => (b ? resolve(b) : reject(new Error('toBlob failed'))), 'image/jpeg', 0.7);
    });
  } finally {
    canvas.width = 0; // frees the pixel memory right away (iOS)
    page.cleanup();
  }
}
