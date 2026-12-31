import type { CatalogData } from '../../parser/types';
import { TILES } from '../../parser/sections';
import { viewHref } from '../router';
import { pageLabel } from '../labels';
import { Thumb, usePauseWhileScrolling } from '../thumbs/Thumb';
import { PreviewLink } from '../preview/PreviewOverlay';

interface Props { catalog: CatalogData; tileId: string; system?: string }

const sysLabel = (s: string) => (s === 'all' ? 'Все системы' : `IVAPER ${s}`);

export function Section({ catalog, tileId, system }: Props) {
  usePauseWhileScrolling();
  const title = TILES.find(t => t.id === tileId)?.label ?? 'Раздел';
  // documents in their order, pages of each in page order
  const all = catalog.documents.flatMap(doc => doc.pages
    .filter(p => p.tiles.some(t => t === tileId))
    .map(page => ({ doc, page })));
  // sorted: '62' … '82', then 'all'
  const systems = [...new Set(all.map(x => x.page.system).filter((s): s is NonNullable<typeof s> => s !== null))].sort();
  const showSystems = !system && systems.length > 1;
  const pages = system ? all.filter(x => x.page.system === system) : all;

  return (
    <div class="screen">
      <h1>{title}{system ? ` · ${sysLabel(system)}` : ''}</h1>
      {all.length === 0 && <p class="note">В этой версии каталога нет таких страниц</p>}
      {showSystems
        ? systems.map(s => <a class="row" key={s} href={`#/tile/${tileId}/${s}`}>{sysLabel(s)}</a>)
        : pages.map(({ doc, page }) => (
          <PreviewLink
            class="row page" key={`${doc.id}:${page.pdfPage}`}
            doc={doc.id} pdfPage={page.pdfPage} href={viewHref(doc.id, page.pdfPage)}
          >
            <Thumb doc={doc.id} pdfPage={page.pdfPage} label={pageLabel(doc, page.pdfPage)} />
            <span>{pageLabel(doc, page.pdfPage)} — {page.section ?? title}</span>
            <b class="badge">{doc.id}</b>
          </PreviewLink>
        ))}
    </div>
  );
}
