import { describe, it, expect, vi, beforeEach, afterEach } from 'vite-plus/test';
import { createThumbQueue, RetryLater } from '../../src/app/thumbs/thumbQueue';
import type { ThumbStore } from '../../src/app/thumbs/thumbStore';

function memStore(keys: string[] = []): ThumbStore {
  const map = new Map(keys.map(k => [k, new Blob(['old'])]));
  return {
    get: async k => map.get(k),
    put: async (k, b) => { map.set(k, b); },
    keepOnly: async () => {},
    count: async () => map.size,
  };
}
const idle = (cb: () => void) => { setTimeout(cb, 0); };
// fake timers: real short timeouts are too coarse on Windows to rely on
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });
const settle = () => vi.advanceTimersByTimeAsync(1000);

/** A render that finishes only when the test says so. */
function manualRender() {
  const started: string[] = [];
  const finish: (() => void)[] = [];
  const render = (key: string) => new Promise<Blob>(resolve => {
    started.push(key);
    finish.push(() => resolve(new Blob([key])));
  });
  return { started, finish, render };
}

function setup(stored: string[] = []) {
  const rendered: string[] = [];
  const ready: string[] = [];
  const queue = createThumbQueue({
    store: memStore(stored), idle, gapMs: 0,
    render: async key => { rendered.push(key); return new Blob([key]); },
  });
  queue.onReady(k => ready.push(k));
  return { queue, rendered, ready };
}

describe('thumbQueue', () => {
  it('keeps a page that asked to be drawn later at the head of the queue', async () => {
    const rendered: string[] = [];
    let fail = true;
    const queue = createThumbQueue({
      store: memStore(), idle, gapMs: 0,
      render: async key => {
        rendered.push(key);
        if (fail) { fail = false; throw new RetryLater(); }
        return new Blob([key]);
      },
    });
    queue.want('a', false);
    queue.want('b', false);
    await settle();
    expect(rendered).toEqual(['a', 'a', 'b']);
  });

  it('renders each page once', async () => {
    const { queue, rendered } = setup();
    for (const k of ['a', 'b', 'a', 'b']) queue.want(k, false);
    await settle();
    queue.want('a', true);
    await settle();
    expect(rendered).toEqual(['a', 'b']);
  });

  it('visible requests jump the queue', async () => {
    const { queue, rendered } = setup();
    for (const k of ['a', 'b', 'c']) queue.want(k, false);
    queue.want('c', true);
    queue.want('d', true);
    await settle();
    expect(rendered).toEqual(['d', 'c', 'a', 'b']);
  });

  it('runs one job at a time and pause stops after current job', async () => {
    const m = manualRender();
    const store = memStore();
    const queue = createThumbQueue({ store, idle, gapMs: 0, render: m.render });
    queue.want('a', false);
    queue.want('b', false);
    await settle();
    expect(m.started).toEqual(['a']);
    queue.pause();
    m.finish[0]();
    await settle();
    expect(await store.get('a')).toBeDefined();
    expect(m.started).toEqual(['a']);
    queue.resume();
    await settle();
    expect(m.started).toEqual(['a', 'b']);
  });

  it('skips already stored', async () => {
    const { queue, rendered, ready } = setup(['a']);
    queue.want('a', false);
    queue.want('b', false);
    await settle();
    expect(rendered).toEqual(['b']);
    expect(ready).toEqual(['a', 'b']);
  });

  it('keeps going after a failed render', async () => {
    const ready: string[] = [];
    const queue = createThumbQueue({
      store: memStore(), idle, gapMs: 0,
      render: async key => { if (key === 'a') throw new Error('broken page'); return new Blob([key]); },
    });
    queue.onReady(k => ready.push(k));
    queue.want('a', false);
    queue.want('b', false);
    await settle();
    expect(ready).toEqual(['b']);
  });
});
