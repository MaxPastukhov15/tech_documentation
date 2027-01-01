import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { extractPages } from '../../src/parser/extract';
import { detectPrintedNumbers } from '../../src/parser/pageNumbers';
import { assignSections, buildTree, TILES } from '../../src/parser/sections';
import type { PageInfo, TileId } from '../../src/parser/types';

describe('assignSections', () => {
  let infos: PageInfo[];
  beforeAll(async () => {
    const pages = (await extractPages(new Uint8Array(readFileSync('catalog/catalog.pdf')))).pages;
    infos = assignSections(pages, detectPrintedNumbers(pages).printed);
  }, 60000);

  const cases: [number, string, string][] = [
    [10, '62', 'ramy'], [17, '62', 'komplektuyushchie'], [25, '70', 'stvorki'],
    [33, '74', 'ramy'], [39, '82', 'ramy'], [44, 'all', 'shtapik'],
    [47, 'all', 'armirovanie'], [53, 'all', 'soediniteli'], [60, 'all', 'rasshiriteli'],
    [64, 'all', 'multi'], [72, 'all', 'arhiv'], [73, 'all', 'rolstavni'],
  ];
  it.each(cases)('page %i -> %s/%s', (p, system, tile) => {
    expect(infos[p - 1]).toMatchObject({ system, tiles: [tile] });
  });
  it('page 1 has no section', () => expect(infos[0].section).toBeNull());
  it('tiles', () => expect(TILES).toHaveLength(16));
  it('pages 77-79 are all', () => {
    for (const p of [77, 78, 79]) expect(infos[p - 1].system).toBe('all');
  });
  it('shared continuation keeps all', () => {
    const r = assignSections([
      { pdfPage: 1, lines: ['ШТАПИК'] },
      { pdfPage: 2, lines: ['IVAPER 62:', 'Профильная система IVAPER 62'] },
    ], [null, null]);
    expect(r[1]).toMatchObject({ system: 'all', tiles: ['shtapik'] });
  });
  it('tree has shared node', () => {
    expect(buildTree(infos).some(n => n.label === 'Штапик')).toBe(true);
  });
  it('tree', () => {
    const tree = buildTree(infos);
    expect(tree[0].label).toBe('IVAPER 62');
    expect(tree[0].children.find(c => c.label === 'Рамы')?.pdfPage).toBe(10);
  });
  it('tree uses tile labels for multi-section pages', () => {
    const p = (pdfPage: number, section: string, ...tiles: TileId[]): PageInfo => ({ pdfPage, printed: null, system: '70', section, tiles });
    const tree = buildTree([
      p(1, 'Импост', 'impost'),
      p(2, 'Штульп, Штапик', 'impost', 'shtapik'),
      p(3, 'Штапик', 'shtapik'),
      p(4, 'Импост, Штульп', 'impost'),
    ]);
    expect(tree[0].children.map(c => [c.label, c.pdfPage])).toEqual([['Импост', 1], ['Штапик', 2]]);
  });
});
