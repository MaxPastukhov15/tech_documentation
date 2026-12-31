import type { PageLink, Rect } from '../../parser/types';

const percent = (v: number) => `${Math.round(v * 1e4) / 100}%`;
const place = ([left, top, right, bottom]: Rect) => ({
  left: percent(left), top: percent(top), width: percent(right - left), height: percent(bottom - top),
});

/** Tappable places over a page; sized in percent, so it follows the page at any zoom. */
export function LinkLayer({ links, onLink }: { links: PageLink[]; onLink: (l: PageLink) => void }) {
  return (
    <div class="linkLayer">
      {links.map((l, i) => (
        <button
          key={i}
          type="button"
          style={place(l.rect)}
          aria-label={l.kind === 'article' ? `Артикул ${l.articleId}` : 'Переход по ссылке'}
          onClick={() => onLink(l)}
        />
      ))}
    </div>
  );
}
