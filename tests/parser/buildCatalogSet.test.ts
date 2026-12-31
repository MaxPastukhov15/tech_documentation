import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import fontkit from '@pdf-lib/fontkit';
import { PDFDocument } from 'pdf-lib';
import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { buildCatalogSet } from '../../src/parser/buildCatalogSet';
import type { Overrides } from '../../src/parser/overrides';
import { articleHomesOf } from '../../src/parser/pageLinks';
import type { Article, BuildIssue, CatalogData, DocSource } from '../../src/parser/types';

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

const source = (id: string, layout: DocSource['layout'] = 'ivaper'): DocSource =>
  ({ id, title: `Документ ${id}`, file: `${id}.pdf`, layout, overrides: `overrides-${id}.json` });

const build = (pdf: Uint8Array, overrides: Overrides = {}, layout: DocSource['layout'] = 'ivaper') =>
  buildCatalogSet([{ source: source('2027', layout), pdf, overrides }], NOW);

const hash = (pdf: Uint8Array): string => createHash('sha256').update(pdf).digest('hex').slice(0, 12);

// pdf page i+1 carries printed number i+21 (offset 20); `null` means no number on the page
const numbered = (n: number, text = 'Текст страницы'): string[] => [text, `@${n + 20}`];

describe('real documents', () => {
  let catalog: CatalogData;
  let issues: BuildIssue[];

  beforeAll(async () => {
    const sources: DocSource[] = JSON.parse(readFileSync('catalog/documents.json', 'utf8'));
    const inputs = sources.map(s => ({
      source: s,
      pdf: new Uint8Array(readFileSync(`catalog/${s.file}`)),
      overrides: JSON.parse(readFileSync(`catalog/${s.overrides}`, 'utf8')) as Overrides,
    }));
    ({ catalog, issues } = await buildCatalogSet(inputs, NOW));
  }, 180000);

  const of = (doc: string) => catalog.articles.filter(a => a.locations.some(l => l.doc === doc));

  it('builds both documents without errors', () => {
    expect(issues.filter(i => i.level === 'error')).toEqual([]);
    expect(catalog.documents.map(d => d.id)).toEqual(['2021', '2027']);
    expect(catalog.documents.map(d => d.pages.length)).toEqual([129, 82]);
    expect(catalog.version).toMatch(/^[0-9a-f]{12}$/);
    expect(catalog.publishedAt).toBe(NOW.toISOString());
    for (const d of catalog.documents) {
      expect(d.pdfHash).toMatch(/^[0-9a-f]{12}$/);
      expect(d.pdfFile).toBe(`${d.id}-${d.pdfHash}.pdf`);
      expect(d.pdfBytes).toBe(readFileSync(`catalog/${d.id === '2021' ? 'obzor-2021' : 'catalog'}.pdf`).byteLength);
    }
    expect(catalog.documents.map(d => d.layout)).toEqual(['obzor', 'ivaper']);
    expect(catalog.documents[0].tocPdfPage).toBe(7);
    expect(of('2027').length).toBe(248);
  });

  it('keeps one tree node per document', () => {
    expect(catalog.tree.map(n => n.label)).toEqual(catalog.documents.map(d => d.title));
    expect(catalog.tree.every(n => n.children.length > 0)).toBe(true);
  });

  it('does not warn about unnumbered articles', () => {
    const warnings = issues.filter(i => i.level === 'warning' && i.message.startsWith('2027: '));
    expect(warnings.length).toBe(2);
    expect(warnings.some(w => w.message.includes('3081'))).toBe(true);
    expect(warnings.some(w => w.message.includes('2315'))).toBe(true);
  });

  it('shared article has two locations', () => {
    const shared = catalog.articles.filter(a => a.id === '3486');
    expect(shared.length).toBe(1);
    expect(shared[0].locations.map(l => l.doc)).toEqual(['2021', '2027']);
    expect(new Set(catalog.articles.map(a => a.id)).size).toBe(catalog.articles.length);
  });

  it('all links point to existing pages', () => {
    const ids = new Set(catalog.articles.map(a => a.id));
    for (const d of catalog.documents) {
      const pages = new Set(d.pages.map(p => p.pdfPage));
      const entries = Object.entries(d.links);
      expect(entries.length).toBeGreaterThan(10);
      for (const [from, links] of entries) {
        expect(pages.has(Number(from))).toBe(true);
        for (const l of links) {
          if (l.kind === 'goto') expect(pages.has(l.pdfPage)).toBe(true);
          else expect(ids.has(l.articleId)).toBe(true);
        }
      }
    }
  });
});

