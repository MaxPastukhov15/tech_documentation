import { describe, it, expect } from 'vite-plus/test';
import { pageLabel } from '../../src/app/labels';
import type { DocInfo } from '../../src/parser/types';

const doc = (layout: DocInfo['layout'], pdfPage: number, printed: string | null): DocInfo => ({
  id: 'd', title: 'd', layout, pdfFile: '', pdfBytes: 0, pdfHash: '', links: {},
  pages: [{ pdfPage, printed, system: null, section: null, tiles: [] }],
});

describe('pageLabel', () => {
  it('2027: printed page number', () => {
    expect(pageLabel(doc('ivaper', 36, '34'), 36)).toBe('стр. 34');
  });
  it('2021: page code', () => {
    expect(pageLabel(doc('obzor', 20, '2.09'), 20)).toBe('2.09');
  });
  it('2021 without a code: pdf page', () => {
    expect(pageLabel(doc('obzor', 14, null), 14)).toBe('с. 14');
  });
  it('2027 without a printed number falls back to the pdf page', () => {
    expect(pageLabel(doc('ivaper', 3, null), 3)).toBe('стр. 3');
  });
});
