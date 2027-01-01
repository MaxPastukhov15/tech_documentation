// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vite-plus/test';
import { render, screen, fireEvent, cleanup } from '@testing-library/preact';
import type { PageLink } from '../../src/parser/types';
import { LinkLayer } from '../../src/app/viewer/LinkLayer';

vi.mock('../../src/app/viewer/PdfPage', async () => {
  const { LinkLayer } = await import('../../src/app/viewer/LinkLayer');
  return {
    PdfPage: (p: import('../../src/app/viewer/PdfPage').PdfPageProps) =>
      p.pdfPage === 1 ? <LinkLayer links={p.links ?? []} onLink={p.onLink!} /> : null,
  };
});
import { Viewer } from '../../src/app/viewer/Viewer';

afterEach(cleanup);

const links: PageLink[] = [
  { kind: 'article', articleId: '1702', rect: [0.1, 0.2, 0.3, 0.25] },
  { kind: 'goto', pdfPage: 7, rect: [0.5, 0.9, 0.75, 1] },
];

describe('LinkLayer', () => {
  it('places links in percent of the page and reports taps', () => {
    const onLink = vi.fn();
    render(<LinkLayer links={links} onLink={onLink} />);
    const article = screen.getByRole('button', { name: 'Артикул 1702' });
    expect([article.style.left, article.style.top, article.style.width, article.style.height])
      .toEqual(['10%', '20%', '20%', '5%']);
    fireEvent.click(article);
    fireEvent.click(screen.getByRole('button', { name: 'Переход по ссылке' }));
    expect(onLink.mock.calls.map(c => c[0])).toEqual(links);
  });

  it('viewer ignores taps that end a drag or a pinch', async () => {
    const onLink = vi.fn();
    const doc = { getPage: async () => ({ getViewport: () => ({ width: 595, height: 842 }) }) } as never;
    render(
      <Viewer slots={[{ doc: "a", pdfPage: 1 }, { doc: "a", pdfPage: 2 }]} docs={{ a: doc }} initialPage={1} labelOf={String} onPageChange={() => {}}
        onBookmark={() => {}} linksOf={() => links} onLink={onLink} footer={<p>подвал</p>} />,
    );
    expect(screen.getByText('подвал')).toBeTruthy();
    const link = await screen.findByRole('button', { name: 'Артикул 1702' });
    const at = (pointerId: number, x: number, y: number) => ({ pointerId, clientX: x, clientY: y });

    fireEvent.pointerDown(link, at(1, 100, 100));
    fireEvent.pointerMove(link, at(1, 100, 140));
    fireEvent.pointerUp(link, at(1, 100, 140));
    fireEvent.click(link);
    expect(onLink).not.toHaveBeenCalled();

    fireEvent.pointerDown(link, at(2, 100, 100));
    fireEvent.pointerDown(link, at(3, 200, 100));
    fireEvent.pointerUp(link, at(3, 200, 100));
    fireEvent.pointerUp(link, at(2, 100, 100));
    fireEvent.click(link);
    expect(onLink).not.toHaveBeenCalled();

    fireEvent.pointerDown(link, at(4, 100, 100));
    fireEvent.pointerUp(link, at(4, 101, 101));
    fireEvent.click(link);
    expect(onLink).toHaveBeenCalledWith(links[0], 1);
  });
});
