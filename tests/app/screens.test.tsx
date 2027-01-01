// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vite-plus/test';
import { render, screen, fireEvent, cleanup, waitFor, act } from '@testing-library/preact';

const viewer = vi.hoisted(() => ({ props: null as null | import('../../src/app/viewer/Viewer').ViewerProps, mounts: 0 }));
vi.mock('../../src/app/viewer/Viewer', async () => {
  const { useEffect } = await import('preact/hooks');
  return {
    Viewer: (p: import('../../src/app/viewer/Viewer').ViewerProps) => {
      viewer.props = p;
      useEffect(() => { viewer.mounts++; }, []);
      return <><nav data-testid="path">{p.header}</nav>{p.footer}</>;
    },
  };
});
const pdf = vi.hoisted(() => ({ destroy: vi.fn(), load: vi.fn() }));
vi.mock('../../src/app/pdf', () => ({
  loadPdf: pdf.load.mockImplementation(async () => ({
    getPage: async () => ({ getViewport: () => ({ width: 595, height: 842 }) }),
    loadingTask: { destroy: pdf.destroy },
  })),
}));
vi.mock('../../src/app/viewer/PdfPage', () => ({
  PdfPage: (p: { pdfPage: number; textLayer?: boolean; links?: unknown }) => (
    <div data-testid="pdf-page" data-page={p.pdfPage} data-text={String(p.textLayer)} data-links={String(!!p.links)} />
  ),
}));
const thumbs = vi.hoisted(() => ({ service: null as unknown }));
vi.mock('../../src/app/thumbs/thumbService', () => ({ createThumbService: () => thumbs.service }));

import { App, type AppDeps } from '../../src/app/App';
import { countRender } from '../../src/app/pdfCache';
import type { CatalogData } from '../../src/parser/types';
import type { UserStore, OwnFileInfo } from '../../src/app/userStore';
import type { CatalogStore } from '../../src/app/catalogStore';
import type { AppUpdate, AppUpdateResult } from '../../src/app/appUpdate';

const catalog: CatalogData = {
  version: '1', publishedAt: '2026-01-02T12:00:00Z',
  tree: [
    { label: 'Обзор 2021', pdfPage: 11, children: [{ label: 'IVAPER 70', pdfPage: 11, children: [] }] },
    { label: 'Каталог 2027', pdfPage: 25, children: [{ label: 'IVAPER 62', pdfPage: 25, children: [] }] },
  ],
  documents: [
    {
      id: '2021', title: 'Обзор 2021', layout: 'obzor', pdfFile: 'o.pdf', pdfBytes: 5 * 1024 * 1024, pdfHash: 'o',
      links: {}, tocPdfPage: 7,
      pages: [
        { pdfPage: 11, printed: '2.09', system: '70', section: 'Штапик', tiles: ['shtapik'] },
        { pdfPage: 12, printed: null, system: '70', section: null, tiles: ['shtapik'] },
      ],
    },
    {
      id: '2027', title: 'Каталог 2027', layout: 'ivaper', pdfFile: 'c.pdf', pdfBytes: 1572864, pdfHash: 'h', links: {},
      pages: [
        { pdfPage: 25, printed: '33', system: '62', section: 'Штапик', tiles: ['shtapik'] },
        { pdfPage: 26, printed: '34', system: '70', section: 'Рамы', tiles: ['ramy'] },
      ],
    },
  ],
  articles: [{
    id: '3486', numbers: ['3486'],
    locations: [
      { doc: '2021', name: 'Штапик обзорный', pdfPage: 11, alsoOn: [], system: '70' },
      { doc: '2027', name: 'Соединитель импоста', pdfPage: 25, alsoOn: [26], system: '62' },
    ],
  }, {
    // only in 2021: keeps page 11 in the catalog
    id: '1702', numbers: ['1702'],
    locations: [{ doc: '2021', name: 'Штапик 1702', pdfPage: 11, alsoOn: [], system: '70' }],
  }],
};

function makeDeps(over: {
  current?: unknown; check?: string; notice?: string | null; files?: OwnFileInfo[];
} = {}) {
  const catalogStore = {
    current: vi.fn(async () => ('current' in over ? over.current : { catalog, pdfs: { '2021': new Blob(), '2027': new Blob() } })),
    checkForUpdate: vi.fn(async () => over.check ?? 'up-to-date'),
    pendingNotice: vi.fn(async () => over.notice ?? null),
    ackNotice: vi.fn(async () => {}),
    lastCheck: vi.fn(async () => null),
    hasLegacyCatalog: vi.fn(async () => false),
  };
  const userStore = {
    addBookmark: vi.fn(async () => {}), removeBookmark: vi.fn(async () => {}),
    listBookmarks: vi.fn(async () => []), pushRecent: vi.fn(async () => {}),
    listRecents: vi.fn(async () => []), addOwnFile: vi.fn(),
    listOwnFiles: vi.fn(async () => over.files ?? []), removeOwnFile: vi.fn(async () => {}),
    getOwnFile: vi.fn(async () => null),
  };
  const deps: AppDeps = {
    catalog: catalogStore as unknown as CatalogStore,
    user: userStore as unknown as UserStore,
    baseUrl: './',
    flags: { get: async () => false, set: async () => {}, clear: async () => {} },
    loadOwnText: async () => [],
    indexOwnFile: async () => {},
  };
  return { deps, catalogStore, userStore };
}

function fakeThumbs(progress = { done: 0, total: 4 }) {
  const ready = new Map<string, string>();
  const listeners = new Set<() => void>();
  const service = {
    url: (doc: string, p: number) => ready.get(`${doc}:${p}`) ?? null,
    want: vi.fn(), pause: vi.fn(), resume: vi.fn(), dispose: vi.fn(),
    progress: () => progress,
    subscribe: (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; },
  };
  thumbs.service = service;
  const draw = (doc: string, p: number) => act(() => {
    ready.set(`${doc}:${p}`, `blob:${doc}-${p}`);
    listeners.forEach(cb => cb());
  });
  return { service, draw };
}

/** Deps of an app that makes thumbnails (with the service of fakeThumbs). */
function withThumbs(over: Parameters<typeof makeDeps>[0] = {}) {
  const made = makeDeps(over);
  made.deps.thumbs = {} as NonNullable<AppDeps['thumbs']>;
  return made;
}

const paused = (s: { pause: { mock: { calls: unknown[] } }; resume: { mock: { calls: unknown[] } } }) =>
  s.pause.mock.calls.length > s.resume.mock.calls.length;

beforeEach(() => { location.hash = '#/'; sessionStorage.clear(); history.replaceState(null, ''); thumbs.service = null; pdf.destroy.mockClear(); pdf.load.mockClear(); viewer.props = null; viewer.mounts = 0; show('visible'); });
afterEach(async () => {
  cleanup(); vi.unstubAllGlobals(); vi.useRealTimers();
  await new Promise(r => setTimeout(r, 20)); // unmounting closes the cached pdfs a little later
});

