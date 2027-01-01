import type { CatalogData } from '../../parser/types';
import { TILES } from '../../parser/sections';
import { bookOf, pageOf } from '../book';
import { tileHref } from '../router';

const SYSTEMS = ['62', '70', '74', '82', 'all'] as const;
const sysLabel = (s: string) => (s === 'all' ? 'Все системы' : `IVAPER ${s}`);

/** The catalog as systems and their sections; a section opens its ribbon. */
export function AllTree({ catalog }: { catalog: CatalogData }) {
  const pages = bookOf(catalog).map(s => pageOf(catalog, s)).filter(p => !!p);
  const groups = SYSTEMS.map(system => ({
    system,
    tiles: TILES.filter(t => pages.some(p => p.system === system && p.tiles.includes(t.id))),
  })).filter(g => g.tiles.length > 0);
  return (
    <div class="screen">
      <h1>Весь каталог</h1>
      <ul class="tree">
        {groups.map(g => (
          <li key={g.system}>
            <span class="row">{sysLabel(g.system)}</span>
            <ul>
              {g.tiles.map(t => (
                <li key={t.id}><a class="row" href={tileHref(t.id, g.system === 'all' ? undefined : g.system)}>{t.label}</a></li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </div>
  );
}
