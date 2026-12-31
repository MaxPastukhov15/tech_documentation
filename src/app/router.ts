import { LEGACY_DOC } from './labels';

/** `via` tells how the page was reached: by tapping a link on a page or by going back. */
export type Via = 'link' | 'back';

export type Route =
  | { name: 'home' }
  | { name: 'tile'; tileId: string; system?: string }
  | { name: 'view'; doc: string; pdfPage: number; hl?: string; via?: Via }
  | { name: 'viewOwn'; fileId: string; pdfPage: number }
  | { name: 'bookmarks' }
  | { name: 'files' }
  | { name: 'settings' }
  | { name: 'all' };

export function parseHash(hash: string): Route {
  const raw = hash.replace(/^#/, '');
  const qi = raw.indexOf('?');
  const path = qi < 0 ? raw : raw.slice(0, qi);
  const query = new URLSearchParams(qi < 0 ? '' : raw.slice(qi + 1));
  const seg = path.split('/').filter(Boolean).map(s => decodeURIComponent(s));
  const num = (s: string | undefined) => {
    const n = Number(s);
    return Number.isInteger(n) && n >= 1 ? n : null;
  };
  switch (seg[0]) {
    case 'tile':
      if (seg[1]) return { name: 'tile', tileId: seg[1], system: seg[2] };
      break;
    case 'view': {
      if (seg[1] === 'own') {
        const p = num(seg[3]);
        if (seg[2] && p) return { name: 'viewOwn', fileId: seg[2], pdfPage: p };
      } else if (seg[1]) {
        const p = num(seg[2]);
        const via = query.get('via');
        if (p) {
          return {
            name: 'view',
            doc: seg[1] === 'catalog' ? LEGACY_DOC : seg[1],
            pdfPage: p,
            hl: query.get('hl') ?? undefined,
            via: via === 'link' || via === 'back' ? via : undefined,
          };
        }
      }
      break;
    }
    case 'bookmarks': return { name: 'bookmarks' };
    case 'files': return { name: 'files' };
    case 'settings': return { name: 'settings' };
    case 'all': return { name: 'all' };
  }
  return { name: 'home' };
}

export function viewHref(doc: string, pdfPage: number, opts: { hl?: string; via?: Via } = {}): string {
  const query = [
    opts.hl ? `hl=${encodeURIComponent(opts.hl)}` : '',
    opts.via ? `via=${opts.via}` : '',
  ].filter(Boolean).join('&');
  return `#/view/${encodeURIComponent(doc)}/${pdfPage}` + (query ? `?${query}` : '');
}
export const viewOwnHref = (fileId: string, pdfPage: number) =>
  `#/view/own/${encodeURIComponent(fileId)}/${pdfPage}`;

export function fmtDateTime(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
