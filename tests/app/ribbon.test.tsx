// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vite-plus/test';
import { render, screen, cleanup, fireEvent, waitFor, act } from '@testing-library/preact';
import type { PDFDocumentProxy } from '../../src/app/pdf';
import { visiblePages, currentPage, offsets } from '../../src/app/viewer/ribbon';

const highlighted = vi.hoisted(() => ({ el: null as unknown as HTMLElement }));
const drawing = vi.hoisted(() => ({ held: false }));
vi.mock('../../src/app/viewer/PdfPage', async () => {
  const { useEffect } = await import('preact/hooks');
  return {
    PdfPage: (p: import('../../src/app/viewer/PdfPage').PdfPageProps) => {
      // what the real one does once its text layer is there
      useEffect(() => { if (p.highlight) p.onFound?.(highlighted.el); }, [p.doc]);
      useEffect(() => { if (!drawing.held) p.onDrawn?.(); }, [p.doc]);
      return (
        <div data-testid="pdf-page" data-page={p.pdfPage}>
          {p.links?.map(l => <button onClick={() => p.onLink!(l)}>link of {p.pdfPage}</button>)}
        </div>
      );
    },
  };
});
import { Viewer, type ViewerProps } from '../../src/app/viewer/Viewer';

// jsdom lays nothing out: a 360×500 viewport and a scroll position that keeps what it is given
const scrolls = new WeakMap<Element, { top: number; left: number }>();
const at = (e: Element) => scrolls.get(e) ?? scrolls.set(e, { top: 0, left: 0 }).get(e)!;
beforeAll(() => {
  Object.defineProperties(HTMLElement.prototype, {
    clientWidth: { configurable: true, get: () => 360 },
    clientHeight: { configurable: true, get: () => 500 },
    scrollTop: { configurable: true, get() { return at(this).top; }, set(v: number) { at(this).top = v; } },
    scrollLeft: { configurable: true, get() { return at(this).left; }, set(v: number) { at(this).left = v; } },
  });
});
afterAll(() => {
  for (const k of ['clientWidth', 'clientHeight', 'scrollTop', 'scrollLeft']) delete (HTMLElement.prototype as never)[k];
});
beforeEach(() => { drawing.held = false; highlighted.el = document.createElement('span'); highlighted.el.scrollIntoView = vi.fn(); });
afterEach(cleanup);

const GAP = 8;
const STEP = 500 + GAP; // a 360×500 page at a 360 wide viewport
const fakeDoc = (heightOf: (p: number) => number = () => 500) => ({
  getPage: async (p: number) => ({ getViewport: () => ({ width: 360, height: heightOf(p) }) }),
}) as unknown as PDFDocumentProxy;

const body = () => document.querySelector<HTMLElement>('.viewer-body')!;
const slots = () => [...document.querySelectorAll<HTMLElement>('.viewer-slot')];
const mounted = () => [...document.querySelectorAll('[data-testid=pdf-page]')].map(e => Number(e.getAttribute('data-page')));
const cur = () => slots().findIndex(s => s.classList.contains('cur')) + 1;
const height = (p: number) => parseFloat(slots()[p - 1].style.height);

const pagesOf = (n: number, doc = 'a') => Array.from({ length: n }, (_, i) => ({ doc, pdfPage: i + 1 }));

async function open(over: Partial<ViewerProps> & { doc?: PDFDocumentProxy } = {}) {
  const { doc = fakeDoc(), ...rest } = over;
  const props: ViewerProps = {
    slots: pagesOf(60), docs: { a: doc }, initialPage: 1, labelOf: p => `p${p}`,
    onPageChange: vi.fn(), onBookmark: () => {}, ...rest,
  };
  const view = render(<Viewer {...props} />);
  await waitFor(() => expect(mounted()).toContain(props.initialPage));
  return { props, view };
}

async function scrollTo(top: number) {
  await act(async () => { body().scrollTop = top; fireEvent.scroll(body()); });
}

const pointer = (pointerId: number, x: number, y: number) => ({ pointerId, clientX: x, clientY: y });
async function pinch(from: number, to: number) {
  await act(async () => {
    fireEvent.pointerDown(body(), pointer(1, 100, 200));
    fireEvent.pointerDown(body(), pointer(2, 100 + from, 200));
    fireEvent.pointerMove(body(), pointer(2, 100 + to, 200));
    fireEvent.pointerUp(body(), pointer(2, 100 + to, 200));
    fireEvent.pointerUp(body(), pointer(1, 100, 200));
  });
}

