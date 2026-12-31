import 'fake-indexeddb/auto';
import { describe, it, expect, vi, afterEach } from 'vite-plus/test';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { openDb } from '../../src/app/db';
import { createUserStore, resolveTarget, targetKey, LEGACY_DOC, type Target } from '../../src/app/userStore';
import { indexOwnFile, loadOwnText } from '../../src/app/ownIndex';
import type { CatalogData, DocInfo } from '../../src/parser/types';

let n = 0;
const fresh = async () => {
  const db = await openDb(`user-test-db-${++n}`);
  return { db, store: createUserStore(db) };
};

const page = (pdfPage: number, printed: string | null) =>
  ({ pdfPage, printed, system: null, section: null, tiles: [] });
const docInfo = (id: string, printed: (string | null)[]): DocInfo => ({
  id, title: id, layout: id === '2021' ? 'obzor' : 'ivaper', pdfFile: '', pdfBytes: 0, pdfHash: id,
  pages: printed.map((p, i) => page(i + 1, p)), links: {},
});
const loc = (doc: string, pdfPage: number) => ({ doc, name: 'x', pdfPage, alsoOn: [], system: null });
const catalog = (): CatalogData => ({
  version: '2', publishedAt: '2026-01-01T00:00:00Z',
  documents: [docInfo('2021', [null, '2.09']), docInfo('2027', [null, '55', null])],
  articles: [
    { id: '1052', numbers: ['1052'], locations: [loc('2021', 2), loc('2027', 27)] },
    { id: '2000', numbers: ['2000'], locations: [loc('2021', 1)] },
  ],
  tree: [],
});

async function textPdf(pagesText: string[]): Promise<File> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const t of pagesText) doc.addPage().drawText(t, { x: 50, y: 700, size: 14, font });
  return new File([(await doc.save()).slice().buffer as ArrayBuffer], 'text.pdf');
}

async function noTextPdf(): Promise<File> {
  const doc = await PDFDocument.create();
  doc.addPage().drawRectangle({ x: 50, y: 50, width: 100, height: 100, color: rgb(0, 0, 0) });
  return new File([(await doc.save()).slice().buffer as ArrayBuffer], 'rect.pdf');
}

describe('resolveTarget', () => {
  const none = new Set<string>();
  const missing = { ok: false, reason: 'missing' };
  const ok = (doc: string, pdfPage: number) => ({ ok: true, doc, pdfPage });

  it('legacy bookmark without doc opens 2027', () => {
    expect(LEGACY_DOC).toBe('2027');
    const t: Target = { source: 'catalog', articleId: '1052', pdfPage: 10 };
    expect(resolveTarget(t, catalog(), none)).toEqual(ok('2027', 27));
  });
  it('follows articleId in its own document', () => {
    const t: Target = { source: 'catalog', doc: '2021', articleId: '1052', pdfPage: 10 };
    expect(resolveTarget(t, catalog(), none)).toEqual(ok('2021', 2));
  });
  it('marks bookmark missing when the article is gone from its document', () => {
    expect(resolveTarget({ source: 'catalog', articleId: '9999', printed: '55', pdfPage: 2 }, catalog(), none)).toEqual(missing);
    expect(resolveTarget({ source: 'catalog', articleId: '2000', pdfPage: 1 }, catalog(), none)).toEqual(missing);
  });
  it('resolves printed number within the document, missing otherwise', () => {
    expect(resolveTarget({ source: 'catalog', printed: '55', pdfPage: 9 }, catalog(), none)).toEqual(ok('2027', 2));
    expect(resolveTarget({ source: 'catalog', doc: '2021', printed: '2.09', pdfPage: 9 }, catalog(), none)).toEqual(ok('2021', 2));
    expect(resolveTarget({ source: 'catalog', doc: '2021', printed: '55', pdfPage: 2 }, catalog(), none)).toEqual(missing);
  });
  it('plain pdfPage must be within the document range', () => {
    expect(resolveTarget({ source: 'catalog', pdfPage: 3 }, catalog(), none)).toEqual(ok('2027', 3));
    expect(resolveTarget({ source: 'catalog', doc: '2021', pdfPage: 3 }, catalog(), none)).toEqual(missing);
    expect(resolveTarget({ source: 'catalog', pdfPage: 0 }, catalog(), none)).toEqual(missing);
  });
  it('unknown document and null catalog -> missing', () => {
    expect(resolveTarget({ source: 'catalog', doc: '1999', pdfPage: 1 }, catalog(), none)).toEqual(missing);
    expect(resolveTarget({ source: 'catalog', pdfPage: 1 }, null, none)).toEqual(missing);
  });
  it('own targets depend on file existence', () => {
    const t: Target = { source: 'own', fileId: 'f1', pdfPage: 4 };
    expect(resolveTarget(t, null, new Set(['f1']))).toEqual(ok('f1', 4));
    expect(resolveTarget(t, null, none)).toEqual(missing);
  });
});

