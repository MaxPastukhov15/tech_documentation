import type { DocArticle, BuildIssue, PageInfo, PageText, TextItem } from './types';

export interface IndexRecord { id: string; name: string; printedPage: string }
export interface ScannedArticle { id: string; name: string }

const INDEX_TITLE = 'ПЕРЕЧЕНЬ АРТИКУЛОВ';

// "1200 040" | "71******" | "3510 + 3511" | "3005 EURO" | "1001"
const ID_START = /^(\d{4}\s\d{3}|\d{2,}\*+|\d{3,}(?:\s*\+\s*\d{3,})?(?:\s+[A-ZА-Я]{2,}(?=\s|$))?)(?:\s+(.*))?$/;
const UNIT_START = /^(?:мм|мл|см|м|шт|кг|г|л)(?=[\s.]|$)/i;
// A line that only lists article numbers ("1702 1703"): a reference to other articles, not a table row.
const BARE_IDS = /^\d{4}(?:\s+\d{4})*$/;
const LETTER_START = /^[A-Za-zА-Яа-яЁё]/;
// ID in the middle of a merged two-column line: 4+ digits followed by a capitalised Cyrillic word.
const MID_ID = /(?<=\s)(?<!\+\s)(\d{4,6}(?:\s*\+\s*\d{4,6})?(?:\s+[A-Z]{2,})?)\s+(?=[А-ЯЁ][а-яё])/g;
// "3482 / 1582 / 7482 / 2582 Резьбовая шпилька": several ids sharing one name.
const SLASH_IDS = /^(\d{4,6}(?:\s*\/\s*\d{4,6})+)\s+(?=[А-ЯЁ][а-яё])/;

function normId(raw: string): string {
  return raw.replace(/\s*\+\s*/g, ' + ').replace(/\s+/g, ' ').trim();
}

function validName(rest: string | undefined): rest is string {
  return !!rest && LETTER_START.test(rest) && !UNIT_START.test(rest);
}

export function matchRecordStart(text: string): { id: string; name: string } | null {
  const m = ID_START.exec(text.trim());
  if (!m || !validName(m[2])) return null;
  return { id: normId(m[1]), name: m[2] };
}

export function articleNumbers(id: string): string[] {
  const out: string[] = [];
  for (const part of id.split('+')) {
    const m = /^\s*(\d+(?:\s\d{3})?)/.exec(part);
    if (m) out.push(m[1]);
  }
  return out;
}

// ---------------------------------------------------------------- index

type Ev =
  | { kind: 'start'; id: string; name: string }
  | { kind: 'ghost'; name: string }
  | { kind: 'text'; text: string }
  | { kind: 'page'; page: number };

const HEADER_ITEM = /^(?:Профильные системы IVAPER.*|ПЕРЕЧЕНЬ АРТИКУЛОВ|Номер артикула\/название|Стр\.)$/;
// "б/н Рихтовочная пластина": a row without an article number. It is not searchable by number,
// so it is parsed only to keep its name and page from leaking into the previous record.
const NO_NUMBER = /^б\/н\s/i;
const COLUMN_HEADER = /^(?:Номер артикула\/название|Стр\.)$/;
const STRAY_GLYPH = /^[о0]$/; // decoration marks that the PDF puts into the index text
const ROW_TOLERANCE = 2;
const FOOTER_Y = 0.075; // fraction of page height
const START_SLACK = 5; // pt: record starts sit at the column's left edge, wrapped lines are indented
const PAGE_BAND = 0.3; // fraction of page width: page numbers sit at the right edge of each column