/** What the browser does when the app goes to the background and comes back. */
function show(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
}

async function openViewer() {
  location.hash = '#/view/2021/11';
  const made = makeDeps();
  render(<App deps={made.deps} />);
  await waitFor(() => expect(pageOn()).toBe(11));
  return made;
}

async function go(hash: string, page: number) {
  viewer.props = null;
  location.hash = hash;
  await waitFor(() => expect(pageOn()).toBe(page));
}

/** The pdf page the viewer was opened at (the pages of the test catalog are all different). */
const pageOn = () => { const p = viewer.props; return p ? p.slots[p.initialPage - 1]?.pdfPage : undefined; };
/** The place of a pdf page in the ribbon. */
const ix = (pdfPage: number) => viewer.props!.slots.findIndex(s => s.pdfPage === pdfPage) + 1;
const docOn = () => { const p = viewer.props!; return p.docs[p.slots[p.initialPage - 1].doc]; };
const renderPages = (n: number) => { for (let i = 0; i < n; i++) countRender(docOn()); };
/** Lets hash changes, effects and the closing of documents happen. */
const rest = () => act(() => new Promise<void>(r => setTimeout(r, 50)));

describe('pdf memory', () => {
  it('background closes all documents', async () => {
    await openViewer();
    await go('#/view/2027/25', 25);
    act(() => show('hidden'));
    await waitFor(() => expect(pdf.destroy).toHaveBeenCalledTimes(2));
    await rest();
    expect(pdf.load).toHaveBeenCalledTimes(2); // nothing is opened while hidden
  });

  it('pagehide closes the documents too', async () => {
    await openViewer();
    act(() => { window.dispatchEvent(new Event('pagehide')); });
    await waitFor(() => expect(pdf.destroy).toHaveBeenCalledTimes(2)); // the catalog is both documents
  });

  it('viewer re-renders after returning from background', async () => {
    await openViewer();
    // the hashchange of the opening may still remount the viewer: act() applies it only at its end
    await rest();
    await rest();
    const first = docOn();
    const mounts = viewer.mounts;
    act(() => show('hidden'));
    await waitFor(() => expect(pdf.destroy).toHaveBeenCalledTimes(2));
    act(() => show('visible'));
    await waitFor(() => expect(docOn()).not.toBe(first));
    expect(pdf.load).toHaveBeenCalledTimes(4);
    await rest();
    expect(viewer.mounts).toBe(mounts); // the same viewer: page and zoom stay
  });

  it('coming back to documents that are still open changes nothing', async () => {
    await openViewer();
    const first = docOn();
    act(() => { window.dispatchEvent(new Event('pageshow')); });
    await rest();
    expect(docOn()).toBe(first);
    expect(pdf.load).toHaveBeenCalledTimes(2);
  });

  it('the viewer recovers when a later reopen succeeds', async () => {
    await openViewer();
    await rest();
    await rest();
    act(() => show('hidden'));
    await waitFor(() => expect(pdf.destroy).toHaveBeenCalledTimes(2));
    pdf.load.mockImplementationOnce(async () => { throw new Error('нет памяти'); });
    act(() => show('visible'));
    await screen.findByText('нет памяти');
    viewer.props = null;
    act(() => show('visible'));
    await waitFor(() => expect(viewer.props).not.toBeNull());
    expect(screen.queryByText('нет памяти')).toBeNull();
  });

  it('thumbnails made while the app is hidden wait', async () => {
    const { service } = fakeThumbs();
    const { deps } = withThumbs();
    show('hidden');
    render(<App deps={deps} />);
    await screen.findByRole('searchbox');
    await rest();
    expect(paused(service)).toBe(true);
    act(() => show('visible'));
    expect(paused(service)).toBe(false);
  });

  it('leaving viewer closes a document after more than 20 rendered pages', async () => {
    await openViewer();
    renderPages(21);
    location.hash = '#/';
    await waitFor(() => expect(pdf.destroy).toHaveBeenCalledTimes(1));
  });

  it('leaving viewer keeps a document with 20 or fewer rendered pages', async () => {
    await openViewer();
    await rest();
    pdf.destroy.mockClear(); // the previous test may still be closing its documents
    renderPages(20);
    location.hash = '#/';
    await rest();
    expect(pdf.destroy).not.toHaveBeenCalled();
    await go('#/view/2021/12', 12);
    expect(pdf.load).toHaveBeenCalledTimes(2);
  });

  it('viewer to viewer navigation keeps documents open', async () => {
    await openViewer();
    await rest();
    pdf.destroy.mockClear(); // the previous test may still be closing its documents
    renderPages(50);
    await go('#/view/2027/25', 25);
    renderPages(50);
    await go('#/view/2021/12', 12);
    await rest();
    expect(pdf.destroy).not.toHaveBeenCalled();
    expect(pdf.load).toHaveBeenCalledTimes(2);
  });

  it('thumbnails wait while the app is in the background', async () => {
    const { service } = fakeThumbs();
    const { deps } = withThumbs();
    render(<App deps={deps} />);
    await screen.findByRole('searchbox');
    await rest();
    act(() => show('hidden'));
    expect(paused(service)).toBe(true);
    act(() => show('visible'));
    expect(paused(service)).toBe(false);
  });
});

