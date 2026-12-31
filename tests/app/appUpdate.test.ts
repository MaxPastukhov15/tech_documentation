import { describe, it, expect, vi } from 'vite-plus/test';
import { createAppUpdate } from '../../src/app/appUpdate';

type Options = NonNullable<Parameters<Parameters<typeof createAppUpdate>[0]['register']>[0]>;

function fakeWorker(state = 'installing') {
  const worker = new EventTarget() as EventTarget & { state: string };
  worker.state = state;
  return worker;
}

function setup({ registered = true } = {}) {
  let options: Options = {};
  const calls: string[] = [];
  const registration = {
    update: vi.fn(async () => {}),
    active: {} as unknown,
    installing: null as unknown,
    waiting: null as unknown,
  };
  const updateSW = vi.fn(async (_reload?: boolean) => { calls.push('updateSW'); });
  const register = vi.fn((o?: Options) => {
    options = o!;
    if (registered) options.onRegisteredSW?.('sw.js', registration as unknown as ServiceWorkerRegistration);
    return updateSW;
  });
  const store = new Set<string>();
  const flags = {
    get: async (k: string) => store.has(k),
    set: vi.fn(async (k: string) => { calls.push(`set ${k}`); store.add(k); }),
    clear: async (k: string) => { store.delete(k); },
  };
  const reload = vi.fn(() => { calls.push('reload'); });
  const app = createAppUpdate({ register, flags, reload });
  return { app, options: () => options, registration, register, updateSW, flags, calls, reload };
}

describe('appUpdate', () => {
  it('onNeedRefresh marks update available without reloading', () => {
    const { app, options, register, updateSW } = setup();
    const fn = vi.fn();
    app.subscribe(fn);
    expect(app.available()).toBe(false);
    options().onNeedRefresh!();
    expect(register).toHaveBeenCalledTimes(1);
    expect(app.available()).toBe(true);
    expect(fn).toHaveBeenCalled();
    expect(updateSW).not.toHaveBeenCalled();
  });

  it('unsubscribed listener is not called', () => {
    const { app, options } = setup();
    const fn = vi.fn();
    app.subscribe(fn)();
    options().onNeedRefresh!();
    expect(fn).not.toHaveBeenCalled();
  });

  it('check returns available when a worker is waiting', async () => {
    const { app, registration } = setup();
    registration.waiting = {};
    const fn = vi.fn();
    app.subscribe(fn);
    expect(await app.check()).toBe('available');
    expect(registration.update).toHaveBeenCalled();
    expect(app.available()).toBe(true);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('check returns none when nothing is waiting', async () => {
    const { app, registration } = setup();
    expect(await app.check()).toBe('none');
    expect(registration.update).toHaveBeenCalled();
  });

  it('check waits for a found worker to finish installing', async () => {
    const { app, registration } = setup();
    const worker = fakeWorker();
    registration.update.mockImplementation(async () => { registration.installing = worker; });
    let result: string | undefined;
    const done = app.check().then(r => { result = r; });
    await new Promise(r => setTimeout(r));
    expect(result).toBeUndefined();
    expect(app.available()).toBe(false);
    registration.installing = null;
    registration.waiting = worker;
    worker.state = 'installed';
    worker.dispatchEvent(new Event('statechange'));
    await done;
    expect(result).toBe('available');
  });

  it('check reports offline when the found worker fails to install', async () => {
    const { app, registration } = setup();
    const worker = fakeWorker();
    registration.update.mockImplementation(async () => { registration.installing = worker; });
    const done = app.check();
    await new Promise(r => setTimeout(r));
    registration.installing = null;
    worker.state = 'redundant';
    worker.dispatchEvent(new Event('statechange'));
    expect(await done).toBe('offline');
    expect(app.available()).toBe(false);
  });

  it('first install is not reported as an update', async () => {
    const { app, registration } = setup();
    registration.active = null;
    registration.installing = fakeWorker();
    expect(await app.check()).toBe('none');
  });

  it('check reports offline when update() rejects', async () => {
    const { app, registration } = setup();
    registration.update.mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await app.check()).toBe('offline');
    expect(app.available()).toBe(false);
  });

  it('without service worker check resolves none', async () => {
    const { app, registration } = setup({ registered: false });
    expect(await app.check()).toBe('none');
    expect(registration.update).not.toHaveBeenCalled();
  });

  function activate(worker: ReturnType<typeof fakeWorker>) {
    worker.state = 'activated';
    worker.dispatchEvent(new Event('statechange'));
  }

  it('apply sets flag then calls updateSW(true)', async () => {
    const { app, registration, calls, updateSW } = setup();
    registration.waiting = fakeWorker('installed');
    await app.apply();
    expect(calls).toEqual(['set appUpdated', 'updateSW']);
    expect(updateSW).toHaveBeenCalledWith(true);
  });

  it('apply updates even if the flag cannot be written', async () => {
    const { app, registration, flags, updateSW } = setup();
    registration.waiting = fakeWorker('installed');
    flags.set.mockRejectedValue(new Error('quota'));
    await app.apply();
    expect(updateSW).toHaveBeenCalledWith(true);
  });

  it('a failed update does not leave the flag behind', async () => {
    const { app, registration, updateSW } = setup();
    registration.waiting = fakeWorker('installed');
    updateSW.mockRejectedValue(new Error('boom'));
    await expect(app.apply()).rejects.toThrow('boom');
    expect(await app.consumeUpdatedFlag()).toBe(false);
  });

  it('found by check() only, then apply reloads once the worker is active', async () => {
    const { app, options, registration, reload } = setup();
    const worker = fakeWorker('installed');
    registration.waiting = worker;
    expect(await app.check()).toBe('available'); // the plugin never saw this worker
    await app.apply();
    expect(reload).not.toHaveBeenCalled();
    activate(worker);
    expect(reload).toHaveBeenCalledTimes(1);
    options().onNeedReload!(); // the plugin may ask too
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('onNeedReload after apply reloads', async () => {
    const { app, options, registration, reload } = setup();
    registration.waiting = fakeWorker('installed');
    await app.apply();
    options().onNeedReload!();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('another tab applied: no reload until apply() here, which reloads directly', async () => {
    const { app, options, registration, reload, updateSW } = setup();
    options().onNeedRefresh!();
    registration.waiting = null; // activated by the other tab
    options().onNeedReload!();
    expect(reload).not.toHaveBeenCalled();
    expect(app.available()).toBe(true);
    await app.apply();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(updateSW).not.toHaveBeenCalled();
  });

  it('consumeUpdatedFlag returns true once', async () => {
    const { app } = setup();
    expect(await app.consumeUpdatedFlag()).toBe(false);
    await app.apply();
    expect(await app.consumeUpdatedFlag()).toBe(true);
    expect(await app.consumeUpdatedFlag()).toBe(false);
  });
});
