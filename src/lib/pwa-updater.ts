export const DEFAULT_MIN_UPDATE_CHECK_MS = 30_000;
export const DEFAULT_APPLY_TIMEOUT_MS = 4_000;

export type PwaUpdatePhase = 'idle' | 'available' | 'updating' | 'error';

export type PwaDismissContext = 'hub' | 'game';

export interface PwaUpdateSnapshot {
  readonly phase: PwaUpdatePhase;
  readonly visible: boolean;
}

export interface PwaRegistrationLike {
  readonly installing: unknown;
  readonly waiting: unknown;
  update(): Promise<unknown>;
}

export interface PwaUpdaterDeps {
  triggerSkipWaiting: () => Promise<void>;
  reload: () => void;
  isOnline?: () => boolean;
  now?: () => number;
  scheduleTimeout?: (fn: () => void, ms: number) => () => void;
  minCheckIntervalMs?: number;
  applyTimeoutMs?: number;
}

export interface PwaUpdater {
  getSnapshot(): PwaUpdateSnapshot;
  setRegistration(registration: PwaRegistrationLike | undefined): void;
  notifyUpdateAvailable(): void;
  notifyControllerChanged(): void;
  applyUpdate(): Promise<void>;
  dismiss(context: PwaDismissContext): void;
  notifyHubVisited(): void;
  checkForUpdate(force?: boolean): Promise<void>;
  dispose(): void;
}

function defaultScheduleTimeout(fn: () => void, ms: number): () => void {
  const id = globalThis.setTimeout(fn, ms);
  return () => {
    globalThis.clearTimeout(id);
  };
}

export function createPwaUpdater(
  deps: PwaUpdaterDeps,
  onChange: (snapshot: PwaUpdateSnapshot) => void,
): PwaUpdater {
  const isOnline = deps.isOnline ?? (() => true);
  const now = deps.now ?? Date.now;
  const scheduleTimeout = deps.scheduleTimeout ?? defaultScheduleTimeout;
  const minCheckIntervalMs =
    deps.minCheckIntervalMs ?? DEFAULT_MIN_UPDATE_CHECK_MS;
  const applyTimeoutMs = deps.applyTimeoutMs ?? DEFAULT_APPLY_TIMEOUT_MS;

  let phase: PwaUpdatePhase = 'idle';
  let visible = false;
  let emittedPhase: PwaUpdatePhase = 'idle';
  let emittedVisible = false;
  let dismissedInGame = false;
  let controllerChanged = false;
  let reloaded = false;
  let disposed = false;
  let checkInFlight = false;
  let activeAttempt = 0;
  let lastCheckAt = Number.NEGATIVE_INFINITY;
  let registration: PwaRegistrationLike | undefined;
  let cancelApplyTimer: (() => void) | undefined;

  const emit = (): void => {
    if (disposed || (phase === emittedPhase && visible === emittedVisible)) {
      return;
    }
    emittedPhase = phase;
    emittedVisible = visible;
    onChange({ phase, visible });
  };

  const clearApplyTimer = (): void => {
    const cancel = cancelApplyTimer;
    cancelApplyTimer = undefined;
    cancel?.();
  };

  const reloadOnce = (): void => {
    if (reloaded || disposed) {
      return;
    }
    reloaded = true;
    clearApplyTimer();
    deps.reload();
  };

  const showAvailable = (): void => {
    phase = 'available';
    visible = true;
    dismissedInGame = false;
    emit();
  };

  const transitionToError = (attempt: number): void => {
    if (
      disposed ||
      reloaded ||
      phase !== 'updating' ||
      attempt !== activeAttempt
    ) {
      return;
    }
    phase = 'error';
    visible = true;
    emit();
  };

  const isWaitingGone = (): boolean =>
    controllerChanged || (registration !== undefined && !registration.waiting);

  const isAttemptActive = (attempt: number): boolean =>
    !disposed && !reloaded && phase === 'updating' && attempt === activeAttempt;

  return {
    getSnapshot(): PwaUpdateSnapshot {
      return { phase, visible };
    },

    setRegistration(nextRegistration: PwaRegistrationLike | undefined): void {
      registration = nextRegistration;
      if (nextRegistration !== undefined) {
        lastCheckAt = now();
      }
    },

    notifyUpdateAvailable(): void {
      if (disposed || phase === 'updating') {
        return;
      }
      if (registration === undefined || registration.waiting) {
        controllerChanged = false;
      }
      showAvailable();
    },

    notifyControllerChanged(): void {
      if (disposed) {
        return;
      }
      controllerChanged = true;
      if (phase === 'updating') {
        reloadOnce();
      } else if (phase === 'idle') {
        showAvailable();
      } else if (phase === 'error') {
        phase = 'available';
        emit();
      }
    },

    async applyUpdate(): Promise<void> {
      if (disposed || (phase !== 'available' && phase !== 'error')) {
        return;
      }
      if (isWaitingGone()) {
        reloadOnce();
        return;
      }

      activeAttempt += 1;
      const attempt = activeAttempt;
      phase = 'updating';
      visible = true;
      dismissedInGame = false;
      emit();

      if (!isAttemptActive(attempt)) {
        return;
      }

      const timer = { fired: false };
      const cancel = scheduleTimeout(() => {
        timer.fired = true;
        cancelApplyTimer = undefined;
        if (!isAttemptActive(attempt)) {
          return;
        }
        if (isWaitingGone()) {
          reloadOnce();
        } else {
          transitionToError(attempt);
        }
      }, applyTimeoutMs);

      if (timer.fired || !isAttemptActive(attempt)) {
        if (!timer.fired) {
          cancel();
        }
        return;
      }
      cancelApplyTimer = cancel;

      try {
        await deps.triggerSkipWaiting();
      } catch {
        if (attempt === activeAttempt) {
          clearApplyTimer();
        }
        transitionToError(attempt);
      }
    },

    dismiss(context: PwaDismissContext): void {
      if (
        disposed ||
        !visible ||
        (phase !== 'available' && phase !== 'error')
      ) {
        return;
      }
      visible = false;
      dismissedInGame = context === 'game';
      emit();
    },

    notifyHubVisited(): void {
      if (
        disposed ||
        !dismissedInGame ||
        (phase !== 'available' && phase !== 'error')
      ) {
        return;
      }
      dismissedInGame = false;
      visible = true;
      emit();
    },

    async checkForUpdate(force = false): Promise<void> {
      if (
        disposed ||
        !registration ||
        registration.installing ||
        checkInFlight ||
        !isOnline()
      ) {
        return;
      }
      const currentTime = now();
      if (
        !force &&
        currentTime >= lastCheckAt &&
        currentTime - lastCheckAt < minCheckIntervalMs
      ) {
        return;
      }
      lastCheckAt = currentTime;
      checkInFlight = true;
      try {
        await registration.update();
      } catch {
        // Ignore offline or transient network failures during update checks.
      } finally {
        checkInFlight = false;
      }
    },

    dispose(): void {
      disposed = true;
      clearApplyTimer();
    },
  };
}
