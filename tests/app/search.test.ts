import { describe, it, expect } from 'vite-plus/test';
import { normalize, search } from '../../src/app/search';
import type { Article, CatalogData, DocInfo } from '../../src/parser/types';

const art = (id: string, numbers: string[], name: string): Article =>
  ({ id, numbers, locations: [{ doc: '2027', name, pdfPage: 1, alsoOn: [], system: null }] });
const docInfo = (id: string, layout: 'obzor' | 'ivaper', printed: string): DocInfo => ({
  id, title: id, layout, pdfFile: '', pdfBytes: 0, pdfHash: id, links: {},
  pages: [{ pdfPage: 1, printed, system: '70', section: id === '2027' ? 'Рамы' : 'Импост', tiles: [] }],
});

const catalog: CatalogData = {
  version: '1', publishedAt: '', tree: [],
  documents: [docInfo('2021', 'obzor', '2.09'), docInfo('2027', 'ivaper', '7')],
  articles: [
    art('3486', ['3486'], 'Профиль'),
    art('3005 EURO', ['3005'], 'Уплотнитель евро'),
    art('3005', ['3005'], 'Уплотнитель'),
    art('3510 + 3511', ['3510', '3511'], 'Комплект'),
    art('1124', ['1124'], 'Штапик 28.0 мм'),
    art('1200 040', ['1200 040'], 'Плоская планка 40 мм'),
    art('1200 050', ['1200 050'], 'Плоская планка 50 мм'),
    art('Рихтовочная пластина', [], 'Рихтовочная пластина'),
    {
      id: '1041', numbers: ['1041'], locations: [
        { doc: '2021', name: 'импост 83 мм', pdfPage: 1, alsoOn: [], system: null },
        { doc: '2027', name: 'Средник', pdfPage: 1, alsoOn: [], system: null },
      ],
    },
  ],
};
const ids = (q: string) => search(q, catalog, []).catalog.map(h => h.kind === 'article' ? h.article.id : '');

describe('search', () => {
  it('normalize', () => {
    expect(normalize('  Ёлка, A+B*. ')).toBe('елка a+b*');
  });
  it('matches article id text', () => { expect(ids('3005 euro')[0]).toBe('3005 EURO'); });
  it('prefix number', () => { expect(ids('348')[0]).toBe('3486'); });
  it('exact before longer, tie by id', () => {
    expect(ids('3005')).toEqual(['3005', '3005 EURO']);
  });
  it('second number of combined id', () => { expect(ids('3511')).toEqual(['3510 + 3511']); });
  it('normalizes query', () => {
    expect(ids(' 3486. ')).toEqual(ids('3486'));
    expect(ids('ШТАПИК')).toEqual(['1124']);
    expect(ids('штапик')).toEqual(['1124']);
  });
  it('spaced numbers', () => {
    expect(ids('1200')).toEqual(['1200 040', '1200 050']);
    expect(ids('1200 040')[0]).toBe('1200 040');
    expect(ids('1200040')[0]).toBe('1200 040');
  });
  it('finds numberless by name', () => {
    expect(ids('рихтов')).toEqual(['Рихтовочная пластина']);
  });
  it('label is the section of the page, not its number; empty query, null catalog', () => {
    const h = search('3486', catalog, []).catalog[0];
    expect(h.kind === 'article' && h.label).toBe('Рамы · IVAPER 70');
    expect(search('  ', catalog, [])).toEqual({ catalog: [], own: [] });
    expect(search('x', null, []).catalog).toEqual([]);
  });
  it('an article in both documents gives one hit on its 2027 page', () => {
    const hits = search('1041', catalog, []).catalog;
    expect(hits.map(h => h.kind === 'article' && [h.article.id, h.loc.doc, h.loc.name, h.label])).toEqual([
      ['1041', '2027', 'Средник', 'Рамы · IVAPER 70'],
    ]);
  });
  it('matches the name of any location', () => {
    expect(ids('средник')).toEqual(['1041']);
    expect(ids('импост')).toEqual(['1041']);
  });
  it('limit counts rows', () => {
    expect(search('1041', catalog, [], 1).catalog).toHaveLength(1);
  });
  it('own pages with snippet', () => {
    const own = [{ fileId: 'f', fileName: 'F', pdfPage: 2, text: 'Рабочее давление 5 бар' }];
    const r = search('давлен', null, own).own;
    expect(r).toHaveLength(1);
    expect(r[0].kind === 'own' && r[0].snippet).toContain('давление');
  });
});