/** Events of one column of the two-column index, in reading order. */
function geometryEvents(items: TextItem[], origin: number, width: number): Ev[] {
  if (items.length === 0) return [];
  const colStart = Math.min(...items.map(i => i.x));
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: TextItem[][] = [];
  let rowY = Infinity;
  for (const it of sorted) {
    if (rows.length > 0 && Math.abs(rowY - it.y) <= ROW_TOLERANCE) rows[rows.length - 1].push(it);
    else { rows.push([it]); rowY = it.y; }
  }
  const events: Ev[] = [];
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x);
    row.forEach((it, i) => {
      const str = it.str.trim();
      if (/^\d{1,3}$/.test(str) && it.x - origin > PAGE_BAND * width) {
        const n = Number(str);
        if (n >= 1) events.push({ kind: 'page', page: n });
        return;
      }
      if (i === 0 && it.x <= colStart + START_SLACK) {
        const rec = matchRecordStart(str);
        if (rec) events.push({ kind: 'start', ...rec });
        else if (NO_NUMBER.test(str)) events.push({ kind: 'ghost', name: str });
        else if (!STRAY_GLYPH.test(str)) events.push({ kind: 'text', text: str }); // wrapped line that is not indented
        return;
      }
      if (!STRAY_GLYPH.test(str)) events.push({ kind: 'text', text: str });
    });
  }
  return events;
}

/** Events of a plain text page: one column, page number is the trailing integer of a line. */
function lineEvents(lines: string[]): Ev[] {
  const events: Ev[] = [];
  for (const raw of lines) {
    let line = raw.trim();
    if (HEADER_ITEM.test(line) || /^Номер артикула\/название/.test(line)) continue;
    if (/^(?:20\s*)?\d{1,3}$/.test(line)) continue; // running footer / page number
    const rec = matchRecordStart(line);
    let page: number | null = null;
    const tail = /^(.*\S)\s+(\d{1,3})$/.exec(rec ? rec.name : line);
    if (tail && Number(tail[2]) >= 1) {
      page = Number(tail[2]);
      if (rec) rec.name = tail[1];
      else line = tail[1];
    }
    if (rec) events.push({ kind: 'start', ...rec });
    else if (!STRAY_GLYPH.test(line)) events.push({ kind: 'text', text: line });
    if (page !== null) events.push({ kind: 'page', page });
  }
  return events;
}

function eventsToRecords(events: Ev[]): IndexRecord[] {
  const out: IndexRecord[] = [];
  let cur: { id: string | null; name: string; page: number | null } | null = null;
  const flush = (): void => {
    if (!cur) return;
    const name = cur.name.replace(/\s+/g, ' ').trim();
    // Unnumbered rows are found by name words: the name (without the "б/н" marker) is the id.
    const id = cur.id ?? name.replace(NO_NUMBER, '').trim();
    if (id) out.push({ id, name: cur.id ? name : id, printedPage: cur.page === null ? '' : String(cur.page) });
  };
  for (const ev of events) {
    if (ev.kind === 'start') { flush(); cur = { id: ev.id, name: ev.name, page: null }; }
    else if (ev.kind === 'ghost') { flush(); cur = { id: null, name: ev.name, page: null }; }
    else if (!cur) continue;
    else if (ev.kind === 'text') {
      // "соединитель-" + "ного" -> "соединительного"
      const wrapped = /[а-яё]-$/.test(cur.name) && /^[а-яё]/.test(ev.text);
      cur.name = wrapped ? cur.name.slice(0, -1) + ev.text : cur.name + ' ' + ev.text;
    }
    else if (cur.page === null) cur.page = ev.page;
  }
  flush();
  return out;
}

export function parseArticleIndex(pages: PageText[]): IndexRecord[] | null {
  const first = pages.findIndex(p => p.lines.some(l => l.includes(INDEX_TITLE)));
  if (first < 0) return null;
  const records: IndexRecord[] = [];
  for (const page of pages.slice(first)) {
    if (page.items && page.width && page.height) {
      const mid = page.width / 2;
      // Everything at or above the column-header row ("Номер артикула/название  Стр.") is running header.
      const headerRows = page.items.filter(i => COLUMN_HEADER.test(i.str.trim())).map(i => i.y);
      const headerY = headerRows.length > 0 ? Math.min(...headerRows) - 1 : Infinity;
      const body = page.items.filter(i => i.y >= page.height! * FOOTER_Y && i.y < headerY && !HEADER_ITEM.test(i.str.trim()));
      for (const [lo, hi, origin] of [[-Infinity, mid, 0], [mid, Infinity, mid]] as const) {
        const col = body.filter(i => i.x >= lo && i.x < hi);
        records.push(...eventsToRecords(geometryEvents(col, origin, page.width)));
      }
    } else {
      records.push(...eventsToRecords(lineEvents(page.lines)));
    }
  }
  return records;
}

