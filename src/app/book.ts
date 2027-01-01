import type { Article, ArticleLocation, CatalogData, PageInfo } from '../parser/types';
import { TILES } from '../parser/sections';

/**
 * The one catalog the reader sees: all pages of 2027, then the pages of the other documents that
 * 2027 lacks. A page of another document whose articles are all in 2027 too is a duplicate and is
 * left out; a page with no articles, or with any article 2027 lacks, stays.
 */

/** A page of the catalog: a page of one of the PDFs. */
export interface Slot { doc: string; pdfPage: number }

export const BASE_DOC = '2027';

const books = new WeakMap<CatalogData, Slot[]>();

/** Articles on each page of each document, by `doc:pdfPage`. */
function articlesByPage(catalog: CatalogData): Map<string, Article[]> {
  const by = new Map<string, Article[]>();
  for (const a of catalog.articles) {
    for (const l of a.locations) {
      for (const p of new Set([l.pdfPage, ...l.alsoOn])) {
        const key = `${l.doc}:${p}`;
        const list = by.get(key);
        if (list) list.push(a); else by.set(key, [a]);
      }
    }
  }
  return by;
}

const inBase = (a: Article) => a.locations.some(l => l.doc === BASE_DOC);

export function bookOf(catalog: CatalogData): Slot[] {
  const known = books.get(catalog);
  if (known) return known;
  const by = articlesByPage(catalog);
  const base = catalog.documents.find(d => d.id === BASE_DOC);
  const docs = base ? [base, ...catalog.documents.filter(d => d !== base)] : catalog.documents;
  const book: Slot[] = [];
  for (const d of docs) {
    for (const p of d.pages) {
      const arts = by.get(`${d.id}:${p.pdfPage}`) ?? [];
      const duplicate = !!base && d !== base && arts.length > 0 && arts.every(inBase);
      if (!duplicate) book.push({ doc: d.id, pdfPage: p.pdfPage });
    }
  }
  books.set(catalog, book);
  return book;
}

export function pageOf(catalog: CatalogData, slot: Slot): PageInfo | undefined {
  return catalog.documents.find(d => d.id === slot.doc)?.pages.find(p => p.pdfPage === slot.pdfPage);
}

export function sectionOf(catalog: CatalogData, tileId: string, system?: string): Slot[] {
  return bookOf(catalog).filter(s => {
    const p = pageOf(catalog, s);
    return !!p && p.tiles.some(t => t === tileId) && (!system || p.system === system);
  });
}

/** '62' … '82', then 'all'. */
export function systemsOf(catalog: CatalogData, tileId: string): string[] {
  const all = sectionOf(catalog, tileId).map(s => pageOf(catalog, s)?.system).filter((x): x is NonNullable<typeof x> => !!x);
  return [...new Set(all)].sort();
}

export function indexOf(slots: Slot[], doc: string, pdfPage: number): number {
  return slots.findIndex(s => s.doc === doc && s.pdfPage === pdfPage);
}

export function homeOf(article: Article): ArticleLocation {
  return article.locations.find(l => l.doc === BASE_DOC) ?? article.locations[0];
}

/** The slot itself, or for a page left out the 2027 page of its first article there, or the first slot. */
export function slotFor(catalog: CatalogData, doc: string, pdfPage: number): Slot {
  const book = bookOf(catalog);
  const i = indexOf(book, doc, pdfPage);
  if (i >= 0) return book[i];
  const arts = articlesByPage(catalog).get(`${doc}:${pdfPage}`) ?? [];
  const base = arts.map(a => a.locations.find(l => l.doc === BASE_DOC)).find(l => !!l);
  return base ? { doc: base.doc, pdfPage: base.pdfPage } : book[0];
}

const tileLabel = (id: string) => TILES.find(t => t.id === id)?.label ?? id;

/** «Рамы · IVAPER 70»; «Каталог» for a page of no section. */
export function titleOf(catalog: CatalogData, slot: Slot): string {
  const p = pageOf(catalog, slot);
  const name = p?.section ?? (p?.tiles[0] ? tileLabel(p.tiles[0]) : null);
  if (!name) return 'Каталог';
  return p?.system && p.system !== 'all' ? `${name} · IVAPER ${p.system}` : name;
}
