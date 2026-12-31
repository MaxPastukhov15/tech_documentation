import type { Article, PageLink, PageText, PdfLinkAnnot, Rect, TextItem } from './types';

export interface LinkTarget { doc: string; pdfPage: number }
/**
 * Where each article is described: its main page in every document, in document order. Keys are the texts
 * that become links: every article number, plus the full id of numbered articles ("3005 EURO", "646****").
 */
export type ArticleHomes = Map<string, { articleId: string; homes: LinkTarget[] }>;

const ROW_TOLERANCE = 2;
const COLUMN_GAP = 40; // pt: a wider gap starts an unrelated cell or column
const TOUCHING = 0.5; // pt: items closer than this continue one word
const MIN_NUMBER = 3; // "71******" gives the number "71", which in text is just a size

const WORD = '0-9A-Za-zА-Яа-яЁё';
const SIGN = '[*×\\-–—]';
// "1500/1300" is a size; a slash spaced on both sides ("8009 / 7470") separates a list.
// A comma or period next to 1-3 digits is a decimal ("0,646"); next to another article number it is a list.
const SIGN_BEFORE = new RegExp(`(?:${SIGN}|\\d\\s*[xхXХ]|=)\\s*$|(?<!\\s)/\\s*$|/$|(?<!\\d)\\d{1,3}[.,]$`);
const SIGN_AFTER = new RegExp(`^(?:\\s*(?:${SIGN}|[xхXХ]\\s*\\d)|\\.\\d|,\\d{1,3}(?!\\d)|/|\\s+/(?!\\s))`);
// "RAL 9003, 9016": the whole list belongs to the word before it.
const STANDARD_BEFORE = /(?:ГОСТ(?:\s*Р)?|RAL|(?<![А-Яа-яЁё])п\.)\s*(?:\d+\s*[,;]\s*)*$/;
const UNIT_AFTER = /^\s*(?:мм|см|м2|м²|м|кг|Па|г\.|год)(?![А-Яа-яЁё])/;

interface Row { text: string; boxes: ({ left: number; right: number; y: number; h: number } | null)[] }

/** Text of the page row by row (cells split at column gaps), with the box of every character. */
function textRows(items: TextItem[]): Row[] {
  const grouped: TextItem[][] = [];
  for (const it of [...items].sort((a, b) => b.y - a.y)) {
    const row = grouped.find(r => Math.abs(r[0].y - it.y) <= ROW_TOLERANCE);
    if (row) row.push(it);
    else grouped.push([it]);
  }
  const out: Row[] = [];
  for (const group of grouped) {
    let row: Row | null = null;
    let end = 0;
    let previous: TextItem | null = null;
    for (const it of group.sort((a, b) => a.x - b.x)) {
      // Some labels are printed twice in the same place; glued together they would read as a number.
      if (previous && previous.str === it.str && it.x - previous.x <= TOUCHING) continue;
      previous = it;
      const w = it.w ?? 0;
      if (!row || it.x - end > COLUMN_GAP) out.push((row = { text: '', boxes: [] }));
      else if (it.x - end > TOUCHING) { row.text += ' '; row.boxes.push(null); }
      for (let i = 0; i < it.str.length; i++) {
        row.boxes.push({ left: it.x + (w * i) / it.str.length, right: it.x + (w * (i + 1)) / it.str.length, y: it.y, h: it.h ?? 0 });
      }
      row.text += it.str;
      end = it.x + w;
    }
  }
  return out;
}

const clamp = (v: number): number => Math.min(1, Math.max(0, v));
const clampRect = (r: Rect): Rect => [clamp(r[0]), clamp(r[1]), clamp(r[2]), clamp(r[3])];
const hasArea = (r: Rect): boolean => r[2] > r[0] && r[3] > r[1];
const overlaps = (a: Rect, b: Rect): boolean => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3];

/**
 * Keys every article by its full id first, then by each of its numbers, so "3005" stays the plain article
 * even when "3005 EURO" also has that number. Name-only rows (no numbers) are never linked.
 */