// ----------------------------------------------------------------- scan

/** Scans every page before the index that has a printed number (the index itself is not scanned). */
export function scanAllPages(pages: PageText[], printed: (string | null)[]): Map<number, ScannedArticle[]> {
  const firstIndex = pages.findIndex(p => p.lines.some(l => l.includes(INDEX_TITLE)));
  const limit = firstIndex < 0 ? pages.length : firstIndex;
  const out = new Map<number, ScannedArticle[]>();
  for (const p of pages.slice(0, limit)) {
    if (printed[p.pdfPage - 1]) out.set(p.pdfPage, scanPageArticles(p));
  }
  return out;
}

// "ELITE XT Комплект короба 175*220, внутренняя ревизия": shutter-box kits have no article number.
const ELITE_MARK = /(?:^|\s)ELITE XT\s+Комплект короба/;
const ELITE_TITLE = /^Комплект короба\s+(\S+?)\.\s+(.+)$/;

function scanEliteKits(lines: string[]): ScannedArticle[] {
  if (!lines.some(l => ELITE_MARK.test(l))) return [];
  const out: ScannedArticle[] = [];
  for (const l of lines) {
    const m = ELITE_TITLE.exec(l.trim());
    if (!m) continue;
    const name = `ELITE XT Комплект короба ${m[1]}, ${m[2].charAt(0).toLowerCase()}${m[2].slice(1)}`;
    if (!out.some(o => o.id === name)) out.push({ id: name, name });
  }
  return out;
}

export function scanPageArticles(page: PageText): ScannedArticle[] {
  const found: ScannedArticle[] = scanEliteKits(page.lines);
  for (const raw of page.lines) {
    const line = raw.trim();
    if (BARE_IDS.test(line)) {
      for (const id of line.split(/\s+/)) if (!found.some(f => f.id === id)) found.push({ id, name: '' });
      continue;
    }
    const marks: { id: string; at: number; after: number }[] = [];
    const slash = SLASH_IDS.exec(line);
    if (slash) {
      const name = line.slice(slash[0].length);
      for (const id of slash[1].split('/')) if (!found.some(f => f.id === id.trim())) found.push({ id: id.trim(), name });
      continue;
    }
    const start = matchRecordStart(line);
    if (start) {
      const m = ID_START.exec(line)!;
      marks.push({ id: start.id, at: 0, after: m[1].length });
    }
    for (const m of line.matchAll(MID_ID)) {
      marks.push({ id: normId(m[1]), at: m.index!, after: m.index! + m[0].length });
    }
    marks.sort((a, b) => a.at - b.at);
    marks.forEach((mk, i) => {
      const end = i + 1 < marks.length ? marks[i + 1].at : line.length;
      const name = line.slice(mk.after, end).trim();
      const dup = found.findIndex(f => f.id === mk.id);
      if (dup < 0) found.push({ id: mk.id, name });
      else if (found[dup].name === '') found[dup].name = name; // a named hit upgrades an earlier bare reference
    });
  }
  return found;
}

// ---------------------------------------------------------------- merge

