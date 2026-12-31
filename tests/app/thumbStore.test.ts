import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vite-plus/test';
import { openDb } from '../../src/app/db';
import { createThumbStore, thumbKey } from '../../src/app/thumbs/thumbStore';

let n = 0;
const freshStore = async () => createThumbStore(await openDb(`thumb-db-${++n}`));
const blob = () => new Blob(['x'], { type: 'image/jpeg' });

describe('thumbStore', () => {
  it('builds keys from doc, pdf hash and page', () => {
    expect(thumbKey('2021', 'aaa', 7)).toBe('2021:aaa:7');
  });

  it('keepOnly drops thumbs of replaced pdf', async () => {
    const store = await freshStore();
    for (const key of ['2021:aaa:1', '2027:old:1', '2027:old:2', '2027:new:1']) await store.put(key, blob());
    await store.keepOnly(['2021:aaa:', '2027:new:']);
    expect(await store.get('2021:aaa:1')).toBeDefined();
    expect(await store.get('2027:new:1')).toBeDefined();
    expect(await store.get('2027:old:1')).toBeUndefined();
    expect(await store.get('2027:old:2')).toBeUndefined();
  });

  it('counts stored thumbs with the given prefixes', async () => {
    const store = await freshStore();
    for (const key of ['2021:aaa:1', '2021:aaa:2', '2027:old:1']) await store.put(key, blob());
    expect(await store.count(['2021:aaa:', '2027:new:'])).toBe(2);
  });
});
