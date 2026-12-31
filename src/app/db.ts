import { openDB, type IDBPDatabase } from 'idb';

/**
 * Stores (DB version 2):
 *  - kv:        out-of-line keys, arbitrary values (active version, notice, lastCheck, ...)
 *  - blobs:     out-of-line keys, Blob values (see catalogStore.ts for the keys)
 *  - bookmarks: keyPath 'id'
 *  - recents:   keyPath 'id'
 *  - ownFiles:  keyPath 'id' (user's own PDF files; Blob in record)
 *  - ownText:   out-of-line keys (extracted text per own file id)
 *  - thumbs:    out-of-line keys (page preview images); added in version 2
 */
/** `onBlocked`: an older version of the app, open elsewhere, holds the upgrade back. */
export function openDb(name = 'catalog-viewer', onBlocked?: () => void): Promise<IDBPDatabase> {
  const opening: Promise<IDBPDatabase> = openDB(name, 2, {
    blocked: () => onBlocked?.(),
    // a newer version wants to upgrade: let it
    blocking: () => { opening.then(db => db.close()); },
    upgrade(db, oldVersion) {
      if (oldVersion < 1) {
        db.createObjectStore('kv');
        db.createObjectStore('blobs');
        db.createObjectStore('bookmarks', { keyPath: 'id' });
        db.createObjectStore('recents', { keyPath: 'id' });
        db.createObjectStore('ownFiles', { keyPath: 'id' });
        db.createObjectStore('ownText');
      }
      if (oldVersion < 2) db.createObjectStore('thumbs');
    },
  });
  return opening;
}
