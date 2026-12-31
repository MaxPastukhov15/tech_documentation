import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { extractPages } from '../../src/parser/extract';
import { parseIvaperDoc } from '../../src/parser/ivaperDoc';
import type { PageText } from '../../src/parser/types';

describe('real catalog as document', () => {
  let texts: PageText[];
  beforeAll(async () => {
    texts = (await extractPages(new Uint8Array(readFileSync('catalog/catalog.pdf')))).pages;
  }, 60000);

  it('parses pages and articles without errors', () => {
    const doc = parseIvaperDoc(texts, {});
    expect(doc.pages).toHaveLength(82);
    expect(doc.articles).toHaveLength(248);
    expect(doc.issues.filter(i => i.level === 'error')).toEqual([]);
    expect(doc.pages.find(p => p.printed === '33')!.tiles).toEqual(['stvorki']);
    expect(doc.pages[0].tiles).toEqual([]);
  });

  it('reads tiles overrides, including the legacy single tile', () => {
    const doc = parseIvaperDoc(texts, {
      pages: { '33': { tiles: ['ramy', 'primery'] }, '55': { tile: 'shtapik' }, '34': { tile: null } },
    });
    const tilesOf = (printed: string) => doc.pages.find(p => p.printed === printed)!.tiles;
    expect(tilesOf('33')).toEqual(['ramy', 'primery']);
    expect(tilesOf('55')).toEqual(['shtapik']);
    expect(tilesOf('34')).toEqual([]);
  });

  it('has no tiles in generic layout', () => {
    expect(parseIvaperDoc(texts, { layout: 'generic' }).pages.every(p => p.tiles.length === 0)).toBe(true);
  });
});
