import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { extractPages } from '../../src/parser/extract';
import { parseIvaperDoc } from '../../src/parser/ivaperDoc';
import { parseObzorDoc } from '../../src/parser/obzorDoc';
import { findPageLinks, resolveArticleLink, type ArticleHomes } from '../../src/parser/pageLinks';
import type { DocArticle, PageLink, PageText, ParsedDoc, PdfLinkAnnot, TextItem } from '../../src/parser/types';

/** A 1000x1000 page with 10 pt per character; rows are [y, text, x?]. */
const page = (pdfPage: number, ...rows: [number, string, number?][]): PageText => ({
  pdfPage, lines: rows.map(r => r[1]), width: 1000, height: 1000,
  items: rows.map(([y, str, x = 100]) => ({ str, x, y, w: str.length * 10, h: 10 })),
});

const homes: ArticleHomes = new Map(
  ['1001', '1500', '1702', '2013', '9003', '30673', '5023RU', '5023', '1200 040'].map(n => [
    n, { articleId: n, homes: [{ doc: '2021', pdfPage: 9 }] },
  ]),
);
homes.set('1052', { articleId: '1052', homes: [{ doc: '2027', pdfPage: 4 }] });

const articles = (links: PageLink[]) => links.flatMap(l => (l.kind === 'article' ? [l.articleId] : []));
const find = (p: PageText, annots: PdfLinkAnnot[] = [], ignore: { article: string; nth?: number }[] = []) =>
  findPageLinks('2021', p, annots, homes, ignore);

describe('findPageLinks', () => {
  it('links article on another page', () => {
    expect(find(page(1, [500, 'см 1702']))).toEqual([
      { kind: 'article', articleId: '1702', rect: [0.13, 0.49, 0.17, 0.5] },
    ]);
  });

  it('skips article on its own home page', () => {
    expect(find(page(9, [500, '1702']))).toEqual([]);
    expect(articles(findPageLinks('2027', page(9, [500, '1702']), [], homes, []))).toEqual(['1702']);
  });

  it('matches whole words only, including suffixed and spaced ids', () => {
    expect(articles(find(page(1, [500, '5023RU и 1200 040, A1702, 17020'])))).toEqual(['5023RU', '1200 040']);
  });

  it('does not glue a label printed twice into a number', () => {
    homes.set('2020', { articleId: '2020', homes: [] });
    expect(find(page(1, [500, '20'], [500, '20']))).toEqual([]);
    homes.delete('2020');
  });

  it('counts comma lists', () => {
    expect(articles(find(page(1, [500, '1001, 1702,1500.'])))).toEqual(['1001', '1702', '1500']);
  });

  it.each([
    '1500*1300 мм', '1500 * 1300', '30673-2013', '2013–2015', '1001/1702', '1001 × 1500', '100х1500',
    'RAL 9003', 'RAL 9003, 1001', 'ГОСТ 30673', 'ГОСТ Р 30673', 'п. 1001', '1,1500', '1500,5', '2.1001',
    '1500 мм', 'L = 1500', '2013 г.',
  ])('does not link %s', text => {
    expect(find(page(1, [500, text]))).toEqual([]);
  });

  it('sees a neighbour in the next item of the row', () => {
    expect(find(page(1, [500, 'RAL'], [500, '9003', 140]))).toEqual([]);
    expect(find(page(1, [500, '1500'], [500, '*1300', 141]))).toEqual([]);
  });

  it('spaced slash list links every number', () => {
    expect(articles(find(page(1, [500, '1001 / 1702 / 1500'])))).toEqual(['1001', '1702', '1500']);
  });

  it('unspaced slash is not a link', () => {
    for (const text of ['1500/1001', '1500/ 1001', '1500 /1001']) expect(find(page(1, [500, text]))).toEqual([]);
  });

  it('masked id token links', () => {
    const masked: ArticleHomes = new Map();
    for (const [key, id] of [['646****', '646****'], ['646', '646****'], ['71******', '71******'], ['71', '71******']]) {
      masked.set(key, { articleId: id, homes: [{ doc: '2021', pdfPage: 9 }] });
    }
    const on = (text: string) => articles(findPageLinks('2021', page(1, [500, text]), [], masked, []));
    expect(on('646**** сгибаемый, 71****** уголок')).toEqual(['646****', '71******']);
    expect(on('646****сгибаемый')).toEqual(['646****']);
    expect(on('646** или 646*5 или 1646**** или 71 или 71**')).toEqual([]);
  });

  it('longest id wins (3005 EURO)', () => {
    const euro: ArticleHomes = new Map([
      ['3005', { articleId: '3005', homes: [{ doc: '2021', pdfPage: 8 }] }],
      ['3005 EURO', { articleId: '3005 EURO', homes: [{ doc: '2021', pdfPage: 9 }] }],
    ]);
    const on = (pdfPage: number) => findPageLinks('2021', page(pdfPage, [500, '3005 EURO и 3005']), [], euro, []);
    expect(on(1)).toEqual([
      { kind: 'article', articleId: '3005 EURO', rect: [0.1, 0.49, 0.19, 0.5] },
      { kind: 'article', articleId: '3005', rect: [0.22, 0.49, 0.26, 0.5] },
    ]);
    // On the page of 3005 EURO its number must not be linked to the plain article instead.
    expect(articles(on(9))).toEqual(['3005']);
  });

  it('clamps rects to the page', () => {
    const [link] = find(page(1, [995, '1702', -20]));
    expect(link.rect).toEqual([0, 0, 0.02, 0.005]);
  });

  it('goto wins over overlapping number', () => {
    const goto: PdfLinkAnnot = { pdfPage: 1, rect: [0, 0.48, 0.5, 0.52], destPdfPage: 30 };
    const other: PdfLinkAnnot = { pdfPage: 2, rect: [0, 0, 1, 1], destPdfPage: 5 };
    expect(find(page(1, [500, '1702']), [goto, other])).toEqual([{ kind: 'goto', pdfPage: 30, rect: goto.rect }]);
  });

  it('ignore with nth removes only that occurrence', () => {
    const p = page(1, [300, '1702'], [500, '1702 1001']);
    const tops = (links: PageLink[]) => links.map(l => [l.kind === 'article' && l.articleId, l.rect[1]]);
    expect(tops(find(p, [], [{ article: '1702', nth: 1 }]))).toEqual([['1001', 0.49], ['1702', 0.69]]);
    expect(tops(find(p, [], [{ article: '1702', nth: 2 }]))).toEqual([['1702', 0.49], ['1001', 0.49]]);
    expect(articles(find(p, [], [{ article: '1702' }]))).toEqual(['1001']);
  });

  it('article missing in this document links to the other document', () => {
    expect(articles(find(page(1, [500, '1052'])))).toEqual(['1052']);
    expect(resolveArticleLink('1052', '2021', homes)).toEqual({ doc: '2027', pdfPage: 4 });
    expect(resolveArticleLink('1702', '2021', homes)).toEqual({ doc: '2021', pdfPage: 9 });
    expect(resolveArticleLink('0000', '2021', homes)).toBeNull();
  });
});

