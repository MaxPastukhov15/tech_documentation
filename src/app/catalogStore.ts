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
  /** The single-PDF app's catalog is still stored: the new one is not installed yet. */
  hasLegacyCatalog(): Promise<boolean>;
}

/*
 * Keys. kv: 'active' (version string), 'notice' (publishedAt ISO), 'lastCheck' (ISO).
 * blobs: 'catalog:json' and 'pdf:<hash>'. 'staged:*' keys are leftovers of older app versions.
 * Only PDFs whose hash is not stored yet are downloaded ('catalog:pdf' of the single-PDF app
 * counts if its content matches). Downloads are checked in memory and written once, so the
 * storage never holds two copies. The switch is one readwrite transaction over kv+blobs:
 * new PDFs are written, PDFs outside the new set and 'catalog:pdf' are deleted, kv is updated.
 */
const ACTIVE_JSON = 'catalog:json';
const OLD_PDF = 'catalog:pdf';
const pdfKey = (hash: string) => `pdf:${hash}`;

/** The same short hash the catalog build gives a PDF. Throws where it cannot be computed (not https). */
async function shortHash(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest, 0, 6), b => b.toString(16).padStart(2, '0')).join('');
}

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
      let missing = manifest.pdfs.filter(p => !stored.has(pdfKey(p.hash)));
      // the single-PDF app's file may be one of the new ones: no need to download it again
      let reused: { hash: string; blob: Blob } | undefined;
      try {
        const old = (await db.get('blobs', OLD_PDF)) as Blob | undefined;
        if (old && missing.some(p => p.bytes === old.size)) {
          const bytes = await old.arrayBuffer();
          const hash = await shortHash(bytes);
          if (missing.some(p => p.bytes === old.size && p.hash === hash)) {
            // a copy in memory: WebKit may fail to store a Blob it has read from IndexedDB
            reused = { hash, blob: new Blob([bytes], { type: old.type }) };
            missing = missing.filter(p => p.hash !== hash);
          }
        }
      } catch {
        // the old file is only a shortcut: download instead
      }
      const [jsonBlob, ...pdfBlobs] = await Promise.all(
        [manifest.catalogFile, ...missing.map(p => p.file)].map(file => download(baseUrl, fetchFn, file)),
      );
      if (missing.some((p, i) => pdfBlobs[i].size !== p.bytes)) throw new Error('pdf size mismatch');
      const parsed = JSON.parse(await jsonBlob.text()) as CatalogData;
      if (parsed.version !== manifest.version) throw new Error('catalog version mismatch');
      const keep = new Set(manifest.pdfs.map(p => pdfKey(p.hash)));
      if (!parsed.documents?.every(d => keep.has(pdfKey(d.pdfHash)))) throw new Error('catalog and manifest disagree');

      const tx = db.transaction(['kv', 'blobs'], 'readwrite');
      const blobs = tx.objectStore('blobs');
      for (const key of (await blobs.getAllKeys()) as string[]) {
        if (key === OLD_PDF || (key.startsWith('pdf:') && !keep.has(key))) blobs.delete(key);
      }
      blobs.put(jsonBlob, ACTIVE_JSON);
      if (reused) blobs.put(reused.blob, pdfKey(reused.hash));
      missing.forEach((p, i) => blobs.put(pdfBlobs[i], pdfKey(p.hash)));
      tx.objectStore('kv').put(manifest.version, 'active');
      if (active !== undefined) tx.objectStore('kv').put(manifest.publishedAt, 'notice');
      await tx.done;
      return 'updated';
    } catch (e) {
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
    async hasLegacyCatalog() {
      return (await db.getKey('blobs', OLD_PDF)) !== undefined;
    },
    async lastCheck() {
      return ((await db.get('kv', 'lastCheck')) as string | undefined) ?? null;
    },
  };
}
