import { matchRecordStart, mergeArticles, scanPageArticles, type IndexRecord, type ScannedArticle } from './articles';
import { applyOverrides, type Overrides } from './overrides';
import { TILES } from './sections';
import type { BuildIssue, PageInfo, PageText, ParsedDoc, PdfLinkAnnot, SystemId, TextItem, TileId } from './types';

// Layout of the 2021 "profile overview": page codes "chapter.page", a linked table of contents at the start.

const MAX_BAD_SHARE = 0.1;
const TOC_TITLE = 'ОГЛАВЛЕНИЕ';
const CHAPTER_SYSTEM: Record<string, SystemId> = { '1': '62', '2': '70', '3': '74', '4': '82', '5': 'all', '6': 'all' };

const HEADINGS: [RegExp, TileId][] = ([
  ['РАМЫ', 'ramy'],
  ['СТВОРКИ', 'stvorki'],
  ['ИМПОСТ|ШТУЛЬП', 'impost'],
  ['ШТАПИК', 'shtapik'],
  ['УПЛОТНЕНИЯ', 'uplotneniya'],
  ['РАСШИРИТЕЛИ', 'rasshiriteli'],
  ['СОЕДИНИТЕЛИ', 'soediniteli'],
  ['АРМИРОВАНИЯ|СОВМЕСТИМОСТЬ АРМИРОВАНИЙ', 'armirovanie'],
  ['КОМПЛЕКТУЮЩИЕ', 'komplektuyushchie'],
  ['МУЛЬТИСИСТЕМНЫЕ АРТИКУЛЫ', 'multi'],
  ['РОЛЬСТАВНИ', 'rolstavni'],
  ['ПРОГРАММА ЛАМИНАЦИИ|ИНФОРМАЦИЯ: ПЛЁНКИ', 'laminaciya'],
  ['ОСНОВНАЯ КОМБИНАЦИЯ|РЕЗУЛЬТАТЫ ИСПЫТАНИЙ', 'ispytaniya'],
  ['ПРИМЕРЫ СОЕДИНЕНИЯ ЭЛЕМЕНТОВ|ПРИМЕРЫ ИСПОЛЬЗОВАНИЯ', 'primery'],
  ['УСЛОВНЫЕ ОБОЗНАЧЕНИЯ', 'oboznacheniya'],
] as const).map(([words, tile]) => [new RegExp(`^(?:${words})(?![А-ЯЁ])`), tile]);

interface Heading { name: string; tile: TileId } // name: the printed heading words, "Совместимость армирований"

/** Headings on a page, in reading order. A heading starts its line; mentions inside text do not count. */
function headings(lines: string[]): Heading[] {
  const out: Heading[] = [];
  for (const line of lines) {
    for (const [re, tile] of HEADINGS) {
      const words = re.exec(line)?.[0];
      if (!words) continue;
      const name = words[0] + words.slice(1).toLowerCase();
      if (!out.some(h => h.name === name)) out.push({ name, tile });
      break;
    }
  }
  return out;
}

const tileLabel = (tile: TileId): string => TILES.find(t => t.id === tile)!.label;

// ------------------------------------------------------------ page codes

const CODE = /(?<![\d.])([1-6])\.(\d{2})(?![\d.])/g;
const FOOTER_BAND = 0.05; // fraction of page height: the page code is printed at the very bottom

const codeOf = (chapter: number, n: number): string => `${chapter}.${String(n).padStart(2, '0')}`;

/** The footer code; without one, the next code in sequence, or else the first code on a heading line. */
function pageCode(p: PageText, previous: string | null): string | null {
  const footer = p.items
    ?.filter(i => i.y < p.height! * FOOTER_BAND)
    .map(i => i.str.replace(/\s/g, ''))
    .find(s => /^[1-6]\.\d{2}$/.test(s));
  if (footer) return footer;
  const [chapter, n] = previous === null ? [0, 0] : previous.split('.').map(Number);
  const expected = previous === null ? [codeOf(1, 1)] : [codeOf(chapter, n + 1), codeOf(chapter + 1, 1)];
  const found = p.lines.flatMap(l => l.match(CODE) ?? []);
  const next = expected.find(e => found.includes(e));
  if (next) return next;
  return p.lines.filter(l => headings([l]).length > 0).flatMap(l => l.match(CODE) ?? [])[0] ?? null;
}