describe('real documents', () => {
  const docs: { id: string; texts: PageText[]; links: PdfLinkAnnot[]; parsed: ParsedDoc }[] = [];
  const real: ArticleHomes = new Map();
  const found: { doc: string; page: PageText; links: PageLink[] }[] = [];

  beforeAll(async () => {
    for (const [id, file] of [['2021', 'catalog/obzor-2021.pdf'], ['2027', 'catalog/catalog.pdf']]) {
      const { pages, links } = await extractPages(new Uint8Array(readFileSync(file)));
      const parsed = id === '2021' ? parseObzorDoc(pages, links, {}) : parseIvaperDoc(pages, {});
      docs.push({ id, texts: pages, links, parsed });
    }
    // Full ids first, so "3005" stays the plain article even when "3005 EURO" also has that number.
    for (const keys of [(a: DocArticle) => [a.id], (a: DocArticle) => a.numbers]) {
      for (const d of docs) {
        for (const a of d.parsed.articles.filter(x => x.numbers.length > 0)) {
          for (const key of keys(a)) {
            const entry = real.get(key) ?? { articleId: a.id, homes: [] };
            if (!entry.homes.some(h => h.doc === d.id)) entry.homes.push({ doc: d.id, pdfPage: a.pdfPage });
            real.set(key, entry);
          }
        }
      }
    }
    for (const d of docs) {
      for (const p of d.texts) found.push({ doc: d.id, page: p, links: findPageLinks(d.id, p, d.links, real, []) });
    }
  }, 180000);

  /** Source text of the row around a link, with the linked characters wrapped in [ ]. */
  function around(p: PageText, [left, top, right, bottom]: PageLink['rect']): string {
    const cx = ((left + right) / 2) * p.width!;
    const cy = (1 - (top + bottom) / 2) * p.height!;
    const inside = (i: TextItem, x: number) => x >= i.x - 0.5 && x <= i.x + i.w! + 0.5;
    const host = p.items!.find(i => cy >= i.y - 0.5 && cy <= i.y + i.h! + 0.5 && inside(i, cx))!;
    const row = p.items!.filter(i => Math.abs(i.y - host.y) <= 2).sort((a, b) => a.x - b.x);
    const at = (x: number) => Math.round(((x - host.x) / host.w!) * host.str.length);
    const from = Math.max(0, at(left * p.width!));
    const to = Math.min(host.str.length, at(right * p.width!));
    const k = row.indexOf(host);
    const before = row.slice(0, k).map(i => i.str).join(' ') + ' ' + host.str.slice(0, from);
    const after = host.str.slice(to) + ' ' + row.slice(k + 1).map(i => i.str).join(' ');
    return `${before.slice(-20)}[${host.str.slice(from, to)}]${after.slice(0, 20)}`;
  }

  it('ignores numbers inside sizes, GOST and RAL on both real documents', () => {
    const bad: string[] = [];
    let total = 0;
    for (const f of found) {
      for (const l of f.links) {
        if (l.kind !== 'article') continue;
        total++;
        const text = around(f.page, l.rect);
        if (/(?<![а-яё])[*×–—-]\s*\[|\]\s*[*×–—-]|(?<! )\/\s*\[|\/\[|\]\/|\]\s*\/(?! )|(ГОСТ(\s+Р)?|RAL)\s*\[/.test(text)) bad.push(`${f.doc} p${f.page.pdfPage}: ${text}`);
      }
    }
    expect(total).toBeGreaterThan(200);
    expect(bad).toEqual([]);
  });

  it('1702 on 2.09 is a link', () => {
    const p = docs[0].parsed.pages.find(x => x.printed === '2.09')!;
    const links = found.find(f => f.doc === '2021' && f.page.pdfPage === p.pdfPage)!.links;
    expect(articles(links)).toContain(real.get('1702')!.articleId);
    expect(resolveArticleLink('1702', '2021', real)).toEqual({ doc: '2021', pdfPage: 39 });
  });

  it('keeps every produced rect inside the page', () => {
    const outside = found.flatMap(f => f.links).filter(l =>
      l.rect.some(v => v < 0 || v > 1) || l.rect[2] <= l.rect[0] || l.rect[3] <= l.rect[1]);
    expect(outside).toEqual([]);
  });
});