describe('screens', () => {
  it('shows offline-empty message', async () => {
    const { deps } = makeDeps({ current: null, check: 'offline' });
    render(<App deps={deps} />);
    expect(await screen.findByText(/Каталог ещё не загружен\. Подключитесь к интернету/)).toBeTruthy();
  });

  it('says the catalog is being updated when the previous one is still stored', async () => {
    const { deps, catalogStore } = makeDeps({ current: null, check: 'offline' });
    catalogStore.hasLegacyCatalog.mockResolvedValue(true);
    render(<App deps={deps} />);
    expect(await screen.findByText('Каталог обновляется до новой версии — подключитесь к интернету')).toBeTruthy();
    expect(screen.queryByText(/Каталог ещё не загружен/)).toBeNull();
  });

  it('a search hit is one row on the page of the catalog, without page numbers', async () => {
    const { deps } = makeDeps();
    render(<App deps={deps} />);
    const input = await screen.findByRole('searchbox');
    fireEvent.input(input, { target: { value: '348' } });
    const cur = (await screen.findByText(/Соединитель импоста/)).closest('a')!;
    expect(cur.getAttribute('href')).toBe('#/view/2027/25?hl=3486');
    expect(cur.textContent).toBe('3486 Соединитель импоста · Штапик · IVAPER 62');
    expect(cur.querySelector('.badge')).toBeNull();
    expect(screen.queryByText(/Штапик обзорный/)).toBeNull();
    expect(screen.queryByText(/также/)).toBeNull();
    fireEvent.input(input, { target: { value: '1702' } });
    expect((await screen.findByText(/Штапик 1702/)).closest('a')!.getAttribute('href')).toBe('#/view/2021/11?hl=1702');
  });

  it('shows only tiles that have pages in the catalog', async () => {
    const c = structuredClone(catalog);
    // a page of 2021 whose only article 2027 has too: left out, and its tile with it
    c.documents[0].pages.push({ pdfPage: 13, printed: null, system: 'all', section: 'Рольставни', tiles: ['rolstavni'] });
    c.articles[0].locations[0].alsoOn = [13];
    const { deps } = makeDeps({ current: { catalog: c, pdfs: {} } });
    render(<App deps={deps} />);
    expect(await screen.findByText('Штапик')).toBeTruthy();
    expect(screen.queryByText('Рольставни')).toBeNull();
  });

  it('own scan shows no-text note', async () => {
    location.hash = '#/files';
    const { deps } = makeDeps({
      files: [{ id: 'f1', name: 'scan.pdf', size: 10, addedAt: 1, pages: 3, hasText: false }],
    });
    render(<App deps={deps} />);
    expect(await screen.findByText('В этом файле нет текста — поиск по нему недоступен, просмотр работает.')).toBeTruthy();
  });

  it('still checks for updates when the initial read fails', async () => {
    const { deps, catalogStore } = makeDeps({ check: 'offline' });
    catalogStore.current.mockRejectedValueOnce(new Error('idb'));
    render(<App deps={deps} />);
    await waitFor(() => expect(catalogStore.checkForUpdate).toHaveBeenCalled());
  });

  it('notice can be dismissed', async () => {
    const { deps, catalogStore } = makeDeps({ notice: 'Каталог обновлён до версии от 02.01.2026' });
    render(<App deps={deps} />);
    expect(await screen.findByText(/Каталог обновлён до версии/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Закрыть'));
    await waitFor(() => expect(catalogStore.ackNotice).toHaveBeenCalled());
  });

  const rows = () => [...document.querySelectorAll('a.row')];

  it('a tile with one system opens its pages as one ribbon, 2027 first', async () => {
    const one = structuredClone(catalog);
    one.documents[1].pages[0].system = '70';
    location.hash = '#/tile/shtapik';
    render(<App deps={makeDeps({ current: { catalog: one, pdfs: { '2021': new Blob(), '2027': new Blob() } } }).deps} />);
    await waitFor(() => expect(viewer.props).not.toBeNull());
    expect(viewer.props!.slots).toEqual([{ doc: '2027', pdfPage: 25 }, { doc: '2021', pdfPage: 11 }, { doc: '2021', pdfPage: 12 }]);
    expect(pageOn()).toBe(25);
    expect(document.querySelector('.row.page')).toBeNull();
  });

  it('a tile with several systems lists them, a system opens its ribbon', async () => {
    location.hash = '#/tile/shtapik';
    render(<App deps={makeDeps().deps} />);
    expect((await screen.findByText('IVAPER 62')).getAttribute('href')).toBe('#/tile/shtapik/62');
    expect(rows().map(a => a.textContent)).toEqual(['IVAPER 62', 'IVAPER 70']);
    expect(viewer.props).toBeNull();
    location.hash = '#/tile/shtapik/70';
    await waitFor(() => expect(viewer.props?.slots).toEqual([{ doc: '2021', pdfPage: 11 }, { doc: '2021', pdfPage: 12 }]));
  });

  it('the address of a section ribbon follows the page and reopens there', async () => {
    location.hash = '#/tile/shtapik/70';
    await new Promise(r => setTimeout(r, 20)); // the hashchange of the opening would remount the viewer
    render(<App deps={makeDeps().deps} />);
    await waitFor(() => expect(pageOn()).toBe(11));
    viewer.props!.onPageChange(1);
    viewer.props!.onPageChange(2);
    await waitFor(() => expect(location.hash).toBe('#/tile/shtapik/70?at=2021:12'));
    cleanup();
    viewer.props = null;
    render(<App deps={makeDeps().deps} />);
    await waitFor(() => expect(pageOn()).toBe(12));
  });

  /** Page 12 of 2021 shows only 3486, which 2027 has too: a duplicate left out of the catalog. */
  const withDuplicate = () => {
    const c = structuredClone(catalog);
    c.articles[0].locations[0].alsoOn = [12];
    return makeDeps({ current: { catalog: c, pdfs: { '2021': new Blob(), '2027': new Blob() } } });
  };

  it('the whole catalog leaves the duplicate out, its address opens the 2027 page', async () => {
    location.hash = '#/view/2021/12';
    render(<App deps={withDuplicate().deps} />);
    await waitFor(() => expect(viewer.props).not.toBeNull());
    expect(viewer.props!.slots.some(x => x.doc === '2021' && x.pdfPage === 12)).toBe(false);
    expect(pageOn()).toBe(25);
  });

  it('a table of contents link to the duplicate goes to the 2027 page of its article', async () => {
    location.hash = '#/view/2021/11';
    render(<App deps={withDuplicate().deps} />);
    await waitFor(() => expect(pageOn()).toBe(11));
    viewer.props!.onLink!({ kind: 'goto', pdfPage: 12, rect: [0, 0, 0.1, 0.1] }, ix(11));
    expect(location.hash).toBe('#/view/2027/25?via=link');
  });

  it('an article tapped on a section ribbon opens the whole catalog at its 2027 page', async () => {
    location.hash = '#/tile/shtapik/70';
    render(<App deps={makeDeps().deps} />);
    await waitFor(() => expect(pageOn()).toBe(11));
    viewer.props!.onLink!({ kind: 'article', articleId: '3486', rect: [0, 0, 0.1, 0.1] }, ix(11));
    expect(location.hash).toBe('#/view/2027/25?hl=3486&via=link');
    await waitFor(() => expect(pageOn()).toBe(25));
    expect(viewer.props!.slots).toHaveLength(4);
  });

  it('a catalog update keeps the section ribbon on the page the reader scrolled to', async () => {
    const { deps, catalogStore } = makeDeps();
    location.hash = '#/tile/shtapik/70';
    await rest(); // the hashchange of the opening would remount the viewer
    render(<App deps={deps} />);
    await waitFor(() => expect(pageOn()).toBe(11));
    viewer.props!.onPageChange(ix(12));
    await waitFor(() => expect(viewer.mounts).toBeGreaterThan(0));
    const mounts = viewer.mounts;
    catalogStore.current.mockResolvedValue({ catalog: structuredClone(catalog), pdfs: { '2021': new Blob(), '2027': new Blob() } });
    catalogStore.checkForUpdate.mockResolvedValue('updated');
    window.dispatchEvent(new Event('online'));
    await waitFor(() => expect(viewer.mounts).toBe(mounts + 1));
    expect(pageOn()).toBe(12);
  });

  it('a tile without pages says so', async () => {
    location.hash = '#/tile/arhiv';
    render(<App deps={makeDeps().deps} />);
    expect(await screen.findByText('В этой версии каталога нет таких страниц')).toBeTruthy();
  });

  it('home shows one table of contents row under search', async () => {
    const { deps } = makeDeps();
    render(<App deps={deps} />);
    expect((await screen.findByText('Оглавление')).closest('a')!.getAttribute('href')).toBe('#/view/2021/7');
    const order = [...document.querySelectorAll('.search, a.row, a.tile')]
      .map(el => (el.classList.contains('search') ? 'search' : el.textContent));
    expect(order.slice(0, 2)).toEqual(['search', 'Оглавление']);
    expect(screen.queryByText(/Оглавление 20/)).toBeNull();
    fireEvent.input(screen.getByPlaceholderText('Артикул или название…'), { target: { value: '3486' } });
    await waitFor(() => expect(screen.queryByText('Оглавление')).toBeNull());
  });

  it('settings show the state of the catalog as a table', async () => {
    location.hash = '#/settings';
    const { deps } = makeDeps();
    render(<App deps={deps} />);
    await screen.findByRole('table');
    const rows = [...document.querySelectorAll('table.status tr')].map(r => [r.querySelector('th')!.textContent, r.querySelector('td')!.textContent]);
    expect(rows).toEqual([
      ['Каталог', 'от 02.01.2026'], ['Размер', '6,5 МБ'],
      ['Последняя проверка', 'ещё не было'], ['Приложение', 'актуально'],
    ]);
    expect(document.body.textContent).not.toMatch(/Версия каталога|2021|2027/);
  });

  it('shows the download size on first load', async () => {
    const { deps, catalogStore } = makeDeps({ current: null });
    catalogStore.checkForUpdate.mockReturnValue(new Promise(() => {}));
    render(<App deps={deps} />);
    expect(await screen.findByText('Загружаем каталог (около 40 МБ)…')).toBeTruthy();
  });

  it('the tree is one list of systems and their sections', async () => {
    location.hash = '#/all';
    const { deps } = makeDeps();
    render(<App deps={deps} />);
    await screen.findByText('IVAPER 62');
    const links = [...document.querySelectorAll('.tree a')].map(a => [a.textContent, a.getAttribute('href')]);
    expect(links).toEqual([['Штапик', '#/tile/shtapik/62'], ['Штапик', '#/tile/shtapik/70'], ['Рамы', '#/tile/ramy/70']]);
    expect(screen.getByText('IVAPER 70').closest('a')).toBeNull();
    expect(screen.queryByText(/2021|2027/)).toBeNull();
  });

  it('bookmarks link to their document, old ones to 2027', async () => {
    location.hash = '#/bookmarks';
    const { deps, userStore } = makeDeps();
    userStore.listBookmarks.mockResolvedValue([
      { id: 'a', title: 'новая', at: 2, target: { source: 'catalog', doc: '2021', articleId: '3486', pdfPage: 11 } },
      { id: 'b', title: 'старая', at: 1, target: { source: 'catalog', printed: '34', pdfPage: 26 } },
    ] as never);
    render(<App deps={deps} />);
    expect((await screen.findByText('новая')).closest('a')!.getAttribute('href')).toBe('#/view/2021/11?hl=3486');
    expect(screen.getByText('старая').closest('a')!.getAttribute('href')).toBe('#/view/2027/26');
  });

  it('viewer shows the path only and saves the document in targets', async () => {
    location.hash = '#/view/2021/11?hl=3486';
    viewer.props = null;
    const { deps, userStore } = makeDeps();
    render(<App deps={deps} />);
    await waitFor(() => expect(viewer.props).not.toBeNull());
    const p = viewer.props!;
    expect(p.labelOf).toBeUndefined();
    expect(p.slots).toEqual([{ doc: '2027', pdfPage: 25 }, { doc: '2027', pdfPage: 26 }, { doc: '2021', pdfPage: 11 }, { doc: '2021', pdfPage: 12 }]);
    expect(screen.getByTestId('path').textContent).toBe('IVAPER 70 › Штапик');
    p.onPageChange(ix(11));
    expect(userStore.pushRecent).toHaveBeenLastCalledWith(
      { source: 'catalog', doc: '2021', articleId: '3486', pdfPage: 11 }, '3486 Штапик обзорный',
    );
    p.onPageChange(ix(12));
    await waitFor(() => expect(userStore.pushRecent).toHaveBeenLastCalledWith(
      { source: 'catalog', doc: '2021', printed: undefined, pdfPage: 12 }, 'Штапик · IVAPER 70',
    ));
  });

  it('the address and recents follow the page the reader stopped at', async () => {
    location.hash = '#/view/2021/11?via=link';
    const { deps, userStore } = makeDeps();
    await new Promise(r => setTimeout(r, 20)); // the hashchange of the opening would remount the viewer
    render(<App deps={deps} />);
    await waitFor(() => expect(viewer.props).not.toBeNull());
    viewer.props!.onPageChange(ix(11));
    history.replaceState({ step: 3, fromLink: true }, '');
    const replaced = vi.spyOn(history, 'replaceState');
    const length = history.length;
    // a fling: the pages passed on the way are neither written to the address nor remembered
    viewer.props!.onPageChange(ix(12));
    viewer.props!.onPageChange(ix(11));
    viewer.props!.onPageChange(ix(12));
    await waitFor(() => expect(location.hash).toBe('#/view/2021/12?via=link'));
    expect(replaced).toHaveBeenCalledTimes(1);
    expect(userStore.pushRecent).toHaveBeenCalledTimes(2);
    expect(history.length).toBe(length);
    expect(history.state).toEqual({ step: 3, fromLink: true });
    replaced.mockRestore();
  });

  it('a page change still pending is not written over the next screen', async () => {
    location.hash = '#/view/2021/11';
    const { deps } = makeDeps();
    await new Promise(r => setTimeout(r, 20)); // the hashchange of the opening would remount the viewer
    render(<App deps={deps} />);
    await waitFor(() => expect(viewer.props).not.toBeNull());
    viewer.props!.onPageChange(ix(11));
    viewer.props!.onPageChange(ix(12));
    location.hash = '#/bookmarks';
    await new Promise(r => setTimeout(r, 650));
    expect(location.hash).toBe('#/bookmarks');
  });

  const stored = () => JSON.parse(sessionStorage.getItem('returnStack') ?? '[]');
  const link = { kind: 'article', articleId: '3486', rect: [0, 0, 0.1, 0.1] } as const;
  const open = async (hash: string) => {
    location.hash = hash;
    viewer.props = null;
    render(<App deps={makeDeps().deps} />);
    await waitFor(() => expect(viewer.props).not.toBeNull());
  };

  it('tapping article link pushes current page and navigates with via=link', async () => {
    await open('#/view/2021/12');
    expect(viewer.props!.linksOf!(ix(12))).toEqual([]);
    viewer.props!.onLink!({ ...link, rect: [...link.rect] }, ix(12));
    // the article is in 2027 too: the catalog shows it there
    expect(location.hash).toBe('#/view/2027/25?hl=3486&via=link');
    expect(stored()).toEqual([{ doc: '2021', pdfPage: 12 }]);
    const button = await screen.findByText('‹ Вернуться: Штапик · IVAPER 70');
    await waitFor(() => expect(pageOn()).toBe(25));
    fireEvent.click(button);
    await waitFor(() => expect(location.hash).toBe('#/view/2021/12'));
    await waitFor(() => expect(pageOn()).toBe(12));
    expect(stored()).toEqual([]);
    expect(screen.queryByText(/Вернуться/)).toBeNull();
  });

  it('returns to the page where the link was tapped after swiping', async () => {
    await open('#/view/2021/11');
    viewer.props!.onPageChange(ix(12));
    viewer.props!.onLink!({ kind: 'goto', pdfPage: 11, rect: [0, 0, 0.1, 0.1] }, ix(12));
    expect(location.hash).toBe('#/view/2021/11?via=link');
    expect(stored()).toEqual([{ doc: '2021', pdfPage: 12 }]);
    expect(await screen.findByText('‹ Вернуться: Штапик · IVAPER 70')).toBeTruthy();
    await waitFor(() => expect(pageOn()).toBe(11));
  });

  it('a link on a page below the middle one returns to that page', async () => {
    await open('#/view/2021/11');
    viewer.props!.onPageChange(ix(11));
    viewer.props!.onLink!({ kind: 'goto', pdfPage: 11, rect: [0, 0, 0.1, 0.1] }, ix(12));
    expect(stored()).toEqual([{ doc: '2021', pdfPage: 12 }]);
    fireEvent.click(await screen.findByText('‹ Вернуться: Штапик · IVAPER 70'));
    await waitFor(() => expect(location.hash).toBe('#/view/2021/12'));
  });

  it('return button names the section it returns to', async () => {
    sessionStorage.setItem('returnStack', JSON.stringify([{ doc: '2021', pdfPage: 11 }]));
    await open('#/view/2027/25?via=link');
    expect(screen.getByText('‹ Вернуться: Штапик · IVAPER 70')).toBeTruthy();
    expect(screen.queryByText(/2\.09|2021/)).toBeNull();
  });

  it('return button and system back walk a 3-step chain', async () => {
    const goto = (pdfPage: number) =>
      viewer.props!.onLink!({ kind: 'goto', pdfPage, rect: [0, 0, 0.1, 0.1] }, ix(pageOn()!));
    const onPage = (n: number) => waitFor(() => expect(pageOn()).toBe(n));
    await open('#/view/2021/11');
    goto(12);
    await screen.findByText('‹ Вернуться: Штапик · IVAPER 70');
    await onPage(12);
    goto(11);
    await onPage(11);
    expect(stored()).toEqual([{ doc: '2021', pdfPage: 11 }, { doc: '2021', pdfPage: 12 }]);
    const button = await screen.findByText('‹ Вернуться: Штапик · IVAPER 70');
    fireEvent.click(button);
    expect(await screen.findByText('‹ Вернуться: Штапик · IVAPER 70')).toBeTruthy();
    await onPage(12);
    expect(location.hash).toBe('#/view/2021/12');
    expect(stored()).toEqual([{ doc: '2021', pdfPage: 11 }]);
    history.back(); // the system "Back"
    await waitFor(() => expect(screen.queryByText(/Вернуться/)).toBeNull());
    await onPage(11);
    expect(location.hash).toBe('#/view/2021/11');
    expect(stored()).toEqual([]);
  });

  it('return without an app history entry replaces the URL', async () => {
    sessionStorage.setItem('returnStack', JSON.stringify([{ doc: '2021', pdfPage: 11 }]));
    await open('#/view/2027/25?via=link');
    fireEvent.click(screen.getByText('‹ Вернуться: Штапик · IVAPER 70'));
    await waitFor(() => expect(location.hash).toBe('#/view/2021/11?via=back'));
    expect(stored()).toEqual([]);
  });

  const rowAt = async (href: string) => {
    await screen.findByText('Штапик 2.09');
    return document.querySelector<HTMLAnchorElement>(`a.row[href="${href}"]`)!;
  };
  const press = (el: Element, type: string, x = 0, y = 0) =>
    act(() => { el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y })); });
  const hold = async (el: Element) => {
    vi.useFakeTimers();
    await press(el, 'pointerdown');
    await act(() => { vi.advanceTimersByTime(500); });
    vi.useRealTimers();
  };
  /** Rows of pages with thumbnails: the bookmarks of page 2.09 (2021) and page 33 (2027). */
  const withMarks = (made = withThumbs()) => {
    made.userStore.listBookmarks.mockResolvedValue([
      { id: 'a', title: 'Штапик 2.09', at: 2, target: { source: 'catalog', doc: '2021', printed: '2.09', pdfPage: 11 } },
      { id: 'b', title: 'Штапик 33', at: 1, target: { source: 'catalog', doc: '2027', printed: '33', pdfPage: 25 } },
    ] as never);
    return made;
  };
  const openSection = async () => {
    location.hash = '#/bookmarks';
    // jsdom reports the navigation later (browsers do it at once): let it pass before the app listens
    await new Promise(r => setTimeout(r, 20));
    render(<App deps={withMarks().deps} />);
    return rowAt('#/view/2021/11');
  };

  it('a row shows placeholder then image', async () => {
    const { service, draw } = fakeThumbs();
    const row = await openSection();
    const thumb = row.querySelector('.thumb')!;
    expect(thumb.getAttribute('data-label')).toBe('Штапик · IVAPER 70');
    expect(thumb.querySelector('img')).toBeNull();
    await waitFor(() => expect(service.want).toHaveBeenCalledWith('2021', 11, true));
    await draw('2021', 11);
    expect(thumb.querySelector('img')!.getAttribute('src')).toBe('blob:2021-11');
    expect(thumb.hasAttribute('data-label')).toBe(false);
  });

  it('asks for rows in view bottom-up, so they are drawn top-down', async () => {
    const seen: Element[] = [];
    let report: (entries: unknown[]) => void = () => {};
    vi.stubGlobal('IntersectionObserver', class {
      constructor(cb: (entries: unknown[]) => void) { report = cb; }
      observe(el: Element) { seen.push(el); }
      unobserve() {}
    });
    const { service } = fakeThumbs();
    await openSection();
    await waitFor(() => expect(seen).toHaveLength(2));
    expect(service.want).not.toHaveBeenCalled();
    report(seen.map(target => ({ target, isIntersecting: true })));
    expect(service.want.mock.calls).toEqual([['2027', 25, true], ['2021', 11, true]]);
  });

  it('long press opens preview, tap opens page', async () => {
    const { service } = fakeThumbs();
    const row = await openSection();
    await hold(row);
    const page = await screen.findByTestId('pdf-page');
    expect([page.dataset.page, page.dataset.text, page.dataset.links]).toEqual(['11', 'false', 'false']);
    expect(paused(service)).toBe(true);
    expect(fireEvent.click(row)).toBe(false); // the click of the same press is swallowed
    fireEvent.click(page); // a stray click without a new press does nothing
    expect(location.hash).toBe('#/bookmarks');
    await press(page, 'pointerdown');
    fireEvent.click(page);
    await waitFor(() => expect(location.hash).toBe('#/view/2021/11'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await waitFor(() => expect(pageOn()).toBe(11));
    // the viewer takes the document the preview has opened, and opens the other one of the catalog
    expect(pdf.load).toHaveBeenCalledTimes(2);
    expect(pdf.destroy).not.toHaveBeenCalled();
  });

  it('keeps one open pdf per document across navigations', async () => {
    const { deps } = makeDeps();
    location.hash = '#/view/2021/11';
    const app = render(<App deps={deps} />);
    for (const [hash, page] of [['#/view/2021/11', 11], ['#/view/2027/25', 25], ['#/view/2021/12', 12]] as const) {
      viewer.props = null;
      location.hash = hash;
      await waitFor(() => expect(pageOn()).toBe(page));
    }
    expect(pdf.load).toHaveBeenCalledTimes(2);
    expect(pdf.destroy).not.toHaveBeenCalled();
    app.unmount();
    await waitFor(() => expect(pdf.destroy).toHaveBeenCalledTimes(2));
  });

  it('a catalog update closes the replaced pdfs', async () => {
    const { deps, catalogStore } = makeDeps();
    location.hash = '#/view/2021/11';
    render(<App deps={deps} />);
    await waitFor(() => expect(pageOn()).toBe(11));
    catalogStore.current.mockResolvedValue({ catalog, pdfs: { '2021': new Blob(), '2027': new Blob() } });
    catalogStore.checkForUpdate.mockResolvedValue('updated');
    window.dispatchEvent(new Event('online'));
    await waitFor(() => expect(pdf.load).toHaveBeenCalledTimes(4)); // both documents, then both new ones
    await waitFor(() => expect(pdf.destroy).toHaveBeenCalledTimes(2));
  });

  it('a catalog update keeps the page the reader scrolled to', async () => {
    const { deps, catalogStore } = makeDeps();
    location.hash = '#/view/2021/11';
    await rest(); // the hashchange of the opening would remount the viewer
    const app = render(<App deps={deps} />);
    await waitFor(() => expect(pageOn()).toBe(11));
    viewer.props!.onPageChange(ix(12));
    await waitFor(() => expect(viewer.mounts).toBeGreaterThan(0)); // effects run after the paint
    const mounts = viewer.mounts;
    catalogStore.current.mockResolvedValue({ catalog, pdfs: { '2021': new Blob(), '2027': new Blob() } });
    catalogStore.checkForUpdate.mockResolvedValue('updated');
    window.dispatchEvent(new Event('online'));
    await waitFor(() => expect(viewer.mounts).toBe(mounts + 1));
    expect(pageOn()).toBe(12);
    // the replaced and the new documents are closed here, not during the next test
    app.unmount();
    await waitFor(() => expect(pdf.destroy).toHaveBeenCalledTimes(4));
  });

  it('preview closes by a tap outside and by the system Back', async () => {
    const { service } = fakeThumbs();
    const row = await openSection();
    for (const close of ['outside', 'back'] as const) {
      await hold(row);
      await screen.findByTestId('pdf-page');
      if (close === 'outside') {
        const dialog = screen.getByRole('dialog');
        await press(dialog, 'pointerdown');
        fireEvent.click(dialog);
      } else {
          history.back();
      }
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      await waitFor(() => expect(history.state?.preview).toBeUndefined()); // the extra entry is gone
      expect(location.hash).toBe('#/bookmarks');
      // effect cleanups run after the next paint
      await waitFor(() => expect(paused(service)).toBe(false));
    }
    expect(pdf.load).toHaveBeenCalledTimes(1); // closing a preview keeps the pdf open
    expect(pdf.destroy).not.toHaveBeenCalled();
  });

  it('numbers history entries from home and «‹ Главная» walks back over them', async () => {
    fakeThumbs();
    const go = vi.spyOn(history, 'go').mockImplementation(() => {});
    render(<App deps={withMarks().deps} />);
    await waitFor(() => expect(history.state).toEqual({ step: 0 }));
    location.hash = '#/bookmarks';
    await waitFor(() => expect(history.state).toEqual({ step: 1, prev: '#/' }));
    const row = await rowAt('#/view/2021/11');
    await rest(); // jsdom reports the navigation later: its popstate would close the preview

    await hold(row);
    expect(history.state).toEqual({ preview: true, prev: '#/bookmarks', step: 2 });
    const page = await screen.findByTestId('pdf-page');
    await press(page, 'pointerdown');
    fireEvent.click(page); // replaces the preview entry
    await waitFor(() => expect(pageOn()).toBe(11));
    expect(history.state).toEqual({ prev: '#/bookmarks', step: 2 });

    viewer.props!.onLink!({ kind: 'goto', pdfPage: 12, rect: [0, 0, 0.1, 0.1] }, ix(11));
    expect(history.state).toEqual({ fromLink: true, step: 3 });
    await screen.findByText('‹ Вернуться: Штапик · IVAPER 70');

    expect(fireEvent.click(screen.getByLabelText('На главный экран'))).toBe(false);
    expect(go.mock.calls).toEqual([[-3]]);
    go.mockRestore();
  });

  it('the path above a page opens the ribbon of its section and the list of systems', async () => {
    render(<App deps={makeDeps().deps} />);
    await waitFor(() => expect(history.state).toEqual({ step: 0 }));
    location.hash = '#/tile/shtapik/70';
    await waitFor(() => expect(pageOn()).toBe(11));
    await rest();
    // a link on the ribbon opens the whole catalog
    viewer.props!.onLink!({ kind: 'goto', pdfPage: 12, rect: [0, 0, 0.1, 0.1] }, ix(11));
    await waitFor(() => expect(location.hash).toBe('#/view/2021/12?via=link'));
    await waitFor(() => expect(pageOn()).toBe(12));
    const system = await screen.findByRole('link', { name: 'IVAPER 70' });
    expect(system.getAttribute('href')).toBe('#/tile/shtapik/70');
    expect(fireEvent.click(system)).toBe(false);
    await waitFor(() => expect(location.hash).toBe('#/tile/shtapik/70'));
    await waitFor(() => expect(pageOn()).toBe(11));
    fireEvent.click(screen.getByRole('link', { name: 'Штапик' }));
    await waitFor(() => expect(location.hash).toBe('#/tile/shtapik'));
  });

  it('⚙ on the settings screen does not navigate', async () => {
    render(<App deps={makeDeps().deps} />);
    await waitFor(() => expect(history.state).toEqual({ step: 0 }));
    // queried anew each time: the header is rebuilt, and the node may become another link
    const gear = () => screen.getByLabelText('Настройки', { selector: 'a' });
    expect(fireEvent.click(gear())).toBe(true);
    await screen.findByRole('heading', { name: 'Настройки' });
    expect(fireEvent.click(gear())).toBe(false);
  });

  it('«‹ Главная» walks back from an entry that has lost its number', async () => {
    const go = vi.spyOn(history, 'go').mockImplementation(() => {});
    render(<App deps={makeDeps().deps} />);
    await waitFor(() => expect(history.state).toEqual({ step: 0 }));
    location.hash = '#/bookmarks';
    await waitFor(() => expect(history.state).toEqual({ step: 1, prev: '#/' }));
    await screen.findByLabelText('На главный экран');
    history.replaceState(null, ''); // a link to the same address does this
    fireEvent.click(screen.getByLabelText('На главный экран'));
    expect(go.mock.calls).toEqual([[-1]]);
    go.mockRestore();
  });

  it('«‹ Главная» replaces the entry when the app was not opened at home', async () => {
    sessionStorage.setItem('returnStack', JSON.stringify([{ doc: '2021', pdfPage: 11 }]));
    await open('#/view/2027/25?via=link');
    expect(history.state).toBeFalsy();
    fireEvent.click(screen.getByText('‹ Вернуться: Штапик · IVAPER 70'));
    await waitFor(() => expect(location.hash).toBe('#/view/2021/11?via=back'));
    expect(history.state).toBeFalsy(); // still unnumbered
    fireEvent.click(screen.getByLabelText('На главный экран'));
    await waitFor(() => expect(history.state).toEqual({ step: 0 }));
    expect(location.hash).toBe('#/');
  });

  it('short tap navigates normally', async () => {
    fakeThumbs();
    const row = await openSection();
    await press(row, 'pointerdown');
    await press(row, 'pointerup');
    fireEvent.click(row);
    await waitFor(() => expect(location.hash).toBe('#/view/2021/11'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('move cancels long press', async () => {
    fakeThumbs();
    const row = await openSection();
    vi.useFakeTimers();
    await press(row, 'pointerdown', 10, 10);
    await press(row, 'pointermove', 10, 30);
    await act(() => { vi.advanceTimersByTime(1000); });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a scrolling list pauses thumbnail queue for 500 ms', async () => {
    const { service } = fakeThumbs();
    const row = await openSection();
    await waitFor(() => expect(service.want).toHaveBeenCalled());
    vi.useFakeTimers();
    fireEvent.scroll(row.closest('main')!);
    vi.advanceTimersByTime(400);
    fireEvent.scroll(row.closest('main')!);
    vi.advanceTimersByTime(499);
    expect(paused(service)).toBe(true);
    expect(service.pause).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(paused(service)).toBe(false);
  });

  it('search hits have thumbnails of their pages', async () => {
    const { service } = fakeThumbs();
    render(<App deps={withThumbs().deps} />);
    fireEvent.input(await screen.findByRole('searchbox'), { target: { value: '3486' } });
    await waitFor(() => expect(service.want).toHaveBeenCalledWith('2027', 25, true));
    expect([...document.querySelectorAll('a.hit .thumb')].map(t => t.getAttribute('data-label'))).toEqual(['Штапик · IVAPER 62']);
  });

  it('bookmark and recent rows show a thumbnail, no document badge', async () => {
    location.hash = '#/bookmarks';
    fakeThumbs();
    const { deps, userStore } = withThumbs();
    const target = { source: 'catalog', doc: '2021', articleId: '3486', pdfPage: 11 };
    userStore.listBookmarks.mockResolvedValue([{ id: 'a', title: 'Штапик', at: 2, target }] as never);
    userStore.listRecents.mockResolvedValue([
      { id: 'b', title: 'Штапик', at: 1, target: { source: 'catalog', printed: '33', pdfPage: 25 } },
    ] as never);
    render(<App deps={deps} />);
    await screen.findAllByText('Штапик');
    expect([...document.querySelectorAll('a.row')].map(a =>
      [a.querySelector('.badge'), a.querySelector('.thumb')!.getAttribute('data-label')],
    )).toEqual([[null, 'Штапик · IVAPER 70'], [null, 'Штапик · IVAPER 62']]);
  });

  it('settings shows thumbnail progress', async () => {
    location.hash = '#/settings';
    const progress = { done: 1, total: 4 };
    const { draw } = fakeThumbs(progress);
    render(<App deps={withThumbs().deps} />);
    expect((await screen.findByText('Превью')).nextElementSibling!.textContent).toBe('готово 1 из 4');
    progress.done = 2;
    await draw('2021', 11);
    expect(screen.getByText('Превью').nextElementSibling!.textContent).toBe('готово 2 из 4');
  });

  it('viewer pauses thumbnail queue', async () => {
    const { service } = fakeThumbs();
    location.hash = '#/view/2021/11';
    viewer.props = null;
    render(<App deps={withThumbs().deps} />);
    await waitFor(() => expect(viewer.props).not.toBeNull());
    await waitFor(() => expect(paused(service)).toBe(true));
    location.hash = '#/view/2021/12'; // the next viewer keeps it paused
    await waitFor(() => expect(pageOn()).toBe(12));
    await waitFor(() => expect(paused(service)).toBe(true));
    location.hash = '#/';
    await waitFor(() => expect(paused(service)).toBe(false));
  });

  it('opening from search starts a new chain', async () => {
    sessionStorage.setItem('returnStack', JSON.stringify([{ doc: '2021', pdfPage: 11 }]));
    await open('#/view/2027/25?hl=3486');
    expect(stored()).toEqual([]);
    expect(screen.queryByText(/Вернуться/)).toBeNull();
  });

  it('an open preview recovers when a later reopen succeeds', async () => {
    fakeThumbs();
    const row = await openSection();
    await hold(row);
    await screen.findByTestId('pdf-page');
    act(() => show('hidden'));
    await waitFor(() => expect(pdf.destroy).toHaveBeenCalledTimes(1));
    pdf.load.mockImplementationOnce(async () => { throw new Error('нет памяти'); });
    act(() => show('visible'));
    await screen.findByText('Не удалось открыть файл');
    act(() => show('visible'));
    expect(await screen.findByTestId('pdf-page')).toBeTruthy();
    expect(screen.queryByText('Не удалось открыть файл')).toBeNull();
  });

  it('an open preview re-opens its document after the background', async () => {
    fakeThumbs();
    const row = await openSection();
    await hold(row);
    await screen.findByTestId('pdf-page');
    act(() => show('hidden'));
    await waitFor(() => expect(pdf.destroy).toHaveBeenCalledTimes(1));
    act(() => show('visible'));
    await waitFor(() => expect(pdf.load).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId('pdf-page')).toBeTruthy();
  });
});

function fakeAppUpdate({ result = 'none' as AppUpdateResult, updated = false } = {}) {
  let waiting = false;
  const listeners = new Set<() => void>();
  const found = () => act(() => { waiting = true; listeners.forEach(fn => fn()); });
  const appUpdate = {
    available: () => waiting,
    subscribe: (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; },
    check: vi.fn(async (): Promise<AppUpdateResult> => {
      if (result === 'available') { waiting = true; listeners.forEach(fn => fn()); }
      return result;
    }),
    apply: vi.fn(async () => {}),
    consumeUpdatedFlag: vi.fn(async () => updated),
  } satisfies AppUpdate;
  return { appUpdate, found };
}

describe('app update', () => {
  const BANNER = 'Доступна новая версия приложения';
  const applyButton = () => screen.queryByRole('button', { name: 'Обновить' });
  const open = (over: Parameters<typeof makeDeps>[0], fake: ReturnType<typeof fakeAppUpdate>) => {
    const made = makeDeps(over);
    made.deps.appUpdate = fake.appUpdate;
    render(<App deps={made.deps} />);
    return made;
  };
  /** Opens «Настройки» and, when the startup check is over, taps «Проверить обновления». */
  const checkInSettings = async (check: string, app: AppUpdateResult) => {
    location.hash = '#/settings';
    const fake = fakeAppUpdate();
    const { catalogStore } = open({}, fake);
    await waitFor(() => expect(fake.appUpdate.check).toHaveBeenCalled());
    catalogStore.checkForUpdate.mockResolvedValue(check);
    if (app === 'available') {
      fake.appUpdate.check.mockImplementation(async () => { await fake.found(); return app; });
    } else fake.appUpdate.check.mockResolvedValue(app);
    fireEvent.click(await screen.findByRole('button', { name: 'Проверить обновления' }));
    return fake;
  };

  it('home shows update banner when app update is available', async () => {
    const fake = fakeAppUpdate();
    open({}, fake);
    await screen.findByText('Штапик');
    expect(screen.queryByText(BANNER)).toBeNull();
    await fake.found();
    expect(screen.getByText(BANNER)).toBeTruthy();
    expect(screen.queryByLabelText('Закрыть')).toBeNull();
    fireEvent.click(applyButton()!);
    expect(fake.appUpdate.apply).toHaveBeenCalledTimes(1);
  });

  it('no banner while the first catalog download runs', async () => {
    const fake = fakeAppUpdate();
    const made = makeDeps({ current: null });
    made.catalogStore.checkForUpdate.mockReturnValue(new Promise(() => {}));
    made.deps.appUpdate = fake.appUpdate;
    render(<App deps={made.deps} />);
    await screen.findByText('Загружаем каталог (около 40 МБ)…');
    await fake.found();
    expect(screen.queryByText(BANNER)).toBeNull();
  });

  it('the banner is on the home screen only', async () => {
    location.hash = '#/all';
    const fake = fakeAppUpdate();
    open({}, fake);
    await screen.findByText('Весь каталог');
    await fake.found();
    expect(screen.queryByText(BANNER)).toBeNull();
  });

  it('check result names both catalog and app', async () => {
    const fake = await checkInSettings('updated', 'available');
    expect(await screen.findByText('Каталог обновлён. Есть новая версия приложения')).toBeTruthy();
    fireEvent.click(applyButton()!);
    expect(fake.appUpdate.apply).toHaveBeenCalledTimes(1);
  });

  it('check result names the new app version alone', async () => {
    await checkInSettings('up-to-date', 'available');
    expect(await screen.findByText('Есть новая версия приложения')).toBeTruthy();
    expect(applyButton()).toBeTruthy();
  });

  it.each([
    ['updated', 'Каталог обновлён'],
    ['up-to-date', 'У вас последняя версия'],
  ])('catalog-only result unchanged: %s', async (check, text) => {
    await checkInSettings(check, 'none');
    expect(await screen.findByText(text)).toBeTruthy();
    expect(applyButton()).toBeNull();
  });

  it('does not call the app latest when its check failed', async () => {
    await checkInSettings('up-to-date', 'offline');
    expect(await screen.findByText('Не удалось проверить обновления')).toBeTruthy();
  });

  it('a pending app check keeps the button busy but not the catalog', async () => {
    const fake = fakeAppUpdate();
    fake.appUpdate.check.mockReturnValue(new Promise(() => {}));
    open({ current: null, check: 'offline' }, fake);
    expect(await screen.findByText(/Каталог ещё не загружен/)).toBeTruthy();
    location.hash = '#/settings';
    const button = await screen.findByRole('button', { name: 'Проверить обновления' }) as HTMLButtonElement;
    fireEvent.click(button);
    await waitFor(() => expect(button.disabled).toBe(true));
    await fake.found(); // the banner and «Обновить» do not wait for check()
    expect(applyButton()).toBeTruthy();
  });

  it('looks for a new app version when the network returns', async () => {
    const fake = fakeAppUpdate();
    open({}, fake);
    await waitFor(() => expect(fake.appUpdate.check).toHaveBeenCalledTimes(1));
    window.dispatchEvent(new Event('online'));
    await waitFor(() => expect(fake.appUpdate.check).toHaveBeenCalledTimes(2));
  });

  it('settings shows app updated once after apply', async () => {
    location.hash = '#/settings';
    const fake = fakeAppUpdate({ updated: true });
    open({}, fake);
    const app = () => screen.getByText('Приложение').nextElementSibling!.textContent;
    await waitFor(() => expect(app()).toBe('обновлено'));
    expect(fake.appUpdate.consumeUpdatedFlag).toHaveBeenCalledTimes(1);
    cleanup();
    open({}, fakeAppUpdate());
    await screen.findByRole('button', { name: 'Проверить обновления' });
    expect(app()).toBe('актуально');
  });

  it('no appUpdate dep keeps app working', async () => {
    const { deps } = makeDeps({ check: 'updated' });
    render(<App deps={deps} />);
    await screen.findByText('Штапик');
    expect(screen.queryByText(BANNER)).toBeNull();
    location.hash = '#/settings';
    fireEvent.click(await screen.findByRole('button', { name: 'Проверить обновления' }));
    expect(await screen.findByText('Каталог обновлён')).toBeTruthy();
    expect(applyButton()).toBeNull();
  });

});
