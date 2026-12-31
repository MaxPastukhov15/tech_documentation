export type AppUpdateResult = 'available' | 'none' | 'offline';

export interface AppUpdate {
  /** A new version is fully installed and waits for `apply()`. */
  available(): boolean;
  subscribe(fn: () => void): () => void;
  check(): Promise<AppUpdateResult>;
  apply(): Promise<void>;
  /** True once after `apply()` and the reload that followed. */
  consumeUpdatedFlag(): Promise<boolean>;
}

const UPDATED_FLAG = 'appUpdated';

/** Resolves when the worker leaves 'installing': installed, or redundant if the install failed. */
function installEnd(worker: ServiceWorker): Promise<void> {
  return new Promise(resolve => {
    const done = () => {
      if (worker.state === 'installing') return;
      worker.removeEventListener('statechange', done);
      resolve();
    };
    worker.addEventListener('statechange', done);
    done();
  });
}

export function createAppUpdate({ register, flags }: {
  register: typeof import('virtual:pwa-register').registerSW;
  flags: { get(k: string): Promise<boolean>; set(k: string): Promise<void>; clear(k: string): Promise<void> };
}): AppUpdate {
  let registration: ServiceWorkerRegistration | undefined;
  let waiting = false;
  const listeners = new Set<() => void>();

  const found = () => {
    if (waiting) return;
    waiting = true;
    listeners.forEach(fn => fn());
  };

  const updateSW = register({
    onNeedRefresh: found,
    onRegisteredSW: (_url, r) => { registration = r; },
  });

  return {
    available: () => waiting,
    subscribe(fn) {
      listeners.add(fn);
      return () => { listeners.delete(fn); };
    },
    async check() {
      if (!registration) return 'none';
      try {
        await registration.update();
      } catch {
        return 'offline';
      }
      // update() resolves while the new worker is still downloading its files.
      // Without an active worker this is the first install, not an update.
      const worker = registration.installing;
      if (worker && registration.active) {
        await installEnd(worker);
        if (worker.state === 'redundant' && !registration.waiting) return 'offline';
      }
      if (registration.waiting) found();
      return waiting ? 'available' : 'none';
    },
    async apply() {
      // the notice after reload is optional; the update must not depend on it
      try { await flags.set(UPDATED_FLAG); } catch { /* ignore */ }
      await updateSW(true);
    },
    async consumeUpdatedFlag() {
      if (!(await flags.get(UPDATED_FLAG))) return false;
      await flags.clear(UPDATED_FLAG);
      return true;
    },
  };
}
