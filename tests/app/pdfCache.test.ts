import { describe, it, expect, vi } from 'vite-plus/test';

vi.mock('../../src/app/pdf', () => ({ loadPdf: vi.fn() }));

import { createPdfCache, countRender, wasClosed } from '../../src/app/pdfCache';
import type { PDFDocumentProxy } from '../../src/app/pdf';

/** A fake `open`: every call makes a new document with its own `destroy`. */
function fake() {
  const open = vi.fn(async (_: Blob) => ({ loadingTask: { destroy: vi.fn(async () => {}) } }) as unknown as PDFDocumentProxy);
  return { open, cache: createPdfCache(open) };
}
const destroyOf = (d: PDFDocumentProxy) => d.loadingTask.destroy as unknown as ReturnType<typeof vi.fn>;
const settle = () => new Promise(r => setTimeout(r, 0));

describe('pdfCache', () => {
  it('same blob opens once', async () => {
    const { open, cache } = fake();
    const b = new Blob(['a']);
    const first = cache.get(b);
    expect(cache.get(b)).toBe(first);
    expect(await cache.get(b)).toBe(await first);
    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith(b);
  });

  it('different blobs open separately', async () => {
    const { open, cache } = fake();
    const [a, b] = await Promise.all([cache.get(new Blob(['a'])), cache.get(new Blob(['a']))]);
    expect(a).not.toBe(b);
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('retain closes documents not in the list', async () => {
    const { open, cache } = fake();
    const [kept, dropped] = [new Blob(['k']), new Blob(['d'])];
    const k = await cache.get(kept);
    const d = await cache.get(dropped);
    cache.retain([kept]);
    await settle();
    expect(destroyOf(d)).toHaveBeenCalledTimes(1);
    expect(destroyOf(k)).not.toHaveBeenCalled();
    expect(await cache.get(kept)).toBe(k);
    expect(await cache.get(dropped)).not.toBe(d);
    expect(open).toHaveBeenCalledTimes(3);
  });

  it('failed open is retried', async () => {
    const { open, cache } = fake();
    open.mockRejectedValueOnce(new Error('broken'));
    const b = new Blob(['a']);
    await expect(cache.get(b)).rejects.toThrow('broken');
    await expect(cache.get(b)).resolves.toBeTruthy();
    expect(open).toHaveBeenCalledTimes(2);
  });

  it('a late failure of a dropped open keeps the newer one', async () => {
    const { open, cache } = fake();
    let fail = (_: Error) => {};
    open.mockImplementationOnce(() => new Promise((_, reject) => { fail = reject; }));
    const b = new Blob(['a']);
    const old = cache.get(b).catch(() => {});
    cache.retain([]);
    const next = cache.get(b);
    fail(new Error('late'));
    await old;
    expect(cache.get(b)).toBe(next);
  });

  it('releaseHeavy closes only documents that drew more than the limit, then opens them anew', async () => {
    const { open, cache } = fake();
    const [few, many] = [new Blob(['f']), new Blob(['m'])];
    const f = await cache.get(few);
    const m = await cache.get(many);
    for (let i = 0; i < 20; i++) countRender(f);
    for (let i = 0; i < 21; i++) countRender(m);
    cache.releaseHeavy(20);
    await settle();
    expect(destroyOf(m)).toHaveBeenCalledTimes(1);
    expect(destroyOf(f)).not.toHaveBeenCalled();
    expect([wasClosed(f), wasClosed(m)]).toEqual([false, true]);
    const again = await cache.get(many);
    expect(again).not.toBe(m);
    cache.releaseHeavy(20); // the count starts over
    await settle();
    expect(destroyOf(again)).not.toHaveBeenCalled();
    expect(open).toHaveBeenCalledTimes(3);
  });

  it('dispose closes all', async () => {
    const { cache } = fake();
    const a = await cache.get(new Blob(['a']));
    const pending = cache.get(new Blob(['b'])); // still opening
    cache.dispose();
    const b = await pending;
    await settle();
    expect(destroyOf(a)).toHaveBeenCalledTimes(1);
    expect(destroyOf(b)).toHaveBeenCalledTimes(1);
  });
});
