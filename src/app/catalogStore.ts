import type { IDBPDatabase } from 'idb';
import type { CatalogData, Manifest } from '../parser/types';

export type UpdateResult = 'updated' | 'up-to-date' | 'failed' | 'offline';

export interface CatalogStore {
  /** `pdfs` is keyed by document id. */
  current(): Promise<{ catalog: CatalogData; pdfs: Record<string, Blob> } | null>;
  checkForUpdate(baseUrl: string, fetchFn?: typeof fetch): Promise<UpdateResult>;
  pendingNotice(): Promise<string | null>;
  ackNotice(): Promise<void>;
  lastCheck(): Promise<string | null>;
}

/*
 * Keys. kv: 'active' (version string), 'notice' (publishedAt ISO), 'lastCheck' (ISO).
 * blobs: active 'catalog:json' and 'pdf:<hash>'; staged downloads 'staged:json' / 'staged:pdf:<hash>'.
 * Only PDFs whose hash is not stored yet are downloaded. The switch is one readwrite
 * transaction over kv+blobs: new PDFs are written, PDFs outside the new set (and the
 * single-PDF app's 'catalog:pdf') are deleted, staged keys are deleted, kv is updated.
 */
const ACTIVE_JSON = 'catalog:json';
const OLD_PDF = 'catalog:pdf';
const STAGED_JSON = 'staged:json';
const pdfKey = (hash: string) => `pdf:${hash}`;
const stagedPdfKey = (hash: string) => `staged:pdf:${hash}`;

function joinUrl(base: string, path: string): string {
  return base.replace(/\/+$/, '') + '/' + path.replace(/^\/+/, '');
}

function formatNotice(publishedAt: string): string {
  const d = new Date(publishedAt);
  const p = (n: number) => String(n).padStart(2, '0');
  return `Каталог обновлён до версии от ${p(d.getUTCDate())}.${p(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`;
}

export function createCatalogStore(db: IDBPDatabase): CatalogStore {
  let inFlight: Promise<UpdateResult> | null = null;

  async function blobKeys(): Promise<string[]> {
    return (await db.getAllKeys('blobs')) as string[];
  }

  async function clearStaged() {
    const tx = db.transaction('blobs', 'readwrite');
    for (const key of (await tx.store.getAllKeys()) as string[]) {
      if (key.startsWith('staged:')) tx.store.delete(key);
    }
    await tx.done;
  }

  /** null if nothing is installed, a PDF is missing or the JSON is from the single-PDF app. */
  async function current(): Promise<{ catalog: CatalogData; pdfs: Record<string, Blob> } | null> {
    // Read everything in one transaction so a concurrent switch cannot mix two versions.
    const tx = db.transaction('blobs');
    const [keys, values] = await Promise.all([tx.store.getAllKeys(), tx.store.getAll()]);
    const blobs = new Map(keys.map((k, i) => [k as string, values[i] as Blob]));
    const jsonBlob = blobs.get(ACTIVE_JSON);
    if (!jsonBlob) return null;
    const catalog = JSON.parse(await jsonBlob.text()) as CatalogData;
    if (!Array.isArray(catalog.documents)) return null;
    const pdfs: Record<string, Blob> = {};
    for (const doc of catalog.documents) {
      const pdf = blobs.get(pdfKey(doc.pdfHash));
      if (!pdf) return null;
      pdfs[doc.id] = pdf;
    }
    return { catalog, pdfs };
  }

  async function download(baseUrl: string, fetchFn: typeof fetch, file: string): Promise<Blob> {
    const res = await fetchFn(joinUrl(baseUrl, 'data/' + file));
    if (!res.ok) throw new Error('download failed');
    return res.blob();
  }

  async function run(baseUrl: string, fetchFn: typeof fetch): Promise<UpdateResult> {
    try {
      await clearStaged();
      const res = await fetchFn(joinUrl(baseUrl, 'data/manifest.json'), { cache: 'no-store' });
      await db.put('kv', new Date().toISOString(), 'lastCheck');
      if (!res.ok) return 'failed';
      const manifest = (await res.json()) as Manifest;
      if (!Array.isArray(manifest.pdfs)) return 'failed';
      const active = (await db.get('kv', 'active')) as string | undefined;
      if (manifest.version === active && (await current())) return 'up-to-date';

      const stored = new Set(await blobKeys());
      const missing = manifest.pdfs.filter(p => !stored.has(pdfKey(p.hash)));
      const [jsonBlob, ...pdfBlobs] = await Promise.all(
        [manifest.catalogFile, ...missing.map(p => p.file)].map(file => download(baseUrl, fetchFn, file)),
      );
      const stage = db.transaction('blobs', 'readwrite');
      stage.store.put(jsonBlob, STAGED_JSON);
      missing.forEach((p, i) => stage.store.put(pdfBlobs[i], stagedPdfKey(p.hash)));
      await stage.done;

      if (missing.some((p, i) => pdfBlobs[i].size !== p.bytes)) throw new Error('pdf size mismatch');
      const parsed = JSON.parse(await jsonBlob.text()) as CatalogData;
      if (parsed.version !== manifest.version) throw new Error('catalog version mismatch');
      const keep = new Set(manifest.pdfs.map(p => pdfKey(p.hash)));
      if (!parsed.documents?.every(d => keep.has(pdfKey(d.pdfHash)))) throw new Error('catalog and manifest disagree');

      const tx = db.transaction(['kv', 'blobs'], 'readwrite');
      const blobs = tx.objectStore('blobs');
      for (const key of (await blobs.getAllKeys()) as string[]) {
        if (key === OLD_PDF || key.startsWith('staged:') || (key.startsWith('pdf:') && !keep.has(key))) blobs.delete(key);
      }
      blobs.put(jsonBlob, ACTIVE_JSON);
      missing.forEach((p, i) => blobs.put(pdfBlobs[i], pdfKey(p.hash)));
      tx.objectStore('kv').put(manifest.version, 'active');
      if (active !== undefined) tx.objectStore('kv').put(manifest.publishedAt, 'notice');
      await tx.done;
      return 'updated';
    } catch (e) {
      try { await clearStaged(); } catch { /* ignore */ }
      return e instanceof TypeError ? 'offline' : 'failed';
    }
  }

  return {
    current,
    checkForUpdate(baseUrl, fetchFn = (...a) => fetch(...a)) {
      if (!inFlight) inFlight = run(baseUrl, fetchFn).finally(() => { inFlight = null; });
      return inFlight;
    },
    async pendingNotice() {
      const at = (await db.get('kv', 'notice')) as string | undefined;
      return at ? formatNotice(at) : null;
    },
    async ackNotice() {
      await db.delete('kv', 'notice');
    },
    async lastCheck() {
      return ((await db.get('kv', 'lastCheck')) as string | undefined) ?? null;
    },
  };
}
