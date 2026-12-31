import 'fake-indexeddb/auto';
import { describe, it, expect, vi } from 'vite-plus/test';
import { createHash } from 'node:crypto';
import { openDB } from 'idb';
import { openDb } from '../../src/app/db';
import { createCatalogStore } from '../../src/app/catalogStore';

let n = 0;
const freshStore = async () => {
  const db = await openDb(`test-db-${++n}`);
  return { db, store: createCatalogStore(db) };
};

interface ServerDoc { id: string; hash: string; size?: number; truncate?: boolean }
const DOCS: ServerDoc[] = [{ id: '2021', hash: 'aaa' }, { id: '2027', hash: 'bbb' }];

const NEW_DOCS: ServerDoc[] = [{ id: '2021', hash: 'ddd' }, { id: '2027', hash: 'eee' }];

function makeServer(version: string, publishedAt: string, opts: { truncate?: boolean; docs?: ServerDoc[] } = {}) {
  const docs = (opts.docs ?? DOCS).map((d, i, all) => ({
    size: 100, ...d, truncate: d.truncate ?? (opts.truncate === true && i === all.length - 1),
  }));
  const file = (d: { id: string; hash: string }) => `${d.id}-${d.hash}.pdf`;
  const catalog = {
    version, publishedAt, articles: [], tree: [],
    documents: docs.map(d => ({
      id: d.id, title: d.id, layout: 'generic', pdfFile: file(d), pdfBytes: d.size, pdfHash: d.hash, pages: [], links: {},
    })),
  };
  const manifest = {
    version, publishedAt, catalogFile: `catalog-${version}.json`,
    pdfs: docs.map(d => ({ doc: d.id, file: file(d), bytes: d.size, hash: d.hash })),
  };
  const calls: string[] = [];
  const fetchFn = (async (url: string) => {
    calls.push(url);
    if (url.endsWith('data/manifest.json')) return new Response(JSON.stringify(manifest));
    if (url.endsWith(manifest.catalogFile)) return new Response(JSON.stringify(catalog));
    const d = docs.find(x => url.endsWith(file(x)));
    if (d) return new Response(new Uint8Array(d.truncate ? 40 : d.size).fill(7));
    return new Response('', { status: 404 });
  }) as unknown as typeof fetch;
  const pdfCalls = () => calls.filter(u => u.endsWith('.pdf'));
  return { fetchFn, calls, pdfCalls };
}

const blobKeys = async (db: Awaited<ReturnType<typeof openDb>>) => ((await db.getAllKeys('blobs')) as string[]).sort();

/** Data as the single-PDF app left it on a device. */
async function seedOldStore(db: Awaited<ReturnType<typeof openDb>>) {
  const old = { version: 'old', publishedAt: '2026-01-01T00:00:00Z', pdfFile: 'c.pdf', layout: 'ivaper', pages: [], articles: [], tree: [] };
  await db.put('blobs', new Blob([JSON.stringify(old)]), 'catalog:json');
  await db.put('blobs', new Blob(['pdf']), 'catalog:pdf');
  await db.put('kv', 'old', 'active');
}

