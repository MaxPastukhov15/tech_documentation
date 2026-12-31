// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vite-plus/test';
import { render, cleanup, waitFor } from '@testing-library/preact';

vi.mock('../../src/app/pdf', () => ({
  pdfjs: {
    TextLayer: class {
      constructor(private o: { container: HTMLElement }) {}
      async render() {
        const span = document.createElement('span');
        span.textContent = 'арт. 3486';
        this.o.container.appendChild(span);
      }
      cancel() {}
    },
  },
}));
const counted = vi.hoisted(() => vi.fn());
vi.mock('../../src/app/pdfCache', () => ({ countRender: counted }));

import { PdfPage } from '../../src/app/viewer/PdfPage';
import { renderThumb } from '../../src/app/thumbs/renderThumb';
import type { PDFDocumentProxy } from '../../src/app/pdf';

const fakeDoc = () => ({
  getPage: async () => ({
    getViewport: () => ({ width: 100, height: 140 }),
    render: () => ({ promise: Promise.resolve(), cancel() {} }),
    streamTextContent: () => null,
    cleanup() {},
  }),
}) as unknown as PDFDocumentProxy;

const scroll = vi.fn();
const replaceChildren = Element.prototype.replaceChildren;

beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = (() => ({})) as never;
  HTMLCanvasElement.prototype.toBlob = cb => cb(new Blob(['jpg']));
  Element.prototype.scrollIntoView = scroll;
});
beforeEach(() => {
  counted.mockClear();
  scroll.mockClear();
  delete (Element.prototype as Partial<Element>).replaceChildren; // Chrome 80 has none
});
afterEach(() => { cleanup(); Element.prototype.replaceChildren = replaceChildren; });

const marked = () => waitFor(() => expect(document.querySelector('.textLayer span.hl')).not.toBeNull());

describe('PdfPage', () => {
  it('counts its render and highlights without Element.replaceChildren', async () => {
    const doc = fakeDoc();
    render(<PdfPage doc={doc} pdfPage={1} scale={1} highlight={['3486']} />);
    await marked();
    expect(counted).toHaveBeenCalledWith(doc);
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  it('scrolls to the highlight once, not again for a re-opened document', async () => {
    const view = render(<PdfPage doc={fakeDoc()} pdfPage={1} scale={1} highlight={['3486']} />);
    await marked();
    const span = document.querySelector('.textLayer span');
    view.rerender(<PdfPage doc={fakeDoc()} pdfPage={1} scale={1} highlight={['3486']} />);
    await waitFor(() => expect(document.querySelector('.textLayer span.hl')).not.toBe(span));
    await marked();
    expect(scroll).toHaveBeenCalledTimes(1);
  });

  it('thumbnail renders are not counted', async () => {
    await renderThumb(fakeDoc(), 1);
    expect(counted).not.toHaveBeenCalled();
  });
});
