import type { CatalogData } from '../../parser/types';
import { TILES } from '../../parser/sections';
import { sectionOf, systemsOf } from '../book';
import { tileHref, type Place } from '../router';
import type { PdfCache } from '../pdfCache';
import type { UserStore } from '../userStore';
import { CatalogView } from './View';

interface Props {
  catalog: CatalogData; pdfs: Record<string, Blob>; pdfCache: PdfCache; user: UserStore;
  tileId: string; system?: string; at?: Place;
}

const sysLabel = (s: string) => (s === 'all' ? 'Все системы' : `IVAPER ${s}`);

/** A section: its systems to choose from when there are several, else its pages as one ribbon. */
export function Section({ catalog, pdfs, pdfCache, user, tileId, system, at }: Props) {
  const title = TILES.find(t => t.id === tileId)?.label ?? 'Раздел';
  const systems = systemsOf(catalog, tileId);
  const slots = sectionOf(catalog, tileId, system);
  if (slots.length === 0) {
    return <div class="screen"><h1>{title}</h1><p class="note">В этой версии каталога нет таких страниц</p></div>;
  }
  if (!system && systems.length > 1) {
    return (
      <div class="screen">
        <h1>{title}</h1>
        {systems.map(s => <a class="row" key={s} href={tileHref(tileId, s)}>{sysLabel(s)}</a>)}
      </div>
    );
  }
  const opened = at && slots.some(s => s.doc === at.doc && s.pdfPage === at.pdfPage) ? at : slots[0];
  return (
    <CatalogView
      catalog={catalog} pdfs={pdfs} pdfCache={pdfCache} user={user}
      slots={slots} at={opened} href={s => tileHref(tileId, system, s)}
    />
  );
}
