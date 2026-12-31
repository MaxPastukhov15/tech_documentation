import type { Via } from '../router';

export interface Place { doc: string; pdfPage: number }

/** Places to go back to after following links, the latest last. */
export interface ReturnStack {
  push(p: Place): void;
  pop(): Place | null;
  peek(): Place | null;
  clear(): void;
  /** Call when a page is opened: landing on the last place ends that step, a fresh opening starts a new chain. */
  onEnter(p: Place, via?: Via): void;
}

const KEY = 'returnStack';

export function createReturnStack(storage: Pick<Storage, 'getItem' | 'setItem'>): ReturnStack {
  const read = (): Place[] => {
    try {
      const v = JSON.parse(storage.getItem(KEY) ?? '[]');
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  };
  const write = (places: Place[]) => {
    try { storage.setItem(KEY, JSON.stringify(places)); } catch { /* the chain is optional */ }
  };
  const peek = () => { const places = read(); return places[places.length - 1] ?? null; };
  const pop = () => {
    const places = read();
    const last = places.pop() ?? null;
    write(places);
    return last;
  };
  return {
    push: p => write([...read(), { doc: p.doc, pdfPage: p.pdfPage }]),
    pop,
    peek,
    clear: () => write([]),
    onEnter(p, via) {
      const top = peek();
      // "back" (system or ours) lands on the place the last link was tapped on
      if (top && top.doc === p.doc && top.pdfPage === p.pdfPage) pop();
      else if (!via) write([]);
    },
  };
}