describe('targetKey', () => {
  it('targetKey of 2027 target equals legacy key', () => {
    expect(targetKey({ source: 'catalog', doc: '2027', articleId: '1052', pdfPage: 1 })).toBe('catalog:a:1052');
    expect(targetKey({ source: 'catalog', articleId: '1052', pdfPage: 1 })).toBe('catalog:a:1052');
    expect(targetKey({ source: 'catalog', doc: '2027', printed: '55', pdfPage: 1 })).toBe('catalog:p:55');
    expect(targetKey({ source: 'catalog', doc: '2027', pdfPage: 4 })).toBe('catalog:pg:4');
  });
  it('other documents get their own keys', () => {
    expect(targetKey({ source: 'catalog', doc: '2021', articleId: '1052', pdfPage: 1 })).toBe('catalog:2021:a:1052');
    expect(targetKey({ source: 'catalog', doc: '2021', printed: '2.09', pdfPage: 1 })).toBe('catalog:2021:p:2.09');
    expect(targetKey({ source: 'catalog', doc: '2021', pdfPage: 4 })).toBe('catalog:2021:pg:4');
  });
});

describe('bookmarks and recents', () => {
  it('adds idempotently, lists and removes bookmarks', async () => {
    const { store } = await fresh();
    const t: Target = { source: 'catalog', articleId: '1052', pdfPage: 10 };
    await store.addBookmark(t, 'A');
    await store.addBookmark(t, 'A2');
    await store.addBookmark({ source: 'own', fileId: 'f', pdfPage: 2 }, 'B');
    const list = await store.listBookmarks();
    expect(list).toHaveLength(2);
    expect(list.find(b => b.target.source === 'catalog')!.title).toBe('A2');
    await store.removeBookmark(list[0].id);
    expect(await store.listBookmarks()).toHaveLength(1);
  });

  it('keeps 20 recents, newest first, no duplicates', async () => {
    const { store } = await fresh();
    for (let i = 1; i <= 25; i++) await store.pushRecent({ source: 'catalog', pdfPage: i }, `p${i}`);
    let list = await store.listRecents();
    expect(list).toHaveLength(20);
    expect(list[0].title).toBe('p25');
    await store.pushRecent({ source: 'catalog', pdfPage: 10 }, 'again');
    list = await store.listRecents();
    expect(list).toHaveLength(20);
    expect(list[0].title).toBe('again');
    expect(list.filter(r => r.target.pdfPage === 10)).toHaveLength(1);
  });
});

