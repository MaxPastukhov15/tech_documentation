import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PageText, PdfLinkAnnot, Rect, TextItem } from './types';

type Item = TextItem;

const Y_TOLERANCE = 2;

function groupLines(items: Item[]): string[] {
  const sorted = [...items].sort((a, b) => b.y - a.y);
  const rows: { y: number; items: Item[] }[] = [];
  for (const it of sorted) {
    const row = rows.find(r => Math.abs(r.y - it.y) <= Y_TOLERANCE);
    if (row) row.items.push(it);
    else rows.push({ y: it.y, items: [it] });
  }
  return rows
    .map(r =>
      r.items
        .sort((a, b) => a.x - b.x)
        .map(i => i.str)
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter(l => l.length > 0);
}

export interface OpenedPdf {
  numPages: number;
  /** Text of one page (1-based), lines joined by a space. */
  pageText(n: number): Promise<string>;
  destroy(): Promise<void>;
}

/** Opens a PDF for page-by-page text extraction. Rejects if the file cannot be opened. */
export async function openPdfText(data: Uint8Array): Promise<OpenedPdf> {
  // Copy: pdf.js transfers/detaches the buffer it is given.
  const task = pdfjs.getDocument({ data: new Uint8Array(data), disableFontFace: true, verbosity: 0 });
  let doc;
  try {
    doc = await task.promise;
  } catch (e) {
    await task.destroy().catch(() => undefined);
    throw e;
  }
  return {
    numPages: doc.numPages,
    async pageText(n) {
      const page = await doc.getPage(n);
      try {
        const content = await page.getTextContent();
        const items: Item[] = [];
        for (const it of content.items) {
          if (!('str' in it) || it.str.trim() === '') continue;
          items.push({ str: it.str, x: it.transform[4], y: it.transform[5] });
        }
        return groupLines(items).join(' ');
      } finally {
        page.cleanup();
      }
    },
    async destroy() {
      await task.destroy();
    },
  };
}

type PdfDocument = Awaited<ReturnType<typeof pdfjs.getDocument>['promise']>;

/** 1-based target page of a link destination, or null if it cannot be resolved inside the document. */
async function destPage(doc: PdfDocument, dest: unknown): Promise<number | null> {
  try {
    const explicit = typeof dest === 'string' ? await doc.getDestination(dest) : dest;
    if (!Array.isArray(explicit)) return null;
    return (await doc.getPageIndex(explicit[0])) + 1;
  } catch {
    return null;
  }
}

export async function extractPages(data: Uint8Array): Promise<{ pages: PageText[]; links: PdfLinkAnnot[] }> {
  // Copy: pdf.js transfers/detaches the buffer it is given.
  const task = pdfjs.getDocument({ data: new Uint8Array(data), disableFontFace: true });
  const doc = await task.promise;
  const pages: PageText[] = [];
  const links: PdfLinkAnnot[] = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      const items: Item[] = [];
      for (const it of content.items) {
        if (!('str' in it) || it.str.trim() === '') continue;
        items.push({ str: it.str, x: it.transform[4], y: it.transform[5], w: it.width, h: it.height });
      }
      const [x0, y0, x1, y1] = page.view;
      const width = x1 - x0;
      const height = y1 - y0;
      pages.push({ pdfPage: n, lines: groupLines(items), items, width, height });
      for (const a of await page.getAnnotations()) {
        if (a.subtype !== 'Link' || !a.dest) continue;
        const destPdfPage = await destPage(doc, a.dest);
        if (destPdfPage === null) continue;
        // PDF user space has its origin at the bottom left.
        const [ax, ay, bx, by] = a.rect;
        const rect: Rect = [(ax - x0) / width, (y1 - by) / height, (bx - x0) / width, (y1 - ay) / height];
        links.push({ pdfPage: n, rect, destPdfPage });
      }
      page.cleanup();
    }
  } finally {
    await task.destroy();
  }
  return { pages, links };
}
