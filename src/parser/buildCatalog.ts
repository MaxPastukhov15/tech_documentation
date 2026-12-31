import { createHash } from 'node:crypto';
import { extractPages } from './extract';
import { buildTree } from './sections';
import { parseIvaperDoc } from './ivaperDoc';
import type { Overrides } from './overrides';
import type { BuildIssue, CatalogData } from './types';

function emptyCatalog(layout: 'ivaper' | 'generic'): CatalogData {
  return { version: '', publishedAt: '', pdfFile: '', layout, pages: [], articles: [], tree: [] };
}

export async function buildCatalog(
  pdf: Uint8Array,
  o: Overrides,
  now: Date,
): Promise<{ catalog: CatalogData; issues: BuildIssue[] }> {
  const layout = o.layout ?? 'ivaper';
  let texts;
  try {
    texts = (await extractPages(pdf)).pages;
  } catch (e) {
    const issues: BuildIssue[] = [{ level: 'error', message: `PDF не читается: ${e instanceof Error ? e.message : String(e)}` }];
    return { catalog: emptyCatalog(layout), issues };
  }
  const doc = parseIvaperDoc(texts, o);

  const version = createHash('sha256').update(pdf).update(JSON.stringify(o)).digest('hex').slice(0, 12);
  const catalog: CatalogData = {
    version,
    publishedAt: now.toISOString(),
    pdfFile: `catalog-${version}.pdf`,
    layout,
    pages: doc.pages,
    articles: doc.articles,
    tree: buildTree(doc.pages),
  };
  return { catalog, issues: doc.issues };
}
