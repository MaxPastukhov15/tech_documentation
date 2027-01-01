import { describe, it, expect, vi } from 'vite-plus/test';
import { goHome, parseHash, stepOf, viewHref, withStep } from '../../src/app/router';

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

describe('history steps', () => {
  const run = (state: unknown, known?: number) => {
    const h = { state, go: vi.fn() };
    const loc = { replace: vi.fn() };
    goHome(h, loc, known);
    return { go: h.go, replace: loc.replace };
  };
  it('goHome goes back to the home entry', () => {
    const { go, replace } = run({ step: 3 });
    expect(go.mock.calls).toEqual([[-3]]);
    expect(replace).not.toHaveBeenCalled();
  });
  it('goHome does nothing on the home entry', () => {
    const { go, replace } = run({ step: 0 });
    expect(go).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();
  });
  it('goHome replaces when the app was not opened at home', () => {
    const { go, replace } = run(null);
    expect(replace.mock.calls).toEqual([['#/']]);
    expect(go).not.toHaveBeenCalled();
  });
  it('goHome takes the known number of an entry that has lost its own', () => {
    const { go, replace } = run(null, 2);
    expect(go.mock.calls).toEqual([[-2]]);
    expect(replace).not.toHaveBeenCalled();
  });
  it('goHome prefers the number of the entry itself', () => {
    expect(run({ step: 3 }, 1).go.mock.calls).toEqual([[-3]]);
  });
  it('withStep keeps other state fields', () => {
    expect(withStep({ fromLink: true }, 2)).toEqual({ fromLink: true, step: 2 });
    expect(withStep(null, 0)).toEqual({ step: 0 });
    expect(stepOf({ step: 2 })).toBe(2);
    expect(stepOf({ preview: true })).toBeUndefined();
    expect(stepOf(null)).toBeUndefined();
  });
});
