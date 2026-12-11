import type { Article, CatalogData } from '../parser/types';

export interface OwnPageText { fileId: string; fileName: string; pdfPage: number; text: string }
export type SearchHit =
  | { kind: 'article'; article: Article; printed: string | null }
  | { kind: 'own'; fileId: string; fileName: string; pdfPage: number; snippet: string };

export function normalize(q: string): string {
  return q.toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}+*\s]/gu, ' ').replace(/\s+/g, ' ').trim();
}

const nospace = (s: string) => s.replace(/\s+/g, '');

/** 3 = exact, 2 = prefix, 1 = name words, 0 = no match */
function score(a: Article, q: string, words: string[]): number {
  const qn = nospace(q);
  let best = 0;
  for (const raw of [...a.numbers, a.id]) {
    const n = normalize(raw);
    const parts = [n, ...n.split(' ')];
    if (nospace(n) === qn || parts.includes(q)) return 3;
    if (nospace(n).startsWith(qn) || parts.some(p => p.startsWith(q))) best = 2;
  }
  if (best) return best;
  const nameWords = normalize(a.name).split(' ');
  return words.every(w => nameWords.some(nw => nw.startsWith(w))) ? 1 : 0;
}

export function search(
  q: string, catalog: CatalogData | null, own: OwnPageText[], limit = 50,
): { catalog: SearchHit[]; own: SearchHit[] } {
  const nq = normalize(q);
  if (!nq) return { catalog: [], own: [] };
  const words = nq.split(' ');

  const cat: SearchHit[] = [];
  if (catalog) {
    const printedByPage = new Map(catalog.pages.map(p => [p.pdfPage, p.printed]));
    cat.push(...catalog.articles
      .map(article => ({ article, s: score(article, nq, words) }))
      .filter(x => x.s > 0)
      .sort((a, b) => b.s - a.s || a.article.id.localeCompare(b.article.id, 'ru', { numeric: true }))
      .slice(0, limit)
      .map(({ article }): SearchHit => ({ kind: 'article', article, printed: printedByPage.get(article.pdfPage) ?? null })));
  }

  const ownHits: SearchHit[] = [];
  for (const p of own) {
    if (ownHits.length >= limit) break;
    const text = p.text.replace(/\s+/g, ' ');
    const i = text.toLowerCase().replace(/ё/g, 'е').indexOf(nq);
    if (i < 0) continue;
    ownHits.push({
      kind: 'own', fileId: p.fileId, fileName: p.fileName, pdfPage: p.pdfPage,
      snippet: text.slice(Math.max(0, i - 40), i + nq.length + 40),
    });
  }
  return { catalog: cat, own: ownHits };
}
