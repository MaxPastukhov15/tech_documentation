import type { PageText } from './types';

export interface PrintedNumbers {
  printed: (string | null)[];
  offset: number | null;
  undetected: number;
}

const FOOTER_LINES = 3;

export function candidates(lines: string[]): Set<number> {
  const out = new Set<number>();
  lines.forEach((raw, idx) => {
    const l = raw.trim();
    if (/^\d{2,3}$/.test(l)) out.add(Number(l));
    else if (/^20 ?\d{2}$/.test(l)) {
      // even pages: printed number glued to "20", with or without a space ("2018" / "20 18")
      out.add(Number(l.replace(' ', '')));
      out.add(Number(l.slice(-2)));
    } else if (idx >= lines.length - FOOTER_LINES) {
      // footer merged into neighbouring text, only in the last lines of the page:
      // "20 84 по Вашему ..." or "текст ... *250 85" (the line must contain letters)
      const start = /^20 (\d{2}) \D/.exec(l);
      if (start) out.add(Number(start[1]));
      const end = /[A-Za-zА-Яа-яЁё].*\s(\d{2,3})$/.exec(l);
      if (end) out.add(Number(end[1]));
    }
  });
  return out;
}

export function detectPrintedNumbers(pages: PageText[]): PrintedNumbers {
  const cands = pages.map(p => candidates(p.lines));
  const hasText = pages.map(p => p.lines.length > 0);
  const textPages = hasText.filter(Boolean).length;

  const votes = new Map<number, number>();
  pages.forEach((p, i) => {
    for (const n of cands[i]) votes.set(n - p.pdfPage, (votes.get(n - p.pdfPage) ?? 0) + 1);
  });
  let offset: number | null = null;
  let best = 0;
  for (const [d, c] of votes) if (c > best) { best = c; offset = d; }
  if (offset === null || textPages === 0 || best < textPages * 0.5) {
    return { printed: pages.map(() => null), offset: null, undetected: textPages };
  }

  const confirmed = pages.map((p, i) => cands[i].has(p.pdfPage + offset!));
  const first = confirmed.indexOf(true);
  const printed = pages.map((p, i) => (i >= first ? String(p.pdfPage + offset!) : null));
  const undetected = pages.filter((_, i) => hasText[i] && !confirmed[i]).length;
  return { printed, offset, undetected };
}