function parsePages(texts: PageText[], isToc: (p: PageText) => boolean): PageInfo[] {
  const out: PageInfo[] = [];
  let previous: string | null = null; // last detected code
  let carried: Pick<PageInfo, 'section' | 'tiles'> = { section: null, tiles: [] }; // last section of the previous page
  for (const p of texts) {
    if (isToc(p)) {
      out.push({ pdfPage: p.pdfPage, printed: null, system: 'all', section: 'Оглавление', tiles: [] });
      continue;
    }
    const printed = pageCode(p, previous);
    if (printed !== null) previous = printed;
    const found = headings(p.lines);
    let tiles = [...new Set(found.map(h => h.tile))];
    // One heading is named by its tile; a page with several lists them as printed.
    let section = found.length > 1 ? found.map(h => h.name).join(', ') : found[0] ? tileLabel(found[0].tile) : null;
    // A coded page without a heading continues the last section of the previous page of the same chapter.
    if (found.length === 0 && printed !== null && out[out.length - 1]?.printed?.[0] === printed[0]) {
      ({ section, tiles } = carried);
    }
    const last = found[found.length - 1];
    carried = found.length > 1 ? { section: last.name, tiles: [last.tile] } : { section, tiles };
    out.push({ pdfPage: p.pdfPage, printed, system: printed === null ? 'all' : CHAPTER_SYSTEM[printed[0]], section, tiles });
  }
  return out;
}

// ------------------------------------------------------------- page scan

// "5020RU комплект короба 175*220": kit ids with a two-letter suffix, a form only this layout has.
const SUFFIXED_ROW = /^(\d{4}[A-Z]{2})\s+([а-яё].*)$/;

function scanObzorPage(p: PageText): ScannedArticle[] {
  const suffixed = p.lines.flatMap(line => {
    const m = SUFFIXED_ROW.exec(line);
    return m ? [{ id: m[1], name: m[2] }] : [];
  });
  return [...scanPageArticles(p), ...suffixed];
}

// ------------------------------------------------------ table of contents

const ROW_TOLERANCE = 2;
// "2.04 1001 рама оконная и дверная, 66 мм 70"; the PDF sometimes splits the code: "2 .1 6"
const TOC_ROW = /^([1-6])\s?\.\s?(\d)\s?(\d)\s+(.+)$/;
const SYSTEM_COLUMNS = /(?:\s+(?:62|70|74|82))+$/;

interface Row { text: string; center: number | null } // center: fraction of page height from the top

function rows(p: PageText): Row[] {
  if (!p.items || !p.height) return p.lines.map(text => ({ text, center: null }));
  const grouped: TextItem[][] = [];
  for (const it of [...p.items].sort((a, b) => b.y - a.y)) {
    const row = grouped.find(r => Math.abs(r[0].y - it.y) <= ROW_TOLERANCE);
    if (row) row.push(it);
    else grouped.push([it]);
  }
  return grouped.map(r => ({
    center: (p.height! - r[0].y - (r[0].h ?? 0) / 2) / p.height!,
    text: r.sort((a, b) => a.x - b.x).map(i => i.str).join(' ').replace(/\s+/g, ' ').trim(),
  }));
}

/**
 * One record per table-of-contents row. The page is the target of the row's link, else the page with
 * the row's code. When they differ, the one where scanning finds the article wins (link first).
 */
