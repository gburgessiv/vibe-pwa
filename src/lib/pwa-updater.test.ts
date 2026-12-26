import { describe, expect, it, vi } from 'vitest';
import {
  createPwaUpdater,
  DEFAULT_APPLY_TIMEOUT_MS,
  DEFAULT_MIN_UPDATE_CHECK_MS,
  type PwaUpdater,
  type PwaUpdateSnapshot,
} from './pwa-updater';

interface FakeTimer {
  fn: () => void;
  ms: number;
  canceled: boolean;
}

interface TestHarness {
  updater: PwaUpdater;
  events: PwaUpdateSnapshot[];
  timers: FakeTimer[];
  triggerSkipWaiting: ReturnType<typeof vi.fn<() => Promise<void>>>;
  reload: ReturnType<typeof vi.fn<() => void>>;
  setTime: (ms: number) => void;
  setOnline: (online: boolean) => void;
  runLatestTimer: () => void;
}

interface Deferred<T = void> {
  promise: Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (reason?: unknown) => void;
}

function createDeferred<T = void>(): Deferred<T> {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createHarness(options?: {
  triggerSkipWaiting?: () => Promise<void>;
  scheduleTimeout?: (fn: () => void, ms: number) => () => void;
  onChange?: (snapshot: PwaUpdateSnapshot) => void;
}): TestHarness {
  let currentTime = 1_000_000;
  let online = true;
  const events: PwaUpdateSnapshot[] = [];
  const timers: FakeTimer[] = [];

  const triggerSkipWaiting = vi.fn<() => Promise<void>>(
    options?.triggerSkipWaiting ?? (() => Promise.resolve()),
  );
  const reload = vi.fn<() => void>();

  const updater = createPwaUpdater(
    {
      triggerSkipWaiting,
      reload,
      isOnline: () => online,
      now: () => currentTime,
      scheduleTimeout:
        options?.scheduleTimeout ??
        ((fn, ms) => {
          const timer: FakeTimer = { fn, ms, canceled: false };
          timers.push(timer);
          return () => {
            timer.canceled = true;
          };
        }),
    },
    (snapshot) => {
      events.push(snapshot);
      options?.onChange?.(snapshot);
    },
  );

  return {
    updater,
    events,
    timers,
    triggerSkipWaiting,
    reload,
    setTime: (ms) => {
      currentTime = ms;
    },
    setOnline: (value) => {
      online = value;
    },
    runLatestTimer: () => {
      const latest = timers.at(-1);
      if (latest && !latest.canceled) {
        latest.fn();
      }
    },
  };
}

function createFakeRegistration(overrides?: {
  installing?: unknown;
  waiting?: unknown;
  update?: () => Promise<unknown>;
}): {
  installing: unknown;
  waiting: unknown;
  update: ReturnType<typeof vi.fn<() => Promise<unknown>>>;
} {
  return {
    installing: overrides?.installing ?? null,
    waiting: overrides && 'waiting' in overrides ? overrides.waiting : {},
    update: vi.fn<() => Promise<unknown>>(
      overrides?.update ?? (() => Promise.resolve()),
    ),
  };
}

describe('createPwaUpdater', () => {
  it('starts idle and hidden, then surfaces available on update notice', () => {
    const h = createHarness();
    expect(h.updater.getSnapshot()).toEqual({ phase: 'idle', visible: false });

    h.updater.notifyUpdateAvailable();
    expect(h.updater.getSnapshot()).toEqual({
      phase: 'available',
      visible: true,
    });
    expect(h.events).toEqual([{ phase: 'available', visible: true }]);

    // Duplicate notifications do not re-emit identical state.
    h.updater.notifyUpdateAvailable();
    expect(h.events).toHaveLength(1);
  });

  it('ignores applyUpdate while idle', async () => {
    const h = createHarness();
    await h.updater.applyUpdate();
    expect(h.triggerSkipWaiting).not.toHaveBeenCalled();
    expect(h.reload).not.toHaveBeenCalled();
    expect(h.timers).toHaveLength(0);
    expect(h.events).toEqual([]);
  });

  it('applies update, ignores re-entry, clears timer, and reloads once on controllerchange', async () => {
    const h = createHarness();
    h.updater.setRegistration(
      createFakeRegistration({ waiting: { state: 'installed' } }),
    );
    h.updater.notifyUpdateAvailable();

    const first = h.updater.applyUpdate();
    const second = h.updater.applyUpdate();
    await Promise.all([first, second]);

    expect(h.updater.getSnapshot()).toEqual({
      phase: 'updating',
      visible: true,
    });
    expect(h.triggerSkipWaiting).toHaveBeenCalledTimes(1);
    expect(h.timers).toHaveLength(1);
    expect(h.timers[0]?.ms).toBe(DEFAULT_APPLY_TIMEOUT_MS);

    h.updater.notifyUpdateAvailable();
    expect(h.updater.getSnapshot()).toEqual({
      phase: 'updating',
      visible: true,
    });

    h.updater.notifyControllerChanged();
    h.updater.notifyControllerChanged();

    expect(h.timers[0]?.canceled).toBe(true);
    expect(h.reload).toHaveBeenCalledTimes(1);
    expect(h.events).toEqual([
      { phase: 'available', visible: true },
      { phase: 'updating', visible: true },
    ]);
  });

  it('handles synchronous controllerchange inside triggerSkipWaiting without double-reload', async () => {
    const h = createHarness({
      triggerSkipWaiting: () => {
        h.updater.notifyControllerChanged();
        return Promise.resolve();
      },
    });
    h.updater.setRegistration(createFakeRegistration({ waiting: {} }));
    h.updater.notifyUpdateAvailable();

    await h.updater.applyUpdate();

    expect(h.reload).toHaveBeenCalledTimes(1);
    expect(h.timers[0]?.canceled).toBe(true);
    h.runLatestTimer();
    expect(h.reload).toHaveBeenCalledTimes(1);
  });

  it('does not leak timers or invoke triggerSkipWaiting on re-entrant dispose or sync timer fire', async () => {
    const cancelSpy = vi.fn();
    const hDispose = createHarness({
      onChange: (snapshot) => {
        if (snapshot.phase === 'updating') {
          hDispose.updater.dispose();
        }
      },
      scheduleTimeout: () => cancelSpy,
    });
    hDispose.updater.setRegistration(createFakeRegistration({ waiting: {} }));
    hDispose.updater.notifyUpdateAvailable();
    await hDispose.updater.applyUpdate();
    expect(cancelSpy).not.toHaveBeenCalled();
    expect(hDispose.triggerSkipWaiting).not.toHaveBeenCalled();

    const syncCancelSpy = vi.fn();
    const hSync = createHarness({
      scheduleTimeout: (fn) => {
        fn();
        return syncCancelSpy;
      },
    });
    hSync.updater.setRegistration(createFakeRegistration({ waiting: {} }));
    hSync.updater.notifyUpdateAvailable();
    await hSync.updater.applyUpdate();
    expect(hSync.updater.getSnapshot()).toEqual({
      phase: 'error',
      visible: true,
    });
    expect(syncCancelSpy).not.toHaveBeenCalled();
    expect(hSync.triggerSkipWaiting).not.toHaveBeenCalled();
  });

  it('handles multi-tab controllerchange across idle, available, error, and subsequent waiting update', async () => {
    // Idle -> controllerchange surfaces available and reloads directly without skipWaiting.
    const hIdle = createHarness();
    hIdle.updater.setRegistration(createFakeRegistration({ waiting: {} }));
    hIdle.updater.notifyControllerChanged();
    expect(hIdle.reload).not.toHaveBeenCalled();
    expect(hIdle.updater.getSnapshot()).toEqual({
      phase: 'available',
      visible: true,
    });
    await hIdle.updater.applyUpdate();
    expect(hIdle.triggerSkipWaiting).not.toHaveBeenCalled();
    expect(hIdle.reload).toHaveBeenCalledTimes(1);
    expect(hIdle.events).toEqual([{ phase: 'available', visible: true }]);

    // Fresh v3 waiting update after v2 controllerchange resets controllerChanged so skipWaiting runs.
    const hFresh = createHarness();
    hFresh.updater.setRegistration(createFakeRegistration({ waiting: {} }));
    hFresh.updater.notifyControllerChanged();
    hFresh.updater.notifyUpdateAvailable();
    await hFresh.updater.applyUpdate();
    expect(hFresh.triggerSkipWaiting).toHaveBeenCalledTimes(1);
    expect(hFresh.reload).not.toHaveBeenCalled();

    // Available (dismissed) -> controllerchange stays hidden and reloads directly on apply.
    const hAvail = createHarness();
    hAvail.updater.setRegistration(createFakeRegistration({ waiting: {} }));
    hAvail.updater.notifyUpdateAvailable();
    hAvail.updater.dismiss('hub');
    hAvail.updater.notifyControllerChanged();
    expect(hAvail.reload).not.toHaveBeenCalled();
    expect(hAvail.updater.getSnapshot()).toEqual({
      phase: 'available',
      visible: false,
    });
    await hAvail.updater.applyUpdate();
    expect(hAvail.triggerSkipWaiting).not.toHaveBeenCalled();
    expect(hAvail.reload).toHaveBeenCalledTimes(1);

    // Error -> controllerchange clears error to available without forcing reload, preserving visibility.
    const hErr = createHarness();
    hErr.updater.setRegistration(createFakeRegistration({ waiting: {} }));
    hErr.updater.notifyUpdateAvailable();
    await hErr.updater.applyUpdate();
    hErr.runLatestTimer();
    expect(hErr.updater.getSnapshot()).toEqual({
      phase: 'error',
      visible: true,
    });
    hErr.updater.notifyControllerChanged();
    expect(hErr.reload).not.toHaveBeenCalled();
    expect(hErr.updater.getSnapshot()).toEqual({
      phase: 'available',
      visible: true,
    });
    await hErr.updater.applyUpdate();
    expect(hErr.triggerSkipWaiting).toHaveBeenCalledTimes(1);
    expect(hErr.reload).toHaveBeenCalledTimes(1);
  });

  it('reloads directly without calling triggerSkipWaiting or emitting updating if waiting SW is gone', async () => {
    const h = createHarness();
    h.updater.setRegistration(createFakeRegistration({ waiting: null }));
    h.updater.notifyUpdateAvailable();

    await h.updater.applyUpdate();
    expect(h.triggerSkipWaiting).not.toHaveBeenCalled();
    expect(h.reload).toHaveBeenCalledTimes(1);
    expect(h.updater.getSnapshot()).toEqual({
      phase: 'available',
      visible: true,
    });
    expect(h.events).toEqual([{ phase: 'available', visible: true }]);
  });

  it('transitions to error when triggerSkipWaiting rejects and cleans up timer on retry', async () => {
    let shouldFail = true;
    const h = createHarness({
      triggerSkipWaiting: () =>
        shouldFail
          ? Promise.reject(new Error('message failed'))
          : Promise.resolve(),
    });
    h.updater.setRegistration(createFakeRegistration({ waiting: {} }));
    h.updater.notifyUpdateAvailable();

    await h.updater.applyUpdate();
    expect(h.updater.getSnapshot()).toEqual({ phase: 'error', visible: true });
    expect(h.timers[0]?.canceled).toBe(true);
    expect(h.reload).not.toHaveBeenCalled();

    shouldFail = false;
    await h.updater.applyUpdate();
    expect(h.updater.getSnapshot()).toEqual({
      phase: 'updating',
      visible: true,
    });
    expect(h.triggerSkipWaiting).toHaveBeenCalledTimes(2);
    h.updater.notifyControllerChanged();
    expect(h.timers[1]?.canceled).toBe(true);
    expect(h.reload).toHaveBeenCalledTimes(1);
    expect(h.events).toEqual([
      { phase: 'available', visible: true },
      { phase: 'updating', visible: true },
      { phase: 'error', visible: true },
      { phase: 'updating', visible: true },
    ]);
  });

  it('ignores stale triggerSkipWaiting rejections after timeout, retry, or controllerchange', async () => {
    const first = createDeferred();
    const second = createDeferred();
    let calls = 0;
    const h = createHarness({
      triggerSkipWaiting: () => {
        calls += 1;
        return calls === 1 ? first.promise : second.promise;
      },
    });
    h.updater.setRegistration(createFakeRegistration({ waiting: {} }));
    h.updater.notifyUpdateAvailable();

    const attempt1 = h.updater.applyUpdate();
    h.runLatestTimer();
    expect(h.updater.getSnapshot()).toEqual({ phase: 'error', visible: true });

    // Start attempt 2 while attempt 1 is still pending, then reject attempt 1.
    const attempt2 = h.updater.applyUpdate();
    first.reject(new Error('stale failure'));
    await attempt1;

    expect(h.updater.getSnapshot()).toEqual({
      phase: 'updating',
      visible: true,
    });
    expect(h.timers[1]?.canceled).toBe(false);

    // Reload on controllerchange, then reject attempt 2 -> must not flip to error.
    h.updater.notifyControllerChanged();
    second.reject(new Error('post-reload failure'));
    await attempt2;

    expect(h.reload).toHaveBeenCalledTimes(1);
    expect(h.timers[1]?.canceled).toBe(true);
    expect(h.events).toEqual([
      { phase: 'available', visible: true },
      { phase: 'updating', visible: true },
      { phase: 'error', visible: true },
      { phase: 'updating', visible: true },
    ]);
  });

  it('handles apply timeout by reloading when waiting cleared or entering retryable error when still waiting', async () => {
    const hA = createHarness();
    const regA = createFakeRegistration({ waiting: {} });
    hA.updater.setRegistration(regA);
    hA.updater.notifyUpdateAvailable();
    await hA.updater.applyUpdate();
    regA.waiting = null;

    hA.runLatestTimer();
    expect(hA.reload).toHaveBeenCalledTimes(1);

    const hB = createHarness();
    hB.updater.setRegistration(createFakeRegistration({ waiting: {} }));
    hB.updater.notifyUpdateAvailable();
    await hB.updater.applyUpdate();

    hB.runLatestTimer();
    expect(hB.reload).not.toHaveBeenCalled();
    expect(hB.updater.getSnapshot()).toEqual({ phase: 'error', visible: true });

    await hB.updater.applyUpdate();
    expect(hB.updater.getSnapshot()).toEqual({
      phase: 'updating',
      visible: true,
    });
  });

  it('manages dismiss and hub re-show across available and error phases without duplicate emits', async () => {
    const h = createHarness();

    // Dismiss ignored while idle.
    h.updater.dismiss('game');
    expect(h.updater.getSnapshot()).toEqual({ phase: 'idle', visible: false });
    expect(h.events).toEqual([]);

    h.updater.notifyUpdateAvailable();
    h.updater.dismiss('game');
    h.updater.dismiss('game');
    expect(h.updater.getSnapshot()).toEqual({
      phase: 'available',
      visible: false,
    });

    h.updater.notifyHubVisited();
    expect(h.updater.getSnapshot()).toEqual({
      phase: 'available',
      visible: true,
    });

    h.updater.dismiss('hub');
    // Dismissing again while already hidden must not turn hub dismiss into game dismiss.
    h.updater.dismiss('game');
    h.updater.notifyHubVisited();
    expect(h.updater.getSnapshot()).toEqual({
      phase: 'available',
      visible: false,
    });

    // Fresh update notice re-shows after hub dismiss.
    h.updater.notifyUpdateAvailable();
    expect(h.updater.getSnapshot()).toEqual({
      phase: 'available',
      visible: true,
    });

    // Error phase also supports game dismiss -> hub re-show and hub dismiss staying hidden.
    h.updater.setRegistration(createFakeRegistration({ waiting: {} }));
    await h.updater.applyUpdate();
    h.runLatestTimer();
    h.updater.dismiss('game');
    expect(h.updater.getSnapshot()).toEqual({ phase: 'error', visible: false });
    h.updater.notifyHubVisited();
    expect(h.updater.getSnapshot()).toEqual({ phase: 'error', visible: true });
    h.updater.dismiss('hub');
    h.updater.notifyHubVisited();
    expect(h.updater.getSnapshot()).toEqual({ phase: 'error', visible: false });

    expect(h.events).toEqual([
      { phase: 'available', visible: true },
      { phase: 'available', visible: false },
      { phase: 'available', visible: true },
      { phase: 'available', visible: false },
      { phase: 'available', visible: true },
      { phase: 'updating', visible: true },
      { phase: 'error', visible: true },
      { phase: 'error', visible: false },
      { phase: 'error', visible: true },
      { phase: 'error', visible: false },
    ]);
  });

  it('ignores dismiss while updating', async () => {
    const h = createHarness();
    h.updater.setRegistration(createFakeRegistration({ waiting: {} }));
    h.updater.notifyUpdateAvailable();
    await h.updater.applyUpdate();

    h.updater.dismiss('hub');
    h.updater.dismiss('game');
    expect(h.updater.getSnapshot()).toEqual({
      phase: 'updating',
      visible: true,
    });
    expect(h.events).toEqual([
      { phase: 'available', visible: true },
      { phase: 'updating', visible: true },
    ]);
  });

  it('throttles update checks, recovers from rejections, handles clock rollback, and blocks calls after dispose', async () => {
    const h = createHarness();

    // Unregistered -> skipped.
    await h.updater.checkForUpdate(true);

    let rejectNext = false;
    let pending: Deferred | undefined;
    const reg = createFakeRegistration({
      update: () => {
        if (rejectNext) {
          return Promise.reject(new Error('offline'));
        }
        pending = createDeferred();
        return pending.promise;
      },
    });
    h.updater.setRegistration(reg);

    // Immediately after registration -> throttled.
    await h.updater.checkForUpdate();
    expect(reg.update).toHaveBeenCalledTimes(0);

    // Before interval elapses -> still throttled.
    h.setTime(1_000_000 + DEFAULT_MIN_UPDATE_CHECK_MS - 1);
    await h.updater.checkForUpdate();
    expect(reg.update).toHaveBeenCalledTimes(0);

    // Offline -> skipped even when forced.
    h.setOnline(false);
    await h.updater.checkForUpdate(true);
    expect(reg.update).toHaveBeenCalledTimes(0);
    h.setOnline(true);

    // Installing -> skipped even when forced.
    reg.installing = {};
    await h.updater.checkForUpdate(true);
    expect(reg.update).toHaveBeenCalledTimes(0);
    reg.installing = null;

    // At interval boundary -> runs, and overlapping check is ignored.
    h.setTime(1_000_000 + DEFAULT_MIN_UPDATE_CHECK_MS);
    const pendingCheck = h.updater.checkForUpdate();
    await h.updater.checkForUpdate(true);
    expect(reg.update).toHaveBeenCalledTimes(1);
    pending?.resolve();
    await pendingCheck;

    // Force bypasses throttle, swallows rejection, and resets checkInFlight for later checks.
    rejectNext = true;
    await expect(h.updater.checkForUpdate(true)).resolves.toBeUndefined();
    expect(reg.update).toHaveBeenCalledTimes(2);

    // Still throttled immediately after the failed check.
    rejectNext = false;
    await h.updater.checkForUpdate();
    expect(reg.update).toHaveBeenCalledTimes(2);

    // Backward wall-clock jump allows a non-forced check instead of stalling indefinitely.
    h.setTime(900_000);
    const rollbackCheck = h.updater.checkForUpdate();
    expect(reg.update).toHaveBeenCalledTimes(3);
    pending?.resolve();
    await rollbackCheck;

    // Clearing registration disables further checks.
    h.updater.setRegistration(undefined);
    await h.updater.checkForUpdate(true);
    expect(reg.update).toHaveBeenCalledTimes(3);

    // Dispose cancels pending apply timers and blocks all subsequent actions/checks.
    h.updater.setRegistration(reg);
    h.updater.notifyUpdateAvailable();
    await h.updater.applyUpdate();
    const eventsBeforeDispose = h.events.length;
    const timersBeforeDispose = h.timers.length;
    h.updater.dispose();
    expect(h.timers[0]?.canceled).toBe(true);
    h.updater.notifyControllerChanged();
    h.updater.notifyUpdateAvailable();
    h.updater.dismiss('game');
    h.updater.notifyHubVisited();
    await h.updater.applyUpdate();
    await h.updater.checkForUpdate(true);
    expect(h.reload).not.toHaveBeenCalled();
    expect(h.events).toHaveLength(eventsBeforeDispose);
    expect(h.timers).toHaveLength(timersBeforeDispose);
    expect(reg.update).toHaveBeenCalledTimes(3);
  });
});
