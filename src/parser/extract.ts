import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PageText, TextItem } from './types';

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

export async function extractPages(data: Uint8Array): Promise<PageText[]> {
  // Copy: pdf.js transfers/detaches the buffer it is given.
  const task = pdfjs.getDocument({ data: new Uint8Array(data), disableFontFace: true });
  const doc = await task.promise;
  const pages: PageText[] = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      const items: Item[] = [];
      for (const it of content.items) {
        if (!('str' in it) || it.str.trim() === '') continue;
        items.push({ str: it.str, x: it.transform[4], y: it.transform[5] });
      }
      pages.push({
        pdfPage: n,
        lines: groupLines(items),
        items,
        width: page.view[2] - page.view[0],
        height: page.view[3] - page.view[1],
      });
      page.cleanup();
    }
  } finally {
    await task.destroy();
  }
  return pages;
}
