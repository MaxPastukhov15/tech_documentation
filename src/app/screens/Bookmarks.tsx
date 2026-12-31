import { useEffect, useState } from 'preact/hooks';
import type { CatalogData } from '../../parser/types';
import { resolveTarget, type Bookmark, type Recent, type Target, type UserStore } from '../userStore';
import { viewHref, viewOwnHref } from '../router';
import { pageLabel } from '../labels';
import { Thumb, usePauseWhileScrolling } from '../thumbs/Thumb';
import { PreviewLink } from '../preview/PreviewOverlay';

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
  usePauseWhileScrolling();

  const item = (id: string, title: string, t: Target, onRemove?: () => void) => {
    const r = resolveTarget(t, catalog, ownIds);
    const link = () => {
      if (!r.ok) {
        return <div class="row missing"><span>{title}</span><small>не найден в текущей версии</small></div>;
      }
      if (t.source === 'own') return <a class="row" href={viewOwnHref(t.fileId, r.pdfPage)}>{title}</a>;
      const doc = catalog?.documents.find(d => d.id === r.doc);
      return (
        <PreviewLink
          class="row page" doc={r.doc} pdfPage={r.pdfPage}
          href={viewHref(r.doc, r.pdfPage, { hl: t.articleId })}
        >
          <Thumb doc={r.doc} pdfPage={r.pdfPage} label={doc ? pageLabel(doc, r.pdfPage) : String(r.pdfPage)} />
          <span>{title}</span>
          <b class="badge">{r.doc}</b>
        </PreviewLink>
      );
    };
    return (
      <div class="row-wrap" key={id}>
        {link()}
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
