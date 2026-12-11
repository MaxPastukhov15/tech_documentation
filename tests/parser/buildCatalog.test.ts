import { readFileSync } from 'node:fs';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument } from 'pdf-lib';
import { beforeAll, describe, expect, it } from 'vitest';
import { buildCatalog } from '../../src/parser/buildCatalog';

const NOW = new Date('2026-12-11T10:00:00Z');

async function syntheticPdf(pages: string[][]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = await doc.embedFont(readFileSync('tests/fixtures/PTSans-Regular.ttf'));
  for (const lines of pages) {
    const page = doc.addPage([400, 600]);
    lines.forEach((l, i) => page.drawText(l, { x: 20, y: 560 - i * 20, size: 12, font }));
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
    expect(catalog.articles.length).toBeGreaterThan(200);
  }, 120000);

  it('does not warn about unnumbered articles', async () => {
    const { issues } = await buildCatalog(pdf, {}, NOW);
    expect(issues.filter(i => i.level === 'warning').length).toBeLessThanOrEqual(2);
  }, 120000);

  it('version depends on overrides', async () => {
    const a = await buildCatalog(pdf, {}, NOW);
    const b = await buildCatalog(pdf, { sectionLabels: {} , layout: 'ivaper' }, NOW);
    expect(a.catalog.version).not.toBe(b.catalog.version);
  }, 120000);

  it('applies page and article overrides', async () => {
    const { catalog } = await buildCatalog(pdf, { pages: { '55': { tile: 'shtapik' } }, articles: { hide: ['1001'] } }, NOW);
    expect(catalog.pages.find(p => p.printed === '55')!.tile).toBe('shtapik');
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
});
