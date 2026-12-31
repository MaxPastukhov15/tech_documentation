import type { IDBPDatabase } from 'idb';
import type { CatalogData } from '../parser/types';
import { openPdfText } from '../parser/extract';
import { LEGACY_DOC } from './labels';

export { LEGACY_DOC };

export type Target =
  /** `doc` is absent in records saved before there were several documents: LEGACY_DOC. */
  | { source: 'catalog'; doc?: string; articleId?: string; printed?: string; pdfPage: number }
  | { source: 'own'; fileId: string; pdfPage: number };
/** For own files `doc` is the file id. */
export type Resolved = { ok: true; doc: string; pdfPage: number } | { ok: false; reason: 'missing' };

export interface Bookmark { id: string; title: string; target: Target; at: number }
export interface Recent { id: string; title: string; target: Target; at: number }
export interface OwnFileInfo { id: string; name: string; size: number; addedAt: number; pages: number; hasText: boolean }

export interface UserStore {
  addBookmark(t: Target, title: string): Promise<void>;
  removeBookmark(id: string): Promise<void>;
  listBookmarks(): Promise<Bookmark[]>;
  pushRecent(t: Target, title: string): Promise<void>;
  listRecents(): Promise<Recent[]>;
  addOwnFile(file: File): Promise<{ id: string; pages: number; hasText: boolean }>;
  listOwnFiles(): Promise<OwnFileInfo[]>;
  removeOwnFile(id: string): Promise<void>;
  /** Returns the stored Blob, or null if the file does not exist. */
  getOwnFile(id: string): Promise<Blob | null>;
}

const MAX_RECENTS = 20;

export function targetKey(t: Target): string {
  if (t.source === 'own') return `own:${t.fileId}:${t.pdfPage}`;
  const prefix = t.doc && t.doc !== LEGACY_DOC ? `catalog:${t.doc}` : 'catalog';
  if (t.articleId) return `${prefix}:a:${t.articleId}`;
  if (t.printed) return `${prefix}:p:${t.printed}`;
  return `${prefix}:pg:${t.pdfPage}`;
}

export function resolveTarget(
  t: Target, catalog: CatalogData | null, ownFileIds: ReadonlySet<string>,
): Resolved {
  const missing: Resolved = { ok: false, reason: 'missing' };
  if (t.source === 'own') {
    return ownFileIds.has(t.fileId) ? { ok: true, doc: t.fileId, pdfPage: t.pdfPage } : missing;
  }
  const doc = t.doc ?? LEGACY_DOC;
  const info = catalog?.documents.find(d => d.id === doc);
  if (!catalog || !info) return missing;
  const found = (pdfPage: number | undefined): Resolved =>
    pdfPage === undefined ? missing : { ok: true, doc, pdfPage };
  if (t.articleId) {
    const article = catalog.articles.find(x => x.id === t.articleId);
    return found(article?.locations.find(l => l.doc === doc)?.pdfPage);
  }
  if (t.printed) return found(info.pages.find(x => x.printed === t.printed)?.pdfPage);
  return found(t.pdfPage >= 1 && t.pdfPage <= info.pages.length ? t.pdfPage : undefined);
}

/** Next `at` for a store: above every stored value, so order survives reloads and clock steps back. */
async function nextAt(store: { getAll(): Promise<unknown[]> }): Promise<number> {
  const all = (await store.getAll()) as { at: number }[];
  let max = 0;
  for (const r of all) if (r.at > max) max = r.at;
  return Math.max(Date.now(), max + 1);
}

export function createUserStore(db: IDBPDatabase): UserStore {
  return {
    async addBookmark(t, title) {
      const tx = db.transaction('bookmarks', 'readwrite');
      const at = await nextAt(tx.store);
      await tx.store.put({ id: targetKey(t), title, target: t, at });
      await tx.done;
    },
    async removeBookmark(id) {
      await db.delete('bookmarks', id);
    },
    async listBookmarks() {
      const all = (await db.getAll('bookmarks')) as Bookmark[];
      return all.sort((a, b) => b.at - a.at);
    },
    async pushRecent(t, title) {
      const tx = db.transaction('recents', 'readwrite');
      const at = await nextAt(tx.store);
      await tx.store.put({ id: targetKey(t), title, target: t, at });
      const all = ((await tx.store.getAll()) as Recent[]).sort((a, b) => b.at - a.at);
      for (const r of all.slice(MAX_RECENTS)) await tx.store.delete(r.id);
      await tx.done;
    },
    async listRecents() {
      const all = (await db.getAll('recents')) as Recent[];
      return all.sort((a, b) => b.at - a.at).slice(0, MAX_RECENTS);
    },
    async addOwnFile(file) {
      let pages = 0;
      let hasText = false;
      let buf: ArrayBuffer;
      try {
        buf = await file.arrayBuffer();
        const pdf = await openPdfText(new Uint8Array(buf));
        try {
          pages = pdf.numPages;
          for (let n = 1; n <= pages && !hasText; n++) hasText = (await pdf.pageText(n)).trim() !== '';
        } finally {
          await pdf.destroy();
        }
      } catch {
        throw new Error('Не удалось открыть PDF');
      }
      for (let attempt = 0; ; attempt++) {
        const id = Date.now().toString(36) + Math.random().toString(36).slice(2);
        try {
          // add (not put): never overwrite an existing own file.
          await db.add('ownFiles', { id, name: file.name, size: file.size, addedAt: Date.now(), pages, hasText, blob: file });
          return { id, pages, hasText };
        } catch (e) {
          if (attempt >= 2 || (e as { name?: string }).name !== 'ConstraintError') throw e;
        }
      }
    },
    async listOwnFiles() {
      const all = (await db.getAll('ownFiles')) as (OwnFileInfo & { blob?: Blob })[];
      return all
        .map(({ blob: _blob, ...info }) => info)
        .sort((a, b) => b.addedAt - a.addedAt);
    },
    async removeOwnFile(id) {
      const tx = db.transaction(['ownFiles', 'ownText'], 'readwrite');
      tx.objectStore('ownFiles').delete(id);
      tx.objectStore('ownText').delete(id);
      await tx.done;
    },
    async getOwnFile(id) {
      const rec = (await db.get('ownFiles', id)) as { blob: Blob } | undefined;
      return rec ? rec.blob : null;
    },
  };
}
