import { openDB, type IDBPDatabase } from 'idb';

/**
 * Stores (DB version 1):
 *  - kv:        out-of-line keys, arbitrary values (active version, notice, lastCheck, ...)
 *  - blobs:     out-of-line keys, Blob values (catalog:pdf, catalog:json, staged:pdf, staged:json)
 *  - bookmarks: keyPath 'id'
 *  - recents:   keyPath 'id'
 *  - ownFiles:  keyPath 'id' (user's own PDF files; Blob in record)
 *  - ownText:   out-of-line keys (extracted text per own file id)
 */
export function openDb(name = 'catalog-viewer'): Promise<IDBPDatabase> {
  return openDB(name, 1, {
    upgrade(db) {
      db.createObjectStore('kv');
      db.createObjectStore('blobs');
      db.createObjectStore('bookmarks', { keyPath: 'id' });
      db.createObjectStore('recents', { keyPath: 'id' });
      db.createObjectStore('ownFiles', { keyPath: 'id' });
      db.createObjectStore('ownText');
    },
  });
}
