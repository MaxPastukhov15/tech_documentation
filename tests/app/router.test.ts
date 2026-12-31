import { describe, it, expect } from 'vite-plus/test';
import { parseHash, viewHref } from '../../src/app/router';

describe('router', () => {
  it('parses legacy catalog view hash', () => {
    expect(parseHash('#/view/catalog/25?hl=3486')).toEqual({ name: 'view', doc: '2027', pdfPage: 25, hl: '3486' });
  });
  it('parses a document view hash', () => {
    expect(parseHash('#/view/2021/9')).toEqual({ name: 'view', doc: '2021', pdfPage: 9 });
  });
  it('parses via', () => {
    expect(parseHash('#/view/2021/9?via=link')).toMatchObject({ via: 'link' });
    expect(parseHash('#/view/2021/9?hl=1041&via=back')).toMatchObject({ hl: '1041', via: 'back' });
    expect(parseHash('#/view/2021/9?via=other')).toEqual({ name: 'view', doc: '2021', pdfPage: 9 });
  });
  it('viewHref round-trips', () => {
    expect(viewHref('2021', 9)).toBe('#/view/2021/9');
    const href = viewHref('2027', 3, { hl: '3005 EURO', via: 'link' });
    expect(parseHash(href)).toEqual({ name: 'view', doc: '2027', pdfPage: 3, hl: '3005 EURO', via: 'link' });
  });
  it('own files and bad pages', () => {
    expect(parseHash('#/view/own/abc/2')).toEqual({ name: 'viewOwn', fileId: 'abc', pdfPage: 2 });
    expect(parseHash('#/view/2021/0')).toEqual({ name: 'home' });
    expect(parseHash('#/view/own/abc')).toEqual({ name: 'home' });
  });
});
