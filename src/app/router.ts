import { LEGACY_DOC } from './labels';

/** A page of one of the documents. */
export interface Place { doc: string; pdfPage: number }

/** `via` tells how the page was reached: by tapping a link on a page or by going back. */
export type Via = 'link' | 'back';

export type Route =
  | { name: 'home' }
  | { name: 'tile'; tileId: string; system?: string; at?: Place }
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
      if (seg[1]) {
        const m = /^([^:]+):(\d+)$/.exec(query.get('at') ?? '');
        const p = m ? num(m[2]) : null;
        return m && p
          ? { name: 'tile', tileId: seg[1], system: seg[2], at: { doc: m[1], pdfPage: p } }
          : { name: 'tile', tileId: seg[1], system: seg[2] };
      }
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
/** The ribbon of a section (of one system), at a page of it. */
export function tileHref(tileId: string, system?: string, at?: Place): string {
  return `#/tile/${encodeURIComponent(tileId)}${system ? `/${encodeURIComponent(system)}` : ''}`
    + (at ? `?at=${encodeURIComponent(at.doc)}:${at.pdfPage}` : '');
}
export const viewOwnHref = (fileId: string, pdfPage: number) =>
  `#/view/own/${encodeURIComponent(fileId)}/${pdfPage}`;

/** Steps from the home screen to a history entry; undefined when the tab was not opened at home. */
export function stepOf(state: unknown): number | undefined {
  const step = (state as { step?: unknown } | null | undefined)?.step;
  return typeof step === 'number' ? step : undefined;
}

export function withStep(state: unknown, step: number): object {
  return { ...(state as object | null), step };
}

/** State for an entry about to be put on top of one with the `current` state. */
export function nextState(current: unknown, fields: object): object {
  const step = stepOf(current);
  return step === undefined ? fields : withStep(fields, step + 1);
}

/** Like `location.replace`, which alone would lose the number of the entry. */
export function replaceEntry(href: string): void {
  const step = stepOf(history.state);
  const prev = prevOf(history.state); // the entry behind stays the same
  location.replace(href);
  if (step !== undefined) history.replaceState(withStep(prev === undefined ? null : { prev }, step), '');
}

/**
 * Back to the home entry, so that the system "Back" from there does not return into the catalog.
 * `known` is the number of the entry on screen, for when its state has lost it.
 */
export function goHome(h: Pick<History, 'state' | 'go'>, loc: Pick<Location, 'replace'>, known?: number): void {
  const step = stepOf(h.state) ?? known;
  if (step === undefined) loc.replace('#/');
  else if (step > 0) h.go(-step);
}

/** The address the entry was reached from, when the app saw it happen. */
export function prevOf(state: unknown): string | undefined {
  const prev = (state as { prev?: unknown } | null | undefined)?.prev;
  return typeof prev === 'string' ? prev : undefined;
}

export function withPrev(state: unknown, prev: string): object {
  return { ...(state as object | null), prev };
}

/**
 * One level up to the list `href`: back, when that list is the entry right behind, so that the
 * system "Back" does not return to the page; otherwise a new entry.
 */
export function goUp(h: Pick<History, 'state' | 'back'>, loc: Pick<Location, 'hash'>, href: string): void {
  if (prevOf(h.state) === href) h.back();
  else loc.hash = href;
}

export function fmtDateTime(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
