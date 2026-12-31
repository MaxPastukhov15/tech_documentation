import { useEffect, useState } from 'preact/hooks';
import type { CatalogData } from '../../parser/types';
import { resolveTarget, type Bookmark, type Recent, type Target, type UserStore } from '../userStore';
import { viewHref, viewOwnHref } from '../router';

interface Props { catalog: CatalogData | null; user: UserStore }

export function Bookmarks({ catalog, user }: Props) {
  const [marks, setMarks] = useState<Bookmark[]>([]);
  const [recents, setRecents] = useState<Recent[]>([]);
  const [ownIds, setOwnIds] = useState<Set<string>>(new Set());

  const load = async () => {
    const [b, r, f] = await Promise.all([user.listBookmarks(), user.listRecents(), user.listOwnFiles()]);
    setMarks(b); setRecents(r); setOwnIds(new Set(f.map(x => x.id)));
  };
  useEffect(() => { load().catch(() => {}); }, []);

  const item = (id: string, title: string, t: Target, onRemove?: () => void) => {
    const r = resolveTarget(t, catalog, ownIds);
    return (
      <div class="row-wrap" key={id}>
        {r.ok ? (
          <a class="row" href={t.source === 'own'
            ? viewOwnHref(t.fileId, r.pdfPage)
            : viewHref(r.doc, r.pdfPage, { hl: t.articleId })}>{title}</a>
        ) : (
          <div class="row missing"><span>{title}</span><small>не найден в текущей версии</small></div>
        )}
        {onRemove && <button class="small" aria-label="Удалить закладку" onClick={onRemove}>✕</button>}
      </div>
    );
  };

  return (
    <div class="screen">
      <h1>Закладки</h1>
      {marks.length === 0 && <p class="note">Закладок пока нет</p>}
      {marks.map(m => item(m.id, m.title, m.target, async () => { await user.removeBookmark(m.id); await load(); }))}
      <h1>Недавние</h1>
      {recents.length === 0 && <p class="note">Пока ничего не открывали</p>}
      {recents.map(r => item('r' + r.id, r.title, r.target))}
    </div>
  );
}
