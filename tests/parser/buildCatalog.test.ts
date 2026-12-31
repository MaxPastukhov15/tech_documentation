import { readFileSync } from 'node:fs';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument } from 'pdf-lib';
import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { buildCatalog } from '../../src/parser/buildCatalog';

const NOW = new Date('2026-12-11T10:00:00Z');

async function syntheticPdf(pages: string[][]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(readFileSync('tests/fixtures/PTSans-Regular.ttf'));
  for (const lines of pages) {
    const page = doc.addPage([400, 600]);
    // "name\tpage": the page number is a separate item in the right part of the column (as in the real index);
    // "@text": running footer at the bottom of the page.
    lines.forEach((l, i) => {
      if (l.startsWith('@')) { page.drawText(l.slice(1), { x: 20, y: 20, size: 12, font }); return; }
      const [name, num] = l.split('\t');
      page.drawText(name, { x: 20, y: 560 - i * 20, size: 12, font });
      if (num) page.drawText(num, { x: 150, y: 560 - i * 20, size: 12, font });
    });
  }
  return doc.save();
}

describe('real catalog', () => {
  let pdf: Uint8Array;
  beforeAll(() => { pdf = new Uint8Array(readFileSync('catalog/catalog.pdf')); });

  it('builds without errors', async () => {
    const { catalog, issues } = await buildCatalog(pdf, {}, NOW);
    expect(issues.filter(i => i.level === 'error')).toEqual([]);
    expect(catalog.pages.length).toBe(82);
    expect(catalog.version).toMatch(/^[0-9a-f]{12}$/);
    expect(catalog.pdfFile).toBe(`catalog-${catalog.version}.pdf`);
    expect(catalog.publishedAt).toBe(NOW.toISOString());
    expect(catalog.articles.length).toBe(248);
  }, 120000);

  it('does not warn about unnumbered articles', async () => {
    const { issues } = await buildCatalog(pdf, {}, NOW);
    const warnings = issues.filter(i => i.level === 'warning');
    expect(warnings.length).toBe(2);
    expect(warnings.some(w => w.message.includes('3081'))).toBe(true);
    expect(warnings.some(w => w.message.includes('2315'))).toBe(true);
  }, 120000);

  it('version depends on overrides', async () => {
    const a = await buildCatalog(pdf, {}, NOW);
    const b = await buildCatalog(pdf, { sectionLabels: {} , layout: 'ivaper' }, NOW);
    expect(a.catalog.version).not.toBe(b.catalog.version);
  }, 120000);

  it('applies page and article overrides', async () => {
    const { catalog } = await buildCatalog(pdf, { pages: { '55': { tile: 'shtapik' } }, articles: { hide: ['1001'] } }, NOW);
    expect(catalog.pages.find(p => p.printed === '55')!.tiles).toEqual(['shtapik']);
    expect(catalog.articles.find(a => a.id === '1001')).toBeUndefined();
  }, 120000);
});

describe('synthetic catalog', () => {
  it('errors when the index is missing', async () => {
    const pdf = await syntheticPdf([['Обычный текст'], ['Другой текст']]);
    const { issues } = await buildCatalog(pdf, {}, NOW);
    expect(issues.some(i => i.level === 'error' && i.message.includes('Перечень артикулов не найден'))).toBe(true);
  });

  it('accepts a missing index for generic layout', async () => {
    const pdf = await syntheticPdf([['Обычный текст', '20'], ['Другой текст', '21']]);
    const { issues, catalog } = await buildCatalog(pdf, { layout: 'generic' }, NOW);
    expect(issues.filter(i => i.level === 'error')).toEqual([]);
    expect(catalog.layout).toBe('generic');
  });

  it('errors on an unreadable pdf', async () => {
    const { issues } = await buildCatalog(new Uint8Array([1, 2, 3]), {}, NOW);
    expect(issues.some(i => i.level === 'error')).toBe(true);
  });

  // pdf page i+1 carries printed number i+21 (offset 20); `null` means no number on the page
  const numbered = (n: number, text = 'Текст страницы'): string[] => [text, `@${n + 20}`];

  it('blocks when more than 10% of index articles are unmapped', async () => {
    const body = [1, 2, 3, 4, 5].map(n => numbered(n));
    const records = ['1001', '1002', '1003', '1004', '1005'].map(id => `${id} Рама 66 мм\t99`);
    const pdf = await syntheticPdf([...body, ['ПЕРЕЧЕНЬ АРТИКУЛОВ', ...records, '@26']]);
    const { issues } = await buildCatalog(pdf, {}, NOW);
    const errors = issues.filter(i => i.level === 'error');
    expect(errors.map(e => e.message)).toEqual([expect.stringContaining('Не сопоставлено со страницей 5 из 5')]);
  });

  it('does not block when few index articles are unmapped', async () => {
    const body = [1, 2, 3, 4, 5].map(n => numbered(n, `${1000 + n} Рама ${n} мм`));
    const records = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `${1000 + n} Рама ${n} мм\t${n <= 5 ? 20 + n : 21}`);
    records.push('1099 Рама 99 мм\t99');
    const pdf = await syntheticPdf([...body, ['ПЕРЕЧЕНЬ АРТИКУЛОВ', ...records, '@26']]);
    const { issues } = await buildCatalog(pdf, {}, NOW);
    expect(issues.filter(i => i.level === 'error')).toEqual([]);
    expect(issues.some(i => i.level === 'warning' && i.message.includes('1099'))).toBe(true);
  });

  it('blocks when printed numbers are undetected on more than 10% of text pages', async () => {
    const pages = [1, 2, 3, 4].map(n => numbered(n));
    for (let i = 0; i < 6; i++) pages.push([`Страница без номера ${i}`]);
    const pdf = await syntheticPdf(pages);
    const { issues } = await buildCatalog(pdf, { layout: 'generic' }, NOW);
    const errors = issues.filter(i => i.level === 'error');
    expect(errors.map(e => e.message)).toEqual([expect.stringContaining('Печатный номер не определён')]);
  });
});
