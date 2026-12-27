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

export function createPwaUpdater(
  deps: PwaUpdaterDeps,
  onChange: (snapshot: PwaUpdateSnapshot) => void,
): PwaUpdater {
  const isOnline = deps.isOnline ?? (() => true);
  const minCheckIntervalMs =
    deps.minCheckIntervalMs ?? DEFAULT_MIN_UPDATE_CHECK_MS;
  const applyTimeoutMs = deps.applyTimeoutMs ?? DEFAULT_APPLY_TIMEOUT_MS;

  let phase: PwaUpdatePhase = 'idle';
  let visible = false;
  let lastEmitted: PwaUpdateSnapshot = { phase: 'idle', visible: false };
  let dismissedInGame = false;
  let controllerChanged = false;
  let reloaded = false;
  let disposed = false;
  let checkInFlight = false;
  let activeAttempt = 0;
  let lastCheckAt = Number.NEGATIVE_INFINITY;
  let registration: PwaRegistrationLike | undefined;
  let applyTimerId: ReturnType<typeof globalThis.setTimeout> | undefined;

  const emit = (): void => {
    if (
      disposed ||
      (phase === lastEmitted.phase && visible === lastEmitted.visible)
    ) {
      return;
    }
    lastEmitted = { phase, visible };
    onChange(lastEmitted);
  };

  const clearApplyTimer = (): void => {
    if (applyTimerId !== undefined) {
      globalThis.clearTimeout(applyTimerId);
      applyTimerId = undefined;
    }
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

  const isActionablePhase = (): boolean =>
    phase === 'available' || phase === 'error';

  const isAttemptActive = (attempt: number): boolean =>
    !disposed && !reloaded && phase === 'updating' && attempt === activeAttempt;

  const isWaitingGone = (): boolean =>
    controllerChanged || (registration !== undefined && !registration.waiting);

  const transitionToError = (attempt: number): void => {
    if (!isAttemptActive(attempt)) {
      return;
    }
    clearApplyTimer();
    phase = 'error';
    visible = true;
    emit();
  };

  return {
    getSnapshot(): PwaUpdateSnapshot {
      return { phase, visible };
    },

    setRegistration(nextRegistration: PwaRegistrationLike | undefined): void {
      registration = nextRegistration;
      if (nextRegistration !== undefined) {
        lastCheckAt = Date.now();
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
      if (disposed || !isActionablePhase()) {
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

      applyTimerId = globalThis.setTimeout(() => {
        applyTimerId = undefined;
        if (!isAttemptActive(attempt)) {
          return;
        }
        if (isWaitingGone()) {
          reloadOnce();
        } else {
          transitionToError(attempt);
        }
      }, applyTimeoutMs);

      try {
        await deps.triggerSkipWaiting();
      } catch {
        transitionToError(attempt);
      }
    },

    dismiss(context: PwaDismissContext): void {
      if (disposed || !visible || !isActionablePhase()) {
        return;
      }
      visible = false;
      dismissedInGame = context === 'game';
      emit();
    },

    notifyHubVisited(): void {
      if (disposed || !dismissedInGame || !isActionablePhase()) {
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
      const currentTime = Date.now();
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
