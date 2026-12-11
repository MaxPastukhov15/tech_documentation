export type SystemId = '62' | '70' | '74' | '82' | 'all';
export type TileId = 'shtapik'|'uplotneniya'|'armirovanie'|'rasshiriteli'|'ramy'|'stvorki'|'impost'|'komplektuyushchie'|'soediniteli'|'multi'|'rolstavni'|'arhiv';
export interface TextItem { str: string; x: number; y: number }
/** `lines` is the canonical text; `items`/`width`/`height` are optional geometry set by extractPages (used for two-column layouts). */
export interface PageText { pdfPage: number; lines: string[]; items?: TextItem[]; width?: number; height?: number }
export interface PageInfo { pdfPage: number; printed: string | null; system: SystemId | null; section: string | null; tile: TileId | null }
export interface Article { id: string; numbers: string[]; name: string; pdfPage: number; alsoOn: number[]; system: SystemId | null }
export interface TreeNode { label: string; pdfPage: number; children: TreeNode[] }
export interface CatalogData { version: string; publishedAt: string; pdfFile: string; layout: 'ivaper' | 'generic'; pages: PageInfo[]; articles: Article[]; tree: TreeNode[] }
export interface Manifest { version: string; publishedAt: string; catalogFile: string; pdfFile: string; pdfBytes: number }
export interface BuildIssue { level: 'warning' | 'error'; message: string }
