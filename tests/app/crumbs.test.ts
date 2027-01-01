import { describe, expect, it } from 'vite-plus/test';
import { crumbsOf } from '../../src/app/crumbs';
import type { PageInfo } from '../../src/parser/types';

const page = (p: Partial<PageInfo>): PageInfo =>
  ({ pdfPage: 1, printed: null, system: null, section: null, tiles: [], ...p });

describe('crumbsOf', () => {
  it('a page of one section: the system opens its pages there, the section opens the systems list', () => {
    expect(crumbsOf(page({ system: '62', section: 'Импост', tiles: ['impost'] }))).toEqual([
      { label: 'IVAPER 62', href: '#/tile/impost/62' },
      { label: 'Импост', href: '#/tile/impost' },
    ]);
  });

  it('one tile keeps the printed words', () => {
    expect(crumbsOf(page({ system: '62', section: 'Импост, Штульп', tiles: ['impost'] }))).toEqual([
      { label: 'IVAPER 62', href: '#/tile/impost/62' },
      { label: 'Импост, Штульп', href: '#/tile/impost' },
    ]);
  });

  it('a page of two tiles links each of them', () => {
    expect(crumbsOf(page({ system: '70', section: 'Штульп, Штапик', tiles: ['impost', 'shtapik'] }))).toEqual([
      { label: 'IVAPER 70', href: '#/tile/impost/70' },
      { label: 'Импост', href: '#/tile/impost' },
      { label: 'Штапик', href: '#/tile/shtapik' },
    ]);
  });

  it('a page of no tile has plain text', () => {
    expect(crumbsOf(page({ system: '74', section: 'Основная комбинация', tiles: [] }))).toEqual([
      { label: 'IVAPER 74' },
      { label: 'Основная комбинация' },
    ]);
  });

  it('pages for all systems have no system crumb', () => {
    expect(crumbsOf(page({ system: 'all', section: 'Ламинация', tiles: ['laminaciya'] }))).toEqual([
      { label: 'Ламинация', href: '#/tile/laminaciya' },
    ]);
    expect(crumbsOf(page({}))).toEqual([]);
  });
});