describe('articleHomesOf', () => {
  const at = (doc: string, pdfPage: number) => ({ doc, pdfPage, name: 'x', alsoOn: [], system: null });
  const article = (id: string, numbers: string[], ...locations: Article['locations']): Article => ({ id, numbers, locations });

  it('keys full ids before numbers and orders homes by document', () => {
    const homes = articleHomesOf([
      article('3005 EURO', ['3005'], at('2021', 9)),
      article('3005', ['3005'], at('2027', 4), at('2021', 8)),
      article('646****', ['646'], at('2021', 5)),
      article('пластины', [], at('2021', 6)),
    ], ['2021', '2027']);
    expect([...homes.keys()].sort()).toEqual(['3005', '3005 EURO', '646', '646****']);
    expect(homes.get('3005')).toEqual({ articleId: '3005', homes: [{ doc: '2021', pdfPage: 8 }, { doc: '2027', pdfPage: 4 }] });
    expect(homes.get('3005 EURO')).toEqual({ articleId: '3005 EURO', homes: [{ doc: '2021', pdfPage: 9 }] });
    expect(homes.get('646****')!.articleId).toBe('646****');
    expect(homes.get('646')!.articleId).toBe('646****');
  });

  it('orders homes by document even when the number pass adds an earlier document', () => {
    const homes = articleHomesOf([
      article('3005 EURO', ['3005'], at('2021', 9)),
      article('3005', ['3005'], at('2027', 4)),
    ], ['2021', '2027']);
    expect(homes.get('3005')).toEqual({ articleId: '3005', homes: [{ doc: '2021', pdfPage: 9 }, { doc: '2027', pdfPage: 4 }] });
  });
});

