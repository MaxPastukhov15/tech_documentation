import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { extractPages } from '../../src/parser/extract';
import { detectPrintedNumbers } from '../../src/parser/pageNumbers';
import type { PageText } from '../../src/parser/types';

describe('detectPrintedNumbers', () => {
  let pages: PageText[];
  beforeAll(async () => {
    pages = await extractPages(new Uint8Array(readFileSync('catalog/catalog.pdf')));
  }, 60000);

  it('detects offset and printed numbers on the real catalog', () => {
    const r = detectPrintedNumbers(pages);
    expect(r.offset).toBe(8);
    expect(r.printed[24]).toBe('33');
    expect(r.printed[9]).toBe('18');
    expect(r.printed[78]).toBe('87');
    expect(r.printed[0]).toBeNull();
    expect(r.undetected / 74).toBeLessThanOrEqual(0.1);
  });

  it('returns null offset when pages have no digits', () => {
    const syn: PageText[] = [1, 2, 3].map(n => ({ pdfPage: n, lines: ['text'] }));
    const r = detectPrintedNumbers(syn);
    expect(r.offset).toBeNull();
    expect(r.printed).toEqual([null, null, null]);
  });
});
