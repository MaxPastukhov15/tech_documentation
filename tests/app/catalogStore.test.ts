import 'fake-indexeddb/auto';
import { describe, it, expect } from 'vite-plus/test';
import { openDb } from '../../src/app/db';
import { createCatalogStore } from '../../src/app/catalogStore';

let n = 0;
const freshStore = async () => {
  const db = await openDb(`test-db-${++n}`);
  return { db, store: createCatalogStore(db) };
};

function makeServer(version: string, publishedAt: string, opts: { truncate?: boolean } = {}) {
  const pdfBytes = new Uint8Array(100).fill(7);
  const catalog = { version, publishedAt, pdfFile: `catalog-${version}.pdf`, layout: 'generic', pages: [], articles: [], tree: [] };
  const manifest = { version, publishedAt, catalogFile: `catalog-${version}.json`, pdfFile: `catalog-${version}.pdf`, pdfBytes: 100 };
  const calls: string[] = [];
  const fetchFn = (async (url: string) => {
    calls.push(url);
    if (url.endsWith('data/manifest.json')) return new Response(JSON.stringify(manifest));
    if (url.endsWith(manifest.catalogFile)) return new Response(JSON.stringify(catalog));
    if (url.endsWith(manifest.pdfFile)) return new Response(opts.truncate ? pdfBytes.slice(0, 40) : pdfBytes);
    return new Response('', { status: 404 });
  }) as unknown as typeof fetch;
  return { fetchFn, calls };
}

describe('catalogStore', () => {
  it('first install: updated, current present, no notice', async () => {
    const { store } = await freshStore();
    expect(await store.current()).toBeNull();
    const s = makeServer('v1', '2027-01-01T00:00:00Z');
    expect(await store.checkForUpdate('/app/', s.fetchFn)).toBe('updated');
    const cur = await store.current();
    expect(cur?.catalog.version).toBe('v1');
    expect(cur?.pdf.size).toBe(100);
    expect(await store.pendingNotice()).toBeNull();
    expect(await store.lastCheck()).not.toBeNull();
    expect(s.calls[0]).toBe('/app/data/manifest.json');
  });

  it('second version sets notice until acked', async () => {
    const { store } = await freshStore();
    await store.checkForUpdate('/', makeServer('v1', '2027-01-01T00:00:00Z').fetchFn);
    expect(await store.checkForUpdate('/', makeServer('v2', '2027-03-15T10:00:00Z').fetchFn)).toBe('updated');
    expect((await store.current())?.catalog.version).toBe('v2');
    expect(await store.pendingNotice()).toBe('Каталог обновлён до версии от 15.03.2027');
    await store.ackNotice();
    expect(await store.pendingNotice()).toBeNull();
  });

  it('keeps old version when download is truncated', async () => {
    const { db, store } = await freshStore();
    await store.checkForUpdate('/', makeServer('v1', '2027-01-01T00:00:00Z').fetchFn);
    const r = await store.checkForUpdate('/', makeServer('v2', '2027-03-15T10:00:00Z', { truncate: true }).fetchFn);
    expect(r).toBe('failed');
    expect((await store.current())?.catalog.version).toBe('v1');
    const keys = (await db.getAllKeys('blobs')) as string[];
    expect(keys.filter((k) => k.startsWith('staged:'))).toEqual([]);
    // next successful network attempt starts the download from scratch
    expect(await store.checkForUpdate('/', makeServer('v2', '2027-03-15T10:00:00Z').fetchFn)).toBe('updated');
    expect((await store.current())?.catalog.version).toBe('v2');
  });

  it('clears stale staged blobs at the start of a check', async () => {
    const { db, store } = await freshStore();
    await store.checkForUpdate('/', makeServer('v1', '2027-01-01T00:00:00Z').fetchFn);
    await db.put('blobs', new Blob(['x']), 'staged:pdf');
    expect(await store.checkForUpdate('/', makeServer('v1', '2027-01-01T00:00:00Z').fetchFn)).toBe('up-to-date');
    const keys = (await db.getAllKeys('blobs')) as string[];
    expect(keys.filter((k) => k.startsWith('staged:'))).toEqual([]);
  });

  it('offline on TypeError keeps version and lastCheck', async () => {
    const { store } = await freshStore();
    await store.checkForUpdate('/', makeServer('v1', '2027-01-01T00:00:00Z').fetchFn);
    const before = await store.lastCheck();
    const r = await store.checkForUpdate('/', (async () => { throw new TypeError('fail'); }) as unknown as typeof fetch);
    expect(r).toBe('offline');
    expect((await store.current())?.catalog.version).toBe('v1');
    expect(await store.lastCheck()).toBe(before);
  });

  it('non-OK manifest is failed but records lastCheck', async () => {
    const { store } = await freshStore();
    const r = await store.checkForUpdate('/', (async () => new Response('', { status: 500 })) as unknown as typeof fetch);
    expect(r).toBe('failed');
    expect(await store.lastCheck()).not.toBeNull();
  });

  it('same version is up-to-date without re-downloading', async () => {
    const { store } = await freshStore();
    const s = makeServer('v1', '2027-01-01T00:00:00Z');
    await store.checkForUpdate('/', s.fetchFn);
    const s2 = makeServer('v1', '2027-01-01T00:00:00Z');
    expect(await store.checkForUpdate('/', s2.fetchFn)).toBe('up-to-date');
    expect(s2.calls.length).toBe(1);
  });
});
