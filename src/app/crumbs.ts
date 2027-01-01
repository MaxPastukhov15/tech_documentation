import type { PageInfo } from '../parser/types';
import { TILES } from '../parser/sections';

/** One part of the path above a page; `href` is the list it opens, one level up. */
export interface Crumb { label: string; href?: string }

const tileLabel = (id: string) => TILES.find(t => t.id === id)?.label ?? id;

/** «IVAPER 62 › Импост»: the system opens its pages in the section, a section opens its list of systems. */
export function crumbsOf(page: PageInfo): Crumb[] {
  const { system, section, tiles } = page;
  const crumbs: Crumb[] = [];
  if (system && system !== 'all') {
    crumbs.push(tiles[0] ? { label: `IVAPER ${system}`, href: `#/tile/${tiles[0]}/${system}` } : { label: `IVAPER ${system}` });
  }
  if (tiles.length > 1) {
    // the printed words do not always match the tiles one to one («Штульп» lives in «Импост»)
    for (const t of tiles) crumbs.push({ label: tileLabel(t), href: `#/tile/${t}` });
  } else if (tiles.length === 1) {
    crumbs.push({ label: section ?? tileLabel(tiles[0]), href: `#/tile/${tiles[0]}` });
  } else if (section) {
    crumbs.push({ label: section });
  }
  return crumbs;
}
