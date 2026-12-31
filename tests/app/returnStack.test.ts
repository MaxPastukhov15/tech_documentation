import { describe, it, expect } from 'vite-plus/test';
import { createReturnStack } from '../../src/app/viewer/returnStack';

function memory() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
  };
}
const a = { doc: '2021', pdfPage: 11 };
const b = { doc: '2027', pdfPage: 25 };

describe('returnStack', () => {
  it('push/pop order', () => {
    const s = createReturnStack(memory());
    expect([s.peek(), s.pop()]).toEqual([null, null]);
    s.push(a); s.push(b);
    expect(s.peek()).toEqual(b);
    expect([s.pop(), s.pop(), s.pop()]).toEqual([b, a, null]);
  });

  it('onEnter without via clears unless returning to top', () => {
    const s = createReturnStack(memory());
    s.push(a); s.push(b);
    s.onEnter(a, 'link');
    s.onEnter(a, 'back');
    expect(s.peek()).toEqual(b);
    s.onEnter({ ...b }); // system "Back"
    expect(s.peek()).toEqual(a);
    s.onEnter({ doc: '2027', pdfPage: 11 });
    expect(s.peek()).toBeNull();
  });

  it('onEnter pops when entering the top place via link', () => {
    const s = createReturnStack(memory());
    s.push(a); s.push(b);
    s.onEnter({ ...b }, 'link');
    expect(s.peek()).toEqual(a);
  });

  it('return button and system back walk a 3-step chain', () => {
    const s = createReturnStack(memory());
    const c = { doc: '2027', pdfPage: 26 };
    s.onEnter(a);
    s.push(a); s.onEnter(b, 'link');
    s.push(b); s.onEnter(c, 'link');
    s.onEnter(b); // back: the entry that was left has no via
    expect(s.peek()).toEqual(a);
    s.onEnter(a);
    expect(s.peek()).toBeNull();
  });

  it('persists in storage', () => {
    const storage = memory();
    createReturnStack(storage).push(a);
    expect(JSON.parse(storage.getItem('returnStack')!)).toEqual([a]);
    expect(createReturnStack(storage).peek()).toEqual(a);
    createReturnStack(storage).clear();
    expect(createReturnStack(storage).peek()).toBeNull();
  });

  it('ignores broken stored data', () => {
    const storage = memory();
    storage.setItem('returnStack', '{oops');
    expect(createReturnStack(storage).peek()).toBeNull();
  });
});
