export type SystemId = '62' | '70' | '74' | '82' | 'all';
export type TileId = 'shtapik'|'uplotneniya'|'armirovanie'|'rasshiriteli'|'ramy'|'stvorki'|'impost'|'komplektuyushchie'|'soediniteli'|'multi'|'rolstavni'|'arhiv'|'laminaciya'|'ispytaniya'|'primery'|'oboznacheniya';
export interface TextItem { str: string; x: number; y: number; w?: number; h?: number }
/** `lines` is the canonical text; `items`/`width`/`height` are optional geometry set by extractPages (used for two-column layouts). */
export interface PageText { pdfPage: number; lines: string[]; items?: TextItem[]; width?: number; height?: number }
export interface PageInfo { pdfPage: number; printed: string | null; system: SystemId | null; section: string | null; tiles: TileId[] }
export interface Article { id: string; numbers: string[]; name: string; pdfPage: number; alsoOn: number[]; system: SystemId | null }
/** Fractions of the page (0..1), origin at the top left: [left, top, right, bottom]. */
export type Rect = [number, number, number, number];
/** Internal GoTo link annotation of a PDF page. */
export interface PdfLinkAnnot { pdfPage: number; rect: Rect; destPdfPage: number }
export interface DocArticle { id: string; numbers: string[]; name: string; pdfPage: number; alsoOn: number[]; system: SystemId | null }
export interface ParsedDoc { pages: PageInfo[]; articles: DocArticle[]; tocPdfPage?: number; issues: BuildIssue[] }
export interface TreeNode { label: string; pdfPage: number; children: TreeNode[] }
export interface CatalogData { version: string; publishedAt: string; pdfFile: string; layout: 'ivaper' | 'generic'; pages: PageInfo[]; articles: Article[]; tree: TreeNode[] }
export interface Manifest { version: string; publishedAt: string; catalogFile: string; pdfFile: string; pdfBytes: number }
export interface BuildIssue { level: 'warning' | 'error'; message: string }
/** A tappable place on a page: an article number or a link embedded in the PDF. */
export type PageLink = { kind: 'article'; articleId: string; rect: Rect } | { kind: 'goto'; pdfPage: number; rect: Rect };
