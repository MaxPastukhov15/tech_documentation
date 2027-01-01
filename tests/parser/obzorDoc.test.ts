import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { extractPages } from '../../src/parser/extract';
import { parseObzorDoc } from '../../src/parser/obzorDoc';
import type { PageText, ParsedDoc, PdfLinkAnnot } from '../../src/parser/types';

describe('real obzor 2021', () => {
  let texts: PageText[];
  let links: PdfLinkAnnot[];
  let doc: ParsedDoc;
  beforeAll(async () => {
    ({ pages: texts, links } = await extractPages(new Uint8Array(readFileSync('catalog/obzor-2021.pdf'))));
    doc = parseObzorDoc(texts, links, {});
  }, 180000);

  const byCode = (code: string) => doc.pages.find(p => p.printed === code)!;
  const article = (id: string) => doc.articles.find(a => a.id === id);

  it('parses without errors', () => {
    expect(doc.issues.filter(i => i.level === 'error')).toEqual([]);
    expect(doc.pages).toHaveLength(129);
    expect(doc.articles.length).toBeGreaterThanOrEqual(200);
    expect(doc.tocPdfPage).toBe(7);
  });

  it('reads page codes and ignores false candidates', () => {
    expect(doc.pages[22].printed).toBe('1.02');
    expect(doc.pages.some(p => p.printed === '6.11')).toBe(false);
    expect(doc.pages.slice(0, 21).every(p => p.printed === null && p.system === 'all')).toBe(true);
    expect(doc.pages.slice(21).every(p => p.printed !== null)).toBe(true);
    expect(doc.pages[128].printed).toBe('6.07');
  });

  it('assigns systems and tiles by heading', () => {
    expect(byCode('1.04')).toMatchObject({ system: '62', tiles: ['ramy'] });
    expect(byCode('2.09')).toMatchObject({ system: '70', tiles: ['impost'], section: 'Импост' });
    expect(byCode('2.10').tiles).toEqual(['impost', 'shtapik']);
    expect(doc.pages[13]).toMatchObject({ tiles: ['laminaciya'], printed: null });
    expect(doc.pages[4].tiles).toEqual(['ispytaniya']);
    expect(doc.pages[11].tiles).toEqual(['oboznacheniya']);
    expect(doc.pages[12].tiles).toEqual(['oboznacheniya']); // mentions «РОЛЬСТАВНИ» in its text
    expect(doc.pages[0].tiles).toEqual([]);
    expect(doc.pages[6].tiles).toEqual([]);
    expect(byCode('5.08')).toMatchObject({ system: 'all', tiles: ['armirovanie'] });
    expect(byCode('6.01').tiles).toEqual(['rolstavni']);
  });

  it('lists every section of a page with several headings', () => {
    expect(byCode('2.10').section).toBe('Штульп, Штапик');
    expect(byCode('3.06').section).toBe('Импост, Штапик');
  });

  it('takes articles from the table of contents', () => {
    // TOC row of 1702: code 2.16, but its link goes to page 1.18; the link wins.
    expect(article('1702')!.pdfPage).toBe(39);
    expect(article('1702')!.alsoOn).toContain(67);
    expect(article('1004')!.pdfPage).toBe(56);
    expect(article('3152')).toBeDefined();
    expect(article('1052')).toBeUndefined();
    // links of these rows point back into the TOC: the page code is used instead
    expect(article('1020')!.pdfPage).toBe(56);
    expect(article('3716')!.pdfPage).toBe(42);
    expect(article('3005 EURO')!.numbers).toEqual(['3005']);
    expect(article('64030***')).toBeDefined();
  });

  it('indexes roller-shutter kits with a letter suffix, which the contents do not list', () => {
    for (const id of ['5020RU', '5021RU', '5023RU', '5023RS']) {
      const a = article(id)!;
      expect(a, id).toMatchObject({ system: 'all', numbers: [id] });
      expect(a.pdfPage).toBeGreaterThanOrEqual(123);
      expect(a.pdfPage).toBeLessThanOrEqual(126);
    }
  });
});

describe('obzor layout rules', () => {
  const page = (pdfPage: number, ...lines: string[]): PageText => ({ pdfPage, lines });
  const toc = page(1, 'ОГЛАВЛЕНИЕ ОБЗОРЫ ПРОФИЛЕЙ', '1.01 1001 рама оконная, 66 мм 62', '1 .0 2 1002 рама 62 70');

  it('maps TOC rows to pages by code and strips the system columns', () => {
    const doc = parseObzorDoc([toc, page(2, 'РАМЫ IVAPER 62', '1.01'), page(3, 'п. 6.11', 'СТВОРКИ IVAPER 62', '1.02')], [], {});
    expect(doc.pages.map(p => p.printed)).toEqual([null, '1.01', '1.02']);
    expect(doc.articles.map(a => [a.id, a.name, a.pdfPage])).toEqual([['1001', 'рама оконная, 66 мм', 2], ['1002', 'рама', 3]]);
    expect(doc.issues.filter(i => i.level === 'error')).toEqual([]);
  });

  it('reports a missing table of contents', () => {
    const doc = parseObzorDoc([page(1, 'РАМЫ IVAPER 62', '1.01')], [], {});
    expect(doc.issues).toContainEqual({ level: 'error', message: 'Оглавление не найдено' });
  });

  it('reports TOC rows without a page and pages without a code', () => {
    const doc = parseObzorDoc([toc, page(2, 'РАМЫ IVAPER 62', '1.01'), page(3, 'СТВОРКИ IVAPER 62')], [], {});
    const errors = doc.issues.filter(i => i.level === 'error').map(i => i.message);
    expect(errors).toEqual([
      expect.stringContaining('Код страницы не определён у 1 из 2'),
      expect.stringContaining('Не сопоставлено со страницей 1 из 2'),
    ]);
  });

  it('page with two headings lists both in section', () => {
    const doc = parseObzorDoc([toc, page(2, 'ШТУЛЬП IVAPER 70', '1052 штульп', 'ШТАПИК IVAPER 70', '1.01')], [], {});
    expect(doc.pages[1]).toMatchObject({ section: 'Штульп, Штапик', tiles: ['impost', 'shtapik'] });
  });

  it('keeps multi-word headings and two headings of one tile', () => {
    const doc = parseObzorDoc([
      toc,
      page(2, 'СОВМЕСТИМОСТЬ АРМИРОВАНИЙ', 'ПРОГРАММА ЛАМИНАЦИИ* ОСНОВНАЯ', '1.01'),
      page(3, 'ИМПОСТ IVAPER 62', 'ШТУЛЬП IVAPER 62', '1.02'),
    ], [], {});
    expect(doc.pages[1].section).toBe('Совместимость армирований, Программа ламинации');
    expect(doc.pages[2]).toMatchObject({ section: 'Импост, Штульп', tiles: ['impost'] });
  });

  it('continuation page takes only the last section', () => {
    const doc = parseObzorDoc([toc, page(2, 'ШТУЛЬП IVAPER 70', 'ШТАПИК IVAPER 70', '1.01'), page(3, '1.02'), page(4, '1.03')], [], {});
    for (const p of doc.pages.slice(2)) expect(p).toMatchObject({ section: 'Штапик', tiles: ['shtapik'] });
  });

  it('single heading keeps tile label', () => {
    const doc = parseObzorDoc([toc, page(2, 'РАМЫ IVAPER 70', '1.01'), page(3, 'ШТУЛЬП IVAPER 70', '1.02')], [], {});
    expect(doc.pages.slice(1).map(p => p.section)).toEqual(['Рамы', 'Импост']);
  });
});