describe('synthetic catalog', () => {
  it('errors when the index is missing', async () => {
    const pdf = await syntheticPdf([['Обычный текст'], ['Другой текст']]);
    const { issues } = await build(pdf);
    expect(issues.some(i => i.level === 'error' && i.message.includes('Перечень артикулов не найден'))).toBe(true);
  });

  it('accepts a missing index for generic layout', async () => {
    const pdf = await syntheticPdf([['Обычный текст', '20'], ['Другой текст', '21']]);
    const { issues, catalog } = await build(pdf, { layout: 'generic' });
    expect(issues.filter(i => i.level === 'error')).toEqual([]);
    expect(catalog.documents[0].layout).toBe('generic');
  });

  it('errors on an unreadable pdf', async () => {
    const { issues } = await build(new Uint8Array([1, 2, 3]));
    expect(issues.some(i => i.level === 'error')).toBe(true);
  });

  it('blocks when more than 10% of index articles are unmapped', async () => {
    const body = [1, 2, 3, 4, 5].map(n => numbered(n));
    const records = ['1001', '1002', '1003', '1004', '1005'].map(id => `${id} Рама 66 мм\t99`);
    const pdf = await syntheticPdf([...body, ['ПЕРЕЧЕНЬ АРТИКУЛОВ', ...records, '@26']]);
    const { issues } = await build(pdf);
    const errors = issues.filter(i => i.level === 'error');
    expect(errors.map(e => e.message)).toEqual([expect.stringContaining('Не сопоставлено со страницей 5 из 5')]);
  });

  it('does not block when few index articles are unmapped', async () => {
    const body = [1, 2, 3, 4, 5].map(n => numbered(n, `${1000 + n} Рама ${n} мм`));
    const records = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `${1000 + n} Рама ${n} мм\t${n <= 5 ? 20 + n : 21}`);
    records.push('1099 Рама 99 мм\t99');
    const pdf = await syntheticPdf([...body, ['ПЕРЕЧЕНЬ АРТИКУЛОВ', ...records, '@26']]);
    const { issues } = await build(pdf);
    expect(issues.filter(i => i.level === 'error')).toEqual([]);
    expect(issues.some(i => i.level === 'warning' && i.message.includes('1099'))).toBe(true);
  });

  it('blocks when printed numbers are undetected on more than 10% of text pages', async () => {
    const pages = [1, 2, 3, 4].map(n => numbered(n));
    for (let i = 0; i < 6; i++) pages.push([`Страница без номера ${i}`]);
    const pdf = await syntheticPdf(pages);
    const { issues } = await build(pdf, { layout: 'generic' });
    const errors = issues.filter(i => i.level === 'error');
    expect(errors.map(e => e.message)).toEqual([expect.stringContaining('Печатный номер не определён')]);
  });

  const indexed = async (): Promise<Uint8Array> => syntheticPdf([
    numbered(1, '1001 Рама 66 мм'),
    numbered(2, 'см 1001 здесь'),
    ['ПЕРЕЧЕНЬ АРТИКУЛОВ', '1001 Рама 66 мм\t21', '@23'],
  ]);

  it('version changes when one pdf changes, pdfHash of the other stays', async () => {
    const one = await syntheticPdf([numbered(1)]);
    const two = await syntheticPdf([numbered(2)]);
    const changed = await syntheticPdf([numbered(3)]);
    const set = async (second: Uint8Array) => (await buildCatalogSet([
      { source: source('a', 'generic'), pdf: one, overrides: {} },
      { source: source('b', 'generic'), pdf: second, overrides: {} },
    ], NOW)).catalog;
    const before = await set(two);
    const after = await set(changed);
    expect(after.version).not.toBe(before.version);
    expect(before.documents.map(d => d.pdfHash)).toEqual([hash(one), hash(two)]);
    expect(after.documents.map(d => d.pdfHash)).toEqual([hash(one), hash(changed)]);
  });

  it('version depends on overrides and on the document list', async () => {
    const pdf = await syntheticPdf([numbered(1)]);
    const a = (await build(pdf, {}, 'generic')).catalog.version;
    expect((await build(pdf, { sectionLabels: {} }, 'generic')).catalog.version).not.toBe(a);
    const renamed = await buildCatalogSet([{ source: { ...source('2027', 'generic'), title: 'Другое' }, pdf, overrides: {} }], NOW);
    expect(renamed.catalog.version).not.toBe(a);
  });

  it('applies page and article overrides', async () => {
    const pdf = await indexed();
    const { catalog } = await build(pdf, { pages: { '22': { tile: 'shtapik' } }, articles: { hide: ['1001'] } });
    expect(catalog.documents[0].pages[1].tiles).toEqual(['shtapik']);
    expect(catalog.articles).toEqual([]);
    expect(catalog.documents[0].links).toEqual({});
  });

  it('applies links.ignore by printed page and warns about an unknown page', async () => {
    const pdf = await indexed();
    const plain = await build(pdf);
    expect(plain.catalog.documents[0].links[2]).toMatchObject([{ kind: 'article', articleId: '1001' }]);
    const ignored = await build(pdf, { links: { ignore: [{ page: '22', article: '1001' }, { page: '99', article: '1001' }] } });
    expect(ignored.catalog.documents[0].links[2]).toBeUndefined();
    expect(ignored.issues.some(i => i.level === 'warning' && i.message.includes('«99»'))).toBe(true);
  });
});
