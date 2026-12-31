import type { IDBPDatabase } from 'idb';

/** The pdf hash is part of the key, so thumbs of an unchanged PDF survive a catalog update. */
export const thumbKey = (doc: string, pdfHash: string, pdfPage: number): string => `${doc}:${pdfHash}:${pdfPage}`;

export interface ThumbStore {
  get(key: string): Promise<Blob | undefined>;
  put(key: string, blob: Blob): Promise<void>;
  /** Deletes every thumb whose key starts with none of the prefixes. */
  keepOnly(prefixes: string[]): Promise<void>;
  count(prefixes: string[]): Promise<number>;
}

export function createThumbStore(db: IDBPDatabase): ThumbStore {
  const matches = (key: IDBValidKey, prefixes: string[]) => prefixes.some(p => String(key).startsWith(p));
  return {
    get: key => db.get('thumbs', key),
    put: async (key, blob) => { await db.put('thumbs', blob, key); },
    async keepOnly(prefixes) {
      const tx = db.transaction('thumbs', 'readwrite');
      for (const key of await tx.store.getAllKeys()) {
        if (!matches(key, prefixes)) tx.store.delete(key);
      }
      await tx.done;
    },
    async count(prefixes) {
      return (await db.getAllKeys('thumbs')).filter(k => matches(k, prefixes)).length;
    },
  };
}
