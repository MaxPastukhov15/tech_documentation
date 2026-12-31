import type { DocInfo } from '../parser/types';

/** Bookmarks, recents and hashes saved before there were several documents belong to this one. */
export const LEGACY_DOC = '2027';

export function pageLabel(doc: DocInfo, pdfPage: number): string {
  const printed = doc.pages.find(p => p.pdfPage === pdfPage)?.printed;
  if (doc.layout === 'obzor') return printed ?? `с. ${pdfPage}`;
  return `стр. ${printed ?? pdfPage}`;
}
