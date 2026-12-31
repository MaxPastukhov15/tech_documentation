import { describe, it, expect } from 'vite-plus/test';
import { normalize, search } from '../../src/app/search';
import type { Article, CatalogData } from '../../src/parser/types';

const art = (id: string, numbers: string[], name: string, pdfPage = 1): Article =>
  ({ id, numbers, name, pdfPage, alsoOn: [], system: null });

const catalog: CatalogData = {
  version: '1', publishedAt: '', pdfFile: '', layout: 'ivaper',
  pages: [{ pdfPage: 1, printed: '7', system: null, section: null, tile: null }],
  tree: [],
  articles: [
    art('3486', ['3486'], 'Профиль'),
    art('3005 EURO', ['3005'], 'Уплотнитель евро'),
    art('3005', ['3005'], 'Уплотнитель'),
    art('3510 + 3511', ['3510', '3511'], 'Комплект'),
    art('1124', ['1124'], 'Штапик 28.0 мм'),
    art('1200 040', ['1200 040'], 'Плоская планка 40 мм'),
    art('1200 050', ['1200 050'], 'Плоская планка 50 мм'),
    art('Рихтовочная пластина', [], 'Рихтовочная пластина'),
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
  it('printed page, empty query, null catalog', () => {
    const h = search('3486', catalog, []).catalog[0];
    expect(h.kind === 'article' && h.printed).toBe('7');
    expect(search('  ', catalog, [])).toEqual({ catalog: [], own: [] });
    expect(search('x', null, []).catalog).toEqual([]);
  });
  it('own pages with snippet', () => {
    const own = [{ fileId: 'f', fileName: 'F', pdfPage: 2, text: 'Рабочее давление 5 бар' }];
    const r = search('давлен', null, own).own;
    expect(r).toHaveLength(1);
    expect(r[0].kind === 'own' && r[0].snippet).toContain('давление');
  });
});