describe('ribbon', () => {
  it('ribbon keeps at most four pages rendered while scrolling', async () => {
    await open();
    for (let y = 0; y <= 49 * STEP; y += STEP / 3) {
      await scrollTo(y);
      expect(mounted().length).toBeLessThanOrEqual(4);
    }
    await scrollTo(49 * STEP);
    await waitFor(() => expect(mounted()).toContain(50));
    expect(mounted()).toEqual([49, 50, 51]);
  });

  it('draws the neighbours only after the page being opened', async () => {
    drawing.held = true;
    await open({ initialPage: 30 });
    await act(() => new Promise<void>(r => setTimeout(r, 20)));
    expect(mounted()).toEqual([30]);
    await scrollTo(29 * STEP + 40); // the reader does not wait
    await waitFor(() => expect(mounted()).toEqual([29, 30, 31, 32]));
  });

  it('a fast fling draws only where it stops', async () => {
    let now = 1000;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
    await open();
    await scrollTo(300); // the first move has no speed yet
    const first = mounted();
    for (let i = 2; i <= 10; i++) { now += 16; await scrollTo(i * 300); } // about 19 000 px/s
    expect(mounted()).toEqual(first);
    // a busy page: the ribbon has moved on, but its scroll event is not here yet — that is no pause
    body().scrollTop = 3600;
    await act(() => new Promise<void>(r => setTimeout(r, 200)));
    expect(mounted()).toEqual(first);
    await scrollTo(3000);
    await waitFor(() => expect(mounted()).toContain(cur()));
    expect(cur()).toBe(7);
    now += 1000;
    await scrollTo(3000 + 300); // a calm move is drawn at once
    expect(mounted()).toContain(cur());
    clock.mockRestore();
  });

  it('ribbon scrolls to the initial page on open', async () => {
    const { props } = await open({ initialPage: 30 });
    expect(body().scrollTop).toBe(29 * STEP);
    expect(cur()).toBe(30);
    expect(props.onPageChange).toHaveBeenCalledTimes(1);
    expect(props.onPageChange).toHaveBeenCalledWith(30);
    expect(document.querySelector('.viewer-bar .path')!.textContent).toBe('p30');
  });

  it('current page follows the middle of the viewport', async () => {
    const { props } = await open();
    const node = body();
    await scrollTo(STEP - 200); // the middle (250 below the top) is on page 2
    expect(cur()).toBe(2);
    expect(props.onPageChange).toHaveBeenLastCalledWith(2);
    expect(document.querySelector('.viewer-bar .path')!.textContent).toBe('p2');
    expect(body()).toBe(node);
  });

  it('placeholders keep page height so scroll does not jump', async () => {
    await open({ initialPage: 30, doc: fakeDoc(p => (p < 30 ? 700 : 500)) });
    expect(slots()).toHaveLength(60);
    expect(mounted()).not.toContain(10);
    // page 29 turned out taller than guessed: page 30 must stay at the top of the screen
    await waitFor(() => expect(height(29)).toBe(700));
    const above = slots().slice(0, 29).reduce((s, e) => s + parseFloat(e.style.height) + GAP, 0);
    await waitFor(() => expect(body().scrollTop).toBe(above));
    expect(height(10)).toBe(height(30)); // not drawn, same height as a drawn one
  });

  it('ribbon keeps scroll position when the document is reopened', async () => {
    const { props, view } = await open({ initialPage: 10 });
    await pinch(100, 200);
    await scrollTo(body().scrollTop + 123);
    const before = [body().scrollTop, body().scrollLeft, height(10), cur()];
    expect(height(10)).toBe(1000); // zoomed twice
    await act(async () => { view.rerender(<Viewer {...props} docs={{ a: fakeDoc() }} />); });
    expect([body().scrollTop, body().scrollLeft, height(10), cur()]).toEqual(before);
  });

  it('a pinch keeps the point between the fingers', async () => {
    await open({ initialPage: 10 });
    await pinch(100, 200); // midpoint: 150 across, 200 down at the start of the gesture
    await waitFor(() => expect(height(10)).toBe(1000));
    // 200 px below the top of page 10 becomes 400 px below it
    const top10 = slots().slice(0, 9).reduce((s, e) => s + parseFloat(e.style.height) + GAP, 0);
    expect(body().scrollTop).toBeCloseTo(top10 + 400 - 200, 0);
    expect(body().scrollLeft).toBeCloseTo(150, 0);
    expect(body().classList.contains('zoomed')).toBe(true);
    expect(mounted().length).toBeLessThanOrEqual(3);
  });

  it('a tapped link reports the page it is on, not the one in the middle', async () => {
    const onLink = vi.fn();
    const link = { kind: 'goto' as const, pdfPage: 40, rect: [0, 0, 0.1, 0.1] as [number, number, number, number] };
    await open({ initialPage: 10, linksOf: () => [link], onLink });
    await waitFor(() => expect(mounted()).toContain(11));
    expect(cur()).toBe(10);
    fireEvent.click(screen.getByText('link of 11'));
    expect(onLink).toHaveBeenCalledWith(link, 11);
  });

  it('a page measured mid-scroll does not pull the reader back', async () => {
    let measure = () => {};
    const late = new Promise<void>(r => { measure = r; });
    const doc = { getPage: async (p: number) => {
      if (p === 9) await late;
      return { getViewport: () => ({ width: 360, height: p === 9 ? 700 : 500 }) };
    } } as unknown as PDFDocumentProxy;
    await open({ initialPage: 10, doc });
    await waitFor(() => expect(mounted()).toContain(11));
    body().scrollTop += 300; // the ribbon has moved, its scroll event is still on the way
    const moved = body().scrollTop;
    await act(async () => { measure(); await late; });
    await waitFor(() => expect(height(9)).toBe(700));
    expect(body().scrollTop).toBe(moved + 200); // the same place, page 9 above it 200 px taller
    expect(cur()).toBe(11);
  });

  it('nothing is written to the scroll position when nothing has to be corrected', async () => {
    let measure = () => {};
    const late = new Promise<void>(r => { measure = r; });
    const doc = { getPage: async (p: number) => {
      if (p === 9) await late;
      return { getViewport: () => ({ width: 360, height: 500 }) };
    } } as unknown as PDFDocumentProxy;
    await open({ initialPage: 10, doc });
    await waitFor(() => expect(mounted()).toContain(11));
    const writes = vi.fn();
    const top = body().scrollTop;
    Object.defineProperty(body(), 'scrollTop', { configurable: true, get: () => top, set: writes });
    await act(async () => { measure(); await late; });
    await waitFor(() => expect(mounted()).toContain(9));
    expect(writes).not.toHaveBeenCalled();
  });

  it('no page buttons and horizontal swipe does not change page', async () => {
    const { props } = await open({ initialPage: 5 });
    expect(document.querySelectorAll('.viewer button:not([aria-label])')).toHaveLength(0);
    await act(async () => {
      fireEvent.pointerDown(body(), pointer(1, 300, 200));
      fireEvent.pointerMove(body(), pointer(1, 50, 200));
      fireEvent.pointerUp(body(), pointer(1, 50, 200));
    });
    expect(cur()).toBe(5);
    expect(props.onPageChange).toHaveBeenCalledTimes(1);
  });

  it('scrolls to the highlight once, not again when the page comes back', async () => {
    await open({ initialPage: 3, highlight: ['1702'] });
    expect(highlighted.el.scrollIntoView).toHaveBeenCalledTimes(1);
    await scrollTo(20 * STEP);
    await scrollTo(2 * STEP);
    await waitFor(() => expect(mounted()).toContain(3));
    expect(highlighted.el.scrollIntoView).toHaveBeenCalledTimes(1);
  });
});

