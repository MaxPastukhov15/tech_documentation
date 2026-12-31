import type { CatalogData } from '../../parser/types';
import { TILES } from '../../parser/sections';
import { viewCatalogHref } from '../router';

interface Props { catalog: CatalogData; tileId: string; system?: string }

const sysLabel = (s: string) => (s === 'all' ? 'Все системы' : `IVAPER ${s}`);

export function Section({ catalog, tileId, system }: Props) {
  const title = TILES.find(t => t.id === tileId)?.label ?? 'Раздел';
  const all = catalog.pages.filter(p => p.tiles.some(t => t === tileId));
  const systems = [...new Set(all.map(p => p.system).filter((s): s is NonNullable<typeof s> => s !== null))];
  const showSystems = !system && systems.length > 1;
  const pages = system ? all.filter(p => p.system === system) : all;

  return (
    <div class="screen">
      <h1>{title}{system ? ` · ${sysLabel(system)}` : ''}</h1>
      {all.length === 0 && <p class="note">В этой версии каталога нет таких страниц</p>}
      {showSystems
        ? systems.map(s => <a class="row" key={s} href={`#/tile/${tileId}/${s}`}>{sysLabel(s)}</a>)
        : pages.map(p => (
          <a class="row" key={p.pdfPage} href={viewCatalogHref(p.pdfPage)}>
            стр. {p.printed ?? p.pdfPage} — {p.section ?? title}
          </a>
        ))}
    </div>
  );
}