function tocRecords(
  tocPages: PageText[],
  links: PdfLinkAnnot[],
  pages: PageInfo[],
  scanned: Map<number, ScannedArticle[]>,
): { records: IndexRecord[]; issues: BuildIssue[] } {
  const records: IndexRecord[] = [];
  const issues: BuildIssue[] = [];
  const printedOf = new Map(pages.map(p => [p.pdfPage, p.printed]));
  const pdfByCode = new Map<string, number>();
  for (const p of pages) if (p.printed !== null && !pdfByCode.has(p.printed)) pdfByCode.set(p.printed, p.pdfPage);

  for (const page of tocPages) {
    const pageLinks = links.filter(l => l.pdfPage === page.pdfPage);
    for (const row of rows(page)) {
      const m = TOC_ROW.exec(row.text);
      if (!m) continue;
      const code = `${m[1]}.${m[2]}${m[3]}`;
      const rest = m[4].replace(SYSTEM_COLUMNS, '').trim();
      const numbered = matchRecordStart(rest);
      // Rows without an article number ("рихтовочные пластины") are found by name, as in the 2027 index.
      if (!numbered && !/^[а-яё]/i.test(rest)) continue;
      const { id, name } = numbered ?? { id: rest, name: rest };

      const center = row.center;
      let link = center === null ? undefined
        : pageLinks.find(l => center >= l.rect[1] && center <= l.rect[3])?.destPdfPage;
      // Some rows link back into the table of contents itself: such a link says nothing.
      if (link !== undefined && !printedOf.get(link)) {
        issues.push({ level: 'warning', message: `Артикул ${id}: ссылка оглавления ведёт на pdf ${link} без кода, используется код ${code}` });
        link = undefined;
      }
      const byCode = pdfByCode.get(code);
      const shows = (pdf: number | undefined): boolean =>
        pdf !== undefined && !!scanned.get(pdf)?.some(s => s.id === id && s.name);
      const chosen = shows(link) ? link : shows(byCode) ? byCode : (link ?? byCode);
      if (link !== undefined && byCode !== undefined && link !== byCode) {
        issues.push({ level: 'warning', message: `Артикул ${id}: ссылка оглавления (pdf ${link}) и код ${code} (pdf ${byCode}) расходятся, выбран pdf ${chosen}` });
      }
      records.push({ id, name, printedPage: (chosen !== undefined && printedOf.get(chosen)) || code });
    }
  }
  return { records, issues };
}

// ------------------------------------------------------------- document

/** Parses the 2021 overview layout: pages, articles and build issues of one document. */
export function parseObzorDoc(texts: PageText[], links: PdfLinkAnnot[], o: Overrides): ParsedDoc {
  const issues: BuildIssue[] = [];
  const isToc = (p: PageText): boolean => p.lines.slice(0, 2).some(l => l.includes(TOC_TITLE));
  const tocPages = texts.filter(isToc);
  const pages = parsePages(texts, isToc);

  // Chapter pages: everything from the first coded page on.
  const first = pages.findIndex(p => p.printed !== null);
  const chapterPages = first < 0 ? [] : pages.slice(first).filter((_, i) => !isToc(texts[first + i]));
  const uncoded = chapterPages.filter(p => p.printed === null).length;
  if (first < 0) issues.push({ level: 'error', message: 'Коды страниц не найдены' });
  else if (uncoded / chapterPages.length > MAX_BAD_SHARE) {
    issues.push({ level: 'error', message: `Код страницы не определён у ${uncoded} из ${chapterPages.length} страниц глав (> 10%)` });
  }

  const scanned = new Map<number, ScannedArticle[]>();
  for (const p of texts) if (pages[p.pdfPage - 1].printed !== null) scanned.set(p.pdfPage, scanObzorPage(p));

  const toc = tocRecords(tocPages, links, pages, scanned);
  if (toc.records.length === 0) issues.push({ level: 'error', message: 'Оглавление не найдено' });
  issues.push(...toc.issues);

  const merged = mergeArticles(toc.records, scanned, pages);
  const unmapped = new Set(merged.unmapped);
  // Individual unmapped rows are only warnings; the aggregate gate below decides.
  for (const i of merged.issues) issues.push(unmapped.has(i) ? { ...i, level: 'warning' } : i);
  if (toc.records.length > 0 && unmapped.size / toc.records.length > MAX_BAD_SHARE) {
    issues.push({ level: 'error', message: `Не сопоставлено со страницей ${unmapped.size} из ${toc.records.length} строк оглавления (> 10%)` });
  }

  // A suffixed id is its own number: "5023RU" and "5023RS" are different kits.
  const articles = merged.articles.map(a => (/^\d{4}[A-Z]{2}$/.test(a.id) ? { ...a, numbers: [a.id] } : a));

  const applied = applyOverrides(pages, articles, o);
  issues.push(...applied.issues);

  return { pages: applied.pages, articles: applied.articles, tocPdfPage: tocPages[0]?.pdfPage, issues };
}
