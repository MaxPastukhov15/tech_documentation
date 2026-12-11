import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { extractPages } from '../../src/parser/extract';
import { detectPrintedNumbers } from '../../src/parser/pageNumbers';
import { assignSections, buildTree, TILES } from '../../src/parser/sections';
import type { PageInfo } from '../../src/parser/types';

describe('assignSections', () => {
  let infos: PageInfo[];
  beforeAll(async () => {
    const pages = await extractPages(new Uint8Array(readFileSync('catalog/catalog.pdf')));
    infos = assignSections(pages, detectPrintedNumbers(pages).printed);
  }, 60000);

  const cases: [number, string, string][] = [
    [10, '62', 'ramy'], [17, '62', 'komplektuyushchie'], [25, '70', 'stvorki'],
    [33, '74', 'ramy'], [39, '82', 'ramy'], [44, 'all', 'shtapik'],
    [47, 'all', 'armirovanie'], [53, 'all', 'soediniteli'], [60, 'all', 'rasshiriteli'],
    [64, 'all', 'multi'], [72, 'all', 'arhiv'], [73, 'all', 'rolstavni'],
  ];
  it.each(cases)('page %i -> %s/%s', (p, system, tile) => {
    expect(infos[p - 1]).toMatchObject({ system, tile });
  });
  it('page 1 has no section', () => expect(infos[0].section).toBeNull());
  it('tiles', () => expect(TILES).toHaveLength(12));
  it('tree', () => {
    const tree = buildTree(infos);
    expect(tree[0].label).toBe('IVAPER 62');
    expect(tree[0].children.find(c => c.label === 'Рамы')?.pdfPage).toBe(10);
  });
});
