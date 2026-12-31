import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { extractPages } from '../../src/parser/extract';
import { detectPrintedNumbers } from '../../src/parser/pageNumbers';
import { assignSections } from '../../src/parser/sections';
import { articleNumbers, mergeArticles, parseArticleIndex, scanAllPages, scanPageArticles } from '../../src/parser/articles';
import type { PageInfo, PageText } from '../../src/parser/types';

describe('articleNumbers', () => {
  it('splits composite ids', () => {
    expect(articleNumbers('3510 + 3511')).toEqual(['3510', '3511']);
    expect(articleNumbers('3005 EURO')).toEqual(['3005']);
    expect(articleNumbers('ELITE XT Комплект короба')).toEqual([]);
    expect(articleNumbers('1200 040')).toEqual(['1200 040']);
    expect(articleNumbers('65025***')).toEqual(['65025']);
  });
});

describe('synthetic', () => {
  it('returns null without an index page', () => {
    expect(parseArticleIndex([{ pdfPage: 1, lines: ['Просто текст'] }])).toBeNull();
  });
  it('parses single-column lines without geometry', () => {
    const pages: PageText[] = [{ pdfPage: 5, lines: ['ПЕРЕЧЕНЬ АРТИКУЛОВ', '1001 Рама 66 мм 31', '1151 Уплотнение для стекла', '4.5 - 5.5 мм 53', '87'] }];
    expect(parseArticleIndex(pages)).toEqual([
      { id: '1001', name: 'Рама 66 мм', printedPage: '31' },
      { id: '1151', name: 'Уплотнение для стекла 4.5 - 5.5 мм', printedPage: '53' },
    ]);
  });
  it('scans id lines but not measurements', () => {
    const page: PageText = { pdfPage: 3, lines: ['1052 Створка дверная 105 мм', '103 мм 25', '1150 Уплотнение притвора 1151 Уплотнение для стекла', 'для 3727'] };
    expect(scanPageArticles(page).map(a => a.id)).toEqual(['1052', '1150', '1151']);
  });
});

describe('real catalog', () => {
  let pages: PageText[];
  let infos: PageInfo[];
  let idx: NonNullable<ReturnType<typeof parseArticleIndex>>;
  let merged: ReturnType<typeof mergeArticles>;
  let scanned: ReturnType<typeof scanAllPages>;
  beforeAll(async () => {
    pages = (await extractPages(new Uint8Array(readFileSync('catalog/catalog.pdf')))).pages;
    infos = assignSections(pages, detectPrintedNumbers(pages).printed);
    idx = parseArticleIndex(pages)!;
    scanned = scanAllPages(pages, infos.map(i => i.printed));
    merged = mergeArticles(idx, scanned, infos);
    const unmapped = merged.issues.filter(i => i.level === 'error').length;
    const onlyScan = merged.articles.filter(a => !idx.some(r => r.id === a.id)).length;
    console.log(`ARTICLES total=${merged.articles.length} index=${idx.length} onlyScan=${onlyScan} unmappedIndex=${unmapped} warnings=${merged.issues.filter(i => i.level === 'warning').length}`);
  }, 60000);

  it('parses index records', () => {
    expect(idx.find(a => a.id === '1001')).toEqual({ id: '1001', name: 'Рама оконная и дверная 66 мм', printedPage: '31' });
    expect(idx.find(a => a.id === '1151')!.name).toBe('Уплотнение для стекла 4.5 - 5.5 мм');
    expect(idx.find(a => a.id === '1241')).toMatchObject({ name: 'Статический соединительный профиль', printedPage: '65' });
    expect(idx.find(a => a.id === '1193')).toMatchObject({ name: 'Фальш-накладка с уплотнением 65*9 мм', printedPage: '74' });
    expect(idx.find(a => a.id === '1052')).toMatchObject({ name: 'Створка дверная 103 мм', printedPage: '33' });
    expect(idx.find(a => a.id === '3510 + 3511')).toMatchObject({ printedPage: '28' });
    expect(idx.find(a => a.id === '3005 EURO')).toMatchObject({ printedPage: '18' });
    expect(idx.find(a => a.id === '1200 040')).toMatchObject({ printedPage: '76' });
    expect(idx.find(a => a.id === '1190')).toMatchObject({ printedPage: '74' });
    expect(idx.find(a => a.id === '2325')).toMatchObject({ name: 'Декоративный закрывающий профиль', printedPage: '62' });
    expect(idx.find(a => a.id === '2500')!.name).toBe('Саморез 4.8 * 38 мм для установки 2505 в 2040');
    expect(idx.find(a => a.id === '67827')!.name).toBe('Фальш-накладка с уплотнением А=27 мм, В=8 мм');
    expect(idx.find(a => a.id === 'Рихтовочная пластина')).toMatchObject({ name: 'Рихтовочная пластина', printedPage: '74' });
    expect(idx.find(a => a.id === '3536')).toMatchObject({ printedPage: '74' });
    expect(idx.filter(a => a.id === '1409').map(a => a.printedPage)).toEqual(['26', '36']);
  });

  it('merges index and scan', () => {
    const { articles } = merged;
    const a1052 = articles.find(a => a.id === '1052')!;
    expect(a1052.pdfPage).toBe(25);
    expect(a1052.name).toBe('Створка дверная 103 мм');
    expect(articles.find(a => a.id === '1700')!.alsoOn.length).toBeGreaterThanOrEqual(2);
    expect(articles.filter(a => a.id.startsWith('3005')).map(a => a.id).sort()).toEqual(['3005', '3005 EURO']);
    const comp = articles.find(a => a.id === '3510 + 3511')!;
    expect(comp.numbers).toEqual(['3510', '3511']);
    const rih = articles.find(a => a.id === 'Рихтовочная пластина')!;
    expect(rih.numbers).toEqual([]);
    expect(rih.pdfPage).toBe(66);
    const elite = articles.filter(a => a.id.startsWith('ELITE XT Комплект короба'));
    expect(elite.length).toBeGreaterThanOrEqual(1);
    for (const e of elite) { expect(e.numbers).toEqual([]); expect(e.pdfPage).toBeGreaterThanOrEqual(73); expect(e.pdfPage).toBeLessThanOrEqual(77); }
    expect(scanned.has(79)).toBe(false);
    // index typos: 3081 is listed on 32 but the article is on printed 23 (pdf 15)
    expect(articles.find(a => a.id === '3081')!.pdfPage).toBe(15);
    expect(merged.issues.some(i => i.level === 'warning' && i.message.includes('3081'))).toBe(true);
    expect(articles.find(a => a.id === '1534')!.alsoOn.length).toBeGreaterThanOrEqual(2);
    expect(articles.find(a => a.id === '1001')).toMatchObject({ pdfPage: 23, system: '70' });
  });

  it('is mostly matched', () => {
    expect(merged.articles.length).toBeGreaterThan(200);
    expect(merged.issues.filter(i => i.level === 'error').length / idx.length).toBeLessThan(0.1);
  });
});
