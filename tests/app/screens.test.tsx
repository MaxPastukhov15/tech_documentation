// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vite-plus/test';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/preact';

vi.mock('../../src/app/viewer/Viewer', () => ({ Viewer: () => null }));
vi.mock('../../src/app/pdf', () => ({ loadPdf: vi.fn(async () => ({})) }));

import { App, type AppDeps } from '../../src/app/App';
import type { CatalogData } from '../../src/parser/types';
import type { UserStore, OwnFileInfo } from '../../src/app/userStore';
import type { CatalogStore } from '../../src/app/catalogStore';

const catalog: CatalogData = {
  version: '1', publishedAt: '2026-01-02T00:00:00Z', tree: [],
  documents: [{
    id: '2027', title: 'Каталог 2027', layout: 'ivaper', pdfFile: 'c.pdf', pdfBytes: 1, pdfHash: 'h', links: {},
    pages: [
      { pdfPage: 25, printed: '33', system: '70', section: 'Штапик', tiles: ['shtapik'] },
      { pdfPage: 26, printed: '34', system: '70', section: 'Рамы', tiles: ['ramy'] },
    ],
  }],
  articles: [{
    id: '3486', numbers: ['3486'],
    locations: [{ doc: '2027', name: 'Соединитель импоста', pdfPage: 25, alsoOn: [26], system: '70' }],
  }],
};

function makeDeps(over: {
  current?: unknown; check?: string; notice?: string | null; files?: OwnFileInfo[];
} = {}) {
  const catalogStore = {
    current: vi.fn(async () => ('current' in over ? over.current : { catalog, pdfs: { '2027': new Blob() } })),
    checkForUpdate: vi.fn(async () => over.check ?? 'up-to-date'),
    pendingNotice: vi.fn(async () => over.notice ?? null),
    ackNotice: vi.fn(async () => {}),
    lastCheck: vi.fn(async () => null),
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
    flags: { get: async () => false, set: async () => {} },
    loadOwnText: async () => [],
    indexOwnFile: async () => {},
  };
  return { deps, catalogStore, userStore };
}

beforeEach(() => { location.hash = '#/'; });
afterEach(cleanup);

describe('screens', () => {
  it('shows offline-empty message', async () => {
    const { deps } = makeDeps({ current: null, check: 'offline' });
    render(<App deps={deps} />);
    expect(await screen.findByText(/Каталог ещё не загружен\. Подключитесь к интернету/)).toBeTruthy();
  });

  it('search links to the page with highlight', async () => {
    const { deps } = makeDeps();
    render(<App deps={deps} />);
    const input = await screen.findByRole('searchbox');
    fireEvent.input(input, { target: { value: '348' } });
    const link = (await screen.findByText(/3486/)).closest('a')!;
    expect(link.getAttribute('href')).toBe('#/view/2027/25?hl=3486');
  });

  it('shows only tiles that have pages', async () => {
    const { deps } = makeDeps();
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
});
