import type { IDBPDatabase } from 'idb';
import { openPdfText } from '../parser/extract';
import type { OwnPageText } from './search';

/*
 * Storage: ownText key = file id, value = Array<{ pdfPage, text }> (one record per file,
 * written once after all pages are extracted, so a half-indexed file never appears).
 */
interface StoredPage { pdfPage: number; text: string }

const tick = () => new Promise<void>(r => setTimeout(r, 0));

export async function indexOwnFile(
  db: IDBPDatabase, id: string, onProgress?: (done: number, total: number) => void,
): Promise<void> {
  const rec = (await db.get('ownFiles', id)) as { blob: Blob } | undefined;
  if (!rec) throw new Error('Файл не найден');
  const pdf = await openPdfText(new Uint8Array(await rec.blob.arrayBuffer()));
  try {
    const pages: StoredPage[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      pages.push({ pdfPage: n, text: await pdf.pageText(n) });
      onProgress?.(n, pdf.numPages);
      await tick();
    }
    // File may have been removed while indexing: do not leave orphan text.
    if (await db.getKey('ownFiles', id)) await db.put('ownText', pages, id);
  } finally {
    await pdf.destroy();
  }
}

export async function loadOwnText(db: IDBPDatabase): Promise<OwnPageText[]> {
  const files = (await db.getAll('ownFiles')) as { id: string; name: string }[];
  const out: OwnPageText[] = [];
  for (const f of files) {
    const pages = (await db.get('ownText', f.id)) as StoredPage[] | undefined;
    if (!pages) continue;
    for (const p of pages) out.push({ fileId: f.id, fileName: f.name, pdfPage: p.pdfPage, text: p.text });
  }
  return out;
}