export function articleHomesOf(articles: Article[], docOrder: string[]): ArticleHomes {
  const homes: ArticleHomes = new Map();
  const numbered = articles.filter(a => a.numbers.length > 0);
  for (const keys of [(a: Article) => [a.id], (a: Article) => a.numbers]) {
    for (const doc of docOrder) {
      for (const a of numbered) {
        const at = a.locations.find(l => l.doc === doc);
        if (!at) continue;
        for (const key of keys(a)) {
          const entry = homes.get(key) ?? { articleId: a.id, homes: [] };
          if (!entry.homes.some(h => h.doc === doc)) entry.homes.push({ doc, pdfPage: at.pdfPage });
          homes.set(key, entry);
        }
      }
    }
  }
  // The number pass can add an earlier document to a key that a later document created.
  for (const { homes: targets } of homes.values()) targets.sort((a, b) => docOrder.indexOf(a.doc) - docOrder.indexOf(b.doc));
  return homes;
}

/** Matches any key of `homes`, the longest first: "3005 EURO" wins over "3005". */
function keyPattern(homes: ArticleHomes): RegExp | null {
  const keys = [...homes.keys()].filter(k => k.length >= MIN_NUMBER).sort((a, b) => b.length - a.length);
  if (keys.length === 0) return null;
  const any = keys.map(k => {
    const end = k.endsWith('*') ? '(?![\\d*])' : `(?![${WORD}])`;
    return k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s+') + end;
  });
  return new RegExp(`(?<![${WORD}])(?:${any.join('|')})`, 'g');
}

/**
 * Tappable places of one page: the PDF's own links and every article number that is described elsewhere.
 * `ignore` lists the overrides of this page; `nth` counts an article's links top to bottom, left to right.
 */
export function findPageLinks(
  doc: string,
  page: PageText,
  annots: PdfLinkAnnot[],
  homes: ArticleHomes,
  ignore: { article: string; nth?: number }[],
): PageLink[] {
  const gotos = annots
    .filter(a => a.pdfPage === page.pdfPage)
    .map(a => ({ kind: 'goto' as const, pdfPage: a.destPdfPage, rect: clampRect(a.rect) }))
    .filter(g => hasArea(g.rect));

  const pattern = keyPattern(homes);
  const { width, height, items } = page;
  if (!pattern || !width || !height || !items) return gotos;

  const found: { number: string; articleId: string; rect: Rect }[] = [];
  for (const row of textRows(items)) {
    for (const m of row.text.matchAll(pattern)) {
      const before = row.text.slice(0, m.index);
      const after = row.text.slice(m.index + m[0].length);
      if (SIGN_BEFORE.test(before) || SIGN_AFTER.test(after) || STANDARD_BEFORE.test(before) || UNIT_AFTER.test(after)) continue;
      const key = m[0].replace(/\s+/g, ' ');
      const entry = homes.get(key)!;
      if (entry.homes.some(h => h.doc === doc && h.pdfPage === page.pdfPage)) continue;
      const first = row.boxes[m.index]!;
      const last = row.boxes[m.index + m[0].length - 1]!;
      const rect = clampRect([first.left / width, (height - first.y - first.h) / height, last.right / width, (height - first.y) / height]);
      if (hasArea(rect) && !gotos.some(g => overlaps(g.rect, rect))) found.push({ number: key, articleId: entry.articleId, rect });
    }
  }
  found.sort((a, b) => a.rect[1] - b.rect[1] || a.rect[0] - b.rect[0]);

  const seen = new Map<string, number>();
  const kept = found.filter(f => {
    const nth = (seen.get(f.articleId) ?? 0) + 1;
    seen.set(f.articleId, nth);
    return !ignore.some(i => (i.article === f.number || i.article === f.articleId) && (i.nth === undefined || i.nth === nth));
  });
  return [...gotos, ...kept.map(f => ({ kind: 'article' as const, articleId: f.articleId, rect: f.rect }))];
}

/** The article's page in `fromDoc`, else in the first document that has it. */
export function resolveArticleLink(articleId: string, fromDoc: string, homes: ArticleHomes): LinkTarget | null {
  const targets = [...homes.values()].filter(e => e.articleId === articleId).flatMap(e => e.homes);
  return targets.find(t => t.doc === fromDoc) ?? targets[0] ?? null;
}
