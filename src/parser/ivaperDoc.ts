import { detectPrintedNumbers } from './pageNumbers';
import { assignSections } from './sections';
import { mergeArticles, parseArticleIndex, scanAllPages } from './articles';
import { applyOverrides, type Overrides } from './overrides';
import type { BuildIssue, DocArticle, PageInfo, PageText, ParsedDoc } from './types';

const MAX_BAD_SHARE = 0.1;

/** Parses the 2027 catalog layout: pages, articles and build issues of one document. */
export function parseIvaperDoc(texts: PageText[], o: Overrides): ParsedDoc {
  const layout = o.layout ?? 'ivaper';
  const issues: BuildIssue[] = [];

  const printed = detectPrintedNumbers(texts).printed;
  let pages: PageInfo[] = assignSections(texts, printed);
  if (layout === 'generic') pages = pages.map(p => ({ ...p, tiles: [] }));

  const textPages = texts.filter(p => p.lines.length > 0).length;
  const undetected = texts.filter((p, i) => p.lines.length > 0 && printed[i] === null).length;
  if (textPages > 0 && undetected / textPages > MAX_BAD_SHARE) {
    issues.push({ level: 'error', message: `Печатный номер не определён у ${undetected} из ${textPages} страниц с текстом (> 10%)` });
  }

  const index = parseArticleIndex(texts);
  const scanned = scanAllPages(texts, printed);
  let articles: DocArticle[];
  if (index === null) {
    if (layout === 'ivaper') issues.push({ level: 'error', message: 'Перечень артикулов не найден' });
    articles = mergeArticles([], scanned, pages).articles;
  } else {
    const merged = mergeArticles(index, scanned, pages);
    articles = merged.articles;
    const unmapped = new Set(merged.unmapped);
    // Individual unmapped records are only warnings; the aggregate gate below decides. Other errors stay errors.
    for (const i of merged.issues) issues.push(unmapped.has(i) ? { ...i, level: 'warning' } : i);
    if (index.length > 0 && unmapped.size / index.length > MAX_BAD_SHARE) {
      issues.push({ level: 'error', message: `Не сопоставлено со страницей ${unmapped.size} из ${index.length} артикулов перечня (> 10%)` });
    }
  }

  const applied = applyOverrides(pages, articles, o);
  issues.push(...applied.issues);

  return { pages: applied.pages, articles: applied.articles, issues };
}
