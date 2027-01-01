import { createHash } from 'node:crypto';
import { extractPages } from './extract';
import { parseIvaperDoc } from './ivaperDoc';
import { parseObzorDoc } from './obzorDoc';
import type { Overrides } from './overrides';
import { articleHomesOf, findPageLinks, type ArticleHomes } from './pageLinks';
import { buildTree } from './sections';
import type {
  Article, BuildIssue, CatalogData, DocInfo, DocSource, PageLink, PageText, ParsedDoc, PdfLinkAnnot,
} from './types';

export interface DocInput { source: DocSource; pdf: Uint8Array; overrides: Overrides }

interface Parsed extends DocInput { texts: PageText[]; annots: PdfLinkAnnot[]; doc: ParsedDoc; layout: DocSource['layout'] }

const shortHash = (hash: ReturnType<typeof createHash>): string => hash.digest('hex').slice(0, 12);

async function parseDoc(input: DocInput): Promise<Parsed> {
  const { source, pdf, overrides } = input;
  const layout = source.layout === 'obzor' ? 'obzor' : (overrides.layout ?? source.layout);
  let extracted: Awaited<ReturnType<typeof extractPages>>;
  try {
    extracted = await extractPages(pdf);
  } catch (e) {
    const message = `PDF не читается: ${e instanceof Error ? e.message : String(e)}`;
    return { ...input, layout, texts: [], annots: [], doc: { pages: [], articles: [], issues: [{ level: 'error', message }] } };
  }
  const { pages: texts, links: annots } = extracted;
  const doc = layout === 'obzor'
    ? parseObzorDoc(texts, annots, overrides)
    : parseIvaperDoc(texts, { ...overrides, layout });
  return { ...input, layout, texts, annots, doc };
}

/** One entry per article id; the documents' order gives the order of locations. */
function mergeDocArticles(docs: Parsed[]): Article[] {
  const byId = new Map<string, Article>();
  for (const { source, doc } of docs) {
    for (const { id, numbers, name, pdfPage, alsoOn, system } of doc.articles) {
      const article = byId.get(id) ?? { id, numbers: [], locations: [] };
      byId.set(id, article);
      article.numbers = [...new Set([...article.numbers, ...numbers])];
      if (!article.locations.some(l => l.doc === source.id)) {
        article.locations.push({ doc: source.id, name, pdfPage, alsoOn, system });
      }
    }
  }
  return [...byId.values()];
}

/** Tappable places of every page of one document; links without a target are dropped with a warning. */
function docLinks(
  { source, overrides, texts, annots, doc }: Parsed,
  homes: ArticleHomes,
  articleIds: Set<string>,
): { links: Record<number, PageLink[]>; issues: BuildIssue[] } {
  const issues: BuildIssue[] = [];
  const warn = (message: string): void => { issues.push({ level: 'warning', message }); };
  const ignore = overrides.links?.ignore ?? [];
  for (const i of ignore) {
    if (!doc.pages.some(p => p.printed === i.page)) warn(`Поправка links.ignore для страницы «${i.page}»: такой печатной страницы нет`);
  }

  const pageNumbers = new Set(doc.pages.map(p => p.pdfPage));
  const links: Record<number, PageLink[]> = {};
  for (const text of texts) {
    const printed = doc.pages.find(p => p.pdfPage === text.pdfPage)?.printed;
    const found = findPageLinks(source.id, text, annots, homes, ignore.filter(i => i.page === printed));
    const kept = found.filter(l => {
      if (l.kind === 'goto' ? pageNumbers.has(l.pdfPage) : articleIds.has(l.articleId)) return true;
      const target = l.kind === 'goto' ? `страницу pdf ${l.pdfPage}` : `артикул ${l.articleId}`;
      warn(`Ссылка на pdf ${text.pdfPage} отброшена: ${target} не найти`);
      return false;
    });
    if (kept.length > 0) links[text.pdfPage] = kept;
  }
  return { links, issues };
}

/** Builds the single catalog of all documents of catalog/documents.json. */
export async function buildCatalogSet(inputs: DocInput[], now: Date): Promise<{ catalog: CatalogData; issues: BuildIssue[] }> {
  const docs: Parsed[] = [];
  for (const input of inputs) docs.push(await parseDoc(input));

  const articles = mergeDocArticles(docs);
  // Links need the homes of all documents, so they are found after the merge.
  const homes = articleHomesOf(articles, docs.map(d => d.source.id));
  const articleIds = new Set(articles.map(a => a.id));

  const issues: BuildIssue[] = [];
  const documents: DocInfo[] = [];
  for (const d of docs) {
    const { links, issues: linkIssues } = docLinks(d, homes, articleIds);
    for (const i of [...d.doc.issues, ...linkIssues]) issues.push({ ...i, message: `${d.source.id}: ${i.message}` });
    const pdfHash = shortHash(createHash('sha256').update(d.pdf));
    documents.push({
      id: d.source.id,
      title: d.source.title,
      layout: d.layout,
      pdfFile: `${d.source.id}-${pdfHash}.pdf`,
      pdfBytes: d.pdf.byteLength,
      pdfHash,
      pages: d.doc.pages,
      links,
      tocPdfPage: d.doc.tocPdfPage,
    });
  }

  const tree = documents.map(d => {
    const children = buildTree(d.pages);
    return { label: d.title, pdfPage: children[0]?.pdfPage ?? 1, children };
  });
  // Phones download the catalog only when the version changes, so it covers what is built and not
  // only the inputs: a change of the parser must reach them too. Nothing of the time of the build.
  const built = { documents, articles, tree };
  const version = createHash('sha256')
    .update(JSON.stringify([inputs.map(i => [i.source, i.overrides]), built]));
  const catalog: CatalogData = { version: shortHash(version), publishedAt: now.toISOString(), ...built };
  return { catalog, issues };
}