describe('catalogStore', () => {
  it('first install: updated, current present, no notice', async () => {
    const { store } = await freshStore();
    expect(await store.current()).toBeNull();
    const s = makeServer('v1', '2027-01-01T00:00:00Z');
    expect(await store.checkForUpdate('/app/', s.fetchFn)).toBe('updated');
    const cur = await store.current();
    expect(cur?.catalog.version).toBe('v1');
    expect(Object.keys(cur!.pdfs)).toEqual(['2021', '2027']);
    expect(cur?.pdfs['2027'].size).toBe(100);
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
    const r = await store.checkForUpdate('/', makeServer('v2', '2027-03-15T10:00:00Z', { truncate: true, docs: NEW_DOCS }).fetchFn);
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
    await db.put('blobs', new Blob(['x']), 'staged:pdf:zzz');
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

  it('downloads only changed pdf', async () => {
    const { db, store } = await freshStore();
    await store.checkForUpdate('/', makeServer('v1', '2027-01-01T00:00:00Z').fetchFn);
    const s = makeServer('v2', '2027-03-15T10:00:00Z', { docs: [{ id: '2021', hash: 'aaa' }, { id: '2027', hash: 'ccc', size: 120 }] });
    expect(await store.checkForUpdate('/', s.fetchFn)).toBe('updated');
    expect(s.pdfCalls()).toEqual(['/data/2027-ccc.pdf']);
    expect(await blobKeys(db)).toEqual(['catalog:json', 'pdf:aaa', 'pdf:ccc']);
    const cur = await store.current();
    expect(cur?.pdfs['2021'].size).toBe(100);
    expect(cur?.pdfs['2027'].size).toBe(120);
  });

  it('keeps old set when the changed pdf download is truncated', async () => {
    const { db, store } = await freshStore();
    await store.checkForUpdate('/', makeServer('v1', '2027-01-01T00:00:00Z').fetchFn);
    const docs: ServerDoc[] = [{ id: '2021', hash: 'aaa' }, { id: '2027', hash: 'ccc', size: 120, truncate: true }];
    const bad = makeServer('v2', '2027-03-15T10:00:00Z', { docs });
    expect(await store.checkForUpdate('/', bad.fetchFn)).toBe('failed');
    expect((await store.current())?.catalog.version).toBe('v1');
    expect((await store.current())?.pdfs['2027'].size).toBe(100);
    expect(await blobKeys(db)).toEqual(['catalog:json', 'pdf:aaa', 'pdf:bbb']);
    const again = makeServer('v2', '2027-03-15T10:00:00Z', { docs: [docs[0], { ...docs[1], truncate: false }] });
    expect(await store.checkForUpdate('/', again.fetchFn)).toBe('updated');
    expect(again.pdfCalls()).toEqual(['/data/2027-ccc.pdf']);
    expect(await blobKeys(db)).toEqual(['catalog:json', 'pdf:aaa', 'pdf:ccc']);
  });

  it('old-format stored catalog is treated as not installed', async () => {
    const { db, store } = await freshStore();
    await seedOldStore(db);
    expect(await store.current()).toBeNull();
  });

  it('migrates from single-pdf store', async () => {
    const { db, store } = await freshStore();
    await seedOldStore(db);
    await db.put('blobs', new Blob(['x']), 'staged:pdf');
    expect(await store.checkForUpdate('/', makeServer('v1', '2027-01-01T00:00:00Z').fetchFn)).toBe('updated');
    expect(await blobKeys(db)).toEqual(['catalog:json', 'pdf:aaa', 'pdf:bbb']);
    expect((await store.current())?.catalog.version).toBe('v1');
  });

  it('downloads again when a stored pdf is missing, even with the same version', async () => {
    const { db, store } = await freshStore();
    await store.checkForUpdate('/', makeServer('v1', '2027-01-01T00:00:00Z').fetchFn);
    await db.delete('blobs', 'pdf:bbb');
    expect(await store.current()).toBeNull();
    const s = makeServer('v1', '2027-01-01T00:00:00Z');
    expect(await store.checkForUpdate('/', s.fetchFn)).toBe('updated');
    expect(s.pdfCalls()).toEqual(['/data/2027-bbb.pdf']);
  });

  it('writes each download once, without staged copies', async () => {
    const { store } = await freshStore();
    const put = vi.spyOn(IDBObjectStore.prototype, 'put');
    await store.checkForUpdate('/', makeServer('v1', '2027-01-01T00:00:00Z').fetchFn);
    const keys = put.mock.calls.map(c => String(c[1]));
    put.mockRestore();
    expect(keys.filter(k => k.startsWith('staged:'))).toEqual([]);
    expect(keys.filter(k => k.startsWith('pdf:'))).toEqual(['pdf:aaa', 'pdf:bbb']);
  });

  const pdfBytes = (size: number) => new Uint8Array(size).fill(7); // what the fake server sends
  const hashOf = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex').slice(0, 12);

  it('migration reuses the old 2027 pdf when its hash matches', async () => {
    const { db, store } = await freshStore();
    await seedOldStore(db);
    await db.put('blobs', new Blob([pdfBytes(120)]), 'catalog:pdf');
    const hash = hashOf(pdfBytes(120));
    const s = makeServer('v1', '2027-01-01T00:00:00Z', { docs: [{ id: '2021', hash: 'aaa' }, { id: '2027', hash, size: 120 }] });
    expect(await store.checkForUpdate('/', s.fetchFn)).toBe('updated');
    expect(s.pdfCalls()).toEqual(['/data/2021-aaa.pdf']);
    expect(await blobKeys(db)).toEqual(['catalog:json', `pdf:${hash}`, 'pdf:aaa'].sort());
    expect((await store.current())?.pdfs['2027'].size).toBe(120);
    expect(await store.hasLegacyCatalog()).toBe(false);
  });

  /** A device with the old 2027 file and a server whose new 2027 file is the same. */
  async function sameOld2027() {
    const { db, store } = await freshStore();
    await seedOldStore(db);
    await db.put('blobs', new Blob([pdfBytes(120)]), 'catalog:pdf');
    const hash = hashOf(pdfBytes(120));
    const server = makeServer('v1', '2027-01-01T00:00:00Z', { docs: [{ id: '2027', hash, size: 120 }] });
    return { db, store, server, hash };
  }

  it('migration stores a new copy of the reused pdf, not the blob read from the database', async () => {
    const { store, server, hash } = await sameOld2027();
    const read = vi.spyOn(Blob.prototype, 'arrayBuffer');
    const put = vi.spyOn(IDBObjectStore.prototype, 'put');
    expect(await store.checkForUpdate('/', server.fetchFn)).toBe('updated');
    const old = read.mock.contexts[0];
    const written = put.mock.calls.find(c => c[1] === `pdf:${hash}`)![0] as Blob;
    read.mockRestore();
    put.mockRestore();
    expect(written).toBeInstanceOf(Blob);
    expect(written).not.toBe(old);
    expect(written.size).toBe(120);
    expect(server.pdfCalls()).toEqual([]);
  });

  it('migration downloads when the old pdf cannot be read', async () => {
    const { store, server, hash } = await sameOld2027();
    const read = vi.spyOn(Blob.prototype, 'arrayBuffer').mockRejectedValueOnce(new Error('NotReadableError'));
    const result = await store.checkForUpdate('/', server.fetchFn);
    read.mockRestore();
    expect(result).toBe('updated');
    expect(server.pdfCalls()).toEqual([`/data/2027-${hash}.pdf`]);
    expect((await store.current())?.pdfs['2027'].size).toBe(120);
  });

  it('migration downloads when old pdf hash differs', async () => {
    const { db, store } = await freshStore();
    await seedOldStore(db);
    await db.put('blobs', new Blob([new Uint8Array(120)]), 'catalog:pdf');
    const hash = hashOf(pdfBytes(120));
    const s = makeServer('v1', '2027-01-01T00:00:00Z', { docs: [{ id: '2027', hash, size: 120 }] });
    expect(await store.checkForUpdate('/', s.fetchFn)).toBe('updated');
    expect(s.pdfCalls()).toEqual([`/data/2027-${hash}.pdf`]);
  });

  it('migration downloads when the hash cannot be computed', async () => {
    const { db, store } = await freshStore();
    await seedOldStore(db);
    await db.put('blobs', new Blob([pdfBytes(120)]), 'catalog:pdf');
    const hash = hashOf(pdfBytes(120));
    const s = makeServer('v1', '2027-01-01T00:00:00Z', { docs: [{ id: '2027', hash, size: 120 }] });
    vi.stubGlobal('crypto', {}); // not a secure context
    const result = await store.checkForUpdate('/', s.fetchFn);
    vi.unstubAllGlobals();
    expect(result).toBe('updated');
    expect(s.pdfCalls()).toHaveLength(1);
  });

  it('knows about a catalog left by the single-PDF app until the new one is installed', async () => {
    const { db, store } = await freshStore();
    expect(await store.hasLegacyCatalog()).toBe(false);
    await seedOldStore(db);
    expect(await store.hasLegacyCatalog()).toBe(true);
    await store.checkForUpdate('/', makeServer('v1', '2027-01-01T00:00:00Z').fetchFn);
    expect(await store.hasLegacyCatalog()).toBe(false);
  });

  it('old-format manifest is failed, not offline', async () => {
    const { store } = await freshStore();
    const manifest = { version: 'v', publishedAt: '', catalogFile: 'c.json', pdfFile: 'c.pdf', pdfBytes: 1 };
    const fetchFn = (async () => new Response(JSON.stringify(manifest))) as unknown as typeof fetch;
    expect(await store.checkForUpdate('/', fetchFn)).toBe('failed');
  });

  it('upgrading the database from version 1 keeps the data and adds thumbs', async () => {
    const name = `test-db-${++n}`;
    const v1 = await openDB(name, 1, {
      upgrade(db) {
        for (const s of ['kv', 'blobs', 'ownText']) db.createObjectStore(s);
        for (const s of ['bookmarks', 'recents', 'ownFiles']) db.createObjectStore(s, { keyPath: 'id' });
      },
    });
    await v1.put('kv', 'old', 'active');
    v1.close();
    const db = await openDb(name);
    expect(await db.get('kv', 'active')).toBe('old');
    expect([...db.objectStoreNames]).toContain('thumbs');
  });
});
