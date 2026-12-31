import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vite-plus/test';

vi.mock('../../src/app/pdf', () => ({ loadPdf: vi.fn() }));

import { openDb } from '../../src/app/db';
import { createThumbStore } from '../../src/app/thumbs/thumbStore';
import { createThumbService } from '../../src/app/thumbs/thumbService';
import type { CatalogData } from '../../src/parser/types';
import type { PDFDocumentProxy } from '../../src/app/pdf';

const page = (pdfPage: number) => ({ pdfPage, printed: null, system: null, section: null, tiles: [] });
const doc = (id: string, pdfHash: string) => ({
  id, title: id, layout: 'generic' as const, pdfFile: id + '.pdf', pdfBytes: 1, pdfHash, pages: [page(1), page(2)], links: {},
});
const catalog: CatalogData = {
  version: '1', publishedAt: '2026-01-02T12:00:00Z', tree: [], articles: [],
  documents: [doc('2021', 'aaa'), doc('2027', 'bbb')],
};

let n = 0;
let urls = 0;
const revoked: string[] = [];

beforeEach(() => {
  urls = 0;
  revoked.length = 0;
  vi.stubGlobal('URL', Object.assign(class extends URL {}, {
    createObjectURL: () => `blob:${++urls}`,
    revokeObjectURL: (u: string) => { revoked.push(u); },
  }));
});
afterEach(() => { vi.unstubAllGlobals(); });

async function setup() {
  const store = createThumbStore(await openDb(`thumb-service-${++n}`));
  await store.put('2027:old:1', new Blob(['old']));
  const destroy = vi.fn(async () => {});
  const load = vi.fn(async () => ({ loadingTask: { destroy } }) as unknown as PDFDocumentProxy);
  const render = vi.fn(async () => new Blob(['jpg']));
  const service = createThumbService({
    catalog, pdfs: { '2021': new Blob(['a']), '2027': new Blob(['b']) }, store,
    load, render, idle: cb => { setTimeout(cb, 0); }, gapMs: 0,
  });
  return { store, service, load, render, destroy };
}

describe('thumbService', () => {
  it('draws every page of every document, opening each pdf once', async () => {
    const { store, service, load, render, destroy } = await setup();
    const changed = vi.fn();
    service.subscribe(changed);
    await vi.waitFor(() => expect(service.progress()).toEqual({ done: 4, total: 4 }));
    expect(render).toHaveBeenCalledTimes(4);
    expect(load).toHaveBeenCalledTimes(2);
    expect(service.url('2021', 2)).toMatch(/^blob:/);
    expect(service.url('2021', 9)).toBeNull();
    expect(changed).toHaveBeenCalled();
    expect(await store.get('2027:old:1')).toBeUndefined();

    service.dispose();
    await vi.waitFor(() => expect(destroy).toHaveBeenCalledTimes(2));
    expect(revoked).toHaveLength(4);
    expect(service.url('2021', 2)).toBeNull();
  });

  it('shows a stored thumb while the queue is paused', async () => {
    const { store, service, render } = await setup();
    service.pause();
    await store.put('2027:bbb:2', new Blob(['jpg']));
    service.want('2027', 2, true);
    await vi.waitFor(() => expect(service.url('2027', 2)).not.toBeNull());
    expect(service.url('2027', 2)).toMatch(/^blob:/);
    expect(render).not.toHaveBeenCalled();
    service.dispose();
  });
});