export function mergeArticles(
  index: IndexRecord[],
  scanned: Map<number, ScannedArticle[]>,
  pages: PageInfo[],
): { articles: DocArticle[]; issues: BuildIssue[]; unmapped: BuildIssue[] } {
  const issues: BuildIssue[] = [];
  // index records whose printed page does not exist in the document (subset of `issues`)
  const unmapped: BuildIssue[] = [];
  const pdfByPrinted = new Map<string, number>();
  for (const p of pages) if (p.printed !== null && !pdfByPrinted.has(p.printed)) pdfByPrinted.set(p.printed, p.pdfPage);
  const infoByPdf = new Map(pages.map(p => [p.pdfPage, p]));

  // pdf pages where scanning saw each id
  // Named hits are table rows and can create articles; nameless hits are bare references
  // ("recommended: 1702 1703") that only extend alsoOn of articles known from elsewhere.
  const scanPages = new Map<string, number[]>();
  const refPages = new Map<string, number[]>();
  const scanName = new Map<string, string>();
  for (const pdfPage of [...scanned.keys()].sort((a, b) => a - b)) {
    for (const s of scanned.get(pdfPage)!) {
      const target = s.name ? scanPages : refPages;
      target.set(s.id, [...(target.get(s.id) ?? []), pdfPage]);
      if (s.name && !scanName.has(s.id)) scanName.set(s.id, s.name);
    }
  }

  const byId = new Map<string, IndexRecord[]>();
  for (const r of index) byId.set(r.id, [...(byId.get(r.id) ?? []), r]);

  const articles: DocArticle[] = [];
  const build = (id: string, name: string, mapped: number[]): void => {
    const pdfPage = Math.min(...mapped);
    const also = new Set<number>([...mapped, ...(scanPages.get(id) ?? []), ...(refPages.get(id) ?? [])]);
    also.delete(pdfPage);
    articles.push({
      id,
      numbers: articleNumbers(id),
      name,
      pdfPage,
      alsoOn: [...also].sort((a, b) => a - b),
      system: infoByPdf.get(pdfPage)?.system ?? null,
    });
  };

  for (const [id, records] of byId) {
    const mapped: number[] = [];
    const suspect: number[] = [];
    for (const r of records) {
      const pdf = pdfByPrinted.get(r.printedPage);
      if (pdf === undefined) {
        const issue: BuildIssue = { level: 'error', message: `Артикул ${id}: страница «${r.printedPage}» из перечня не найдена в документе` };
        issues.push(issue);
        unmapped.push(issue);
        continue;
      }
      const pageScan = scanned.get(pdf);
      // Unnumbered articles (numbers: []) cannot be found by scanning, so they are never suspect.
      if (pageScan && articleNumbers(id).length > 0 && !pageScan.some(s => s.id === id && s.name)) suspect.push(pdf);
      else mapped.push(pdf);
    }
    const seen = scanPages.get(id) ?? [];
    // The catalog index has typos (e.g. 3081 listed on 32 instead of 23). When the listed page was
    // scanned and does not show the article, but exactly one other page does, that page wins.
    // With several candidates the choice is ambiguous, so the index page is kept.
    const useScan = mapped.length === 0 && seen.length === 1;
    for (const pdf of suspect) {
      const verdict = mapped.length > 0
        ? 'запись перечня пропущена, артикул указан и на другой странице'
        : useScan ? `используется найденная при сканировании pdf ${seen[0]}`
        : seen.length > 1 ? `найден на нескольких страницах (${seen.join(', ')}), оставлена страница из перечня`
        : 'оставлена страница из перечня';
      issues.push({ level: 'warning', message: `Артикул ${id}: на pdf ${pdf} (перечень) не найден при сканировании страницы; ${verdict}` });
    }
    if (mapped.length === 0) {
      if (useScan) mapped.push(seen[0]);
      else if (suspect.length > 0) mapped.push(...suspect);
      else if (seen.length > 0) mapped.push(seen[0]);
      else continue; // not mappable and never scanned: reported above as an error
    }
    build(id, records[0].name, mapped);
  }

  for (const [id, seen] of scanPages) {
    if (!byId.has(id)) build(id, scanName.get(id) ?? '', [seen[0]]);
  }
  return { articles, issues, unmapped };
}
