import type { ThumbStore } from './thumbStore';

export interface ThumbQueue {
  want(key: string, visible: boolean): void;
  pause(): void;
  resume(): void;
  /** Called for every wanted key that is in the store, whether just rendered or saved earlier. */
  onReady(cb: (key: string) => void): () => void;
}

/** Thrown by `render`: the page is fine, draw it at the next chance. */
export class RetryLater extends Error {}

export function createThumbQueue({ store, render, idle, gapMs }: {
  store: ThumbStore;
  render: (key: string) => Promise<Blob>;
  idle: (cb: () => void) => void;
  gapMs: number;
}): ThumbQueue {
  const pending: string[] = [];
  const listeners = new Set<(key: string) => void>();
  let current: string | null = null;
  let busy = false; // from scheduling a job until the pause after it has passed
  let paused = false;

  function schedule() {
    if (busy || paused || pending.length === 0) return;
    busy = true;
    idle(() => { work().catch(() => {}); });
  }

  function release() {
    busy = false;
    schedule();
  }

  /** Passes over stored thumbs without waiting and renders at most one page. */
  async function work() {
    while (!paused && pending.length > 0) {
      const key = pending.shift()!;
      current = key;
      let rendering = false;
      try {
        if (!(await store.get(key))) {
          rendering = true;
          await store.put(key, await render(key));
        }
        listeners.forEach(cb => cb(key));
      } catch (e) {
        if (e instanceof RetryLater) pending.unshift(key);
        // a broken page (or a full storage) must not stop the others; a later want() retries
      } finally {
        current = null;
      }
      if (rendering) {
        setTimeout(release, gapMs);
        return;
      }
    }
    release();
  }

  return {
    want(key, visible) {
      if (key === current) return;
      const at = pending.indexOf(key);
      if (visible) {
        if (at >= 0) pending.splice(at, 1);
        pending.unshift(key);
      } else if (at < 0) {
        pending.push(key);
      }
      schedule();
    },
    pause() { paused = true; },
    resume() { paused = false; schedule(); },
    onReady(cb) {
      listeners.add(cb);
      return () => { listeners.delete(cb); };
    },
  };
}
