import { describe, it, expect } from 'vite-plus/test';
import type { CatalogData, PageInfo, SystemId, TileId } from '../../src/parser/types';
import { bookOf, homeOf, indexOf, sectionOf, slotFor, systemsOf, titleOf } from '../../src/app/book';

const page = (pdfPage: number, system: SystemId | null, section: string | null, tiles: TileId[]): PageInfo =>
  ({ pdfPage, printed: null, system, section, tiles });

const doc = (id: string, pages: PageInfo[]) => ({
  id, title: id, layout: 'ivaper' as const, pdfFile: `${id}.pdf`, pdfBytes: 1, pdfHash: id, links: {}, pages,
});

const loc = (d: string, pdfPage: number, alsoOn: number[] = []) => ({ doc: d, name: `n${d}`, pdfPage, alsoOn, system: null });

function fixture(): CatalogData {
  return {
    version: '1', publishedAt: '2027-01-01T00:00:00Z', tree: [],
    documents: [
      doc('2021', [
        page(1, null, null, []), // cover: no articles
        page(2, '70', 'Рамы', ['ramy']), // only shared articles: a duplicate
        page(3, '70', 'Рамы', ['ramy']), // shared + 2021-only: mixed
        page(4, '62', 'Штапик', ['shtapik']), // 2021-only
        page(5, null, null, ['laminaciya']), // no articles
        page(6, '70', 'Рамы', ['ramy']), // shared only via alsoOn: a duplicate
      ]),
      doc('2027', [
        page(1, '62', 'Рамы', ['ramy']),
        page(2, '70', 'Рамы', ['ramy']),
        page(3, 'all', 'Штапик', ['shtapik']),
      ]),
    ],
    articles: [
      { id: 'A', numbers: ['A'], locations: [loc('2021', 2), loc('2027', 2)] },
      { id: 'B', numbers: ['B'], locations: [loc('2021', 3, [6]), loc('2027', 1)] },
      { id: 'C', numbers: ['C'], locations: [loc('2021', 3)] },
      { id: 'D', numbers: ['D'], locations: [loc('2021', 4)] },
      { id: 'E', numbers: ['E'], locations: [loc('2027', 3)] },
    ],
  };
}

const s = (d: string, p: number) => ({ doc: d, pdfPage: p });

describe('book', () => {
  it('2027 first, then the 2021 pages 2027 lacks', () => {
    const c = fixture();
    expect(bookOf(c)).toEqual([s('2027', 1), s('2027', 2), s('2027', 3), s('2021', 1), s('2021', 3), s('2021', 4), s('2021', 5)]);
    expect(bookOf(c)).toBe(bookOf(c));
  });

  it('an article listed in alsoOn counts for that page', () => {
    expect(indexOf(bookOf(fixture()), '2021', 6)).toBe(-1);
  });

  it('a section keeps the book order, a system narrows it', () => {
    const c = fixture();
    expect(sectionOf(c, 'laminaciya')).toEqual([s('2021', 5)]);
    expect(sectionOf(c, 'ramy', '70')).toEqual([s('2027', 2), s('2021', 3)]);
    expect(sectionOf(c, 'ramy')).toEqual([s('2027', 1), s('2027', 2), s('2021', 3)]);
    expect(systemsOf(c, 'ramy')).toEqual(['62', '70']);
    expect(systemsOf(c, 'shtapik')).toEqual(['62', 'all']);
  });

  it('a dropped page is replaced by the 2027 page of its article', () => {
    const c = fixture();
    expect(slotFor(c, '2021', 2)).toEqual(s('2027', 2));
    expect(slotFor(c, '2021', 6)).toEqual(s('2027', 1));
    expect(slotFor(c, '2021', 3)).toEqual(s('2021', 3));
    expect(slotFor(c, '2021', 99)).toEqual(s('2027', 1));
  });

  it('the home of an article is in 2027 when it is there, and always in the book', () => {
    const c = fixture();
    expect(homeOf(c.articles[0]).doc).toBe('2027');
    expect(homeOf(c.articles[2])).toEqual(loc('2021', 3));
    for (const a of c.articles) expect(indexOf(bookOf(c), homeOf(a).doc, homeOf(a).pdfPage)).toBeGreaterThanOrEqual(0);
  });

  it('titles name the section and the system, not the page', () => {
    const c = fixture();
    expect(titleOf(c, s('2027', 2))).toBe('Рамы · IVAPER 70');
    expect(titleOf(c, s('2027', 3))).toBe('Штапик');
    expect(titleOf(c, s('2021', 5))).toBe('Ламинация');
    expect(titleOf(c, s('2021', 1))).toBe('Каталог');
  });
});
