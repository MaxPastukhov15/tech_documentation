import type { DocArticle, BuildIssue, PageInfo, SystemId, TileId } from './types';

export interface Overrides {
  layout?: 'ivaper' | 'generic';
  /** `tile` is the older single-value form of `tiles`. */
  pages?: Record<string, { section?: string; tiles?: TileId[]; tile?: TileId | null; system?: SystemId }>;
  articles?: { add?: { id: string; name: string; printedPage: string }[]; rename?: Record<string, string>; hide?: string[] };
  sectionLabels?: Record<string, string>;
  links?: { ignore?: { page: string; article: string; nth?: number }[] };
}

export function applyOverrides(
  pages: PageInfo[],
  articles: DocArticle[],
  o: Overrides,
): { pages: PageInfo[]; articles: DocArticle[]; issues: BuildIssue[] } {
  const issues: BuildIssue[] = [];
  const warn = (message: string): void => { issues.push({ level: 'warning', message }); };

  const outPages = pages.map(p => {
    let next = { ...p };
    const patch = p.printed !== null ? o.pages?.[p.printed] : undefined;
    if (patch) {
      if (patch.section !== undefined) next.section = patch.section;
      if (patch.tile !== undefined) next.tiles = patch.tile ? [patch.tile] : [];
      if (patch.tiles !== undefined) next.tiles = patch.tiles;
      if (patch.system !== undefined) next.system = patch.system;
    }
    const label = next.section !== null ? o.sectionLabels?.[next.section] : undefined;
    if (label !== undefined) next = { ...next, section: label };
    return next;
  });
  for (const key of Object.keys(o.pages ?? {})) {
    if (!pages.some(p => p.printed === key)) warn(`Поправка для страницы «${key}»: такой печатной страницы нет`);
  }

  const hide = new Set(o.articles?.hide ?? []);
  const rename = o.articles?.rename ?? {};
  let outArticles = articles
    .filter(a => !hide.has(a.id))
    .map(a => (rename[a.id] !== undefined ? { ...a, name: rename[a.id] } : a));
  for (const id of [...hide, ...Object.keys(rename)]) {
    if (!articles.some(a => a.id === id)) warn(`Поправка для артикула ${id}: артикул не найден`);
  }

  for (const add of o.articles?.add ?? []) {
    const page = outPages.find(p => p.printed === add.printedPage);
    if (!page) { warn(`Добавляемый артикул ${add.id}: страница «${add.printedPage}» не найдена`); continue; }
    outArticles = outArticles.filter(a => a.id !== add.id);
    outArticles.push({ id: add.id, numbers: [add.id], name: add.name, pdfPage: page.pdfPage, alsoOn: [], system: page.system });
  }
  return { pages: outPages, articles: outArticles, issues };
}
