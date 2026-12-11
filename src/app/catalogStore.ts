import type { IDBPDatabase } from 'idb';
import type { CatalogData, Manifest } from '../parser/types';

export type UpdateResult = 'updated' | 'up-to-date' | 'failed' | 'offline';

export interface CatalogStore {
  current(): Promise<{ catalog: CatalogData; pdf: Blob } | null>;
  checkForUpdate(baseUrl: string, fetchFn?: typeof fetch): Promise<UpdateResult>;
  pendingNotice(): Promise<string | null>;
  ackNotice(): Promise<void>;
  lastCheck(): Promise<string | null>;
}

/*
 * Keys. kv: 'active' (version string), 'notice' (publishedAt ISO), 'lastCheck' (ISO).
 * blobs: active 'catalog:json' / 'catalog:pdf'; staged downloads 'staged:json' / 'staged:pdf'.
 * The switch is one readwrite transaction over kv+blobs: staged blobs overwrite the
 * active keys (dropping the old ones), staged keys are deleted, kv is updated.
 */
const ACTIVE_PDF = 'catalog:pdf';
const ACTIVE_JSON = 'catalog:json';
const STAGED_PDF = 'staged:pdf';
const STAGED_JSON = 'staged:json';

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

  async function clearStaged() {
    const tx = db.transaction('blobs', 'readwrite');
    tx.store.delete(STAGED_PDF);
    tx.store.delete(STAGED_JSON);
    await tx.done;
  }

  async function run(baseUrl: string, fetchFn: typeof fetch): Promise<UpdateResult> {
    try {
      await clearStaged();
      const res = await fetchFn(joinUrl(baseUrl, 'data/manifest.json'), { cache: 'no-store' });
      await db.put('kv', new Date().toISOString(), 'lastCheck');
      if (!res.ok) return 'failed';
      const manifest = (await res.json()) as Manifest;
      const active = (await db.get('kv', 'active')) as string | undefined;
      if (manifest.version === active) return 'up-to-date';

      const [jsonRes, pdfRes] = await Promise.all([
        fetchFn(joinUrl(baseUrl, 'data/' + manifest.catalogFile)),
        fetchFn(joinUrl(baseUrl, 'data/' + manifest.pdfFile)),
      ]);
      if (!jsonRes.ok || !pdfRes.ok) throw new Error('download failed');
      const jsonBlob = await jsonRes.blob();
      const pdfBlob = await pdfRes.blob();
      const stage = db.transaction('blobs', 'readwrite');
      stage.store.put(jsonBlob, STAGED_JSON);
      stage.store.put(pdfBlob, STAGED_PDF);
      await stage.done;

      if (pdfBlob.size !== manifest.pdfBytes) throw new Error('pdf size mismatch');
      const parsed = JSON.parse(await jsonBlob.text()) as CatalogData;
      if (parsed.version !== manifest.version) throw new Error('catalog version mismatch');

      const tx = db.transaction(['kv', 'blobs'], 'readwrite');
      tx.objectStore('blobs').put(jsonBlob, ACTIVE_JSON);
      tx.objectStore('blobs').put(pdfBlob, ACTIVE_PDF);
      tx.objectStore('blobs').delete(STAGED_JSON);
      tx.objectStore('blobs').delete(STAGED_PDF);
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
    async current() {
      const jsonBlob = (await db.get('blobs', ACTIVE_JSON)) as Blob | undefined;
      const pdf = (await db.get('blobs', ACTIVE_PDF)) as Blob | undefined;
      if (!jsonBlob || !pdf) return null;
      return { catalog: JSON.parse(await jsonBlob.text()) as CatalogData, pdf };
    },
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
