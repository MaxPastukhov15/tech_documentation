import 'fake-indexeddb/auto';
import { describe, it, expect, vi } from 'vite-plus/test';
import { openDB } from 'idb';
import { openDb } from '../../src/app/db';

describe('openDb', () => {
  it('closes itself so that a newer version can upgrade', async () => {
    await openDb('db-blocking');
    const blocked = vi.fn();
    const next = await openDB('db-blocking', 3, { blocked });
    expect(next.version).toBe(3);
    next.close();
  });

  it('reports that an older open tab blocks the upgrade', async () => {
    const old = await openDB('db-blocked', 1, {
      upgrade(db) {
        for (const s of ['kv', 'blobs', 'ownText']) db.createObjectStore(s);
      },
    });
    const onBlocked = vi.fn();
    const opening = openDb('db-blocked', onBlocked);
    await vi.waitFor(() => expect(onBlocked).toHaveBeenCalled());
    old.close();
    expect((await opening).version).toBe(2);
  });
});