describe('ribbon of several documents', () => {
  it('draws each page from its own document', async () => {
    const a = fakeDoc();
    const b = fakeDoc();
    const fromA = vi.spyOn(a, 'getPage');
    const fromB = vi.spyOn(b, 'getPage');
    await open({ slots: [{ doc: 'a', pdfPage: 1 }, { doc: 'b', pdfPage: 7 }, { doc: 'a', pdfPage: 2 }], docs: { a, b } });
    await waitFor(() => expect(mounted()).toEqual([1, 7])); // the page on screen and its neighbour
    expect(fromB).toHaveBeenCalledWith(7);
    expect(fromA).not.toHaveBeenCalledWith(7);
  });

  it('a page whose document is not open yet keeps its place empty', async () => {
    await open({ slots: [{ doc: 'a', pdfPage: 1 }, { doc: 'b', pdfPage: 7 }], docs: { a: fakeDoc() } });
    await act(() => new Promise<void>(r => setTimeout(r, 20)));
    expect(mounted()).toEqual([1]);
    expect(slots()).toHaveLength(2);
  });

  it('no page label row under the ribbon and no document tag', async () => {
    await open({ labelOf: undefined, header: 'IVAPER 70 › Рамы' });
    expect(document.querySelector('.viewer-nav')).toBeNull();
    expect(document.querySelector('.viewer-bar .badge')).toBeNull();
    expect(document.querySelector('.viewer-bar .path')!.textContent).toBe('IVAPER 70 › Рамы');
  });
});

describe('ribbon geometry', () => {
  const heights = [100, 100, 100, 100, 100, 100, 100, 100];
  const tops = offsets(heights, 10);

  it('takes the visible pages and one neighbour on each side, the nearest ones when over the limit', () => {
    expect(visiblePages(tops, heights, 220, 100, 4)).toEqual([2, 3, 4]);
    expect(visiblePages(tops, heights, 220, 400, 4)).toEqual([3, 4, 5, 6]);
  });

  it('names the first and the last page at the ends of the ribbon', () => {
    expect(currentPage(tops, heights, 0, 400)).toBe(1);
    expect(currentPage(tops, heights, tops[7] + 100 - 400, 400)).toBe(8);
    expect(currentPage(tops, heights, 220, 100)).toBe(3);
  });
});
