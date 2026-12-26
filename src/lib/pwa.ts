import { registerSW } from 'virtual:pwa-register';
import {
  createPwaUpdater,
  type PwaDismissContext,
  type PwaUpdateSnapshot,
} from './pwa-updater';

const UPDATE_POLL_INTERVAL_MS = 60 * 60 * 1000;

export interface PwaHandle {
  applyUpdate(): Promise<void>;
  dismiss(context: PwaDismissContext): void;
  notifyHubVisited(): void;
  checkForUpdate(): Promise<void>;
  dispose(): void;
}

const NOOP_HANDLE: PwaHandle = {
  applyUpdate: () => Promise.resolve(),
  dismiss: () => undefined,
  notifyHubVisited: () => undefined,
  checkForUpdate: () => Promise.resolve(),
  dispose: () => undefined,
};

export function registerPwa(
  onChange: (snapshot: PwaUpdateSnapshot) => void,
): PwaHandle {
  if (!('serviceWorker' in navigator)) {
    return NOOP_HANDLE;
  }

  // Capture before registerSW so a first-ever SW claim never triggers a false update banner.
  const hadControllerAtLoad = Boolean(navigator.serviceWorker.controller);
  const abortController = new AbortController();
  const opts = { signal: abortController.signal };

  const updater = createPwaUpdater(
    {
      triggerSkipWaiting: () => updateSw(true),
      reload: () => {
        window.location.reload();
      },
      isOnline: () => navigator.onLine,
    },
    onChange,
  );

  const updateSw = registerSW({
    immediate: true,
    onNeedRefresh() {
      updater.notifyUpdateAvailable();
    },
    onNeedReload() {
      updater.notifyControllerChanged();
    },
    onRegisteredSW(_swUrl, registration) {
      updater.setRegistration(registration);
    },
  });

  const checkNow = (): void => {
    void updater.checkForUpdate();
  };
  const checkIfVisible = (): void => {
    if (document.visibilityState === 'visible') {
      checkNow();
    }
  };

  navigator.serviceWorker.addEventListener(
    'controllerchange',
    () => {
      if (hadControllerAtLoad || updater.getSnapshot().phase === 'updating') {
        updater.notifyControllerChanged();
      }
    },
    opts,
  );

  document.addEventListener('visibilitychange', checkIfVisible, opts);
  window.addEventListener('online', checkNow, opts);
  window.addEventListener('hashchange', checkNow, opts);

  const pollId = window.setInterval(checkIfVisible, UPDATE_POLL_INTERVAL_MS);

  return {
    applyUpdate: () => updater.applyUpdate(),
    dismiss: (context) => {
      updater.dismiss(context);
    },
    notifyHubVisited: () => {
      updater.notifyHubVisited();
    },
    checkForUpdate: () => updater.checkForUpdate(),
    dispose: () => {
      window.clearInterval(pollId);
      abortController.abort();
      updater.dispose();
    },
  };
}