describe('own files', () => {
  it('rejects corrupt pdf and stores nothing', async () => {
    const { store, db } = await fresh();
    await expect(store.addOwnFile(new File(['not a pdf'], 'x.pdf'))).rejects.toThrow('Не удалось открыть PDF');
    expect(await db.count('ownFiles')).toBe(0);
  });

  it('no-text pdf has hasText false', async () => {
    const { store } = await fresh();
    const r = await store.addOwnFile(await noTextPdf());
    expect(r.hasText).toBe(false);
    expect(r.pages).toBe(1);
  });

  it('adds, lists, gets and removes (with text)', async () => {
    const { store, db } = await fresh();
    const r = await store.addOwnFile(await textPdf(['Hello world', 'Second page']));
    expect(r.hasText).toBe(true);
    expect(r.pages).toBe(2);
    const list = await store.listOwnFiles();
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ id: r.id, name: 'text.pdf', pages: 2, hasText: true });
    expect(list[0]).not.toHaveProperty('blob');
    expect(await store.getOwnFile(r.id)).not.toBeNull();
    await indexOwnFile(db, r.id);
    await store.removeOwnFile(r.id);
    expect(await store.listOwnFiles()).toHaveLength(0);
    expect(await store.getOwnFile(r.id)).toBeNull();
    expect(await db.count('ownText')).toBe(0);
  });
});

describe('ownIndex', () => {
  it('indexes pages with progress and loads text', async () => {
    const { store, db } = await fresh();
    const r = await store.addOwnFile(await textPdf(['Alpha beta', 'Gamma delta']));
    const prog: Array<[number, number]> = [];
    await indexOwnFile(db, r.id, (d, t) => prog.push([d, t]));
    expect(prog).toEqual([[1, 2], [2, 2]]);
    const text = await loadOwnText(db);
    expect(text).toHaveLength(2);
    expect(text[0]).toMatchObject({ fileId: r.id, fileName: 'text.pdf', pdfPage: 1 });
    expect(text[0].text).toContain('Alpha beta');
    expect(text[1].text).toContain('Gamma delta');
  });

  it('skips text of removed files', async () => {
    const { store, db } = await fresh();
    const r = await store.addOwnFile(await textPdf(['Alpha']));
    await indexOwnFile(db, r.id);
    await db.delete('ownFiles', r.id);
    expect(await loadOwnText(db)).toEqual([]);
  });
});

describe('ordering across store instances', () => {
  afterEach(() => vi.restoreAllMocks());

  it('newest first even when the clock goes backwards', async () => {
    const { db, store } = await fresh();
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    await store.pushRecent({ source: 'catalog', pdfPage: 1 }, 'old');
    await store.addBookmark({ source: 'catalog', pdfPage: 1 }, 'oldb');
    now.mockReturnValue(5);
    const store2 = createUserStore(db);
    await store2.pushRecent({ source: 'catalog', pdfPage: 2 }, 'new');
    await store2.addBookmark({ source: 'catalog', pdfPage: 2 }, 'newb');
    expect((await store2.listRecents()).map(r => r.title)).toEqual(['new', 'old']);
    expect((await store2.listBookmarks()).map(r => r.title)).toEqual(['newb', 'oldb']);
  });

  it('fresh recent is not trimmed when the store is full of later timestamps', async () => {
    const { db, store } = await fresh();
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    for (let i = 1; i <= 20; i++) await store.pushRecent({ source: 'catalog', pdfPage: i }, `p${i}`);
    now.mockReturnValue(1);
    await createUserStore(db).pushRecent({ source: 'catalog', pdfPage: 99 }, 'fresh');
    const list = await store.listRecents();
    expect(list).toHaveLength(20);
    expect(list[0].title).toBe('fresh');
  });
});

describe('own file ids', () => {
  afterEach(() => vi.restoreAllMocks());

  it('never overwrites an existing file on id collision', async () => {
    const { store } = await fresh();
    vi.spyOn(Math, 'random').mockReturnValueOnce(0.5).mockReturnValueOnce(0.5);
    vi.spyOn(Date, 'now').mockReturnValue(1000);
    const a = await store.addOwnFile(await textPdf(['A']));
    const b = await store.addOwnFile(await textPdf(['B']));
    expect(b.id).not.toBe(a.id);
    expect(await store.listOwnFiles()).toHaveLength(2);
  });
});
