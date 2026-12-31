export type SystemId = '62' | '70' | '74' | '82' | 'all';
export type TileId = 'shtapik'|'uplotneniya'|'armirovanie'|'rasshiriteli'|'ramy'|'stvorki'|'impost'|'komplektuyushchie'|'soediniteli'|'multi'|'rolstavni'|'arhiv'|'laminaciya'|'ispytaniya'|'primery'|'oboznacheniya';
export interface TextItem { str: string; x: number; y: number; w?: number; h?: number }
/** `lines` is the canonical text; `items`/`width`/`height` are optional geometry set by extractPages (used for two-column layouts). */
export interface PageText { pdfPage: number; lines: string[]; items?: TextItem[]; width?: number; height?: number }
export interface PageInfo { pdfPage: number; printed: string | null; system: SystemId | null; section: string | null; tiles: TileId[] }
/** Fractions of the page (0..1), origin at the top left: [left, top, right, bottom]. */
export type Rect = [number, number, number, number];
/** Internal GoTo link annotation of a PDF page. */
export interface PdfLinkAnnot { pdfPage: number; rect: Rect; destPdfPage: number }
export interface DocArticle { id: string; numbers: string[]; name: string; pdfPage: number; alsoOn: number[]; system: SystemId | null }
export interface ParsedDoc { pages: PageInfo[]; articles: DocArticle[]; tocPdfPage?: number; issues: BuildIssue[] }
export interface TreeNode { label: string; pdfPage: number; children: TreeNode[] }
/** One entry of catalog/documents.json; the list order is the display order of documents. */
export interface DocSource { id: string; title: string; file: string; layout: 'ivaper' | 'obzor' | 'generic'; overrides: string }
export interface ArticleLocation { doc: string; name: string; pdfPage: number; alsoOn: number[]; system: SystemId | null }
/** `locations` are in document order, at most one per document. */
export interface Article { id: string; numbers: string[]; locations: ArticleLocation[] }
export interface DocInfo {
  id: string; title: string; layout: DocSource['layout']; pdfFile: string; pdfBytes: number; pdfHash: string;
  pages: PageInfo[]; links: Record<number, PageLink[]>; tocPdfPage?: number;
}
export interface CatalogData { version: string; publishedAt: string; documents: DocInfo[]; articles: Article[]; tree: TreeNode[] }
export interface Manifest { version: string; publishedAt: string; catalogFile: string; pdfs: { doc: string; file: string; bytes: number; hash: string }[] }
export interface BuildIssue { level: 'warning' | 'error'; message: string }
/** A tappable place on a page: an article number or a link embedded in the PDF. */
export type PageLink = { kind: 'article'; articleId: string; rect: Rect } | { kind: 'goto'; pdfPage: number; rect: Rect };
