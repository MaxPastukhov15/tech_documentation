import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { extractPages } from '../../src/parser/extract';
import { candidates, detectPrintedNumbers } from '../../src/parser/pageNumbers';
import type { PageText } from '../../src/parser/types';

const UNDETECTED = [3, 6, 8];

describe('detectPrintedNumbers', () => {
  let pages: PageText[];
  beforeAll(async () => {
    pages = (await extractPages(new Uint8Array(readFileSync('catalog/catalog.pdf')))).pages;
  }, 60000);

  it('detects offset and printed numbers on the real catalog', () => {
    const r = detectPrintedNumbers(pages);
    expect(r.offset).toBe(8);
    expect(r.printed[24]).toBe('33');
    expect(r.printed[9]).toBe('18');
    expect(r.printed[78]).toBe('87');
    expect(r.printed[0]).toBeNull();
    const textPages = pages.filter(p => p.lines.length > 0).length;
    expect(textPages).toBe(77);
    expect(r.undetected / textPages).toBeLessThanOrEqual(0.1);
    const undetectedPages = pages
      .filter(p => p.lines.length > 0 && !candidates(p.lines).has(p.pdfPage + 8))
      .map(p => p.pdfPage);
    expect(undetectedPages).toEqual(UNDETECTED);
    expect(r.undetected).toBe(UNDETECTED.length);
  });

  it('confirms merged footers only in the last lines', () => {
    const filler = ['aaa', 'bbb', 'ccc'];
    const page = (n: number, lines: string[]): PageText => ({ pdfPage: n, lines });
    expect(candidates([...filler, 'текст *250 85', 'x']).has(85)).toBe(true);
    expect(candidates(['20 84 по Вашему проекту', 'x', 'y']).has(84)).toBe(true);
    // false positives: same shapes outside the footer, or without letters
    expect(candidates(['цена 12 250 85', ...filler, 'x', 'y', 'z']).has(85)).toBe(false);
    expect(candidates(['20 84 по Вашему', ...filler, 'x', 'y', 'z']).has(84)).toBe(false);
    expect(candidates([...filler, '12 250']).has(250)).toBe(false);
    const r = detectPrintedNumbers([
      page(1, ['10']), page(2, ['11']), page(3, ['12']),
      page(4, ['товар 12 250', ...filler, 'x', 'y', 'z']),
    ]);
    expect(r.offset).toBe(9);
    expect(r.undetected).toBe(1);
  });

  it('returns null offset when pages have no digits', () => {
    const syn: PageText[] = [1, 2, 3].map(n => ({ pdfPage: n, lines: ['text'] }));
    const r = detectPrintedNumbers(syn);
    expect(r.offset).toBeNull();
    expect(r.printed).toEqual([null, null, null]);
  });
});
